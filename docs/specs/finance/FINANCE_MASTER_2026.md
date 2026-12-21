# Financeiro 2026 — uma página, uma finalidade

**Data:** 24/10/2026. **PR:** #276. Complementa [`../modules/finance.md`](../modules/finance.md), que continua a ser a SPEC do módulo; este documento regista a reorganização, a auditoria de integridade e o que fica por decidir.

Regra: cada página do Financeiro mostra só o que serve a sua finalidade. Nenhuma função foi retirada — as que estavam fora do sítio mudaram para a página a que pertencem.

## Estrutura da navegação

| Grupo              | Página                 | Rota                           | Finalidade                                                                |
| ------------------ | ---------------------- | ------------------------------ | ------------------------------------------------------------------------- |
| Caixa e Pagamentos | Tesouraria             | `/tesouraria`                  | Visão geral: saldos, fluxo mensal, faturas por cobrar, últimos movimentos |
|                    | Movimentos de Caixa    | `/financeiro`                  | Entradas, saídas, despesas, estornos de lançamento, planos de pagamento   |
|                    | Faturas e Recibos      | `/faturas`                     | Emissão, proforma, recebimento na linha, recibo, anulação, SAF-T          |
|                    | Bancos e Conciliação   | `/financeiro/conciliacao`      | Cobranças do gateway, importação de pagamentos, conciliação PayFlow       |
| Recursos Humanos   | Vínculos e folha       | `/financeiro/rh*`              | Contratos, folha, ordens de pagamento, faltas, validação de presença      |
| Académico          | Presença docente       | `/pedagogica/presenca-docente` | Emissão do QR de presença do professor                                    |
| Relatórios         | Relatórios Financeiros | `/relatorios/financeiros`      | Análises e exportações                                                    |

## Matriz rota → funções

| Página              | Mostra                                                                                                  | Não mostra (e onde está)                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Tesouraria          | Indicadores, «Cobrar» na fatura pendente                                                                | Cobranças AppyPay e «Conciliar agora» → Conciliação                                                                  |
| Movimentos de Caixa | Exportar, Portal PayFlow do pagador, plano, despesa, anular lançamento; funções instaladas `financeiro` | RH e Folha, Emitir Fatura → barra lateral; Importar e Conciliação PayFlow → Conciliação; funções `faturas` → Faturas |
| Faturas             | Exportar e SAF-T, proforma, emitir; funções instaladas `faturas`                                        | Importar, Portal e Conciliação PayFlow → Caixa / Conciliação; funções `financeiro` → Caixa                           |
| Conciliação         | Importar pagamentos, Conciliação PayFlow, cobranças AppyPay                                             | —                                                                                                                    |
| RH                  | Vínculos, contratos, folha                                                                              | QR de presença → Académico                                                                                           |
| Relatórios          | Indicadores do ano, cobrança mensal, categorias; um menu «Exportar» e partilha do resumo                | Funções instaladas de Faturas e Caixa → nas suas páginas; linha «AGT» inventada → retirada                           |

Testes que trancam a matriz: `tests/ui/page-header-area-coherence.test.ts` (área do breadcrumb igual à da cor, 46 páginas), `tests/ui/finance-installed-tools-context.test.ts` (funções instaladas por módulo, sem atalhos de pagamento em Faturas), `tests/auth/access-policy.test.ts` (Conciliação fechada a aluno e encarregado).

## Fiscal

O SIGA **não é software de facturação certificado pela AGT** (`saft-export.ts`: certificado 0, documentos sem assinatura). A interface deixou de o sugerir: a função «Faturação electrónica», que copiava uma linha `AGT;NIF;Escola;data` sem formato oficial, passou a «Portal do Contribuinte»; o cartão de Faturas diz que estas são documentos de cobrança e conferência; «Validar Estrutura AGT» passou a «Verificar estrutura do XML». Relatórios perdeu o botão «AGT», que copiava a mesma linha com a receita.

## QR Codes (§6)

