import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { LocalDatabase } from "../src/local-db";
import {
  MAX_OUTBOX_ITEM_BYTES,
  MAX_SNAPSHOT_TTL_SECONDS,
  SyncStore,
  type OutboxRecord,
} from "../src/sync-store";
import { PortalVault } from "../src/vault";
import { fakeDevice, tempDir } from "./helpers";

const ESCOLA_A = "b6b0c1f4-3f1e-4a52-9a5e-1d7f0b0c7a11";
const ESCOLA_B = "c7c1d2a5-4a2f-4b63-8b6f-2e8a1c1d8b22";
const PROFESSOR = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const OUTRO = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

const opened: LocalDatabase[] = [];
afterEach(() => {
  for (const local of opened.splice(0)) local.close();
});

async function posto(pin = "123456", dir = tempDir()) {
  const vault = new PortalVault(join(dir, "v.vault"), fakeDevice(), { N: 2 ** 10, r: 8, p: 1 });
  await vault.unlock(pin);
  const local = LocalDatabase.open(dir, fakeDevice());
  opened.push(local);
  let now = new Date("2026-12-21T08:00:00.000Z");
  const store = new SyncStore(
    local.db,
    () => vault.syncKeys(),
    () => now,
  );
  return {
    dir,
    vault,
    local,
    store,
    setNow(next: string) {
      now = new Date(next);
    },
  };
}

function lancamento(id: string, overrides: Partial<OutboxRecord> = {}): OutboxRecord {
  return {
    id,
    kind: "grades.term",
    userId: PROFESSOR,
    schoolId: ESCOLA_A,
    deviceId: "0f8fad5b-d9cb-469f-a165-70867728950e",
    label: "Notas 8ª B · Física · 1.º trimestre",
    variables: { termId: "t-1", grades: [{ studentId: "aluno-ana-silva", value: 14.5 }] },
    createdAt: "2026-12-21T08:00:00.000Z",
    deliveryState: "pending",
    receiptProtected: true,
    ...overrides,
  };
}

const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";
const ID_3 = "33333333-3333-4333-8333-333333333333";

