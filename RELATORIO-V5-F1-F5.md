# Relatório Consolidado · `v5-torre-desktop` (Fases f1 a f5)

**Data:** 03/12/2026  
**Branch:** `feat/v5-torre-desktop` (baseada em `feat/v4-autonomia`, commit `7dd1f42`)  
**Plano canônico:** [`.dev/plans/v5-torre-desktop.md`](.dev/plans/v5-torre-desktop.md) (`0 erros, 0 avisos` no `builderdev lint`)  
**Estado atual:** Fases **f1 a f5 entregues** (validadas por QA independente com **0 bloqueios** e **0 pendências importantes**) e aguardando aprovação humana. Execução pausada antes da **f6** conforme solicitado.

> Nenhuma fase foi aprovada por agentes (`Plan-Approve` ausente no histórico; todas as fases terminaram com `Plan-Step: v5-torre-desktop/fN`). As alterações pré-existentes no working tree (`CONCEPCAO.md`, `.dev/plans/v4-autonomia.md` e arquivos untracked) foram preservadas intocadas.

---

## 1. O que foi construído, por fase

### `f1` · Casca desktop (Electron + NSIS) e trava Antigravity
- **Commits:**
  - `d4552c0` — `feat: casca desktop Electron com instalador NSIS e trava Antigravity` (`Plan-Step: v5-torre-desktop/f1`)
  - `0c1d7ab` — `test: regressão f1 e resumo de passagem`
