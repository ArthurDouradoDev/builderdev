# BuilderDev — Documento de concepção

**Data:** 22/09/2026 · **Revisão 1:** 22/09/2026, após análise das referências (ver [`referencias/`](referencias/README.md)) · **Revisão 2:** 20/10/2026, banco de ideias e funil derivado · **Revisão 3:** 22/10/2026, prioridade, meta, previsão derivada e atualização dos projetos · **Revisão 4:** 13/11/2026, autonomia da IA e paradas declaradas; 14/11/2026, escrita no painel (§6.5) · **Revisão 5:** 27/11/2026, reposicionamento para Torre de Controle e Meta-Harness de Desenvolvimento com IA (fluxo único `.dev/tasks/`, Kanban + Matriz de Eisenhower, MCP local, catálogo/roteamento de Skills + MCPs, observabilidade de tokens/custos e execução via ACP).

**Escopo:** uma plataforma local-first — composta por núcleo/CLI, plugin, servidor MCP local, camada de execução (meta-harness) e painel operacional — para gerenciar múltiplos projetos desenvolvidos com IA, permitindo que a pessoa atue ao mesmo tempo como **gestora de agentes** e **executora**.

**Horizonte:** nasce para resolver o uso real no dia a dia (local-first nos projetos locais), com arquitetura desacoplada e limpa para evoluir para projeto **open-source** e, futuramente, **produto**, sem depender de atalhos frágeis de autenticação ou violações de Termos de Uso.

Este documento registra o diagnóstico que originou o BuilderDev, a evolução da tese, as decisões de arquitetura tomadas, o desenho resultante e o roadmap. Os planos executáveis ficam em `.dev/plans/`.

---

## 1. Diagnóstico — do contexto inchado à gestão de múltiplos projetos com IA

### 1.1 O problema original medido (contexto e memória)

Varredura inicial dos projetos em `Desktop/Projetos` em 22/09/2026. Tamanhos reais dos arquivos que o `CLAUDE.md` mandava ler na abertura de toda sessão:

| Projeto | CLAUDE.md | MEMORY.md | ERRORS.md | Total | ≈ tokens |
|---|---|---|---|---|---|
| `atlas` | 6 KB | 67 KB | 57 KB | 130 KB | ~33k |
| `smart-events` | 5 KB | 185 KB | 93 KB | 283 KB | ~71k |
| `MDT` | 3 KB | 90 KB | 59 KB | 152 KB | ~38k |
| `DT` | 4 KB | 4 KB | 3 KB | 11 KB | ~3k |
| `Projetos/` (raiz) | — | 432 KB | 290 KB | 722 KB | ~180k |

*Estimativa a ~4 caracteres por token.*

O custo em dinheiro era secundário. O problema real: a sessão entrava na janela de contexto com 20–40% já comprometido, a compactação chegava cedo e o agente perdia justamente o detalhe que foi caro carregar — **o fluxo ficava mais burro mais rápido**, e como os arquivos eram append-only, a degradação era monotônica. O contexto residente também é relido a cada turno, multiplicando o desperdício.

As versões v1–v4 do BuilderDev resolveram essa primeira dor com memória/erros indexados, hooks de abertura enxutos, planos por fases com status derivado do Git e aprovação humana separada da entrega da IA.

### 1.2 O problema de segunda ordem (revisão 5)

Com modelos cada vez mais capazes, a barreira para criar projetos despencou — uma mesma pessoa toca 5, 10 ou mais projetos em paralelo com ajuda de IA. Com isso, o gargalo mudou de lugar:

