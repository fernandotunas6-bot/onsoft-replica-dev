/**
 * Comandos nativos que o portal SIGA pode pedir, com os mesmos nomes e argumentos da
 * app Tauri. Lista fechada: um nome fora daqui é recusado, e nenhum comando recebe
 * caminhos de ficheiros, SQL ou endereços livres.
 */
import { Notification, shell, type WebContents } from "electron";
import { hardwareBridgeRequest, printThermalReceipt, pulseTurnstileRelay } from "./hardware";
import { openPayflow } from "./internal-pages";
import type { LocalDatabaseStatus } from "./local-db";
import type { PortalStore } from "./store";
import type { SyncStore } from "./sync-store";
import { checkAppUpdate, installAppUpdate } from "./updates";
import { CommandError, externalUrl, notificationText, zoomFactor } from "./validation";
import type { PortalVault } from "./vault";

export type CommandContext = {
  sender: WebContents;
  store: PortalStore;
  vault: PortalVault;
  localDatabase: () => LocalDatabaseStatus;
  /** Fila e cópias na base local; lança o erro da base quando não abre. */
  sync: () => SyncStore;
  /** Se o ficheiro da base local existe (mesmo que agora não abra). */
  localDatabaseExists: () => boolean;
  allowLocalPayflow: boolean;
};

type Args = Record<string, unknown>;
type Handler = (args: Args, ctx: CommandContext) => unknown;

const RUST_OS: Record<string, string> = { win32: "windows", darwin: "macos", linux: "linux" };
const RUST_ARCH: Record<string, string> = { x64: "x86_64", arm64: "aarch64", ia32: "x86" };

export const COMMANDS: Readonly<Record<string, Handler>> = Object.freeze({
  get_system_info: () => ({
    os_type: RUST_OS[process.platform] ?? process.platform,
    arch: RUST_ARCH[process.arch] ?? process.arch,
    is_desktop_native: true,
  }),
  open_external_url: async (args) => {
    await shell.openExternal(externalUrl(args.url));
  },
  hardware_bridge_request: (args) => hardwareBridgeRequest(args),
  pulse_turnstile_relay: (args) => pulseTurnstileRelay(args),
  print_thermal_receipt_native: (args) => printThermalReceipt(args),

  portal_store_get: (args, ctx) => ctx.store.get(args.key),
  portal_store_set: (args, ctx) => ctx.store.set(args.key, args.value),
  portal_store_delete: (args, ctx) => ctx.store.delete(args.key),

  portal_vault_exists: (_args, ctx) => ctx.vault.exists(),
  portal_vault_unlock: (args, ctx) => ctx.vault.unlock(args.password),
  portal_vault_lock: (_args, ctx) => ctx.vault.lock(),
  portal_vault_get: (args, ctx) => ctx.vault.get(args.key),
  portal_vault_set: (args, ctx) => ctx.vault.set(args.key, args.value),
  portal_vault_remove: (args, ctx) => ctx.vault.remove(args.key),
  portal_vault_reset: (_args, ctx) => {
    // A fila e as cópias da base local estavam seladas com a chave deste cofre: com o
    // cofre novo não se voltam a ler. Saem antes dele; se não saírem, o cofre fica.
    if (ctx.localDatabaseExists()) ctx.sync().clearSealed();
    ctx.vault.reset();
  },

  check_app_update: () => checkAppUpdate(),
  install_app_update: (_args, ctx) => installAppUpdate(() => ensureUpdateSafe(ctx)),

  // Modo offline (base local v2): só operações com finalidade, nunca SQL.
  sync_status: (_args, ctx) => {
    const sync = ctx.sync();
    return { available: true, deviceId: sync.deviceId(), outboxCount: sync.outboxCount() };
  },
  sync_outbox_load: (_args, ctx) => ctx.sync().outboxLoad(),
  sync_outbox_save: (args, ctx) => ctx.sync().outboxSave(args),
  sync_snapshot_get: (args, ctx) => ctx.sync().snapshotGet(args),
  sync_snapshot_put: (args, ctx) => ctx.sync().snapshotPut(args),
  sync_snapshot_clear: (args, ctx) => ctx.sync().snapshotClear(args),

  open_payflow: (args, ctx) => openPayflow(args, ctx.allowLocalPayflow),

  // Só no Electron: avisos do sistema e zoom da janela.
  desktop_notify: (args) => {
    const { title, body } = notificationText(args.title, args.body);
    if (!Notification.isSupported()) return false;
    new Notification({ title, body, silent: false }).show();
    return true;
  },
  set_zoom: (args, ctx) => {
    ctx.sender.setZoomFactor(zoomFactor(args.value));
  },
  local_db_status: (_args, ctx) => ctx.localDatabase(),
});

/**
 * Antes de instalar uma versão nova: cofre aberto e sem lançamentos, nem no cofre nem
 * na base local. Se a base existe mas não abre, não se sabe o que lá está: recusa.
 */
export function ensureUpdateSafe(ctx: CommandContext): void {
  ctx.vault.ensureUpdateSafe();
  if (!ctx.localDatabaseExists()) return;
  let pending: number;
  try {
    pending = ctx.sync().outboxCount();
  } catch {
    throw new CommandError(
      "Não foi possível ler a fila deste computador. Peça assistência antes de actualizar.",
    );
  }
  if (pending > 0) {
    throw new CommandError(
      "Existem lançamentos por enviar neste computador. Verifique-os no SIGA antes de actualizar.",
    );
  }
}

export type CommandResult = { ok: true; value: unknown } | { ok: false; error: string };

/**
 * Corre um comando. A resposta leva o erro como texto, como o Tauri: o SIGA web já
 * trata `catch (error)` com mensagens em texto (`String(error)`).
 */
export async function runCommand(
  name: unknown,
  args: unknown,
  ctx: CommandContext,
): Promise<CommandResult> {
  if (typeof name !== "string" || !Object.hasOwn(COMMANDS, name)) {
    return { ok: false, error: "Comando nativo desconhecido." };
  }
  if (args !== undefined && (args === null || typeof args !== "object" || Array.isArray(args))) {
    return { ok: false, error: "Argumentos inválidos." };
  }
  try {
    const value = await COMMANDS[name]((args ?? {}) as Args, ctx);
    return { ok: true, value: value === undefined ? null : value };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
