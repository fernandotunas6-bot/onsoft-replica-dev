import { invoke as tauriInvoke, isTauri } from "@tauri-apps/api/core";

/**
 * Ponte única entre o SIGA web e a app instalada.
 *
 * Há duas apps: a **Electron** (SIGA Desktop 2.x, Chromium em todos os sistemas) e a
 * **Tauri** (1.x, WebView do sistema), que continua nos postos já instalados até
 * passarem para a 2.x. Os comandos nativos têm o mesmo nome e os mesmos argumentos
 * nas duas (`portal_store_get`, `portal_vault_unlock`, `pulse_turnstile_relay`…):
 * o código do SIGA chama `desktopInvoke` e não sabe qual delas está a correr.
 *
 * Só o que depende do motor de páginas (remendos do WebKit para imprimir, guardar
 * ficheiros ou fazer zoom) pergunta `isTauriRuntime()`; o Chromium do Electron faz
 * essas coisas sozinho.
 */

/** O que o preload do Electron expõe em `window.sigaDesktop` (contextBridge). */
export type ElectronDesktopBridge = {
  readonly runtime: "electron";
  /** Versão da app instalada (ex.: "2.0.0"). */
  readonly version: string;
  /** `process.platform` do posto: "win32", "darwin" ou "linux". */
  readonly platform: string;
  invoke<T = unknown>(command: string, args?: Record<string, unknown>): Promise<T>;
};

declare global {
  interface Window {
    sigaDesktop?: ElectronDesktopBridge;
  }
}

/** A ponte do Electron, se o SIGA estiver dentro da app Electron. */
export function electronBridge(): ElectronDesktopBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.sigaDesktop;
  return bridge && bridge.runtime === "electron" && typeof bridge.invoke === "function"
    ? bridge
    : null;
}

export function isElectronDesktop(): boolean {
  return electronBridge() !== null;
}

/** App Tauri (1.x). Só para remendos do WebKit; para o resto usar `isDesktopApp`. */
export function isTauriRuntime(): boolean {
  return isTauri();
}

/** O SIGA está dentro de uma app instalada (Electron ou Tauri). */
export function isDesktopApp(): boolean {
  return isElectronDesktop() || isTauriRuntime();
}

/** Que app está a correr, para diagnóstico e textos («SIGA Desktop 2.0.0»). */
export function desktopRuntimeName(): "electron" | "tauri" | null {
  if (isElectronDesktop()) return "electron";
  if (isTauriRuntime()) return "tauri";
  return null;
}

/**
 * Chama um comando nativo da app. Fora da app recusa: quem chama verifica antes
 * `isDesktopApp()` e tem o seu caminho para o navegador.
 */
export function desktopInvoke<T = unknown>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  // Sem argumentos, a chamada leva só o nome do comando (como fazia o código Tauri).
  const electron = electronBridge();
  if (electron)
    return args === undefined ? electron.invoke<T>(command) : electron.invoke<T>(command, args);
  if (isTauriRuntime())
    return args === undefined ? tauriInvoke<T>(command) : tauriInvoke<T>(command, args);
  return Promise.reject(new Error("Esta função só existe na app SIGA Desktop."));
}
