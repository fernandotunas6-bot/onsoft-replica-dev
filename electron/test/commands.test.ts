import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openExternal, notifications } = vi.hoisted(() => ({
  openExternal: vi.fn(async () => undefined),
  notifications: [] as { title: string; body: string }[],
}));

vi.mock("electron", () => ({
  app: { isPackaged: false },
  shell: { openExternal },
  protocol: { registerSchemesAsPrivileged: vi.fn() },
  BrowserWindow: vi.fn(),
  Notification: class {
    static isSupported() {
      return true;
    }
    constructor(private readonly options: { title: string; body: string }) {}
    show() {
      notifications.push({ title: this.options.title, body: this.options.body });
    }
  },
}));
vi.mock("electron-updater", () => ({ autoUpdater: {} }));

import { existsSync } from "node:fs";
import { COMMANDS, ensureUpdateSafe, runCommand, type CommandContext } from "../src/commands";
import { DB_FILE, LocalDatabase } from "../src/local-db";
import { PortalStore } from "../src/store";
import { SyncStore } from "../src/sync-store";
import { PortalVault } from "../src/vault";
import { fakeDevice, tempDir } from "./helpers";

const opened: LocalDatabase[] = [];
afterEach(() => {
  for (const local of opened.splice(0)) local.close();
});

function context(): CommandContext {
  const dir = tempDir();
  const vault = new PortalVault(join(dir, "v.vault"), fakeDevice(), { N: 2 ** 10, r: 8, p: 1 });
  let sync: SyncStore | null = null;
  return {
    sender: { setZoomFactor: vi.fn() } as unknown as CommandContext["sender"],
    store: new PortalStore(join(dir, "s.json")),
    vault,
    localDatabase: () => ({
      ready: false,
      cipher: null,
      schemaVersion: 0,
      expectedSchemaVersion: 1,
    }),
    sync: () => {
      if (!sync) {
        const local = LocalDatabase.open(dir, fakeDevice());
        opened.push(local);
        sync = new SyncStore(local.db, () => vault.syncKeys());
      }
      return sync;
    },
    localDatabaseExists: () => existsSync(join(dir, DB_FILE)),
    allowLocalPayflow: false,
  };
}

const lancamento = {
  id: "0f8fad5b-d9cb-469f-a165-70867728950e",
  kind: "attendance.submit",
  userId: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  schoolId: "b6b0c1f4-3f1e-4a52-9a5e-1d7f0b0c7a11",
  label: "Chamada 7ª A · Matemática",
  variables: { sessionId: "s-1", records: [{ studentId: "a-1", status: "present" }] },
  createdAt: "2026-12-21T08:00:00.000Z",
  deliveryState: "pending",
};

beforeEach(() => {
  openExternal.mockClear();
  notifications.length = 0;
});

describe("comandos nativos do portal", () => {
  it("os mesmos nomes da app Tauri estão todos cá", () => {
    for (const name of [
      "get_system_info",
      "open_external_url",
      "hardware_bridge_request",
      "pulse_turnstile_relay",
      "print_thermal_receipt_native",
      "portal_store_get",
      "portal_store_set",
      "portal_store_delete",
      "portal_vault_exists",
      "portal_vault_unlock",
      "portal_vault_lock",
      "portal_vault_get",
      "portal_vault_set",
      "portal_vault_remove",
      "portal_vault_reset",
      "check_app_update",
      "install_app_update",
      "open_payflow",
    ]) {
      expect(COMMANDS).toHaveProperty(name);
    }
  });

  it("nome desconhecido, herdado do Object ou argumentos estranhos: recusa", async () => {
    const ctx = context();
    expect(await runCommand("apagar_tudo", {}, ctx)).toEqual({
      ok: false,
      error: "Comando nativo desconhecido.",
    });
    expect(await runCommand("constructor", {}, ctx)).toMatchObject({ ok: false });
    expect(await runCommand("__proto__", {}, ctx)).toMatchObject({ ok: false });
    expect(await runCommand("portal_store_get", ["x"], ctx)).toEqual({
      ok: false,
      error: "Argumentos inválidos.",
    });
    expect(await runCommand("portal_store_get", null, ctx)).toEqual({
      ok: false,
      error: "Argumentos inválidos.",
    });
  });

  it("o erro volta como texto, como no Tauri", async () => {
    expect(await runCommand("portal_store_set", { key: "../x", value: 1 }, context())).toEqual({
      ok: false,
      error: "Chave inválida.",
    });
  });

  it("sessão no cofre: desbloquear, guardar e ler pelos comandos", async () => {
    const ctx = context();
    expect(await runCommand("portal_vault_exists", undefined, ctx)).toEqual({
      ok: true,
      value: false,
    });
    expect(await runCommand("portal_vault_unlock", { password: "123456" }, ctx)).toEqual({
      ok: true,
      value: null,
    });
    await runCommand("portal_vault_set", { key: "sb-x-auth-token", value: "t" }, ctx);
    expect(await runCommand("portal_vault_get", { key: "sb-x-auth-token" }, ctx)).toEqual({
      ok: true,
      value: "t",
    });
  });

  it("sistema no formato do Rust e ligações externas validadas", async () => {
    const ctx = context();
    const info = await runCommand("get_system_info", undefined, ctx);
    expect(info).toMatchObject({ ok: true, value: { is_desktop_native: true } });
    expect(["windows", "macos", "linux"]).toContain(
      (info as { value: { os_type: string } }).value.os_type,
    );

    await runCommand("open_external_url", { url: "https://exemplo.ao" }, ctx);
    expect(openExternal).toHaveBeenCalledWith("https://exemplo.ao/");
    expect(await runCommand("open_external_url", { url: "file:///etc/passwd" }, ctx)).toEqual({
      ok: false,
      error: "Ligação externa não permitida.",
    });
  });

  it("avisos do sistema e zoom", async () => {
    const ctx = context();
    expect(
      await runCommand("desktop_notify", { title: "Nova mensagem", body: "De: Secretaria" }, ctx),
    ).toEqual({
      ok: true,
      value: true,
    });
    expect(notifications).toEqual([{ title: "Nova mensagem", body: "De: Secretaria" }]);
    await runCommand("set_zoom", { value: 1.25 }, ctx);
    expect(ctx.sender.setZoomFactor).toHaveBeenCalledWith(1.25);
  });

  it("sem actualizações configuradas, não vai à rede", async () => {
    expect(await runCommand("check_app_update", undefined, context())).toEqual({
      ok: true,
      value: { configured: false, available: false, version: null, notes: null },
    });
  });
});

