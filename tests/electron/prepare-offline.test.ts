import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { snapshots } = vi.hoisted(() => ({ snapshots: new Map<string, string>() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/auth/active-school", () => ({ readStoredActiveSchool: () => null }));
vi.mock("@/lib/offline/local-sync-store", () => ({
  getLocalSnapshot: async (scope: { schoolId: string; actorId: string; dataset: string }) => {
    const value = snapshots.get(`${scope.schoolId}|${scope.actorId}|${scope.dataset}`);
    return value ? { value, savedAt: "", expiresAt: "" } : null;
  },
  putLocalSnapshot: async (
    scope: { schoolId: string; actorId: string; dataset: string } & { value: string },
  ) => {
    snapshots.set(`${scope.schoolId}|${scope.actorId}|${scope.dataset}`, scope.value);
    return { value: scope.value, savedAt: "", expiresAt: "" };
  },
}));

import {
  MAX_PREPARED_SHEETS,
  prepareOfflineWork,
  PREPARED_DATASET,
  readPreparedWork,
  type PrepareFetchers,
} from "@/features/offline-sync/prepare-offline";
import { SNAPSHOT_DATASET, startOfflineSnapshots } from "@/lib/offline/offline-snapshots";

const SCHOOL = "school-a";
const TEACHER = "prof-1";
const TODAY = "2026-12-21";
const YEAR = "ano-2026";

function fetchers(overrides: Partial<PrepareFetchers> = {}) {
  const calls = {
    teacherDay: [] as string[],
    sheets: [] as string[],
  };
  const base: PrepareFetchers = {
    teacherWorkspace: async () => ({ classGroups: [{ id: "t-7a" }] }),
    yearWorkspace: async (year) => ({ year, termGrades: [], enrollmentOptions: [] }),
    teacherDay: async (date) => {
      calls.teacherDay.push(date);
      return {
        sessions: [
          { id: "s-1", status: "pending" },
          { id: "s-2", status: "completed" },
          { id: "s-3", status: "cancelled" },
        ],
      };
    },
    attendanceSheet: async (sessionId) => {
      calls.sheets.push(sessionId);
      return { session: { id: sessionId }, students: [{ student_id: "a-1", name: "Ana" }] };
    },
    passingValue: async () => ({ passingValue: 10 }),
    academicCalendar: async () => ({ academicYear: { id: YEAR }, terms: [] }),
    ...overrides,
  };
  return { fetchers: base, calls };
}

const scope = { schoolId: SCHOOL, actorId: TEACHER, date: TODAY, academicYearId: YEAR };

beforeEach(() => {
  snapshots.clear();
  onlineManager.setOnline(true);
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
});
afterEach(() => onlineManager.setOnline(true));

describe("preparar o dia para trabalhar sem rede", () => {
  it("descarrega só hoje, as folhas das aulas não canceladas, e grava a cópia", async () => {
    const client = new QueryClient();
    const { fetchers: f, calls } = fetchers();
    const result = await prepareOfflineWork(client, scope, f);

    expect(calls.teacherDay).toEqual([TODAY]);
    expect(calls.sheets).toEqual(["s-1", "s-2"]);
    expect(result).toMatchObject({ date: TODAY, lessons: 3, sheets: 2, failed: 0 });

    const saved = JSON.parse(snapshots.get(`${SCHOOL}|${TEACHER}|${SNAPSHOT_DATASET}`)!) as {
      queryKey: unknown[];
    }[];
    const keys = saved.map((entry) => JSON.stringify(entry.queryKey));
    expect(keys).toEqual(
      expect.arrayContaining([
        JSON.stringify(["attendance-sheet", "s-1", null, null, null]),
        JSON.stringify(["attendance-sheet", "s-2", null, null, null]),
        JSON.stringify(["teacher-attendance-sessions", TODAY]),
        JSON.stringify(["pedagogical-workspace"]),
        JSON.stringify(["academic", "pedagogical-workspace", YEAR]),
        JSON.stringify(["academic", "passing-value"]),
        JSON.stringify(["calendar", "academic-calendar", SCHOOL, YEAR]),
      ]),
    );
    expect(result.saved).toBe(saved.length);
    expect(await readPreparedWork({ schoolId: SCHOOL, actorId: TEACHER })).toEqual(result);
  });

  it("uma folha que falha conta à parte e não pára as outras", async () => {
    const { fetchers: f } = fetchers({
      attendanceSheet: async (sessionId) => {
        if (sessionId === "s-1") throw new Error("falhou");
        return { session: { id: sessionId }, students: [] };
      },
    });
    const result = await prepareOfflineWork(new QueryClient(), scope, f);
    expect(result).toMatchObject({ sheets: 1, failed: 1 });
  });

  it("limita as folhas descarregadas de cada vez", async () => {
    const many = Array.from({ length: MAX_PREPARED_SHEETS + 5 }, (_, i) => ({
      id: `s-${i}`,
      status: "pending",
    }));
    const { fetchers: f, calls } = fetchers({ teacherDay: async () => ({ sessions: many }) });
    const result = await prepareOfflineWork(new QueryClient(), scope, f);
    expect(calls.sheets).toHaveLength(MAX_PREPARED_SHEETS);
    expect(result.lessons).toBe(MAX_PREPARED_SHEETS + 5);
  });

  it("sem rede não pede nada", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: { onLine: false },
      configurable: true,
    });
    const { fetchers: f, calls } = fetchers();
    await expect(prepareOfflineWork(new QueryClient(), scope, f)).rejects.toThrow("Sem ligação");
    expect(calls.teacherDay).toEqual([]);
    expect(snapshots.size).toBe(0);
  });

  it("se as aulas do dia não vierem, falha e não grava resumo", async () => {
    const { fetchers: f } = fetchers({
      teacherDay: async () => {
        throw new Error("Não foi possível carregar as aulas do dia.");
      },
    });
    await expect(prepareOfflineWork(new QueryClient(), scope, f)).rejects.toThrow("aulas do dia");
    expect(snapshots.has(`${SCHOOL}|${TEACHER}|${PREPARED_DATASET}`)).toBe(false);
  });

  it("o resumo guardado é validado ao ler", async () => {
    snapshots.set(`${SCHOOL}|${TEACHER}|${PREPARED_DATASET}`, JSON.stringify({ date: TODAY }));
    expect(await readPreparedWork({ schoolId: SCHOOL, actorId: TEACHER })).toBeNull();
  });

  it("depois de preparar, a chamada abre noutra sessão da app sem rede", async () => {
    const { fetchers: f } = fetchers();
    await prepareOfflineWork(new QueryClient(), scope, f);

    // App reaberta sem rede: memória vazia, só a cópia no posto.
    onlineManager.setOnline(false);
    const client = new QueryClient();
    const stop = startOfflineSnapshots(client, {
      schoolId: () => SCHOOL,
      actorId: async () => TEACHER,
      online: () => false,
    });
    const observer = new QueryObserver(client, {
      queryKey: ["attendance-sheet", "s-1", undefined, undefined, undefined],
      queryFn: async () => {
        throw new TypeError("Failed to fetch");
      },
      retry: false,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() =>
      expect(observer.getCurrentResult().data).toMatchObject({ session: { id: "s-1" } }),
    );
    unsubscribe();
    stop();
  });
});
