<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

<!-- LOVABLE:END -->

- Keep the school database contract in `src/integrations/supabase/types.sga.ts`, refreshed by `siga:gen-types`; the exact TypeScript path and `.sga` module suffix resolve both aliased and relative type imports without changing generated Lovable clients or their connection settings.

# Continuação para agentes

**Ecossistema (ler ao abrir):** [docs/agents/ARCHITECTURE_HARMONIZATION.md](docs/agents/ARCHITECTURE_HARMONIZATION.md).

WEB vende (`painel/web`). ADMIN controla (`painel/admin`). SIGA trabalha (raiz). PAYFLOW cobra (`painel/payflow`; **desactivado: decidido a 15/11/2026, na produção só desde 21/12/2026 05:45 UTC**, ver `docs/agents/PAYFLOW_INTEGRATION.md`). DOC explica (`painel/docs`). Skill: `siga-ecosystem`.

Handoff e estado dos ciclos: [docs/agents/CONTINUE.md](docs/agents/CONTINUE.md).

**Segurança e infraestrutura — fase 1 (02/11/2026):** [handoff para Claude e critérios de validação](docs/agents/HANDOFF_SECURITY_2026-11-02.md). Alterações iniciais de limite de JSON e cache de login em branch isolada; não fazer merge nem deploy sem testes.

**Continuação coordenada com Claude Code (25/10/2026):** [correcção das categorias existentes de Definições, validações e pendências](docs/agents/HANDOFF_SETTINGS_2026-10-25.md). Ler antes de voltar a alterar SettingsCenter, sidebar ou modais.

Skills: `.cursor/skills/siga/SKILL.md`, `siga-web`, `siga-admin`, `siga-docs`, `siga-saas`, `siga-identity`, e `.cursor/skills/siga-*/SKILL.md` por módulo escolar.

**Velocidade e refinamento:** `.cursor/skills/siga-performance/SKILL.md` — optimizar o
que existe, sem acrescentar/remover funcionalidades ou elementos, sem aumentar a
interface nem alterar a identidade. Medir antes/depois e preservar segurança e dados.

**Visual mestre (sidebar/modais):** [docs/design/SIGA_VISUAL_MASTER_2026-10-23.md](docs/design/SIGA_VISUAL_MASTER_2026-10-23.md) — concavidade à direita e margem esquerda recta; catálogo autorizado, contexto por papel/escola e diálogos simples, sem eliminar campos nem fluxos. Evitar conflitos com a PR #259.

**Navegação contextual (Context Engine):** [docs/specs/SIGA_CONTEXT_ENGINE_2026.md](docs/specs/SIGA_CONTEXT_ENGINE_2026.md) —
motor único em `context-resolver.ts`/`context-registry.ts` (PR #332), menu em `ContextEntityNav`; opção A (sem coluna nova); não criar segunda sidebar nem segundo painel.

**Identidade Digital (domínios, e-mail, subdomínios):** skill `siga-identity` + docs em `docs/domains/`, `docs/email/`, `docs/cloudflare/`, `docs/multi-tenant/`, `docs/provisioning/`.

Auto-construção:

```sh
npm run siga:check
npm run siga:sql
npm run siga:scaffold -- <modulo> [--route=/caminho] [--with-page]
```

No SGA não aplicar migrações Lovable. SQL correcto: `npm run siga:sql`.

**Publicação (deploy):** contínua a cada merge na `main`, com vigilância que repete publicações
falhadas e abre a issue «Deploy de produção parado». Vias alternativas, segredos e diagnóstico:
[docs/releases/DEPLOY_VIAS.md](docs/releases/DEPLOY_VIAS.md). Um commit na `main` não é a
produção: só escrever «resolvido» ou «desactivado» depois de confirmar a versão no ar
(`x-siga-release`) ou a data da publicação na Cloudflare — de 22/11 a 21/12/2026 a produção
ficou parada enquanto os documentos davam as correcções como feitas (análise 23, P1-4).

**Base de dados — ler antes de qualquer SQL:** [docs/agents/DATABASE_RULES.md](docs/agents/DATABASE_RULES.md).
O Lovable está ligado à base de **produção**: uma migração aprovada corre nas escolas reais.
Em resumo: confirmar colunas em `supabase/PRODUCTION_SNAPSHOT.json`; triggers com
`siga_touch_updated_at()`; SQL idempotente; `is_school_member` inclui alunos e encarregados,
por isso nunca serve para escrita nem para dados sensíveis; tabelas sensíveis só com o
servidor (`FORCE ROW LEVEL SECURITY` + `REVOKE ALL … FROM PUBLIC, anon, authenticated`).

## Padrão visual obrigatório — SIGA Plus 2026

Antes de qualquer alteração de UI, navegação ou performance, ler
[docs/design/VISUAL_MASTER_2026.md](docs/design/VISUAL_MASTER_2026.md) integralmente.
É o contrato visual aprovado pelo proprietário em 23/10/2026, incluindo os
aditamentos: menu compacto e conteúdo em página por omissão; modais pequenos
apenas quando necessários; preferência alternativa por escola. Este contrato
substitui orientações visuais antigas incompatíveis sobre modais grandes e
expansão automática. Preservar identidade, funcionalidades, RBAC/MFA/RLS e dados.

A síntese operacional e integração do trabalho paralelo encontra-se em
[docs/design/SIGA_VISUAL_MASTER_2026-10-23.md](docs/design/SIGA_VISUAL_MASTER_2026-10-23.md).
Os dois documentos são complementares: o primeiro é o contrato de execução,
e o segundo reúne as orientações e evidências recuperadas do outro agente.
Não sobrescrever as alterações já publicadas das PRs #252, #259 ou #270.
Actualizar [a matriz de execução](docs/design/VISUAL_MASTER_STATUS.md) com
evidência por fase e módulo; não omitir requisitos nem declarar validação sem teste.

## Financeiro

Antes de alterar Tesouraria, Caixa, Faturas, Conciliação, Relatórios Financeiros ou
`src/features/finance`, ler [docs/specs/finance/FINANCE_MASTER_2026.md](docs/specs/finance/FINANCE_MASTER_2026.md):
a matriz rota → funções, a auditoria de integridade e as pendências. Regras permanentes:
uma página, uma finalidade; estados do dinheiro por `payment-states.ts`; nada aparece como
pago sem confirmação do fornecedor; o SIGA não é software certificado pela AGT e não o pode
sugerir. A aceitação mede-se por [docs/qa/finance/FINANCE_ACCEPTANCE_CHECKLIST.md](docs/qa/finance/FINANCE_ACCEPTANCE_CHECKLIST.md).

**Integridade pedagógica (26/10/2026):** ler [correcções, dependência SQL e limites de validação](docs/agents/HANDOFF_PEDAGOGICAL_INTEGRITY_2026-10-26.md) antes de alterar notas, devoluções, organização etária ou integrar os ramos de horários. Não publicar chamadas às RPC novas sem a migração validada no destino.

**Candidato pedagógico consolidado:** [handoff de integração de 26/10](docs/agents/HANDOFF_PEDAGOGY_CONSOLIDATED_2026-10-26.md). Inclui o trabalho da #338 e as correcções de integridade; não repetir a integração da #338. Publicado para revisão no PR #345 após autorização explícita do utilizador; migração nova e validação autenticada continuam pendentes.