describe("fila de envio na base local", () => {
  it("devolve a fila como foi guardada, pela ordem de lançamento", async () => {
    const { store } = await posto();
    const items = [lancamento(ID_1), lancamento(ID_2, { kind: "attendance.submit" })];
    store.outboxSave({ items });
    expect(store.outboxLoad()).toEqual(items);
    // Novo no fim, retirado o primeiro: a ordem mantém-se.
    store.outboxSave({ items: [items[1], lancamento(ID_3)] });
    expect(store.outboxLoad().map((item) => item.id)).toEqual([ID_2, ID_3]);
  });

  it("os dados escolares vão selados, mesmo dentro da base cifrada", async () => {
    const { store, local } = await posto();
    store.outboxSave({
      items: [lancamento(ID_1, { failedReason: "Aluno aluno-ana-silva fora da turma." })],
    });
    const row = local.db.prepare("SELECT * FROM sync_outbox").get() as Record<string, unknown>;
    const stored = Buffer.concat([row.payload as Buffer, row.failure as Buffer]);
    expect(stored.includes(Buffer.from("aluno-ana-silva"))).toBe(false);
    expect(stored.includes(Buffer.from("Física"))).toBe(false);
    expect(row.delivery_state).toBe("pending");
  });

  it("actualiza o estado de entrega e o motivo, sem mexer nos dados", async () => {
    const { store } = await posto();
    store.outboxSave({ items: [lancamento(ID_1)] });
    const incerto = lancamento(ID_1, {
      deliveryState: "needs_verification",
      failedReason: "Não foi possível confirmar se o servidor já guardou esta operação.",
    });
    store.outboxSave({ items: [incerto] });
    expect(store.outboxLoad()).toEqual([incerto]);
    store.outboxSave({ items: [lancamento(ID_1, { deliveryState: "sending" })] });
    expect(store.outboxLoad()[0]).not.toHaveProperty("failedReason");
  });

  it("um lançamento guardado não muda de dados nem de origem", async () => {
    const { store } = await posto();
    store.outboxSave({ items: [lancamento(ID_1)] });
    const outraNota = lancamento(ID_1, {
      variables: { termId: "t-1", grades: [{ studentId: "aluno-ana-silva", value: 20 }] },
    });
    expect(() => store.outboxSave({ items: [outraNota] })).toThrow("não pode mudar");
    expect(() => store.outboxSave({ items: [lancamento(ID_1, { schoolId: ESCOLA_B })] })).toThrow(
      "não pode mudar",
    );
    expect(() => store.outboxSave({ items: [lancamento(ID_1, { userId: OUTRO })] })).toThrow(
      "não pode mudar",
    );
    // A recusa desfaz a transacção: a fila fica como estava.
    expect(store.outboxLoad()).toEqual([lancamento(ID_1)]);
  });

  it("a base recusa reescrever dados ou origem por fora", async () => {
    const { store, local } = await posto();
    store.outboxSave({ items: [lancamento(ID_1)] });
    expect(() =>
      local.db.prepare("UPDATE sync_outbox SET school_id = ? WHERE op_id = ?").run(ESCOLA_B, ID_1),
    ).toThrow("não mudam");
    expect(() =>
      local.db.prepare("UPDATE sync_outbox SET payload = x'00' WHERE op_id = ?").run(ID_1),
    ).toThrow();
  });

  it("um envelope mudado para outra escola não abre", async () => {
    const { store, local } = await posto();
    store.outboxSave({ items: [lancamento(ID_1)] });
    local.db.exec("DROP TRIGGER sync_outbox_immutable");
    local.db.prepare("UPDATE sync_outbox SET school_id = ? WHERE op_id = ?").run(ESCOLA_B, ID_1);
    expect(() => store.outboxLoad()).toThrow("não abre com este cofre");
  });

  it("com outro PIN (cofre recriado) a fila não se lê, e não se perde", async () => {
    const dir = tempDir();
    const first = await posto("123456", dir);
    first.store.outboxSave({ items: [lancamento(ID_1)] });
    first.vault.reset();
    await first.vault.unlock("999999");
    expect(() => first.store.outboxLoad()).toThrow("não abre com este cofre");
    expect(first.store.outboxCount()).toBe(1);
  });

  it("com o cofre fechado não abre nem grava", async () => {
    const { store, vault } = await posto();
    store.outboxSave({ items: [lancamento(ID_1)] });
    vault.lock();
    expect(() => store.outboxLoad()).toThrow("O cofre está fechado.");
    expect(() => store.outboxSave({ items: [] })).toThrow("O cofre está fechado.");
    expect(store.outboxCount()).toBe(1);
  });

  it("valida o que o portal manda", async () => {
    const { store } = await posto();
    const bad = (items: unknown) => () => store.outboxSave({ items });
    expect(bad("x")).toThrow("Fila inválida.");
    expect(bad([lancamento(ID_1), lancamento(ID_1)])).toThrow("Fila inválida.");
    expect(bad([{ ...lancamento(ID_1), kind: "finance.payment" }])).toThrow("Fila inválida.");
    expect(bad([{ ...lancamento(ID_1), userId: "' OR 1=1 --" }])).toThrow("Fila inválida.");
    expect(bad([{ ...lancamento(ID_1), variables: undefined }])).toThrow("Fila inválida.");
    expect(bad([{ ...lancamento(ID_1), deliveryState: "done" }])).toThrow("Fila inválida.");
    const huge = { blob: "x".repeat(MAX_OUTBOX_ITEM_BYTES) };
    expect(bad([lancamento(ID_1, { variables: huge })])).toThrow("demasiadas alterações");
  });

  it("aceita as entradas antigas do cofre, sem escola nem posto", async () => {
    const { store } = await posto();
    const legacy = lancamento("1729000000000-abc123", { schoolId: undefined, deviceId: undefined });
    delete legacy.schoolId;
    delete legacy.deviceId;
    store.outboxSave({ items: [legacy] });
    expect(store.outboxLoad()).toEqual([legacy]);
  });

  it("a identidade do posto é estável", async () => {
    const dir = tempDir();
    const first = await posto("123456", dir);
    const id = first.store.deviceId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    first.local.close();
    opened.splice(opened.indexOf(first.local), 1);
    const again = LocalDatabase.open(dir, fakeDevice());
    opened.push(again);
    expect(new SyncStore(again.db, () => first.vault.syncKeys()).deviceId()).toBe(id);
  });
});

