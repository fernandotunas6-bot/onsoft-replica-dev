/**
 * SIGA Plus para Windows e macOS (Electron).
 *
 * A janela abre o portal SIGA (`https://portal-siga.com`) com a ponte nativa
 * (`window.sigaDesktop`, ver `preload.ts` e `commands.ts`). Sem rede, o Service Worker do
 * SIGA serve as páginas já guardadas e a fila de lançamentos fica no cofre do posto; se
 * a app abrir pela primeira vez sem rede, mostra uma página local que volta a tentar.
 *
 * Segurança: contextIsolation + sandbox em todas as janelas, sem Node na página,
 * navegação restrita ao portal e ao login Google, permissões só para o portal, e cada
 * comando nativo confere a origem de quem o pede.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  safeStorage,
  session,
  shell,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import { runCommand, type CommandContext } from "./commands";
import {
  APP_ID,
  PORTAL_PERMISSIONS,
  WINDOW_TITLE,
  isAllowedNavigation,
  isAllowedPopup,
  resolvePortalUrl,
  resolveSupabaseHost,
} from "./config";
import { registerInternalScheme, serveInternalPages } from "./internal-pages";
import { DB_FILE, LocalDatabase, type LocalDatabaseStatus } from "./local-db";
import { installMenu } from "./menu";
import { PortalStore } from "./store";
import { externalUrl } from "./validation";
import { SyncStore } from "./sync-store";
import { PortalVault, type DeviceProtection } from "./vault";

const portalUrl = resolvePortalUrl(process.env.SIGA_PORTAL_URL, app.isPackaged);
const portalOrigin = portalUrl.origin;
const supabaseHost = resolveSupabaseHost(process.env.SIGA_SUPABASE_HOST, app.isPackaged);
const OFFLINE_PAGE = join(__dirname, "..", "static", "offline.html");

app.setName("SIGA Plus");
// Sandbox em todos os processos. Só em desenvolvimento, com `--no-sandbox` explícito
// (ex.: ensaios num contentor como root), fica desligada; a versão instalada liga-a sempre.
if (app.isPackaged || !process.argv.includes("--no-sandbox")) app.enableSandbox();
registerInternalScheme();
if (process.platform === "win32") app.setAppUserModelId(APP_ID);

// Uma só instância: abrir outra vez traz a janela que já existe para a frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = mainWindow;
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });
  app.whenReady().then(start);
}

let mainWindow: BrowserWindow | null = null;
let context: Omit<CommandContext, "sender"> | null = null;

/** DPAPI (Windows), Keychain (macOS); no Linux só com um chaveiro real, nunca texto simples. */
const deviceProtection: DeviceProtection = {
  available() {
    if (!safeStorage.isEncryptionAvailable()) return false;
    if (process.platform === "linux")
      return safeStorage.getSelectedStorageBackend() !== "basic_text";
    return true;
  },
  protect: (data) => safeStorage.encryptString(data.toString("base64")),
  unprotect: (data) => Buffer.from(safeStorage.decryptString(data), "base64"),
};

let localDatabase: LocalDatabase | null = null;
let syncStore: SyncStore | null = null;

function openLocalDatabase(): LocalDatabase {
  localDatabase ??= LocalDatabase.open(app.getPath("userData"), deviceProtection);
  return localDatabase;
}

/** Fila e cópias do modo offline; as subchaves vêm do cofre aberto com o PIN. */
function openSyncStore(): SyncStore {
  const vault = context?.vault;
  if (!vault) throw new Error("A app ainda está a arrancar.");
  syncStore ??= new SyncStore(openLocalDatabase().db, () => vault.syncKeys());
  return syncStore;
}

function localDatabaseStatus(): LocalDatabaseStatus {
  try {
    return openLocalDatabase().status();
  } catch (error) {
    return {
      ready: false,
      cipher: null,
      schemaVersion: 0,
      expectedSchemaVersion: 0,
      error: (error as Error).message,
    };
  }
}

function senderIsPortal(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  if (!frame || frame !== event.sender.mainFrame) return false;
  if (!mainWindow || event.sender !== mainWindow.webContents) return false;
  try {
    return new URL(frame.url).origin === portalOrigin;
  } catch {
    return false;
  }
}

