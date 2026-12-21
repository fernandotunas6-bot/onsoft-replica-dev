import { hashKey, type Query, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { getLocalSnapshot, putLocalSnapshot } from "@/lib/offline/local-sync-store";
import { isNetworkError } from "@/lib/offline/outbox";

/**
 * Cópia de trabalho do posto (SIGA Desktop 2.x): as consultas de que o professor
 * precisa para lançar sem rede ficam guardadas na base local, seladas com o PIN, por
 * escola e por pessoa, com validade. Ao abrir a app sem rede, cada um destes ecrãs volta
 * a ter dados.
 *
 * Diferente de `offline-queries.ts` (localStorage, só anos e períodos): aqui os dados
 * são pessoais (turmas, alunos da chamada), por isso só existem com a base cifrada e
 * nunca no localStorage. Ficam de fora finanças, configurações da escola (IBAN, NIF),
 * calendário e tudo o que não esteja na lista abaixo.
 *
 * Reposição preguiçosa: uma consulta da lista que aparece sem dados, sem rede (ou com
 * falha de rede), é preenchida com a cópia. Assim resiste ao `queryClient.clear()` da
 * troca de sessão: quando o ecrã volta a pedir, volta a encontrar a cópia.
 */

export const SNAPSHOT_DATASET = "queries/v1";
/** Validade da cópia: depois disto é preciso abrir a app com rede. */
export const SNAPSHOT_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Abaixo dos 8 MiB que o posto aceita. */
export const SNAPSHOT_MAX_BYTES = 6 * 1024 * 1024;
const MAX_ENTRIES = 400;
const SAVE_DELAY_MS = 2000;

/** Consultas de trabalho que se guardam (o resto não sai da memória). */
export const SNAPSHOT_QUERY_PREFIXES: readonly (readonly string[])[] = [
  ["auth", "account-context"],
  ["school", "academic-years"],
  ["school", "academic-terms"],
  ["academic", "pedagogical-workspace"],
  ["academic", "teacher-workspace"],
  ["pedagogical-workspace"],
  ["teacher-attendance-sessions"],
  ["attendance-sheet"],
  // Pauta: nota de aprovação do modelo em vigor e trimestres do ano (sem dados pessoais).
  ["academic", "passing-value"],
  ["calendar", "academic-calendar"],
];

type Entry = { queryKey: QueryKey; data: unknown; updatedAt: number };

function isPrimitive(part: unknown) {
  return (
    part === null ||
    typeof part === "string" ||
    (typeof part === "number" && Number.isFinite(part)) ||
    typeof part === "boolean"
  );
}

/** A chave é de uma consulta da lista e, se for da conta, da própria pessoa. */
export function isSnapshotQueryKey(key: QueryKey, actorId: string): boolean {
  if (!Array.isArray(key) || key.length === 0 || key.length > 8) return false;
  if (!key.every(isPrimitive)) return false;
  const allowed = SNAPSHOT_QUERY_PREFIXES.some((prefix) =>
    prefix.every((part, i) => key[i] === part),
  );
  if (!allowed) return false;
  if (key[0] === "auth") return key[2] === actorId;
  return true;
}

/** Lê a cópia guardada; descarta entradas estranhas, de outra pessoa ou vencidas. */
export function parseSnapshot(raw: string | null | undefined, actorId: string, now = Date.now()) {
  const entries = new Map<string, Entry>();
  if (!raw) return entries;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return entries;
  }
  if (!Array.isArray(parsed)) return entries;
  for (const value of parsed.slice(0, MAX_ENTRIES)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const { queryKey, data, updatedAt } = value as Record<string, unknown>;
    if (!Array.isArray(queryKey) || !isSnapshotQueryKey(queryKey, actorId)) continue;
    if (data === undefined || data === null) continue;
    if (typeof updatedAt !== "number" || !Number.isFinite(updatedAt)) continue;
    if (updatedAt > now + 5 * 60_000 || now - updatedAt > SNAPSHOT_TTL_SECONDS * 1000) continue;
    entries.set(hashKey(queryKey), { queryKey, data, updatedAt });
  }
  return entries;
}

