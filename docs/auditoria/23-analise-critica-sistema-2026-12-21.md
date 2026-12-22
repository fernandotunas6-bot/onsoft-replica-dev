# SIGA Plus — Análise crítica do sistema (21/12/2026)

Continua a [22](./22-analise-critica-sistema-2026-11-15.md) (15–22/11). Cobre o SIGA (raiz), o
ADMIN, o WEB, o DOC, o PayFlow, os websites das escolas, a app móvel (`/api/mobile/*` e o Worker
da app Android), o SIGA Desktop 2.x (Electron, novo a 20–21/12), o SIGA AI, a base de dados e o
processo de publicação. Base `main` `a4ece25` — a mesma que corre na produção desde hoje às
05:53 UTC. Ramo `claude/brave-hamilton-jx5cfg`.

**Sem SQL, sem deploy, sem escritas na produção e sem alterações ao código** — só este
documento. À produção só se fizeram pedidos de leitura (GET/HEAD) sem sessão; no navegador de
teste, todos os pedidos que não fossem GET/HEAD foram bloqueados. Na Cloudflare, só leituras da
API (Workers, domínios, Pages e histórico de publicações). Os limites estão no fim.

## Em uma frase

O código continua muito testado e o âmbito entre escolas aguentou todas as verificações, mas
**o que os documentos dão como feito não é o que corre na produção**: a publicação esteve parada
29 dias (22/11 → 21/12), por isso as correcções da análise 22 — incluindo a desactivação do
PayFlow, dada como feita «desde 15/11» — só chegaram hoje; o Worker da app Android não é
publicado desde 27/10 e continua com a chave de serviço; e o **painel ADMIN da produção está
inutilizável pelo menos desde 30/10** («Supabase em falta») sem que nenhuma verificação o tenha
apanhado. Na segurança, o servidor OAuth do Supabase aceita registo dinâmico de clientes e um
token assim obtido lê e grava pelo PostgREST com a RLS da pessoa; a sessão continua num cookie
legível por JavaScript, partilhado por sete aplicações em `*.portal-siga.com` — uma delas
criada ontem fora deste repositório.

## Linha de base (medida nesta sessão, `main` `a4ece25`)

| Verificação                    | Resultado                                                                                                                                                                                                                                            |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest                         | 927 ficheiros; **6 632 ✓, 1 ✗**, 25 ignorados (125 s). A falha é `tests/school-website/website-csp.test.ts`, que lê `public/_school-website` — saída de build ignorada pelo git (`.gitignore:89`). Num clone limpo falha; no CI passa (P3-4).        |
| `tsc --noEmit`                 | 0 erros                                                                                                                                                                                                                                              |
| ESLint                         | 0 erros, 61 avisos (os mesmos da 22)                                                                                                                                                                                                                 |
| `check:style` / `check:a11y`   | OK — 1 234 / 1 240 ficheiros; 67/67 rotas com o sistema de estilo; contraste, foco, etiquetas e teclado                                                                                                                                              |
| `bun audit --audit-level=high` | **15 vulnerabilidades (3 críticas, 12 altas)**; na 22 eram 0 (P2-5). Lockfile igual entre `18731a0` e `a4ece25`.                                                                                                                                     |
| CI da `main` (`a4ece25`)       | **3 verificações vermelhas**: auditoria de dependências, «Template frontend quality» (`npm audit`) e smoke E2E do ecossistema (`Playwright does not support chromium on ubuntu26.04-x64`). A auditoria e o E2E falham pelo menos desde 14/12 (P1-4). |
| Publicação                     | 7 falhadas de 22/11 a 19/12 no passo «Confirmar o token da Cloudflare»; 2 com sucesso hoje (`18731a0` 05:37, `a4ece25` 05:42 UTC). A produção responde `x-siga-release: a4ece25…`.                                                                   |
| Contrato SQL da publicação     | «As funções da lista de espera já existem na produção» (`siga_write_assessment_scores_atomic`, `siga_return_task_submission_atomic`, `siga_reorganize_enrollment_guarded`): o P0 da 22 está resolvido na base.                                       |
| Produção (leitura, sem sessão) | SIGA, WEB, DOC e website escolar respondem 200; **ADMIN: «Supabase em falta»** (P1-1); PayFlow: `status: disabled`; entrada do SIGA mais larga do que o telemóvel (P2-7).                                                                            |
| Server functions               | ~600; as de membro sem papel explícito revistas nos casos sensíveis (filtram por `loadStudentScope`/`assertCanSeeStudent`)                                                                                                                           |

## Estado dos achados da análise 22

| Achado | Estado a 22/11              | Estado hoje                                                                                                                                                                                                                                                                      |
| ------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0     | Pronto a aplicar            | **Resolvido na base.** Falta retirar as três funções de `FUNCOES_ESPERA_MIGRACAO` (`tests/security/espera-migracao.ts:28`) e recapturar `supabase/PRODUCTION_SNAPSHOT.json`, que é de 29/10 (P3-6).                                                                              |
| P1-1   | Mitigado (CSP nos websites) | **Aberto e agravado** (P1-3): código igual; CSP do SIGA continua só em relatório e com `'unsafe-inline'`; ADMIN, WEB e DOC sem `script-src`; sete aplicações no domínio do cookie.                                                                                               |
| P1-2   | Resolvido pela desactivação | **Só desde hoje.** O Worker `siga-plus-payflow` não teve nenhuma publicação entre 12/11 e 21/12 05:45: a chave única valeu como prova de pagamento e palavra-passe de administrador até hoje, apesar de o `AGENTS.md` dizer «desactivado desde 15/11/2026». Falta rodar a chave. |
| P1-3   | Parcial                     | **Pior do que parcial** (P1-5): o Worker `siga-yft` não é publicado desde 27/10 — a confirmação 2FA e a recusa de tokens OAuth de 22/11 não estão na produção. A rotação da chave não é verificável daqui.                                                                       |
| P2-1   | Resolvido no SIGA           | No SIGA, **só desde hoje**. O registo dinâmico continua anunciado e o PostgREST aceita os tokens: sobe para P1 (P1-2).                                                                                                                                                           |
| P2-2   | Resolvido (sem fixar SHA)   | Resolvido; acções ainda sem SHA e com Node 20 descontinuado (aviso do GitHub em todos os runs).                                                                                                                                                                                  |
| P2-3   | Resolvido                   | Resolvido; na produção desde hoje.                                                                                                                                                                                                                                               |
| P3-3   | Recomendações               | Sem mudanças conhecidas (não recontado): continua sem staging e com a chave de serviço em grande parte das leituras e escritas.                                                                                                                                                  |

