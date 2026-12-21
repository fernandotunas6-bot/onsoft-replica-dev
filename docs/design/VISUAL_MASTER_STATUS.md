**29/10/2026 — segunda passagem de Pessoas e Turmas (implementado em PR, por validar):**
menus de acções móveis em Pessoas, opções contextuais da turma e exportação CSV;
horário com filtro por dia e testes puros; atalho da disciplina corrigido para a
pauta no contexto da turma. Acesso a acções continua delimitado pelos papéis.
Nenhum dado alterado. CI da revisão, QA autenticado, dispositivos e deploy
continuam por validar. Ver
[handoff](../agents/HANDOFF_PESSOAS_TURMA_VISUAL_2026-10-29.md).

**29/10/2026 — Pessoas e Ficha da Turma (implementado no ramo, por validar):**
o cabeçalho de Pessoas agrupa exportações e importação em «Mais opções»;
professores e pessoas ganham menus de linha e ligação à ficha. A Ficha da Turma
passa a ter cartões compactos, colunas independentes, listas progressivas,
ligações a professores/disciplinas e relações recolhíveis. Não há SQL nem
alterações de permissões. **CI, QA autenticado, dispositivos e publicação
pendentes**. Provas e roteiro em
[handoff do refinamento](../agents/HANDOFF_PESSOAS_TURMA_VISUAL_2026-10-29.md).
As outras páginas continuam parciais e não foram modificadas nesta PR.

# Execução do padrão visual — 23/10/2026

**10/11/2026 — mudar e recuperar a senha com 2FA (implementado, sem validação visual autenticada):**
em `/auth/reset-password` e no formulário de mudar a senha (Perfil, Definições, primeiro
acesso), uma conta com 2FA passa a ver o `MfaChallenge` existente no mesmo cartão, antes de
gravar a senha. Sem modal novo, sem campos novos nem alteração de identidade; «Voltar»
devolve o formulário com o que foi escrito. Evidência: `tests/routes/auth-reset-password.test.tsx`
e `tests/auth/password-change-form.test.tsx` (jsdom), lint e tipos. Captura autenticada e
dispositivos físicos pendentes. Análise em `docs/auditoria/21-analise-critica-ecossistema-2026-11-10.md`.

**01/11/2026 — modelo de estrutura académica: confirmação de planos grandes (implementado, sem validação visual):**
acima de 50 turmas, «Criar estrutura» passa a pedir um segundo clique («Confirmar: criar N
turmas») e mostra um aviso no resumo já existente. Sem modal novo, sem campos novos; mudar a
escolha volta a pedir confirmação. Origem: 192 turmas vazias criadas num só clique no ISPAB
a 22/10. Evidência: `tests/academic/curriculum-large-plan.test.ts`, lint, `typecheck`,
`check:style` e `check:a11y`. Captura autenticada pendente.

**01/11/2026 — ligações da escola nova (implementado, sem validação visual):**
`/configuracoes/inicio` ganha o painel «A escola na internet» (website, portal SIGA Plus e
«Entrar na escola»); `/configuracoes/assinatura` mostra website e portal no painel
«Endereço da escola» já existente. Componentes `Panel` e `Button` existentes, sem modal
novo nem alteração de identidade. WEB `/start`: o assistente de configuração passa a ser a
primeira escolha. ADMIN: «Website da escola» e «Portal SIGA Plus» em vez de «Abrir no SIGA».
Evidência: testes de URLs e do servidor de endereços, `typecheck`, lint, `check:style` e
`check:a11y` passaram. Captura autenticada e dispositivos físicos ainda pendentes.
**29/10/2026 — Acessos e documentos (implementado em ramo de revisão):**
cache de contas/equipa/grants/convites/cargos por conta, escola e cargo, sem dados
provisórios; diálogo pequeno para preparar WhatsApp e botão explícito para abrir,
sem envio automático nem dependência do Clipboard. A verificação pública distingue
registo da emissão de validação dos dados impressos. Testes DOM de troca de escola
e menu/diálogo aprovados; aparelhos, sessões reais e homologação da migração académica
continuam pendentes. Evidências em `docs/agents/HANDOFF_AUDIT_CONSOLIDATION_2026-10-29.md`.

**30/10/2026 — secções verticais e auditoria (implementado):** padrão aplicado a 15 consumidores; ficha de Pessoas também vertical no telemóvel. Corrigidos scroll que podia deslocar a página, nomes extensos e contraste activo (6,65:1 claro / 7,92:1 escuro no ensaio controlado). 557 testes aprovados em 76 ficheiros, seis excepções preexistentes de contraste decorativo ignoradas. Tipos e lint dos ficheiros alterados aprovados; conferência Chromium em seis larguras e temas claro/escuro. Script reproduzível: `node scripts/qa/vertical-navigation.mjs`. Validação autenticada e publicação pendentes; push anterior bloqueado pela revisão automática. Evidência e limites em `docs/agents/HANDOFF_VERTICAL_NAV_2026-10-30.md`.

**29/10/2026 — integração da escolha de turma com o formulário actual:**
preservada a correcção de Claude que cancela Enter na pesquisa e coloca o foco
na lista. Integração com `main` 74695eaa sem reescrever o histórico; o selector
pesquisável passa também a anunciar os erros por campo introduzidos no formulário
partilhado. Pesquisar conserva o erro associado à escolha; mudar a escolha limpa-o.
171 testes locais de alunos e formulários passaram nesta integração; tipos,
compilação, CI e conferência publicada continuam sujeitos aos respectivos resultados.
Nenhuma matrícula foi criada ou alterada para este ensaio.

**28/10/2026 — escolha de turma na matrícula existente (implementado):**
o selector nativo recebe pesquisa opcional por palavras sem distinção de acentos.
A matrícula existente exige escolha explícita quando não há turma de origem; a
abertura pela turma conserva o preenchimento contextual. Filtrar mantém o ID
seleccionado, mesmo quando não corresponde à pesquisa; o texto da pesquisa não
entra nos dados enviados. A opção é activada somente neste fluxo de matrícula;
os outros selectores e as opções dependentes mantêm o comportamento anterior.
132 testes locais de alunos e QuickForm passaram, incluindo envio do ID escolhido,
validação obrigatória, contexto, opções dependentes e protecção contra duplo envio.
Lint sem erros. Compilação, CI e validação publicada ainda pendentes nesta entrega.
Sem migração, alteração de permissões ou gravações de teste.

**28/10/2026 — destinos das secções da turma (implementado):**
os deep links `?secao=` passam a reservar 88 px antes da secção e a colocar o foco
no título sem criar uma nova paragem de Tab. O acesso explícito a Resumo deixa de
ser ignorado e a mudança de turma volta a posicionar a secção pedida.
Medição anterior em produção: título Alunos aos 20 px, cabeçalho até aos 44 px;
título parcialmente oculto e sem foco. 63 testes locais de ficha e navegação passaram.
Validação visual da versão publicada e dispositivos físicos ainda pendentes.
Sem alterações aos dados, permissões ou fluxo de matrícula.

**28/10/2026 — pesquisa na lista da turma (implementado):**
`/pedagogica/turmas/$turmaId` permite procurar por nome (sem distinção de acentos,
maiúsculas ou ordem das palavras) ou número de processo, apenas nos alunos já
devolvidos para a turma. Lista por ordem alfabética, contagem acessível e recuperação
da pesquisa sem resultados. Nenhum endpoint, permissão, matrícula ou dado foi alterado.
Evidência: 8 testes de render da ficha e 492 testes académicos passaram localmente;
lint sem erros. Publicação e ensaio autenticado desta versão ainda pendentes.
Não comprova dispositivos físicos nem isolamento remoto entre escolas.
**27/10/2026 — refinamento contextual da PR #375 (revisão em curso):**
a vista Auditoria passa a usar apenas os últimos `audit_logs` autenticados da
escola, sem exibir valores de produtividade definidos de forma constante.
A vista Financeiro recebe quatro valores do overview (recebido, facturado,
por receber e em atraso), com dados em falta representados por «—».
Os separadores deixam de reutilizar indistintamente os mesmos gráficos:
Visão Geral, Desempenho, Financeiro e Auditoria mostram conteúdo contextual.
O botão de auditoria exige `capabilities.audit` e os outros portais não mudam.
Testes de apresentação são acrescentados. O CI anterior falhou em oito
erros Prettier já corrigidos em novo commit; a validação mais recente ainda
precisa de ser confirmada.

