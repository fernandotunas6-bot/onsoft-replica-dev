/**
 * Ponte entre o portal SIGA e a app (`window.sigaDesktop`). Corre isolada da página
 * (contextIsolation + sandbox) e só se expõe à origem do portal; o processo principal
 * volta a conferir a origem em cada comando.
 */
import { contextBridge, ipcRenderer } from "electron";

function argument(name: string): string {
  const prefix = `--siga-${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? "";
}

const portalOrigin = argument("portal-origin");

if (portalOrigin && window.location.origin === portalOrigin) {
  contextBridge.exposeInMainWorld(
    "sigaDesktop",
    Object.freeze({
      runtime: "electron",
      version: argument("version"),
      platform: process.platform,
      async invoke(command: string, args?: Record<string, unknown>) {
        const result = await ipcRenderer.invoke("siga:invoke", String(command), args ?? {});
        if (result && result.ok === true) return result.value;
        // Como o Tauri: a promessa rejeita com o texto do erro.
        throw typeof result?.error === "string" ? result.error : "Falha no comando nativo.";
      },
    }),
  );
}