## Achados, por prioridade

### P1-1 — O ADMIN da produção não funciona: é publicado sem a configuração do Supabase

**Onde.** `scripts/deploy-all.mjs:49-88` (`mergedEnv`) define os `NEXT_PUBLIC_*_URL` das outras
aplicações, mas não `NEXT_PUBLIC_SUPABASE_URL` nem `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`;
`.github/workflows/deploy-production.yml:163-197` só passa `VITE_SUPABASE_*`;
`painel/admin/src/lib/supabase/client.ts:3-17` só lê `NEXT_PUBLIC_*`;
`painel/admin/src/components/platform-admin-gate.tsx:23,77-90` mostra o cartão. O
`.github/workflows/ci.yml:326-327` passa as duas variáveis — por isso os testes do ADMIN passam
e a produção não.

**Prova.** `https://admin.portal-siga.com/tenants` mostra, em computador e telemóvel, «Supabase
em falta — Configure `NEXT_PUBLIC_SUPABASE_URL` e a chave pública em `painel/admin/.env.local`
(use `npm run siga:sync-env` na raiz)». Nenhum dos 20 pedaços JavaScript publicados tem o
identificador do projecto; o código publicado tem `env.NEXT_PUBLIC_SUPABASE_URL||""` por
resolver. Em 12 publicações do projecto Pages `siga-admin` verificadas, de 30/10 a 21/12,
**nenhuma** tem a configuração.

**Efeito.** Tudo o que o ADMIN controla — escolas/tenants, inscrições, administradores da
plataforma, webhooks de gateway — não se faz pela produção há pelo menos sete semanas. A
página expõe instruções internas de desenvolvimento ao público. A verificação depois de
publicar (`deploy-production.yml:254-264`) só olha para o PayFlow e para a raiz do SIGA; um
ADMIN partido responde 200.

**Correcção** (pequena; a chave publicável é pública):

1. Em `mergedEnv`: `NEXT_PUBLIC_SUPABASE_URL` com o mesmo valor de `VITE_SUPABASE_URL`, e
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` com o de `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. Um teste em `scripts/siga` que falha se o ambiente de build do ADMIN não tiver as duas.
3. Na verificação depois de publicar: o identificador do projecto num pedaço do ADMIN, ou a
   ausência de «Supabase em falta».
4. Trocar o texto do cartão por uma mensagem neutra («ADMIN indisponível; avise a equipa
   técnica»).

### P1-2 — Servidor OAuth com registo dinâmico: um token de «agente» lê e grava com a RLS da pessoa (sobe de P2-1)

**Onde.** Os metadados públicos do Supabase
(`/.well-known/oauth-authorization-server/auth/v1`) anunciam `registration_endpoint` (registo
dinâmico de clientes), o âmbito `offline_access`, PKCE `plain` e HS256. O consentimento
(`src/routes/[.]lovable.oauth.consent.tsx:98-99`) diz que a aplicação «poderá **consultar** o
SIGA Plus … através das ferramentas de consulta do agente». No retrato da base, 0 de 364
políticas olham para `client_id`. O SIGA recusa estes tokens
(`src/integrations/supabase/auth-middleware.ts:158`, `src/features/saas/platform-guard.ts:104`)
— na produção só desde hoje — mas o PostgREST aceita-os.

**Ataque.** Qualquer pessoa regista um cliente chamado «SIGA Plus» com um endereço de regresso
seu e envia o link de autorização a uma secretária ou tesoureira. O ecrã de consentimento do
próprio SIGA diz que a aplicação vai «consultar»; o endereço de regresso aparece numa linha
pequena. Com uma aprovação, o atacante recebe access token e refresh token (`offline_access`)
e fala directamente com `…supabase.co/rest/v1/` com a RLS dessa conta: lê as fichas dos alunos
da escola e grava o que as políticas deixam ao papel — durante semanas, até a sessão ser
revogada. Nada no SIGA mostra a ligação. Não ensaiado: criar um cliente seria uma escrita na
produção. As tabelas com `private.is_aal2()` só ficam fora de alcance se o token sair com
`aal1` — não verificado.

**Correcção**, por ordem:

1. **Proprietário, no Supabase Auth:** desligar o registo dinâmico de clientes, ou o servidor
   OAuth inteiro se o plugin MCP do Lovable não precisar dele na produção.
2. **Migração:** política RESTRICTIVE `(auth.jwt() ->> 'client_id') IS NULL` em INSERT,
   UPDATE e DELETE de todas as tabelas, e em SELECT nas sensíveis (pessoas, alunos, saúde,
   finanças, RH).
3. **Consentimento:** dizer «ler e alterar os dados que a sua conta pode alterar» e mostrar o
   domínio de regresso em destaque, com aviso quando não for conhecido.
4. **Definições → Segurança:** lista de aplicações ligadas, com «Revogar».

### P1-3 — A sessão continua num cookie legível por JavaScript, partilhado por sete aplicações (P1-1 da 22, agravado)

