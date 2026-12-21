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