- **Falta de clareza de portfólio:** qual projeto é mais urgente agora, o que está focado vs. pausado, onde estão as ideias que surgem no meio do dia e acabam se perdendo.
- **Burocracia desproporcional para tarefas leves:** *spec-driven development* (SDD) continua valioso para entregas grandes, mas exigir plano formal em fases para toda tarefa pequena trava o dia a dia. Com modelos mais fortes, o valor do SDD se concentra em **intenção, fora do escopo, premissas e critérios de verificação**, não em micro-especificação de cada linha.
- **Plataforma cega para a operação da IA:** olhar apenas para planos deixa de fora os **agentes** rodando, o consumo de **tokens e custos**, as **skills** disponíveis e os **MCPs** conectados (e quanto contexto eles consomem).
- **Desconexão entre planejamento humano e execução por agentes:** trackers tradicionais (Trello, Linear) não conversam com o repositório e os agentes; orquestradores puros de agentes disparam tarefas sem disciplina de prioridade, contexto ou validação.

O BuilderDev evolui para ocupar exatamente esse meio: **gestão prática compartilhada (Humano ↔ Agente) + visibilidade operacional da IA + execução autônoma controlada**.

---

## 2. Decisões tomadas

| Questão | Decisão |
|---|---|
| Horizonte | **Local-first no dia a dia → open-source → produto**; arquitetura limpa e desacoplada, sem depender de extração de tokens ou violação de ToS *(rev. 5)* |
| Fonte da verdade | **Híbrido**: arquivos `.md` canônicos no repositório + cache local reconstruível (SQLite/memória) |
| Deploy / multiusuário | **Local-first**, sincronização via git |
| Modelo de trabalho | **Fluxo único leve (`.dev/tasks/`)**: 1 arquivo `.md` por item (nasce como ideia/inbox, vira tarefa executável e pode ser promovido a plano em fases só quando complexo) *(rev. 5)* |
| Priorização e visões | **Prioridade por projeto** (`foco \| ativo \| pausado`) + **3 visões sobre os mesmos cards**: Home "Agora" (portfólio), **Kanban** e **Matriz de Eisenhower** *(rev. 5)* |
| Integração com a IA | **CLI + hooks + Servidor MCP local** sobre os mesmos arquivos; agentes leem, criam ideias/subtarefas, pegam cards delegados e movem até `aguardando-validacao`, mas **só o humano conclui/aprova** *(rev. 5)* |
| Forma dos planos (SDD) | **Fases** em `.md` estruturado para entregas grandes/arriscadas, com foco em objetivo, fora do escopo, premissas e critérios de verificação/portões *(rev. 1 / rev. 5)* |
| Estado de execução de planos | **Derivado do git** (`Plan-Step` / `Plan-Approve`), nunca escrito à mão no plano *(rev. 1 / rev. 4)* |
| Skills e MCPs | **Catálogo unificado no painel** (Skills + MCPs, busca, peso estimado em contexto e vínculo com cards) + **escolha autônoma de skills pela IA por tarefa**, evoluindo além dos papéis fixos *(rev. 5)* |
| Execução / Harness | **Meta-harness com runners plugáveis via ACP** (Claude Code, Codex, Gemini CLI + API/BYOK e *Sign in with ChatGPT*), além de **vínculo com sessões existentes** *(rev. 5)* |
| Observabilidade | **Painel enxuto e acionável** (agentes ativos, tokens por projeto/sessão, compactações e peso de skills/MCPs) + **estimativa de custos** por projeto/sessão/modelo em visão detalhada *(rev. 5)* |
| O que entra na memória | Só o que passa no **critério de durabilidade**; o `/wrap` pode não escrever nada *(rev. 1)* |
| Índices | **Gerados** a partir do frontmatter, nunca editados à mão *(rev. 1)* |
| Modelo barato | Só para **mecânica**; julgamento fica no modelo da sessão *(rev. 1)* |
| Previsão de planos | **Derivada do ritmo observado no git**, nunca estimativa manual *(rev. 3)* |
| Atualização dos projetos | **`.dev/builderdev.json`** registra versão e hashes; `sync` substitui só o que o projeto não editou *(rev. 3)* |
| Autonomia | **A IA decide o que dá para derivar ou inferir e registra a suposição**; só para quando errar é caro de reverter, com um dos quatro motivos declarados (§4.5) *(rev. 4)* |

---

## 3. Fluxo de trabalho — de Ideia a Tarefa e Plano

