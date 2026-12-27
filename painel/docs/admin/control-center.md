# SaaS Control Center (ADMIN)

O **ADMIN** (`painel/admin`, porta **3005**) é a consola da plataforma SIGA Plus.
Gerencia tenants, subscrições, domínios, operadores e auditoria — **não** gere
alunos, pautas nem propinas escolares.

## Quem entra

Contas em `platform_admins` (Supabase Auth). O **administrador escolar**
(Diretor, Secretário no SIGA) **não** tem acesso.

Login: [Control Center SaaS](https://admin.portal-siga.com/sign-in) → redirecciona para
`/tenants` após autenticação (ou `http://localhost:3005/sign-in` em dev local).

## Rotas principais

| Rota | Função |
| --- | --- |
| `/tenants` | Escolas clientes, estado, métricas, sync utilização, «Gerir» plano/trial |
| `/siga-plus` | Aplicação SIGA Plus: se está no ar e em que versão, que escolas gravam nela, limite de alunos, e que módulos cada uma pode ter |
| `/siga-plus/faturas` | Faturas dos contratos das escolas: emitir, imprimir em A4 ou em rolo, dar por pagas e anular |
| `/subscriptions` | Histórico `subscriptions` (plano, período, MRR) |
| `/domains` | Subdomínios `*.portal-siga.com` + domínios custom |
| `/platform-admins` | Conceder/revogar operadores da plataforma |
| `/audit` | Últimos eventos `saas_audit_logs` |
| `/dashboard-2` | Operações gateway + health público do PayFlow |
| `/settings/billing` | Catálogo de planos SaaS (API) |

Nova escola: abrir o [portal WEB `/start`](https://www.portal-siga.com/start) — o
wizard chama `POST /api/saas/signup` no SIGA.

## Aplicação SIGA Plus

[escola.portal-siga.com](https://escola.portal-siga.com) é **um só endereço para todas as escolas**, por isso não
aparece na lista de escolas: gere-se em `/siga-plus`. O que se decide sobre uma escola vale também lá:

- **Suspender, atraso ou fim do trial:** a escola consulta e não grava; um aviso no topo diz porquê.
- **Reactivar, prolongar o trial ou registar um pagamento:** volta a gravar, no máximo 5 minutos depois.
- **Limite de alunos e de espaço:** a aplicação recusa o que passar do plano.
- **Módulos:** a regra de cada um para todas as escolas, ou só para uma (também no separador «Módulos» da página dela).
  Pode ser *Permitido* (a escola liga e desliga), *Sempre ligado*, *Só consulta* ou *Não permitido*, com um prazo e uma
  nota que a escola lê. Aparecem aqui os módulos que as escolas pedem. A regra está no servidor da aplicação
  (`/api/plataforma/modulos`), que o ADMIN chama com a sessão da pessoa; mudar pede o código se a última confirmação já
  tiver uns minutos.

### Faturas das escolas

Em `/siga-plus/faturas`, e no separador «Cobrança» de cada escola, passa-se a fatura do contrato: do plano (o preço e o
período preenchem-se sozinhos) ou de outro serviço, com várias linhas, desconto e IVA. A escola recebe um aviso e vê-a na
Assinatura dela.

- **Antes da primeira:** «Quem emite», com a empresa, o NIF e a conta. Vale para as próximas; as que já saíram ficam como estão.
- **Imprimir:** A4 e rolos de 88, 80, 58 e 50 mm, ou guardar em PDF. O papel escolhido lembra-se em cada aparelho.
- **Dar por paga:** só depois de o dinheiro ter chegado. Se for do plano, a escola fica logo activa pelo tempo facturado.
- **Anular:** com um motivo que a escola lê. O número não volta a servir; uma fatura emitida não se altera nem se apaga.
- **Não é um documento fiscal.** É uma nota de cobrança, e o papel di-lo: o SIGA não é software certificado pela AGT. O número
  do documento emitido no software certificado guarda-se em «Número fiscal».

As faturas são registos de `saas_audit_logs` e quem as grava é o servidor da aplicação (`/api/plataforma/faturas`), que o ADMIN
chama com a sessão da pessoa. Emitir, dar por paga e anular pedem o código se a última confirmação já tiver uns minutos.

«Abrir» leva à aplicação já nessa escola, mas só entra quem lá tem conta: ser administrador da plataforma não
dá acesso aos dados das escolas.

## APIs consumidas (SIGA :3006)

Todas exigem `Authorization: Bearer <token>` e registo em `platform_admins`:

```text
GET  /api/saas/stats
GET  /api/saas/tenants
POST /api/saas/tenants/status
POST /api/saas/tenants/subscription
POST /api/saas/usage/sync
GET  /api/saas/subscriptions
POST /api/saas/subscriptions/backfill
GET  /api/saas/domains
POST /api/saas/domains
POST /api/saas/domains/status
POST /api/saas/domains/verify
GET  /api/saas/platform-admins
POST /api/saas/platform-admins
POST /api/saas/platform-admins/revoke
GET  /api/saas/audit-logs
GET  /api/saas/me
```

Públicas (sem Bearer): `GET /api/saas/plans`, `POST /api/saas/signup`,
`GET /api/saas/tenants/lookup?slug=...`.

## Domínios custom

Verificação DNS automática em `/domains` (**Verificar DNS**) ou activação
manual. Detalhes: [Domínios (ADMIN)](/admin/domains).

## Subscrições em falta

Escolas provisionadas antes da tabela `subscriptions` não têm linha até:

1. **«Gerir»** plano/trial em `/tenants`, ou
2. **«Sincronizar em falta»** em `/subscriptions` (`POST .../backfill`).

## Ponte no SIGA

`/saas-admin` no produto escolar é apenas uma **ponte** com links para o ADMIN
e o WEB. A UI operacional vive no ADMIN, não no SIGA.

## Leitura relacionada

- [Arquitetura do ecossistema](/arquitetura/)
- [Fluxos e provisionamento](/arquitetura/fluxos)
- [Domínios](/admin/domains)
- [Responsabilidades](/arquitetura/responsabilidades)

Desenvolvimento local: `npm run dev:ecosystem` na raiz do repositório.
