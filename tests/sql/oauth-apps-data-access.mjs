// Ensaio local (PGlite) do pacote docs/agents/SIGA_aplicar_aplicacoes_oauth_2026-12-21.sql
// e das sondas de SIGA_confirmar_migracoes.sql (análise 23, P1-2). Sem produção.
// Uso: node tests/sql/oauth-apps-data-access.mjs (ver tests/sql/README.md).
const { PGlite } = await import(process.env["SIGA_SQL_TEST_MODULE_PATH"] || "@electric-sql/pglite");
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const POLITICAS = "20261221100000_oauth_apps_no_data_access";
const PORTAO = "20261221100100_oauth_apps_api_gate";
const pacote = read("../../docs/agents/SIGA_aplicar_aplicacoes_oauth_2026-12-21.sql");
for (const nome of [POLITICAS, PORTAO]) {
  assert.ok(
    pacote.includes(read(`../../supabase/migrations/${nome}.sql`)),
    `o pacote leva ${nome} tal e qual`,
  );
}
const sondas = read("../../docs/agents/SIGA_confirmar_migracoes.sql");

// Papéis, auth.jwt() e Storage como no Supabase; tabelas com uma política permissiva aberta,
// para se ver só o efeito das restritivas.
const BASE = `
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE authenticator LOGIN NOINHERIT;
GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA auth;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.jwt() TO anon, authenticated, service_role;
CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA storage TO authenticated;
CREATE TABLE storage.objects (id serial PRIMARY KEY, bucket_id text, name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT ALL ON storage.objects TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA storage TO authenticated;
CREATE POLICY "aberta" ON storage.objects FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE TABLE public.class_groups (id serial PRIMARY KEY, school_id int, name text);
CREATE TABLE public.students (id serial PRIMARY KEY, school_id int, name text);
CREATE TABLE public.parts (id int, k int) PARTITION BY LIST (k);
CREATE TABLE public.parts_1 PARTITION OF public.parts FOR VALUES IN (1);
ALTER TABLE public.class_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parts_1 ENABLE ROW LEVEL SECURITY;
CREATE POLICY "aberta" ON public.class_groups FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "aberta" ON public.students FOR ALL TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "aberta" ON public.parts FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
INSERT INTO public.class_groups (school_id, name) VALUES (1, '10A'), (1, '10B');
INSERT INTO public.students (school_id, name) VALUES (1, 'Ana'), (1, 'Bruno');
INSERT INTO public.parts VALUES (1, 1);
INSERT INTO storage.objects (bucket_id, name) VALUES ('siga-files', 'a.pdf');
-- A sonda pergunta privilégios nestas tabelas e lê os destinos da importação (sem RLS).
CREATE TABLE public.student_academic_history (id serial PRIMARY KEY);
CREATE TABLE public.siga_direct_messages (id serial PRIMARY KEY);
CREATE TABLE public.import_table_specs (table_schema text, table_name text, direct_import_policy text);
`;

const PESSOA = JSON.stringify({ role: "authenticated", sub: "u1", aal: "aal2" });
const APLICACAO = JSON.stringify({ role: "authenticated", sub: "u1", client_id: "c0ffee" });

/** Corre `sql` como o PostgREST: papel, claims e pedido na transacção, que se desfaz no fim. */
async function como(db, claims, sql, pedido = {}) {
  await db.exec("BEGIN");
  try {
    for (const [nome, valor] of [
      ["request.jwt.claims", claims],
      ["request.method", pedido.method ?? ""],
      ["request.path", pedido.path ?? ""],
      ["request.headers", pedido.headers ?? ""],
    ]) {
      await db.query("SELECT set_config($1, $2, true)", [nome, valor]);
    }
    await db.exec(`SET LOCAL ROLE ${pedido.role ?? "authenticated"}`);
    const r = await db.query(sql);
    return { rows: r.rows, affected: r.affectedRows ?? 0 };
  } catch (error) {
    return { error };
  } finally {
    await db.exec("ROLLBACK");
  }
}
const contar = async (db, claims, tabela) =>
  (await como(db, claims, `SELECT count(*)::int AS n FROM ${tabela}`)).rows[0].n;
const estado = async (db, nome) =>
  (await db.exec(sondas)).at(-1).rows.find((r) => r.migracao === nome).estado;

const db = new PGlite();
await db.exec(BASE);
assert.equal(await estado(db, POLITICAS), "EM FALTA");
assert.equal(await estado(db, PORTAO), "EM FALTA");

await db.exec(pacote);
await db.exec(pacote);
assert.equal(await estado(db, POLITICAS), "aplicada");
assert.equal(await estado(db, PORTAO), "aplicada");

const politicas = await db.query(`
  SELECT tablename, string_agg(policyname || '/' || cmd, ', ' ORDER BY policyname) AS p
  FROM pg_policies WHERE policyname LIKE 'No OAuth%' GROUP BY tablename ORDER BY tablename`);
assert.deepEqual(
  Object.fromEntries(politicas.rows.map((r) => [r.tablename, r.p])),
  {
    class_groups:
      "No OAuth app deletes/DELETE, No OAuth app inserts/INSERT, No OAuth app updates/UPDATE",
    objects: "No OAuth apps/ALL",
    parts: "No OAuth apps/ALL",
    parts_1: "No OAuth apps/ALL",
    students: "No OAuth apps/ALL",
  },
  "uma restritiva por tabela com RLS (a repetição não duplica); as tabelas sem RLS ficam",
);