**Onde.** `src/integrations/supabase/shared-session-storage.ts:33` (`MAX_AGE_SECONDS` = 400
dias), `:72` (`Domain=<plataforma>; Path=/; Secure; SameSite=Lax`), escrito por
`document.cookie` (`:49-51`). `src/lib/security-headers.ts:23` envia
`Content-Security-Policy-Report-Only`, com `script-src 'self' 'unsafe-inline' …` — confirmado
nos cabeçalhos da produção hoje. ADMIN: só `frame-ancestors 'none'`; WEB e DOC: só
`frame-ancestors 'self'`.

**Novo.** Na conta Cloudflare há sete aplicações publicadas em `*.portal-siga.com`, todas
dentro do domínio do cookie:

| Endereço                                   | Serviço                                                      | Origem                         |
| ------------------------------------------ | ------------------------------------------------------------ | ------------------------------ |
| `portal-siga.com`, `app.`, `minha-escola.` | Worker `fernandotunas6-bot-onsoft-replica-dev`               | este repositório               |
| `www.` / `admin.` / `docs.`                | Pages `siga-web` / `siga-admin` / `siga-docs`                | este repositório               |
| `payflow.`                                 | Worker `siga-plus-payflow`                                   | este repositório               |
| `m.`                                       | Worker `siga-plus-mobile-v4-domain` (10/10)                  | não revisto                    |
| `escola.`                                  | **Worker `siga-plus`, criado a 20/12 05:19, com um segredo** | **não está neste repositório** |

Os websites das escolas (`<slug>.portal-siga.com`) chegam por rotas da zona, que não consegui
ler; pelo conteúdo, `ispab.` é servido pelo SIGA. O `escola.portal-siga.com` serve «SIGA Plus —
Gestão escolar» e liga-se à base de produção
(`connect-src https://xodgfmxiaunpamctfeea.supabase.co`). Um XSS em qualquer uma destas
aplicações, ou código não revisto numa delas, lê o access token e o refresh token de quem tenha
sessão no SIGA. Nota: o nome `escola` também é o exemplo usado na documentação para
`<escola>.portal-siga.com`.

**Ataque.** XSS persistente num campo mostrado no ADMIN, WEB ou DOC (sem CSP de scripts), ou
uma dependência comprometida num destes builds → `document.cookie` → refresh token → sessão
completa noutro computador.

**Correcção.**

1. **Proprietário:** confirmar a origem e o dono do Worker `siga-plus`; se for legítimo, pôr o
   código num repositório revisto; senão, retirar o domínio e o Worker.
2. **Curto prazo:** CSP obrigatória no SIGA (ler primeiro os relatórios de
   `/api/public/csp-report` e trocar `'unsafe-inline'` por nonces); `script-src 'self'` com
   hashes no ADMIN, WEB e DOC, que são estáticos.
3. **Médio prazo** (já recomendado na 22): sessão `HttpOnly` gerida pelo Worker ou, no mínimo,
   cookie no anfitrião exacto do SIGA e `Max-Age` igual à vida real da sessão.

### P1-4 — Publicação parada 29 dias, CI vermelho e documentos que dão como feito o que não está na produção

**Onde.** `.github/workflows/deploy-production.yml:113` (passo «Confirmar o token da
Cloudflare»); 7 publicações falhadas de 22/11 a 19/12; issue #446 «Deploy de produção parado»
aberta a 22/11 e fechada hoje às 05:54 UTC. Cloudflare: `siga-plus-payflow` sem publicações entre
12/11 e 21/12; `siga-yft` sem publicações desde 27/10. `AGENTS.md` («PAYFLOW … desactivado
desde 15/11/2026»); a secção «Seguimento» da 22 marca P1-2, P2-1 e P2-3 como resolvidos. No CI da
`main`: auditoria de dependências e smoke E2E vermelhos pelo menos desde 14/12, e hoje também
«Template frontend quality»; hoje o E2E nem chega a correr (`@playwright/test` 1.55.1 não
suporta o `ubuntu-latest` actual, 26.04). A publicação não depende do CI e seguiu.

**Efeito.** Durante 29 dias a produção correu `b581530` (12/11): sem a recusa de tokens OAuth
no SIGA, com o PayFlow e a sua chave única activos, sem o limite novo do webhook EMIS/Unitel. A
vigilância funcionou — abriu a #446 no próprio dia — mas o alerta ficou numa issue do GitHub. O
Worker da app Android nem faz parte da publicação contínua. Quem lê o `AGENTS.md` ou a 22
acredita que o PayFlow está desligado desde 15/11 e que o P2-1 está fechado.

**Correcção.**

1. Alerta fora do GitHub (e-mail/WhatsApp ao proprietário) quando a publicação falha duas
   vezes seguidas ou a produção fica mais de 48 h atrás da `main`.
2. Token da Cloudflare com validade conhecida e aviso 14 dias antes de expirar.
3. Incluir o `siga-yft` na publicação contínua, ou desligá-lo (P1-5).
4. Regra para agentes: «Resolvido» só depois de confirmar `x-siga-release` ou a data da
   publicação na Cloudflare. Corrigir o `AGENTS.md` («desactivado na produção a 21/12/2026»).
5. CI: `runs-on: ubuntu-24.04` nos trabalhos com Playwright (ou actualizar o Playwright); a
   auditoria vermelha tem de chegar a alguém (P2-5).

### P1-5 — A chave de serviço continua no Worker da app Android, sem as correcções da 22 (P1-3 da 22)

**Onde.** `.github/workflows/estudo-yft-siga.yml:70-80` põe `SUPABASE_SERVICE_ROLE_KEY` no
segredo `SGA_SUPABASE_SECRET_KEY` do Worker. Cloudflare: `siga-yft` publicado pela última vez a
27/10 08:03; `https://siga-yft.valentinocanguele.workers.dev` responde 200.

