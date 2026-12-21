/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/auth/active-school", () => ({ readStoredActiveSchool: () => SCHOOL }));

import type { ElectronDesktopBridge } from "@/lib/desktop-runtime";
import { openOutbox } from "@/lib/offline/desktop-offline";
import {
  LOCAL_OUTBOX_MAX_BYTES,
  localSyncOutboxStorage,
  localSyncStatus,
  moveVaultOutboxToLocal,
} from "@/lib/offline/local-sync-store";
import {
  flushOutbox,
  outboxItems,
  resetOutboxForTests,
  sendOrQueue,
  vaultOutboxStorage,
  type OutboxItem,
} from "@/lib/offline/outbox";

const SCHOOL = "b6b0c1f4-3f1e-4a52-9a5e-1d7f0b0c7a11";
const TEACHER = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const DEVICE = "0f8fad5b-d9cb-469f-a165-70867728950e";
const VAULT_KEY = "siga.offline-outbox";

const vault = new Map<string, string>();
const fakeVault = {
  getItem: async (key: string) => vault.get(key) ?? null,
  setItem: async (key: string, value: string) => void vault.set(key, value),
  removeItem: async (key: string) => void vault.delete(key),
};

/** O posto em memória: a fila como o Electron a guarda (lista completa por gravação). */
let localQueue: OutboxItem[] = [];
let failSave = false;
const attendance = vi.fn();
const grades = vi.fn();

function installElectron(commands: Record<string, (args?: Record<string, unknown>) => unknown>) {
  const bridge: ElectronDesktopBridge = {
    runtime: "electron",
    version: "2.1.0",
    platform: "win32",
    invoke: (async (command: string, args?: Record<string, unknown>) => {
      const handler = commands[command];
      if (!handler) throw "Comando nativo desconhecido.";
      return handler(args);
    }) as ElectronDesktopBridge["invoke"],
  };
  window.sigaDesktop = bridge;
}

function installSyncCommands() {
  installElectron({
    sync_status: () => ({ available: true, deviceId: DEVICE, outboxCount: localQueue.length }),
    sync_outbox_load: () => structuredClone(localQueue),
    sync_outbox_save: (args) => {
      if (failSave) throw "Não foi possível gravar.";
      localQueue = structuredClone(args!.items as OutboxItem[]);
    },
  });
}

function item(id: string, overrides: Partial<OutboxItem> = {}): OutboxItem {
  return {
    id,
    kind: "attendance.submit",
    userId: TEACHER,
    schoolId: SCHOOL,
    label: "Chamada 7ª A",
    variables: { sessionId: id },
    createdAt: "2026-12-21T08:00:00.000Z",
    deliveryState: "pending",
    ...overrides,
  };
}

const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  vault.clear();
  localQueue = [];
  failSave = false;
  attendance.mockReset();
  grades.mockReset();
  delete window.sigaDesktop;
  resetOutboxForTests({ "attendance.submit": attendance, "grades.term": grades });
});
afterEach(() => {
  delete window.sigaDesktop;
});

describe("estado da base local", () => {
  it("no navegador e na app sem os comandos não há base local", async () => {
    expect(await localSyncStatus()).toBeNull();
    installElectron({});
    expect(await localSyncStatus()).toBeNull();
  });

  it("recusa respostas sem identidade do posto válida", async () => {
    installElectron({
      sync_status: () => ({ available: true, deviceId: "posto", outboxCount: 0 }),
    });
    expect(await localSyncStatus()).toBeNull();
  });

  it("com a base local dá a identidade do posto", async () => {
    installSyncCommands();
    expect(await localSyncStatus()).toEqual({ available: true, deviceId: DEVICE, outboxCount: 0 });
    expect(localSyncOutboxStorage().maxBytes).toBe(LOCAL_OUTBOX_MAX_BYTES);
  });
});