### 3.1 Fluxo único leve: `.dev/tasks/` *(rev. 5)*

Em vez de separar rigidamente "ideias", "tarefas" e "planos" em sistemas desconectados — ou exigir um plano completo para tarefas simples —, toda demanda entra em **`.dev/tasks/<slug>.md`**, com **um arquivo pequeno por item**.

Um arquivo por item preserva o princípio local-first e evita conflitos de merge no Git (dois devs ou um humano e um agente editando itens diferentes nunca colidem), enquanto libera o planejamento prático que faltava nas versões v1–v4.

```yaml
---
id: filtrar-sessoes-por-custo
title: Filtrar sessões por custo estimado no painel
status: pronto              # ideia | pronto | em-andamento | aguardando-validacao | concluida | descartada
owner: agente               # humano | agente
urgency: alta               # alta | baixa (alimenta Matriz de Eisenhower)
importance: alta            # alta | baixa (alimenta Matriz de Eisenhower)
module: dashboard           # opcional
tags: [ui, stats]           # opcional
skills: []                  # opcional · vínculos sugeridos ou escolhidos pelo agente
plan: null                  # opcional · id do plano em .dev/plans/ quando promovido
created: 2026-11-27
---
```

**Ciclo de vida do item:**
1. **Captura sem atrito (`ideia`):** título + 2 linhas de contexto. Não exige escopo técnico nem prazo. Fica fora da abertura de sessão para não gastar tokens.
2. **Triagem e priorização (`pronto`):** ganha `urgency` / `importance` (Matriz de Eisenhower) e `owner` (`humano` ou `agente`).
3. **Execução (`em-andamento`):**
   - **Tarefa leve:** executada diretamente (por você ou por um agente via MCP/CLI/runner), sem criar plano formal.
   - **Demanda complexa:** promovida com 1 clique ou `/plan <slug>` para um **Plano em fases** em `.dev/plans/`, vinculando o campo `plan: <id>` (e `from_task: <slug>` no plano).
4. **Validação (`aguardando-validacao`):** agentes podem mover um item até aqui (registrando evidência/resumo), mas **nunca** para `concluida`.
5. **Conclusão ou descarte (`concluida` / `descartada`):** decisão exclusiva do humano. Itens concluídos podem referenciar commits; descartados preservam histórico no Git (e decisões duráveis vão para `memory/`).

**Projeções sobre os mesmos cards (sem duplicação):**
- **Kanban:** colunas `Ideia → Pronto → Em andamento → Aguardando você → Concluído`.
- **Matriz de Eisenhower:** 4 quadrantes derivados de `urgency × importance` (*Fazer agora*, *Agendar*, *Delegar para agente*, *Reavaliar/Descartar*).
- **Home "Agora":** cruza prioridade do projeto + itens urgentes/importantes + entregas aguardando aprovação humana.

### 3.2 Prioridade de projeto, meta e previsão *(rev. 3 / rev. 5)*

Para resolver a clareza de portfólio entre vários projetos, cada repositório declara em `.dev/builderdev.json` (ou configuração de projeto):

```json
{
  "projectPriority": "foco"   // foco | ativo | pausado
}
```

Nos planos formais, `priority` (`alta | media | baixa`) e `target` (`AAAA-MM-DD`) continuam como intenção no frontmatter, e a previsão segue **derivada do ritmo observado no Git**:

| Dado | Origem |
|---|---|
| Duração de uma fase | do commit que concluiu a última dependência (ou `created` do plano) até o primeiro commit com o trailer da fase |
| Ritmo do projeto | mediana das últimas 10 fases concluídas; com menos de 3, não há ritmo |
| Previsão | hoje + fases restantes × ritmo (a fase ativa desconta o tempo já passado) |
| Estado da meta | `no prazo` · `em risco` · `atrasado` · `sem histórico` |

### 3.3 Planos em fases (SDD enxuto para entregas grandes)

