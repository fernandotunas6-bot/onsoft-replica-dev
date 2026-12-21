import type { QueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { readStoredActiveSchool } from "@/features/auth/active-school";
import { desktopVault, isDesktopSessionRuntime } from "@/lib/desktop-session-vault";
import {
  localSyncOutboxStorage,
  localSyncStatus,
  moveVaultOutboxToLocal,
} from "@/lib/offline/local-sync-store";
import { enableOutbox, vaultOutboxStorage, type OutboxStorage } from "@/lib/offline/outbox";
import { persistOfflineQueries, restoreOfflineQueries } from "@/lib/offline/offline-queries";
import { startOfflineSnapshots } from "@/lib/offline/offline-snapshots";
import { currentUserId } from "@/lib/offline/outbox-session";

/**
 * Páginas de trabalho que a app desktop prepara para abrir sem rede: início, área
 * pedagógica (chamada e pautas), tesouraria, calendário e alunos.
 */
export const OFFLINE_PAGES = ["/", "/pedagogica", "/tesouraria", "/calendario", "/alunos"];

type ChunkLoader = {
  routesByPath: Record<string, unknown>;
  loadRouteChunk: (route: never) => Promise<unknown>;
};

/**
 * Liga o modo sem rede da app desktop (no navegador não faz nada):
 *  - o Service Worker passa a guardar as páginas e pré-carrega as de trabalho;
 *  - o código JavaScript dessas páginas é carregado já, para abrirem sem rede;
 *  - as consultas da instituição ficam guardadas e repõem-se se a app abrir sem rede;
 *    com a base local (2.x), também as de trabalho (`offline-snapshots.ts`), seladas;
 *  - a fila de envio liga-se quando o PIN abre o cofre: na base local do SIGA Desktop
 *    2.x (Electron), ou no próprio cofre (app Tauri e versões sem a base local).
 */
export function startDesktopOffline(queryClient: QueryClient, router?: ChunkLoader) {
  if (!isDesktopSessionRuntime()) return () => undefined;

  const online = navigator.onLine !== false;
  void enableDesktopPagesOffline();
  if (online && router) void preloadPageCode(router);

  if (!online) restoreOfflineQueries(queryClient, readStoredActiveSchool());
  const stopPersisting = persistOfflineQueries(queryClient, readStoredActiveSchool);

  let stopSnapshots: () => void = () => undefined;
  let stopped = false;
  void desktopVault()
    .then(async (vault) => {
      // A cópia de trabalho só existe com a base local cifrada (nunca no localStorage),
      // e não depende da fila: se esta falhar ao abrir, ler sem rede continua possível.
      if (!stopped && (await localSyncStatus())) {
        stopSnapshots = startOfflineSnapshots(queryClient, {
          schoolId: readStoredActiveSchool,
          actorId: currentUserId,
        });
      }
      await openOutbox(vaultOutboxStorage(vault));
    })
    .catch((error) => {
      // A fila no cofre NÃO foi recuperada: não fingir que está vazia.
      toast.error("Não foi possível abrir a fila offline do computador.", {
        description:
          error instanceof Error ? error.message : "Peça assistência antes de gravar sem rede.",
        duration: Infinity,
      });
    });

  return () => {
    stopped = true;
    stopPersisting();
    stopSnapshots();
  };
}

/**
 * Escolhe onde vive a fila. Com a base local, a fila que estava no cofre passa para lá
 * primeiro (sem perdas: ver `moveVaultOutboxToLocal`). Se a passagem ou a leitura
 * falharem, o erro sobe: falhar fechado, nunca abrir uma fila vazia por cima.
 */
export async function openOutbox(vaultStorage: OutboxStorage) {
  const local = await localSyncStatus();
  if (!local) return enableOutbox(vaultStorage);
  const localQueue = localSyncOutboxStorage();
  await moveVaultOutboxToLocal(vaultStorage, localQueue);
  return enableOutbox(localQueue, { deviceId: local.deviceId });
}

/**
 * Pede ao Service Worker para guardar páginas (e pré-carregar as de trabalho, com rede).
 * Também a cada início de sessão: terminar sessão apaga as caches do SIGA, marca incluída.
 */
export async function enableDesktopPagesOffline() {
  if (!isDesktopSessionRuntime() || !("serviceWorker" in navigator)) return;
  const online = navigator.onLine !== false;
  try {
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({
      type: "SIGA_DESKTOP_OFFLINE",
      paths: online ? OFFLINE_PAGES : [],
    });
  } catch {
    // Sem Service Worker (ex.: WebView sem suporte): só a fila e a cache de consultas.
  }
}

async function preloadPageCode(router: ChunkLoader) {
  for (const path of OFFLINE_PAGES) {
    const route = router.routesByPath[path];
    if (!route) continue;
    await router.loadRouteChunk(route as never).catch(() => undefined);
  }
}
