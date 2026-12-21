import { hashKey, onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { snapshots, putCalls } = vi.hoisted(() => ({
  snapshots: new Map<string, string>(),
  putCalls: [] as { value: string; ttlSeconds: number }[],
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/auth/active-school", () => ({ readStoredActiveSchool: () => null }));
vi.mock("@/lib/offline/local-sync-store", () => ({
  getLocalSnapshot: async (scope: { schoolId: string; actorId: string; dataset: string }) => {
    const value = snapshots.get(`${scope.schoolId}|${scope.actorId}|${scope.dataset}`);
    return value ? { value, savedAt: "", expiresAt: "" } : null;
  },
  putLocalSnapshot: async (
    scope: { schoolId: string; actorId: string; dataset: string } & {
      value: string;
      ttlSeconds: number;
    },
  ) => {
    putCalls.push({ value: scope.value, ttlSeconds: scope.ttlSeconds });
    snapshots.set(`${scope.schoolId}|${scope.actorId}|${scope.dataset}`, scope.value);
    return { value: scope.value, savedAt: "", expiresAt: "" };
  },
}));

import {
  buildSnapshot,
  isSnapshotQueryKey,
  parseSnapshot,
  SNAPSHOT_DATASET,
  SNAPSHOT_MAX_BYTES,
  SNAPSHOT_TTL_SECONDS,
  startOfflineSnapshots,
} from "@/lib/offline/offline-snapshots";

const SCHOOL = "school-a";
const TEACHER = "prof-1";
const OTHER = "prof-2";
const sheetKey = ["attendance-sheet", "sessao-1", undefined, undefined, "2026-12-21"];
const sheet = { session: { id: "sessao-1" }, students: [{ student_id: "a-1", name: "Ana Silva" }] };

let school: string | null = SCHOOL;
let actor: string | null = TEACHER;
let online = true;

function start(client: QueryClient) {
  return startOfflineSnapshots(client, {
    schoolId: () => school,
    actorId: async () => actor,
    online: () => online,
  });
}

/** Deixa correr os temporizadores e as promessas pendentes. */
async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-21T08:00:00.000Z"));
  snapshots.clear();
  putCalls.length = 0;
  school = SCHOOL;
  actor = TEACHER;
  online = true;
  onlineManager.setOnline(true);
});
afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
});

describe("o que entra na cópia de trabalho", () => {
  it("só as consultas de trabalho da lista, e a conta da própria pessoa", () => {
    expect(isSnapshotQueryKey(["attendance-sheet", "s", null, null, "2026-12-21"], TEACHER)).toBe(
      true,
    );
    expect(isSnapshotQueryKey(["academic", "pedagogical-workspace", "ano"], TEACHER)).toBe(true);
    expect(isSnapshotQueryKey(["auth", "account-context", TEACHER, SCHOOL], TEACHER)).toBe(true);
    expect(isSnapshotQueryKey(["auth", "account-context", OTHER, SCHOOL], TEACHER)).toBe(false);
    expect(isSnapshotQueryKey(["finance", "invoices"], TEACHER)).toBe(false);
    expect(isSnapshotQueryKey(["school", "settings"], TEACHER)).toBe(false);
    expect(isSnapshotQueryKey(["attendance-sheet", { id: 1 }], TEACHER)).toBe(false);
  });

  it("ao ler, descarta o que não é da lista, de outra pessoa, vencido ou do futuro", () => {
    const now = Date.now();
    const raw = JSON.stringify([
      { queryKey: ["attendance-sheet", "s1"], data: sheet, updatedAt: now - 1000 },
      { queryKey: ["finance", "invoices"], data: [1], updatedAt: now },
      { queryKey: ["auth", "account-context", OTHER, SCHOOL], data: {}, updatedAt: now },
      {
        queryKey: ["attendance-sheet", "velha"],
        data: sheet,
        updatedAt: now - SNAPSHOT_TTL_SECONDS * 1000 - 1,
      },
      { queryKey: ["attendance-sheet", "futuro"], data: sheet, updatedAt: now + 3_600_000 },
      "lixo",
    ]);
    const entries = parseSnapshot(raw, TEACHER, now);
    expect([...entries.values()].map((entry) => entry.queryKey)).toEqual([
      ["attendance-sheet", "s1"],
    ]);
    expect(parseSnapshot("{não é json", TEACHER).size).toBe(0);
  });

  it("junta com o que já estava guardado (ganha o mais recente) e respeita o tamanho", () => {
    const now = Date.now();
    const previous = parseSnapshot(
      JSON.stringify([
        { queryKey: ["attendance-sheet", "ontem"], data: sheet, updatedAt: now - 86_400_000 },
        { queryKey: ["attendance-sheet", "hoje"], data: { v: 1 }, updatedAt: now - 5000 },
      ]),
      TEACHER,
      now,
    );
    const value = buildSnapshot(
      [{ queryKey: ["attendance-sheet", "hoje"], data: { v: 2 }, updatedAt: now }],
      previous,
      now,
    );
    const saved = JSON.parse(value!) as { queryKey: string[]; data: unknown }[];
    expect(saved.map((entry) => entry.queryKey[1])).toEqual(["hoje", "ontem"]);
    expect(saved[0].data).toEqual({ v: 2 });

    const huge = { blob: "x".repeat(SNAPSHOT_MAX_BYTES) };
    const capped = buildSnapshot(
      [{ queryKey: ["attendance-sheet", "enorme"], data: huge, updatedAt: now }],
      previous,
      now,
    );
    expect((JSON.parse(capped!) as unknown[]).length).toBe(2);
  });
});

