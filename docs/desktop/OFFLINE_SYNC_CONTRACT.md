# Contrato de sincronização offline — motor ainda não ligado

`src/lib/offline/sync-contract.ts` define apenas regras de validação para a
futura base SQLite cifrada e a API de sincronização; `tests/tauri/sync-contract.test.ts`
verifica isolamento da escola, autor, dispositivo, revisão e resposta do servidor.

**Não está ligado ao fluxo de notas/presenças existente.** A fila actual usa
Stronghold e os handlers existentes. A outbox Stronghold foi entretanto
endurecida: **também nas operações iniciadas com rede**, grava `sending` ANTES do
HTTP (write-ahead), bloqueando o pedido se o cofre falhar. Após perda do ACK,
ou reinício durante o HTTP, transforma-o em `needs_verification` e bloqueia
reenvios e descartes até reconciliação assistida. A ausência de recibo transaccional no servidor impede
automatizar com segurança a recuperação destas operações. Não enviar operações desta especificação
para produção antes de existirem endpoints com `op_id` transaccional e recibos
autenticados de idempotência.

## Sequência obrigatória para activar

1. Login online com pertença/permissões e MFA comprovadas, seguido de bootstrap
   autorizado por escola + utilizador + dispositivo, com expiração curta.
2. Guardar fila num SQLite SQLCipher aberto por Rust com chave do cofre,
   sem dar aos WebViews o plugin SQL nem comandos genéricos de queries.
3. Preparar lote apenas com operações `pending` do contexto activo. Depois
   de marcar `sending`, um crash/timeout exige consultar o recibo remoto
   para o mesmo `op_id` antes de reenviar. Nunca gerar `op_id` novo em retry.
4. O servidor deve validar novamente permissões, período lectivo, RLS e MFA,
   registar `op_id + origem + hash_payload` e a nova revisão na MESMA
   transacção da mutação; mesmas origens/hashes retornam o mesmo ACK.
5. O cliente aceita resposta apenas se escola, autor, dispositivo e `op_id`
   coincidirem com o que ficou guardado; conflitos não resolvem
   automaticamente notas, matrículas e finanças.
6. Pagamentos, recibos fiscais, alterações de permissões e mudanças de
   autenticação continuam exclusivamente online.
7. Só depois de E2E comprovado em duas escolas, perda de rede,
   reinício e disputa de revisão, ligar esta camada ao runtime.

**Nota:** a validade temporal local não concede autorização por si só.
O servidor é sempre a autoridade; o contrato é uma barreira adicional, não
um substituto do RBAC/RLS.

## Recibos no servidor (25/10/2026)

Feito o passo 4 para as duas operações que a fila envia (`attendance.submit`, `grades.term`):
`20261025130000_offline_sync_receipts.sql` e `src/features/offline-sync/receipts.ts`.

- Cada envio leva `offlineOpId` (o id do item da fila). O servidor abre o recibo
  `(school_id, op_id)` com a conta, o tipo e o SHA-256 dos dados, grava, e fecha-o com o
  resultado. O mesmo op_id devolve o resultado guardado; com outros dados, conta ou tipo é
  recusado; em curso há menos de 2 minutos responde «ainda está a ser gravado».
- Envio que caiu a meio (recibo aberto há mais de 2 minutos): o servidor verifica se os
  dados já estão gravados (chamada fechada com estas presenças; estas notas) e só repete se
  não estiverem. Uma chamada corrigida entretanto é recusada, não reescrita.
- Uma recusa de negócio liberta o op_id: o professor corrige e reenvia.
- Não é a mesma transacção da mutação: a gravação é em vários passos pelo cliente do
  servidor. O efeito é o mesmo porque as duas gravações são idempotentes e o recibo só fecha
  depois de elas acabarem.
- Na fila, um envio incerto que saiu com op_id (`receiptProtected`) volta a ser tentado
  quando a rede volta, com o mesmo op_id. Os antigos, sem op_id, continuam à espera da
  secretaria. Uma recusa nunca volta sozinha.

**Ordem de publicação:** aplicar a migração antes de publicar o código. Sem ela o servidor
grava sem recibo, e um incerto protegido seria repetido sem protecção.

Ainda por fazer neste contrato: `device_id` real (a app não o envia), o bootstrap de dados
por escola/actor/dispositivo, e outros tipos de operação.

## SIGA Desktop 2.x — fila e cópia de trabalho na base local (21/12/2026)

Só código do cliente e da app: **nenhuma migração, RLS ou função nova na produção**. Os
recibos `offline_sync_receipts` (25/10) já estão na produção (retrato de 29/10) e são a
autoridade do lado do servidor.

### O que ficou activo (Electron, com a base local v2)