describe("passagem da fila do cofre para a base local", () => {
  it("passa tudo, pela ordem, e só então esvazia o cofre", async () => {
    installSyncCommands();
    vault.set(VAULT_KEY, JSON.stringify([item(ID_1), item(ID_2, { deliveryState: "sending" })]));
    const moved = await moveVaultOutboxToLocal(
      vaultOutboxStorage(fakeVault),
      localSyncOutboxStorage(),
    );
    expect(moved).toBe(2);
    expect(localQueue.map((entry) => entry.id)).toEqual([ID_1, ID_2]);
    expect(vault.has(VAULT_KEY)).toBe(false);
  });

  it("não duplica o que já tinha passado numa tentativa a meio", async () => {
    installSyncCommands();
    localQueue = [item(ID_1)];
    vault.set(VAULT_KEY, JSON.stringify([item(ID_1), item(ID_2)]));
    await moveVaultOutboxToLocal(vaultOutboxStorage(fakeVault), localSyncOutboxStorage());
    expect(localQueue.map((entry) => entry.id)).toEqual([ID_1, ID_2]);
  });

  it("se a base não grava, o cofre fica como estava", async () => {
    installSyncCommands();
    failSave = true;
    const saved = JSON.stringify([item(ID_1)]);
    vault.set(VAULT_KEY, saved);
    await expect(
      moveVaultOutboxToLocal(vaultOutboxStorage(fakeVault), localSyncOutboxStorage()),
    ).rejects.toBe("Não foi possível gravar.");
    expect(vault.get(VAULT_KEY)).toBe(saved);
  });

  it("se a base perde um lançamento, não apaga o cofre", async () => {
    installElectron({
      sync_status: () => ({ available: true, deviceId: DEVICE, outboxCount: 0 }),
      sync_outbox_load: () => [],
      sync_outbox_save: () => undefined,
    });
    vault.set(VAULT_KEY, JSON.stringify([item(ID_1)]));
    await expect(
      moveVaultOutboxToLocal(vaultOutboxStorage(fakeVault), localSyncOutboxStorage()),
    ).rejects.toThrow("não passou completa");
    expect(vault.has(VAULT_KEY)).toBe(true);
  });

  it("um envio que estava a sair continua incerto depois da passagem", async () => {
    installSyncCommands();
    vault.set(VAULT_KEY, JSON.stringify([item(ID_1, { deliveryState: "sending" })]));
    await openOutbox(vaultOutboxStorage(fakeVault));
    expect(outboxItems()).toMatchObject([{ id: ID_1, deliveryState: "needs_verification" }]);
    expect(localQueue).toMatchObject([{ id: ID_1, deliveryState: "needs_verification" }]);
  });
});

describe("fila na base local", () => {
  it("cada lançamento leva o posto, e o servidor recebe-o com o op_id", async () => {
    installSyncCommands();
    await openOutbox(vaultOutboxStorage(fakeVault));
    attendance.mockResolvedValueOnce({ ok: true });
    await sendOrQueue(
      "attendance.submit",
      { sessionId: "s1" },
      {
        label: "Chamada 7ª A",
        userId: TEACHER,
        schoolId: SCHOOL,
      },
    );
    const sent = attendance.mock.calls[0][0] as Record<string, unknown>;
    expect(sent.offlineDeviceId).toBe(DEVICE);
    expect(sent.offlineOpId).toMatch(/^[0-9a-f-]{36}$/);
    expect(localQueue).toEqual([]);
  });

  it("a fila deixa de estar presa aos 60 KiB do cofre", async () => {
    installSyncCommands();
    await openOutbox(vaultOutboxStorage(fakeVault));
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    try {
      const big = { sessionId: "s1", notes: "x".repeat(100 * 1024) };
      await expect(
        sendOrQueue("attendance.submit", big, {
          label: "Chamada 7ª A",
          userId: TEACHER,
          schoolId: SCHOOL,
        }),
      ).resolves.toEqual({ queued: true, requiresVerification: false });
      expect(localQueue).toHaveLength(1);
      expect(localQueue[0].deviceId).toBe(DEVICE);
    } finally {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    }
  });

  it("os que vieram do cofre saem quando a rede volta, sem posto", async () => {
    installSyncCommands();
    vault.set(VAULT_KEY, JSON.stringify([item(ID_1)]));
    await openOutbox(vaultOutboxStorage(fakeVault));
    attendance.mockResolvedValueOnce({ ok: true });
    await flushOutbox(TEACHER, SCHOOL);
    const sent = attendance.mock.calls[0][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ offlineOpId: ID_1, offlineSchoolId: SCHOOL });
    expect(sent).not.toHaveProperty("offlineDeviceId");
    expect(localQueue).toEqual([]);
  });

  it("na app sem base local, tudo continua no cofre", async () => {
    installElectron({});
    await openOutbox(vaultOutboxStorage(fakeVault));
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    try {
      await sendOrQueue(
        "attendance.submit",
        { sessionId: "s1" },
        {
          label: "Chamada 7ª A",
          userId: TEACHER,
          schoolId: SCHOOL,
        },
      );
    } finally {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    }
    expect(JSON.parse(vault.get(VAULT_KEY)!)).toHaveLength(1);
  });
});
