---
id: v5-torre-desktop
title: Torre de Controle e aplicativo desktop Windows
branch: feat/v5-torre-desktop
created: 2026-12-03
priority: alta
phases:
  - id: f1
    title: Casca desktop (Electron + NSIS) e trava Antigravity
    files:
      - src/plan/approve.ts
      - .dev/memory/interface-fase1-torre.md
      - src/user-config.ts
      - src/dashboard/server.ts
      - src/dashboard/write.ts
      - src/desktop/
      - assets/icons/
      - scripts/build.mjs
      - electron-builder.yml
      - package.json
      - package-lock.json
      - .gitignore
      - dist/
      - tests/plan/approve.test.ts
      - tests/plan/record.test.ts
      - tests/dashboard/
      - tests/desktop/
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
      - "npm run desktop:dist"
    commit_msg: "feat: casca desktop Electron com instalador NSIS e trava Antigravity"
  - id: f2
    title: Design system Superfície e casca da Torre
    needs: [f1]
    files:
      - src/dashboard/ui/
      - dist/
      - tests/dashboard/
    gates: [design, ux]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: design system Superfície, trilho retrátil, rodapé, paleta e configurações"
  - id: f3
    title: Modelo .dev/tasks/, CLI e metadados de projeto
    needs: [f1]
    files:
      - src/tasks/
      - src/project-meta.ts
      - src/dashboard/portfolio.ts
      - src/sync.ts
      - src/init.ts
      - src/cli.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/scan.ts
      - src/dashboard/server.ts
      - src/dashboard/write.ts
      - src/hooks/guard.ts
      - .gitignore
      - dist/
      - tests/tasks/
      - tests/sync/sync.test.ts
      - tests/dashboard/
      - tests/hooks/guard.test.ts
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: fluxo .dev/tasks/, CLI task, metadados de projeto e rotas seguras"
  - id: f4
    title: Quadro, lado Tarefas
    needs: [f2, f3]
    files:
      - src/dashboard/ui/
      - dist/
      - tests/dashboard/
    gates: [design, ux]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: Quadro lado Tarefas com Aguardando você, KanBan, Eisenhower e Lista"
  - id: f5
    title: Quadro, lado Projetos
    needs: [f3, f4]
    files:
      - src/dashboard/ui/
      - dist/
      - tests/dashboard/
    gates: [design, ux]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: Quadro lado Projetos com Portfólio, Linha do tempo, Revisão e elo"
  - id: f6
    title: Agora, Carteira, Planos e Memória com o visual novo
    needs: [f2, f4, f5]
    files:
      - src/dashboard/memory-view.ts
      - src/dashboard/server.ts
      - src/dashboard/ui/
      - dist/
      - tests/dashboard/
    gates: [design, ux]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: telas Agora, Carteira, Planos e Memória na identidade Superfície"
  - id: f7
    title: Agentes e Capacidades somente leitura da Fase 1
    needs: [f2, f3]
    files:
      - src/stats/transcripts.ts
      - src/stats/costs.ts
      - src/skills/mcps.ts
      - src/skills/catalog.ts
      - src/dashboard/server.ts
      - src/dashboard/write.ts
      - src/dashboard/ui/
      - dist/
      - tests/stats/
      - tests/skills/
      - tests/dashboard/
    gates: [design, ux, seguranca]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: telas Agentes com custos estimados e Capacidades com skills e MCPs"
  - id: f8
    title: Fechamento de acessibilidade, desempenho, README e versão 0.4.0
    needs: [f6, f7]
    files:
      - src/dashboard/scan.ts
      - src/stats/transcripts.ts
      - src/dashboard/ui/
      - README.md
      - package.json
      - .claude-plugin/plugin.json
      - dist/
      - tests/dashboard/
      - tests/e2e/
      - tests/sync/
    gates: [design, ux, performance, seguranca]
    verify:
      - "npm run typecheck"
      - "npm test"
      - "node dist/cli.js lint"
      - "npm run build"
      - "npm run desktop:dist"
    commit_msg: "feat: acessibilidade, desempenho 20+ projetos, README e versão 0.4.0"
---

# Torre de Controle e aplicativo desktop Windows

## Contexto

O painel atual do BuilderDev (`builderdev dashboard`) exibe projetos e planos em uma UI provisória aberta no navegador via CLI. Esta entrega transforma o painel na **Torre de Controle** especificada em [CONCEPCAO.md](../../CONCEPCAO.md), [DECISOES-FASE1.md](../../prototype/DECISOES-FASE1.md) e no protótipo `prototype/torre/`, empacotada como aplicativo desktop Windows via Electron e instalador NSIS por usuário.

## Fora do escopo

- Servidor MCP local do BuilderDev.
- Runners ACP reais e delegação ativa pelo painel (botão Delegar e ações exclusivas ficam desabilitados com dica "chega na Fase 2").
- Vínculo em tempo real com sessões abertas e retomada remota pelo painel.
- Roteamento autônomo de skills durante execução.
- Multiusuário.
- Assinatura de código do `.exe` e atualização automática ativa (`electron-updater` fica previsto e desligado).

## Premissas

