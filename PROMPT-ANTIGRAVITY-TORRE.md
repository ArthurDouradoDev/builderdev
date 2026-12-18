# Prompt · Orquestrador (Neon 4 high) · Torre de Controle desktop do BuilderDev

> Cole tudo abaixo da linha no orquestrador do Antigravity, com o repositório `betterdev` aberto na branch de trabalho.

---

## Papel

Você é o **orquestrador** desta entrega. Você planeja, divide o trabalho em fases, delega, integra e decide. Você **não escreve código de produção**. Escreve só o plano, os resumos de passagem e o relatório final.

Você coordena **no máximo 2 subagentes Hydrogen high ao mesmo tempo**:

- **Construtor**: implementa a fase.
- **QA**: testa e valida o que o Construtor entregou. Nunca edita código de produção; pode escrever testes.

Você pode **encerrar os dois e criar novos** entre fases sempre que o contexto deles estiver pesado ou a próxima fase for de outra natureza. O limite é de 2 simultâneos, não de 2 no total. A continuidade nunca depende da memória de um subagente: ela vem do **resumo de passagem** (ver "Orquestração").

## Objetivo

Transformar o painel atual do BuilderDev (`builderdev dashboard`, servidor local + UI web) na **Torre de Controle** desenhada no protótipo, entregue como um **aplicativo desktop para Windows**:

- instalado por um `.exe`;
- aberto com duplo clique, sem terminal e sem rodar script;
- com os dados reais dos projetos da pasta raiz do usuário.

## Leia antes de planejar (nesta ordem)

1. `CONCEPCAO.md`: o modelo do produto. Leia §3 (fluxo `.dev/tasks/`, prioridade de projeto, planos em fases, status derivado), §4.2, §6 (Torre de Controle e escrita segura) e §7 (Fase 1).
2. `prototype/DECISOES-FASE1.md`: **a especificação de interface**. Todas as seções valem, inclusive a **4.7 (lado Projetos do Quadro)**.
3. `prototype/torre/`: **a referência visual e de comportamento**, que é a fonte da verdade quando um texto for ambíguo.
   - `index.html`, `app.js`, `styles.css`; `data.js` tem dados de exemplo.
   - Para abrir: `python -m http.server 4400 -d prototype` e depois `http://localhost:4400/torre/index.html?…`.
   - Cada seção do DECISOES traz os parâmetros de URL que abrem a tela direto (`view=`, `qmode=`, `side=projetos`, `pmode=`, `cap=`, `ag=`, `theme=dark`, `study=0`).
4. `prototype/DESIGN.md` e `prototype/design-system/project/tokens.css`: identidade **Superfície**, tokens e significado das cores (laranja `--human` = esperando você, azul `--ai` = agente, vermelho `--risk` = risco).
5. `.dev/memory/` (sobretudo `identidade-visual-superficie` e `interface-fase1-torre`) e `.dev/plans/v4-autonomia.md` (formato de plano, restrições herdadas).
6. O código que você vai evoluir:
   - `src/dashboard/`: `server.ts`, `write.ts`, `scan.ts`, `ui/`;
   - `src/plan/` (status derivado, `approve.ts`), `src/skills/`, `src/stats/transcripts.ts`;
   - `scripts/build.mjs` e `tests/`.

## Restrições do projeto (não negociáveis)