- **Entregas:**
  - **Trava humana ampliada para Antigravity:** `ANTIGRAVITY_AGENT` adicionado a `AGENT_ENV` em `src/plan/approve.ts` (ao lado de `CLAUDECODE`), com testes unitários, de CLI (`approve`, `reject`, `record --approve`) e de rotas HTTP (403).
  - **Lint global zerado:** encurtado `summary` de `.dev/memory/interface-fase1-torre.md` para ≤ 120 caracteres (`node dist/cli.js lint` → `0 erros`).
  - **Configuração global do usuário:** `src/user-config.ts` com leitura/gravação atômica em `BUILDERDEV_CONFIG_DIR` > `configDir` (`app.getPath('userData')`) > `~/.builderdev/config.json` (`rootDir`, `onboardingDone`, `theme`, `railCollapsed`, `wipLimit`, `editor`, `terminal`, `openAtLogin`).
  - **Rotas de configuração e troca dinâmica de raiz:** `setRoot()` em `src/dashboard/server.ts`, `GET /api/config` e `POST /api/config` sob proteção `127.0.0.1` + `Host` + `Origin` + `x-builderdev-token`.
  - **Aplicativo Electron seguro (`src/desktop/`):**
    - `main.ts`: instância única (`requestSingleInstanceLock`), servidor HTTP embutido no mesmo processo (`port: 0`), `BrowserWindow` com `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, bloqueio de navegação externa (`setWindowOpenHandler`/`will-navigate` abrindo apenas `http:`/`https:` no navegador padrão), polling de 30 s com `Notification` nativa do Windows ao detectar novas entregas, e minimização para a bandeja ao fechar quando há entregas pendentes.
    - `preload.ts` e `launch.ts`: ponte mínima `window.builderdevDesktop` (`pickFolder`, `showInExplorer`, `openInEditor`, `openInTerminal`, `getAppInfo`, `setAutoLaunch`) resolvendo executáveis `.exe` reais sem shell (`shell: false`).
    - `tray.ts`: ícone na bandeja com contador `"aguardando você"`, `Abrir`, `Iniciar com o Windows` e `Sair`.
    - `updater.ts`: estrutura prevista para `electron-updater` desligada.
  - **Ícones e empacotamento NSIS:** `assets/icons/` (`icon.svg`, `icon.png`, `tray.png`, `icon.ico` multi-resolução derivado do logo do protótipo), `scripts/build.mjs` gerando `dist/cli.js`, `dist/ui/*`, `dist/desktop/main.cjs` e `dist/desktop/preload.cjs`, `electron-builder.yml` (NSIS por usuário, `perMachine: false`, sem admin), `release/` no `.gitignore` e instalador `release/BuilderDev-Setup-0.2.0.exe` validado.
- **Testes adicionados:** `tests/desktop/user-config.test.ts`, `tests/desktop/config-api.test.ts`, `tests/desktop/electron.test.ts`, `tests/desktop/regressions.test.ts`, `tests/plan/antigravity-cli.test.ts`.

---

### `f2` · Design system Superfície e casca da Torre
- **Commits:**
  - `776821e` — `feat: design system Superfície, trilho retrátil, rodapé, paleta e configurações` (`Plan-Step: v5-torre-desktop/f2`)
  - `f8f998a` — `fix: corrige rota de projeto, tooltips do trilho, race de onboarding e responsivo 960px` (`Plan-Step: v5-torre-desktop/f2`)
- **Entregas:**
  - **Tokens e CSS Superfície (`src/dashboard/ui/styles.css`, `index.html`):** 63/63 tokens idênticos a `prototype/design-system/project/tokens.css` nos temas claro e escuro (`--human: #cf430c`, `--ai: #2f74bd`, `--risk: #c8321f`), anel de foco neutro, sem fontes externas nem `style="..."` inline (100% CSP `'self'`).
  - **Casca completa (`shell.ts`, `shell-model.ts`, `icons.ts`, `router.ts`, `main.ts`):**
    - Menu lateral retrátil (`248 px` ↔ trilho `64 px`, tecla `[`, estado salvo em `localStorage['bd.rail']` e `/api/config`), sem item `"Para você"`, botão `Configurações` com engrenagem fixo acima do rodapé, tooltips `#rail-tip` posicionados sem corte.
    - Rodapé de agentes (`46 px`) contínuo em toda a largura quando recolhido, exibindo `"Nenhum agente rodando"`, `+ Delegar` desabilitado com dica `"chega na Fase 2"` e estado git/MCP.
    - Barra superior com breadcrumb dinâmico, `+ Capturar (N)`, busca/paleta (`Ctrl K`) e popover de Atividade (`Para você | Tudo`).
  - **Paleta, Onboarding, Overlays e Configurações (`palette.ts`, `onboarding.ts`, `overlays.ts`, `config-page.ts`):**
    - Paleta `Ctrl K` com atalhos globais seguros fora de inputs e bloqueados sob modais/onboarding.
    - Onboarding de primeira abertura escolhendo pasta raiz (`~/Desktop/Projetos` padrão) com proteção `scanGen` contra race conditions.
    - Configurações responsivas a partir de `960×620` (`Geral` com seletor de pasta nativo, tema Claro/Escuro/Sistema, limites de WIP, editor e terminal; `Runners e Custos`; `Atalhos`; `MCP local e Prioridade`; `Fluxo e verificação`).
- **Testes adicionados:** `tests/dashboard/shell.test.ts`, `tests/dashboard/torre-ui.test.ts`, `tests/dashboard/torre-regressions.test.ts`.

---

### `f3` · Modelo `.dev/tasks/`, CLI e metadados de projeto
- **Commits:**
  - `ce7eb69` — `feat: fluxo .dev/tasks/, CLI task, metadados de projeto e rotas seguras` (`Plan-Step: v5-torre-desktop/f3`)
  - `a39bcf1` — `fix: validações 422 em tarefas/promoção e guarda HTTP de conclusão` (`Plan-Step: v5-torre-desktop/f3`)
- **Entregas:**
  - **Fluxo `.dev/tasks/<slug>.md` (`src/tasks/schema.ts`, `store.ts`, `index.ts`):** parse e validação estrita conforme `CONCEPCAO.md` §3.1 (mais `order` e `rejectionReason`), preservação de CRLF/LF e comentários YAML, geração determinística de `.dev/tasks/index.md` (gitignored e integrado a `init` e `reindex`), e promoção `promoteTask` gerando `.dev/plans/<id>.md` válido no `lint` com `from_task`.
  - **Regras de negócio e guarda humana:** `validateTaskMove` bloqueia `concluida`/`descartada` em sessões de agente (`assertHuman`), impede salto direto `agente + em-andamento → concluida`, impede entrada/saída manual em `aguardando-validacao` pelo quadro e exige `motivo` na rejeição. `src/hooks/guard.ts` ampliado para negar também `builderdev task move ... --status concluida|descartada` e chamadas HTTP via shell em `/tasks/.../review`, `/tasks/batch` (archive/discard/concluida) e `/tasks/<id>` (concluida/descartada).
  - **CLI `builderdev task` (`src/cli.ts`):** subcomandos `add`, `list`, `move` e `promote`.
  - **Metadados de projeto e saúde derivada (`src/project-meta.ts`, `src/sync.ts`, `src/dashboard/portfolio.ts`):** `projectPriority` (`foco | ativo | proximo | pausado | arquivado`), `goal`, `apetite` e `startedAt` em `.dev/builderdev.json` **preservados** pelo `builderdev sync`; cálculo derivado puro de `health` e `appetite` (nunca gravados em disco).
  - **Rotas HTTP seguras (`src/dashboard/server.ts`, `write.ts`, `src/desktop/main.ts`):** `GET /api/tasks`, `GET /api/projects/<p>/tasks`, `POST /api/projects/<p>/tasks`, `POST /api/projects/<p>/tasks/<id>`, `.../review`, `.../promote`, `.../batch` e `POST /api/projects/<p>/meta`, com `onWrite` atualizando imediatamente a bandeja do Electron (incluindo tarefas em `aguardando-validacao`).
- **Testes adicionados:** `tests/tasks/schema-store.test.ts`, `tests/tasks/cli.test.ts`, `tests/tasks/regressions-f3.test.ts`, `tests/dashboard/tasks-routes.test.ts`, além de extensões em `tests/sync/sync.test.ts`, `tests/hooks/guard.test.ts` e `tests/dashboard/write.test.ts`.

---

### `f4` · Quadro, lado Tarefas
- **Commits:**
  - `3ff68bd` — `feat: Quadro lado Tarefas com Aguardando você, KanBan, Eisenhower e Lista` (`Plan-Step: v5-torre-desktop/f4`)
  - `ed9bb57` — `fix: reordenação ao fim da coluna no KanBan e reversão de select inline na Lista` (`Plan-Step: v5-torre-desktop/f4`)
- **Entregas:**
  - **Estrutura comum e faixa "Aguardando você" (`src/dashboard/ui/quadro-tasks.ts`, `quadro-model.ts`):** seletor `Tarefas | Projetos`, seletor `KanBan | Eisenhower | Lista`, filtros por projeto, quadrante (`Todos`, `Q1`–`Q4`) e busca (`/`). Faixa fixa **Aguardando você** no topo das 3 visões com **Conferir**, **Rejeitar** (motivo obrigatório) e **Conferir em sequência (`R`)**; bloqueia soltar cards arrastados.
  - **KanBan (`qmode=raias`):** raias `Você` e `Agentes` × colunas `Ideia`, `A fazer` (`pronto`), `Em andamento` e `Concluído`. Drag & drop entre colunas grava `status`/`owner` em `.dev/tasks/<slug>.md`; drag dentro da coluna (inclusive soltando ao final da célula) grava `order`; regras da §4.3 aplicadas (bloqueio de agente em andamento → Concluído; confirmação antes de mover tarefa de agente para Em andamento, com aviso de que execução automática ACP chega na Fase 2); botões rápidos no hover e menu `⋯`.
  - **Eisenhower (`qmode=eis`):** 4 quadrantes excluindo concluídas/descartadas/aguardando, drag alterando `urgency`/`importance`, lotes reais Q2 (`Planejar`), Q3 (`Delegar N ao agente`) e Q4 (`Arquivar N`), e elo com prioridade de projeto (`foco` sobe, `pausado` desce esmaecido).
  - **Lista (`qmode=lista`):** agrupada por etapa, cabeçalhos ordenáveis, sem drag, checkboxes + barra de ações em lote, e edição inline de `Dono` e `Quad.` com reversão em cancelamento/erro.
  - **Captura rápida (`capture-modal.ts`) e Gavetas (`task-drawer.ts`):** modal `N` (`Ctrl+Enter` grava `.dev/tasks/<slug>.md`), gaveta de edição/promoção para plano, revisão em sequência (`R`) e busca de tarefas reais na paleta `Ctrl K`.
- **Testes adicionados:** `tests/dashboard/quadro-tasks.test.ts`, `tests/dashboard/quadro-tasks-qa.test.ts`.

---

### `f5` · Quadro, lado Projetos (§4.7)
- **Commits:**
  - `5f71e8f` — `feat: Quadro lado Projetos com Portfólio, Linha do tempo, Revisão e elo` (`Plan-Step: v5-torre-desktop/f5`)
  - `c319fa3` — `fix: colisão .later no Portfólio, limpeza de busca, atraso sem forecast e write.test` (`Plan-Step: v5-torre-desktop/f5`)
- **Entregas:**
  - **Portfólio (`pmode=port`, `src/dashboard/ui/quadro-projects.ts`, `projects-model.ts`):** colunas `Foco`, `Ativo`, `Próximo`, `Pausado` agrupadas em **Agora** e **Depois** (tom rebaixado de ponta a ponta sem cantos arredondados). Limite de WIP vindo de `wipLimit` (`{ foco: 2, ativo: 3 }`). Arrastar ou mover para coluna cheia abre **"quem sai?"** (grava troca de ambos em `.dev/builderdev.json`) com opção **"Entrar mesmo assim"** (destaca excesso em `--risk`). Cards com marco (`goal`), saúde derivada, plano/fase atual, barra de apetite e contadores de tarefas; clique abre Tarefas filtrado pelo projeto (limpando `#q-search`).
  - **Linha do tempo (`pmode=tempo`):** renderizada em `<svg>` sem inline styles (CSP `'self'`), com barra até previsão do ritmo (ou `hoje` quando atrasado sem `forecast`), marcador `◆` meta, `┊` fim do apetite e faixa vermelha de estouro.
  - **Revisão semanal (`pmode=rev`):** projetos que pedem decisão em ordem de gravidade (1..6), com ações reais gravando em `.dev/builderdev.json` (`Apostar +1 semana`, `Pausar`, `Novo marco`, `Arquivar`, `Pôr em Próximo`, `Ativar`) ou abrindo o plano (`Cortar escopo`).
  - **Elo ao vivo e robustez:** `invalidateScan()` no `server.ts` após escritas 2xx para evitar leitura stale em trocas consecutivas; mudança de prioridade no lado Projetos atualiza imediatamente a ordenação/esmaecimento no Eisenhower e KanBan.
- **Testes adicionados:** `tests/dashboard/quadro-projects.test.ts`, `tests/dashboard/quadro-projects-qa.test.ts`.

---

## 2. Premissas assumidas

1. Branch `feat/v5-torre-desktop` criada a partir de `feat/v4-autonomia` sem tocar nos arquivos sujos/untracked pré-existentes do usuário.
2. Identidade visual oficial é **Superfície** (`prototype/design-system/project/tokens.css`, `prototype/torre/`, `prototype/DECISOES-FASE1.md`, `prototype/DESIGN.md` §8).
3. Variável de ambiente de agente do Antigravity medida no shell: `ANTIGRAVITY_AGENT=1`.
4. CSP estrita `'self'` mantida sem fontes externas (Google Fonts) e sem atributos `style="..."` inline; fontes usam pilha local `"Hanken Grotesk", "Segoe UI", system-ui, sans-serif` e `"JetBrains Mono", "Cascadia Mono", ui-monospace, monospace`.
5. `projectPriority` ausente em `.dev/builderdev.json` equivale a `'ativo'`; `builderdev sync` preserva `projectPriority`, `goal`, `apetite` e `startedAt`.
6. Ordem manual de cards em uma coluna do KanBan é salva em campo opcional `order` (inteiro) no frontmatter de `.dev/tasks/<slug>.md`.
7. Configuração global do usuário fica em `app.getPath('userData')/config.json` no Electron (`~/.builderdev/config.json` no CLI), com override por `BUILDERDEV_CONFIG_DIR` para testes.
8. Ações exclusivas da Fase 2 (runner ACP real, `+ Delegar`) ficam desabilitadas com dica `"chega na Fase 2"`.
9. `electron-updater` previsto e desligado (`publish: null`); assinatura de código fora do escopo.

---

## 3. Achados do QA registrados como `detalhe` (f1 a f5)

Estes itens não bloqueiam as fases e ficam documentados para polimento opcional na `f8` ou depois:

- **f1:**
  1. `validateTargetPath` (`src/desktop/launch.ts`) aceita caminhos UNC/relativos à raiz do drive no `win32` (desejável exigir letra de drive `^[A-Za-z]:[\\/]`).
  2. Handlers `ipcMain.handle` (`src/desktop/main.ts`) dependem do guard de navegação + CSP `'self'`, sem checagem redundante de `event.senderFrame?.url`.
  *(Nota: o detalhe de atualização imediata da bandeja após escrita foi resolvido já na f3 com `onWrite`.)*
- **f2:**
  3. `[data-theme="dark"]` / `[data-theme="light"]` em `styles.css` ainda não definem `color-scheme: dark` / `light` (barras de rolagem e checkboxes nativos ficam claros quando o Windows está no claro e o app no escuro).
  4. Em `config-page.ts`, editar `#cfg-wip-foco`/`#cfg-wip-ativo` e clicar diretamente em `Aplicar` dispara `change` + `click` (2 `POST /api/config`).
  5. Na paleta `Ctrl K`, `rootDir` muito longo quebra o rótulo `Abrir pasta raiz no Explorer` em 2 linhas.
  6. Em `config-page.ts`, erro 422 em `#cfg-root` restaura o caminho anterior antes de o usuário corrigir; acesso direto a `#/config` antes do 1º scan mostra `"Projeto"` sem o nome.
  7. Rodapé exibe `hoje $0,00` em vez de `hoje US$ 0,00`.
- **f3:**
  8. `deriveProjectHealth` classifica plano com `target` futuro e `< 3` fases (`sem-historico`) como `'semmeta'` (`"Sem meta"`).
  9. `isValidTaskUpdated` aceita data ISO de calendário inexistente (ex.: `2026-02-30T12:00:00Z`) por rollover de `Date.parse`.
  10. `promoteTask` com `module: '..'` gera `src/../` e título terminado em ` #` sofre strip de `#` no parser de títulos.
  11. `isTaskPath` casa `<qualquer-pasta>/tasks/*.md` no `lint <caminho>`; `batch` lê `archive`/`discard` na raiz do JSON, não em `body.patch`.
- **f4:**
  12. Título de Q4 no Eisenhower exibe `Reavaliar` (no protótipo é `Descartar ou adiar`).
  13. Promover tarefa pelo menu `⋯` do card chama `refreshTasks(false)` (não atualiza `state.scan` imediatamente).
- **f5:**
  14. Pluralização em `#p-sum`: `"2 vaga em foco"` quando há 2+ vagas livres em Foco.
  15. Placeholder `"Filtrar projetos, planos ou marcos"` trunca na largura padrão do input (`"Filtrar projetos ou planos"` no protótipo).
  16. Mini-barra `.ap.mini .bar` na legenda do Portfólio com preenchimento discreto.
  17. Breadcrumb do topo mostra `Quadro` em vez de `Quadro / Projetos`.

---

## 4. Como testar o estado atual (até f5)

1. **Verificar build e lint:**
   ```powershell
   npm run typecheck
   npm run build
   node dist/cli.js lint
   ```
2. **Rodar testes (com `--maxWorkers=2` para evitar contenção MSYS2 no Windows):**
   ```powershell
   npx vitest run --maxWorkers=2
   ```
3. **Abrir o app desktop em modo de desenvolvimento:**
   ```powershell
   npm run desktop
   ```
   No primeiro acesso, escolha `~/Desktop/Projetos` no onboarding. Teste o trilho (`[`), paleta (`Ctrl K`), tema em Configurações, captura rápida (`N`), **Quadro › Tarefas** (KanBan, Eisenhower, Lista, Aguardando você + `R`) e **Quadro › Projetos** (Portfólio com WIP/"quem sai?", Linha do tempo e Revisão).
4. **Gerar o instalador NSIS (sem admin):**
   ```powershell
   npm run desktop:dist
   ```
   O instalador é gerado em `release/BuilderDev-Setup-0.2.0.exe` (versão sobe para `0.4.0` na `f8`).
5. **Aprovar as fases entregues (somente no seu terminal humano, fora de sessões de agente):**
   ```powershell
   node dist/cli.js status v5-torre-desktop
   node dist/cli.js approve v5-torre-desktop --all
   ```

---

## 5. Próximos passos ao retomar

### Fases restantes da Fase 1 (`v5-torre-desktop`)
- **`f6` · Agora, Carteira, Planos e Memória com o visual novo:** `GET /api/memory`, tela **Agora** (opção A, 3 colunas), **Carteira** (tabela + repositórios só git + atalhos nativos Explorer/Editor/Terminal), **Planos** (grafo DAG por profundidade em Superfície, curvas SVG, aprovação humana e edição de meta) e **Memória e erros**.
- **`f7` · Agentes e Capacidades somente leitura:** extensão de `src/stats/transcripts.ts` + tabela local de custos (`src/stats/costs.ts`), descoberta segura de MCPs (`.mcp.json` e `~/.claude.json` com segredos redigidos), catálogo de skills (tipo no índice sem tocar `SKILL.md`, papéis cobertos, aba Por projeto), tela **Agentes** (opção B + subpágina `Tokens e custos →`, ações ACP desabilitadas com dica `"chega na Fase 2"`) e **Capacidades** (G + papéis H).
- **`f8` · Fechamento:** acessibilidade (teclado, focus trap, contraste AA nos 2 temas), otimização/benchmark para 20+ projetos, `README.md` com documentação do aviso SmartScreen, versão `0.4.0` (`package.json` e `.claude-plugin/plugin.json`), e instalador final `release/BuilderDev-Setup-0.4.0.exe`.

*(Nota: `.dev/plans/v5-torre-desktop.md` está com o resumo de passagem da `f5` salvo no working tree pronto para entrar no commit da `f6` quando retomar.)*

### Fora do escopo (Fase 2)
- Servidor MCP local do BuilderDev;
- Runners ACP reais (Claude Code, Codex CLI, Gemini CLI) e botão Delegar ativo;
- Vínculo em tempo real com sessões abertas e retomada remota;
- Roteamento autônomo de skills;
- Assinatura de código do `.exe` e atualização automática via `electron-updater`.
