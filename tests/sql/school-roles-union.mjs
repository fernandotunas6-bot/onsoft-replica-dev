// Ensaio local (PGlite) do pacote docs/agents/SIGA_aplicar_papeis_escola_2026-12-21.sql e da
// sonda de SIGA_confirmar_migracoes.sql (análise 23, P2-1). Sem produção.
// Uso: node tests/sql/school-roles-union.mjs (ver tests/sql/README.md).
const { PGlite } = await import(process.env["SIGA_SQL_TEST_MODULE_PATH"] || "@electric-sql/pglite");
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const migracaoDe = (nome) => read(`../../supabase/migrations/${nome}`);
const NOME = "20261221110000_school_roles_union";
const migracao = migracaoDe(`${NOME}.sql`);
const pacote = read("../../docs/agents/SIGA_aplicar_papeis_escola_2026-12-21.sql");
assert.ok(pacote.includes(migracao), "o pacote leva a migração tal e qual");

/** A última definição de uma função num ficheiro de migração, como CREATE OR REPLACE. */
function definicao(ficheiro, nome) {
  const sql = migracaoDe(ficheiro);
  const re = new RegExp(
    `CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+${nome.replace(".", "\\.")}\\s*\\(`,
    "gi",
  );
  let inicio = -1;
  for (let m = re.exec(sql); m; m = re.exec(sql)) inicio = m.index;
  assert.ok(inicio >= 0, `${nome} em ${ficheiro}`);
  const as = /\bAS\s+(\$[A-Za-z_]*\$)/gi;
  as.lastIndex = inicio;
  const tag = as.exec(sql);
  assert.ok(tag, `corpo de ${nome}`);
  const fimCorpo = sql.indexOf(tag[1], tag.index + tag[0].length);
  const fim = sql.indexOf(";", fimCorpo + tag[1].length);
  return sql.slice(inicio, fim + 1).replace(/^CREATE\s+FUNCTION/i, "CREATE OR REPLACE FUNCTION");
}

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA private; CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth, private TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
-- A escola activa vem do cabeçalho validado; aqui, de uma definição do ensaio.
CREATE FUNCTION public.current_school_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('test.school', true), '')::uuid $$;
CREATE TABLE public.school_memberships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL, user_id uuid NOT NULL, status text NOT NULL);
CREATE TABLE public.roles (id uuid PRIMARY KEY, school_id uuid NOT NULL, code text NOT NULL);
CREATE TABLE public.member_roles (membership_id uuid NOT NULL, role_id uuid NOT NULL);
CREATE FUNCTION public.is_school_member(p_school_id uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS
  $$ SELECT EXISTS (SELECT 1 FROM public.school_memberships WHERE user_id = auth.uid()
       AND school_id = p_school_id AND status = 'active') $$;
CREATE FUNCTION private.is_aal2() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE FUNCTION private.has_permission(uuid, text) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT true $$;
-- A sonda pergunta privilégios nestas tabelas e lê os destinos da importação.
CREATE TABLE public.student_academic_history (id serial PRIMARY KEY);
CREATE TABLE public.siga_direct_messages (id serial PRIMARY KEY);
CREATE TABLE public.import_table_specs (table_schema text, table_name text, direct_import_policy text);
`);

// As funções do papel como estão hoje (20260930174857), para mostrar a ordem pelo UUID.
const antes = migracaoDe("20260930174857_audit_atomic_workflows_and_school_context.sql");
for (const [inicio, fim] of [
  ["CREATE OR REPLACE FUNCTION public.current_profile_role", "-- No global-profile fallback"],
  [
    "CREATE OR REPLACE FUNCTION private.sga_app_role",
    "REVOKE ALL ON FUNCTION private.sga_app_role",
  ],
]) {
  await db.exec(antes.slice(antes.indexOf(inicio), antes.indexOf(fim, antes.indexOf(inicio))));
}
await db.exec(`
REVOKE ALL ON FUNCTION private.sga_app_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sga_app_role(uuid) TO authenticated, service_role;
`);

// Uma tabela com as políticas na forma em que a produção as guarda (retrato de 29/10).
await db.exec(`
CREATE TABLE public.finance_receipts (id serial PRIMARY KEY, school_id uuid NOT NULL, amount numeric);
ALTER TABLE public.finance_receipts ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, DELETE ON public.finance_receipts TO authenticated;
GRANT USAGE ON SEQUENCE public.finance_receipts_id_seq TO authenticated;
CREATE POLICY "Finance reads receipts" ON public.finance_receipts FOR SELECT TO authenticated
  USING (public.is_school_member(school_id)
         AND private.sga_app_role(school_id) IN ('Administrador', 'Tesouraria'));
CREATE POLICY "Finance records receipts" ON public.finance_receipts FOR INSERT TO authenticated
  WITH CHECK (public.is_school_member(school_id)
         AND private.sga_app_role(school_id) = ANY (ARRAY['Administrador', 'Tesouraria']));
CREATE POLICY "Admin deletes receipts" ON public.finance_receipts FOR DELETE TO authenticated
  USING (public.is_school_member(school_id) AND private.sga_app_role(school_id) = 'Administrador');
-- Lista sem o Administrador: pode ser uma restrição e não muda.
CREATE TABLE public.family_notes (id serial PRIMARY KEY, school_id uuid NOT NULL);
ALTER TABLE public.family_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Family reads notes" ON public.family_notes FOR SELECT TO authenticated
  USING (public.is_school_member(school_id)
         AND private.sga_app_role(school_id) IN ('Aluno', 'Encarregado'));
`);

// Funções com as formas que estão no repositório (caixa, matrículas, folha salarial).
await db.exec(`
CREATE FUNCTION private.t_caixa(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
begin
  if (select auth.uid()) is null or not private.is_aal2()
     or private.sga_app_role(p_school_id) not in ('Administrador', 'Tesouraria') then
    raise exception using errcode = '42501', message = 'Sem autorização para abrir o caixa.';
  end if;
  return 'ok';
end $f$;
CREATE FUNCTION private.t_recibo(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF auth.uid() IS NULL OR NOT private.is_aal2()
    OR private.sga_app_role(p_school_id) NOT IN ('Administrador','Tesouraria') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sem autorização.';
  END IF;
  RETURN 'ok';
END $f$;
CREATE FUNCTION private.t_folha(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF auth.uid() IS NULL
    OR COALESCE(private.sga_app_role(p_school_id),'') NOT IN ('Administrador','Tesouraria')
    OR COALESCE(private.sga_app_role(p_school_id), '') NOT IN ('Administrador','Tesouraria') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Sem autorização.';
  END IF;
  RETURN 'ok';
END $f$;
CREATE FUNCTION private.t_fechar(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
declare
  v_role text;
begin
  v_role := private.sga_app_role(p_school_id);
  if (select auth.uid()) is null
     or v_role not in ('Administrador', 'Tesouraria') then
    raise exception using errcode = '42501', message = 'Sem autorização para fechar o caixa.';
  end if;
  if v_role <> 'Administrador' then
    return 'ok, sem poderes de administrador';
  end if;
  return 'ok, administrador';
end $f$;
CREATE FUNCTION private.t_matricula(target_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
begin
  if (select auth.uid()) is null /* enrollment_staff_policy_20261028 */
            or not public.is_school_member(target_school_id)
            or private.sga_app_role(target_school_id) not in ('Administrador','Secretaria') then
    raise exception using errcode = '42501', message = 'Sem autorização.';
  end if;
  return 'ok';
end $f$;
-- INVOKER em public, com a escola activa (como as funções hr_* de 20260930200000).
CREATE FUNCTION public.t_hr_pode_pagar() RETURNS boolean LANGUAGE sql STABLE AS $f$
  SELECT private.sga_app_role(public.current_school_id()) = ANY (ARRAY['Administrador', 'Tesouraria'])
$f$;
-- Ficam com o papel principal: só Administrador, e listas sem ele.
CREATE FUNCTION private.t_so_admin(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF private.sga_app_role(p_school_id) <> 'Administrador' THEN
    RETURN 'não';
  END IF;
  RETURN 'sim';
END $f$;
CREATE FUNCTION private.t_restricao(p_school_id uuid) RETURNS text LANGUAGE plpgsql
SECURITY DEFINER SET search_path = '' AS $f$
BEGIN
  IF private.sga_app_role(p_school_id) IN ('Aluno', 'Encarregado') THEN
    RETURN 'restrito';
  END IF;
  RETURN 'livre';
END $f$;
`);

// As funções verdadeiras, tal como o repositório as tem (a reescrita tem de as cobrir todas e
// o resultado tem de compilar). Os tipos %rowtype precisam das tabelas; o resto não corre.
const REAIS = [
  ["20260930174857_audit_atomic_workflows_and_school_context.sql", "private.create_person_bundle"],
  ["20261001070135_hr_atomic_payment_destination.sql", "private.hr_upsert_payment_destination"],
  [
    "20261005040000_hr_confirm_payment_free_expense_number.sql",
    "private.hr_confirm_payroll_payment_item",
  ],
  [
    "20261007083733_atomic_student_enrollment_and_academic_year.sql",
    "private.enroll_new_student_atomic",
  ],
  [
    "20261007083733_atomic_student_enrollment_and_academic_year.sql",
    "private.save_active_academic_year",
  ],
  ["20261012100000_enrollment_cycle_guard.sql", "private.guard_enrollment_cycle"],
  ["20261024090000_reverse_receipt_counts_late_fee.sql", "private.reverse_finance_receipt"],
  ["20261024110000_finance_cash_sessions.sql", "private.open_cash_session"],
  ["20261024110000_finance_cash_sessions.sql", "private.close_cash_session"],
  ["20261024110000_finance_cash_sessions.sql", "private.approve_cash_difference"],
  ["20261025110000_cash_sessions_upgrade_to_final.sql", "private.record_cash_deposit"],
  ["20261025110000_cash_sessions_upgrade_to_final.sql", "private.reverse_cash_deposit"],
  ["20261025110000_cash_sessions_upgrade_to_final.sql", "private.confirm_cash_deposit"],
  ["20260908150000_fix_register_student_number_format.sql", "private.register_student"],
  ["20261010130000_early_enrollment.sql", "private.enroll_student"],
];
const reais = REAIS.map(([ficheiro, nome]) => [nome, definicao(ficheiro, nome)]);
const tabelasDeTipo = new Set();
for (const [, sql] of reais) {
  for (const m of sql.matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\s*(?:%rowtype|;)/gi)) {
    tabelasDeTipo.add(m[1].toLowerCase());
  }
}
for (const tabela of tabelasDeTipo) {
  await db.exec(`CREATE TABLE IF NOT EXISTS public.${tabela} (id uuid)`);
}
for (const [nome, sql] of reais) {
  try {
    await db.exec(sql);
  } catch (erro) {
    throw new Error(`${nome}: ${erro.message}`);
  }
}
// Na produção, 20261028035704 reescreveu as quatro funções de matrícula a partir da base e
// pôs em register_student e enroll_student a verificação Administrador/Secretaria.
await db.exec(migracaoDe("20261028035704_enrollment_staff_without_mfa.sql"));
const funcoesReais = reais.map(([nome]) => nome);
// Só Administrador: a reescrita não lhes toca.
const SO_ADMINISTRADOR = new Set([
  "private.save_active_academic_year",
  "private.guard_enrollment_cycle",
  "private.approve_cash_difference",
]);

const ESCOLA = "00000000-0000-4000-8000-0000000000e1";
const OUTRA = "00000000-0000-4000-8000-0000000000e2";
const PESSOA = "00000000-0000-4000-8000-0000000000a1";
const papel = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let vinculo = 0;
/** Dá à pessoa, na escola, os papéis [código, número do UUID] (só eles). */
async function papeis(lista, { escola = ESCOLA, estado = "active" } = {}) {
  await db.exec(
    "DELETE FROM public.member_roles; DELETE FROM public.roles; DELETE FROM public.school_memberships;",
  );
  vinculo += 1;
  const membro = `00000000-0000-4000-8000-${String(900 + vinculo).padStart(12, "0")}`;
  await db.query(
    "INSERT INTO public.school_memberships (id, school_id, user_id, status) VALUES ($1, $2, $3, $4)",
    [membro, escola, PESSOA, estado],
  );
  for (const [code, n] of lista) {
    await db.query("INSERT INTO public.roles (id, school_id, code) VALUES ($1, $2, $3)", [
      papel(n),
      escola,
      code,
    ]);
    await db.query("INSERT INTO public.member_roles (membership_id, role_id) VALUES ($1, $2)", [
      membro,
      papel(n),
    ]);
  }
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [PESSOA]);
  await db.query("SELECT set_config('test.school', $1, false)", [ESCOLA]);
}
async function principal() {
  const { rows } = await db.query(
    "SELECT private.sga_app_role($1::uuid) AS app, public.current_profile_role() AS code",
    [ESCOLA],
  );
  return rows[0];
}
/** 'ok' ou a mensagem de recusa de cada função de verificação. */
async function resposta(funcao) {
  try {
    const { rows } = await db.query(`SELECT ${funcao}($1::uuid) AS r`, [ESCOLA]);
    return rows[0].r;
  } catch (erro) {
    return `recusa: ${erro.message}`;
  }
}
/** O que a pessoa vê e grava em finance_receipts pela API (RLS como authenticated). */
async function pelaApi() {
  await db.exec("DELETE FROM public.finance_receipts");
  await db.query("INSERT INTO public.finance_receipts (school_id, amount) VALUES ($1, 10)", [
    ESCOLA,
  ]);
  await db.exec("SET ROLE authenticated");
  try {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM public.finance_receipts");
    let grava = true;
    try {
      await db.query("INSERT INTO public.finance_receipts (school_id, amount) VALUES ($1, 5)", [
        ESCOLA,
      ]);
    } catch {
      grava = false;
    }
    return { le: rows[0].n > 0, grava };
  } finally {
    await db.exec("RESET ROLE");
  }
}
const estado = async () =>
  (await db.exec(read("../../docs/agents/SIGA_confirmar_migracoes.sql")))
    .at(-1)
    .rows.find((r) => r.migracao === NOME).estado;
const politicas = async () =>
  Object.fromEntries(
    (
      await db.query(
        "SELECT policyname, coalesce(qual, '') || ' | ' || coalesce(with_check, '') AS e FROM pg_policies WHERE schemaname = 'public'",
      )
    ).rows.map((r) => [r.policyname, r.e]),
  );
const definicoes = async (nomes) =>
  Object.fromEntries(
    await Promise.all(
      nomes.map(async (nome) => [
        nome,
        (await db.query("SELECT pg_get_functiondef(to_regproc($1)::oid) AS d", [nome])).rows[0].d,
      ]),
    ),
  );

const VERIFICACOES = [
  "private.t_caixa",
  "private.t_recibo",
  "private.t_folha",
  "private.t_fechar",
  "private.t_matricula",
];
const SECRETARIA_TESOURARIA = [
  [
    ["secretaria", 1],
    ["tesouraria", 2],
  ],
  [
    ["secretaria", 2],
    ["tesouraria", 1],
  ],
];

// ── Antes: uma conta Secretaria + Tesouraria depende do UUID dos papéis. ──────────────────
const antesPorOrdem = [];
for (const ordem of SECRETARIA_TESOURARIA) {
  await papeis(ordem);
  antesPorOrdem.push({
    principal: (await principal()).app,
    caixa: await resposta("private.t_caixa"),
    matricula: await resposta("private.t_matricula"),
    api: await pelaApi(),
  });
}
assert.equal(antesPorOrdem[0].principal, "Secretaria");
assert.equal(antesPorOrdem[1].principal, "Tesouraria");
assert.match(antesPorOrdem[0].caixa, /^recusa/);
assert.equal(antesPorOrdem[1].caixa, "ok");
assert.equal(antesPorOrdem[0].matricula, "ok");
assert.match(antesPorOrdem[1].matricula, /^recusa/);
assert.deepEqual(antesPorOrdem[0].api, { le: false, grava: false });
assert.deepEqual(antesPorOrdem[1].api, { le: true, grava: true });
assert.equal(await estado(), "EM FALTA");

const politicasAntes = await politicas();
const restantesAntes = await definicoes(["private.t_so_admin", "private.t_restricao"]);
const reaisAntes = await definicoes(funcoesReais);

// ── O pacote, duas vezes. ─────────────────────────────────────────────────────────────────
await db.exec(pacote);
const politicasDepois = await politicas();
const todasDepois = await definicoes([
  ...VERIFICACOES,
  "public.t_hr_pode_pagar",
  "private.t_so_admin",
  "private.t_restricao",
  ...funcoesReais,
]);
const confirmar = async () =>
  (await db.query(pacote.slice(pacote.indexOf("-- ══════════ Confirmar ══════════")))).rows[0];
assert.deepEqual(await confirmar(), {
  "20261221110000 papéis da escola": "aplicada",
  "funções que ainda decidem pelo papel principal": "private.t_restricao(uuid)",
});
await db.exec(pacote);
assert.deepEqual(await politicas(), politicasDepois, "a segunda vez não muda as políticas");
assert.deepEqual(
  await definicoes(Object.keys(todasDepois)),
  todasDepois,
  "a segunda vez não muda as funções",
);
assert.equal(await estado(), "aplicada");

// Políticas: as de pessoal passam à união; «= 'Administrador'» e a restrição ficam iguais.
assert.match(
  politicasDepois["Finance reads receipts"],
  /private\.sga_has_app_role\(school_id, ARRAY\['Administrador'::text, 'Tesouraria'::text\]\)/,
);
assert.match(
  politicasDepois["Finance records receipts"],
  /private\.sga_has_app_role\(school_id, ARRAY\['Administrador'::text, 'Tesouraria'::text\]\)/,
);
assert.doesNotMatch(politicasDepois["Finance reads receipts"], /sga_app_role\(/);
assert.equal(politicasDepois["Admin deletes receipts"], politicasAntes["Admin deletes receipts"]);
assert.equal(politicasDepois["Family reads notes"], politicasAntes["Family reads notes"]);

// Funções: cada verificação de pessoal reescrita; o resto igual.
const DIRECTA =
  /sga_app_role\((?:[^()]|\([^()]*\))+\)(?:\s*,\s*''\s*\))?\s*(?:not\s+in|in|=\s*any)\s*\(/i;
for (const nome of [...VERIFICACOES, "public.t_hr_pode_pagar"]) {
  assert.match(todasDepois[nome], /private\.sga_has_app_role\(/, nome);
  assert.doesNotMatch(todasDepois[nome], DIRECTA, nome);
}
assert.doesNotMatch(todasDepois["private.t_fechar"], /v_role\s+not\s+in/i);
assert.match(todasDepois["private.t_fechar"], /v_role <> 'Administrador'/);
assert.equal(todasDepois["private.t_so_admin"], restantesAntes["private.t_so_admin"]);
assert.equal(todasDepois["private.t_restricao"], restantesAntes["private.t_restricao"]);
for (const nome of funcoesReais) {
  if (SO_ADMINISTRADOR.has(nome)) {
    assert.equal(todasDepois[nome], reaisAntes[nome], `${nome} só verifica o Administrador`);
    continue;
  }
  assert.notEqual(todasDepois[nome], reaisAntes[nome], nome);
  assert.match(todasDepois[nome], /private\.sga_has_app_role\(/, nome);
  assert.doesNotMatch(todasDepois[nome], DIRECTA, nome);
  // Só a verificação do papel muda: o resto da definição fica igual.
  const semPapel = (d) =>
    d
      .replace(/\(NOT private\.sga_has_app_role\([^()]*, ARRAY\[[^\]]*\]::text\[\]\)\)/g, "§")
      .replace(
        /(?:coalesce\(\s*)?private\.sga_app_role\([^()]*\)(?:\s*,\s*''\s*\))?\s+not\s+in\s+\([^()]*\)/gi,
        "§",
      )
      .replace(/\bv_role\s+not\s+in\s+\([^()]*\)/gi, "§");
  assert.equal(semPapel(todasDepois[nome]), semPapel(reaisAntes[nome]), nome);
}

// ── Depois: a mesma resposta nas duas ordens. ────────────────────────────────────────────
for (const ordem of SECRETARIA_TESOURARIA) {
  await papeis(ordem);
  assert.deepEqual(await principal(), { app: "Secretaria", code: "secretaria" });
  for (const funcao of VERIFICACOES) {
    assert.match(await resposta(funcao), /^ok/, `${funcao} ${JSON.stringify(ordem)}`);
  }
  assert.equal(await resposta("private.t_fechar"), "ok, sem poderes de administrador");
  assert.equal((await db.query("SELECT public.t_hr_pode_pagar() AS r")).rows[0].r, true);
  assert.deepEqual(await pelaApi(), { le: true, grava: true });
  assert.equal(await resposta("private.t_so_admin"), "não");
}

// Quem não tem nenhum papel de pessoal da lista continua de fora.
for (const [lista, opcoes] of [
  [
    [
      ["teacher", 1],
      ["guardian", 2],
    ],
    {},
  ],
  [[["student", 1]], {}],
  [[["coordenador", 1]], {}],
  [[["tesouraria", 1]], { estado: "inactive" }],
  [[["tesouraria", 1]], { escola: OUTRA }],
]) {
  await papeis(lista, opcoes);
  for (const funcao of ["private.t_caixa", "private.t_folha", "private.t_fechar"]) {
    assert.match(await resposta(funcao), /^recusa/, `${funcao} ${JSON.stringify(lista)}`);
  }
  assert.match(await resposta("private.t_matricula"), /^recusa/);
  assert.equal((await db.query("SELECT public.t_hr_pode_pagar() AS r")).rows[0].r, false);
  assert.deepEqual(await pelaApi(), { le: false, grava: false }, JSON.stringify(lista));
}
// A matrícula aceita a Secretaria e não a Tesouraria sozinha.
await papeis([
  ["teacher", 1],
  ["secretaria", 2],
]);
assert.equal(await resposta("private.t_matricula"), "ok");
assert.match(await resposta("private.t_caixa"), /^recusa/);
await papeis([["tesouraria", 1]]);
assert.match(await resposta("private.t_matricula"), /^recusa/);
assert.equal(await resposta("private.t_fechar"), "ok, sem poderes de administrador");
// O Administrador passa em tudo e é o principal.
await papeis([
  ["teacher", 1],
  ["owner", 2],
]);
assert.deepEqual(await principal(), { app: "Administrador", code: "owner" });
for (const funcao of VERIFICACOES) assert.match(await resposta(funcao), /^ok/, funcao);
assert.equal(await resposta("private.t_fechar"), "ok, administrador");
assert.equal(await resposta("private.t_so_admin"), "sim");
// A restrição continua pelo papel principal: Professor + Encarregado é Professor.
assert.equal(await resposta("private.t_restricao"), "livre");
await papeis([
  ["teacher", 1],
  ["guardian", 2],
]);
assert.equal(await resposta("private.t_restricao"), "livre");
await papeis([["guardian", 1]]);
assert.equal(await resposta("private.t_restricao"), "restrito");

// O papel principal, pela ordem fixa.
for (const [lista, esperado] of [
  [
    [
      ["finance", 1],
      ["secretary", 2],
    ],
    { app: "Secretaria", code: "secretary" },
  ],
  [
    [
      ["teacher", 1],
      ["tesouraria", 2],
    ],
    { app: "Tesouraria", code: "tesouraria" },
  ],
  [
    [
      ["student", 1],
      ["guardian", 2],
    ],
    { app: "Encarregado", code: "guardian" },
  ],
  [
    [
      ["coordenador", 1],
      ["teacher", 2],
    ],
    { app: "Professor", code: "teacher" },
  ],
  [[["coordenador", 1]], { app: "Utilizador", code: "coordenador" }],
  // Dois códigos do mesmo papel: pelo código, não pelo UUID.
  [
    [
      ["treasury", 1],
      ["finance", 2],
    ],
    { app: "Tesouraria", code: "finance" },
  ],
  [
    [
      ["treasury", 2],
      ["finance", 1],
    ],
    { app: "Tesouraria", code: "finance" },
  ],
]) {
  await papeis(lista);
  assert.deepEqual(await principal(), esperado, JSON.stringify(lista));
}
// Vínculo inactivo ou de outra escola não conta.
await papeis([["owner", 1]], { estado: "inactive" });
assert.deepEqual(await principal(), { app: "Utilizador", code: "Utilizador" });
await papeis([["owner", 1]], { escola: OUTRA });
assert.deepEqual(await principal(), { app: "Utilizador", code: "Utilizador" });

const acl = await db.query(
  "SELECT has_function_privilege('anon', 'private.sga_app_role(uuid)', 'EXECUTE') AS anon, " +
    "has_function_privilege('authenticated', 'private.sga_app_role(uuid)', 'EXECUTE') AS auth, " +
    "has_function_privilege('anon', 'private.sga_has_app_role(uuid,text[])', 'EXECUTE') AS anon2, " +
    "has_function_privilege('authenticated', 'private.sga_has_app_role(uuid,text[])', 'EXECUTE') AS auth2",
);
assert.deepEqual(acl.rows[0], { anon: false, auth: true, anon2: false, auth2: true });
// As funções auxiliares do pacote não ficam na base.
assert.equal(
  (
    await db.query(
      "SELECT count(*)::int AS n FROM pg_proc WHERE proname LIKE 'siga\\_%' AND pronamespace = pg_my_temp_schema()",
    )
  ).rows[0].n,
  0,
);

console.log("school-roles-union: ok");
