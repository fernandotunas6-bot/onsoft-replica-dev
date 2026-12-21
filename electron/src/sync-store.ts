/**
 * Fila de envio e cópias de dados do posto, na base local cifrada (esquema v2,
 * `desktop/local-db/0002_sync_store.sql`). É a parte local do modo offline: o portal
 * guarda aqui o que lança sem rede e o que precisa para voltar a abrir sem rede.
 *
 * Duas camadas de protecção, como o cofre:
 *  - a base inteira é SQLCipher, com chave guardada pela conta do computador;
 *  - os dados escolares (rótulos, lançamentos, motivos, cópias) vão selados com
 *    AES-256-GCM por uma subchave do cofre do posto, que só existe depois do PIN.
 *    Quem copia a base e a chave do sistema continua sem os ler.
 * O AAD de cada envelope liga-o à escola, à pessoa e ao envio ou conjunto: trocar
 * linhas entre escolas ou pessoas falha a verificação.
 *
 * Nenhum comando recebe SQL: só operações com finalidade e entradas validadas aqui.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3-multiple-ciphers";
import { CommandError, utf8Bytes } from "./validation";

export const OUTBOX_KINDS = ["attendance.submit", "grades.term"] as const;
export type OutboxKind = (typeof OUTBOX_KINDS)[number];
export const DELIVERY_STATES = ["pending", "sending", "needs_verification"] as const;
export type DeliveryState = (typeof DELIVERY_STATES)[number];

/** Um lançamento da fila, no formato do portal (`src/lib/offline/outbox.ts`). */
export type OutboxRecord = {
  id: string;
  kind: OutboxKind;
  userId: string;
  schoolId?: string;
  deviceId?: string;
  label: string;
  /** Normalmente um objecto; o portal marca como inválido o que não for (`flushOutbox`). */
  variables: unknown;
  createdAt: string;
  deliveryState?: DeliveryState;
  failedReason?: string;
  receiptProtected?: boolean;
};

/** Limites: muito acima do antigo cofre (60 KiB), mas sem deixar a base crescer sem fim. */
export const MAX_OUTBOX_ITEMS = 2000;
export const MAX_OUTBOX_ITEM_BYTES = 512 * 1024;
export const MAX_OUTBOX_TOTAL_BYTES = 16 * 1024 * 1024;
export const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024;
export const MAX_SNAPSHOTS = 200;
export const MIN_SNAPSHOT_TTL_SECONDS = 60;
export const MAX_SNAPSHOT_TTL_SECONDS = 30 * 24 * 60 * 60;

const ID = /^[A-Za-z0-9-]{1,128}$/;
const DATASET = /^[a-z0-9][a-z0-9._:/-]{0,99}$/;
const MAX_LABEL = 500;
const MAX_REASON = 16_000;
const AAD_PREFIX = "siga-sync/1";

/** Subchaves do cofre aberto: cifra e HMAC. Quem as pede limpa-as depois. */
export type SyncKeys = { enc: Buffer; mac: Buffer };

export type SnapshotValue = { value: string; savedAt: string; expiresAt: string };

type OutboxRow = {
  op_id: string;
  kind: OutboxKind;
  actor_id: string;
  school_id: string | null;
  device_id: string | null;
  created_at: string;
  seq: number;
  payload: Buffer;
  payload_mac: string;
  delivery_state: DeliveryState | null;
  receipt_protected: number;
  failure: Buffer | null;
};

