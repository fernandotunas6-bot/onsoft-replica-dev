import { readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3-multiple-ciphers";
import { describe, expect, it } from "vitest";
import { DB_FILE, KEY_FILE, LocalDatabase, SCHEMA_VERSION } from "../src/local-db";
import { fakeDevice, tempDir } from "./helpers";

describe("base local cifrada (SQLCipher)", () => {
  it("cria a base cifrada com o esquema v1", () => {
    const dir = tempDir();
    const local = LocalDatabase.open(dir, fakeDevice());
    expect(local.status()).toEqual({
      ready: true,
      cipher: "sqlcipher",
      schemaVersion: SCHEMA_VERSION,
      expectedSchemaVersion: SCHEMA_VERSION,
    });
    const tables = local.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => (row as { name: string }).name);
    expect(tables).toEqual(
      expect.arrayContaining([
        "offline_contexts",
        "offline_outbox",
        "offline_receipts",
        "offline_cursors",
        "offline_conflicts",
        "offline_tombstones",
      ]),
    );
    local.close();
  });

  it("o ficheiro não é SQLite em claro e não abre sem a chave", () => {
    const dir = tempDir();
    const local = LocalDatabase.open(dir, fakeDevice());
    local.db
      .prepare(
        "INSERT INTO offline_contexts (school_id, actor_id, device_id, bootstrap_at, permission_expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("escola-a", "actor-a", "posto-1", "2026-12-20T10:00:00Z", "2026-12-21T10:00:00Z");
    local.close();
    const raw = readFileSync(join(dir, DB_FILE));
    expect(raw.subarray(0, 15).toString("latin1")).not.toBe("SQLite format 3");
    expect(raw.includes(Buffer.from("escola-a"))).toBe(false);

    const plain = new Database(join(dir, DB_FILE));
    expect(() => plain.prepare("SELECT * FROM offline_contexts").all()).toThrow();
    plain.close();

    const again = LocalDatabase.open(dir, fakeDevice());
    expect(again.db.prepare("SELECT school_id FROM offline_contexts").all()).toEqual([
      { school_id: "escola-a" },
    ]);
    again.close();
  });

  it("sem cofre do sistema não cria base sem cifra", () => {
    const dir = tempDir();
    expect(() => LocalDatabase.open(dir, fakeDevice("conta-a", false))).toThrow("cofre do sistema");
  });

  it("noutra conta do computador a chave não abre", () => {
    const dir = tempDir();
    LocalDatabase.open(dir, fakeDevice("conta-a")).close();
    expect(() => LocalDatabase.open(dir, fakeDevice("conta-b"))).toThrow("outra conta");
  });

  it("base sem chave não é substituída por uma nova", async () => {
    const dir = tempDir();
    LocalDatabase.open(dir, fakeDevice()).close();
    const { rmSync } = await import("node:fs");
    rmSync(join(dir, KEY_FILE));
    expect(() => LocalDatabase.open(dir, fakeDevice())).toThrow("desapareceu");
  });

  it("recusa uma base de versão mais recente do que a app", () => {
    const dir = tempDir();
    const local = LocalDatabase.open(dir, fakeDevice());
    local.db.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    local.close();
    expect(() => LocalDatabase.open(dir, fakeDevice())).toThrow("mais recente do que esta app");
  });
});
