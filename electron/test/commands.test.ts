import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { COMMANDS, runCommand, type CommandContext } from "../src/commands";
import { PortalStore } from "../src/store";
import { PortalVault } from "../src/vault";
import { fakeDevice, tempDir } from "./helpers";

function context(): CommandContext {
  const dir = tempDir();
  return {
    sender: { setZoomFactor: vi.fn() } as unknown as CommandContext["sender"],
    store: new PortalStore(join(dir, "s.json")),
    vault: new PortalVault(join(dir, "v.vault"), fakeDevice(), { N: 2 ** 10, r: 8, p: 1 }),
    localDatabase: () => ({
      ready: false,
      cipher: null,
      schemaVersion: 0,
      expectedSchemaVersion: 1,
    }),
    allowLocalPayflow: false,
  };
}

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