describe("cópias de dados para trabalhar sem rede", () => {
  const scope = { schoolId: ESCOLA_A, actorId: PROFESSOR, dataset: "queries/v1" };

  it("guarda e devolve, selada, só à mesma escola e pessoa", async () => {
    const { store, local } = await posto();
    const value = JSON.stringify([
      { queryKey: ["attendance-sheet"], data: { aluno: "Ana Silva" } },
    ]);
    const saved = store.snapshotPut({ ...scope, value, ttlSeconds: 7 * 24 * 3600 });
    expect(saved.expiresAt).toBe("2026-12-28T08:00:00.000Z");
    expect(store.snapshotGet(scope)).toEqual(saved);
    expect(store.snapshotGet({ ...scope, actorId: OUTRO })).toBeNull();
    expect(store.snapshotGet({ ...scope, schoolId: ESCOLA_B })).toBeNull();
    const row = local.db.prepare("SELECT value FROM sync_snapshots").get() as { value: Buffer };
    expect(row.value.includes(Buffer.from("Ana Silva"))).toBe(false);
  });

  it("depois da validade não serve e sai da base", async () => {
    const { store, local, setNow } = await posto();
    store.snapshotPut({ ...scope, value: "[]", ttlSeconds: 3600 });
    setNow("2026-12-21T09:00:01.000Z");
    expect(store.snapshotGet(scope)).toBeNull();
    expect(local.db.prepare("SELECT count(*) AS n FROM sync_snapshots").get()).toEqual({ n: 0 });
  });

  it("mexer na validade por fora estraga o envelope", async () => {
    const { store, local } = await posto();
    store.snapshotPut({ ...scope, value: "[]", ttlSeconds: 3600 });
    local.db.prepare("UPDATE sync_snapshots SET expires_at = '2027-12-31T00:00:00.000Z'").run();
    expect(store.snapshotGet(scope)).toBeNull();
  });

  it("valida conjunto, validade e tamanho", async () => {
    const { store } = await posto();
    expect(() =>
      store.snapshotPut({ ...scope, dataset: "../x", value: "[]", ttlSeconds: 3600 }),
    ).toThrow("Conjunto de dados inválido.");
    expect(() =>
      store.snapshotPut({ ...scope, value: "[]", ttlSeconds: MAX_SNAPSHOT_TTL_SECONDS + 1 }),
    ).toThrow("Validade");
    expect(() => store.snapshotPut({ ...scope, value: "", ttlSeconds: 3600 })).toThrow(
      "Cópia de dados inválida.",
    );
    expect(() => store.snapshotGet({ ...scope, schoolId: "a b" })).toThrow("Escola inválida.");
  });

  it("apaga as cópias de uma pessoa, de uma escola ou todas", async () => {
    const { store } = await posto();
    store.snapshotPut({ ...scope, value: "[]", ttlSeconds: 3600 });
    store.snapshotPut({ ...scope, actorId: OUTRO, value: "[]", ttlSeconds: 3600 });
    store.snapshotPut({ ...scope, schoolId: ESCOLA_B, value: "[]", ttlSeconds: 3600 });
    expect(store.snapshotClear({ actorId: OUTRO })).toBe(1);
    expect(store.snapshotClear({ schoolId: ESCOLA_B })).toBe(1);
    expect(store.snapshotGet(scope)).not.toBeNull();
    expect(store.snapshotClear({})).toBe(1);
    expect(store.snapshotGet(scope)).toBeNull();
  });
});