| QR                       | Onde                                               | Finalidade                                                      | Estado                                                                                                                                                                                                                                                                                             |
| ------------------------ | -------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verificação de documento | Rodapé de recibos, faturas e documentos académicos | Abre `/verificar?codigo=`; mostra o titular mascarado e o valor | Cumpre: código de ~10¹² combinações, limite de pedidos partilhado. O rodapé dizia «UUID», «Hash» e «Assinatura digital» sem nada que os preenchesse; passou a «Código de verificação», diz que o QR serve para verificar e não para pagar, e os documentos com valor dizem que não são fiscais AGT |
| Presença docente         | `/pedagogica/presenca-docente`                     | Desafio temporário de uso único                                 | Saiu do RH financeiro (fase 1)                                                                                                                                                                                                                                                                     |
| Cartão de acesso         | Portais do aluno e do encarregado, catracas        | Controlo de acesso                                              | Fora do financeiro                                                                                                                                                                                                                                                                                 |
| Pagamento                | —                                                  | —                                                               | Não existe. «Referência EMIS» gera entidade e referência, não QR; perdeu o ícone de QR para não o sugerir                                                                                                                                                                                          |

## Integridade financeira (§11)

Verificado a 24/10/2026 contra `pg_get_functiondef` na produção (só leitura). Pagamento manual e gateway passam pela mesma função, `private.register_payment`.

| Regra                                              | Estado                     | Prova                                                                                                                         |
| -------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Pagamento confirmado aplicado uma só vez (gateway) | Cumpre                     | Índice único `finance_receipts_school_external_id_key` presente na produção; leitura do evento anterior por `external_id`     |
| Recibo único por liquidação (gateway)              | Cumpre                     | O mesmo índice; `receipt_number` único por escola                                                                             |
| Pagamento parcial actualiza o saldo                | Cumpre                     | `register_payment`: fatura trancada `FOR UPDATE`, soma dos recibos `issued`, recusa excesso                                   |
| Estorno preserva o original                        | Cumpre                     | Recibo passa a `reversed` com autor, data e motivo; nada é apagado                                                            |
| Fatura anulada não é liquidada                     | Cumpre                     | `register_payment` só aceita `open` e `partially_paid`                                                                        |
| Precisão monetária                                 | Cumpre                     | `numeric(18,2)` na base                                                                                                       |
| Isolamento por escola                              | Cumpre                     | Todas as leituras e escritas filtram `school_id`; AAL2 e `has_permission`                                                     |
| Estorno recalcula o saldo correctamente            | **Corrigido, por aplicar** | O estorno ignorava a multa. Migração `20261024090000_reverse_receipt_counts_late_fee.sql`; 0 faturas afectadas na produção    |
| Falha de rede não duplica (manual)                 | **Corrigido, por aplicar** | Chave de idempotência por tentativa. Migração `20261024100000_register_payment_idempotency_key.sql`; sem ela, paga como antes |

## Correcções seguintes (PRs independentes a partir da main)

Cada uma é um PR próprio, para se poder fundir e reverter sozinha.

| Fase | PR   | Regra do prompt         | Defeito                                                                                              | Correcção                                                                                                                   | Migração         |
| ---- | ---- | ----------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 1    | #290 | §4.2 Cobrança           | Duas emissões em simultâneo davam duas propinas do mesmo mês                                         | Gatilho com advisory lock por (contrato, mês); «Propinas da turma» em lote, até 60 por pedido                               | `20261025090000` |
| 2    | #295 | §8 Separação de funções | Quem registava uma despesa anulava-a; despesas fora da auditoria                                     | Acima de 50 000 Kz fica «Por aprovar» até um Administrador que não a registou; quem regista não anula; gatilho de auditoria | `20261025100000` |
| 3    | #296 | §4.4 Facturas           | Número da proforma repetido e com o ano UTC                                                          | `FP-AAAA/MMDD-XXXX` com a data de Luanda                                                                                    | —                |
| 4    | #298 | §7 Integrações          | AppyPay confirmado sem valor creditava o total; moeda não verificada                                 | Sem valor positivo em AOA fica «Em revisão»; credita o menor dos dois valores                                               | —                |
| 5    | #299 | §9.2 Tabelas, §13       | Facturas, Caixa e Tesouraria mostravam só as 250 facturas recentes; vencidas antigas não se cobravam | Todas as por pagar entram, em páginas de 1000; as quatro páginas partilham a cache do resumo                                | —                |
| 6    | #304 | §4.3 Pagamentos, §11    | A importação de pagamentos pagava sem trancar a fatura, sem a multa, e repetia a folha               | Liquidação atómica dos webhooks, com a chave da linha no `external_id`                                                      | —                |
| 7    | #283 | §4.6 Caixa              | Sessão fechada sem diferença desaparecia; sem relatório de fecho                                     | «Fechos de caixa» na Tesouraria: fundo, entradas, saídas, esperado, contado, diferença                                      | —                |

