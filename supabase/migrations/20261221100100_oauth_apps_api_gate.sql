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