Quando uma tarefa é grande, arriscada ou multi-etapa, ela é promovida para um plano em `.dev/plans/<id>.md`. A regra continua: *estrutura no YAML, prosa em lugares fixos, nunca os dois*. O foco com modelos modernos é **clareza de intenção, limites de escopo e oráculos de verificação** — evitando micro-gerenciar implementação trivial.

```yaml
---
id: e4-comparacao-espacial
title: Comparação espacial com e sem edificações
branch: feat/e4-viewshed
created: 2026-09-22
type: feature
from_task: comparacao-espacial   # opcional · vínculo com .dev/tasks/
phases:
  - id: f1
    title: Máscara de edificações no viewshed
    files: [src/geom/viewshed.py, src/geom/buildings.py]
    verify: ["pytest tests/geom -q"]
    commit_msg: "feat: máscara de edificações no viewshed"
  - id: f2
    title: Endpoint de diff A/B
    files: [api/routes/analysis.py]
    gates: [seguranca]
    verify: ["pytest tests/api/test_analysis.py -q"]
    commit_msg: "feat: endpoint de comparação A/B"
---
```

Não há `status` nem hash de commit no YAML do plano. `needs:` é opcional (ausente = sequência linear; declarado = grafo com paralelismo). O campo `type` aceita `feature`, `bugfix`, `refactor`, `ui`, `performance`, `migracao` e `investigacao`. Cada fase pode declarar `gates` (`seguranca`, `performance`, `design`, `ux`) e `skills` (herdados do perfil ou escolhidos dinamicamente pelo agente).

**Corpo fixo do plano:**
```text
# <título>
## Contexto                 obrigatório · 2–4 linhas
## Fora do escopo           recomendado
## Premissas                opcional · decisões inferidas sem perguntar (rev. 4)
## Restrições herdadas      links para memory/ e errors/
## f1 · <título da fase>    id + título idênticos ao YAML
### Objetivo                obrigatório · até 3 linhas
### Escopo
#### Código                 obrigatório
#### Interface              opcional
#### Testes                 opcional
### Validação visual        checklist de instruções para o humano
```

### 3.4 Status derivado de fases e aprovação humana *(rev. 4)*

| Status | Origem |
|---|---|
| Pendente | nenhum commit com `Plan-Step: <plano>/<fase>` |
| Bloqueada | alguma fase em `needs` (ou a anterior) ainda não libera (`otimista` = entregue; `estrita` = concluída) |
| Ativa | `builderdev start <plano>/<fase>` grava estado local (gitignored); `SessionStart` injeta na sessão |
| Entregue | existe commit com `Plan-Step` da fase e nenhuma aprovação depois do último deles |
| Concluída | existe commit `Plan-Approve: <plano>/<fase>` igual ou posterior à última entrega |

**O commit é a entrega, não a confirmação.** A IA roda `verify` e commita sem esperar ninguém; a fase fica *entregue*. Quem a conclui é o humano, no tempo dele (`builderdev approve` ou painel). `builderdev reject` grava o motivo na nota de retomada e reativa a fase. Os dois recusam rodar numa sessão de agente (reforçado pelo hook `PreToolUse`). Portões exigem nota `Auditoria:` no commit de entrega.

---

## 4. Camada de Agentes, Plugin, MCP e Meta-Harness

### 4.1 Estrutura de arquivos no projeto

```text
CLAUDE.md / AGENTS.md    shim de 1–3 linhas: @.dev/CLAUDE.md
.dev/
  CLAUDE.md              ~120 linhas · estável · IMUTÁVEL durante a sessão
  tasks/                 fluxo único leve: ideias e tarefas (§3.1) · 1 arquivo por item
    index.md             GERADO · gitignored · 1 linha por item
  plans/                 planos em fases para entregas grandes (§3.3)
  memory/                trilha de conhecimento (convenções, decisões, padrões)
    index.md             GERADO · gitignored
  errors/                trilha de bugs (sintoma, causa, correção)
    index.md             GERADO · gitignored
  refs/                  notas de pesquisa versionadas · fora da abertura de sessão
    index.md             GERADO · gitignored
  skills.yml             mapa opcional de papéis e motivos · versionado
  templates/plan.md      copiado do plugin pelo /setup
  builderdev.json        versão do plugin, hashes de sync (§4.6) e projectPriority
  map.md / DESIGN.md
  .local/                gitignored · fase ativa, sessões vinculadas, notas de retomada, métricas, inventário local de skills/MCPs
```