| Peça               | Onde                                                     | O que faz                                                                                                                                                     |
| ------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fila na base local | `electron/src/sync-store.ts`, `local-sync-store.ts`      | `sync_outbox` substitui a chave de 60 KiB do cofre (12 MiB no portal, 16 MiB e 512 KiB por envio no posto). Mesmos estados e mesma escrita antecipada.        |
| Passagem do cofre  | `moveVaultOutboxToLocal` (`desktop-offline.ts`)          | Junta à base o que falta, relê e confirma, e só então esvazia o cofre. Falha a meio: fica nos dois sítios e a próxima passagem não duplica (mesmo id).        |
| Posto de origem    | `sync_device`, `OutboxItem.deviceId`                     | Cada lançamento novo leva `offlineDeviceId`; o servidor já o grava no recibo (`device_id`). Os vindos do cofre seguem sem posto.                              |
| Cópia de trabalho  | `src/lib/offline/offline-snapshots.ts`                   | Conta, espaço pedagógico, sessões e folhas de chamada, anos e períodos, por escola e pessoa, 7 dias. Repõe sem rede ou com falha de rede. Nada de finanças.   |
| Protecção          | subchave HKDF do cofre; AAD escola/pessoa/envio          | Sem o PIN não se lê, nem com a base e a chave do sistema. Trocar uma linha de escola ou de pessoa estraga o envelope.                                         |
| Limpeza            | `AuthGate` → `clearLocalSnapshots`; `portal_vault_reset` | Ao mudar de pessoa (saída, expiração, revogação) saem as cópias dela. «Esqueci o PIN» apaga fila e cópias. A fila **não** sai na saída: só com quem a lançou. |
| Actualizações      | `ensureUpdateSafe` (`electron/src/commands.ts`)          | Recusa com lançamentos no cofre **ou** na base, cofre fechado, ou base que existe mas não abre.                                                               |

A app Tauri (1.x) e as 2.x sem estes comandos continuam com a fila no cofre, como antes.

### Regras de conflito (sem «última gravação ganha»)

| Situação                                              | Regra                                                                                              | Quem decide          |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------- |
| Mesmo `op_id`, mesmos dados                           | O servidor devolve o resultado guardado; não grava de novo.                                        | Servidor (recibo)    |
| Mesmo `op_id`, outros dados, conta ou tipo            | Recusa; fica «por verificar» com o motivo.                                                         | Secretaria           |
| Envio igual em curso (recibo aberto há < 2 min)       | «Ainda está a ser gravado»: fica incerto e volta a tentar com o mesmo `op_id`.                     | Servidor             |
| Envio que caiu a meio (recibo aberto há > 2 min)      | O servidor verifica se os dados já estão gravados e só repete se não estiverem.                    | Servidor             |
| Chamada corrigida no servidor entretanto              | Recusada, nunca reescrita.                                                                         | Professor/secretaria |
| Período fechado, aluno fora da turma                  | Recusa de negócio: liberta o `op_id`; o professor corrige e reenvia.                               | Professor            |
| Resposta perdida ou app fechada durante o envio       | `needs_verification`. Com recibo, repete sozinho quando a rede volta; antigos sem `op_id` esperam. | Fila + servidor      |
| Lançamento guardado alterado no posto                 | Recusado pela base (gatilho) e pelo HMAC dos dados.                                                | Posto                |
| Cópia de trabalho diferente do servidor               | O servidor ganha sempre: a cópia é só leitura e é substituída na primeira resposta com rede.       | Servidor             |
| Pagamentos, recibos fiscais, permissões, autenticação | Só com rede. Não entram na fila nem na cópia.                                                      | —                    |

### Contrato dos endpoints que faltam (para aprovação)

1. **Descarga do trabalho da semana** — **não se faz assim, e não é preciso endpoint
   novo para hoje.** `listTeacherAttendanceSessions({ date })` **cria** as sessões de
   chamada do dia pedido (`siga_attendance_sessions`) a partir do horário. Descarregar a
   semana com ela, ou com uma função nova que a reutilize, criaria hoje as sessões dos
   próximos dias na produção; se o horário mudar entretanto, ficariam sessões órfãs a
   aparecer como «chamadas em falta». Ver o ponto 4 e a secção seguinte.
2. **Novos tipos de lançamento sem rede** (sumário da aula, ocorrência…): cada um exige
   alargar o `CHECK (kind IN …)` de `offline_sync_receipts` (**migração na produção**), o
   `withOfflineReceipt` na função de servidor desse tipo e a v3 da base local. Escrever a
   migração só depois de aprovada, seguindo `docs/agents/DATABASE_RULES.md`.
