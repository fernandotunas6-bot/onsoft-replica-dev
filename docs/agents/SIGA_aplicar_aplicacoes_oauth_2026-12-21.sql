-- SIGA Plus — SQL a aplicar no Supabase (projecto Sga), pacote de 2026-12-21
-- Colar TUDO no SQL Editor → Run. Pode correr mais do que uma vez sem problema.
-- 2 migrações (análise 23, P1-2): as aplicações ligadas por OAuth (agentes de IA, /mcp)
-- deixam de ler e gravar dados da escola pela API, pelo Storage e pelo Realtime; só lêem as
-- turmas, como a ferramenta list_class_groups. Sessões normais, anónimo e servidor não
-- mudam. Não mexe em dados.
-- Primeiro, no painel do Supabase (Authentication, definições do servidor OAuth): desligar
-- o registo dinâmico de clientes, ou o servidor OAuth inteiro se o /mcp não for usado. Este
-- pacote fecha o que um cliente já autorizado consegue fazer; não impede que se registem novos.
-- Se a API já tiver outra função em pgrst.db_pre_request, o pacote pára sem mudar nada
-- (juntar as duas à mão).
-- Ensaiado em PGlite (tests/sql/oauth-apps-data-access.mjs): o pacote inteiro corre duas
-- vezes seguidas sem erros; sessão normal, token OAuth, Storage e portão da API.
-- Confirmar no fim com a consulta do fundo deste ficheiro (devem dar "aplicada"). Depois,
-- abrir o SIGA com uma conta normal e confirmar que as listas carregam.
-- Desfazer o portão: ALTER ROLE authenticator RESET pgrst.db_pre_request;
-- NOTIFY pgrst, 'reload config';


-- ══════════ 20261221100000_oauth_apps_no_data_access.sql ══════════
-- Aplicações ligadas por OAuth (agentes de IA): sem acesso aos dados, além das turmas que o
-- /mcp lê (análise 23, P1-2). Parte 1 de 2: políticas.
--
-- O servidor OAuth do Supabase emite a cada aplicação que a pessoa autoriza um JWT normal do
-- projecto (role authenticated) com a claim client_id. O SIGA já recusa estes tokens nas
-- server functions (src/integrations/supabase/oauth-client-token.ts), mas a API de dados, o
-- Storage e o Realtime aceitavam-nos com a RLS da pessoa: uma aplicação registada por
-- qualquer pessoa (registo dinâmico ligado) e aprovada por uma secretária lia as fichas dos
-- alunos e gravava o que as políticas deixam ao papel, durante semanas (offline_access).
--
-- Correcção: uma política RESTRICTIVE «No OAuth apps» em cada tabela de public com RLS (as
-- 216 do retrato de 29/10) e em storage.objects, que nega tudo a um token com client_id. As
-- restritivas somam-se por AND às permissivas, que ficam como estão. Sessões normais, anónimo
-- e servidor não têm client_id: para eles a condição é verdadeira e nada muda. O Realtime
-- aplica a RLS de quem subscreve, por isso também deixa de lhes enviar linhas.
--
-- Excepção: class_groups, que a ferramenta list_class_groups do /mcp lê
-- (src/lib/mcp/tools/list-class-groups.ts). Aí só a escrita é negada (uma política por
-- INSERT, UPDATE e DELETE). A leitura usa funções SECURITY DEFINER de private, que estas
-- políticas não tocam. Ferramenta nova do /mcp que leia outra tabela → acrescentá-la a
-- oauth_readable aqui, na parte 2 e em tests/security/oauth-apps-data-access.test.ts.
--
-- Fica para a parte 2 (20261221100100_oauth_apps_api_gate.sql) o que não passa por
-- políticas: funções SECURITY DEFINER chamadas por /rest/v1/rpc, vistas e GraphQL.
-- Tabela criada depois desta migração não leva a política: voltar a correr este ficheiro.
--
-- Idempotente: DROP POLICY IF EXISTS antes de cada CREATE. Não apaga dados.

DO $oauth$
DECLARE
  oauth_readable CONSTANT text[] := ARRAY['class_groups'];
  first_party CONSTANT text := '((SELECT auth.jwt() ->> ''client_id'') IS NULL)';
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relrowsecurity
    ORDER BY c.relname
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "No OAuth apps" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "No OAuth app inserts" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "No OAuth app updates" ON public.%I', t.relname);
    EXECUTE format('DROP POLICY IF EXISTS "No OAuth app deletes" ON public.%I', t.relname);

    IF t.relname = ANY (oauth_readable) THEN
      EXECUTE format(
        'CREATE POLICY "No OAuth app inserts" ON public.%I AS RESTRICTIVE FOR INSERT '
        'TO authenticated WITH CHECK %s',
        t.relname, first_party
      );
      EXECUTE format(
        'CREATE POLICY "No OAuth app updates" ON public.%I AS RESTRICTIVE FOR UPDATE '
        'TO authenticated USING %s WITH CHECK %s',
        t.relname, first_party, first_party
      );
      EXECUTE format(
        'CREATE POLICY "No OAuth app deletes" ON public.%I AS RESTRICTIVE FOR DELETE '
        'TO authenticated USING %s',
        t.relname, first_party
      );
    ELSE
      EXECUTE format(
        'CREATE POLICY "No OAuth apps" ON public.%I AS RESTRICTIVE FOR ALL '
        'TO authenticated USING %s WITH CHECK %s',
        t.relname, first_party, first_party
      );
    END IF;
  END LOOP;
