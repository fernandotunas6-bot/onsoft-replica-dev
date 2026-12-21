import { desktopInvoke, isElectronDesktop } from "@/lib/desktop-runtime";
import type { OutboxItem, OutboxStorage } from "@/lib/offline/outbox";

/**
 * Base local do SIGA Desktop 2.x (Electron): a fila de envio e as cópias de dados do
 * posto, na base SQLCipher, seladas com o PIN (`electron/src/sync-store.ts`).
 *
 * O portal só chama comandos com finalidade (`sync_*`); nunca envia SQL. Na app Tauri
 * (1.x) e nas versões 2.x anteriores a estes comandos, `localSyncStatus()` dá `null`
 * e tudo continua no cofre, como antes.
 */

export type LocalSyncStatus = {
  available: true;
  /** UUID desta instalação; segue com cada lançamento (recibo `device_id`). */
  deviceId: string;
  outboxCount: number;
};

/** Muito acima dos 60 KiB do cofre; o posto valida também (16 MiB, 512 KiB por envio). */
export const LOCAL_OUTBOX_MAX_BYTES = 12 * 1024 * 1024;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A base local deste posto, se a app a tiver; `null` no navegador e na app Tauri. */
export async function localSyncStatus(): Promise<LocalSyncStatus | null> {
  if (!isElectronDesktop()) return null;
  try {
    const status = await desktopInvoke<LocalSyncStatus>("sync_status");
    if (
      status?.available !== true ||
      typeof status.deviceId !== "string" ||
      !UUID.test(status.deviceId)
    ) {
      return null;
    }
    return status;
  } catch {
    // App sem estes comandos, ou base que não abre (ex.: Linux sem chaveiro): fica o cofre.
    return null;
  }
}

/** A fila de envio na base local (substitui a chave `siga.offline-outbox` do cofre). */
export function localSyncOutboxStorage(): OutboxStorage {
  return {
    maxBytes: LOCAL_OUTBOX_MAX_BYTES,
    async load() {
      const items = await desktopInvoke<OutboxItem[]>("sync_outbox_load");
      if (!Array.isArray(items)) {
        throw new Error(
          "A fila offline guardada neste computador não pôde ser lida. Não a substitua; peça assistência para recuperar os lançamentos.",
        );
      }
      return items;
    },
    async save(items) {
      await desktopInvoke("sync_outbox_save", { items });
    },
  };
}

/**
 * Passa a fila do cofre para a base local, sem perder nada:
 *  1. lê o cofre (se falhar, pára: nada muda);
 *  2. junta à base o que ainda lá não está, pela ordem do cofre;
 *  3. relê a base e confirma que estão todos;
 *  4. só então esvazia a chave do cofre.
 * A meio de uma falha, a mesma entrada pode ficar nos dois sítios; a próxima passagem
 * reconhece-a pelo id e não a duplica.
 */
export async function moveVaultOutboxToLocal(
  vault: OutboxStorage,
  local: OutboxStorage,
): Promise<number> {
  const fromVault = await vault.load();
  if (fromVault.length === 0) return 0;
  const current = await local.load();
  const known = new Set(current.map((item) => item.id));
  const missing = fromVault.filter((item) => !known.has(item.id));
  if (missing.length > 0) await local.save([...current, ...missing]);
  const saved = new Set((await local.load()).map((item) => item.id));
  if (!fromVault.every((item) => saved.has(item.id))) {
    throw new Error(
      "A fila do cofre não passou completa para a base deste computador. Nada foi apagado; peça assistência.",
    );
  }
  await vault.save([]);
  return missing.length;
}

/** Uma cópia de dados guardada no posto. */
export type LocalSnapshot = { value: string; savedAt: string; expiresAt: string };

type SnapshotScope = { schoolId: string; actorId: string; dataset: string };

export function getLocalSnapshot(scope: SnapshotScope): Promise<LocalSnapshot | null> {
  return desktopInvoke<LocalSnapshot | null>("sync_snapshot_get", scope);
}

export function putLocalSnapshot(
  scope: SnapshotScope & { value: string; ttlSeconds: number },
): Promise<LocalSnapshot> {
  return desktopInvoke<LocalSnapshot>("sync_snapshot_put", scope);
}

/** Apaga as cópias de uma pessoa (ou de todas, sem argumentos). Nunca lança. */
export async function clearLocalSnapshots(filter: { actorId?: string } = {}): Promise<void> {
  if (!isElectronDesktop()) return;
  try {
    await desktopInvoke("sync_snapshot_clear", filter);
  } catch {
    // App sem a base local: não há cópias para apagar.
  }
}