- A branch `feat/v5-torre-desktop` parte da `feat/v4-autonomia` atual; modificações pré-existentes no working tree (`CONCEPCAO.md`, `.dev/plans/v4-autonomia.md` e arquivos untracked) permanecem intocadas.
- A identidade visual oficial é **Superfície** (`prototype/design-system/project/tokens.css`, `prototype/torre/`, `prototype/DECISOES-FASE1.md`, `prototype/DESIGN.md` §8), substituindo o visual provisório de `src/dashboard/ui/`.
- A variável de ambiente definida pelo Antigravity no shell das ferramentas foi medida em execução real: `ANTIGRAVITY_AGENT=1`. Ela entra em `AGENT_ENV` junto com `CLAUDECODE`.
- No shell de ferramentas do Codex Desktop para Windows, `CODEX_THREAD_ID` está definida e `CLAUDECODE` e `ANTIGRAVITY_AGENT` estão ausentes. A trava humana usa `CODEX_THREAD_ID` para reconhecer esse ambiente.
- A CSP continua estritamente `'self'` (`default-src 'self'; img-src 'self' data:; frame-ancestors 'none'`). A UI usa pilha tipográfica local (`"Hanken Grotesk", "Segoe UI", system-ui, sans-serif` e `"JetBrains Mono", "Cascadia Mono", ui-monospace, monospace`) sem chamadas externas a Google Fonts.
- `projectPriority` ausente em `.dev/builderdev.json` equivale a `'ativo'` para retrocompatibilidade. `builderdev sync` preserva `projectPriority`, `goal`, `apetite` e `startedAt` ao gravar `.dev/builderdev.json`.
- A ordem manual dos cards dentro de uma coluna do KanBan é persistida em campo opcional `order` (inteiro) no frontmatter de `.dev/tasks/<slug>.md`.
- A configuração global do usuário fica em `app.getPath('userData')/config.json` no Electron (e `~/.builderdev/config.json` no CLI), com override por `BUILDERDEV_CONFIG_DIR` para testes isolados; padrão: `rootDir = ~/Desktop/Projetos`, `wipLimit = { foco: 2, ativo: 3 }`.
- O servidor HTTP do painel expõe as novas rotas (`/api/tasks`, `/api/projects/<p>/tasks/...`, `/api/projects/<p>/meta`, `/api/config`, `/api/memory`, `/api/agents`, `/api/capabilities`) sob a mesma proteção (`127.0.0.1`, `Host`, `Origin`, `x-builderdev-token`, fila serial e `assertHuman`).
- Tipo de skill (`fluxo | portao | especialidade | sem`) e flag `autoAllowed` ficam em índice local do BuilderDev (`.dev/.local/skills-meta.json` ou config do usuário), nunca alterando `SKILL.md`.
- Descoberta de MCPs lê `.mcp.json` dos projetos e `~/.claude.json` apenas em leitura, redigindo valores de variáveis de ambiente (`env`) para não vazar segredos.
- A estimativa de custos usa preços padrão da Claude API com override local, distinguindo preço indisponível de zero. Criação de cache sem duração registrada usa a tarifa de cinco minutos.
- O catálogo usa identificadores estáveis de instalação. Um identificador legado de desativação ambíguo mantém as candidatas desativadas até que o usuário confirme a associação. A associação de tipo também é explícita e preserva classificações próprias.
- O cache de varredura guarda em memória leituras de planos, histórico Git e transcripts, com invalidação pelas fontes. A revarredura preserva alterações no Git e valores derivados do tempo. O timeout da leitura inicial da raiz é de 180 s e a solicitação é cancelada ao ser substituída.
- A versão sobe para `0.4.0` uma única vez, na `f8` (`package.json` e `.claude-plugin/plugin.json`).

## Restrições herdadas