**Abertura de sessão:** `CLAUDE.md` + estado injetado pelo hook + índices de `memory/` e `errors/` ≈ **3k tokens** (contra 33–71k no diagnóstico inicial). Tarefas, ideias, referências e o catálogo completo de skills entram **sob demanda** via CLI ou MCP.

**Frontmatter das entradas de memória/erros:** `track` (`conhecimento | bug`), `type` (enum fechado), `module`, `summary`, `tags` (máx 8, vocabulário do corpus), `applies_when`, `created`, `updated`. Bugs exigem também `symptoms`, `root_cause`, `resolution` e `occurrences`.

### 4.2 Servidor MCP local — o quadro compartilhado Humano ↔ Agente *(rev. 5)*

Além da CLI e dos hooks, o BuilderDev expõe um **servidor MCP local** sobre o mesmo núcleo. Isso permite que qualquer cliente compatível (Claude Code, Codex, Antigravity, IDEs e outras ferramentas locais) opere sobre o mesmo estado que o humano vê no painel:

- **Leitura:** listar projetos e prioridades, consultar tarefas/ideias (por status, quadrante de Eisenhower ou `owner`), carregar `brief` de fase, buscar memória/erros (`recall`), consultar catálogo de skills e MCPs.
- **Escrita controlada:** criar ideia/tarefa, atualizar notas de progresso, assumir tarefa delegada (`owner: agente`), sugerir/registrar skills escolhidas, mover tarefa para `aguardando-validacao`.
- **Bloqueio explícito:** o servidor MCP **não** expõe aprovação/conclusão de fases nem conclusão final de tarefas — a validação continua exclusiva do humano.

### 4.3 Capacidades unificadas: Skills, MCPs e escolha autônoma *(rev. 5)*

O inventário local (`builderdev skills` evoluído para **Capacidades**) descobre:
1. **Skills (`SKILL.md`):** projeto (`.claude/skills`), usuário e plugins instalados.
2. **MCPs configurados:** servidores declarados no projeto (`.mcp.json`) e nas configs locais dos clientes (Claude Code, Codex), incluindo contagem de ferramentas e **peso estimado em tokens** na abertura de sessão.

**Roteamento autônomo de skills:**
- `.dev/skills.yml` continua válido como mapa de papéis padrão (`design`, `seguranca`, `ux`, etc.), mas deixa de ser o limite.
- Ao iniciar uma tarefa ou fase, o agente pode consultar o catálogo resumido (`id + descrição de 1 linha`) via CLI/MCP e **escolher autonomamente** quais skills ativar para aquela tarefa específica, registrando a seleção no card/log para visibilidade humana — respeitando o orçamento de contexto (evitar carregar várias skills sem necessidade).

### 4.4 Meta-harness via ACP e vínculo com sessões existentes *(rev. 5)*

Para não reescrever do zero o motor interno de agentes (loop de edição, *prompt caching*, compactação) e ao mesmo tempo respeitar os Termos de Uso de cada provedor, o BuilderDev adota uma arquitetura de **Meta-Harness com runners plugáveis**:

- **Protocolo padrão — ACP (Agent Client Protocol):** um único cliente ACP no BuilderDev conversa com qualquer agente compatível instalado localmente:
  - **Claude Code** (`@agentclientprotocol/claude-agent-acp`)
  - **Codex CLI** (`@agentclientprotocol/codex-acp` / `codex app-server`)
  - **Gemini CLI** (`gemini --acp`)