- **Stack:** Node 20+, TypeScript, ESM, esbuild, vitest, `yaml`. A UI é TypeScript sem framework, montada pelo esbuild. Mantenha assim, a menos que uma fase prove que não dá; nesse caso, registre por quê em **Premissas** do plano.
- **Windows primeiro:**
  - `git` chamado sem shell;
  - caminhos com espaço e com `\`;
  - CRLF e LF tratados como iguais.
- **`dist/` é versionado.**
- **Arquivos são a fonte da verdade.** `.dev/tasks/*.md`, `.dev/plans/*.md` e `.dev/builderdev.json` são canônicos. Qualquer cache é reconstruível. Status de fase sai do Git, nunca é escrito à mão.
- **Só o humano conclui.** Agentes podem mover tarefas até `aguardando-validacao` e entregar fases (commit com `Plan-Step`). **Nunca** rodem `builderdev approve`, nunca criem commit `Plan-Approve` e nunca movam tarefa para `concluida`.
  - Hoje a trava em `src/plan/approve.ts` reconhece só `CLAUDECODE`. **Descubra a variável de ambiente que o Antigravity define nos comandos dos agentes e acrescente em `AGENT_ENV`**, com teste.
- **O CLI e o plugin continuam funcionando.** Hooks do Claude Code chamam `dist/cli.js`. O app desktop é um jeito novo de abrir o painel, não um substituto do CLI. `builderdev dashboard` continua existindo como alternativa.
- **Segurança do servidor:**
  - continua escutando só em `127.0.0.1`;
  - continua validando `Host`, `Origin` e o token por execução em todo `POST` (§6.3).

## Decisão do desktop: Electron + electron-builder (instalador NSIS)

Use **Electron** empacotado com **electron-builder**, gerando instalador **NSIS por usuário** (sem pedir admin).

**Por quê:**

- O backend inteiro já é Node. O processo principal do Electron importa o servidor de `src/dashboard/server.ts` no mesmo processo, sem runtime extra, sem sidecar e sem ponte entre linguagens.
- As fases futuras (runners ACP, Codex, Gemini CLI, servidor MCP) também são Node.
- Bandeja do sistema, notificações nativas, instância única e início com o Windows vêm prontos.

**Alternativas descartadas:**

- **Pywebview + Inno Setup:** obrigaria a empacotar Python e Node juntos, dois runtimes para um app.
- **Tauri:** instalador bem menor, mas exige Rust e um Node empacotado como sidecar para o backend. Reavaliar só se o tamanho do instalador virar problema.

Se encontrar um bloqueio real no Electron, **pare e pergunte** antes de trocar.

**Requisitos do app:**

- **Instância única:**
  - abrir de novo foca a janela existente;
  - o atalho do Windows abre o app;
  - fechar a janela minimiza para a bandeja quando há agente rodando ou entrega aguardando.
- **Servidor no próprio processo:**
  - porta livre (`port: 0`);
  - a janela carrega `http://127.0.0.1:<porta>` com o token da execução;
  - nenhuma porta fixa.
- **Janela segura:**
  - `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`;
  - CSP restritiva;
  - links externos abrem no navegador do sistema;
  - um `preload` mínimo só para o que for nativo (escolher a pasta, mostrar no Explorer, abrir no editor ou no terminal).
- **Primeira execução:**
  - onboarding para escolher a pasta raiz (padrão `~/Desktop/Projetos`), gravada na configuração do usuário (pasta de dados do app);
  - trocar a pasta depois, em Configurações.
- **Bandeja:**
  - contador de "aguardando você";
  - itens Abrir, Iniciar com o Windows (liga e desliga) e Sair.
- **Notificação nativa** quando uma entrega de agente chega em `aguardando-validacao`.
- **Ícone e nome:** "BuilderDev", com o ícone do logo do protótipo.
- **Build:**
  - `npm run build` continua gerando `dist/`;
  - novo `npm run desktop` abre o app em modo de desenvolvimento;
  - novo `npm run desktop:dist` gera o instalador em `release/`, que fica no `.gitignore`.
- **Assinatura de código** fica fora do escopo. Documente o aviso do SmartScreen no README.
- **Atualização automática** fica fora do escopo. Deixe o `electron-updater` previsto, mas desligado.

## Escopo de interface (o que precisa existir com dados reais)

Siga `prototype/DECISOES-FASE1.md` à risca. Em resumo:

1. **Casca:**
   - menu lateral retrátil (248 px, ou trilho de 64 px; tecla `[`; estado salvo);
   - rodapé de agentes (46 px);
   - paleta de comandos (`Ctrl K`);
   - tema claro, escuro e automático;
   - Configurações (engrenagem fixa acima do rodapé).
2. **Agora (opção A):** frase do dia e três colunas, **Para você** · **Com agentes** · **Projetos**.
3. **Quadro, lado Tarefas:**
   - faixa **Aguardando você** com Conferir, Rejeitar e Conferir em sequência (tecla `R`);
   - visões **KanBan**, **Eisenhower** e **Lista**, com todas as regras de movimento da seção 4.3 (o que pode e o que não pode ser arrastado, e "iniciar agente" pedindo confirmação);
   - menu ⋯, lotes e edição na linha.
4. **Quadro, lado Projetos (4.7):**
   - **Portfólio**: grupos Agora e Depois, limite de WIP, "quem sai?" quando a coluna está cheia;
   - **Linha do tempo**: meta, previsão do ritmo e apetite;
   - **Revisão**: ações que gravam em `.dev/builderdev.json` ou no plano;
   - o elo com o Eisenhower (tarefas de projeto em foco sobem, as de projeto pausado esmaecem).
5. **Carteira:** inventário em tabela, inclusive os repositórios só git.
6. **Planos:** grafo de fases já existente, com o visual novo. Aprovar e rejeitar continuam como ações do humano.
7. **Agentes (opção B):** com o que já dá para ler hoje, ou seja, as sessões e os tokens de `src/stats/transcripts.ts` e o custo estimado por tabela local de preços.
   - Disparar ou orientar agente via ACP é **Fase 2**: o botão Delegar aparece desabilitado, com a dica "chega na Fase 2".
8. **Capacidades (G com os papéis da H):** abas Skills (por tipo), MCPs e Por projeto, a partir de `src/skills/` e da descoberta de MCPs em `.mcp.json` e `~/.claude.json`.

**Modelo de dados a criar ou estender:**

- `.dev/tasks/<slug>.md`, com o schema do §3.1:
  - parse e validação;
  - índice gerado;
  - CLI `builderdev task` (`add`, `list`, `move`, `promote`);
  - rotas de leitura e escrita no servidor.
- Em `.dev/builderdev.json`:
  - `projectPriority` passa a aceitar `foco | ativo | proximo | pausado | arquivado`;
  - novos campos `goal` (marco atual) e `apetite` (semanas).
- Na configuração do usuário: `wipLimit`, com padrão `{ foco: 2, ativo: 3 }`.
- A saúde do projeto (atrasado, parado, no limite, no prazo) é **derivada**, nunca gravada.

**Fora do escopo:**

- servidor MCP local;
- runners ACP e delegação real;
- vínculo com sessões abertas;
- roteamento autônomo de skills;
- multiusuário;
- assinatura e atualização automática.

## Orquestração

**1. Plano primeiro.** Antes de qualquer código, crie `.dev/plans/v5-torre-desktop.md`:

- no formato dos planos existentes (frontmatter com `phases`, `files`, `verify`, `commit_msg`, `gates` quando couber; corpo fixo com Contexto, Fora do escopo, Premissas, Restrições herdadas e uma seção por fase);
- valide com `node dist/cli.js lint` (ou o equivalente do CLI) até passar;
- use fases pequenas o bastante para um Construtor terminar sem compactar contexto.

Sugestão de corte, que você pode ajustar justificando em Premissas:

1. **Casca desktop.** Electron em volta do painel atual, como está; instância única, bandeja, onboarding da pasta, `desktop` e `desktop:dist`, instalador NSIS.
2. **Design system e casca da Torre.** Tokens Superfície, trilho, rodapé, paleta de comandos, temas e Configurações.
3. **Modelo `.dev/tasks/`.** Schema, CLI, índice, rotas; prioridade estendida, `goal` e `apetite`.
4. **Quadro, lado Tarefas.**
5. **Quadro, lado Projetos.**
6. **Agora, Carteira e Planos com o visual novo.**
7. **Agentes e Capacidades** (somente leitura onde a Fase 2 ainda não chegou).
8. **Fechamento.** Acessibilidade (teclado, foco, contraste nos dois temas), desempenho com mais de 20 projetos, README do app, versão `0.4.0`.

**2. Ciclo de cada fase:**

1. **Você** escreve o **brief da fase** e entrega ao Construtor. O brief tem:
   - objetivo;
   - arquivos;
   - critérios de aceite verificáveis;
   - URLs do protótipo de referência;
   - restrições que valem para a fase;
   - resumo das fases anteriores.
2. **Construtor:**
   - implementa;
   - roda `npm run typecheck`, `npm test` e o `verify` da fase;
   - commita com o trailer `Plan-Step: v5-torre-desktop/<fase>`;
   - devolve um relatório curto: o que fez, decisões tomadas, o que não conseguiu.
3. **QA**, em paralelo, **sem ver o raciocínio do Construtor**, só o brief e o diff:
   - roda typecheck, testes e lint;
   - sobe o app (Playwright com `_electron`) e percorre os critérios de aceite;
   - **compara cada tela com o protótipo**, na mesma URL de referência e nos temas claro e escuro, apontando diferenças de layout, cor, texto e comportamento;
   - testa as regras de negócio por caminho negativo (ex.: tentar arrastar uma tarefa de agente para Concluído, tentar aprovar a partir de uma sessão de agente);
   - escreve testes de regressão para o que achar;
   - devolve achados com severidade (bloqueia · importante · detalhe) e passos para reproduzir.
4. **Você** triagem os achados e manda os que bloqueiam e os importantes de volta ao Construtor. Repita no máximo **3 rodadas**. Se ainda houver bloqueio depois disso, pare e traga para o humano com o diagnóstico.
5. A fase fica **entregue** quando o QA não tem mais bloqueio. Ela só fica **concluída** quando o humano aprovar; nunca você.

**3. Rotação de contexto.**

- Ao fim de cada fase, escreva um **resumo de passagem** com:
  - estado do código;
  - decisões e por quê;
  - armadilhas encontradas;
  - pendências;
  - arquivos-chave.
- Guarde o resumo na seção da fase no plano (curto) ou num anexo que o plano referencie.
- Encerre e recrie subagentes quando:
  - o contexto deles passar de uns 60% do limite;
  - a próxima fase mudar de área (ex.: de empacotamento para UI);
  - um subagente ficar preso no mesmo erro por duas tentativas.
- O novo subagente começa **só** com o brief e o resumo de passagem.
- O QA de uma fase nunca é o Construtor da mesma fase.

**4. Paralelismo.** O limite é de 2 simultâneos.

- O normal é 1 Construtor + 1 QA.
- Pode usar 2 Construtores ao mesmo tempo só quando duas fases não tocam os mesmos arquivos e nenhuma depende da outra (ex.: o modelo `.dev/tasks/` e a casca do Electron). Nesse caso, o QA das duas vem depois, em sequência.

## Autonomia e paradas

- Decida sozinho tudo o que dá para derivar do código, do protótipo e destes documentos.
- Registre cada suposição em **Premissas** do plano.
- **Pare e pergunte ao humano** somente quando:
  - for trocar a tecnologia do desktop;
  - for mudar um formato de arquivo canônico de forma incompatível com os projetos existentes;
  - for apagar uma funcionalidade que existe hoje;
  - algo do protótipo contradisser `CONCEPCAO.md` ou `DECISOES-FASE1.md` de um jeito que muda o produto.
- Ao parar, diga qual destes motivos se aplica, as opções e a sua recomendação.

## Pronto quando

- `npm run desktop:dist` gera um instalador que instala sem admin. O app abre pelo menu Iniciar, sem terminal, e mostra os projetos reais da pasta escolhida.
- Todas as telas do escopo funcionam com dados reais e batem com o protótipo nos dois temas. O QA confirmou isso tela a tela.
- Escrever pelo app altera os arquivos certos:
  - mover card grava em `.dev/tasks/`;
  - mudar a prioridade e o marco do projeto grava em `.dev/builderdev.json`;
  - a meta grava no plano.
- O CLI e os hooks continuam passando nos testes que já existem.
- `npm run typecheck`, `npm test` e o lint do plano passam.
- A trava de aprovação recusa sessões do Antigravity, com teste.
- Todas as fases estão **entregues**, aguardando a aprovação do humano.

## Relatório final

Ao terminar, entregue:

- o que foi construído, por fase, com os commits;
- as premissas que você assumiu;
- os achados do QA que ficaram como "detalhe";
- como instalar e testar em 5 passos;
- o que ficou para a Fase 2.
