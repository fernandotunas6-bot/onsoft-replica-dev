-- SIGA Plus — SQL a aplicar no Supabase (projecto Sga), pacote de 2026-12-21
-- Colar TUDO no SQL Editor → Run. Pode correr mais do que uma vez sem problema.
-- 1 migração (análise 23, P2-1): numa conta com vários papéis na mesma escola (por exemplo
-- Secretaria + Tesouraria), as verificações da base passam a aceitar qualquer papel activo da
-- conta nessa escola, como o servidor já faz; o papel principal (o que se mostra) segue a
-- ordem fixa Administrador > Secretaria > Tesouraria > Professor > Encarregado > Aluno, e não
-- o UUID do papel. Não alarga o acesso para lá dos papéis que a própria conta tem. Não mexe
-- em dados.
-- Reescreve, a partir da definição que está na base, as políticas de public e as funções que
-- verificam «private.sga_app_role(x) [NOT] IN / = ANY (lista com o Administrador)»; o resto
-- fica igual.
-- Ensaiado em PGlite (tests/sql/school-roles-union.mjs): o pacote inteiro corre duas vezes
-- seguidas sem erros; Secretaria + Tesouraria nas duas ordens, políticas e as funções do
-- caixa, das matrículas e da folha salarial tal como estão no repositório.
-- Confirmar no fim com a consulta do fundo deste ficheiro: a primeira coluna deve dar
-- "aplicada"; a segunda lista as funções que ainda decidem pelo papel principal (deve dar
-- "nenhuma"; se listar alguma, mandar o nome para revisão).


-- ══════════ 20261221110000_school_roles_union.sql ══════════
-- Contas com vários papéis na mesma escola: uma regra só (análise 23, P2-1).
--
-- Antes havia três respostas para «que papel tem esta pessoa nesta escola»:
--   * o servidor escolhia o primeiro papel de uma consulta sem ordem;
--   * private.sga_app_role e public.current_profile_role escolhiam o administrador e, a seguir,
--     o role_id (UUID) mais baixo;
--   * cerca de 30 ficheiros do servidor já olhavam para todos os papéis da conta.
-- Uma conta Secretaria + Tesouraria abria ou não o caixa conforme o UUID dos papéis, e uma
-- professora que também é secretária matriculava num dia e no outro não.
--
-- Agora, a mesma regra no servidor e na base:
--   1. Verificar um papel = qualquer papel activo da conta nessa escola serve:
--      private.sga_has_app_role(escola, ARRAY['Administrador','Tesouraria']). O servidor faz o
--      mesmo em requireSgaWriter* (actingRole, src/integrations/supabase/sga-admin.ts).
--   2. O papel principal (o que se mostra, e «é Administrador?») segue a ordem fixa
--      Administrador > Secretaria > Tesouraria > Professor > Encarregado > Aluno > Utilizador;
--      entre códigos do mesmo papel, pelo código; por fim, pelo role_id. É a ordem de
--      APP_ROLE_PRECEDENCE (src/features/auth/access-policy.ts).
--
-- As verificações que já existem passam a usar a regra 1, reescritas a partir da definição
-- que está na base (como 20260930200000 e 20261028035704), e só quando a lista é de
-- autorização: leva o Administrador e só papéis de pessoal (Administrador, Secretaria,
-- Tesouraria, Professor). Formas tratadas:
--   * políticas de public:  private.sga_app_role(x) = ANY (ARRAY['Administrador'::text, …])
--   * funções:  [COALESCE(]private.sga_app_role(x)[, '')] [NOT] IN ('Administrador', …)
--               private.sga_app_role(x) = ANY (ARRAY['Administrador', …])
--               v := private.sga_app_role(x); … v [NOT] IN ('Administrador', …)
-- Continuam com o papel principal (agora com ordem fixa): «= 'Administrador'» e
-- «<> 'Administrador'» (dá o mesmo: o Administrador vem sempre primeiro), as políticas de
-- ficheiros (private.sga_file_role) e qualquer forma fora desta lista; a consulta de
-- confirmação do pacote lista as funções que ainda verificam pelo papel principal.
--
-- Não alarga o acesso para lá dos papéis que a própria conta tem nessa escola. Não mexe em
-- dados. Idempotente: CREATE OR REPLACE; depois de aplicada, as reescritas não encontram nada.