- **Runners diretos opcionais (para portabilidade e futuro produto):**
  - **OpenAI via *Sign in with ChatGPT*** (OAuth 2.0 + PKCE oficial, usando a assinatura do usuário).
  - **API / BYOK** (Anthropic API, Gemini API, OpenRouter, Ollama local) — especialmente útil para tarefas mecânicas baratas ou ambientes comerciais onde assinaturas de consumidor não se aplicam.
- **Vínculo com sessões existentes:**
  - O hook `SessionStart` captura o `session_id` e registra a sessão ativa no estado local do projeto.
  - O painel pode **acompanhar sessões abertas** (via ponte MCP/hooks) e **retomar sessões ociosas** (`claude -p --resume <id>` / `codex app-server` `thread/read` + `turn/start`) sem disputar lock com terminais abertos.

### 4.5 Comandos, skills e regras de autonomia

Os comandos continuam divididos em dois regimes econômicos:
- **Geradores** (rodam raro, podem gastar): `/setup`, `/plan` (agora podendo partir de uma tarefa em `.dev/tasks/`), `/identidade-visual`, `/stitch`.
- **Auditores** (rodam sempre, padrão **script coleta evidência, modelo só julga**): `/performance`, `/security`, checagens mecânicas de design.
- **Sustentação:** `/wrap` (critério de durabilidade), `/recall`, `/panorama`, `/sync`, `/refresh`.

**Regras de contexto e autonomia (preservadas da rev. 4):**
- Corpo de skill ≤ ~8 KB com essencial no topo; leitura de referências nomeada no ponto de uso; tudo determinístico vira script/hook.
- **Autonomia com parada declarada:** derivar dos arquivos sem comentar; inferir e registrar em `Premissas`; perguntar **somente** com marcador `**Parada (<motivo>):**` (`irreversivel`, `negocio`, `gosto`, `contradicao`).

### 4.6 Atualização dos projetos e portabilidade

- `.dev/builderdev.json` guarda versão do plugin, hashes de entrega e `projectPriority`. `builderdev sync` substitui apenas o que o projeto não editou; `/sync` resolve conflitos com aprovação.
- `.dev/` permanece neutro e canônico entre hosts (Claude Code, Codex, Antigravity e demais clientes ACP/MCP), com manifestos nativos finos por plataforma (ver [COMPATIBILIDADE-OPENAI.md](COMPATIBILIDADE-OPENAI.md)).

---

## 5. Mapa de economia de tokens e observabilidade

As regras de economia de tokens continuam centrais — agora somadas à visibilidade no painel:

1. **Índice + entradas curtas no lugar do monólito** (10–25× na abertura).
2. **Hook `SessionStart` injetando estado** (`startup|clear|compact`).
3. **Tudo determinístico vira hook/script**, não instrução em prosa.
4. **Respeitar o cache de prompt:** arquivo auto-carregado é imutável durante a sessão.
5. **Disciplina de subagente:** só delegar quando leitura > ~20k tokens e resposta < 1k; passar caminhos, não conteúdo.
6. **Contexto escopado por tarefa/fase** (`files:` e bloco extraído por script).
7. **Orçamento de tamanho versionado** (`index.md` ≤ 200 linhas, entrada ≤ 40 linhas, `CLAUDE.md` ≤ 150 linhas, skill ≤ 8 KB).
8. **Roteamento de modelo:** baratear mecânica, nunca julgamento.
9. **Observabilidade de MCPs e Skills** *(rev. 5)*: medir e alertar no painel quando MCPs ou skills estão inflando o custo fixo de abertura de sessão.
10. **Medição contínua de tokens, compactações e custos** *(rev. 5)*: dados lidos dos históricos de sessão (`src/stats/transcripts.ts`) e dos streams ACP passam a alimentar o painel com tokens por sessão/projeto, frequência de compactação e estimativa de custo por modelo/projeto.

---

## 6. Torre de Controle — Painel Operacional

### 6.1 O que ele é *(rev. 5)*

O painel evolui de um visualizador de planos para a **Torre de Controle local-first** de todos os projetos de uma pasta raiz (`builderdev dashboard --root <pasta>`):