export class SyncStore {
  constructor(
    private readonly db: Database.Database,
    private readonly keys: () => SyncKeys,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** UUID do posto, criado na primeira vez. Não precisa do cofre: não é segredo. */
  deviceId(): string {
    this.db
      .prepare("INSERT OR IGNORE INTO sync_device (id, device_id, created_at) VALUES (1, ?, ?)")
      .run(randomUUID(), this.now().toISOString());
    const row = this.db.prepare("SELECT device_id FROM sync_device WHERE id = 1").get() as {
      device_id: string;
    };
    return row.device_id;
  }

  /** Quantos lançamentos há por enviar ou por verificar (para o actualizador). */
  outboxCount(): number {
    const row = this.db.prepare("SELECT count(*) AS n FROM sync_outbox").get() as { n: number };
    return Number(row.n);
  }

  /** A fila inteira, pela ordem em que foi lançada. Exige o cofre aberto. */
  outboxLoad(): OutboxRecord[] {
    const rows = this.db.prepare("SELECT * FROM sync_outbox ORDER BY seq").all() as OutboxRow[];
    if (rows.length === 0) return [];
    return this.withKeys((keys) =>
      rows.map((row) => {
        let content: { label: string; variables: unknown };
        let failedReason: string | undefined;
        try {
          content = JSON.parse(open(keys.enc, row.payload, outboxAad(row)).toString("utf8"));
          failedReason = row.failure
            ? open(keys.enc, row.failure, `${outboxAad(row)}|failure`).toString("utf8")
            : undefined;
        } catch {
          // Selado com outra chave (cofre recriado) ou adulterado: falhar fechado.
          throw new CommandError(
            "A fila guardada neste computador não abre com este cofre. Não a apague; peça assistência para recuperar os lançamentos.",
          );
        }
        return compact({
          id: row.op_id,
          kind: row.kind,
          userId: row.actor_id,
          schoolId: row.school_id ?? undefined,
          deviceId: row.device_id ?? undefined,
          label: content.label,
          variables: content.variables,
          createdAt: row.created_at,
          deliveryState: row.delivery_state ?? undefined,
          failedReason,
          receiptProtected: row.receipt_protected === 1 ? true : undefined,
        });
      }),
    );
  }

  /**
   * Grava a fila inteira (o portal manda sempre a lista completa), numa transacção:
   * acrescenta os novos, actualiza o estado dos que já cá estão e retira os que saíram.
   * Um envio guardado não muda de origem nem de dados: isso é recusado.
   */
  outboxSave(raw: unknown): void {
    const items = validOutbox(raw);
    this.withKeys((keys) => {
      const existing = new Map(
        (this.db.prepare("SELECT * FROM sync_outbox").all() as OutboxRow[]).map((row) => [
          row.op_id,
          row,
        ]),
      );
      const insert = this.db.prepare(
        `INSERT INTO sync_outbox (op_id, kind, actor_id, school_id, device_id, created_at, seq,
           payload, payload_mac, delivery_state, receipt_protected, failure, updated_at)
         VALUES (@op_id, @kind, @actor_id, @school_id, @device_id, @created_at, @seq,
           @payload, @payload_mac, @delivery_state, @receipt_protected, @failure, @updated_at)`,
      );
      const update = this.db.prepare(
        `UPDATE sync_outbox SET delivery_state = ?, receipt_protected = ?, failure = ?, updated_at = ?
         WHERE op_id = ?`,
      );
      const remove = this.db.prepare("DELETE FROM sync_outbox WHERE op_id = ?");
      const maxSeq = this.db.prepare("SELECT coalesce(max(seq), 0) AS s FROM sync_outbox");

      this.db
        .transaction(() => {
          let seq = Number((maxSeq.get() as { s: number }).s);
          const stamp = this.now().toISOString();
          const keep = new Set<string>();
          for (const item of items) {
            keep.add(item.id);
            const content = canonicalJson({ label: item.label, variables: item.variables });
            const mac = createHmac("sha256", keys.mac).update(content).digest("hex");
            const row = existing.get(item.id);
            const provenance = {
              op_id: item.id,
              kind: item.kind,
              actor_id: item.userId,
              school_id: item.schoolId ?? null,
              device_id: item.deviceId ?? null,
              created_at: item.createdAt,
            };
            const aad = outboxAad(provenance);
            const failure = item.failedReason
              ? seal(keys.enc, Buffer.from(item.failedReason, "utf8"), `${aad}|failure`)
              : null;
            const state = item.deliveryState ?? null;
            const protectedFlag = item.receiptProtected ? 1 : 0;
            if (row) {
              if (
                row.kind !== provenance.kind ||
                row.actor_id !== provenance.actor_id ||
                row.school_id !== provenance.school_id ||
                row.device_id !== provenance.device_id ||
                row.created_at !== provenance.created_at ||
                row.payload_mac !== mac
              ) {
                throw new CommandError(
                  "Um lançamento guardado não pode mudar de origem nem de dados.",
                );
              }
              update.run(state, protectedFlag, failure, stamp, item.id);
            } else {
              seq += 1;
              insert.run({
                ...provenance,
                seq,
                payload: seal(keys.enc, Buffer.from(content, "utf8"), aad),
                payload_mac: mac,
                delivery_state: state,
                receipt_protected: protectedFlag,
                failure,
                updated_at: stamp,
              });
            }
          }
          for (const id of existing.keys()) if (!keep.has(id)) remove.run(id);
        })
        .immediate();
    });
  }

  /** Cópia de dados de uma pessoa numa escola; `null` se não houver ou tiver expirado. */
  snapshotGet(raw: unknown): SnapshotValue | null {
    const { schoolId, actorId, dataset } = snapshotScope(raw);
    const row = this.db
      .prepare(
        "SELECT value, saved_at, expires_at FROM sync_snapshots WHERE school_id = ? AND actor_id = ? AND dataset = ?",
      )
      .get(schoolId, actorId, dataset) as
      { value: Buffer; saved_at: string; expires_at: string } | undefined;
    if (!row) return null;
    const now = this.now().getTime();
    const expires = Date.parse(row.expires_at);
    const saved = Date.parse(row.saved_at);
    // Expirada, ou com hora de gravação no futuro (relógio mexido): não serve.
    if (!(expires > now) || !(saved <= now + 5 * 60_000)) {
      this.db
        .prepare("DELETE FROM sync_snapshots WHERE school_id = ? AND actor_id = ? AND dataset = ?")
        .run(schoolId, actorId, dataset);
      return null;
    }
    return this.withKeys((keys) => {
      try {
        const aad = snapshotAad(schoolId, actorId, dataset, row.saved_at, row.expires_at);
        return {
          value: open(keys.enc, row.value, aad).toString("utf8"),
          savedAt: row.saved_at,
          expiresAt: row.expires_at,
        };
      } catch {
        // Selada com outro cofre: não se lê nem se aproveita.
        this.db
          .prepare(
            "DELETE FROM sync_snapshots WHERE school_id = ? AND actor_id = ? AND dataset = ?",
          )
          .run(schoolId, actorId, dataset);
        return null;
      }
    });
  }

  /** Guarda (ou substitui) a cópia de dados, selada e com validade. */
  snapshotPut(raw: unknown): SnapshotValue {
    const scope = snapshotScope(raw);
    const args = raw as Record<string, unknown>;
    if (typeof args.value !== "string" || args.value.length === 0) {
      throw new CommandError("Cópia de dados inválida.");
    }
    if (utf8Bytes(args.value) > MAX_SNAPSHOT_BYTES) {
      throw new CommandError("A cópia de dados é demasiado grande para guardar neste computador.");
    }
    const ttl = args.ttlSeconds;
    if (
      typeof ttl !== "number" ||
      !Number.isInteger(ttl) ||
      ttl < MIN_SNAPSHOT_TTL_SECONDS ||
      ttl > MAX_SNAPSHOT_TTL_SECONDS
    ) {
      throw new CommandError("Validade da cópia de dados inválida.");
    }
    const now = this.now();
    const savedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();
    const value = args.value;
    this.withKeys((keys) => {
      const aad = snapshotAad(scope.schoolId, scope.actorId, scope.dataset, savedAt, expiresAt);
      const sealed = seal(keys.enc, Buffer.from(value, "utf8"), aad);
      this.db
        .transaction(() => {
          this.db
            .prepare(
              `INSERT INTO sync_snapshots (school_id, actor_id, dataset, value, saved_at, expires_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT (school_id, actor_id, dataset)
               DO UPDATE SET value = excluded.value, saved_at = excluded.saved_at, expires_at = excluded.expires_at`,
            )
            .run(scope.schoolId, scope.actorId, scope.dataset, sealed, savedAt, expiresAt);
          // Limite de cópias: saem primeiro as expiradas, depois as mais antigas.
          this.db.prepare("DELETE FROM sync_snapshots WHERE expires_at <= ?").run(savedAt);
          this.db
            .prepare(
              `DELETE FROM sync_snapshots WHERE rowid IN (
                 SELECT rowid FROM sync_snapshots ORDER BY saved_at DESC LIMIT -1 OFFSET ?)`,
            )
            .run(MAX_SNAPSHOTS);
        })
        .immediate();
    });
    return { value, savedAt, expiresAt };
  }

  /** Apaga cópias de dados: de uma pessoa, de uma escola, das duas, ou todas. */
  snapshotClear(raw: unknown): number {
    const args = (raw ?? {}) as Record<string, unknown>;
    const actorId = optionalId(args.actorId, "Pessoa inválida.");
    const schoolId = optionalId(args.schoolId, "Escola inválida.");
    const result = this.db
      .prepare(
        "DELETE FROM sync_snapshots WHERE (? IS NULL OR actor_id = ?) AND (? IS NULL OR school_id = ?)",
      )
      .run(actorId ?? null, actorId ?? null, schoolId ?? null, schoolId ?? null);
    return result.changes;
  }

  /**
   * «Esqueci o PIN»: o cofre novo tem outra chave e nada do que está aqui se voltaria a
   * ler. Apaga a fila e as cópias (a identidade do posto fica).
   */
  clearSealed(): void {
    this.db
      .transaction(() => {
        this.db.prepare("DELETE FROM sync_outbox").run();
        this.db.prepare("DELETE FROM sync_snapshots").run();
      })
      .immediate();
  }

  private withKeys<T>(run: (keys: SyncKeys) => T): T {
    const keys = this.keys();
    try {
      return run(keys);
    } finally {
      keys.enc.fill(0);
      keys.mac.fill(0);
    }
  }
}

function outboxAad(row: {
  op_id: string;
  kind: string;
  actor_id: string;
  school_id: string | null;
  created_at: string;
}): string {
  return [
    AAD_PREFIX,
    "outbox",
    row.op_id,
    row.kind,
    row.actor_id,
    row.school_id ?? "",
    row.created_at,
  ].join("|");
}

function snapshotAad(
  schoolId: string,
  actorId: string,
  dataset: string,
  savedAt: string,
  expiresAt: string,
): string {
  return [AAD_PREFIX, "snapshot", schoolId, actorId, dataset, savedAt, expiresAt].join("|");
}

/** iv (12) ‖ tag (16) ‖ texto cifrado. */
function seal(key: Buffer, plain: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  plain.fill(0);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]);
}