- **Stack:** Node 20+, TypeScript, ESM, esbuild, vitest, `yaml`; UI em TypeScript sem framework montada pelo esbuild.
- **Windows primeiro:** `git` chamado sem shell (`execFile`/`execFileSync`), caminhos com espaço e `\`, CRLF e LF tratados igualmente.
- **`dist/` é versionado.**
- **Arquivos são a fonte da verdade:** `.dev/tasks/*.md`, `.dev/plans/*.md` e `.dev/builderdev.json` são canônicos; saúde e status de fase são derivados, nunca gravados à mão.
- **Só o humano conclui:** agentes nunca rodam `builderdev approve`, nunca criam `Plan-Approve` e nunca movem tarefa para `concluida`.
- **CLI e hooks continuam intactos:** hooks do Claude Code chamam `dist/cli.js` e `builderdev dashboard` segue disponível.
- **Segurança do servidor:** escuta só em `127.0.0.1`, valida `Host`, `Origin` e token por execução em todo `POST`.
- **Ambiente de teste no Windows:** `tests/git-hooks/` pode sofrer erro transitório de inicialização MSYS2 (`sh.exe add_item errno 1`) sob concorrência alta; reexecutar isolado ou com `--maxWorkers=2` confirma determinismo.

## f1 · Casca desktop (Electron + NSIS) e trava Antigravity

### Objetivo

Envolver o servidor do painel em um aplicativo Electron seguro com instalador NSIS por usuário, bandeja e onboarding de pasta raiz, além de bloquear aprovações em sessões do Antigravity via `ANTIGRAVITY_AGENT`.

### Escopo

#### Código

- **`src/plan/approve.ts`:** adicionar `ANTIGRAVITY_AGENT` em `AGENT_ENV` junto de `CLAUDECODE`.
- **`.dev/memory/interface-fase1-torre.md`:** encurtar `summary` para até 120 caracteres para zerar o erro no `builderdev lint` global.
- **`src/user-config.ts`:** leitura/gravação atômica da configuração global do usuário (`rootDir`, `onboardingDone`, `theme`, `railCollapsed`, `wipLimit`, `editor`, `terminal`, `openAtLogin`) respeitando `BUILDERDEV_CONFIG_DIR`.
- **`src/dashboard/server.ts` e `src/dashboard/write.ts`:** método `setRoot(newRoot)` no servidor e rotas `GET /api/config` e `POST /api/config` protegidas por token/`Host`/`Origin`.
- **`src/desktop/`:** processo principal (`main.ts`) com instância única, servidor em porta livre (`port: 0`), janela `BrowserWindow` segura (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`), links externos no navegador padrão, `preload.ts` mínimo (escolher pasta, Explorer, editor, terminal), bandeja (`tray.ts`) com contador de pendências, Abrir, Iniciar com o Windows e Sair, minimizar para bandeja quando houver entrega/agente, notificação nativa ao chegar entrega em `aguardando-validacao`, e stub `updater.ts` desligado.
- **`assets/icons/` e build:** ícones SVG/PNG/ICO derivados do logo do protótipo, atualização de `scripts/build.mjs` para `dist/desktop/main.cjs` e `preload.cjs`, scripts `desktop` e `desktop:dist` em `package.json`, `electron-builder.yml` (NSIS por usuário, sem admin) e `release/` no `.gitignore`.

#### Testes

- `tests/plan/approve.test.ts`, `tests/plan/record.test.ts`, `tests/dashboard/write.test.ts`, `tests/dashboard/server.test.ts`: validar bloqueio com `ANTIGRAVITY_AGENT=1` e isolar todas as chaves de `AGENT_ENV` nos testes que simulam humano.
- `tests/desktop/`: testes de `user-config`, `GET/POST /api/config` e fumaça Playwright `_electron` verificando janela em `127.0.0.1:<porta>`, ausência de `nodeIntegration` e exposição de `window.builderdevDesktop`.

### Validação visual

- (auto) `npm run typecheck`, `npm test`, `node dist/cli.js lint` (0 erros) e `npm run desktop:dist` gerando `release/BuilderDev-Setup-*.exe`.
- (humano) Abrir o executável sem terminal, escolher `~/Desktop/Projetos` no onboarding e conferir o ícone na bandeja com o contador de pendências.

### Resumo de passagem

- **Estado do código (commit `d4552c0` + regressões QA):** Trava `ANTIGRAVITY_AGENT` ativa em `src/plan/approve.ts`; `src/user-config.ts` gerencia config global atômica (`BUILDERDEV_CONFIG_DIR` / `userData` / `~/.builderdev`); `src/dashboard/server.ts` expõe `setRoot`, `GET/POST /api/config`; `src/desktop/` (`main.ts`, `preload.ts`, `launch.ts`, `tray.ts`, `updater.ts`) sobe Electron seguro (`contextIsolation`, `sandbox`, `nodeIntegration: false`), instância única, bandeja, notificações nativas e gera NSIS por usuário em `release/BuilderDev-Setup-0.2.0.exe`.
- **Decisões e armadilhas:** `src/desktop/launch.ts` resolve `.exe` reais (`Code.exe`, `Cursor.exe`, `Zed.exe`) para `spawn(..., { shell: false })` no Node 24; `src/init.ts` resolve `../../templates` em `dist/desktop/main.cjs`; testes humanos precisam limpar toda a lista `AGENT_ENV` (não só `CLAUDECODE`).
- **Pendências/detalhes QA:** Atualizar contador da bandeja imediatamente após aprovar/rejeitar ou mover tarefas (atualmente depende do polling de 30 s); validar letra de drive em `validateTargetPath` e `event.senderFrame?.url` nos handlers IPC (registrados como detalhes).
- **Arquivos-chave:** `src/user-config.ts`, `src/desktop/main.ts`, `src/desktop/preload.ts`, `src/desktop/tray.ts`, `src/dashboard/server.ts`, `src/dashboard/write.ts`, `electron-builder.yml`.

## f2 · Design system Superfície e casca da Torre

### Objetivo

Aplicar os tokens e componentes base da identidade Superfície ao painel real, entregando trilho lateral retrátil, rodapé de agentes, paleta de comandos, temas, onboarding e Configurações.

### Escopo

#### Código

- **`src/dashboard/ui/styles.css` e `index.html`:** tokens completos de `prototype/design-system/project/tokens.css` (claro/escuro/sistema, `--human: #cf430c`, `--ai: #2f74bd`, `--risk: #c8321f`, anel de foco neutro) e layout base de `prototype/torre/styles.css` sem fontes externas.
- **`src/dashboard/ui/shell.ts`, `icons.ts`, `router.ts`, `main.ts`:** barra lateral retrátil (`248px` ↔ trilho `64px`, tecla `[`, estado salvo em `bd.rail` + config, sem item "Para você"), seção de Projetos colapsável para pausados, botão Configurações com engrenagem fixo acima do rodapé, rodapé de agentes de `46px` (estado vazio "Nenhum agente rodando", `+ Delegar` desabilitado com dica "chega na Fase 2", gasto e estado git/MCP) e breadcrumb.
- **`src/dashboard/ui/palette.ts`, `overlays.ts`, `onboarding.ts`, `config-page.ts`:** paleta `Ctrl K`, atalhos globais seguros fora de inputs, gaveta, modal `ask`, menu `cmenu`, toast, onboarding de primeira abertura para escolher pasta raiz e página Configurações (`Geral` com seletor de pasta nativo, tema Claro/Escuro/Sistema, limites de WIP, editor e terminal; `Runners e Custos`; `Atalhos`; `MCP local e Prioridade`; `Fluxo e verificação`).

#### Testes

- `tests/dashboard/`: testes de renderização/rotas e verificação Playwright `_electron` nos temas claro e escuro comparando com `torre/index.html?study=0`, `?rail=1` e `?view=config`.

### Validação visual

- (auto) Comparação Playwright da casca expandida, recolhida (`64px`), paleta `Ctrl K` e Configurações nos dois temas contra o protótipo.
- (humano) Alternar tema Claro/Escuro/Sistema e recolher o trilho com `[` confirmando persistência ao reabrir.

### Resumo de passagem

- **Estado do código (commits `776821e`, `f8f998a`):** Identidade **Superfície** aplicada em `src/dashboard/ui/` (`styles.css`, `index.html`, `icons.ts`, `shell-model.ts`, `shell.ts`, `palette.ts`, `overlays.ts`, `onboarding.ts`, `config-page.ts`, `router.ts`, `main.ts`) com 63/63 tokens idênticos ao protótipo nos temas claro e escuro, CSP estrita `'self'` sem fontes externas nem inline styles, trilho `248px`/`64px` com `#rail-tip` flutuante, rodapé contínuo `46px` (`+ Delegar` desabilitado), paleta `Ctrl K`, onboarding de pasta raiz e Configurações responsivas a partir de `960px`.
- **Decisões e armadilhas:** Lógica pura de roteamento/paleta isolada em `shell-model.ts` para testes sem DOM; `renderCurrentView()` ativa `#v-plano` tanto para `project` quanto para `plan` mantendo `Carteira` ativa no menu; `refreshHome(force)` usa `scanGen` contra race conditions na troca de `rootDir`; atalhos globais são bloqueados sob modais/onboarding; `.bar` legado foi escopado para não colidir com `<header class="bar">`.
- **Detalhes QA registrados:** `color-scheme` em `[data-theme]`, duplo POST ao editar WIP e clicar Aplicar, quebra de linha na paleta com `rootDir` longo, restauração do input `#cfg-root` após erro 422 / título `"Projeto"` no acesso direto a `#/config`, e `hoje $0,00` vs `US$ 0,00` no rodapé.
- **Arquivos-chave:** `src/dashboard/ui/styles.css`, `src/dashboard/ui/main.ts`, `src/dashboard/ui/shell.ts`, `src/dashboard/ui/shell-model.ts`, `src/dashboard/ui/overlays.ts`, `src/dashboard/ui/config-page.ts`, `tests/dashboard/torre-regressions.test.ts`.

## f3 · Modelo .dev/tasks/, CLI e metadados de projeto

### Objetivo

Implementar o fluxo único leve em `.dev/tasks/<slug>.md` com índice gerado, CLI `builderdev task`, metadados de portfólio em `.dev/builderdev.json` e rotas HTTP seguras de leitura e escrita.

### Escopo

#### Código

- **`src/tasks/` (`schema.ts`, `store.ts`, `index.ts`):** parse, validação estrita e escrita preservando CRLF/LF de `.dev/tasks/<slug>.md` conforme §3.1 (mais `order` e `rejectionReason`), regras centrais de transição (`validateTaskMove` com `assertHuman` e bloqueio de salto agente→concluída), geração de `.dev/tasks/index.md` e promoção para `.dev/plans/<id>.md` com `from_task`.
- **`src/cli.ts`, `src/init.ts`, `.gitignore`, `src/hooks/guard.ts`:** comando `builderdev task` (`add`, `list`, `move`, `promote`), `.dev/tasks/index.md` no `IGNORED` e `reindex`, e guarda `PreToolUse` negando conclusão de tarefa por agente.
- **`src/project-meta.ts`, `src/sync.ts`, `src/dashboard/portfolio.ts`, `builderdev.ts`, `scan.ts`:** extensão de `.dev/builderdev.json` com `projectPriority` (`foco | ativo | proximo | pausado | arquivado`), `goal`, `apetite` e `startedAt`, preservados pelo `builderdev sync`, além do cálculo derivado de saúde e consumo de apetite.
- **`src/dashboard/server.ts` e `write.ts`:** rotas `GET /api/tasks`, `GET /api/projects/<p>/tasks`, `POST /api/projects/<p>/tasks`, `POST /api/projects/<p>/tasks/<id>`, `.../review`, `.../promote`, `.../batch` e `POST /api/projects/<p>/meta`.

#### Testes

- `tests/tasks/`: parse/validação, geração de índice, transição de status, bloqueio de agente tentando concluir, promoção gerando plano válido no `lint`.
- `tests/sync/sync.test.ts`, `tests/hooks/guard.test.ts`, `tests/dashboard/write.test.ts`, `tests/dashboard/server.test.ts`: preservação de metadados no `sync`, guarda de tarefas no `PreToolUse` e rotas protegidas por token.

### Validação visual

- (auto) `npm test` e `node dist/cli.js lint` passando com testes negativos de agente e promoção de tarefa.
- (humano) Criar uma tarefa via `builderdev task add` e conferir o arquivo gerado em `.dev/tasks/<slug>.md` e o `.dev/tasks/index.md`.

### Resumo de passagem

- **Estado do código (commits `ce7eb69`, `a39bcf1`):** Fluxo `.dev/tasks/<slug>.md` implementado em `src/tasks/` (`schema.ts`, `store.ts`, `index.ts`) com validação estrita, preservação CRLF/LF, índice `.dev/tasks/index.md`, promoção para plano válido e CLI `builderdev task` (`add`, `list`, `move`, `promote`). `src/project-meta.ts` + `src/sync.ts` persistem e preservam `projectPriority`, `goal`, `apetite`, `startedAt` em `.dev/builderdev.json`; `src/dashboard/portfolio.ts` deriva `health` e `appetite`. Rotas HTTP `/api/tasks`, `/api/projects/<p>/tasks/...` e `/api/projects/<p>/meta` ativas em `server.ts`/`write.ts` com `onWrite` atualizando a bandeja imediatamente.
- **Decisões e armadilhas:** `validateTaskMove` aplica `assertHuman` antes das regras de fluxo (403 em sessão de agente); `guardHook` bloqueia também chamadas HTTP via shell em `/tasks/.../review`, `/tasks/batch` (archive/discard/concluida) e `/tasks/<id>` (concluida/descartada); `runTaskOp` converte `TaskParseError` e `TaskValidationError` para 422.
- **Detalhes QA registrados:** plano com `target` futuro e `< 3` fases recebe `semmeta`; `isValidTaskUpdated` usa `Date.parse`; `promoteTask` com `module: '..'` ou título terminado em ` #`; `batch` lê `archive`/`discard` na raiz do body.
- **Arquivos-chave:** `src/tasks/schema.ts`, `src/tasks/store.ts`, `src/tasks/index.ts`, `src/project-meta.ts`, `src/dashboard/portfolio.ts`, `src/dashboard/server.ts`, `src/dashboard/write.ts`, `src/hooks/guard.ts`.

## f4 · Quadro, lado Tarefas

### Objetivo

Entregar o lado Tarefas do Quadro com a faixa fixa "Aguardando você", as três visões (KanBan, Eisenhower e Lista), captura rápida (`N`), gaveta de detalhe e todas as regras de movimento e confirmação.

### Escopo

#### Código

- **`src/dashboard/ui/quadro-tasks.ts`:** seletor `Tarefas | Projetos`, seletor `KanBan | Eisenhower | Lista`, filtros por projeto, quadrante (`Todos`, `Q1`–`Q4`) e busca (`/`), faixa **Aguardando você** (Conferir, Rejeitar com motivo, Conferir em sequência `R`), **KanBan** (`Ideia`, `A fazer`, `Em andamento`, `Concluído`) com drag & drop inter-colunas e ordenação intra-coluna respeitando §4.3, **Eisenhower** com drag entre quadrantes e ações em lote (Q2 Planejar, Q3 Delegar, Q4 Arquivar), e **Lista** agrupada com seleção em lote e edição inline.
- **`src/dashboard/ui/task-drawer.ts`, `capture-modal.ts`, `api.ts`, `main.ts`, `styles.css`:** captura rápida (`N`), gaveta com edição e promoção para plano, menu `⋯` do card e ligação real às rotas `/api/tasks` e `/api/projects/<p>/tasks/...`.

#### Interface

- Rótulo `A fazer` para status `pronto`; dica "chega na Fase 2" no disparo de execução ACP após confirmação de mover tarefa de agente para `Em andamento`.

#### Testes

- `tests/dashboard/`: suite Playwright `_electron` validando as 3 visões nos temas claro e escuro contra o protótipo, persistência em `.dev/tasks/*.md` e testes negativos de drag & drop proibido.

### Validação visual

- (auto) Comparação Playwright das 3 visões (`raias`, `eis`, `lista`) nos 2 temas contra `torre/index.html?view=quadro&qmode=...`.
- (humano) Arrastar um card no KanBan, reclassificar no Eisenhower, editar em lote na Lista e conferir um item em sequência com `R`.

### Resumo de passagem

- **Estado do código (commits `3ff68bd`, `ed9bb57`):** Lado Tarefas do Quadro implementado em `src/dashboard/ui/quadro-model.ts`, `quadro-tasks.ts`, `capture-modal.ts` e `task-drawer.ts`, integrado à casca (`main.ts`, `shell.ts`, `palette.ts`, `api.ts`, `styles.css`). Faixa fixa **Aguardando você** (Conferir, Rejeitar com motivo, Conferir em sequência `R`), **KanBan** (raias `Você`/`Agentes` × 4 colunas, drag inter/intra-coluna com reordenação ao fim, regras §4.3, confirmação de agente com aviso Fase 2), **Eisenhower** (4 quadrantes, drag de urgência/importância, lotes Q2/Q3/Q4, elo `foco`/`pausado`), **Lista** (edição inline com rollback em cancelamento/erro, ações em lote), captura rápida `N` e gaveta de detalhe com promoção.
- **Decisões e armadilhas:** `TaskRecord` definido em `shell-model.ts` (sem DOM); `refreshTasks(alsoScan)` evita bloquear mutações do Quadro com scan git completo; `onWrite` em `write.ts` agendado com `setImmediate` para liberar a resposta HTTP antes do polling de bandeja; zero estilos inline para manter CSP `'self'`.
- **Detalhes QA registrados:** título de Q4 (`Reavaliar` vs `Descartar ou adiar`), promoção pelo menu `⋯` usando `refreshTasks(false)` e checkboxes nativos na Lista sem `color-scheme: dark`.
- **Arquivos-chave:** `src/dashboard/ui/quadro-model.ts`, `src/dashboard/ui/quadro-tasks.ts`, `src/dashboard/ui/capture-modal.ts`, `src/dashboard/ui/task-drawer.ts`, `tests/dashboard/quadro-tasks.test.ts`, `tests/dashboard/quadro-tasks-qa.test.ts`.

## f5 · Quadro, lado Projetos

### Objetivo

Entregar o lado Projetos do Quadro conforme seção 4.7 de DECISOES-FASE1: Portfólio com limite de WIP e "quem sai?", Linha do tempo, Revisão semanal com ações persistidas e elo com Eisenhower/KanBan.

### Escopo

#### Código

- **`src/dashboard/ui/quadro-projects.ts`:** subvisões **Portfólio** (grupos Agora e Depois em faixa rebaixada sem cantos arredondados, limites de `wipLimit` com diálogo "quem sai?" e "Entrar mesmo assim" em `--risk`, cards com marco, saúde derivada, barra de apetite e contadores de tarefas), **Linha do tempo** (barra até previsão, marcador `◆` meta, `┊` fim do apetite e faixa vermelha de estouro) e **Revisão** (projetos que pedem decisão ordenados por gravidade com ações reais em `.dev/builderdev.json` ou plano).
- **`src/dashboard/ui/quadro-tasks.ts`, `api.ts`, `styles.css`:** integração do seletor `Tarefas | Projetos`, filtragem ao clicar no projeto e ordenação/esmaecimento no Eisenhower e KanBan para projetos `foco` e `pausado`.

#### Testes

- `tests/dashboard/`: testes Playwright `_electron` nas 3 subvisões (`port`, `tempo`, `rev`) nos 2 temas, testando WIP cheio, "quem sai?", gravação em `.dev/builderdev.json` e elo com Eisenhower.

### Validação visual

- (auto) Comparação Playwright contra `torre/index.html?view=quadro&side=projetos&pmode=port|tempo|rev` nos dois temas.
- (humano) Mover projeto para `Foco` cheio testando "quem sai?" e confirmar ordenação de tarefas no Eisenhower.

### Resumo de passagem

- **Estado do código (commits `5f71e8f`, `c319fa3`):** Lado Projetos do Quadro (§4.7) implementado em `src/dashboard/ui/projects-model.ts` e `quadro-projects.ts`, integrado a `quadro-tasks.ts`, `main.ts`, `api.ts` (`saveProjectMeta`), `overlays.ts` e `styles.css`. Subvisões **Portfólio** (grupos Agora/Depois rebaixado sem cantos arredondados, limite WIP com diálogo "quem sai?" e "Entrar mesmo assim" em `--risk`, clique no card abre Tarefas filtrado e limpando `#q-search`), **Linha do tempo** (100% `<svg>` sem inline styles, incluindo estouro vermelho mesmo sem `forecast` quando `hoje > meta`) e **Revisão semanal** (ordenação 1..6 com ações reais em `.dev/builderdev.json` e texto claro sem `(—)`).
- **Decisões e armadilhas:** `invalidateScan()` adicionado em `server.ts` após escritas 2xx para evitar leitura stale em swaps de 2 POSTs seguidos; `ev.stopPropagation()` em itens de `#cmenu` para abrir sub-diálogos; regra legada `.later` escopada para `.page .later` para não colidir com `.pgrp.depois`; `write.test.ts:141` ajustado para aguardar `setImmediate` de `onWrite`.
- **Detalhes QA registrados:** pluralização `"2 vaga em foco"`, placeholder de busca ligeiramente longo em Projetos, contraste discreto da mini-barra de apetite na legenda e breadcrumb `Quadro` vs `Quadro / Projetos`.
- **Arquivos-chave:** `src/dashboard/ui/projects-model.ts`, `src/dashboard/ui/quadro-projects.ts`, `src/dashboard/server.ts`, `tests/dashboard/quadro-projects.test.ts`, `tests/dashboard/quadro-projects-qa.test.ts`.

## f6 · Agora, Carteira, Planos e Memória com o visual novo

### Objetivo

Migrar as visões Agora (opção A), Carteira, Planos (grafo DAG e aprovação humana) e Memória/Erros para a identidade Superfície ligadas aos dados reais do repositório.

### Escopo

#### Código

- **`src/dashboard/memory-view.ts` e `src/dashboard/server.ts`:** rota `GET /api/memory` agregando `.dev/memory/`, `.dev/errors/` e `.dev/refs/` com leitura de tamanho do `index.md`.
- **`src/dashboard/ui/agora-page.ts`:** frase-resumo do dia, data/hora e 3 colunas (**Para você** · **Com agentes** · **Projetos**) com ações reais.
- **`src/dashboard/ui/carteira-page.ts`:** tabela de projetos BuilderDev (prioridade clicável, plano segmentado, uso 7d, previsão, sinais agrupados, atalhos nativos Explorer/Editor/Terminal), busca `/` e `<details>` para repositórios só git e pastas sem git.
- **`src/dashboard/ui/plan-page.ts`, `graph.ts`, `phase-panel.ts`, `meta-editor.ts`:** cabeçalho com meta/prioridade editáveis e commit de meta, barra segmentada, grafo DAG por profundidade com curvas SVG, "Pode começar", rascunhos, órfãos, lista e detalhe com Aprovar/Rejeitar humano.
- **`src/dashboard/ui/memoria-page.ts`, `main.ts`, `styles.css`:** abas Tudo/Conhecimento/Erros/Referências, filtro por projeto/texto e leitor Markdown.

#### Testes

- `tests/dashboard/`: testes de `/api/memory` e suíte Playwright `_electron` comparando Agora, Carteira, Planos e Memória nos 2 temas contra o protótipo e validando escrita real de aprovação/rejeição/meta.

### Validação visual

- (auto) Comparação Playwright de `agora`, `carteira`, `plano` e `memoria` nos temas claro e escuro contra `prototype/torre/`.
- (humano) Inspecionar grafo de fases do próprio `v5-torre-desktop` e testar aprovação/meta num repositório de teste.

### Resumo de passagem

- **Estado do código (commits `0fd597c`, `9a838fb`, `859d961`):** Agora reúne pendências, tarefas de agentes e projetos a partir de arquivos locais. Carteira lista projetos BuilderDev, Git e pastas sem Git e reaproveita as regras de WIP e a ponte nativa. Planos usa cabeçalho com previsão/ritmo, DAG, fases e edição de meta. Memória agrega `.dev/memory/`, `.dev/errors/` e `.dev/refs/`, com filtros e leitor Markdown.
- **Decisões e armadilhas:** `CODEX_THREAD_ID` é reconhecida por `assertHuman`. O `GET /api/memory` usa token e fila serial e valida `Origin` quando informado. Ao revisitar a tela ou trocar de raiz, a UI atualiza os documentos e descarta respostas de uma raiz anterior. A API verifica caminhos reais dos destinos de escrita, incluindo junctions. O Git pode usar metadados de outra pasta dentro da raiz configurada. O validador do hook lê a primeira linha `Auditoria:`, que deve reunir todos os portões.
- **Detalhes QA registrados:** A busca da Carteira pode truncar o placeholder na largura de 1440 px. A checagem de link simbólico de arquivo foi pulada por `EPERM` neste Windows. A cobertura com junctions passou. A checagem de contenção antecede a operação de escrita. O QA independente encerrou a fase sem bloqueios ou achados importantes, com 835 testes aprovados e um pulado em 75 arquivos.
- **Arquivos-chave:** `src/dashboard/memory-view.ts`, `src/dashboard/server.ts`, `src/dashboard/write.ts`, `src/dashboard/ui/agora-page.ts`, `src/dashboard/ui/carteira-page.ts`, `src/dashboard/ui/memoria-page.ts`, `src/dashboard/ui/plan-page.ts`, `src/plan/approve.ts`, `tests/dashboard/f6-*.test.ts`.

## f7 · Agentes e Capacidades somente leitura da Fase 1

### Objetivo

Entregar as telas Agentes (opção B + subpágina Tokens e custos) com dados reais de `transcripts.ts` e Capacidades (G + papéis H) com Skills, MCPs redigidos e aba Por projeto.

### Escopo

#### Código

- **`src/stats/transcripts.ts` e `src/stats/costs.ts`:** leitura de modelo, tokens de entrada/saída/cache e eventos recentes dos `.jsonl` (retrocompatível), mais tabela local de preços e estimativa de custos em US$.
- **`src/skills/mcps.ts` e `src/skills/catalog.ts`:** descoberta de MCPs em `.mcp.json` e `~/.claude.json` com redação obrigatória de `env`/segredos e peso estimado em contexto; catálogo de skills com tipo salvo em `.dev/.local/skills-meta.json` (sem alterar `SKILL.md`), sugestão automática de tipo, papéis cobertos e ativação/promoção em `.dev/skills.yml`.
- **`src/dashboard/server.ts` e `write.ts`:** rotas `GET /api/agents`, `GET /api/capabilities`, `POST /api/capabilities/skills/...`, `POST /api/config/pricing`.
- **`src/dashboard/ui/agentes-page.ts`, `capacidades-page.ts`, `styles.css`:** caixa de sessões + leitor + subpágina "Tokens e custos →" (ações de execução Fase 2 desabilitadas com dica "chega na Fase 2"), e abas Skills (por Tipo/Origem + papéis cobertos), MCPs e Por projeto (promoção para usuário com confirmação).

#### Testes

- `tests/stats/`: cálculo de custos por modelo e extração de tokens/modelo nos transcripts.
- `tests/skills/`: descoberta e redação de segredos de MCPs, classificação de tipo sem alterar `SKILL.md` e gravação em `.dev/skills.yml`.
- `tests/dashboard/`: Playwright `_electron` comparando Agentes, Custos e as 3 abas de Capacidades nos 2 temas contra o protótipo.

### Validação visual

- (auto) Comparação Playwright de `agentes`, `agentes&ag=costs`, `capacidades`, `capacidades&cap=mcps` e `capacidades&cap=projeto` nos dois temas.
- (humano) Verificar ausência de segredos na aba MCPs e dica "chega na Fase 2" nos botões de delegação.

### Resumo de passagem

- **Estado do código (commits `92ab0b1`, `8f125bd`, `e8882ea`, `59f1030`, `0dc4e50`):** Agentes mostra sessões registradas e consumos por modelo, com Tokens e custos e preços locais editáveis em Configurações. Capacidades reúne Skills por tipo/origem, MCPs redigidos e ações por projeto, com promoção confirmada. O catálogo identifica instalações por chave estável e separa escopo compartilhado de seleção e edição por projeto.
- **Decisões e armadilhas:** Custos usam tarifa padrão da Claude API e assumem cache de cinco minutos quando não há duração registrada. Preço indisponível e zero são distintos. A abertura vem de um histórico real, e o peso das ferramentas MCP depende de metadados locais. O catálogo preserva desativação quando uma chave legada coincide com múltiplas instalações e oferece associação explícita por projeto. Tipo e desativação são resolvidos separadamente em seus arquivos, sem alterar `SKILL.md`.
- **Detalhes QA registrados:** Última integral do Construtor com 858 aprovados e um pulado em 88 arquivos, seguida pelo smoke isolado do QA com oito aprovados. Ausência de segredo fictício confirmada na API, no DOM e nos logs. QA liberou a fase após uma rodada adicional autorizada pelo humano. Ficaram para polimento a ação de associação de tipo já classificado (409 genérico), o placeholder cortado na busca de Skills e os controles de período e agrupamento da subpágina de custos.
- **Arquivos-chave:** `src/stats/transcripts.ts`, `src/stats/costs.ts`, `src/skills/mcps.ts`, `src/skills/catalog.ts`, `src/dashboard/server.ts`, `src/dashboard/write.ts`, `src/dashboard/ui/agentes-page.ts`, `src/dashboard/ui/capacidades-page.ts`, `tests/dashboard/f7-*.test.ts`.

## f8 · Fechamento de acessibilidade, desempenho, README e versão 0.4.0

### Objetivo

Polir acessibilidade e desempenho para 20+ projetos, documentar instalação e SmartScreen no README, elevar a versão para `0.4.0` e validar o pacote NSIS completo.

### Escopo

#### Código

- **`src/dashboard/scan.ts` e `src/stats/transcripts.ts`:** cache leve em memória invalidado por `mtime` para acelerar revarreduras com 20+ projetos.
- **`src/dashboard/ui/`:** foco visível neutro e focus trap + retorno de foco em modais/gavetas, revisão de atributos ARIA e contraste AA nos temas claro e escuro.
- **`README.md`:** guia do CLI e do app desktop Torre de Controle, instalação via NSIS sem admin, aviso do Windows SmartScreen, comandos de build/desktop, modelo de segurança e escopo da Fase 2.
- **`package.json` e `.claude-plugin/plugin.json`:** versão `0.4.0`, rebuild de `dist/` e geração de `release/BuilderDev-Setup-0.4.0.exe`.

#### Testes

- `tests/dashboard/perf.test.ts`: benchmark automatizado com 25 projetos garantindo tempo controlado e cache efetivo.
- `tests/e2e/`: suíte ponta a ponta Playwright `_electron` percorrendo todas as telas, temas claro/escuro e caminhos negativos no app empacotado/buildado.
- `tests/sync/`: ajustar asserções se dependerem da versão do plugin.

### Validação visual

- (auto) `npm run typecheck`, `npm test`, `node dist/cli.js lint`, `npm run build`, `npm run desktop:dist` e suíte E2E passando contra `~/Desktop/Projetos` e fixtures.
- (humano) Instalar `release/BuilderDev-Setup-0.4.0.exe` sem admin, abrir pelo menu Iniciar e aprovar as fases entregues quando validar o app.

### Resumo de passagem

- **Estado do código (commits `3af637d`, `26ba2de`, `2758491`):** Fechamento da Torre com foco visível, contenção e retorno de foco, comparação nos dois temas, ajustes nos 17 detalhes herdados, cache e benchmark com 25 projetos, README, E2E e versão `0.4.0`. O botão do cartão no Kanban preserva o arraste e tem anel interno intacto mesmo com título truncado. O NSIS gera `release/BuilderDev-Setup-0.4.0.exe`.
- **Decisões e armadilhas:** O cache usa metadados de arquivo e HEAD para dados caros. Git dirty, estado atual e previsões permanecem derivados. A primeira varredura usa limite de 180 s com cancelamento quando substituída. O onboarding segue obrigatório. O drag do Kanban e as ações internas continuam independentes do botão que abre a tarefa.
- **Detalhes QA registrados:** A integral em série passou em 97 arquivos, com 876 testes aprovados e um pulado. O QA independente liberou a f8 após E2E de seis testes, anel medido nos dois temas, recusas de agente e de origem/token, e smoke instalado por usuário padrão. O benchmark do QA com 25 projetos mediu 14,41 s a frio, 6,22 s com cache e 6,75 s após alteração. A integral paralela do QA teve três falhas. Os arquivos afetados passaram isoladamente, com um timeout de Projetos recorrente antes do sucesso. A última tentativa paralela teve 872 aprovados, quatro falhas e um pulado. A causa da instabilidade ficou em aberto. O atalho do menu Iniciar abriu o pacote final e mostrou 20 projetos reais sob configuração isolada.
- **Arquivos-chave:** `src/dashboard/scan.ts`, `src/dashboard/builderdev.ts`, `src/stats/transcripts.ts`, `src/dashboard/ui/overlays.ts`, `src/dashboard/ui/quadro-tasks.ts`, `src/desktop/main.ts`, `tests/dashboard/f8-benchmark.test.ts`, `tests/e2e/`, `README.md`, `electron-builder.yml`.