function openOutside(url: string) {
  try {
    void shell.openExternal(externalUrl(url));
  } catch {
    // Ligação que não pode sair (ex.: file:, javascript:): ignora-se.
  }
}

/**
 * Navegar e redireccionar passam pela mesma regra (análise 23, P3-2): um 302 do servidor
 * também muda a página. Só a moldura principal; os iframes (botão do Google, vídeos) não
 * abrem o navegador.
 */
function guardNavigation(contents: WebContents, allowed: (url: string) => boolean) {
  contents.on("will-navigate", (details) => {
    if (allowed(details.url)) return;
    details.preventDefault();
    openOutside(details.url);
  });
  contents.on("will-redirect", (details) => {
    if (!details.isMainFrame || allowed(details.url)) return;
    details.preventDefault();
    openOutside(details.url);
  });
}

function createMainWindow() {
  const window = new BrowserWindow({
    title: WINDOW_TITLE,
    width: 1280,
    height: 832,
    minWidth: 1024,
    minHeight: 700,
    center: true,
    show: false,
    backgroundColor: "#ffffff",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: true,
      additionalArguments: [
        `--siga-portal-origin=${portalOrigin}`,
        `--siga-version=${app.getVersion()}`,
      ],
    },
  });
  mainWindow = window;
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });

  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedPopup(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
        },
      };
    }
    openOutside(url);
    return { action: "deny" };
  });
  const allowedHere = (url: string) => isAllowedNavigation(url, portalOrigin, supabaseHost);
  guardNavigation(contents, allowedHere);
  // A janela da conta Google segue a mesma regra; o resto abre no navegador do sistema, e
  // ela não abre janelas suas.
  contents.on("did-create-window", (child) => {
    guardNavigation(child.webContents, allowedHere);
    child.webContents.setWindowOpenHandler(({ url }) => {
      openOutside(url);
      return { action: "deny" };
    });
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());

  // Fechar com gravações por enviar: o portal pede, e aqui pergunta-se (o Electron
  // não mostra o aviso do `beforeunload` sozinho).
  contents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: "warning",
      buttons: ["Ficar", "Sair mesmo assim"],
      defaultId: 0,
      cancelId: 0,
      title: "SIGA Plus",
      message: "Há gravações à espera de serem enviadas.",
      detail: "Se sair agora, as que ainda não estão no cofre do computador perdem-se.",
    });
    if (choice === 1) event.preventDefault();
  });

  // Primeira abertura sem rede (ainda sem páginas guardadas): página local que volta a tentar.
  contents.on("did-fail-load", (_event, errorCode, _description, url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    if (url.startsWith("file:")) return;
    void window.loadFile(OFFLINE_PAGE, { query: { portal: portalUrl.href } });
  });

  void window.loadURL(portalUrl.href);
}

function start() {
  installMenu();
  const userData = app.getPath("userData");
  context = {
    store: new PortalStore(join(userData, "siga-portal.json")),
    vault: new PortalVault(join(userData, "siga-portal.vault"), deviceProtection),
    localDatabase: localDatabaseStatus,
    sync: openSyncStore,
    localDatabaseExists: () => existsSync(join(userData, DB_FILE)),
    allowLocalPayflow: !app.isPackaged,
  };

  const portalSession = session.defaultSession;
  serveInternalPages(portalSession);
  portalSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
    let origin = "";
    try {
      origin = new URL(details.requestingUrl).origin;
    } catch {
      origin = "";
    }
    callback(origin === portalOrigin && PORTAL_PERMISSIONS.has(permission));
  });
  portalSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return requestingOrigin === portalOrigin && PORTAL_PERMISSIONS.has(permission);
  });

  ipcMain.handle("siga:invoke", (event, command: unknown, args: unknown) => {
    if (!context || !senderIsPortal(event)) {
      return { ok: false, error: "Pedido recusado: só o portal SIGA usa a app." };
    }
    return runCommand(command, args, { ...context, sender: event.sender });
  });

  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("web-contents-created", (_event, contents) => {
  // Nenhuma janela abre <webview> nem navega para fora sem passar pelas regras acima.
  contents.on("will-attach-webview", (event) => event.preventDefault());
});

app.on("before-quit", () => {
  context?.vault.lock();
  syncStore = null;
  localDatabase?.close();
  localDatabase = null;
});