function open(key: Buffer, sealed: Buffer, aad: string): Buffer {
  if (sealed.length < 28) throw new Error("curto");
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(sealed.subarray(12, 28));
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
}

/** JSON com as chaves ordenadas: os mesmos dados dão sempre o mesmo HMAC. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

function compact(record: OutboxRecord): OutboxRecord {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  ) as OutboxRecord;
}

function requiredId(value: unknown, message: string): string {
  if (typeof value !== "string" || !ID.test(value)) throw new CommandError(message);
  return value;
}

function optionalId(value: unknown, message: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return requiredId(value, message);
}

function snapshotScope(raw: unknown): { schoolId: string; actorId: string; dataset: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CommandError("Argumentos inválidos.");
  }
  const args = raw as Record<string, unknown>;
  const dataset = args.dataset;
  if (typeof dataset !== "string" || !DATASET.test(dataset)) {
    throw new CommandError("Conjunto de dados inválido.");
  }
  return {
    schoolId: requiredId(args.schoolId, "Escola inválida."),
    actorId: requiredId(args.actorId, "Pessoa inválida."),
    dataset,
  };
}

/** As mesmas regras do portal (`vaultOutboxStorage`), mais limites de tamanho. */
export function validOutbox(raw: unknown): OutboxRecord[] {
  const args = raw as Record<string, unknown> | null;
  const items = args && typeof args === "object" ? args.items : undefined;
  if (!Array.isArray(items)) throw new CommandError("Fila inválida.");
  if (items.length > MAX_OUTBOX_ITEMS) {
    throw new CommandError(
      "Há demasiadas alterações por enviar para guardar neste computador. Ligue-se à Internet para as enviar.",
    );
  }
  const seen = new Set<string>();
  let total = 0;
  return items.map((value) => {
    const invalid = new CommandError("Fila inválida.");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid;
    const item = value as Record<string, unknown>;
    const id = requiredId(item.id, "Fila inválida.");
    if (seen.has(id)) throw invalid;
    seen.add(id);
    if (!OUTBOX_KINDS.includes(item.kind as OutboxKind)) throw invalid;
    const userId = requiredId(item.userId, "Fila inválida.");
    const schoolId = optionalId(item.schoolId, "Fila inválida.");
    const deviceId = optionalId(item.deviceId, "Fila inválida.");
    if (typeof item.label !== "string" || item.label.length > MAX_LABEL) throw invalid;
    // Entradas antigas do cofre podem ter dados estragados: passam como estão, e o
    // portal marca-as como inválidas em vez de as enviar. Só não se aceita «nada».
    if (item.variables === undefined) throw invalid;
    if (
      typeof item.createdAt !== "string" ||
      item.createdAt.length === 0 ||
      item.createdAt.length > 40
    ) {
      throw invalid;
    }
    if (
      item.deliveryState !== undefined &&
      !DELIVERY_STATES.includes(item.deliveryState as DeliveryState)
    ) {
      throw invalid;
    }
    if (
      item.failedReason !== undefined &&
      (typeof item.failedReason !== "string" || item.failedReason.length > MAX_REASON)
    ) {
      throw invalid;
    }
    if (item.receiptProtected !== undefined && typeof item.receiptProtected !== "boolean") {
      throw invalid;
    }
    const size = utf8Bytes(canonicalJson({ label: item.label, variables: item.variables }));
    total += size;
    if (size > MAX_OUTBOX_ITEM_BYTES || total > MAX_OUTBOX_TOTAL_BYTES) {
      throw new CommandError(
        "Há demasiadas alterações por enviar para guardar neste computador. Ligue-se à Internet para as enviar.",
      );
    }
    return compact({
      id,
      kind: item.kind as OutboxKind,
      userId,
      schoolId,
      deviceId,
      label: item.label,
      variables: item.variables,
      createdAt: item.createdAt,
      deliveryState: item.deliveryState as DeliveryState | undefined,
      failedReason: item.failedReason as string | undefined,
      receiptProtected: item.receiptProtected as boolean | undefined,
    });
  });
}