// A pessoa no SIGA: nada muda.
assert.equal(await contar(db, PESSOA, "public.students"), 2);
assert.equal(await contar(db, PESSOA, "storage.objects"), 1);
for (const sql of [
  "INSERT INTO public.students (school_id, name) VALUES (1, 'Carla')",
  "UPDATE public.class_groups SET name = '10C' WHERE id = 1",
  "INSERT INTO storage.objects (bucket_id, name) VALUES ('siga-files', 'b.pdf')",
]) {
  const r = await como(db, PESSOA, sql);
  assert.ok(!r.error && r.affected === 1, `pessoa: ${sql} (${r.error?.message})`);
}
assert.ok(!(await como(db, "", "SELECT count(*) FROM public.students")).error, "sem claims");

// A aplicação ligada: só lê as turmas.
assert.equal(await contar(db, APLICACAO, "public.class_groups"), 2);
assert.equal(await contar(db, APLICACAO, "public.students"), 0);
assert.equal(await contar(db, APLICACAO, "public.parts"), 0);
assert.equal(await contar(db, APLICACAO, "storage.objects"), 0);
for (const sql of [
  "INSERT INTO public.students (school_id, name) VALUES (1, 'X')",
  "INSERT INTO public.class_groups (school_id, name) VALUES (1, 'X')",
  "INSERT INTO storage.objects (bucket_id, name) VALUES ('siga-files', 'x')",
]) {
  const r = await como(db, APLICACAO, sql);
  assert.match(r.error?.message ?? "", /row-level security/, `aplicação: ${sql}`);
}
for (const sql of [
  "UPDATE public.students SET name = 'X'",
  "DELETE FROM public.students",
  "UPDATE public.class_groups SET name = 'X'",
  "DELETE FROM public.class_groups",
  "DELETE FROM storage.objects",
]) {
  const r = await como(db, APLICACAO, sql);
  assert.ok(!r.error && r.affected === 0, `aplicação não muda nada: ${sql}`);
}

// O portão da API (pgrst.db_pre_request).
const portao = "SELECT public.siga_api_pre_request()";
for (const [caso, claims, pedido, passa] of [
  ["anónimo", "", { role: "anon", method: "GET", path: "/students" }, true],
  ["pessoa, rpc", PESSOA, { method: "POST", path: "/rpc/create_person_bundle" }, true],
  ["pessoa, apagar", PESSOA, { method: "DELETE", path: "/students" }, true],
  [
    "servidor",
    '{"role":"service_role"}',
    { role: "service_role", method: "POST", path: "/x" },
    true,
  ],
  ["aplicação, GET turmas", APLICACAO, { method: "GET", path: "/class_groups" }, true],
  ["aplicação, HEAD turmas", APLICACAO, { method: "HEAD", path: "/class_groups" }, true],
  [
    "aplicação, turmas em public",
    APLICACAO,
    { method: "GET", path: "/class_groups", headers: '{"accept-profile":"public"}' },
    true,
  ],
  [
    "aplicação, turmas noutro esquema",
    APLICACAO,
    { method: "GET", path: "/class_groups", headers: '{"accept-profile":"graphql_public"}' },
    false,
  ],
  ["aplicação, POST turmas", APLICACAO, { method: "POST", path: "/class_groups" }, false],
  ["aplicação, PATCH turmas", APLICACAO, { method: "PATCH", path: "/class_groups" }, false],
  ["aplicação, alunos", APLICACAO, { method: "GET", path: "/students" }, false],
  ["aplicação, rpc por GET", APLICACAO, { method: "GET", path: "/rpc/x" }, false],
  ["aplicação, GraphQL", APLICACAO, { method: "POST", path: "/rpc/resolve" }, false],
  ["aplicação, sem método", APLICACAO, {}, false],
]) {
  const r = await como(db, claims, portao, pedido);
  if (passa) assert.ok(!r.error, `portão deixa passar: ${caso} (${r.error?.message})`);
  else assert.equal(r.error?.code, "42501", `portão recusa: ${caso}`);
}

// Tabela nova depois do pacote: a sonda volta a «EM FALTA» até se correr outra vez.
await db.exec(
  "CREATE TABLE public.nova (id int); ALTER TABLE public.nova ENABLE ROW LEVEL SECURITY;",
);
assert.equal(await estado(db, POLITICAS), "EM FALTA");
await db.exec(pacote);
assert.equal(await estado(db, POLITICAS), "aplicada");

// Já havia outro portão: o pacote pára sem mudar nada.
const outra = new PGlite();
await outra.exec(BASE);
await outra.exec("CREATE FUNCTION public.outro_portao() RETURNS void LANGUAGE sql AS $$ SELECT $$");
await outra.exec("ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.outro_portao'");
await assert.rejects(outra.exec(pacote), /já usa pgrst\.db_pre_request = public\.outro_portao/);
assert.equal(await estado(outra, POLITICAS), "EM FALTA", "nada aplicado: nem as políticas");
assert.equal(
  (await outra.query("SELECT to_regprocedure('public.siga_api_pre_request()') AS f")).rows[0].f,
  null,
);
const config = await outra.query(`
  SELECT cfg FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
  CROSS JOIN LATERAL unnest(s.setconfig) AS cfg WHERE r.rolname = 'authenticator'`);
assert.deepEqual(
  config.rows.map((r) => r.cfg),
  ["pgrst.db_pre_request=public.outro_portao"],
);

console.log("oauth-apps-data-access: ok");