/**
 * Junta o que está em memória com o que já estava guardado (o mais recente ganha),
 * corta pela validade e pelo tamanho, e serializa. `null` se não houver nada.
 */
export function buildSnapshot(
  current: Entry[],
  previous: Map<string, Entry>,
  now = Date.now(),
): string | null {
  const merged = new Map(previous);
  for (const entry of current) {
    const hash = hashKey(entry.queryKey);
    const old = merged.get(hash);
    if (!old || old.updatedAt <= entry.updatedAt) merged.set(hash, entry);
  }
  const fresh = [...merged.values()]
    .filter((entry) => now - entry.updatedAt <= SNAPSHOT_TTL_SECONDS * 1000)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_ENTRIES);
  const kept: Entry[] = [];
  let bytes = 2;
  const encoder = new TextEncoder();
  for (const entry of fresh) {
    let size: number;
    try {
      size = encoder.encode(JSON.stringify(entry)).length + 1;
    } catch {
      continue; // dados que não passam a JSON não se guardam
    }
    if (bytes + size > SNAPSHOT_MAX_BYTES) continue;
    bytes += size;
    kept.push(entry);
  }
  return kept.length > 0 ? JSON.stringify(kept) : null;
}

/**
 * Grava já a cópia de trabalho desta escola e pessoa: junta o que está em memória ao que
 * estava guardado. Devolve quantas consultas ficaram guardadas (0 se não havia nada).
 * `stillCurrent` confirma, depois da leitura, que a escola não mudou entretanto.
 */
export async function saveOfflineSnapshot(
  queryClient: QueryClient,
  scope: { schoolId: string; actorId: string },
  stillCurrent: () => boolean = () => true,
): Promise<number> {
  const current: Entry[] = [];
  for (const query of queryClient.getQueryCache().getAll() as Query[]) {
    if (query.state.status !== "success" || query.state.data === undefined) continue;
    // Partes por preencher (`undefined`) ficam `null`, como no JSON: o `hashKey` do
    // TanStack trata as duas da mesma forma, por isso a reposição reencontra a chave.
    const queryKey = query.queryKey.map((part) => (part === undefined ? null : part));
    if (!isSnapshotQueryKey(queryKey, scope.actorId)) continue;
    current.push({ queryKey, data: query.state.data, updatedAt: query.state.dataUpdatedAt });
  }
  if (current.length === 0) return 0;
  const previous = await getLocalSnapshot({
    schoolId: scope.schoolId,
    actorId: scope.actorId,
    dataset: SNAPSHOT_DATASET,
  }).catch(() => null);
  if (!stillCurrent()) return 0;
  const value = buildSnapshot(current, parseSnapshot(previous?.value, scope.actorId));
  if (!value) return 0;
  await putLocalSnapshot({
    schoolId: scope.schoolId,
    actorId: scope.actorId,
    dataset: SNAPSHOT_DATASET,
    value,
    ttlSeconds: SNAPSHOT_TTL_SECONDS,
  });
  return (JSON.parse(value) as unknown[]).length;
}

type Deps = {
  schoolId: () => string | null;
  actorId: () => Promise<string | null>;
  online?: () => boolean;
};