**Efeito.** Um segundo backend com a chave que ignora a RLS, que reimplementa o âmbito escola /
educando, e que na produção **não** recusa tokens OAuth nem exige o segundo passo do 2FA. Uma
falha de âmbito nele é uma fuga de todas as escolas. A chave foi colada numa conversa a 26/10;
a rotação pedida na 22 não é verificável daqui.

**Correcção.** (1) Rodar a chave secreta do Supabase (Worker do SIGA, `siga-yft`, GitHub);
(2) publicar já o `siga-yft` com as correcções de 22/11, ou desligá-lo (`workers.dev`
desactivado) se a app ainda não estiver nas lojas; (3) levar a app para `/api/mobile/*` — as
rotas existem e chamam as mesmas server functions, com o mesmo login e limites (verificado
nesta análise).

### P2-1 — Contas com vários papéis: três definições de «papel», e a autorização depende da ordem da base

**Onde.**

- **Ecrã:** «Mudar Área (Perfil)» (`src/components/layout/AppSidebar.tsx:621`) grava o papel
  activo só no `localStorage` (`src/features/auth/use-current-account.ts:51,148`);
  `canAccessPath` decide o menu com esse papel.
- **Servidor TS:** `listUserSchoolMemberships` (`src/integrations/supabase/sga.ts:167-197`)
  escolhe o papel principal = administrador se houver, senão `roles[0]` de uma consulta a
  `member_roles` **sem ordem**. `requireSgaWriter*` só aceita esse papel
  (`src/integrations/supabase/sga-admin.ts:104,277`). Mas cerca de 30 ficheiros (ensino superior,
  comunicações, exames, resultados finais, competências, pedidos de alteração de notas…) usam
  `allAppRoles` — qualquer papel da conta.
- **SQL:** `private.sga_app_role`
  (`supabase/migrations/20260930174857_audit_atomic_workflows_and_school_context.sql:43-62`)
  escolhe administrador e depois o `role_id` (UUID) mais baixo.

**Efeito.** Uma professora que também é secretária vê no menu a área que escolheu, mas o
servidor decide pelo papel que a base devolver primeiro — normalmente o mesmo, mas a ordem muda
quando se editam os papéis da conta ou a tabela é reorganizada: a matrícula que ontem gravava
passa a dar «Sem permissão para esta operação na escola» sem ninguém ter mexido nas permissões. Em exames passa (usa
todos os papéis); em finanças ou pessoas pode não passar; as políticas SQL com `sga_app_role`
dão uma terceira resposta. Não é escalada de privilégio — todos os papéis são da própria conta
— mas é autorização não determinística e incoerente entre módulos, o pior tipo de defeito para
o suporte.

**Correcção.** Uma regra única: (a) autorização pela união dos papéis em `requireSgaWriter*` e
uma função SQL `private.user_has_role(escola, papel)`; ou (b) papel activo enviado pelo cliente
(como a escola activa) e validado no servidor contra os papéis da conta. Até lá, precedência
fixa (Administrador > Secretaria > Tesouraria > Professor > …) em TS e em SQL. Teste: conta
Professor + Secretaria nas duas ordens possíveis.

### P2-2 — SIGA AI: «Escola» e «Público da escola» são a mesma coisa na pesquisa

**Onde.** `src/features/siga-ai/components/AiDocumentsPanel.tsx:61` (âmbito por omissão
`school`) e `:116-118` («Pessoal (só eu)», «Escola», «Público da escola»);
`src/lib/siga-ai/qdrant-client.server.ts:131-147` (`buildSchoolFilter`: `school` **ou**
`public` para qualquer membro); `src/features/siga-ai/gateway.server.ts:106` (os perfis
permitidos por omissão incluem `aluno`), `:250-255` (Aluno e Encarregado → perfil `aluno`),
`:467-473` (a pesquisa não recebe o perfil), `:864` (só Administrador e Secretaria carregam
documentos da escola).

**Efeito.** A secretaria carrega o regulamento interno, a grelha salarial ou uma acta com o
âmbito que vem seleccionado («Escola»), a pensar que fica para o pessoal. Um aluno ou um
encarregado pergunta à IA «quanto ganha um professor do nível II?» e recebe a resposta, com
citação e um excerto de 280 caracteres. Não exige ataque nenhum.

**Correcção.** No filtro, `school` só para perfis de pessoal e `public` para todos; passar o
perfil a `retrieveContext`. No ecrã: «Pessoal da escola» e «Toda a comunidade (alunos e
encarregados)», com «Pessoal da escola» por omissão. Teste do filtro por perfil.

### P2-3 — Desktop 2.x: no Windows, as actualizações automáticas serão recusadas sem certificado

**Onde.** `electron/electron-builder.yml:36-39` (`signtoolOptions.publisherName: OnSoft`, fixo);
`docs/desktop/ELECTRON_RUNTIME.md:142-149` («No Windows e no Linux funciona» sem assinatura).

**Prova** (código das versões fixadas, lido nesta sessão). O app-builder-lib 26.18.0 escreve
`publisherName` no `app-update.yml` sempre que está no yml, haja ou não certificado
(`computedPublisherName` devolve o valor configurado; `verifyUpdateCodeSignature` está ligado
por omissão). O electron-updater 6.8.11 corre `Get-AuthenticodeSignature` no instalador
descarregado e, se não estiver assinado por «OnSoft», lança `ERR_UPDATER_INVALID_SIGNATURE`.
Sem `WIN_CSC_LINK`, a 2.0.0 instala-se mas nunca recebe a 2.0.1: cada posto reinstala à mão.

Além disso, a integridade das actualizações do Electron é a da release do GitHub (`latest.yml`
e instalador vêm do mesmo sítio). A 1.x (Tauri) tinha uma chave própria (minisign). Quem
conseguir publicar uma release no repositório publica uma actualização para todos os postos.