END
$oauth$;

-- Ficheiros (Storage): nem ler nem gravar.
DO $storage$
BEGIN
  IF to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage.objects não existe; saltado.';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS "No OAuth apps" ON storage.objects;
  CREATE POLICY "No OAuth apps" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
    USING ((SELECT auth.jwt() ->> 'client_id') IS NULL)
    WITH CHECK ((SELECT auth.jwt() ->> 'client_id') IS NULL);
END
$storage$;


-- ══════════ 20261221100100_oauth_apps_api_gate.sql ══════════
-- Aplicações ligadas por OAuth: a API de dados só lhes responde às turmas (análise 23, P1-2).
-- Parte 2 de 2: o portão da API. Aplicar depois da parte 1
-- (20261221100000_oauth_apps_no_data_access.sql).
--
-- As políticas da parte 1 não chegam ao que corre sem a RLS de quem pede: as funções
-- SECURITY DEFINER chamadas por /rest/v1/rpc (40 em public no retrato de 29/10), as vistas e o
-- GraphQL. Aqui o PostgREST chama public.siga_api_pre_request() antes de cada pedido
-- (pgrst.db_pre_request) e, a um token com client_id, só deixa passar GET e HEAD de
-- /class_groups no esquema public (a ferramenta list_class_groups do /mcp). O resto
-- responde 403 «permission denied».
--
-- Sessões normais, anónimo e servidor saem na primeira linha da função, porque não têm
-- client_id. Um erro nessa linha faria falhar toda a API, por isso é a única coisa que a
-- função faz para eles.
--
-- Se a API já tiver outra função em pgrst.db_pre_request, esta migração pára sem mudar nada:
-- as duas juntam-se à mão, não se substituem às cegas.
--
-- Desfazer: ALTER ROLE authenticator RESET pgrst.db_pre_request; NOTIFY pgrst, 'reload config';
--
-- Idempotente: CREATE OR REPLACE; o ALTER ROLE repete o mesmo valor. Não apaga dados.

CREATE OR REPLACE FUNCTION public.siga_api_pre_request()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  -- Sem client_id (a pessoa no SIGA, anónimo, servidor): nada muda.
  IF (SELECT auth.jwt() ->> 'client_id') IS NULL THEN
    RETURN;
  END IF;

  -- Aplicação ligada: só ler as turmas, como a ferramenta list_class_groups.
  IF upper(coalesce(current_setting('request.method', true), '')) IN ('GET', 'HEAD')
    AND coalesce(current_setting('request.path', true), '')
      = ANY (ARRAY['/class_groups', '/rest/v1/class_groups'])
    AND coalesce(
      nullif(current_setting('request.headers', true), '')::json ->> 'accept-profile',
      'public'
    ) = 'public'
  THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'Aplicação ligada por OAuth: o SIGA Plus só lhe deixa ler as turmas.'
    USING ERRCODE = '42501',
      HINT = 'Entre no SIGA Plus com a sua conta para o resto.';
END;
$$;

COMMENT ON FUNCTION public.siga_api_pre_request() IS
  'pgrst.db_pre_request: tokens OAuth (client_id) só lêem /class_groups (análise 23, P1-2).';

GRANT EXECUTE ON FUNCTION public.siga_api_pre_request() TO anon, authenticated, service_role;

DO $gate$
DECLARE
  current_gate text;
BEGIN
  SELECT substr(cfg, length('pgrst.db_pre_request=') + 1)
  INTO current_gate
  FROM pg_catalog.pg_db_role_setting s
  JOIN pg_catalog.pg_roles r ON r.oid = s.setrole
  CROSS JOIN LATERAL unnest(s.setconfig) AS cfg
  WHERE r.rolname = 'authenticator'
    AND s.setdatabase IN (
      0,
      (SELECT d.oid FROM pg_catalog.pg_database d WHERE d.datname = current_database())
    )
    AND cfg LIKE 'pgrst.db\_pre\_request=%'
  LIMIT 1;

  IF current_gate IS NOT NULL AND current_gate <> 'public.siga_api_pre_request' THEN
    RAISE EXCEPTION
      'A API já usa pgrst.db_pre_request = %. Juntar as duas funções antes de aplicar; nada foi mudado.',
      current_gate;
  END IF;

  EXECUTE 'ALTER ROLE authenticator SET pgrst.db_pre_request = ''public.siga_api_pre_request''';
END
$gate$;

NOTIFY pgrst, 'reload config';

-- ══════════ Confirmar ══════════
SELECT
  CASE WHEN EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'No OAuth apps'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_policies p
                        WHERE p.schemaname = 'public' AND p.tablename = c.relname
                          AND p.policyname IN ('No OAuth apps', 'No OAuth app inserts'))
  ) THEN 'aplicada' ELSE 'por aplicar' END AS "20261221100000 políticas OAuth",
  CASE WHEN to_regprocedure('public.siga_api_pre_request()') IS NOT NULL AND EXISTS (
    SELECT 1 FROM pg_db_role_setting s
      JOIN pg_roles r ON r.oid = s.setrole
     CROSS JOIN LATERAL unnest(s.setconfig) AS cfg
     WHERE r.rolname = 'authenticator'
       AND cfg = 'pgrst.db_pre_request=public.siga_api_pre_request'
  ) THEN 'aplicada' ELSE 'por aplicar' END AS "20261221100100 portão da API";