/** Liga a cópia de trabalho. Devolve a função que a desliga. */
export function startOfflineSnapshots(queryClient: QueryClient, deps: Deps) {
  const online =
    deps.online ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
  let loaded: { scope: string; entries: Map<string, Entry> } | null = null;
  let loading: Promise<void> | null = null;
  let fillScheduled = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  /** Consultas repostas da cópia: voltam a ler do servidor quando a rede voltar. */
  const restored = new Map<string, QueryKey>();
  let resyncPending = false;

  const scopeNow = async () => {
    const schoolId = deps.schoolId();
    const actorId = await deps.actorId();
    return schoolId && actorId ? { schoolId, actorId, key: `${schoolId}|${actorId}` } : null;
  };

  const fill = (entries: Map<string, Entry>) => {
    for (const query of queryClient.getQueryCache().getAll()) {
      if (query.state.data !== undefined) continue;
      const hash = hashKey(query.queryKey);
      const entry = entries.get(hash);
      if (!entry) continue;
      queryClient.setQueryData(query.queryKey, entry.data, { updatedAt: entry.updatedAt });
      restored.set(hash, query.queryKey);
      resyncPending = true;
    }
  };

  /** Lê a cópia desta escola e pessoa (uma vez) e preenche o que estiver vazio. */
  const restore = () => {
    loading ??= (async () => {
      const scope = await scopeNow();
      if (!scope || stopped) return;
      if (loaded?.scope !== scope.key) {
        const snapshot = await getLocalSnapshot({
          schoolId: scope.schoolId,
          actorId: scope.actorId,
          dataset: SNAPSHOT_DATASET,
        }).catch(() => null);
        // A escola pode ter mudado enquanto se lia.
        if (stopped || deps.schoolId() !== scope.schoolId) return;
        loaded = { scope: scope.key, entries: parseSnapshot(snapshot?.value, scope.actorId) };
      }
      fill(loaded.entries);
    })().finally(() => {
      loading = null;
    });
    return loading;
  };

  const scheduleRestore = () => {
    if (fillScheduled) return;
    fillScheduled = true;
    setTimeout(() => {
      fillScheduled = false;
      void restore();
    }, 0);
  };

  const save = async () => {
    const scope = await scopeNow();
    if (!scope || stopped) return;
    await saveOfflineSnapshot(
      queryClient,
      scope,
      () => !stopped && deps.schoolId() === scope.schoolId,
    )
      // Cofre fechado ou disco cheio: a app continua sem cópia.
      .catch(() => undefined);
    loaded = null; // a próxima reposição lê a versão nova
  };

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;
    if (!SNAPSHOT_QUERY_PREFIXES.some((prefix) => prefix.every((part, i) => key[i] === part))) {
      return;
    }
    if (event.type === "added" || event.type === "observerAdded") {
      if (!online() && event.query.state.data === undefined) scheduleRestore();
      return;
    }
    if (event.type !== "updated") return;
    if (event.action.type === "error") {
      if (event.query.state.data === undefined && isNetworkError(event.action.error)) {
        scheduleRestore();
      }
      return;
    }
    // `manual` é a reposição da cópia (setQueryData); sem ele, veio do servidor.
    if (event.action.type === "success" && !event.action.manual) {
      restored.delete(hashKey(key));
      // Rede local sem Internet: quando a Internet volta não há evento `online`. A primeira
      // resposta do servidor depois de uma reposição faz reler o resto, uma vez.
      if (resyncPending && online()) resync();
    }
    if (event.action.type === "success" && online()) {
      // A escola do momento da resposta tem de ser a mesma quando se grava.
      const schoolAtQuery = deps.schoolId();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        if (deps.schoolId() === schoolAtQuery) void save();
      }, SAVE_DELAY_MS);
    }
  });

  /**
   * A rede voltou: o que se mostrou da cópia volta já a ler do servidor (o servidor ganha
   * sempre), sem esperar que fique «velho». As respostas novas regravam a cópia.
   */
  const resync = () => {
    resyncPending = false;
    // Só sai da lista com uma resposta do servidor: se a rede «voltar» sem Internet, a
    // próxima volta tenta de novo. Um pedido já em curso não é cancelado.
    for (const queryKey of restored.values()) {
      void queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false });
    }
  };
  const hasWindow = typeof window !== "undefined";
  if (hasWindow) window.addEventListener("online", resync);

  if (!online()) scheduleRestore();

  return () => {
    stopped = true;
    clearTimeout(saveTimer);
    unsubscribe();
    if (hasWindow) window.removeEventListener("online", resync);
  };
}