Ainda não há nenhuma 2.x publicada (as releases vão até `v1.3.3`): corrigir antes da primeira
é barato. **Correcção:** certificado no CI antes da 2.0.0, ou retirar `publisherName` enquanto
não houver certificado; corrigir a documentação; tags protegidas e publicação só pelo workflow,
com revisão.

### P2-4 — Doze funções da base de produção sem definição no repositório

**Onde.** O retrato de 29/10 lista-as; nenhuma tem `CREATE FUNCTION` em `supabase/migrations`,
`scripts/siga/migrations`, `docs/agents/*.sql` ou `supabase/*.sql`:

- `private.course_unit_enrollments_no_delete`, `private.program_subject_prerequisites_same_program`;
- `public.approve_school_access_request(p_request_id, p_reviewer_id, p_person_id)`,
  `public.submit_approved_school_enrollment(p_request_id, p_user_id, p_payload)`;
- `public.hr_serialize_salary_payroll` e sete guardas da folha salarial:
  `hr_guard_finalized_payroll_source_events`, `hr_guard_payroll_input_freshness`,
  `hr_guard_payroll_item_arithmetic`, `hr_guard_payroll_pending_inputs`,
  `hr_guard_payroll_policy_history`, `hr_guard_payroll_stale_items`,
  `hr_guard_published_salary_scale`.

A migração `20261005050000_hr_reverse_payroll_payment_lock_states.sql:7` depende do
comportamento de `hr_guard_payroll_item_arithmetic` sem o ter no repositório.

**Efeito.** As regras que impedem uma folha salarial errada, a aprovação de pedidos de acesso e
a submissão de matrículas aprovadas existem só na produção: não se revêem, não se testam em
PGlite, não se restauram, e um `CREATE OR REPLACE` noutra migração apaga-as sem ninguém notar.
As duas funções públicas com `p_reviewer_id`/`p_user_id` merecem revisão do `GRANT`: correm
com os direitos de quem chama, segundo o retrato, mas o `EXECUTE` por omissão é de `PUBLIC`.

**Correcção.** Com acesso à base: `pg_get_functiondef` das doze → migração idempotente
`…_recapture_production_functions.sql`, sem mudar comportamento, com os `GRANT/REVOKE`
actuais; recapturar o retrato (P3-6).

### P2-5 — Dependências: 15 vulnerabilidades conhecidas (3 críticas)

| Pacote                   | Via                           | Gravidade e onde pesa                                                                                                                                                                                                                                                          |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vite` 8.2.4             | directa                       | **Crítica** (GHSA-p4f5-76q4-ffq7, < 8.2.5): execução remota de código no servidor de desenvolvimento exposto. `package.json:7` corre `vite dev --host 0.0.0.0`: qualquer máquina na mesma rede (Wi-Fi da escola, café) chega ao computador do programador, onde está o `.env`. |
| `cross-spawn` 7.0.6      | eslint, `@lovable.dev/mcp-js` | Crítica/alta, só Windows; ferramentas de desenvolvimento                                                                                                                                                                                                                       |
| `websocket-driver` 0.7.5 | firebase → faye-websocket     | Crítica/altas (negação de serviço); só em Node — no browser o Firebase usa WebSocket nativo                                                                                                                                                                                    |
| `dompurify` 3.4.17       | jspdf                         | Alta (`SAFE_FOR_TEMPLATES`); exportação PDF                                                                                                                                                                                                                                    |
| `unzipper` 0.10.14       | exceljs                       | Alta (Zip Slip); só escreve ficheiros em Node — no browser e no Worker não há disco                                                                                                                                                                                            |
| `ws` 8.21.3              | jsdom, happy-dom, devtools    | Alta (negação de serviço); testes e devtools                                                                                                                                                                                                                                   |

O CI apanhou-as (o passo está vermelho desde pelo menos 14/12), mas ninguém agiu (P1-4).
**Correcção:** `vite` ≥ 8.2.5 já; `bun audit fix` para o resto dentro dos intervalos;
`--host 0.0.0.0` só num `dev:lan` explícito.

### P2-6 — Cobranças AppyPay: pagamento em duplicado fica silencioso e «em revisão» fica preso

**Onde.**

- `src/features/finance/appypay.functions.ts:107-122` — o valor em falta conta só recibos
  emitidos, não cobranças em aberto;
- `src/features/finance/appypay-reconcile.server.ts:110-133` e
  `src/features/finance/gateway-webhook-handler.ts:181-188` — se a factura já está paga, a
  liquidação devolve `alreadyPaid` e a cobrança fica «paid» sem recibo nem aviso;
- `appypay-reconcile.server.ts:93-108` — a reclamação só aceita `pending/failed/expired` ou
  `settling` antigo: uma `needs_review` nunca volta a ser liquidada;
- `appypay-reconcile.server.ts:56` — a verificação do identificador só corre se a AppyPay o
  devolver;
- `src/routes/api/public/payments/appypay.tsx:21` (token do webhook na query string, que fica
  nos registos de acesso) e `:50-54` (liga o `id` do corpo à cobrança que ainda não tem
  `provider_charge_id`);
- `src/lib/appypay.server.ts:136` — `Math.random` no identificador.

**Cenário.** Na tesouraria geram-se duas referências para a mesma propina (o encarregado pediu
duas vezes, ou dois funcionários); o encarregado paga as duas. A segunda confirmação encontra a
factura paga, marca a cobrança como «paid» e não emite recibo: o dinheiro entrou duas vezes, o
SIGA mostra um recibo, e nenhum ecrã diz que há um valor a devolver. No sentido contrário, uma
confirmação que falha a liquidar passa a «needs_review» e nenhum processo a retoma.

**Correcção.** Ao criar uma cobrança, descontar as `pending/settling` da mesma factura (ou
recusar uma segunda em aberto); quando `alreadyPaid` vier de uma cobrança nova, estado próprio
«paga em duplicado — devolver», visível na Conciliação; acção «Repetir liquidação» para
`needs_review`; exigir que o identificador remoto exista e coincida; `crypto.getRandomValues`
no identificador. Não verifiquei se a AppyPay está ligada na produção: se não estiver, corrigir
antes de ligar.

### P2-7 — O ecrã de entrada é mais largo do que o telemóvel

**Onde.** `src/components/auth/GoogleIdentityButton.tsx:193-201`: `width: Math.max(200,
Math.min(400, Math.floor(container.current.clientWidth || 360)))`, sem `locale`.

**Prova** (Chromium, produção, iPhone SE, iPhone 13, Galaxy S9+, Pixel 7). O iframe do botão
Google fica com 380 px e a página passa a 428 px de largura em todos (ecrãs de 320 a 412 px).
No iPhone 13 o cartão de entrada aparece cortado à direita: a borda dos campos e «Esqueceu a
senha?» saem do ecrã. O botão diz «Sign in with Google» num ecrã em português. Os verificadores
`check:style` e `check:a11y` são estáticos e não o apanham.

**Efeito.** O ecrã mais usado do sistema abre desalinhado no aparelho que a maioria dos
encarregados e alunos usa.

**Correcção.** Medir com `ResizeObserver` e desenhar o botão só com largura > 0, limitada a
`min(contentor, innerWidth − 48)`, sem o valor por omissão de 360; `locale: "pt-PT"`; teste
Playwright na entrada a 360 px (`scrollWidth <= innerWidth`).

### P3-1 — Login: o limite por conta conta o texto tal como foi escrito

`src/features/access/server.ts:904-906` usa `identifier.trim().toLowerCase()` como chave, mas a
procura normaliza (`src/lib/angola-identity.ts:10-15`: maiúsculas, sem espaços, pontos e
hífenes). «004212984LA042», «004 212 984 LA 042» e «0042-12984-LA042» são três contadores de
10 tentativas para a mesma conta. O hCaptcha obrigatório no Supabase
(`src/components/auth/AuthCaptcha.tsx:7-10`) torna a força bruta cara — por isso P3.

O contrário também pesa: o limite é consumido antes do captcha e da senha, e os números de
aluno são sequenciais (`1 + AA + 4 dígitos`). Com IPs variados, alguém bloqueia durante 15 min,
repetidamente, a entrada por número de todos os alunos de uma escola (época de exames).
**Correcção:** chave pela forma normalizada; contar por conta só as respostas «senha errada»
do Supabase, não os pedidos (o limite por IP continua antes).

### P3-2 — Desktop 2.x: navegação demasiado larga na janela principal

`electron/src/config.ts:29-40` aceita qualquer `https://*.supabase.co/auth/v1/*` — o projecto de
qualquer pessoa — e não há `will-redirect` (`electron/src/main.ts:177-181` só trata
`will-navigate`). Um link para o `/auth/v1/verify` do projecto de um atacante, com
`redirect_to` para um site falso, abre na janela principal, sem barra de endereço, uma página
que imita a entrada do SIGA. A ponte `sigaDesktop` e o IPC continuam protegidos (janela
principal + origem, `main.ts:112-121`): é só phishing. **Correcção:** só o projecto
`xodgfmxiaunpamctfeea`; `will-redirect` com a mesma regra; `will-navigate` também na janela do
Google.

