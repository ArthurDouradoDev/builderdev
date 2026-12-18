# Relatório consolidado · `v5-torre-desktop` (f6 a f8)

**Data** 05/12/2026  
**Branch** `feat/v5-torre-desktop`  
**Plano** [`.dev/plans/v5-torre-desktop.md`](.dev/plans/v5-torre-desktop.md)  
**Estado** f6, f7 e f8 entregues após QA independente e aguardando validação humana. A integral em série passou. A execução integral com arquivos em paralelo segue pendente pelo critério original de aprovação do comando.

Os commits desta execução preservaram os arquivos preexistentes do humano e o histórico da branch segue sem novas aprovações.

## 1. O que foi construído por fase

### f6 · Agora, Carteira, Planos e Memória

- `0fd597c` · Agora em três colunas com dados locais, Carteira em tabela com atalhos nativos, grafo de fases, leitor de Memória e reconhecimento de `CODEX_THREAD_ID` na trava humana. Inclui o resumo de passagem da f5.
- `9a838fb` · Correções de atualização da Memória e de paridade estrutural na Carteira e no Plano. Regressões independentes para WIP, meta, fronteira de leitura e atualização.
- `859d961` · Contenção de escritas do painel com verificação de caminhos reais, incluindo junctions. Worktrees com metadados Git dentro da raiz continuam operacionais.

O QA encerrou a fase com zero bloqueios e zero importantes. A suíte integral teve **835 aprovados e 1 pulado, em 75 arquivos**. Passaram typecheck, build, lint e as verificações Electron nos dois temas. A suíte confirmou recusa de aprovação e rejeição em ambiente com `CODEX_THREAD_ID`. O resumo f6 foi incorporado ao plano no commit inicial da f7.

### f7 · Agentes e Capacidades

- `92ab0b1` · Histórico de sessões e custos estimados por projeto e modelo, preços locais editáveis, MCPs em leitura com divulgação limitada a metadados e catálogo de skills com tipo, ativação e promoção.
- `8f125bd` · Corrige a identidade entre projetos, adiciona abas de projeto e menu de ações, e incorpora a confirmação de promoção e as regressões de segurança.
- `e8882ea` · Deduplica skills compartilhadas no inventário, preserva a edição no projeto escolhido e estabiliza as chaves gravadas para cada instalação.
- `59f1030` e `0dc4e50` · Preserva a desativação quando uma chave legada passa a identificar instalações homônimas. Expõe o conflito e permite associar tipo e desativação por decisão explícita no projeto. Inclui regressões de persistência e confirmação no Electron.

A última suíte integral do Construtor teve **858 aprovados e 1 pulado, em 88 arquivos**. Após o ajuste final de tipagem, o QA confirmou typecheck, lint e oito testes Electron isolados, incluindo promoção, cancelamento e as regressões de identidade. A fixture independente de segurança confirmou que o segredo fictício dos arquivos MCP de usuário e de projeto ficou ausente das respostas da API, do DOM e dos logs observados. Os arquivos de configuração da fixture permaneceram idênticos.

Na terceira rodada, o QA reproduziu a reativação de uma instalação desativada por chave legada após a entrada de uma homônima. A rodada adicional autorizada resolveu o caso e terminou sem bloqueios ou achados importantes. As duas rotas de resolução devolveram 403 com token ausente ou origem inválida. [Regressão do QA](tests/dashboard/f7-qa-legacy-ambiguity.test.ts)

### f8 · Fechamento

- `3af637d` · Fecha os 17 detalhes herdados, introduz contenção e retorno de foco, remove estilos inline nos overlays, protege remetente e janela nos IPCs, adiciona cache de varredura e históricos, benchmark, E2E, README e versão 0.4.0. Inclui o resumo de passagem da f7.
- `26ba2de` · Dá ao título do cartão Kanban um botão nativo preservando arraste e clique no cartão.
- `2758491` · Corrige o recorte do anel de foco do Kanban nos dois temas, inclusive com título truncado. Integra regressões com foco, contraste, dados de fixture, arraste e recusas de segurança.

O instalador `release/BuilderDev-Setup-0.4.0.exe` foi reconstruído após a correção do foco. O pacote inclui o manifesto rastreado e exclui o `marketplace.json` pessoal. SHA-256 `32c192a28df126bea06f9cb40182f72abb6d34ace5d67b158a9a9033a2230226`. O QA instalou em conta padrão, abriu a janela visível pelo atalho real do menu Iniciar e confirmou leitura de 20 projetos reais com configuração isolada. O teste anterior do Construtor observou até 84 s na primeira varredura dessa raiz. A instalação de teste foi removida e o instalador permanece em `release/`.