describe("com rede: guarda", () => {
  it("guarda as consultas de trabalho e deixa de fora as outras", async () => {
    const client = new QueryClient();
    const stop = start(client);
    await client.fetchQuery({ queryKey: sheetKey, queryFn: async () => sheet });
    await client.fetchQuery({
      queryKey: ["finance", "invoices"],
      queryFn: async () => [{ iban: "AO06" }],
    });
    await settle(2000);
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0].ttlSeconds).toBe(SNAPSHOT_TTL_SECONDS);
    const saved = JSON.parse(putCalls[0].value) as { queryKey: unknown[] }[];
    expect(saved.map((entry) => entry.queryKey)).toEqual([
      ["attendance-sheet", "sessao-1", null, null, "2026-12-21"],
    ]);
    expect(putCalls[0].value).not.toContain("AO06");
    stop();
  });

  it("se a escola mudou entretanto, não grava", async () => {
    const client = new QueryClient();
    const stop = start(client);
    await client.fetchQuery({ queryKey: sheetKey, queryFn: async () => sheet });
    school = "school-b";
    await settle(2000);
    expect(putCalls).toHaveLength(0);
    stop();
  });
});

describe("sem rede: repõe", () => {
  function seed(forActor = TEACHER) {
    snapshots.set(
      `${SCHOOL}|${forActor}|${SNAPSHOT_DATASET}`,
      JSON.stringify([
        {
          queryKey: ["attendance-sheet", "sessao-1", null, null, "2026-12-21"],
          data: sheet,
          updatedAt: Date.now() - 60_000,
        },
      ]),
    );
  }

  function observe(client: QueryClient) {
    const observer = new QueryObserver(client, {
      queryKey: sheetKey,
      queryFn: async () => {
        throw new TypeError("Failed to fetch");
      },
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    return { observer, unsubscribe };
  }

  it("o ecrã da chamada volta a ter dados ao abrir sem rede", async () => {
    seed();
    online = false;
    onlineManager.setOnline(false);
    const client = new QueryClient();
    const stop = start(client);
    const { observer, unsubscribe } = observe(client);
    await settle();
    expect(observer.getCurrentResult().data).toEqual(sheet);
    expect(hashKey(sheetKey)).toBe(
      hashKey(["attendance-sheet", "sessao-1", null, null, "2026-12-21"]),
    );
    unsubscribe();
    stop();
  });

  it("volta a repor depois do clear() da troca de sessão", async () => {
    seed();
    online = false;
    onlineManager.setOnline(false);
    const client = new QueryClient();
    const stop = start(client);
    observe(client).unsubscribe();
    await settle();
    client.clear();
    const { observer, unsubscribe } = observe(client);
    await settle();
    expect(observer.getCurrentResult().data).toEqual(sheet);
    unsubscribe();
    stop();
  });

  it("com falha de rede (rede local sem Internet) também repõe", async () => {
    seed();
    const client = new QueryClient();
    const stop = start(client);
    const { observer, unsubscribe } = observe(client);
    await settle();
    expect(observer.getCurrentResult().data).toEqual(sheet);
    unsubscribe();
    stop();
  });

  it("não mostra a cópia de outra pessoa", async () => {
    seed(TEACHER);
    actor = OTHER;
    online = false;
    onlineManager.setOnline(false);
    const client = new QueryClient();
    const stop = start(client);
    const { observer, unsubscribe } = observe(client);
    await settle();
    expect(observer.getCurrentResult().data).toBeUndefined();
    unsubscribe();
    stop();
  });

  it("quando a rede volta, o que veio da cópia volta a ler do servidor", async () => {
    // Na app a cópia de 1 min ainda estaria «fresca» (5 min): sem isto ficava no ecrã.
    vi.stubGlobal("window", new EventTarget());
    try {
      seed();
      online = false;
      onlineManager.setOnline(false);
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60_000 } } });
      const stop = start(client);
      observe(client).unsubscribe();
      await settle();
      expect(client.getQueryData(sheetKey)).toEqual(sheet);
      expect(client.getQueryState(sheetKey)?.isInvalidated).toBe(false);

      online = true;
      onlineManager.setOnline(true);
      window.dispatchEvent(new Event("online"));
      await settle();
      expect(client.getQueryState(sheetKey)?.isInvalidated).toBe(true);

      const fromServer = { ...sheet, students: [] };
      const observer = new QueryObserver(client, {
        queryKey: sheetKey,
        queryFn: async () => fromServer,
      });
      const unsubscribe = observer.subscribe(() => undefined);
      await settle();
      expect(observer.getCurrentResult().data).toEqual(fromServer);
      unsubscribe();
      stop();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("rede local sem Internet: a primeira resposta do servidor faz reler o resto", async () => {
    seed();
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60_000 } } });
    const stop = start(client);
    const { unsubscribe } = observe(client);
    await settle();
    expect(client.getQueryData(sheetKey)).toEqual(sheet);
    unsubscribe();

    // A Internet volta sem evento `online`: outra consulta de trabalho chega do servidor.
    await client.fetchQuery({
      queryKey: ["teacher-attendance-sessions", "2026-12-21"],
      queryFn: async () => [],
    });
    await settle();
    expect(client.getQueryState(sheetKey)?.isInvalidated).toBe(true);
    stop();
  });

  it("sem sessão não repõe nada", async () => {
    seed();
    actor = null;
    online = false;
    onlineManager.setOnline(false);
    const client = new QueryClient();
    const stop = start(client);
    const { observer, unsubscribe } = observe(client);
    await settle();
    expect(observer.getCurrentResult().data).toBeUndefined();
    unsubscribe();
    stop();
  });
});