### P3-3 — Leituras que gravam, protegidas pela guarda de leitura

`getAttendanceCallSheet` (`src/features/pedagogica/attendance-server.ts:559-569`, `insert` em
`siga_attendance_sessions` a `:646-660`) e `listTeacherAttendanceSessions` (`:191`, `upsert`)
usam `requireSgaWriterFor` (modo leitura): uma escola suspensa ou arquivada continua a criar
sessões de chamada, e uma conta com «Leitura» em Pedagógica também. Impacto baixo (sessões
vazias), mas é a classe de defeito que `assertTenantAllowsWrites` quis fechar (auditoria 13,
A1). **Correcção:** `requireSgaWriterForWrite` no ramo que cria, ou criar a sessão só no POST
que grava a chamada.

### P3-4 — Um teste depende de uma saída de build

`tests/school-website/website-csp.test.ts:143-147` lê `public/_school-website`, ignorado pelo
git: num clone limpo, `vitest run` falha. **Correcção:** gerar no `beforeAll` (o script existe:
`scripts/siga/build-school-website.mjs`) ou `skipIf` com mensagem clara.

### P3-5 — Websites das escolas: a CSP bloqueia as métricas da Cloudflare

A CSP obrigatória (`script-src 'self'`) bloqueia o `beacon.min.js` que a Cloudflare injecta (erro
na consola em `ispab.portal-siga.com`): as métricas dos sites não contam nada. **Correcção:**
desligar a injecção automática para os sites, ou acrescentar
`https://static.cloudflareinsights.com` (o `escola.` já o faz).

### P3-6 — O retrato da produção tem dois meses

`supabase/PRODUCTION_SNAPSHOT.json` é de 29/10. O `DATABASE_RULES.md` manda confirmar colunas
nele antes de qualquer SQL, e desde então a produção recebeu pelo menos as funções do P0: os
agentes escrevem SQL contra uma fotografia antiga. **Correcção:** recapturar (o passo de
contrato da publicação também o pede) e repetir todos os meses.

### P3-7 — Diversos

- `src/features/finance/emiss-multicaixa.ts:109`: a validade da referência EMIS sai em data UTC;
  entre as 00:00 e a 01:00 de Luanda fica com um dia a menos.
- `listAcademicDirectory` (`src/features/students/server.ts:1118`) devolve `select("*")` de
  anos, cursos, classes e turmas a qualquer membro, incluindo alunos e encarregados. São dados
  organizacionais, sem dados pessoais: reduzir as colunas.