### Verificação de código e E2E

Passaram typecheck, build, lint, geração do instalador e os seis E2E permanentes. Foram geradas 68 capturas para comparar 17 rotas nos dois temas. O QA examinou todos os pares em ambos os temas e ampliou os casos de interesse. A comparação de estados preenchidos teve o alcance dos dados das fixtures.

### Suíte integral no Windows

`npx vitest run --maxWorkers=2 --no-file-parallelism` passou em 97 arquivos, com 876 testes aprovados e um pulado. A integral paralela do QA teve 873 aprovados, três falhas e um pulado. Os três arquivos passaram isoladamente. O timeout do Portfólio também ocorreu numa tentativa isolada antes de passar na segunda. O QA confirmou ambas as escritas HTTP e os estados em disco e API durante esse timeout.

A última tentativa com o comando original `npx vitest run --maxWorkers=2` teve 872 aprovados, quatro falhas e um pulado. Os pontos foram o clique em Commitar no teste de Carteira/Plano, a espera do cartão após a troca de WIP, a digitação na captura da Torre e o caso do hook sem o CLI no PATH. A causa da instabilidade ficou em aberto. O QA liberou a f8 com a integral em série documentada e a condição paralela expressamente pendente.

### Benchmark de 25 projetos

No commit final, o benchmark do QA mediu 14,41 s a frio, 6,22 s com cache e 6,75 s após alteração. A execução em série mediu 15,35 s, 6,60 s e 6,32 s, respectivamente. Os testes conferem reutilização do cache e invalidação após mudanças.

## 2. Premissas novas