-- ---------------------------------------------------------------------------------------------
-- 1. Papel principal pela ordem fixa. Igual a 20260930174857 (mesma assinatura, SECURITY
--    DEFINER, search_path vazio, sem recurso ao cargo global), excepto o ORDER BY.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_profile_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT COALESCE((
    SELECT r.code FROM public.school_memberships sm
      JOIN public.member_roles mr ON mr.membership_id=sm.id
      JOIN public.roles r ON r.id=mr.role_id AND r.school_id=sm.school_id
    WHERE sm.user_id=auth.uid() AND sm.school_id=public.current_school_id() AND sm.status='active'
    -- Ordem fixa dos papéis (análise 23, P2-1).
    ORDER BY CASE lower(btrim(r.code))
      WHEN 'owner' THEN 0 WHEN 'admin' THEN 0 WHEN 'administrador' THEN 0
      WHEN 'secretary' THEN 1 WHEN 'secretaria' THEN 1
      WHEN 'treasury' THEN 2 WHEN 'tesouraria' THEN 2 WHEN 'finance' THEN 2
      WHEN 'teacher' THEN 3 WHEN 'professor' THEN 3
      WHEN 'guardian' THEN 4 WHEN 'encarregado' THEN 4 WHEN 'parent' THEN 4
      WHEN 'student' THEN 5 WHEN 'aluno' THEN 5
      ELSE 6 END,
      lower(btrim(r.code)), mr.role_id
    LIMIT 1
  ), 'Utilizador');
$fn$;