- Chat: `reply_to` não é validado como sendo da mesma conversa
  (`src/features/messages/chat-server.ts:117,134`); o ecrã filtra.
- Entrada: quatro `h1` (um por diapositivo do carrossel) e, na transição, os dois títulos
  sobrepostos ficam ilegíveis; `h2` e `aria-hidden` nos inactivos.
- Acções do GitHub em Node 20 (descontinuado) e sem SHA (P2-2 da 22).

## Mapa por aplicação

| Aplicação                              | Produção a 21/12                                   | Achados                                        |
| -------------------------------------- | -------------------------------------------------- | ---------------------------------------------- |
| SIGA (Worker)                          | `a4ece25` desde 05:53; CSP só em relatório         | P1-2, P1-3, P2-1, P2-2, P2-6, P2-7, P3-1, P3-3 |
| ADMIN (Pages)                          | **Inutilizável** desde pelo menos 30/10            | P1-1, P1-3                                     |
| WEB (Pages)                            | OK em computador e telemóvel                       | P1-3 (sem CSP de scripts)                      |
| DOC (Pages)                            | OK                                                 | P1-3 (sem CSP de scripts)                      |
| PayFlow                                | Desactivado de facto desde hoje 05:45              | P1-4; rodar a chave                            |
| Websites das escolas                   | OK; CSP obrigatória                                | P3-5                                           |
| App Android (`siga-yft`)               | Worker de 27/10, com a chave de serviço            | P1-5                                           |
| App móvel (`/api/mobile/*`)            | Mesmas server functions, login e limites do portal | P3-1                                           |
| Desktop 1.x (Tauri)                    | `v1.3.3`                                           | —                                              |
| Desktop 2.x (Electron)                 | Sem versão publicada                               | P2-3, P3-2                                     |
| `escola.portal-siga.com` (`siga-plus`) | Criado a 20/12, fora deste repositório             | P1-3                                           |
| `m.portal-siga.com` (mobile v4)        | Worker de 10/10                                    | não revisto                                    |

## O que está bem

- **Âmbito entre escolas.** 63 consultas por `id` sem `school_id` encontradas; as relevantes
  revistas à mão (importação, acessos, chat, tarefas, notificações, perfis, Zoom) validam a
  escola antes. Nenhum IDOR encontrado — heurística, não prova de ausência.
- **Autenticação.** `requireSupabaseAuth`: `getClaims` → `getUser` → HS256 só com assinatura
  verificada; recusa tokens OAuth; 2FA confirmado. Cron com segredo de 24+ caracteres e
  comparação em tempo constante; catracas e webhooks EMIS/Unitel com HMAC e limites.
- **XSS.** Os sítios que escrevem HTML (horário imprimível, QR, websites das escolas) escapam o
  conteúdo; os websites têm CSP obrigatória.
- **Relatório geral novo (20/12).** Só Administrador; lê com o JWT da pessoa; período até 366
  dias; exclui facturas anuladas e conta só recibos recebidos.
- **Dinheiro e notas.** Multa por atraso e totais (`late-fee.ts`, `invoice-settlement.ts`)
  iguais às funções SQL; recibos `issued/reversed` coerentes; notas arredondadas a uma casa,
  «PENDENTE» quando incompletas, regras da PAP (`assessment-engine.ts`).
- **Desktop 2.x.** Cofre com scrypt + AES-256-GCM; recibos do servidor (`withOfflineReceipt`) só
  depois da autorização; `contextIsolation`, `sandbox`, sem `nodeIntegration`, IPC preso à
  janela principal e à origem.
- **SIGA AI.** Documentos da escola só por Administrador e Secretaria; filtro por escola
  obrigatório no Qdrant; limite por hora; modelo pedido só se estiver instalado.
- **Base de dados.** 216 tabelas com RLS; escritas com `is_school_member` sempre combinadas com
  o papel; `school_settings` sem segredos; `school_integrations` sem grants a `authenticated`.
- **Visual.** Estilo e acessibilidade estáticos a 100 %; WEB, DOC e website escolar sem
  transbordo nem erros em computador e telemóvel; a abertura animada aparece uma vez por
  sessão, tem «Saltar» e respeita «reduzir movimento».

## Ordem sugerida

1. **Hoje, código pequeno:** ADMIN com `NEXT_PUBLIC_SUPABASE_*` na publicação e verificação
   depois de publicar (P1-1).
2. **Proprietário, Supabase:** desligar o registo dinâmico ou o servidor OAuth (P1-2).
3. **Proprietário:** rodar a chave secreta do Supabase e a do PayFlow; publicar ou desligar o
   `siga-yft` (P1-5); confirmar a origem do Worker `siga-plus` (P1-3).
4. **Código:** política RESTRICTIVE para tokens com `client_id` e texto do consentimento
   (P1-2); `vite` ≥ 8.2.5 (P2-5); filtro do SIGA AI por perfil (P2-2).
5. **Código:** regra única de papéis (P2-1); cobranças AppyPay (P2-6); largura do botão Google
   (P2-7).
6. **Antes da 2.0.0:** assinatura e `publisherName` do Electron (P2-3); navegação (P3-2).
7. **Base:** recapturar as doze funções e o retrato (P2-4, P3-6).
8. **Processo:** alerta de publicação fora do GitHub; Playwright no CI; «Resolvido» só com a
   produção confirmada (P1-4); CSP obrigatória no SIGA e nos estáticos (P1-3).

## Limites desta análise

- **Sem sessão** em nenhuma aplicação: nada foi testado com uma conta (papéis múltiplos, 2FA,
  SIGA AI, AppyPay); os cenários vêm do código.
- **Sem SQL na produção.** A API de gestão do Supabase recusou o acesso desta sessão (401): a
  configuração do Auth (servidor OAuth, captcha, duração das sessões) vem dos metadados públicos
  e do código; as funções da base vêm do retrato de 29/10.