## Performance (§13)

Não medida em ambiente real: a sessão local liga à produção. Leitura do código:

- `getFinanceReporting` lê todas as facturas, recibos e despesas da escola em cada abertura e soma no servidor. Pagina por 1000 até 30 000 linhas e diz quando trunca. Com o volume real (uma escola de 42 alunos), cabe numa leitura por tabela. Passar as somas para uma função na base só compensa acima de ~10 000 facturas por escola; fica registado, não feito.
- A Tesouraria pedia o mesmo resumo com outra chave de cache e voltava a lê-lo ao mudar de página. Corrigido no #299.

## Pendências que precisam de decisão

Relatório final do §18, com a cobertura do prompt secção a secção: [`RELATORIO_FINAL_2026.md`](../../qa/finance/RELATORIO_FINAL_2026.md).

Nenhuma destas se fecha só com código: cada uma escreve na produção, depende de terceiros ou de validação profissional.

1. **Aplicar as migrações**, por esta ordem: `20261024090000` (estorno conta a multa), `20261024100000` (chave de idempotência), `20261024110000` (sessões de caixa, #283), `20261025090000` (propina única, #290) e `20261025100000` (aprovação e auditoria de despesas, #295). O #283 já não prende à sessão uma despesa por aprovar do #295, em qualquer ordem de fusão. Cada uma tem um ensaio em `tests/sql/` que a corre numa base e falha com o defeito que corrige. O código do #276 funciona com ou sem elas, por isso podem ser aplicadas antes ou depois de o publicar. Depois de cada `apply_migration`, renomear o ficheiro para o carimbo registado e conferir o md5 do corpo; a segunda acrescenta uma coluna e um índice a `finance_receipts`, por isso recapturar o retrato.
2. _(Juntou-se à 1.)_
3. **Caixa por posto, com abertura e fecho de sessão.** Decidido a 24/10 e feito no #283 (desenho em [`CAIXA_SESSOES.md`](CAIXA_SESSOES.md)): um posto por escola, 30 dias de transição, qualquer diferença aprovada por quem não fechou, estorno na sessão aberta, relatório dos fechos na Tesouraria. Espera a migração `20261024110000`.
4. **Estados de pagamento unificados.** Feito na apresentação, sem mudar o modelo: `src/features/finance/payment-states.ts` traduz o estado da fatura, da cobrança do gateway, do recibo e do plano para o registo de estados (ícone e texto além da cor). A base continua com um estado por domínio, como o plano pede («distinguir estado do pagamento, da fatura e da reconciliação»). Fica por decidir só se algum dia se quer uma tabela única de transacções; hoje não há razão para isso.
5. **Contabilidade.** Decidido a 25/10: a escola tem contabilista externo, com software certificado próprio, e o SIGA não faz contabilidade. Entrega-lhe o mês num Excel (faturas, recibos, estornos, despesas, um documento por linha), no #311. O projecto de contabilidade completa em [`CONTABILIDADE_PROPOSTA.md`](CONTABILIDADE_PROPOSTA.md) fica arquivado, só para o caso de a escola o vir a querer.
6. **QR de pagamento.** Decidido a 25/10: fica com as plataformas da AppyPay e da EMIS, sem mexer. O SIGA não gera QR de pagamento; quando o contrato da escola o incluir, a integração passa o QR que o fornecedor emitir.
7. **Limite de desconto por papel (§8).** Decidido a 25/10 e feito no #310: a Tesouraria dá bolsas e descontos até 25 %; acima disso, e para mudar ou retirar o que está acima, só um Administrador.
8. **Depósito da gaveta no banco (§4.6).** Decidido a 25/10 e feito no #283: sai do esperado da sessão com o nº do talão, confirma-o no extracto quem não o registou.
9. **Pagamento por TPA.** Feito no #308: o funcionário passa o cartão no TPA do banco e regista o valor pago. Conta como canal electrónico para a multa.

## Lista financeira por aluno — 28/10/2026

Em `/faturas`, «Lista financeira dos alunos» consolida valores por aluno no ano
seleccionado, incluindo quem não tem facturas. Filtra por turma, classe, curso,
nível e situação; exporta o conjunto filtrado e emite propinas para até 60 alunos
seleccionados da mesma turma. Usa os recibos emitidos para o recebido, com os
estornos excluídos. Não envia lembretes em massa nem liquida dívidas.

Estado: implementado e testado localmente; falta ensaio remoto por perfil e
aparelho. Contratos, matriz, evidências e limites em
[HANDOFF_ACCOUNTANT_STUDENT_LISTS_2026-10-28.md](../../agents/HANDOFF_ACCOUNTANT_STUDENT_LISTS_2026-10-28.md).

Refinamento local: selecção por página com limite de 60 e exportação de cobrança
só dos seleccionados com dívida, incluindo matrículas inactivas. O ficheiro traz
ano/data de conferência; não corresponde a envio de lembretes nem a pagamento.

A lista financeira passa a cartões no telemóvel (abaixo de 768 px), com pago,
dívida e vencida visíveis em conjunto e área de selecção de 44 px. Tabela mantida
nos restantes degraus. Ensaio reproduzível em
`docs/qa/finance/STUDENT_LEDGER_BROWSER_2026-10-28.md`; sessões reais pendentes.

## Confirmação e conclusão de pagamentos — 28/10/2026

A confirmação manual e a ficha do aluno passam a enviar chave de tentativa;
uma RPC sem suporte não é repetida sem a chave. A referência verifica todos os
recibos emitidos, falhando sem gerar valor se a leitura estiver incompleta.
Pagamentos parciais não liquidam todos os planos; acertos ficam limitados à
escola/factura. PDF/cache depois de um recibo aceite não transformam o pagamento
em falha. O cartão bloqueia montantes antigos durante recálculo e mostra o recibo
após sucesso; data e estado não dependem de um clique optimista.

A assinatura com chave, a lógica de repetição e o índice único foram confirmados
na base por leitura de metadados em 28/10. Isto actualiza a evidência histórica
sobre esta capacidade, sem afirmar migrações ou ensaios transaccionais reais.
Contratos, matriz e limites: [handoff](../../agents/HANDOFF_PAYMENT_CONFIRMATION_2026-10-28.md).

## Cobranças AppyPay — 21/12/2026 (análise 23, P2-6)

A AppyPay não está ligada na produção (sem segredos `APPYPAY_*` no Worker a 21/12); isto
corrige o fluxo antes de a ligar. Nada aparece como pago sem a AppyPay o confirmar.

- **Pagamento em duplicado:** a liquidação distingue a mesma transacção outra vez (devolve
  o recibo que ela já tem) de um segundo pagamento numa factura já paga. Este passa ao
  estado `duplicate` («Pago em duplicado · devolver»), sem recibo, com a mensagem para
  devolver o valor, e gera o alerta `finance.settlement.duplicate`. Vale também para os
  avisos genéricos de gateway e para o PayFlow.
- **Cobranças em aberto:** criar uma cobrança desconta as `pending`, `settling` e
  `needs_review` da mesma factura; sem valor por pedir, recusa e manda usar «Conciliar agora».
- **Em revisão:** «Conciliar agora» retoma-as (a liquidação é idempotente pelo identificador
  da AppyPay); os avisos não, para uma falha repetida não virar ciclo.
- **Identificador:** só se lança quando a AppyPay devolve o `merchantTransactionId` desta
  cobrança; o `id` de um aviso só se liga à cobrança depois disso. O identificador novo usa o
  gerador criptográfico.

Testes: `tests/finance/gateway-settlement-duplicate.test.ts`,
`tests/finance/appypay-reconcile-hardening.test.ts`, `tests/finance/appypay-merchant-id.test.ts`.
