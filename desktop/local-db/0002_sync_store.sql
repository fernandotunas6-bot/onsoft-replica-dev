-- SIGA Desktop: SQLite local v2 — fila de envio e cópias de dados do posto.
-- NÃO APLICAR no PostgreSQL/Supabase: corre só na base SQLCipher da app Electron
-- (electron/src/local-db.ts), dentro de uma transacção, depois de a v1 sair.
--
-- A v1 (0001_offline_metadata.sql) era um esboço que nada chegou a usar; a migração
-- retira essas tabelas apenas se estiverem vazias. Ver docs/desktop/LOCAL_SQLITE_FOUNDATION.md.
--
-- Regras:
--  * os dados escolares entram sempre selados (AES-256-GCM) com uma subchave do cofre
--    do posto, que só existe com o PIN: a cifra da base (chave do sistema) não basta;
--  * a origem e os dados de um envio não mudam depois de guardados;
--  * cada cópia de dados pertence a uma escola e a uma pessoa e tem validade.

-- Identidade do posto: um UUID por instalação, enviado com cada lançamento
-- (offline_sync_receipts.device_id). Não é segredo nem autoriza nada.
CREATE TABLE sync_device (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  device_id TEXT NOT NULL CHECK (length(device_id) = 36),
  created_at TEXT NOT NULL
);

-- Fila de envio (antes: a chave `siga.offline-outbox` do cofre, limitada a 60 KiB).
CREATE TABLE sync_outbox (
  op_id TEXT PRIMARY KEY NOT NULL CHECK (length(op_id) BETWEEN 1 AND 128),
  kind TEXT NOT NULL CHECK (kind IN ('attendance.submit', 'grades.term')),
  actor_id TEXT NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 128),
  -- NULL só nas entradas antigas sem escola: nunca saem sozinhas.
  school_id TEXT CHECK (school_id IS NULL OR length(school_id) BETWEEN 1 AND 128),
  -- NULL nas entradas que vieram do cofre antes de haver identidade do posto.
  device_id TEXT CHECK (device_id IS NULL OR length(device_id) BETWEEN 1 AND 128),
  created_at TEXT NOT NULL CHECK (length(created_at) BETWEEN 1 AND 40),
  -- Ordem de envio: a da fila do portal.
  seq INTEGER NOT NULL UNIQUE CHECK (seq > 0),
  -- Envelope selado com o rótulo e os dados do lançamento.
  payload BLOB NOT NULL CHECK (length(payload) > 28),
  -- HMAC dos dados (com subchave do cofre): confirma que não mudaram, sem os abrir.
  payload_mac TEXT NOT NULL CHECK (length(payload_mac) = 64),
  delivery_state TEXT
    CHECK (delivery_state IS NULL OR delivery_state IN ('pending', 'sending', 'needs_verification')),
  receipt_protected INTEGER NOT NULL DEFAULT 0 CHECK (receipt_protected IN (0, 1)),
  -- Motivo da recusa ou da dúvida, selado (pode nomear alunos).
  failure BLOB CHECK (failure IS NULL OR length(failure) > 28),
  updated_at TEXT NOT NULL
);

CREATE TRIGGER sync_outbox_immutable
BEFORE UPDATE OF op_id, kind, actor_id, school_id, device_id, created_at, seq, payload, payload_mac
ON sync_outbox
BEGIN
  SELECT RAISE(ABORT, 'a origem e os dados de um envio guardado não mudam');
END;

-- Cópias de dados para trabalhar sem rede, por escola, pessoa e conjunto.
CREATE TABLE sync_snapshots (
  school_id TEXT NOT NULL CHECK (length(school_id) BETWEEN 1 AND 128),
  actor_id TEXT NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 128),
  dataset TEXT NOT NULL CHECK (length(dataset) BETWEEN 1 AND 100),
  value BLOB NOT NULL CHECK (length(value) > 28),
  saved_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (school_id, actor_id, dataset)
);
CREATE INDEX sync_snapshots_saved ON sync_snapshots (saved_at);