1. `CODEX_THREAD_ID` identifica o shell de ferramentas do Codex Desktop neste Windows. A f6 acrescentou a variável a `AGENT_ENV` e comprovou a recusa das ações humanas numa fixture. A premissa está no plano.
2. As novas leituras protegidas usam token e fila serial. O servidor valida a origem quando o cliente a envia em GET. A contenção de escrita usa a raiz escolhida e os caminhos reais antes da operação.
3. O custo é estimado com tarifas públicas padrão da Claude API por milhão de tokens. A tabela local é editável. Cache ausente contribui zero. Criação sem duração indicada usa cinco minutos. Um registro que discrimina criação de cache de uma hora fica com custo indisponível sem essa tarifa. [Tabela oficial da Claude API](https://platform.claude.com/docs/en/about-claude/pricing)
4. O peso de ferramentas MCP é estimado a partir dos metadados locais quando disponíveis. A abertura de sessão usa o histórico local. Sessões sem dados suficientes exibem a lacuna na interface.
5. Cada instalação de skill tem uma chave estável. Um registro legado ambíguo mantém a desativação até que o usuário confirme a associação. Tipo e desativação são associados separadamente em seus arquivos, preservando as classificações próprias.
6. O hook de commit usa a primeira linha `Auditoria:`. Os commits de correção incluem todos os portões numa linha e passaram pelo validador. O primeiro commit da f6 ignorou os hooks e sua mensagem individual não passa no validador atual. O histórico foi preservado.
7. A varredura guarda leituras caras em cache de memória por fontes e mantém Git dirty e dados derivados do tempo atualizados. O timeout da varredura foi ampliado para a pasta real observada, mantendo cancelamento ao substituir a solicitação.

## 3. Os 17 detalhes do QA da f1 à f5

Os 17 itens foram tratados em `3af637d`. A coluna de verificação registra o alcance da primeira rodada de QA da f8.

| Nº | Detalhe | Estado |
|---:|---|---|
| 1 | Exigir letra de drive em `validateTargetPath` no Windows | Resolvido em `3af637d`, regressão Windows passou |
| 2 | Conferir `event.senderFrame?.url` nos handlers IPC | Resolvido em `3af637d`, inspeção de emissor, frame e origem e smoke com IPC legítimo |
| 3 | Definir `color-scheme` por tema | Resolvido em `3af637d`, CSS e smoke nos dois temas |
| 4 | Evitar POST duplicado no WIP ao clicar Aplicar | Resolvido em `3af637d`, E2E observou um POST |
| 5 | Manter a ação da pasta raiz legível em paleta com caminho longo | Resolvido em `3af637d`, quebra de linha e título completo conferidos na implementação |
| 6 | Preservar valor inválido após 422 e corrigir o título no acesso direto a Configurações | Resolvido em `3af637d`, E2E do 422 e regressão de acesso direto |
| 7 | Usar `US$` com espaçamento no rodapé | Resolvido em `3af637d`, conferido em captura |
| 8 | Distinguir meta futura sem histórico de projeto sem meta | Resolvido em `3af637d`, estado derivado próprio |
| 9 | Recusar data ISO de calendário inexistente | Resolvido em `3af637d`, casos de data impossível e fuso válido passaram |
| 10 | Validar módulo `..` e preservar título terminado em ` #` na promoção | Resolvido em `3af637d`, testes de regressão passaram |
| 11 | Restringir `isTaskPath` a `.dev/tasks` e rever os campos de arquivamento e descarte do lote | Resolvido em `3af637d`, leitura aceita o corpo anterior e o campo `patch` |
| 12 | Rotular Q4 como “Descartar ou adiar” | Resolvido em `3af637d`, rótulo conferido no código |
| 13 | Atualizar a varredura ao promover pelo menu do card | Resolvido em `3af637d`, callbacks de atualização de tarefas e de projetos conferidos no código |
| 14 | Pluralizar “vaga” em Foco | Resolvido em `3af637d`, captura confirmou “2 vagas” |
| 15 | Usar “Filtrar projetos ou planos” em Quadro / Projetos | Resolvido em `3af637d`, conferido em captura |
| 16 | Reforçar contraste da mini-barra da legenda do Portfólio | Resolvido em `3af637d`, token mais forte e conferência visual nos dois temas |
| 17 | Exibir breadcrumb “Quadro / Projetos” | Resolvido em `3af637d`, conferido nos dois temas |

## 4. Novos achados do QA

- **Polimento · f6 e f7.** A f8 encurtou as buscas da Carteira e de Skills. Para instalação com tipo próprio, o catálogo informa a situação legada sem oferecer a associação que retornava 409.
- **Limitação de teste · f6.** A fixture de link simbólico de arquivo foi pulada por `EPERM` neste Windows. Os caminhos cobertos por junctions de diretório passaram.
- **Detalhe · f7.** Há diferenças de acabamento e densidade na comparação visual. Custos usa tabela plana de projeto e modelo e segue sem o agrupamento expansível e o filtro de período da referência. Importar e Nova skill orientam instalação manual. A comparação usou os mesmos arquivos e parâmetros do protótipo em portas locais alternativas quando a 4400 parou de responder.
- **Corrigido · f8.** A abertura de tarefa no Kanban passou a ser um botão. O contorno de teclado ficou interno ao título para permanecer inteiro. QA confirmou anel neutro, Enter, Espaço, volta do foco e arraste real. O contorno mediu 7,07:1 no claro e 7,42:1 no escuro. As verificações de contraste cobrem controles nas vistas base e amostras com dados. Texto geral, gráficos, estados e comparações de dados preenchidos tiveram inspeção amostral.
- **Operação · f8.** Uma raiz real exigiu até 84 s para aparecer no cold start. A espera da varredura agora tem limite de 180 s e é cancelada ao substituir a solicitação. O onboarding obrigatório mantém o foco contido até escolher a raiz e preserva o comportamento do Escape nesse estado.
- **Suíte.** Houve intermitência em testes Electron de transição de tema e espera de elementos nas rodadas intermediárias. As asserções funcionais foram mantidas. O lint global apresenta 16 avisos históricos de sugestões de portões. O lint do plano v5 retornou zero erros e zero avisos.

## 5. Como instalar e testar em cinco passos

1. Execute [BuilderDev-Setup-0.4.0.exe](release/BuilderDev-Setup-0.4.0.exe) no Windows com seu usuário normal. O pacote é local e sem assinatura. Se o Windows SmartScreen mostrar um aviso, confira a origem e o SHA-256 indicado acima.
2. Abra **BuilderDev** pelo menu Iniciar e selecione a pasta raiz no primeiro acesso. Confira os projetos em **Carteira** e alterne os temas em **Configurações**.
3. No repositório, rode `npm run typecheck`, `npm run build` e `node dist/cli.js lint`. Para abrir o build de desenvolvimento, use `npm run desktop`.
4. Rode `npx vitest run --maxWorkers=2`. Para validar os mesmos arquivos em série no Windows, acrescente `--no-file-parallelism`. A suíte ponta a ponta dedicada usa `npx vitest run tests/e2e --maxWorkers=1`.
5. Para reproduzir o pacote NSIS, rode `npm run desktop:dist`. Verifique a saída em `release/BuilderDev-Setup-0.4.0.exe`. A aprovação humana fica separada após a validação.

## 6. O que fica para a Fase 2

- Servidor MCP local do BuilderDev.
- Runners ACP e delegação real.
- Vínculo com sessões abertas, orientação e retomada remota pelo painel.
- Roteamento autônomo de skills.
- Assinatura do instalador e atualização automática.