```text
.dev/ + git log + transcripts + configs (skills/MCPs) + sessões ACP
                                ↓
                    Servidor local (127.0.0.1) + MCP local
                                ↓
                    UI web (Torre de Controle)
                                ↓
         ações do humano → .dev/tasks/, .dev/plans/, git, runners ACP
```

O estado de cache local continua 100% reconstruível a partir dos arquivos em `.dev/` e do Git.

### 6.2 Visões da plataforma

| Visão | Propósito |
|---|---|
| **Home "Agora" (Portfólio)** | Qual projeto está em `foco`, qual pede atenção imediata, top tarefas urgentes/importantes entre todos os projetos, agentes rodando agora e entregas aguardando sua aprovação. |
| **Kanban** | Fluxo visual dos cards de `.dev/tasks/` (`Ideia → Pronto → Em andamento → Aguardando você → Concluído`), filtrável por projeto e por `owner` (`humano` vs. `agente`). |
| **Matriz de Eisenhower** | Quadrantes `Urgente × Importante` sobre os mesmos cards, para decidir rapidamente o que executar agora, agendar, delegar para agente ou descartar. |
| **Planos como fluxo** | Grafo de fases (`phases` + `needs`) com status derivado do Git, escopo, diffs, resultados de `verify`, portões de auditoria e aprovação humana. |
| **Capacidades (Skills & MCPs)** | Catálogo pesquisável de todas as skills e MCPs disponíveis no projeto/máquina, peso estimado em contexto, atalhos de uso e vínculo com tarefas/fases. |
| **Agentes, Tokens & Custos** | Sessões ativas e recentes, streaming de agentes disparados via ACP, consumo de tokens por projeto/sessão, alertas de compactação e detalhe expansível de estimativa de custos por modelo/projeto. |
| **Memória e Erros** | Busca e filtro em `.dev/memory/` e `.dev/errors/` por `track`, `type`, `module` e `tags`, mais relatório do `/refresh`. |

### 6.3 Escrita no painel e segurança

O painel permite gerenciar o trabalho de ponta a ponta sem abrir mão da separação entre execução da IA e validação humana:

| Ação no painel | O que grava / dispara |
|---|---|
| Criar / editar / mover card | Cria ou atualiza `.dev/tasks/<slug>.md` (`status`, `urgency`, `importance`, `owner`, `skills`) |
| Promover tarefa para plano | Cria rascunho/aciona `/plan` em `.dev/plans/` vinculando `plan:` ↔ `from_task:` |
| Definir prioridade do projeto | Atualiza `projectPriority` (`foco \| ativo \| pausado`) em `.dev/builderdev.json` |
| Aprovar / rejeitar fase entregue | Commit vazio `Plan-Approve` ou motivo na nota de retomada + reativação (preservado da rev. 4) |
| Editar meta e prioridade de plano | Atualiza `target` e `priority` no frontmatter do plano (preservado da rev. 4) |
| Delegar / acompanhar agente *(Fase 2)* | Dispara execução via runner ACP ou envia contexto para sessão vinculada |

**Proteção:** servidor escuta exclusivamente em `127.0.0.1`, valida `Host`, `Origin` e token por execução em `POST`, e mantém o bloqueio contra aprovação/conclusão por sessões de agente (no servidor HTTP, no MCP e no hook `PreToolUse`).

### 6.4 Diferencial frente ao mercado

Trackers tradicionais (Linear, Trello, Notion) ficam desconectados do código, do contexto e dos agentes. Orquestradores puros de agentes (OpenBot, launchers multi-terminal) executam tarefas sem disciplina de prioridade, portfólio, memória ou portões de qualidade. O diferencial do BuilderDev é **unir gestão prática (Humano ↔ Agente), observabilidade operacional (tokens, custos, skills, MCPs) e execução autônoma controlada (ACP + SDD enxuto)** sobre arquivos simples versionados no próprio repositório.

---

## 7. Estado atual e Roadmap