- O registo dinâmico de clientes OAuth **não foi ensaiado** (criar um cliente seria escrever na
  produção).
- **Cloudflare:** só leituras (Workers, domínios, Pages, publicações). As rotas da zona não
  estavam acessíveis: a lista de aplicações em `*.portal-siga.com` pode estar incompleta. Há
  mais Workers na mesma conta (`ispab`, `andorinhas`, `edu-rede-demonstracao`,
  `kangest-licencas`, `medusadev-preview`), sem domínio próprio em `portal-siga.com` na lista de
  domínios.
- O Electron não foi construído nem executado; o comportamento do actualizador vem do código
  das versões fixadas (app-builder-lib 26.18.0, electron-updater 6.8.11).
- Não revistos: app Flutter (`mobile-flutter/`), Worker `siga-plus-mobile-v4-domain`,
  Desktop 1.x e o código do Worker `siga-plus` (não está no repositório).
- As procuras de IDOR e de guardas foram heurísticas (scripts sobre o código), revistas à mão
  nos casos relevantes.
- Medido com Node 22 (o CI usa 24) e bun 1.4.4. Vitest, `tsc`, ESLint, estilo e acessibilidade
  sobre `a4ece25`; `bun audit` sobre `18731a0`, com lockfile igual ao de `a4ece25`.

## Seguimento — correcções publicadas (21–22/12/2026)

Pedido do proprietário: corrigir o ADMIN da produção primeiro e depois tudo. PR #448, **na
produção desde 22/12/2026, cerca das 00:52 UTC**: `x-siga-release` `cc957d4` e publicação das cinco
apps verde. **Nenhum SQL foi aplicado.** «Publicado» quer dizer que o código está no ar; nada foi
ensaiado com uma conta real.

| Achado   | Estado                          | O que mudou e o que falta                                                                                                                                                                                                                                                                             |
| -------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-1     | Publicado                       | O ADMIN constrói-se com a configuração do Supabase, a publicação pára se ela faltar no bundle e um passo final confirma-a no ar (`check-admin-published.mjs`). A 22/12 a verificação passou em `siga-admin.pages.dev` e em `admin.portal-siga.com`, e o ecrã de entrada abre sem «Supabase em falta». |
| P1-2     | Parcial; SQL por aplicar        | Consentimento honesto e «Aplicações ligadas» com Revogar. Por aplicar: `docs/agents/SIGA_aplicar_aplicacoes_oauth_2026-12-21.sql`. **Proprietário:** desligar o registo dinâmico no Supabase.                                                                                                         |
| P1-3     | Parcial                         | ADMIN, WEB e DOC com CSP de scripts **obrigatória** (`static-csp.mjs`). SIGA com nonce por pedido, sem `'unsafe-inline'`, ainda em relatório. Falta: impô-la no SIGA, a sessão fora do alcance do JavaScript e a origem do Worker `siga-plus` (**proprietário**).                                     |
| P1-4     | Parcial                         | Playwright em `ubuntu-24.04`, aviso da validade do token da Cloudflare, datas reais do PayFlow. Falta o alerta fora do GitHub (**proprietário** escolhe o canal).                                                                                                                                     |
| P1-5     | Aberto                          | **Proprietário:** rodar a chave secreta do Supabase; publicar ou desligar o `siga-yft`.                                                                                                                                                                                                               |
| P2-1     | Servidor feito; SQL por aplicar | Uma só precedência de papéis no servidor. Por aplicar: `docs/agents/SIGA_aplicar_papeis_escola_2026-12-21.sql`.                                                                                                                                                                                       |
| P2-2     | Publicado                       | Documentos «da escola» do SIGA AI só para a equipa.                                                                                                                                                                                                                                                   |
| P2-3     | Na `main`, sem instalador       | O editor do Windows vem do certificado. Falta o certificado (**proprietário**) e gerar a 2.x.                                                                                                                                                                                                         |
| P2-4     | Aberto                          | As doze funções só se recapturam com acesso de leitura à base.                                                                                                                                                                                                                                        |
| P2-5     | Publicado                       | Sem altas nem críticas na raiz e nos painéis, com duas excepções escritas em `docs/SECURITY.md`. O PayFlow levava também o RSC 19.2.8 (GHSA-xqc2-xf4c-x3h3), que o CI não via; está em 19.2.9.                                                                                                        |
| P2-6     | Publicado                       | Pagamento AppyPay em duplicado, revisão e identificador.                                                                                                                                                                                                                                              |
| P2-7     | Publicado                       | O botão Google cabe no telemóvel.                                                                                                                                                                                                                                                                     |
| P3-1 a 5 | Publicado                       | Limite do login por conta normalizada, guarda de escrita nas presenças, teste sem build, métricas nos websites. A navegação do Electron (P3-2) está na `main` e só chega aos postos com o instalador da 2.x.                                                                                          |
| P3-6     | Aberto                          | O retrato da produção precisa de acesso de leitura à base.                                                                                                                                                                                                                                            |
| P3-7     | Publicado                       | Validade EMIS em dias de Luanda, directório académico sem colunas a mais, citação do chat confirmada, títulos da entrada, acções do GitHub fixadas por SHA.                                                                                                                                           |

**CSP: como foi verificada.** No Chromium, com o beacon da Cloudflare simulado e a rede externa
bloqueada: 112 páginas dos estáticos, com e sem política, iguais depois de carregadas (só o Zod experimenta
`eval` e segue sem ele); 73 rotas do SIGA **sem sessão**, com a política em relatório e imposta,
0 violações. Um script em linha, um `onerror` e um script de outro domínio injectados correm sem
política e param com ela. **Antes de a impor no SIGA:** ler os relatórios da produção com
sessões reais (os ecrãs depois da entrada não foram vistos) e resolver a pré-visualização do
Estúdio do website, um `srcDoc` que herda a política da página e usa um nonce próprio.