describe("modo offline na base local (sync_*)", () => {
  it("os comandos da fila e das cópias existem", () => {
    for (const name of [
      "sync_status",
      "sync_outbox_load",
      "sync_outbox_save",
      "sync_snapshot_get",
      "sync_snapshot_put",
      "sync_snapshot_clear",
    ]) {
      expect(COMMANDS).toHaveProperty(name);
    }
  });

  it("sem o PIN não se lê nem se grava a fila", async () => {
    const ctx = context();
    expect(await runCommand("sync_outbox_load", {}, ctx)).toEqual({ ok: true, value: [] });
    expect(await runCommand("sync_outbox_save", { items: [lancamento] }, ctx)).toEqual({
      ok: false,
      error: "O cofre está fechado.",
    });
  });

  it("guarda a fila e dá a identidade do posto", async () => {
    const ctx = context();
    await ctx.vault.unlock("123456");
    expect(await runCommand("sync_outbox_save", { items: [lancamento] }, ctx)).toEqual({
      ok: true,
      value: null,
    });
    const status = await runCommand("sync_status", {}, ctx);
    expect(status).toMatchObject({ ok: true, value: { available: true, outboxCount: 1 } });
    expect((status as { value: { deviceId: string } }).value.deviceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await runCommand("sync_outbox_load", {}, ctx)).toEqual({
      ok: true,
      value: [lancamento],
    });
  });

  it("não actualiza a app com lançamentos na base local", async () => {
    const ctx = context();
    await ctx.vault.unlock("123456");
    expect(() => ensureUpdateSafe(ctx)).not.toThrow();
    ctx.sync().outboxSave({ items: [lancamento] });
    expect(() => ensureUpdateSafe(ctx)).toThrow("lançamentos por enviar neste computador");
    ctx.sync().outboxSave({ items: [] });
    expect(() => ensureUpdateSafe(ctx)).not.toThrow();
  });

  it("base que existe mas não abre: não actualiza", async () => {
    const ctx = context();
    await ctx.vault.unlock("123456");
    ctx.sync();
    const broken: CommandContext = {
      ...ctx,
      sync: () => {
        throw new Error("A chave da base local desapareceu; a base não foi alterada.");
      },
    };
    expect(() => ensureUpdateSafe(broken)).toThrow("Não foi possível ler a fila");
  });

  it("«Esqueci o PIN» apaga o que estava selado com o cofre antigo", async () => {
    const ctx = context();
    await ctx.vault.unlock("123456");
    ctx.sync().outboxSave({ items: [lancamento] });
    ctx.sync().snapshotPut({
      schoolId: lancamento.schoolId,
      actorId: lancamento.userId,
      dataset: "queries/v1",
      value: "[]",
      ttlSeconds: 3600,
    });
    expect(await runCommand("portal_vault_reset", {}, ctx)).toEqual({ ok: true, value: null });
    expect(ctx.sync().outboxCount()).toBe(0);
    await ctx.vault.unlock("654321");
    expect(
      ctx.sync().snapshotGet({
        schoolId: lancamento.schoolId,
        actorId: lancamento.userId,
        dataset: "queries/v1",
      }),
    ).toBeNull();
  });
});