### Já construído (v1–v4)
- **v1 (`v1-nucleo`):** formato de plano, `lint`, memória/erros indexados, hooks (`SessionStart`, `Stop`, `PostCompact`, git hooks), `stats` via CLI.
- **v2 (`v2-dashboard`):** servidor local multi-projeto, Home, páginas de projeto e plano com grafo de fases.
- **v3 (`v3-planejamento`):** `sync` por hash, `priority` e `target`, ritmo e previsão derivados do Git, `report` e `/panorama`.
- **v4 (`v4-autonomia`):** regra de autonomia com paradas declaradas, fase entregue vs. concluída com aprovação humana, escrita segura no painel, tipos de plano, portões de auditoria e inventário local de skills (`src/skills/`).

### Nova Rota — Fase 1: Clareza e Gestão (prioridade imediata)
1. **Portfólio e prioridade de projetos:** `projectPriority` (`foco | ativo | pausado`) + reformulação visual da Home "Agora" (incorporando os ajustes de [ANALISE-INTERFACE.md](ANALISE-INTERFACE.md)).
2. **Fluxo único leve (`.dev/tasks/`):** schema, CLI (`builderdev task ...`), índice gerado, captura rápida no painel e promoção para plano em `.dev/plans/`.
3. **Visões Kanban e Matriz de Eisenhower:** por projeto e visão consolidada multi-projeto sobre os mesmos cards, com filtro por `owner` (`humano | agente`).
4. **Servidor MCP local do BuilderDev:** expor tarefas, ideias, planos, memória e capacidades para qualquer agente, com trava de aprovação humana.
5. **Visibilidade de Capacidades, Tokens e Custos no painel:**
   - Aba de **Skills + MCPs** (reaproveitando `src/skills/index.ts`, adicionando descoberta de MCPs e estimativa de peso em contexto).
   - Painel enxuto de **Tokens, Compactações e Custos** (reaproveitando `src/stats/transcripts.ts` com tabela de preços estimados por modelo).

### Nova Rota — Fase 2: Autonomia e Meta-Harness
1. **Roteamento autônomo de skills:** agente consulta o catálogo resumido por tarefa, escolhe skills relevantes e registra a decisão no card/log.
2. **Camada de execução via ACP e runners plugáveis:** botão *"Delegar para agente"* no card/fase, executando via adaptadores ACP (Claude Code, Codex, Gemini CLI) ou runners diretos (API/BYOK, *Sign in with ChatGPT*) com streaming ao vivo e paradas declaradas no painel.
3. **Vínculo com sessões existentes:** captura de `session_id` no `SessionStart`, registro de sessões ativas, ponte via MCP para sessões abertas e retomada segura (`--resume` / `codex app-server`) para sessões ociosas.
4. **Enxugamento do SDD:** simplificar o fluxo de planos para entregas grandes, reduzindo atrito onde modelos fortes já derivam detalhes de implementação.

---

## 8. Questões em aberto

- **Tabela de preços para estimativa de custos:** manter uma tabela local versionada (com override do usuário) para calcular custo estimado em US$ a partir dos tokens lidos dos `.jsonl` e streams ACP?
- **Descoberta de MCPs multi-cliente:** além de `.mcp.json` e `~/.claude.json`, quais caminhos de configuração (Codex, Cursor, Antigravity) mapear já na Fase 1?
- **Padrão de commit para tarefas leves:** tarefas em `.dev/tasks/` que geram código devem aceitar um trailer opcional (ex.: `Task: <slug>`) para ligar commits ao card automaticamente, ou o vínculo fica só no frontmatter/MCP?
- **Planos alterados no meio da execução:** como a UI exibe fases removidas (preservando a regra de não renumerar ids).
- **Multi-dev em tempo real:** `owner: agente` e fase ativa são locais por máquina; avaliar se branches remotas com trailers bastam para sinalizar "quem está tocando o quê".

---

## 9. Referências

Análise das referências originais em [`referencias/README.md`](referencias/README.md) e estudo de compatibilidade multi-cliente em [`COMPATIBILIDADE-OPENAI.md`](COMPATIBILIDADE-OPENAI.md).