CREATE OR REPLACE FUNCTION private.sga_app_role(p_school_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT COALESCE((
    SELECT CASE lower(btrim(r.code))
      WHEN 'owner' THEN 'Administrador' WHEN 'admin' THEN 'Administrador' WHEN 'administrador' THEN 'Administrador'
      WHEN 'secretary' THEN 'Secretaria' WHEN 'secretaria' THEN 'Secretaria'
      WHEN 'treasury' THEN 'Tesouraria' WHEN 'tesouraria' THEN 'Tesouraria' WHEN 'finance' THEN 'Tesouraria'
      WHEN 'teacher' THEN 'Professor' WHEN 'professor' THEN 'Professor'
      WHEN 'guardian' THEN 'Encarregado' WHEN 'encarregado' THEN 'Encarregado' WHEN 'parent' THEN 'Encarregado'
      WHEN 'student' THEN 'Aluno' WHEN 'aluno' THEN 'Aluno' ELSE 'Utilizador' END
    FROM public.school_memberships sm
      JOIN public.member_roles mr ON mr.membership_id=sm.id
      JOIN public.roles r ON r.id=mr.role_id AND r.school_id=sm.school_id
    WHERE sm.user_id=auth.uid() AND sm.school_id=p_school_id AND sm.status='active'
    -- Ordem fixa dos papéis (análise 23, P2-1).
    ORDER BY CASE lower(btrim(r.code))
      WHEN 'owner' THEN 0 WHEN 'admin' THEN 0 WHEN 'administrador' THEN 0
      WHEN 'secretary' THEN 1 WHEN 'secretaria' THEN 1
      WHEN 'treasury' THEN 2 WHEN 'tesouraria' THEN 2 WHEN 'finance' THEN 2
      WHEN 'teacher' THEN 3 WHEN 'professor' THEN 3
      WHEN 'guardian' THEN 4 WHEN 'encarregado' THEN 4 WHEN 'parent' THEN 4
      WHEN 'student' THEN 5 WHEN 'aluno' THEN 5
      ELSE 6 END,
      lower(btrim(r.code)), mr.role_id
    LIMIT 1
  ), 'Utilizador');
$fn$;
REVOKE ALL ON FUNCTION private.sga_app_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sga_app_role(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Verificar um papel: qualquer papel activo da conta nessa escola.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sga_has_app_role(p_school_id uuid, p_roles text[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_memberships sm
      JOIN public.member_roles mr ON mr.membership_id=sm.id
      JOIN public.roles r ON r.id=mr.role_id AND r.school_id=sm.school_id
    WHERE sm.user_id=auth.uid() AND sm.school_id=p_school_id AND sm.status='active'
      AND CASE lower(btrim(r.code))
        WHEN 'owner' THEN 'Administrador' WHEN 'admin' THEN 'Administrador' WHEN 'administrador' THEN 'Administrador'
        WHEN 'secretary' THEN 'Secretaria' WHEN 'secretaria' THEN 'Secretaria'
        WHEN 'treasury' THEN 'Tesouraria' WHEN 'tesouraria' THEN 'Tesouraria' WHEN 'finance' THEN 'Tesouraria'
        WHEN 'teacher' THEN 'Professor' WHEN 'professor' THEN 'Professor'
        WHEN 'guardian' THEN 'Encarregado' WHEN 'encarregado' THEN 'Encarregado' WHEN 'parent' THEN 'Encarregado'
        WHEN 'student' THEN 'Aluno' WHEN 'aluno' THEN 'Aluno' ELSE 'Utilizador' END = ANY (p_roles)
  );
$fn$;
REVOKE ALL ON FUNCTION private.sga_has_app_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.sga_has_app_role(uuid, text[]) TO authenticated, service_role;
COMMENT ON FUNCTION private.sga_has_app_role(uuid, text[]) IS
  'Verdadeiro se a conta actual tem, activo nessa escola, algum dos papéis indicados (vocabulário de ApplicationRole). Usar sempre com is_school_member(school_id) numa política. Análise 23, P2-1.';

-- ---------------------------------------------------------------------------------------------
-- 3. As verificações existentes passam à regra 1.
-- ---------------------------------------------------------------------------------------------

-- Lista de autorização: só papéis de pessoal e com o Administrador. Uma lista sem ele (por
-- exemplo ('Aluno', 'Encarregado')) pode servir para restringir, e fica como está.
CREATE OR REPLACE FUNCTION pg_temp.siga_lista_de_pessoal(p_lista text)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $fn$
  SELECT coalesce(bool_and(item IN ('Administrador', 'Secretaria', 'Tesouraria', 'Professor'))
                  AND bool_or(item = 'Administrador'), false)
  FROM (
    SELECT regexp_replace(btrim(x), '^''([^'']*)''(::text)?$', '\1') AS item
    FROM unnest(string_to_array(p_lista, ',')) AS x
  ) itens;
$fn$;

-- Reescreve, num texto (expressão de política ou definição de função), cada verificação
-- private.sga_app_role(x) [NOT] IN / = ANY com lista de pessoal para sga_has_app_role.
CREATE OR REPLACE FUNCTION pg_temp.siga_papeis_por_uniao(p_texto text)
RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  -- Argumento com, no máximo, um nível de parênteses: school_id, p_school_id,
  -- public.current_school_id().
  arg CONSTANT text := '((?:[^()]|\([^()]*\))+)';
  papel CONSTANT text := '(?:coalesce\(\s*)?private\.sga_app_role\(' || arg || '\)(?:\s*,\s*''''\s*\))?';
  texto text := p_texto;
  m text[];
BEGIN
  IF texto IS NULL THEN
    RETURN NULL;
  END IF;
  FOR m IN SELECT regexp_matches(texto, '(' || papel || '\s+not\s+in\s+\(([^()]*)\))', 'gi') LOOP
    IF pg_temp.siga_lista_de_pessoal(m[3]) THEN
      texto := replace(texto, m[1],
        '(NOT private.sga_has_app_role(' || m[2] || ', ARRAY[' || m[3] || ']::text[]))');
    END IF;
  END LOOP;
  FOR m IN SELECT regexp_matches(texto, '(' || papel || '\s+in\s+\(([^()]*)\))', 'gi') LOOP
    IF pg_temp.siga_lista_de_pessoal(m[3]) THEN
      texto := replace(texto, m[1],
        'private.sga_has_app_role(' || m[2] || ', ARRAY[' || m[3] || ']::text[])');
    END IF;
  END LOOP;
  FOR m IN SELECT regexp_matches(texto,
      '(' || papel || '\s*=\s*any\s*\(\s*array\s*\[([^]]*)\]\s*\))', 'gi') LOOP
    IF pg_temp.siga_lista_de_pessoal(m[3]) THEN
      texto := replace(texto, m[1],
        'private.sga_has_app_role(' || m[2] || ', ARRAY[' || m[3] || ']::text[])');
    END IF;
  END LOOP;
  -- v_role := private.sga_app_role(p_school_id); … v_role NOT IN ('Administrador', 'Tesouraria')
  FOR m IN SELECT regexp_matches(texto,
      '([a-z_][a-z0-9_]*)\s*:=\s*private\.sga_app_role\(' || arg || '\)\s*;', 'gi') LOOP
    texto := pg_temp.siga_variavel_por_uniao(texto, m[1], m[2]);
  END LOOP;
  RETURN texto;
END
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.siga_variavel_por_uniao(p_texto text, p_var text, p_arg text)
RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE
  texto text := p_texto;
  m text[];
BEGIN
  FOR m IN SELECT regexp_matches(texto, '(\m' || p_var || '\M\s+not\s+in\s+\(([^()]*)\))', 'gi') LOOP
    IF pg_temp.siga_lista_de_pessoal(m[2]) THEN
      texto := replace(texto, m[1],
        '(NOT private.sga_has_app_role(' || p_arg || ', ARRAY[' || m[2] || ']::text[]))');
    END IF;
  END LOOP;
  FOR m IN SELECT regexp_matches(texto, '(\m' || p_var || '\M\s+in\s+\(([^()]*)\))', 'gi') LOOP
    IF pg_temp.siga_lista_de_pessoal(m[2]) THEN
      texto := replace(texto, m[1],
        'private.sga_has_app_role(' || p_arg || ', ARRAY[' || m[2] || ']::text[])');
    END IF;
  END LOOP;
  RETURN texto;
END
$fn$;

-- Políticas de public (as de ficheiros usam sga_file_role e não mudam).
DO $politicas$
DECLARE
  p record;
  nova_usando text;
  nova_verificando text;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND coalesce(qual, '') || ' ' || coalesce(with_check, '') LIKE '%private.sga_app_role(%'
  LOOP
    nova_usando := pg_temp.siga_papeis_por_uniao(p.qual);
    nova_verificando := pg_temp.siga_papeis_por_uniao(p.with_check);
    IF nova_usando IS NOT DISTINCT FROM p.qual
       AND nova_verificando IS NOT DISTINCT FROM p.with_check THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename)
      || CASE WHEN nova_usando IS NOT NULL THEN ' USING (' || nova_usando || ')' ELSE '' END
      || CASE WHEN nova_verificando IS NOT NULL THEN ' WITH CHECK (' || nova_verificando || ')' ELSE '' END;
  END LOOP;
END
$politicas$;

-- Funções: a definição que está na base, com as verificações reescritas. CREATE OR REPLACE
-- mantém o dono, as permissões e os comentários.
DO $funcoes$
DECLARE
  f record;
  antes text;
  depois text;
BEGIN
  FOR f IN
    SELECT p.oid
    FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg\_temp\_%' AND n.nspname NOT LIKE 'pg\_toast%'
      AND p.prokind IN ('f', 'p')
      AND p.prosrc ILIKE '%sga_app_role(%'
      AND NOT (n.nspname = 'private' AND p.proname IN ('sga_app_role', 'sga_has_app_role', 'sga_file_role'))
      AND NOT (n.nspname = 'public' AND p.proname = 'current_profile_role')
  LOOP
    antes := pg_get_functiondef(f.oid);
    depois := pg_temp.siga_papeis_por_uniao(antes);
    IF depois IS DISTINCT FROM antes THEN
      EXECUTE depois;
    END IF;
  END LOOP;
END
$funcoes$;

DROP FUNCTION pg_temp.siga_papeis_por_uniao(text);
DROP FUNCTION pg_temp.siga_variavel_por_uniao(text, text, text);
DROP FUNCTION pg_temp.siga_lista_de_pessoal(text);


-- ══════════ Confirmar ══════════
SELECT
  CASE WHEN
    coalesce(pg_get_functiondef(to_regprocedure('private.sga_app_role(uuid)'))
             LIKE '%WHEN ''tesouraria'' THEN 2%', false)
    AND coalesce(pg_get_functiondef(to_regprocedure('public.current_profile_role()'))
             LIKE '%WHEN ''tesouraria'' THEN 2%', false)
    AND to_regprocedure('private.sga_has_app_role(uuid,text[])') IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public'
        AND coalesce(qual, '') || ' ' || coalesce(with_check, '')
            ~ 'private\.sga_app_role\([^()]*\) = ANY \(ARRAY\[''Administrador''::text(, ''(Secretaria|Tesouraria|Professor)''::text)*\]\)')
  THEN 'aplicada' ELSE 'por aplicar' END AS "20261221110000 papéis da escola",
  coalesce((
    SELECT string_agg(p.oid::regprocedure::text, ', ' ORDER BY p.oid::regprocedure::text)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND p.proname NOT IN ('sga_app_role', 'sga_has_app_role', 'sga_file_role', 'current_profile_role')
      AND p.prosrc ~* 'sga_app_role\((?:[^()]|\([^()]*\))+\)(?:\s*,\s*''''\s*\))?\s*(?:not\s+in|in|=\s*any)\s*\('
  ), 'nenhuma') AS "funções que ainda decidem pelo papel principal";