3. **Revogação antes da validade** — hoje a cópia sai quando a sessão muda (incluindo
   token revogado) e expira em 7 dias. Para cortar antes, sem sessão: endpoint que devolva
   a validade da autorização do posto (`permission_expires_at`) no login. Opcional.

4. **Preparar dias futuros** (opcional, por aprovar): exige mudar o caminho de escrita
   pedagógico — por exemplo, abrir a folha de uma aula futura sem criar a sessão até à
   primeira chamada, ou criar a sessão no envio da fila. É uma alteração às funções de
   presença (com testes do ciclo de sessões), não só uma descarga.

### Quando a rede volta (21/12/2026)

A sincronização com a base é automática; ninguém precisa de carregar em nada.

| Momento                                    | O que acontece                                                                                                                                                   | Onde                              |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Evento `online`, entrada, troca de escola  | A fila envia o que está à espera, cada envio com o seu `op_id` (sem duplicados).                                                                                 | `OfflineOutboxSync.tsx`           |
| De minuto a minuto, enquanto houver fila   | Tenta de novo (cobre a rede local sem Internet, em que o navegador diz «com rede»).                                                                              | `OfflineOutboxSync.tsx`           |
| Depois de enviar                           | Relê folhas de chamada, aulas do dia (chamada feita/em falta), pauta e espaço pedagógico.                                                                        | `OfflineOutboxSync.tsx`           |
| Evento `online`                            | Tudo o que se mostrou da cópia local volta já a ler do servidor (o servidor ganha), mesmo que a cópia ainda estivesse «fresca».                                  | `offline-snapshots.ts` (`resync`) |
| Primeira resposta do servidor sem `online` | Na rede local sem Internet não há evento quando a Internet volta: a primeira resposta verdadeira do servidor faz reler o resto, uma vez.                         | `offline-snapshots.ts`            |
| Respostas novas                            | Regravam a cópia selada; uma consulta só sai da lista «por reler» com uma resposta do servidor (se a rede «voltar» sem Internet, a próxima volta tenta de novo). | `offline-snapshots.ts`            |

Testes: `tests/electron/offline-outbox-sync.test.tsx` e os dois casos «quando a rede volta»
de `tests/electron/offline-snapshots.test.ts` (falham sem a correcção).

### «Preparar para trabalhar sem rede» (21/12/2026)

Botão no cabeçalho do painel do professor, **só na app 2.x com a base local**
(`src/features/offline-sync/PrepareOfflineButton.tsx`). Prepara **o dia de hoje** com as
funções de servidor que os ecrãs já usam, com as mesmas chaves de consulta, e guarda tudo
na cópia de trabalho selada (`prepare-offline.ts` → `saveOfflineSnapshot`):

| Consulta                                          | Função existente                                | Efeito no servidor                                   |
| ------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------- |
| `pedagogical-workspace`, `academic/…` do ano      | `listPedagogicalWorkspace`                      | Só leitura                                           |
| `teacher-attendance-sessions` de **hoje**         | `listTeacherAttendanceSessions`                 | Cria as sessões de hoje — o mesmo que abrir o painel |
| `attendance-sheet` de cada aula de hoje (máx. 20) | `getAttendanceCallSheet({ sessionId })`         | Só leitura (com `sessionId` não cria aula avulsa)    |
| `academic/passing-value`, `calendar/academic-…`   | `getActivePassingValue`, `listAcademicCalendar` | Só leitura; se falharem, o resto fica preparado      |

- Sem rede, recusa logo («Ligue-se à Internet…»). Aulas canceladas ficam de fora.
- Falha de uma folha: conta como «em parte» e as outras ficam. Falha das sessões de
  hoje: nada é gravado como preparado.
- O resumo (hora, aulas, folhas, falhas) fica selado em `workset/v1`, 7 dias, por escola
  e pessoa; o botão mostra «Pronto sem rede · HH:MM».
- **Fora de propósito:** `school/settings` (dados bancários/AGT) nunca entra na cópia; a
  pauta abre sem rede com os valores por omissão e o servidor continua a recusar
  períodos fechados no envio.
- Testes: `tests/electron/prepare-offline.test.ts` (só hoje, canceladas, falhas, limite,
  sem rede, reposição sem rede) e `prepare-offline-button.test.tsx`. Ensaio visual:
  `scripts/qa/prepare-offline-header.mjs` → `docs/qa/preparar-sem-rede-2026-12-21/`.

### Ainda por validar

E2E real em duas escolas de ensaio: perder a rede a meio, reiniciar o posto, disputar a
mesma chamada em dois postos e confirmar zero perdas e zero duplicados. Ensaiar também a
passagem do cofre de uma 2.0.0 com fila para esta versão. Nada disto foi corrido contra a
produção.
