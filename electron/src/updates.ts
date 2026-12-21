/**
 * Actualizações da app (`check_app_update`, `install_app_update`), pelas releases
 * publicadas no GitHub (electron-updater, `latest.yml` com SHA-512 de cada instalador).
 *
 * Mesmas regras da app Tauri: procurar não instala; instalar só quando a pessoa carrega
 * em «Instalar e reiniciar», e nunca com lançamentos no cofre offline (verificado aqui,
 * no processo principal, antes de descarregar e outra vez antes de instalar).
 * Rascunhos de release não chegam às escolas.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { autoUpdater } from "electron-updater";
import { CommandError } from "./validation";

export type AppUpdate = {
  configured: boolean;
  available: boolean;
  version: string | null;
  notes: string | null;
};

/** O electron-builder só deixa `app-update.yml` nas versões publicadas com actualizações. */
export function updatesConfigured(): boolean {
  return app.isPackaged && existsSync(join(process.resourcesPath, "app-update.yml"));
}

let prepared = false;
function prepare() {
  if (prepared) return;
  prepared = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = null;
}

function releaseNotes(notes: unknown): string | null {
  if (typeof notes === "string") return notes;
  if (Array.isArray(notes)) {
    return notes
      .map((note) => (typeof note?.note === "string" ? note.note : ""))
      .filter(Boolean)
      .join("\n\n");
  }
  return null;
}

export async function checkAppUpdate(): Promise<AppUpdate> {
  if (!updatesConfigured()) {
    return { configured: false, available: false, version: null, notes: null };
  }
  prepare();
  let result: Awaited<ReturnType<typeof autoUpdater.checkForUpdates>>;
  try {
    result = await autoUpdater.checkForUpdates();
  } catch (error) {
    throw new CommandError(
      `Não foi possível verificar se há versão nova: ${(error as Error).message}`,
    );
  }
  if (!result?.isUpdateAvailable) {
    return { configured: true, available: false, version: null, notes: null };
  }
  return {
    configured: true,
    available: true,
    version: result.updateInfo.version,
    notes: releaseNotes(result.updateInfo.releaseNotes),
  };
}

/** `ensureSafe` recusa com lançamentos por enviar ou cofre fechado (`ensureUpdateSafe`). */
export async function installAppUpdate(ensureSafe: () => void): Promise<void> {
  if (!updatesConfigured()) {
    throw new CommandError("As actualizações automáticas não estão configuradas nesta versão.");
  }
  ensureSafe();
  prepare();
  const result = await autoUpdater.checkForUpdates().catch((error: Error) => {
    throw new CommandError(`Não foi possível verificar se há versão nova: ${error.message}`);
  });
  if (!result?.isUpdateAvailable) throw new CommandError("Já tem a versão mais recente do SIGA.");
  try {
    await autoUpdater.downloadUpdate();
  } catch (error) {
    throw new CommandError(
      `Não foi possível descarregar a versão nova: ${(error as Error).message}`,
    );
  }
  // Revalidar depois da descarga, imediatamente antes de instalar.
  ensureSafe();
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
}
