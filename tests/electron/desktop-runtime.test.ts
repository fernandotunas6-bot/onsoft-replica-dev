/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { tauriInvoke, tauri } = vi.hoisted(() => ({
  tauriInvoke: vi.fn(),
  tauri: { value: false },
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: tauriInvoke, isTauri: () => tauri.value }));

import {
  desktopInvoke,
  desktopRuntimeName,
  isDesktopApp,
  isElectronDesktop,
  isTauriRuntime,
  type ElectronDesktopBridge,
} from "@/lib/desktop-runtime";
import { loadNativeSetting, saveNativeSetting } from "@/lib/native-store";
import { createNativeStrongholdStore } from "@/lib/native-stronghold";
import { checkNativeUpdate } from "@/lib/native-updater";
import { notifyNative, pulseTurnstileRelay } from "@/lib/desktop-utils";
import { isDesktopSessionRuntime } from "@/lib/desktop-session-vault";

function installElectronBridge() {
  const invoke = vi.fn();
  const bridge: ElectronDesktopBridge = {
    runtime: "electron",
    version: "2.0.0",
    platform: "win32",
    invoke: invoke as ElectronDesktopBridge["invoke"],
  };
  window.sigaDesktop = bridge;
  return invoke;
}

beforeEach(() => {
  tauriInvoke.mockReset();
  tauri.value = false;
  window.localStorage.clear();
});

afterEach(() => {
  delete window.sigaDesktop;
});

describe("ponte com a app instalada", () => {
  it("no navegador não há app e os comandos recusam", async () => {
    expect(isDesktopApp()).toBe(false);
    expect(desktopRuntimeName()).toBeNull();
    expect(isDesktopSessionRuntime()).toBe(false);
    await expect(desktopInvoke("get_system_info")).rejects.toThrow("só existe na app");
  });

  it("na app Electron, os comandos vão pela ponte do preload com os mesmos argumentos", async () => {
    const invoke = installElectronBridge();
    invoke.mockResolvedValueOnce({ os_type: "windows", arch: "x86_64", is_desktop_native: true });
    expect(isElectronDesktop()).toBe(true);
    expect(isTauriRuntime()).toBe(false);
    expect(isDesktopApp()).toBe(true);
    expect(desktopRuntimeName()).toBe("electron");
    expect(isDesktopSessionRuntime()).toBe(true);
    await expect(desktopInvoke("get_system_info")).resolves.toMatchObject({ os_type: "windows" });
    expect(invoke).toHaveBeenCalledWith("get_system_info");
    expect(tauriInvoke).not.toHaveBeenCalled();
  });

  it("uma ponte falsificada (sem runtime electron) não conta como app", () => {
    (window as unknown as { sigaDesktop: unknown }).sigaDesktop = { invoke: () => undefined };
    expect(isDesktopApp()).toBe(false);
  });

  it("na app Tauri 1.x continua a usar o invoke do Tauri", async () => {
    tauri.value = true;
    tauriInvoke.mockResolvedValueOnce(true);
    expect(desktopRuntimeName()).toBe("tauri");
    await expect(desktopInvoke("portal_vault_exists")).resolves.toBe(true);
    expect(tauriInvoke).toHaveBeenCalledWith("portal_vault_exists");
  });

  it("definições, cofre, catracas e actualizações usam os comandos de sempre", async () => {
    const invoke = installElectronBridge();
    invoke.mockResolvedValue(undefined);

    await saveNativeSetting("siga-desktop-settings", { turnstileIp: "192.168.1.9" });
    expect(invoke).toHaveBeenCalledWith("portal_store_set", {
      key: "siga-desktop-settings",
      value: { turnstileIp: "192.168.1.9" },
    });

    invoke.mockResolvedValueOnce({ printerIp: "10.0.0.5" });
    await expect(loadNativeSetting("posto")).resolves.toEqual({ printerIp: "10.0.0.5" });

    const vault = await createNativeStrongholdStore("123456");
    expect(invoke).toHaveBeenCalledWith("portal_vault_unlock", { password: "123456" });
    invoke.mockResolvedValueOnce("token");
    await expect(vault.getItem("sb-x-auth-token")).resolves.toBe("token");

    invoke.mockResolvedValueOnce({ success: true, message: "ok", bytes_sent: 5 });
    await expect(pulseTurnstileRelay("192.168.1.30", 1, "entry")).resolves.toMatchObject({
      success: true,
    });
    expect(invoke).toHaveBeenCalledWith("pulse_turnstile_relay", {
      ipAddress: "192.168.1.30",
      gate: 1,
      direction: "entry",
    });

    invoke.mockResolvedValueOnce({
      configured: true,
      available: true,
      version: "2.0.1",
      notes: null,
    });
    await expect(checkNativeUpdate()).resolves.toMatchObject({ available: true, version: "2.0.1" });
  });

  it("no Electron os avisos do sistema vão pelo comando desktop_notify", async () => {
    const invoke = installElectronBridge();
    invoke.mockResolvedValueOnce(true);
    await expect(notifyNative("Nova mensagem", "De: Secretaria")).resolves.toBe(true);
    expect(invoke).toHaveBeenCalledWith("desktop_notify", {
      title: "Nova mensagem",
      body: "De: Secretaria",
    });
  });

  it("um erro do comando nativo chega como texto, como no Tauri", async () => {
    const invoke = installElectronBridge();
    invoke.mockRejectedValueOnce("Chave inválida.");
    await expect(saveNativeSetting("../x", 1)).rejects.toBe("Chave inválida.");
  });
});