**27/10/2026 — pesquisa global e Início operacional (PR #375 em revisão):**
pesquisa visual de Canvas, Moodle, Linear, Notion e Stripe registada em
[Dashboard Home Research](DASHBOARD_HOME_RESEARCH_2026-10-27.md).
Mantendo a PR #372 já integrada, a entrada administrativa mostra prioridades
também no mobile, através de variante compacta, e reutiliza as operações
autorizadas no desktop. Os cartões estatísticos deixam de ampliar no hover,
conforme a directriz de interacções discretas; o cabeçalho verifica também
`grants`. Não altera portais de professor/aluno/encarregado, dados ou RLS.
Teste de regressão em `tests/dashboard/home-visual-layout.test.tsx`.
**CI, testes em dispositivos reais, contas multi-escola, merge e deploy ainda
não validados.** A PR foi aberta como rascunho.

**27/10/2026 — botões discretos e cabeçalho semitransparente (PR em revisão):**
o componente global `Button` conserva estados hover, loading, disabled e foco
visível, mas elimina o efeito de compressão `scale` ao clicar. A navegação
e os ícones deixam de crescer, rodar ou deslocar-se no hover; as indicações
estáticas da página activa, a cor de realce e o foco acessível continuam.
O cabeçalho desktop sobe de 56 para 64 px, o móvel de 64 para 68 px;
o fundo passa a 95% opaco, reduzindo para 90% quando há suporte a
`backdrop-filter` suave. Favoritos informa `aria-pressed`, notificações
informa `aria-expanded`. Sem migrações nem mudança de permissões.
Teste de contrato visual adicionado em `tests/ui/quiet-controls.test.ts`.
**CI, testes em aparelhos e publicação ainda por confirmar.**

**27/10/2026 — navegação e Início, incremento em PR (CI por concluir):**
a página `/pedagogica` deixa de repetir «Área Pedagógica» no cabeçalho e passa a
«Ensino e aprendizagem»; separadores com indicador activo composto por fundo,
texto e sublinhado. A sidebar partilhada ganha um traço activo de 3 px,
respeitando tema e redução de movimentos. O Início administrativo passa a
destacar somente contagens existentes e autorizadas: candidaturas por confirmar,
documentos pendentes, faturas em aberto e próximos eventos; o erro de carregamento
não é zero. Referências de pesquisa: Canvas Dashboard/To-do, Moodle Timeline/
recentes, Linear UI (hierarquia e contraste). Testes de regressão pedagógica e
função pura de prioridades adicionados. **Evidência de CI, capturas em dispositivos
e publicação de produção ainda pendentes**; não declarar execução integral.

Contrato: [VISUAL_MASTER_2026.md](VISUAL_MASTER_2026.md). Esta matriz acompanha
**todas as dez fases**. O padrão está registado; a execução integral está parcial.
Não considerar o sistema todo validado por causa dos testes abaixo.

**27/10/2026 — auditoria de contexto/sessão (fases 1, 8 e 9):** selecção de
escola partilhada, invalidação entre contas e rejeição de respostas ultrapassadas;
testes de componentes e login Chromium a 390/1440 px, foco de registo/entrada e
ausência de overflow. Sem redesenho. [Matriz, evidências e limites](../qa/system-audit-2026-10-27/README.md).
As restantes fases continuam parciais. O proprietário indicou o Colégio Adventista
— Huambo para testes; isolamento de staging não confirmado.
**27/10/2026 — sidebar persistente e flyout recolhido:** o novo pedido do proprietário substitui o compacto por omissão. Em ramo de revisão: expandido por omissão no desktop, botão com alternância fixa por utilizador/escola, subfunções em flyout por hover apenas quando recolhida e acordeão actual preservado quando expandida. Cobertura adicionada em Vitest/jsdom; execução de CI, dispositivo físico e produção ainda **não validadas**.
**26/10/2026 — proposta de horários configurada: implementado.**
Turno institucional e limite diário explícitos no painel existente, sem novo modal.
Testes DOM e de domínio aprovados; sem validação em conta real ou aparelho.
[Handoff e limites](../agents/HANDOFF_HORARIOS_CONFIGURADOS_2026-10-26.md).

**25/10/2026 — backend de horários/calendário:** agenda autenticada, sincronização
de presenças e migrações verificadas; [evidência e limites](../architecture/ACADEMIC_AGENDA.md).
Sem mudanças visuais e sem montagem de FullCalendar nas páginas. Os estados
visuais dos módulos abaixo mantêm-se; este ciclo não constitui validação de UI.

**25/10/2026 — SIGA Context Engine (fase 3, opção A):** com turma ou disciplina aberta,
a sidebar existente (240/64 px) mostra «Voltar», o cabeçalho da entidade e só as funções
dessa entidade; sem coluna nova nem estilos novos. Motor da PR #332. Desktop testado em
jsdom; mobile e capturas por fazer. [Especificação, inventário e estado](../specs/SIGA_CONTEXT_ENGINE_2026.md).

**25/10/2026 — SIGA Context Engine (aluno, breadcrumb e telemóvel):** a ficha
`/alunos/$studentId` abre por secção (`?secao=identificacao|academico|financeiro|documentos`),
com «Ver ficha completa»; sem secção fica como estava. Com a ficha aberta, a equipa vê na
sidebar «Voltar», o aluno e as secções que a conta lê. Em `/pedagogica` e `/planos-aula` o
`PageHeader` acrescenta ao breadcrumb a turma e a disciplina da URL. Sem estilos novos.
No telemóvel, o hub «Mais» mostra o mesmo menu da entidade. Testado em jsdom e em capturas
com dados fictícios a 1440/390 px; o módulo Alunos continua `por auditar` (falta sessão
autenticada) e falta validar em aparelhos.

**25/10/2026 — SIGA Context Engine (materiais e ficha do encarregado):** o menu da turma e
da disciplina ganha «Materiais e ficheiros» (`/arquivos?turma`, com o menu e o breadcrumb da
turma); «Presenças» fica só na disciplina. Na ficha do aluno, foto, turma, estado, anular,
editar, encarregados e presença só aparecem a quem grava em Pessoas; o encarregado vê a
ficha sem esses botões. Nova secção «Histórico» (`?secao=historico`, só Administração e
Secretaria): um bloco por ano lectivo com média, situação e médias por disciplina; no
telemóvel a tabela fica com a disciplina e a média. Sem estilos novos; capturas com dados
fictícios a 1440 e 390 px, sem scroll horizontal.

**25/10/2026 — SIGA Context Engine (horário da turma):** o menu da turma e da disciplina
ganha «Horário da turma» (`/pedagogica?tab=horarios&turma`); o horário abre nessa turma, com
o menu e o breadcrumb da turma. Sem estilos novos; captura com dados fictícios a 1440 px.

**25/10/2026 — SIGA Context Engine (menu do professor):** o perfil `/professores/<id>` fica
na área Secretaria (onde a lista de pessoas o abre) e a sidebar mostra «Voltar», `Professor ·
‹nome›`, «Perfil e turmas» e «Horário semanal». Este abre o horário da escola na vista por
professor (`/pedagogica?tab=horarios&professor`), com o menu e o breadcrumb do professor; só
para quem grava no Pedagógico, os que têm a lista de professores. Sem estilos novos; capturas
com dados fictícios a 1440 px.

**25/10/2026 — SIGA Context Engine (planos do professor):** o menu do professor ganha «Planos
de aula» (`/planos-aula?professor`): só os planos das disciplinas que o professor dá, com a
linha «Planos das disciplinas de ‹nome› · Ver todos os planos». Os filtros de turma, disciplina
e trimestre passam a ter a opção «Todas…»; antes o select mostrava a primeira turma com a lista
inteira. Sem estilos novos; captura com dados fictícios a 1440 px.

**25/10/2026 — SIGA Context Engine (presenças do professor):** o menu do professor ganha
«Presenças» (`/pedagogica?tab=presencas&professor`): as aulas do dia são só as desse professor,
com o nome dele ao lado da data, e cada uma abre a chamada como antes. O histórico geral de
presenças fica o da escola. Sem estilos novos; captura com dados fictícios a 1440 px.

**25/10/2026 — SIGA Context Engine (ficha da turma):** a turma passa de modal a página própria,
`/pedagogica/turmas/<id>`, com a secção em `?secao=` (resumo, alunos, professores e
disciplinas, horário, avaliações). O conteúdo é o do modal (o mesmo componente, numa caixa da
página; o nome passa a ser o título). O separador Turmas abre a página, e o menu da turma ganha
«Ficha da turma» e «Alunos da turma». Sem estilos novos; capturas com dados fictícios a 1440 e
390 px, sem scroll horizontal. No telemóvel a tira de secções da ficha (`ModalSidebar`, como em
todos os modais) só mostra uma de cada vez; o hub «Mais» leva às secções do menu.

**25/10/2026 — SIGA Context Engine (trabalhos da turma):** «Trabalhos» entra no grupo Ensino do
menu da turma e da disciplina e abre `/pedagogica/trabalhos?turma&disciplina`: os TPC, trabalhos
e projectos que os professores publicam no detalhe da aula, numa lista «Em curso» (prazo mais
próximo primeiro) e outra «Prazo terminado», com o tipo, a disciplina (na turma) e o prazo. O
professor só vê os das disciplinas que lecciona. Criar e arquivar continuam no detalhe da aula,
para onde a página leva. O menu do professor ganha «Trabalhos criados»
(`/pedagogica/trabalhos?professor`): os trabalhos dele em todas as turmas, cada um com a turma e
a disciplina. Sem estilos novos; capturas com dados fictícios a 1440 e 390 px, sem scroll
horizontal.

**26/10/2026 — SIGA Context Engine (presenças da turma e professor da disciplina):** o menu da
turma ganha «Presenças», que abre as aulas do dia só dessa turma (o título diz o nome dela), e o
da disciplina ganha «Professor responsável», que abre o perfil de quem a dá nessa turma quando o
servidor o devolve. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (turma do aluno):** no menu do aluno, o grupo «Turma do aluno»
leva à ficha, aos trabalhos e ao horário da turma da matrícula (só Administração e Secretaria).
A turma vem da ficha que a página leu do servidor, nunca da URL. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (continuar onde estava):** de volta à área académica sem turma
aberta, a sidebar mostra uma linha «Continuar em 10.ª A · Matemática» (ícone de histórico), que
reabre a turma ou disciplina onde a conta estava, com os filtros dessa página. Só aparece se o
servidor ainda devolve a turma. Sem estilos novos (a mesma linha das entradas do menu).

**26/10/2026 — SIGA Context Engine (financeiro do aluno):** em `/alunos/<id>?secao=financeiro` a
ficha mostra todas as faturas do aluno (antes, as cinco mais recentes), em «Por pagar» (o prazo mais
antigo primeiro) e «Pagas», cada uma com o estado do registo (`StatusBadge`: Vencida · paga em
parte, Por pagar, Paga), o vencimento e o que falta, e os totais Faturado, Pago e Falta pagar (com
a parte vencida). A ficha completa continua com as cinco mais recentes e uma ligação «Ver as N
faturas». Quem o servidor não deixa ler as faturas já não faz o pedido. Evidência: capturas a 1440
e 390 px sem scroll horizontal. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (página da fatura):** `/faturas/<id>` mostra a fatura (estado,
mês, emissão, vencimento, valor, desconto, multa, total, pago e o que falta), o aluno a quem foi
emitida e os pagamentos e recibos, cada um com o seu estado (um recibo estornado aparece como tal e
não conta como pago). O número da fatura passa a ligação na lista de faturas e no financeiro do
aluno. A sidebar mostra o menu da fatura («Voltar», `Fatura · FT-…`, «Detalhes e recibos», «Todas
as faturas» e, a quem abre fichas de alunos, o financeiro e a ficha do aluno). Receber e anular
continuam na lista. Evidência: capturas a 1440 e 390 px sem scroll horizontal. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (cobranças na fatura):** a página da fatura mostra, à Tesouraria
e à Administração, as cobranças electrónicas dessa fatura (Multicaixa Express ou referência), da
mais recente para a mais antiga, com o estado do registo (`StatusBadge`), a referência, a última
mensagem do fornecedor e o recibo, quando já existe. Uma cobrança não conta como paga antes de o
fornecedor a confirmar. A Secretaria lê a fatura sem esta secção (o servidor nem a pede). Sem estilos
novos.

**26/10/2026 — SIGA Context Engine (relatórios da turma):** o menu da turma e da disciplina ganha
«Relatórios da turma» (grupo Acompanhamento), que abre `/relatorios/academicos?turma=<id>` já
filtrado por essa turma. Com a turma na URL, o filtro de turma segue a URL; escolher outra turma ou
limpar os filtros actualiza a URL. Uma turma que a escola não devolve não filtra nada. Sem estilos
novos.

**26/10/2026 — SIGA Context Engine (turma e faturas do aluno):** o menu da turma ganha
«Renovar matrículas» (só na turma, a quem grava em Pessoas) e «Alunos em risco» (os alertas e a
análise abrem já nessa turma; `/pedagogica/risco?turma=` guarda a turma escolhida). `/faturas?aluno=`
mostra todas as faturas de um aluno, com «Faturas de ‹nome› · processo …» e «Ver todas as
faturas»; chega-se lá por «Faturas do aluno» no menu da fatura (a tesouraria, que não abre fichas)
e por «Receber pagamentos» no menu do aluno (Administração). Sem estilos novos.

**26/10/2026 — SIGA Context Engine (página do ficheiro):** `/arquivos/<id>` mostra o ficheiro
(tipo, tamanho, título, categoria, data, código, área, acesso, o nível da conta e o
proprietário), «Abrir» e «Descarregar» a quem pode abrir o conteúdo, a turma e o aluno a que
está ligado e a auditoria. O painel de detalhes dos Arquivos ganha «Abrir a página do
ficheiro» (fora do selector de ficheiros). A sidebar mostra o menu do ficheiro («Voltar»,
`Ficheiro · …`, «Detalhes e auditoria», «Todos os arquivos» e, quando o servidor devolve a
ligação, «Pasta da turma», «Documentos do aluno» e «Ficha do aluno»). Renomear, mover, mudar o
acesso e apagar continuam na lista. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (entregas dos trabalhos):** com as entregas no main (#336),
cada trabalho de `/pedagogica/trabalhos` tem «Ver entregas», que abre `/pedagogica/tarefas/<id>`
(a turma inteira, com devolver e nota). A ligação tem 44 px de altura no telemóvel e o mesmo
estilo da de «Entregas» no detalhe da aula. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (ficha do funcionário):** `/financeiro/rh/funcionarios` lista
os vínculos laborais (nome, número, cargo, departamento, tipo e estado), com procura, e cada linha
abre `/financeiro/rh/funcionarios/<id>`: o vínculo, o professor da mesma pessoa, os contratos, as
faltas (com as que estão por rever) e os recibos de vencimento por folha, cada secção com a
ligação para a página do RH onde se trabalha sobre ela. O hub do RH ganha «Funcionários». A
sidebar mostra o menu do funcionário («Voltar», `Funcionário · …`, a ficha, todos os
funcionários, rever faltas, folha, alterações salariais e o perfil do professor), e o menu do
professor ganha «Ficha de RH» (Administração). Linhas da lista com 56 px; sem estilos novos.

**26/10/2026 — SIGA Context Engine (página do comunicado):** cada comunicado abre
`/comunicacoes/<id>` com o texto inteiro (as quebras de linha mantêm-se), o estado, o público, o
canal e as datas. O título na lista de Comunicações e nos painéis (Administração, aluno e
encarregado) passa a ser uma ligação para a página. A Administração, a Secretaria e o Professor
recebem o menu do comunicado (o comunicado e a lista); o aluno e o encarregado lêem a página sem
menu. Mesmos cartões e `StatusBadge` da página da fatura. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (painel lateral sem separador vazio):** o separador
«Relacionado» do painel lateral só aparece quando a entidade aberta tem relações com destino ou
acções. Na página da fatura abria vazio; fica só «Mensagens», e o menu da fatura na sidebar leva
às páginas ligadas. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (cobranças → fatura):** em Bancos e Conciliação, cada cobrança
AppyPay tem «Ver fatura», que abre `/faturas/<id>` com os recibos e as cobranças dessa fatura. Só
aparece a quem abre as faturas (Administração e Tesouraria). A ligação tem 44 px de altura no
telemóvel. Sem estilos novos.

**26/10/2026 — SIGA Context Engine (turma em página do main):** com a #346 no main, a ficha da
turma é a página `/pedagogica/turmas/<id>` do main (tudo numa página, sem o modal). A #332 deixa
a sua versão e acrescenta só `?secao=`: «Alunos da turma» e as outras entradas do menu levam à
secção, que ganhou um id e um título ligado (`aria-labelledby`). Sem estilos novos.

**26/10/2026 — RH e Alumni abrem a sua página:** `/financeiro/rh` e as suas páginas (folha,
salários, pagamentos, presença, faltas) estavam definidas dentro de `/financeiro`, e as do Alumni
dentro de `/alumni`. A página de cima não tem `<Outlet />`, por isso estes endereços mostravam o
Caixa ou o painel do Alumni. Os ficheiros passaram a `financeiro_.rh_.*.tsx` e `alumni_.*.tsx`:
os endereços são os mesmos e cada página mostra o seu ecrã, sem estilos novos.
`tests/routes/route-nesting-contract.test.ts` falha se uma página voltar a ficar dentro de outra
sem `<Outlet />`.
Na continuação de 25/10, a consulta diária passou para a agenda publicada e a
publicação de horários ganhou uma transacção única, MFA e repetição independente
das presenças. [Ensaio e limites](../architecture/ACADEMIC_AGENDA.md#continuação-publicação-atómica-e-consulta-diária--25102026).
Continua a ser trabalho apenas de backend, sem nova validação visual.

**26/10/2026 — horário semanal (Fase 6, Professores/Académico): `implementado`.**
`StudentTimetableCard` (portais do aluno, encarregado e professor; Pedagógica) ganha
cor por disciplina (`subject-tone.ts`, matiz oklch com luminosidade fixa, sem
gradientes nem sombras fortes), um dia de cada vez abaixo de `lg` com selector de
44 px, aula em curso, aulas passadas e intervalos. Evidência: Vitest
`tests/dashboard/student-timetable-card.test.tsx` e `tests/calendar/subject-tone.test.ts`;
capturas do componente real com o servidor simulado (dados da turma DH26-10A) a
[390 claro](evidence/2026-10-26/horario/390-claro.png),
[390 escuro](evidence/2026-10-26/horario/390-escuro.png),
[1024](evidence/2026-10-26/horario/1024-claro.png) e
[1440](evidence/2026-10-26/horario/1440-claro.png), sem scroll horizontal em 390/768/1024/1440.
Falta: validar em dispositivo físico e dentro do portal autenticado, depois de
correr `supabase/SEED_DEMO_HORARIOS_2026.sql`.

**26/10/2026 — funções de horários (Fase 6, Académico/Professores): `implementado`.**
Ferramentas do horário na Pedagógica (análise, disponibilidade, exportação, proposta
automática) em página, por separadores, sem modais novos; no portal, semanas, próxima aula,
feriados, legenda com destaque, exportar e imprimir. Evidência e limites em
[HORARIOS_2026.md](../specs/HORARIOS_2026.md). Falta a validação em dispositivo físico.

## Diagnóstico por prioridade

| Prioridade / natureza  | Evidência inicial                                                                                       | Correcção / estado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 funcional / visual  | `/configuracoes` redireccionava sempre para `/` e para um modal grande.                                 | Página por omissão; opção `settingsModal` na preferência existente da escola.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P1 visual / interacção | Menu recolhido voltava a expandir com hover, mudando a largura do conteúdo.                             | Compacto por omissão; expansão por botão; opção `expandedSidebar` por escola.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| P1 funcional           | `StackNav.close` capturava estado dirty antigo; trocar categoria ignorava alterações pendentes.         | Guarda actualizada e testes de confirmação; navegação para fora da página usa bloqueador do router.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| P1 funcional           | Pedido de abrir definições sem painel devolvia o mesmo `undefined` que ausência de pedido.              | Pedido raiz representado por string vazia e consumido uma só vez.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| P1 funcional           | FormModal/QuickModal não bloqueavam directamente Enter repetido nem `disabled` no handler.              | Bloqueio síncrono até à resolução do callback, incluindo WizardModal; feedback de operação pendente.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| P2 acessibilidade      | Categorias das Definições tinham alvos com 27–32,14 px de altura no ensaio.                             | Altura mínima de 44 px, confirmada nas seis larguras.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P2 visual              | PremiumModal tinha halo desfocado, sombra forte e destaque decorativo; wizard simples usava largura xl. | Cabeçalho neutro e sombra suave; wizard sem painel visual usa lg, preservando campos e acções.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| P1 auditoria restante  | Existem outros consumidores com tamanho xl/2xl/full.                                                    | **Fechado em 25/10/2026** — os 7 candidatos do inventário `evidence/2026-10-23/large-modal-inventory.json` têm veredicto: 4 migrados para página (`StudentExtensiveModal` → `/alunos/$studentId`, `TurmaProfileModal` → `/pedagogica/turmas/$turmaId`, `PersonWizardModal` → `/pessoas/novo`, `PersonProfile360Modal` → `/pessoas/$personId`), 2 justificam o tamanho (`MoreHub`, `PrintTemplateStudio`), 1 já estava corrigido (`AssignTeacherForm`). Nos quatro migrados, os formulários pequenos e confirmações continuam em modal, como o contrato permite. Falta validação visual em sessão autenticada para todos — bloqueada pelo MFA nesta sessão. |
| P1 desempenho          | Inventário actual de preloads gerado para 18 módulos.                                                   | Diagnóstico de bytes disponível; latências e gargalos de rede/re-render ainda por medir em sessão autenticada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Cobertura das fases

| Fase                            | Estado    | Evidência e próximo passo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — auditoria integral          | parcial   | Branch/HEAD/estado inicial limpos, arquitectura e handoff lidos; 18 módulos/186 ficheiros do inventário verificados. Falta auditoria runtime completa de todos os módulos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 2.1 — superfícies               | parcial   | Definições em página, coluna menor; PremiumModal mais discreto; rever cartões, bordas, sombras, composição e alinhamentos em cada módulo.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 2.2 — tipografia/nitidez        | parcial   | **Medido em 30/10/2026:** 78 pares de contraste, 16 falhas, 10 corrigidas; restam 6 isenções com razão escrita (bordas decorativas). Raiz do portátil alinhada com a do monitor por decisão do proprietário — **sem efeito no texto**: a escala tem piso em px (`max(11px, 0.75rem)`), pelo que `text-xs` mede 11px e não 8,25px; medição corrigida em 30/10. Regressão em `tests/ui/theme-token-contrast.test.ts`. Faltam imagens, nitidez de SVG, pesos e hierarquia página a página. [Relatório](VISUAL_2026-10-30_FASE_2-2.md).                                                                                                                                                                                                                                                                                                                                    |
| 2.3 — componentes universais    | parcial   | Modais refinados. **Alvo de toque e foco medidos em 30/10/2026:** 3 controlos falhavam a SC 2.5.8 (caixa de verificação e rádio a 12px, interruptor a 15px) e foram corrigidos com área de toque em pseudo-elemento, sem mudar tamanho visual; geometria verificada no browser. Divergência campo/selector resolvida por decisão do proprietário: o selector alinha pelo campo (`lg:h-9 lg:py-1 lg:text-sm lg:leading-5`), medido a 25,88px nos dois. Regressão em `tests/ui/target-size-contract.test.ts`. **Listas e filtros medidos em 30/10:** área quase toda limpa — corrigida uma falha de SC 4.1.3 (a contagem de resultados não era anunciada); duplicação de 31 tabelas cruas contra 19 partilhadas e dois componentes partilhados sem consumidor ficam como decisão. Faltam notificações, estados e dashboards. [Relatório](VISUAL_2026-10-30_FASE_2-3.md). |
| 3 — navegação contextual        | parcial   | Menu compacto, sem expansão automática; preferências institucionais; guardas de acesso mantidas. Falta validar todos os contextos, cabeçalhos, escola activa, rotas e teclado virtual.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 4.1 — interacções               | parcial   | Pendência local e bloqueio de envios em três formulários; faltam estados, skeletons, scroll, cache de filtros e feedback dos outros consumidores.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 4.2 — animações                 | parcial   | Não foi adicionado vídeo nem alterado o logótipo. Falta medir durações/frames e movimento reduzido em todas as superfícies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 4.3 — toque                     | parcial   | Categorias ≥44 px no ensaio; envios repetidos bloqueados nos componentes cobertos. Faltam sobreposições, scroll, foco, menus e duplo envio nos restantes formulários.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 5.1 — frontend                  | parcial   | Build e inventário de preloads disponíveis. Falta baseline de produção comparável, profiling de render, imagens/fontes, listas grandes, imports, cache e cálculos. Sem novos pacotes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 5.2 — backend/dados             | bloqueado | Nenhum SQL/API/RLS alterado. Falta acesso de teste autorizado para medir consultas, índices, cache, payload e integrações sem escrever em escolas reais.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 5.3 — objectivos mensuráveis    | bloqueado | Comparação geométrica abaixo. INP/LCP/CLS p75 e FPS reais ainda não medidos; exigem ambiente instrumentado e amostra adequada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 6 — módulos                     | parcial   | Melhorias partilhadas propagam aos consumidores; auditoria individual no inventário abaixo ainda não está concluída.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 7 — dispositivos e browsers     | parcial   | Chromium headless: 390/767/768/1023/1024/1440 px no componente isolado. Android/iOS/tablets/Windows/macOS físicos, Safari/Edge/Firefox, orientação, zoom e rede lenta continuam por validar. Flutter não alterado neste incremento Web; não usar Mobile V4 como substituto.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 8 — acessibilidade/segurança    | parcial   | Testes de guardas, fecho, foco de Radix e bloqueio de envios; sem alterações a auth/RLS/regras de negócio. Faltam leitores de ecrã/contraste AA e isolamento remoto com duas escolas e múltiplos perfis.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 9 — regressão e percursos reais | parcial   | Testes e ensaio reproduzível abaixo. Auth/MFA/escolha de escola/matrículas/notas/pagamentos/arquivo/pesquisa completos exigem contas de ensaio; não executados em produção.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 10 — entrega                    | parcial   | Contrato completo ligado a AGENTS.md, evidências e matriz versionados; commits e PR devem acompanhar o estado final. Sem deploy ou migrações.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Inventário por módulo

Estado refere-se à **auditoria integral deste contrato**, não à existência das funcionalidades.

| Módulo                                    | Estado      | Fonte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Próximo passo                                                                                                                                                                                                           |
| ----------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard (`dashboard`)                   | parcial     | `src/routes/index.tsx`, `src/features/dashboard/portals/AdminPortalDashboard.tsx`. Auditoria de código (25/10/2026): (1) `stats`/`miniStats`/`toneBg`/`dotTone`/`DashboardGreeting` e os lazy imports `DashboardCharts`/`DashboardAgeChart`/`TeacherWorkspacePanel` em `index.tsx` são recomputados mas nunca usados no JSX — duplicam o que já existe em `AdminPortalDashboard.tsx`; (2) cartões de estatística (`AdminPortalDashboard.tsx:680,687,699`) usam `hover:scale-[1.02]` sem `motion-reduce:`, ao contrário de `Button`/`tooltip`/`alert-dialog`; (3) `tests/visual/{baseline,current}/dashboard.png` são de 10–16/08 e `dashboard_debug.png` de 08/09 — anteriores ao padrão visual e à página de login actual, não servem de prova. | Login autenticado bloqueado por falta de código MFA nesta sessão; falta validação visual real (390/768/1024/1440px), renderização dos gráficos (`DashboardCharts`) com dados reais e gerar novas capturas de regressão. |
| Alunos / matrículas internas (`alunos`)   | por auditar | `src/routes/alunos/index.tsx`, `src/routes/alunos/$studentId.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Alumni / antigos alunos (`alumni`)        | por auditar | `src/routes/alumni.tsx`, `src/routes/alumni.$alumniId.tsx`, `src/routes/alumni.$alumniId.portfolio.tsx`, `src/routes/alumni.portal.tsx`, `src/routes/alumni.portal.portfolio.tsx`, `src/routes/alumni.portal.portfolio.showcase.tsx`, `src/routes/alumni.portal.portfolio.print.tsx`, `src/routes/alumni.insights.tsx`, `src/routes/alumni.operations.tsx`, `src/routes/alumni.communications.tsx`, `src/routes/alumni.matching.tsx`, `src/routes/alumni.documents.tsx`, `src/routes/alumni.calendar.tsx`, `src/routes/alumni.pipeline.tsx`                                                                                                                                                                                                      | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Pessoas e professores (`pessoas`)         | por auditar | `src/routes/pessoas/index.tsx`, `src/routes/professores/$teacherId.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Área pedagógica / turmas (`pedagogica`)   | por auditar | `src/routes/pedagogica.tsx`, `src/routes/relatorios.academicos.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Tesouraria e faturas (`financeiro`)       | por auditar | `src/routes/financeiro.tsx`, `src/routes/faturas.tsx`, `src/routes/relatorios.financeiros.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| RH, assiduidade e folha salarial (`rh`)   | por auditar | `src/routes/financeiro.rh.tsx`, `src/routes/financeiro.rh.folha.tsx`, `src/routes/financeiro.rh.faltas.tsx`, `src/routes/financeiro.rh.presenca.tsx`, `src/routes/financeiro.rh.pagamentos.tsx`, `src/routes/professor.presenca.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Documentos (`documentos`)                 | por auditar | `src/routes/documentos.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Calendário e ICS (`calendario`)           | por auditar | `src/routes/calendario.tsx`, `src/routes/calendario.ics.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Comunicações (`comunicacoes`)             | por auditar | `src/routes/comunicacoes.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Acessos, grants e 2FA (`acessos`)         | por auditar | `src/routes/acessos.tsx`, `src/routes/alterar-senha.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Matrícula pública (`matricula`)           | por auditar | `src/routes/matricula/$slug.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Integrações catalog-ready (`integracoes`) | por auditar |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Arquivos (`arquivos`)                     | por auditar | `src/routes/arquivos.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Planos de Aula (`lesson-plans`)           | por auditar | `src/routes/planos-aula.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Motor Central de Importação (`importar`)  | por auditar | `src/routes/importar.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Catracas e Cartão Virtual (`catracas`)    | por auditar | `src/routes/catracas.tsx`, `src/routes/api/catracas/device-scan.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| SaaS Control Center (plataforma) (`saas`) | por auditar | `src/routes/saas-admin.tsx`, `src/routes/criar-escola.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Auditar com dados controlados e perfil autorizado.                                                                                                                                                                      |
| Configurações                             | parcial     | `src/routes/configuracoes.tsx`, `SettingsCenter`, `StackedModal`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Validar persistência por escola e todos os painéis com conta autorizada.                                                                                                                                                |
| Website escolar                           | por auditar | `src/features/school-website` e `painel/escolas`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Conservar identidade; testar portal, responsividade e configuração.                                                                                                                                                     |
| Relatórios                                | parcial     | Rotas académicas/financeiras existentes; `src/routes/relatorios.geral.tsx` (Relatório geral, 20/12/2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Relatório geral ensaiado em 390/1024/1440 px e modo escuro com dados fictícios; faltam dados reais, filtros e exportação nas outras rotas.                                                                              |
| Flutter                                   | por auditar | `mobile-flutter` se presente na revisão seguinte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Confirmar implementação existente e validar separadamente em dispositivos nativos.                                                                                                                                      |

## Comparação observada

Ensaio **isolado**, com dados controlados. Não representa conta escolar real nem Web Vitals de produção.

| Medida                                               | Antes      | Depois       |
| ---------------------------------------------------- | ---------- | ------------ |
| Apresentação das Definições por omissão              | modal      | página       |
| Overlay / bloqueio de scroll do body                 | 1 / activo | 0 / inactivo |
| Largura da coluna das categorias, viewport 1440      | 176 px     | 132 px       |
| Altura mínima dos alvos das categorias, viewport 390 | 27 px      | 44 px        |
| Overflow horizontal nas seis larguras                | 0 casos    | 0 casos      |
| Erros de execução no ensaio                          | 0          | 0            |
| INP/LCP/CLS p75                                      | não medido | não medido   |

Os tamanhos observados dependem da escala rem existente. A mudança de largura
é de 25%; não é uma melhoria de velocidade medida. Não atribuir ganhos de tempo
ou percentis a estas capturas. O inventário actual de preloads é uma fotografia
do build; não fornece comparação antes/depois de tempo de carregamento.

### Capturas comparativas

| Antes — 1440 px                                        | Depois — 1440 px                                       |
| ------------------------------------------------------ | ------------------------------------------------------ |
| ![Antes](evidence/2026-10-23/settings-before-1440.png) | ![Depois](evidence/2026-10-23/settings-after-1440.png) |

| Antes — 390 px                                        | Depois — 390 px                                       |
| ----------------------------------------------------- | ----------------------------------------------------- |
| ![Antes](evidence/2026-10-23/settings-before-390.png) | ![Depois](evidence/2026-10-23/settings-after-390.png) |

### Reprodução e limites

- `node scripts/siga/visual-master/settings-browser.mjs`: baseline imutável `9defaf1`, Chromium, movimento reduzido, seis larguras, navegação de categorias e capturas. Requer o commit base acessível no Git e browser Playwright instalado.
- `node scripts/siga/check-modules.mjs`: 18 módulos, 186 ficheiros verificados.
- `node scripts/siga/performance-inventory.mjs`: artefactos/preloads e hooks dos 18 módulos; não conta pedidos realmente executados.
- `vitest run tests/ui ... --maxWorkers=2`: 48 ficheiros, 277 testes aprovados no incremento inicial. Testes finais registados no relatório de validação.
- `tsc --noEmit` com heap de 3072 MB: concluído sem erros no incremento inicial. A primeira tentativa com heap de 8192 MB foi terminada pelo ambiente (137), sem diagnóstico TypeScript.
- Build com `SIGA_NITRO_PRESET=node-server`: concluído no incremento inicial, sem publicação. Revalidar após incorporar actualizações remotas.
- ESLint dirigido: zero erros; dois avisos Fast Refresh pré-existentes no ficheiro que também exporta hooks de contexto.

A suite com mocks/DOM não prova persistência real, RBAC remoto, RLS, MFA, concorrência
financeira ou dispositivos físicos. Nenhum destes pontos pode ser marcado como
validado sem executar o respectivo percurso. Todas as fases continuam obrigatórias.

## Validação final deste incremento

PR: [#262](https://github.com/fernandotunas6-bot/onsoft-replica-dev/pull/262), em rascunho.
Código integrado com as actualizações `b06b252` (auth lazy) e `50770ec`
(navegação contextual) do main, preservando ambos os trabalhos.

| Verificação                                | Resultado                                                                                    | Limite                                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Suite completa `vitest run --maxWorkers=2` | 608 ficheiros aprovados; 3 ignorados. **4.174 testes aprovados; 19 ignorados**, zero falhas. | Executada sobre o incremento e auth lazy; após integrar a última correcção de sidebar, verificação dirigida abaixo.          |
| Navegação após integração de main          | 4 ficheiros, **50 testes aprovados**.                                                        | Sidebar, configurações, contexto e dados não guardados.                                                                      |
| Último ajuste de botões pendentes          | 5 ficheiros, **36 testes aprovados**.                                                        | Header de fecho visivelmente desactivado; não exige repetir a suite inteira para a prop opcional e o rótulo de preferências. |
| TypeScript após integração                 | **Zero erros**, heap 3072 MB.                                                                | Compilação local; não valida permissões no servidor.                                                                         |
| Build de produção após integração          | **Aprovado**, preset Node.                                                                   | Sem publicação; warnings existentes de directives e `inputValidator` obsoleto noutras áreas.                                 |
| ESLint dirigido                            | **Zero erros**, dois avisos Fast Refresh preexistentes.                                      | Hooks/contexto partilham o ficheiro StackedModal.                                                                            |
| Acessibilidade estática incremental        | **Aprovada**; 954 ficheiros analisados, 14 alterados.                                        | Scanner ignora primitivos Radix; não comprova WCAG AA, contraste real ou leitor de ecrã.                                     |
| Estilo incremental                         | **Aprovado**, 49/49 rotas cobertas; 14 ficheiros alterados.                                  | Checklist estática.                                                                                                          |
| Chromium isolado                           | **12 cenários aprovados**; seis larguras × antes/depois.                                     | Sem contas reais nem aparelhos físicos.                                                                                      |
| CI GitHub do código `1be6a91`              | **Pendente** na última consulta.                                                             | Não declarar CI aprovada com base nos testes locais.                                                                         |

A suite completa emite um aviso conhecido do jsdom sobre navegação completa,
mas termina com zero falhas. Os 19 testes ignorados não contam como validação.
O artefacto `preload-inventory.json` foi actualizado pelo build final; representa
apenas o estado actual. Não há medição p75 nem ganho de carregamento atribuído a
este incremento.

Commits publicados de implementação: `faa4784` (contrato), `2b0f4be` (padrões),
`fc11dc2` (integração de main), `1be6a91` (feedback de pendência). O commit de
relatório/evidências que contém esta secção não muda lógica da aplicação.

## Refinamento transversal — sidebar e modais compactos (23/10/2026)

O contrato visual da PR #262 e o trabalho paralelo das PRs #252/#259/#270 já fazem
parte de `main`. Este incremento **não** substitui sidebar, navegação ou sistema
de diálogos; preserva a margem esquerda recta, a concavidade direita, o catálogo
por papel e o estado dos formulários.

| Área             | Ajuste dirigido                                                                                                         | Prova e limite                                                                                        |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Navegação        | Linhas raiz e subitem com alvo mínimo de 44 px em ecrãs estreitos; em desktop (lg) mantêm a densidade original 36/32 px | Contrato em `tests/ui/compact-sidebar-modal-touch.test.tsx`; testar 390/1024 px com sessão no staging |
| Diálogos simples | Acções no rodapé com alvo mínimo de 44 px, sem alterar os dois botões, labels ou `onOpenChange`                         | Teste de semântica com `Dialog` existente                                                             |
| PremiumModal     | Sombra leve e rodapé neutro; continuam campos, título, descrição, botões e scroll existentes                            | Teste DOM; sem conversão de matrículas/finanças em modal simplificado                                 |

Estado: alterações submetidas à revisão/CI; **não concluir QA autenticada nem
declarar deploy de produção sem resultados reais**. O inventário restante de
modais grandes e o ensaio de diferentes escolas continuam pendentes.

## Website Studio dedicado — 24/10/2026

Estado global do módulo: **parcial**. Primeiro incremento em `/website/editor`,
com Puck 0.23.0 carregado apenas no cliente. Páginas à esquerda, preview isolado,
inspector de conteúdo e aparência por página, largura/zoom e vistas móveis.
Os atalhos de Website nas Definições abrem o estúdio; as configurações completas
anteriores e o blog mantêm-se acessíveis.

Validação local: testes de adaptador, Puck real em DOM, comandos editoriais,
conflitos/falhas, cancelamento ao mudar escola, acesso por cargo/módulo e Chrome
com fixtures em seis larguras. O template público não foi redesenhado.
[Evidência e medições](../qa/website-studio-2026-10-24/README.md).

Faltam CI remoto, sessão real AAL2, duas instituições em staging, Worker canário,
dispositivos físicos e Web Vitals p75. A selecção de elementos por clique/teclado foi implementada com ponte opaca
restrita e testada localmente. A alteração livre da estrutura continua fora do
contrato. Desfazer/refazer (20 estados em memória), comparação com publicação
e revisão explícita antes de publicar também foram acrescentados. Não considerar
a execução integral do padrão global concluída por causa deste incremento.

## Flyouts laterais compactos — referência Claude IDE (24/10/2026)

Incremento na [PR #274](https://github.com/fernandotunas6-bot/onsoft-replica-dev/pull/274), sincronizado com `main` `057d4aa7`, **sem substituir** a sidebar das PRs #252/#262/#271 ou os modais simples do projecto.

- O cabeçalho da escola abre um painel à direita com a mesma instituição activa, a lista de escolas autorizadas, o perfil e as configurações existentes. Hover aplica-se apenas ao rato; clique e teclado continuam disponíveis. O painel tem altura limitada e scroll quando necessário.
- As subfunções da sidebar expandida abrem em `Popover` à direita, fora do contentor com scroll. Destinos, parâmetros, permissões e indicadores activos provêm do catálogo actual; a barra recolhida mantém o seu menu accionado explicitamente, sem reabrir a sidebar em hover.
- O menu superior não é modal quando aberto por hover: o resto da barra permanece interativo. O ano lectivo activo fica junto da escola seleccionada, sem a sua duplicação no rodapé da conta. O catálogo preserva o parâmetro `isAlumni` para alunos com acesso Alumni.
- O menu inferior de conta mantém os mesmos destinos e aparece como painel compacto à direita.
- Modais não foram modificados; não interferir com a PR #272 do agente paralelo.

Evidência automatizada: `tests/routes/sidebar-nav.test.tsx` cobre abertura por clique e teclado, selecção de destino, exclusividade de flyouts, menu da escola e Escape. O hover está implementado para rato, mas requer confirmação visual no navegador (o ambiente jsdom não constitui prova física de ponteiro). O CI da PR deve comprovar lint, TypeScript, testes e build. A auditoria de dependências no CI sincronizado com `main` aprovou em 24/10/2026; a issue #273 permanece para confirmar a remediação dos avisos anteriormente observados. Não ignorar qualquer nova falha de segurança nem declarar produção sem o deploy e a auditoria pós-publicação aprovados. Interacção visual autenticada em dispositivos físicos e alternância entre escolas aguardam staging (#249).

## Alcance das categorias já existentes em Definições (25/10/2026)

[PR #286](https://github.com/fernandotunas6-bot/onsoft-replica-dev/pull/286)
(`fix/settings-panels-handoff-20261025`), **merged em `main` a 25/10/2026**:
os painéis previamente registados `identidade` e `pedagogico` passam a estar
ligados ao menu raiz do `SettingsCenter`, junto da escola. Isto corrige
destinos órfãos sem criar um novo módulo ou mudar o sistema de permissões,
backend, RLS ou dados.

- **Implementado e integrado em `main`:** links dos painéis já existentes e
  contrato estático em `tests/ui/settings-panel-reachability.test.ts`.
- **CI da PR:** aprovado — auditoria de dependências, estilo/acessibilidade/build
  e lint/build do painel com `SUCCESS`; Lighthouse e E2E `SKIPPED` (só correm
  no push para `main`, não nas PRs).
- **Bloqueado até staging autorizado:** deep links em sessão Administrador,
  preferências modalidade página/modal, foco, scroll e isolamento ao mudar de
  escola, incluindo 390/768/1024/1440 px. Não inferir homologação com dados reais.
- Orientações para trabalho paralelo: `docs/agents/HANDOFF_SETTINGS_2026-10-25.md`.

## Context Engine — trabalho, pasta e submenus por hover (26/10/2026)

Ramo `claude/project-thread-vlrjln`, sobre o `main` com as #332, #337 e #348.

- Menu do trabalho (`/pedagogica/tarefas/$taskId`) e menu da pasta (`/arquivos?pasta=`) usam o
  mesmo `ContextEntityNav`: «Voltar», cabeçalho «Trabalho · ‹nome›» com a turma e a disciplina por
  baixo, grupos e linhas iguais aos dos outros contextos. Sem componentes visuais novos.
- Barra recolhida: com rato, o submenu de cada grupo abre ao apontar, à direita, e fecha 180 ms
  depois de o cursor sair (o mesmo atraso do menu da escola). Não reabre a sidebar em hover; toque
  e teclado continuam a abrir por toque/Enter. Expandida, mantém-se o acordeão.
- Evidência: `tests/routes/sidebar-nav.test.tsx` (hover com rato, toque sem hover, menus do
  trabalho e da pasta). Falta confirmação visual autenticada e em aparelhos.

## Presença do professor na sala (26/10/2026)

Acrescentos pequenos dentro de ecrãs existentes, sem modais novos: uma linha de estado
(«Professor na sala», «Por confirmar», «Sem presença»…) e o botão «Estou na sala» nas aulas
do portal do professor, em `/professor/presenca` e no cabeçalho da chamada; nome do professor
e contagem do dia nas aulas de Pedagógica → Presenças; registo pela Direcção em linha, com
motivo. Evidência automatizada: `tests/routes/professor-presenca.test.tsx` e
`tests/pedagogica/teacher-presence.test.ts`. **Por validar no navegador:** 390/768/1440 px
numa sessão autenticada de professor e de Direcção, depois de aplicado o SQL.

## QR da escola para a presença (26/10/2026)

`/pedagogica_/presenca-docente` ganha o painel «QR da escola» (três cartões de estado,
definições com o modo em três opções, zona GPS, interruptores) e «Leituras de hoje» com
confirmar/recusar em linha. O ecrã do QR é uma camada de ecrã inteiro (fundo da app, hora
grande, QR com barra de tempo, aviso «Sem internet: o QR continua válido»), não um modal. No
professor, um bloco «Ler QR da escola» com câmara e cartão de resultado (verde/âmbar/vermelho)
em `/professor/presenca`. App Flutter: ecrã «Presença na sala» com cartão em gradiente da cor de
acção, câmara com moldura e linha animada (desliga com movimento reduzido), folha de resultado.
Evidência: `tests/pedagogica/school-qr.test.ts`, `mobile-flutter/test/presence_test.dart`,
`flutter analyze`/`build web` limpos. **Por validar no navegador e num telemóvel Android de
entrada**, com sessão autenticada.

Revisão por capturas (dados simulados, 390/768/1440 px, claro e escuro; app Flutter web em
390 px): corrigidos o contraste do botão «Ler QR da escola» no tema escuro da app, a coluna de
horas das aulas (início em destaque, fim por baixo, atraso a âmbar) e a falta de confirmação
antes de «Anular todos os QR» (agora pede um segundo toque). Não substitui a validação com
sessão autenticada.

Resumo da semana (26/10): painel na mesma página, depois de «Leituras de hoje». Quatro cartões
(aulas, % com presença, sem presença, chamadas sem presença), navegação por semana, CSV e uma
linha por professor com etiquetas só para o que precisa de atenção e barra da percentagem
(verde ≥ 90 %, âmbar ≥ 70 %, vermelho abaixo). Na lista de leituras, «Mesmo telemóvel que …» a
âmbar. Capturas com dados simulados em 390/1440 px e escuro a 768 px.

Limpeza visual (26/10, pedido do proprietário «eliminar a poluição visual»): em
`/pedagogica_/presenca-docente` os três cartões de estado do QR passaram a uma linha de
etiquetas e as definições ficam recolhidas atrás de «Definições» (abertas só enquanto falta a
zona); a impressão é um só botão com «Esta semana»/«Próxima semana»; sem coordenadas no ecrã;
descrições de uma frase (sem «Saber mais»). «Leituras de hoje» mostra primeiro o que pede
decisão, com motivos curtos sem repetir a linha, e recolhe as aceites («N leituras aceites ·
Ver»). O resumo da semana tem «X de Y aulas» e etiquetas só para o que precisa de atenção. O QR
por aula do RH fica recolhido no fim da página. App: sem título repetido no cartão, sem as três
dicas no fundo, e a sala aparece como vem do horário («Sala 12», não «Sala Sala 12»). A página
da Direcção ficou com cerca de metade da altura a 1440 px.

Segunda passagem (26/10): portal do professor sem o painel do QR do RH quando o professor não
tem aulas de hora/aula (o atalho da agenda continua a abrir a chamada); em modo QR, sem o botão
«Ler QR da escola» repetido em cada aula (o leitor está no topo do painel); sem botões
«Actualizar» (as listas refrescam sozinhas a cada minuto); o próprio professor lê «Na sala» em
vez de «Professor na sala», sem o método; o resumo de Pedagógica → Presenças mostra só as
categorias com casos; salas pelo `roomLabel` partilhado («12» → «Sala 12», «Sala 4» e
«Laboratório» ficam), também na app.

App de computador (26/10, pedido do proprietário): ícones da app Tauri trocados pelo «S» em
squircle da web (saíram os do capelo amarelo) e página pública `/transferir` (também em
Definições → App para computador): um botão para o sistema de quem visita, com formato, tamanho
e versão, passos de instalação recolhidos, os outros sistemas numa lista e, no telemóvel, só a
lista com um aviso de que a app é para computador. No ecrã de entrada, a ligação «Transferir a
app para computador» aparece a partir de 768 px e nunca dentro da própria app. Capturas a
390/1440 px e escuro a 768 px em `/mnt/project-files/desktop/`.

`/transferir` com Android (26/10): a página passou a ter as duas apps, a do aparelho de quem
visita primeiro. No Android o cartão «SIGA Plus para Android» (APK de 64 bits, ligação discreta
para o de 32 bits, passos e certificado recolhidos) vem em cima e destacado; no computador fica
por baixo com o botão em contorno. Definições → «Apps do SIGA»; no ecrã de entrada a ligação
«Transferir a app do SIGA» aparece em todos os tamanhos (fora da app de computador).

**29/10/2026 — Continuação do CRUD (implementado em ramo independente):**
labels/erros/datalists por instância de formulário, bloqueio dos campos durante
gravação e recuperação em falha, BI obrigatório quando configurado, selecção
preservada após resultados parciais em Acessos. Sem alteração de layout, fontes
ou cores. Testes DOM e verificadores estáticos aprovados; QA autenticado,
dispositivos e assistivas continuam pendentes. Evidência em
`docs/agents/HANDOFF_CRUD_CONTINUATION_2026-10-29.md`.

**29/10/2026 — Selectores dependentes (implementado em ramo de revisão #405):**
valores iniciais e avisos acompanham as escolhas reais; listas actualizadas
preservam opções ainda válidas. Mantidos select nativo, labels, teclado e nomes
de campo. 30 testes dirigidos, TypeScript e build aprovados; dispositivos e
homologação autenticada continuam pendentes. Evidência no handoff da continuação
CRUD de 29/10/2026.

## Contraste dos tokens e tamanho tipográfico (30/10/2026)

Estado: **parcial**. A PR #419, integrada em `6e4aed3`, mede 78 pares de tokens,
corrige 10 das 16 falhas numéricas e isenta seis pares de separadores decorativos.
Altera também a raiz de 11px para 11,5px na faixa 1024–1535px. Não foi apenas
uma alteração de tokens de cor. O JSON `contrast-tokens.json` conserva essa
fotografia histórica.

A revisão dos consumidores encontrou contraste insuficiente no uso de
`text-destructive` no tema escuro (4,06:1 na página, 3,70:1 no cartão) e hover
translúcido fora da cobertura inicial. Implementado no ramo de revisão: migrar o texto para
`text-destructive-strong` e usar hover destrutivo opaco, sem alterar dados,
permissões, handlers ou dimensões. Cobertura de regressão inclui fundos tintados
e impede a reutilização do preenchimento como texto em `src/`.

A evidência tipográfica foi corrigida: `text-xs` já tinha mínimo de 11px,
`text-sm` 12px, `text-base` 13px e `text-lg` 14px. Os 8,25/8,63px não eram o
tamanho das classes. A raiz afecta também espaçamentos e dimensões em rem.

Prova e limites: [relatório 2.2](VISUAL_2026-10-30_FASE_2-2.md),
`evidence/2026-10-30/typography-scale.json` e
`tests/ui/theme-token-contrast.test.ts`. Falta validação de páginas renderizadas
em sessão autenticada, dispositivos físicos, zoom/reflow, SVG, imagens,
hierarquia e marcas personalizadas. Não declarar conformidade integral WCAG.

Verificação local desta revisão: `npm test -- --maxWorkers=4` — 804 ficheiros
aprovados, 3 ignorados; 5.696 testes aprovados e 25 ignorados. Após acrescentar
os quatro casos que seguem as classes hover de Button/Badge, execução específica:
`vitest run tests/ui/theme-token-contrast.test.ts` — 119 aprovados e seis
isenções. Repor temporariamente o hover antigo reproduziu duas falhas no tema
claro; os ficheiros finais foram restaurados. O teste novo também falhou antes
da correcção dos consumidores e da evidência tipográfica.

`npm run build`, `npm run typecheck`, `npm run check:style` (65/65 rotas) e
`npm run lint` aprovados; lint com 58 avisos, zero erros. CSS compilado pelo
Tailwind confirma o mapeamento de texto strong, fundo original, hover novo e
mínimo `text-xs` de 11px. Uma comparação automática dos 148 ficheiros de origem
alterados confirma apenas as substituições de classes previstas e formatação.
Sem navegador Chromium instalado neste executor: não houve capturas nem prova
visual renderizada. Não houve merge, deploy, SQL ou escrita de dados escolares.

## Etiquetas de alunos — revisão adicional de contraste (30/10/2026)

Estado: **parcial**, implementado e testado localmente; sem publicação.
`StudentFinanceBadge`, `StudentStatusBadge` e o mapa de pagamentos da lista de
alunos mantêm fundos, contornos, tamanhos, rótulos e estados. Só os textos
passam para os tokens strong adequados. Corrigida a reutilização de
`warning-foreground` sobre fundo warning translúcido no tema escuro.

O teste lê os mapas dos consumidores e mede os 15 estados nos dois temas e
sobre página/cartão (60 casos). Antes: 23 falhas; depois: todos passam.
`vitest run tests/ui/theme-token-contrast.test.ts tests/students
 tests/ui/shared-list-controls.test.tsx tests/ui/education-workflow-visual.test.ts`:
26 ficheiros, 349 testes aprovados, seis isenções decorativas. O teste de tema
tem agora 179 aprovados e seis isenções. Lint dos quatro ficheiros de código e
check:style aprovados. Marca personalizada, renderização autenticada,
zoom/reflow e aparelhos físicos continuam sem validação neste ciclo.

Build e tipos desta revisão: as execuções simultâneas foram terminadas com 137
por falta de memória (dois eventos OOM kill registados no cgroup). Repetidos
sequencialmente com `NODE_OPTIONS=--max-old-space-size=3072`: `npm run build`
e `tsc --noEmit` aprovados. Nenhuma validação foi desactivada.

- **Corrigido e verificado:** 6 das 14 falhas de contraste WCAG 2.2 AA. As que
  importavam estavam na variante base do `Button` e do `Badge` — todo o botão e
  etiqueta destrutivos do sistema estavam a 4,40:1 (claro) e 3,34:1 (escuro).
  Agora 4,51:1 nos dois temas. Matiz preservada; `--primary` não foi tocado.
- **Alterados em conjunto** `--success`/`--chart-3`, `--info`/`--chart-5` e
  `--warning`/`--chart-4`, que partilhavam o valor exacto, para não criar dois
  verdes, dois azuis e dois âmbares. `--warning-foreground`/`--warning` desceu
  de 7,15 para 5,20 — medido, continua acima de 4,5.
- **Isento com razão escrita:** `--border` e `--sidebar-border` (1,21–1,42).
  São separadores decorativos; 1.4.11 não exige 3:1 e o contrato pede bordas
  subtis. Registado como isenção no teste, não como dívida.
- **Decidido pelo proprietário no mesmo dia e aplicado:** o contorno dos campos
  foi escurecido — `--input` de `oklch(0.918 0.008 286)` para
  `oklch(0.65 0.008 286)` no claro e de 16% para 34% de branco no escuro —
  passando a 3,07–3,24:1 contra a página e contra o cartão nos dois temas.
  `border-input` está em 71 ficheiros, pelo que a mudança atravessa todos os
  formulários: foi a escolha explícita. `--input` deixa de ser igual a
  `--border`, que fica subtil como estava.
- **Decidido e aplicado, com a medição depois corrigida:** a raiz tipográfica de
  1024–1535px subiu de 68,75% para os 71,875% que já vigoravam acima de 1536px,
  unificando as duas consultas numa só. **Correcção de 30/10:** esta alteração
  **não mexeu em nenhum tamanho de letra**. O tema trava a escala de texto com
  piso em píxeis (`--text-xs: max(11px, 0.75rem)` e irmãos), pelo que o `text-xs`
  mede 11px e não os 8,25px que foram reportados — esse valor era a aritmética do
  `rem` sem contar o `max()`. O que subiu ~4,5% foram os espaçamentos e as caixas
  declaradas em `rem`. A alteração é inócua e ficou. Subir os consumidores de
  `text-xs` a `text-sm` move-os de 11px para 12px, um píxel — **apresentado ao
  proprietário com a medição corrigida e recusado em 30/10**, pelo que não fica
  pendência de tamanho de texto nesta fase.
- **Prova:** `evidence/2026-10-30/contrast-tokens.json` (76 pares, antes e
  depois) e `evidence/2026-10-30/typography-scale.json`. Teste verificado a
  falhar com os valores antigos antes de se dar por bom.
- **Continua por auditar nesta fase:** imagens, nitidez de SVG, pesos e
  hierarquia página a página, contraste sobre gradientes e Aurora, e o efeito da
  marca escolar personalizada. 22 dos 76 pares usam um token fora do gamut sRGB,
  `--primary` escuro incluído: a cor mostrada é o corte, não a declarada.

Sem validação em sessão autenticada nem em dispositivo físico: a medição é sobre
os tokens declarados, não sobre ecrãs renderizados. Não substitui a fase 8.

## Alvo de toque e foco dos controlos universais (30/10/2026)

Segundo incremento do dia, na fase 2.3, para além dos modais. Toca três
ficheiros de componente e acrescenta um teste; não altera layout, rotas, dados
nem permissões.

- **A medição em `rem` dá valores errados neste projecto.** A raiz é de 12px no
  telemóvel e 11,5px no desktop, logo a escala do Tailwind está ~25% abaixo do
  nominal: `h-11` são 33px, não 44. É por isso que o campo de texto usa
  `h-[44px]` explícito. O limite aplicável é o dos **24×24px da SC 2.5.8 da
  WCAG 2.2, que é AA**, não os 44px de preferência da fase 4.3.
- **Três controlos falhavam o mínimo AA:** caixa de verificação e opção de rádio
  a 12px, interruptor a 15px de altura. A caixa de verificação é o próprio
  elemento clicável, sem área maior nem preenchimento.
- **Corrigido sem aumentar o controlo:** área de toque de 24×24px num
  pseudo-elemento centrado, que não ocupa espaço no layout nem altera o aspecto —
  respeitando a instrução de não aumentar dimensões. Verificado no browser do
  projecto com `document.elementFromPoint`: acerta a 11px fora da caixa visual,
  falha a 14px. A medição apanhou um defeito na primeira tentativa, em que
  `before:w-full` deixava o interruptor a 23px por causa das bordas de 2px.
- **Decidido pelo proprietário e aplicado:** o selector alinha pelo campo de
  texto. Divergiam em quatro propriedades, não numa — altura, espaçamento, letra
  e altura da linha — e só a altura teria cortado o texto, porque 14px com
  `leading-[20px]` e `py-2` somam 34px e não cabem em 25,9px. Aplicado
  `lg:h-9 lg:py-1 lg:text-sm lg:leading-5` e medido no browser: ambos a 25,88px,
  12px de letra, sem corte; abaixo do `lg` ambos continuam a 44px. Custo
  explícito: a letra do selector desce de 14px para 12px e o seu alvo de 44px
  para 25,9px, acima do mínimo AA por 1,9px.
- **Foco visível, medido:** o `select` usa `focus:` em vez de `focus-visible:`
  (anel também ao rato). Menus e paleta de comandos indicam o foco por cor de
  texto: o realce de fundo mede 1,16:1 no claro e 1,26:1 no escuro, não
  perceptível por si. Não é falha clara de 2.4.7, mas é fraco; reforçá-lo altera
  todos os menus, pelo que fica registado e não alterado.
- **Efeito colateral da 2.2 que não previ:** `switch.tsx` é o único consumidor
  de `bg-input` em todo o `src` e usa-o na pista do interruptor desligado. Ao
  escurecer `--input` mudei o aspecto dessa pista — de 1,28:1 contra o cartão
  (praticamente invisível) para 3,24:1, o que corrige uma segunda falha de
  1.4.11 não identificada, mas é uma mudança visível que não anunciei.
  **Apresentadas ao proprietário as duas lado a lado em 30/10: fica como está**,
  com a pista a reutilizar `--input` e os 3,24:1.
- **Continua por medir nesta fase:** listas, filtros, notificações, estados e
  dashboards; espaçamento entre alvos adjacentes; o dia do calendário, que
  recebe a dimensão da célula da grelha e exige medição em runtime; e a
  duplicação entre `ListPaginationBar`, `pagination.tsx` e consumidores directos.

A geometria foi verificada sobre as cadeias de classes que os componentes
emitem, com o CSS compilado, **não sobre instâncias renderizadas na aplicação**:
sem sessão autenticada todas as rotas desenham o ecrã de entrada e nenhum destes
controlos aparece lá.

## Listas, filtros, paginação e pesquisa (30/10/2026)

Terceiro incremento do dia, a fechar a parte de listas da fase 2.3. O resultado
principal é que **esta área mede quase toda limpa**: o que a matriz dava como
«falta revisão integral» não escondia defeitos, esconde duplicação estrutural e
código morto.

- **Corrigido, uma linha e zero efeito visual:** `ListPaginationBar` mostra
  «Mostrando X–Y de Z registos», que muda ao filtrar, pesquisar e paginar sem o
  foco se mover, e não tinha `role` nem `aria-live` — falha de **SC 4.1.3
  Status Messages, nível AA**. Passa a `role="status" aria-atomic="true"`.
  Cobre as 3 rotas que usam a barra. Regressão em `tests/ui/pagination-bar.test.ts`,
  verificada a falhar com o atributo removido.
- **Duplicação, por decidir:** 19 ecrãs usam o `<Table>` partilhado e **31 têm
  tabela crua**; nenhum usa as duas vias. São 50 ecrãs com tabela, 31 a
  reimplementar o que já existe. Uniformizar é uma migração, não um ajuste.
- **Código morto que o contrato manda refinar:** `ui/data-table-shell.tsx` e
  `ui/pagination.tsx` **não têm um único consumidor em `src`** — só testes os
  importam, e são os testes que os mantêm verdes. Os dois são nomeados em
  `CONTEXTUAL_VISUAL_INTEGRATION.md` como sítios onde aplicar o novo visual.
  Decisão: remover com os seus testes, ou adoptá-los nos 31 ecrãs.
- **Fechado a seguir, no mesmo dia:** os outros 11 ecrãs com `ListFilterBar`
  filtravam **em silêncio absoluto** — verificados um a um, nenhum mostrava
  contagem. Como acrescentar um contador visível seria acrescentar interface, a
  `ListFilterBar` ganhou uma prop opcional `resultCount` que rende uma região
  `role="status" aria-live="polite" aria-atomic="true" sr-only`: **zero efeito
  visual**, e sem a prop nada muda. Ligados **8 ecrãs** — documentos, planos,
  comunicações, calendário, acessos, financeiro, turmas e cartões de acesso.
  Três ficaram de fora com razão escrita: dois são relatórios que rendem
  gráficos e não listas contáveis, e o terceiro é um selector de turma/
  disciplina/período que muda uma grelha. Anunciar ali seria anunciar um número
  errado. Regressão em `tests/ui/filter-bar-result-announcement.test.ts`.
- **Medido e sem falhas:** alvos de toque das barras (já usam `h-[44px]`
  explícito), rótulo do selector de página, transbordo horizontal (três
  suspeitos, todos descartados) e semântica das tabelas — só 2 das 51 são
  complexas e **ambas já têm `scope` correcto**; nas 49 simples a ausência não
  é falha.
- **Nota de método:** três medições minhas estavam erradas e foram corrigidas
  antes de entrar no relatório — o contentor de scroll estava no componente pai,
  um `<table>` era um comentário, e o `scope` que dei por ausente está presente.
  A análise estática por ficheiro sobre-reporta; o que não foi confirmado a
  abrir o ficheiro não serve.

## Dashboard, notificações e estados vazios (30/10/2026)

Quarto incremento do dia na fase 2.3, a pedido do proprietário: tirar excesso do
dashboard e simplificar botões que só navegam.

- **O excesso não estava na contagem.** O `AdminPortalDashboard` tem 7 botões,
  9 ligações, 6 cartões, **zero gradientes e zero badges**. Estava no
  comportamento: três cartões cresciam ao passar o rato
  (`transition-all hover:scale-[1.02]`). O cartão não revela nada ao crescer — é
  decoração — e `transition-all` animava tudo em vez das duas propriedades que
  mudam. Ficou `transition-[border-color,box-shadow] duration-150`, dentro da
  faixa do contrato, com o retorno útil e o `motion-reduce` preservados.
- **Dois botões passam a estilo de ligação:** «Ver todos» no Admin e «Abrir
  calendário» no `TodayAtSchoolCard`. Ambos só navegam e já eram `<a>`. O
  `portal-ui.tsx` **já rendia** o «Ver tudo» como ligação simples nos portais de
  aluno e encarregado: o padrão existia e eram estes que destoavam. Usei
  `variant="link"` e não ligação inline porque esta perderia o `min-h-[44px]`.
- **Não mexi**, com razão escrita, nas duas acções primárias do cabeçalho, nos
  quatro alternadores de vista com `aria-pressed`, nos três botões só de ícone
  do professor, nem no `transition-all` da barra de progresso, onde a animação
  é função.
- **Notificações:** o botão de fechar do aviso media **21px** no telemóvel
  (`size-7` = 1,75rem com a raiz a 12px), abaixo da SC 2.5.8. Passa a
  `size-[24px]`. O resto do `Toaster` já estava cuidado — contraste da descrição
  e alvo do botão de acção têm comentários a explicá-lo no código.
- **Estados vazios: por auditar a sério.** 34 ficheiros usam o `EmptyState`
  partilhado e 80 contêm texto de vazio à mão — **mas esse segundo número não é
  conclusão**: «Nenhum» aparece em contextos que não são estados vazios e não
  verifiquei ficheiro a ficheiro.
- **Limite:** sem sessão autenticada o dashboard **não pôde ser visto nem
  fotografado**. Tudo foi lido no código. Nenhuma destas alterações tem
  confirmação visual.

## O dashboard visto no ecrã real (30/10/2026)

O proprietário autorizou e abriu sessão; o dashboard foi medido no ecrã, não
lido no código. Conta de Administrador, ISPAB, 1440×900.

- **O ecrã de entrada tem 3794px: 4,2 ecrãs de scroll.** O maior bloco isolado é
  o «Arranque da escola», com **549px — 14% da página** — a listar 11 passos dos
  quais 9 estavam feitos.
- **Corrigido:** o guia só ficava compacto quando _todos_ os passos estavam
  concluídos. Passa a abrir minimizado a partir de 80%, sem escolha guardada.
  Ficam o progresso e o próximo passo com a sua acção; recolhe só a lista
  exaustiva, e a escolha de quem minimiza ou expande continua a mandar.
  Medido no mesmo carregamento: **3794px → 3370px, −424px, −11,2%**, de 4,2 para
  3,7 ecrãs. Preferência do navegador reposta ao estado pristino.
- **Visto e não corrigido:** «Estudantes masculinos» e «Estudantes femininos»
  duplicam o gráfico «Distribuição por género» logo abaixo — é o candidato mais
  claro ao corte seguinte, mas tirar mosaicos é tirar informação e fica para
  decisão. Dois mosaicos mostram zero («A iniciar», «Aniversários»); escondê-los
  seria mudança de comportamento.
- **Falso alarme desfeito:** o aviso «Toque lento detectado» que aparece no
  carregamento está atrás de `import.meta.env.DEV` — só existe em
  desenvolvimento e nunca chega ao utilizador. Ia propô-lo para remoção antes de
  abrir o ficheiro.
- **Correcção à secção anterior:** concluir que «o excesso não estava na
  contagem» estava certo pela razão errada. O ficheiro não tem decoração a mais;
  o ecrã composto tem 4,2 ecrãs de scroll. Isso não se via contando elementos —
  só se via abrindo o dashboard.

### 28/10/2026 — Financeiro: lista por aluno

| Fase / módulo                        | Estado       | Evidência                                                                                                                             | Próximo passo                                        |
| ------------------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Faturas / lista financeira por aluno | implementado | StudentLedgerPanel; filtros partilhados, estados centralizados, tabela paginada, erros e carregamento; testes DOM de filtros/selecção | Ensaio visual desktop/tablet/Android, teclado e zoom |
| Fluidez / desempenho da lista        | parcial      | Chunk e consulta carregados só ao abrir; cache por escola/ano; 25 linhas por página; backend por páginas e ids                        | Medir rede lenta, latência e Web Vitals reais        |
| Isolamento e perfis                  | parcial      | Guarda financeira, school_id em todas as consultas; testes com duas escolas simuladas                                                 | Testar sessões e RLS reais                           |

Refinamento da lista financeira: selecção/desmarcação por página, contador de
dívida seleccionada e exportação só dos devedores escolhidos. Estado implementado;
testes DOM cobrem exclusão de alunos sem dívida, matrícula inactiva, selecção
entre páginas e limite de 60. Layout em aparelhos continua por validar.

### 28/10/2026 — lista financeira em navegador

| Âmbito                          | Estado                          | Evidência                                                                                                      | Limite / próximo passo                                      |
| ------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Lista móvel e toque             | validado em Chromium controlado | Cartões abaixo de 768 px; alvos de 44 px; nove viewports, 320–1440 px                                          | Ensaiar aparelhos reais                                     |
| Teclado, contexto, CSV, diálogo | validado em Chromium controlado | `scripts/qa/finance-student-ledger.mjs`; foco/Escape em 320 × 800 e 640 × 360; descarga real CSV; API fictícia | Sessão/servidor real, leitores de ecrã e restantes browsers |

Detalhes e limites: `docs/qa/finance/STUDENT_LEDGER_BROWSER_2026-10-28.md`.
Não confundir este ensaio do componente com validação integral do portal ou dos
pagamentos. A vista de tablet/desktop e os estados do dinheiro foram preservados.

### 28/10/2026 — cartão de pagamento

| Âmbito                     | Estado                          | Evidência                                                                                                | Próximo passo                     |
| -------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Referência/confirmar/cópia | validado em Chromium controlado | 320/390/768/1440 px; alvos de 44 px, recálculo bloqueado, clipboard e confirmação única com API fictícia | Sessões reais e aparelhos         |
| Sucesso após recibo        | implementado e testado local    | Estado do recibo, cache/PDF separados da liquidação em Faturas, Caixa e ficha                            | Ensaio operacional com Tesouraria |

Ver `docs/agents/HANDOFF_PAYMENT_CONFIRMATION_2026-10-28.md` para os limites.

## Website Studio — reconciliação com main (25/10/2026)

A base das PRs #275/#277 foi reconciliada com `50b90afe`, preservando as categorias
Identidade Digital/Pedagógico e a migração Zod 4. O editor permite recarregar a
versão guardada após erro/conflito com confirmação de descarte, cancelamento por
contexto e rejeição de respostas de outra escola antes de actualizar a cache.
[Evidência e limites](../qa/website-studio-2026-10-24/SYNC_2026-10-25.md).
Continuam pendentes CI integral e ensaios reais em staging/canário; sem rollout.

## Agenda dos portais — refinamento de backend (25/10/2026)

As APIs dos horários de aluno/encarregado/docente passam a usar a agenda publicada,
com semana civil, domingo e inscrições por cadeira. Presenças repetíveis sem
sobrescrever chamadas. Componentes, dimensões, navegação e preferências visuais
preservados. Este ciclo não constitui validação visual nem deploy da aplicação.
Contrato, ensaio SQL revertido e verificações:
[refinamento da agenda](../architecture/ACADEMIC_AGENDA.md#refinamento-portais-e-ressincronização-de-presenças--25102026).

## Relatório geral e área de Recursos Humanos (20/12/2026)

Fase 2 do SIGA Desktop (vale igualmente na web): os módulos organizados por área, sem
segunda barra lateral nem painel novo.

| Âmbito                    | Estado                          | Evidência                                                                                                                                               | Limite / próximo passo                                              |
| ------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Área Recursos Humanos     | implementado e testado local    | Grupo próprio em `portal-engine.ts`; breadcrumb «Recursos Humanos»; `tests/auth/contextual-navigation.test.ts` com e sem o módulo `rh`                  | RH continua adormecido por escola; ver nas escolas que o ligarem    |
| Relatório geral — leitura | implementado e testado local    | `tests/reports/general-report.test.ts` (período, comparação, séries, estornos e anuladas); só Administrador no servidor e na `access-policy`            | Validar com sessão autenticada e dados reais da escola              |
| Relatório geral — página  | validado em Chromium controlado | `scripts/qa/general-report.mjs`: 390, 1024 e 1440 px e 1440 px escuro, sem deslocamento lateral nem erros; `tests/reports/general-report-view.test.tsx` | Aparelhos reais, leitores de ecrã e restantes browsers              |
| Gráfico                   | validado em Chromium controlado | Uma série em `--chart-1`, validada contra a superfície clara e escura; topos arredondados; dica por barra; tabela em «Ver os valores em tabela»         | Rever com períodos longos reais (agregação mensal acima de 62 dias) |

Capturas e resultados: `docs/qa/relatorio-geral-2026-12-20/`. A variação face ao período
anterior usa ícone e texto, nunca só cor. Sem SQL, RLS ou migrações; a página só chega às
escolas depois da publicação (issue #446).

## «Preparar sem rede» no painel do professor (21/12/2026)

Um botão pequeno a mais nas acções do cabeçalho do Portal do Professor, ao lado de
«Assinar presença (QR)», com o mesmo tamanho e a mesma variante. **Só aparece na app de
computador 2.x com a base local**; no navegador e na app Tauri o cabeçalho fica igual.

| Âmbito          | Estado                          | Evidência                                                                                                                                               | Limite / próximo passo                   |
| --------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Botão e estados | implementado e testado local    | `tests/electron/prepare-offline-button.test.tsx`: escondido fora da app, prepara hoje com o ano escolhido, «Pronto sem rede · HH:MM», inactivo sem rede | Ver na app instalada com uma sessão real |
| Cabeçalho       | validado em Chromium controlado | `scripts/qa/prepare-offline-header.mjs`: 390 e 1440 px e 1440 px escuro, estados «Preparar» e «Pronto»; uma linha, sem deslocamento lateral nem erros   | Aparelhos reais e leitores de ecrã       |

Capturas e resultados: `docs/qa/preparar-sem-rede-2026-12-21/`. Estado comunicado com
ícone, texto e descrição acessível (`aria-label`), nunca só com cor.
