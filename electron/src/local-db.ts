/**
 * Base local do posto (SQLCipher) — alicerce do modo offline integral.
 *
 * Segue o contrato de `docs/desktop/LOCAL_SQLITE_FOUNDATION.md`:
 *  - nunca SQLite sem cifra: sem a protecção do sistema para guardar a chave, a base
 *    não se cria; `PRAGMA cipher` tem de responder `sqlcipher` antes de qualquer query;
 *  - chave aleatória de 256 bits por posto, guardada pela conta do computador
 *    (DPAPI/Keychain via `safeStorage`), nunca no JavaScript do portal nem em logs;
 *  - migrações numa transacção, com `user_version`; versões desconhecidas recusam-se;
 *  - o portal não recebe SQL: só comandos com finalidade (por agora, o diagnóstico).
 *
 * A v2 (`0002_sync_store.sql`) traz a fila de envio e as cópias de dados do posto,
 * sempre seladas com uma subchave do cofre (`sync-store.ts`). As tabelas-esboço da v1
 * saem nessa migração, e só se estiverem vazias.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import schemaV1 from "../../desktop/local-db/0001_offline_metadata.sql";
import schemaV2 from "../../desktop/local-db/0002_sync_store.sql";
import { writeFileAtomic } from "./files";
import type { DeviceProtection } from "./vault";

export const DB_FILE = "siga-local.db";
export const KEY_FILE = "siga-local.key";

/** Tabelas do esboço v1, que nenhuma versão da app chegou a preencher. */
export const V1_DRAFT_TABLES = [
  "offline_receipts",
  "offline_conflicts",
  "offline_tombstones",
  "offline_cursors",
  "offline_outbox",
  "offline_contexts",
] as const;

/**
 * v2: retira o esboço v1 e cria a fila e as cópias. Se alguma tabela v1 tiver linhas,
 * recusa (a transacção desfaz-se e a base fica como estava): nunca se apagam dados.
 */
function upgradeToV2(db: Database.Database) {
  for (const table of V1_DRAFT_TABLES) {
    const row = db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number };
    if (Number(row.n) > 0) {
      throw new LocalDatabaseError(
        `A base local tem dados na tabela ${table} e não foi actualizada. Peça assistência.`,
      );
    }
  }
  for (const table of V1_DRAFT_TABLES) db.exec(`DROP TABLE ${table}`);
  db.exec(schemaV2);
}

type Migration = string | ((db: Database.Database) => void);

/** Migrações por ordem: a posição + 1 é o `user_version` que cada uma deixa. */
export const MIGRATIONS: readonly Migration[] = [schemaV1, upgradeToV2];
export const SCHEMA_VERSION = MIGRATIONS.length;

export type LocalDatabaseStatus = {
  ready: boolean;
  cipher: string | null;
  schemaVersion: number;
  expectedSchemaVersion: number;
  error?: string;
};

export class LocalDatabaseError extends Error {}

export class LocalDatabase {
  private constructor(readonly db: Database.Database) {}

  /** Abre (ou cria) a base cifrada na pasta de dados da app. */
  static open(dir: string, device: DeviceProtection): LocalDatabase {
    const key = loadOrCreateKey(dir, device);
    const db = new Database(join(dir, DB_FILE));
    try {
      db.pragma("cipher = 'sqlcipher'");
      db.pragma("legacy = 4");
      db.pragma(`key = "x'${key.toString("hex")}'"`);
      key.fill(0);
      const cipher = db.pragma("cipher", { simple: true });
      if (cipher !== "sqlcipher") {
        throw new LocalDatabaseError("A cifra da base local não está activa.");
      }
      // Com a chave errada (ou ficheiro trocado), a primeira leitura falha aqui.
      db.prepare("SELECT count(*) FROM sqlite_master").get();
      db.pragma("journal_mode = WAL");
      db.pragma("foreign_keys = ON");
      migrate(db);
      return new LocalDatabase(db);
    } catch (error) {
      db.close();
      if (error instanceof LocalDatabaseError) throw error;
      throw new LocalDatabaseError(
        `Não foi possível abrir a base local cifrada: ${(error as Error).message}`,
      );
    }
  }

  status(): LocalDatabaseStatus {
    return {
      ready: true,
      cipher: String(this.db.pragma("cipher", { simple: true })),
      schemaVersion: Number(this.db.pragma("user_version", { simple: true })),
      expectedSchemaVersion: SCHEMA_VERSION,
    };
  }

  close() {
    this.db.close();
  }
}

/** Leva a base até `target` (por omissão, a versão desta app). */
export function migrate(db: Database.Database, target: number = SCHEMA_VERSION) {
  const current = Number(db.pragma("user_version", { simple: true }));
  if (!Number.isInteger(current) || current < 0 || current > SCHEMA_VERSION) {
    throw new LocalDatabaseError(
      `A base local tem a versão ${current}, mais recente do que esta app (${SCHEMA_VERSION}). Actualize a app.`,
    );
  }
  for (let version = current; version < Math.min(target, SCHEMA_VERSION); version++) {
    const step = MIGRATIONS[version];
    db.transaction(() => {
      if (typeof step === "string") db.exec(step);
      else step(db);
      db.pragma(`user_version = ${version + 1}`);
    }).immediate();
  }
}

function loadOrCreateKey(dir: string, device: DeviceProtection): Buffer {
  if (!device.available()) {
    throw new LocalDatabaseError(
      "Este computador não oferece um cofre do sistema para guardar a chave da base local.",
    );
  }
  const file = join(dir, KEY_FILE);
  if (existsSync(file)) {
    let key: Buffer;
    try {
      key = device.unprotect(readFileSync(file));
    } catch {
      throw new LocalDatabaseError(
        "A chave da base local foi criada noutra conta do computador e não abre aqui.",
      );
    }
    if (key.length !== 32) throw new LocalDatabaseError("A chave da base local está danificada.");
    return key;
  }
  if (existsSync(join(dir, DB_FILE))) {
    // Base sem chave: não se cria outra por cima (perdia-se o que lá está).
    throw new LocalDatabaseError("A chave da base local desapareceu; a base não foi alterada.");
  }
  const key = randomBytes(32);
  writeFileAtomic(file, device.protect(key));
  return key;
}
