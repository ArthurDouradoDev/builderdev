# BuilderDev — Documento de concepção

**Data:** 22/09/2026 · **Revisão 1:** 22/09/2026, após análise das referências (ver [`referencias/`](referencias/README.md)) · **Revisão 2:** 20/10/2026, banco de ideias e funil derivado · **Revisão 3:** 22/10/2026, prioridade, meta, previsão derivada e atualização dos projetos · **Revisão 4:** 13/11/2026, autonomia da IA e paradas declaradas; 14/11/2026, escrita no painel (§6.5)
**Escopo:** dois projetos irmãos — um plugin de fluxo de desenvolvimento com IA e uma plataforma de visualização desse fluxo.

Este documento registra o diagnóstico que originou os projetos, as decisões de arquitetura já tomadas, o desenho resultante e a ordem de construção. É o ponto de partida; não é um plano de implementação (esses ficam em `.dev/plans/`; o primeiro é [`v1-nucleo`](.dev/plans/v1-nucleo.md)).

---

## 1. Diagnóstico — o problema medido

Varredura dos projetos em `Desktop/Projetos` em 22/09/2026. Tamanhos reais dos arquivos que o `CLAUDE.md` manda ler na abertura de toda sessão:

| Projeto | CLAUDE.md | MEMORY.md | ERRORS.md | Total | ≈ tokens |
|---|---|---|---|---|---|
| `atlas` | 6 KB | 67 KB | 57 KB | 130 KB | ~33k |
| `smart-events` | 5 KB | 185 KB | 93 KB | 283 KB | ~71k |
| `MDT` | 3 KB | 90 KB | 59 KB | 152 KB | ~38k |
| `DT` | 4 KB | 4 KB | 3 KB | 11 KB | ~3k |
| `Projetos/` (raiz) | — | 432 KB | 290 KB | 722 KB | ~180k |

*Estimativa a ~4 caracteres por token.*

O `atlas/CLAUDE.md` instrui, nas primeiras linhas:

> 1. Read this `CLAUDE.md` completely.
> 2. Read `MEMORY.md` for the current project state...
> 3. Read `ERRORS.md` to avoid repeating known failures.

### Por que isso é um problema

O custo em dinheiro é secundário. O problema real:

- a sessão entra na janela de contexto com 20–40% já comprometido;
- a compactação chega cedo;
- depois da compactação, o agente perde justamente o detalhe que foi caro carregar.

**O fluxo atual fica mais burro mais rápido.** E como os arquivos são append-only por design (`## Sessão 11/09/2026 — ...`), a degradação é monotônica: piora sozinha, todo dia.

O contexto residente não é pago uma vez: é relido a cada turno. As referências medem isso de forma independente — no superpowers, metade do custo de uma execução é "~150 turnos × contexto residente"; o Codex relê o SKILL.md ~500× numa sessão longa; o guia oficial do Claude Code diz que um CLAUDE.md inchado faz o modelo ignorar as instruções. Os 33–71k do `atlas` são pagos em todo turno, não na abertura.

Esse é o problema que os dois projetos atacam, cada um de um lado — o plugin pelo lado da escrita, a plataforma pelo lado da leitura humana.

---

## 2. Decisões tomadas

| Questão | Decisão |
|---|---|
| Fonte da verdade | **Híbrido**: arquivos `.md` canônicos + índice em banco (cache reconstruível) |
| Deploy / multiusuário | **Local-first**, sincronização via git |
| Escopo da v1 | As três views: planos, memória/erros, mapa do projeto — **com peso na qualidade visual** |
| Integração com a IA | **CLI + hooks** |
| Forma dos planos | **Fases** com estrutura `.md` padrão; dependência opcional, padrão linear; grafo só quando há paralelismo real *(rev. 1)* |
| Estado de execução | **Derivado do git**, nunca escrito no plano *(rev. 1)* |
| O que entra na memória | Só o que passa no **critério de durabilidade**; o `/wrap` pode não escrever nada *(rev. 1)* |
| Índices | **Gerados** a partir do frontmatter, nunca editados à mão *(rev. 1)* |
| Modelo barato | Só para **mecânica**; julgamento fica no modelo da sessão *(rev. 1)* |
| Banco de ideias | **`.dev/ideas/`**, uma ideia por arquivo, com índice gerado; fora do contexto da sessão *(rev. 2)* |
| Gerenciamento de tarefas | **Funil derivado** (ideia → planejada → em andamento → concluída), nunca um board com status editável *(rev. 2)* |
| Prioridade e prazo | **`priority` e `target` opcionais no frontmatter**, alterados raramente; a previsão sai do ritmo observado no git, nunca de estimativa *(rev. 3)* |
| Atualização dos projetos | **`.dev/builderdev.json`** registra a versão e o hash do que o plugin entregou; `sync` substitui só o que o projeto não editou, e o resto passa pelo usuário *(rev. 3)* |
| Autonomia | **A IA decide o que dá para derivar ou inferir e registra a suposição**; só para quando errar é caro de reverter, com um dos quatro motivos declarados (§4.4) *(rev. 4)* |

---

## 3. A espinha — um formato de plano, três consumidores

O plano deixa de ser prosa solta e vira **estrutura declarada + prosa em lugares fixos**. A regra: *estrutura no YAML, prosa no corpo, nunca os dois*. O template completo está em [`templates/plan.md`](templates/plan.md).

### 3.1 Frontmatter — o que a máquina consome

```yaml
---
id: e4-comparacao-espacial
title: Comparação espacial com e sem edificações
branch: feat/e4-viewshed
created: 2026-09-22
type: feature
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
  - id: f3
    title: Legenda de edificações no globo
    needs: [f1]            # opcional; ausente = depende da fase anterior
    files: [web/globe/legend.tsx]
    verify: ["npm test -- legend"]
    commit_msg: "feat: legenda de edificações"
---
```

Não há `status` nem hash de commit. As duas referências maduras (compound e superpowers) proíbem estado mutável dentro do plano: ele deriva e diverge. No BuilderDev há um motivo a mais — colaboração via git, e dois devs movendo `status:` no mesmo YAML é conflito de merge.

`needs:` é opcional. O caso comum (fases em sequência) não declara nada e a UI desenha uma cadeia; bifurcações aparecem só quando declaradas. `needs:` continua sendo o que separa isso de um Trello: bloqueio explícito e caminho crítico saem de graça.

O campo `type` aceita `feature`, `bugfix`, `refactor`, `ui`, `performance`, `migracao` e `investigacao`. Planos sem o campo usam `feature`. Cada [perfil](templates/types/) vive no plugin e declara seções adicionais do corpo, portões padrão, papéis sugeridos e se a skill pesquisa referências. A skill `/plan` lê o perfil do tipo escolhido e o lint verifica suas seções obrigatórias.

Cada fase pode declarar `gates` com `seguranca`, `performance`, `design` ou `ux`. O comando `builderdev gates <caminhos...>` sugere portões pelos arquivos da fase, e o lint avisa quando uma sugestão falta. Declare `gates: []` para dispensar todas as sugestões daquela fase.

O campo `skills` da fase lista papéis de trabalho. Se omitido, herda `roles` do perfil. Cada portão também acrescenta o papel de mesmo nome. A fase usa a skill indicada em `.dev/skills.yml` ou o checklist correspondente em `templates/gates/`. O `brief` e o contexto de abertura mostram só a resolução da fase, e a nota `Auditoria:` continua registrando o resultado por portão.

### 3.2 Corpo — o que o humano lê

Títulos fixos, em ordem fixa, derivados do prompt de planejamento que já funciona na prática:

```
# <título>
## Contexto                 obrigatório · 2–4 linhas, vem da conversa
## Fora do escopo           recomendado
## Premissas                opcional · decisões tomadas sem perguntar (rev. 4)
## Restrições herdadas      links para memory/ e errors/
## f1 · <título da fase>    id + título idênticos ao YAML
### Objetivo                obrigatório · até 3 linhas
### Escopo
#### Código                 obrigatório
#### Interface              opcional (omitir em vez de "sem mudanças")
#### Testes                 opcional
### Validação visual        checklist de instruções para o humano
```

Um script (`builderdev lint`) valida a correspondência YAML ↔ corpo: mesmos ids, mesmos títulos, seções obrigatórias presentes. Plano de fase única usa a mesma estrutura com `f1`. Tarefa trivial ("se dá para descrever o diff em uma frase") não gera plano; se precisar ficar registrada até ser feita, vira uma ideia fechada direto por commit (§3.5).

Um plano que nasce de uma ideia declara `from_idea: <slug>` no frontmatter. É o único vínculo entre as duas trilhas.

### 3.3 Status derivado

| Status | Origem |
|---|---|
| Pendente | nenhum commit com `Plan-Step: <plano>/<fase>` |
| Bloqueada | alguma fase em `needs` (ou a anterior) ainda não libera: sem entrega no modo `otimista`, sem aprovação no `estrita` *(rev. 4)* |
| Ativa | `builderdev start f2` grava estado local, gitignored; o hook `SessionStart` injeta na sessão |
| Entregue *(rev. 4)* | existe commit com `Plan-Step` da fase e nenhuma aprovação depois do último deles |
| Concluída | existe commit `Plan-Approve: <plano>/<fase>` igual ou posterior à última entrega |

Precedência: concluída > ativa > entregue > bloqueada > pendente. A ativa só vence a entregue quando foi iniciada depois da última entrega, o caso da fase rejeitada e reaberta.

*(rev. 4)* **O commit é a entrega, não a confirmação.** A IA roda o `verify` e commita sem esperar ninguém; a fase fica entregue. Quem a conclui é o humano, no tempo dele: `builderdev approve` (um commit vazio com o trailer `Plan-Approve`, feito sem levar o index) ou o painel. `builderdev reject` grava o motivo na nota de retomada e reativa a fase. Os dois recusam rodar numa sessão de agente, e um hook `PreToolUse` nega os comandos antes disso. Um commit de correção depois da aprovação devolve a fase a entregue. O checklist continua instrução, não estado.

O modo de aprovação é intenção, no frontmatter do plano: `approval: otimista` (padrão) deixa a fase seguinte começar com a anterior só entregue; `approval: estrita` exige a anterior concluída. A compatibilidade fica no `.dev/builderdev.json`: `approval_since` é a data desde a qual o projeto exige aprovação. Fase entregue antes dela conta como concluída, e projeto sem o campo se comporta como antes; o `builderdev sync` grava a data do dia quando falta.

Para entregar uma fase com portões, execute os [checklists do plugin](templates/gates/) que o `builderdev brief` indica. O hook `commit-msg`, instalado por `builderdev sync` ou `builderdev hooks install`, exige uma nota `Auditoria:` com o resultado de cada portão no commit, como `Auditoria: seguranca ok · design 2 achados`. O painel emite o alerta `portao-sem-auditoria` quando falta evidência na entrega mais recente do histórico.

Trailers não sobrevivem a tudo. O squash local passa pelo `prepare-commit-msg`, que recolhe os trailers das mensagens agrupadas e os reescreve no fim. Para o resto (squash fora do hook, cherry-pick, reescrita de histórico), `builderdev status` e o painel apontam o trailer que ficou no corpo sem ser reconhecido, com o `builderdev record <plano>/<fase> [--approve]` que o repõe num commit vazio. Fase entregue só em outra branch aparece como "entregue na branch <nome>".

### 3.4 Os três consumidores

1. **A IA** recebe só a fase ativa: o bloco `## f2` e a entrada `f2` do YAML, extraídos por script — nunca o plano inteiro, nunca o histórico.
2. **A UI** lê `phases` e `needs` como grafo e cada seção fixa como um componente (§6.3).
3. **Os hooks** fecham o ciclo: `prepare-commit-msg` preenche `commit_msg` + trailer `Plan-Step` da fase ativa (e, num squash, reescreve os trailers agrupados); `commit-msg` confere os resultados dos portões na entrega; `Stop` roda `verify`; `PreToolUse` impede a IA de aprovar ou rejeitar fases; o status sai do `git log`.

### 3.5 Ideias e o funil derivado *(rev. 2)*

Ideias são a entrada do fluxo: o que ainda não virou plano. Seguem a mesma regra dos planos, sem status escrito no arquivo:

| Status | Origem |
|---|---|
| Aberta | o arquivo existe em `.dev/ideas/` e nenhum plano a referencia |
| Planejada | algum plano declara `from_idea: <slug>` |
| Concluída | todas as fases do plano de origem concluídas, ou um commit com o trailer `Closes-Idea: <slug>` (ideia pequena que não precisou de plano) |
| Descartada | o arquivo é apagado; o git é o arquivo. Se o motivo da recusa é durável, vira entrada de decisão em `memory/` |

Juntando ideias e fases, o projeto ganha um funil **ideia → planejada → em andamento (fase ativa) → concluída**, que cumpre o papel de gerenciador de tarefas sem ser um. Nada nele é editado à mão: cada coluna é uma consulta sobre arquivos e `git log`.

**Por que não um gerenciador de tarefas clássico.** Status `todo/doing/done` editável, responsável e prazo quebram duas decisões da §2: estado derivado do git e local-first. Um campo movido à mão por dois devs no mesmo arquivo é conflito de merge, o mesmo motivo que tirou `status:` do plano (§3.1). Reordenar prioridade arrastando cards fica de fora pela mesma razão; prioridade e meta entram como intenção declarada no frontmatter (§3.6).

### 3.6 Prioridade, meta e previsão *(rev. 3)*

O que quebrava as decisões da §2 era prazo e prioridade como **estado** que muda a cada passo. Como **intenção**, escritos uma vez e alterados raramente, os dois cabem no frontmatter sem risco de conflito:

```yaml
priority: alta        # opcional · alta | media | baixa (sem acento, como os status no JSON)
target: 2026-11-15    # opcional · meta de entrega do plano, não prazo de fase
```

A data em que o plano de fato termina não é escrita por ninguém: é **derivada**.

| Dado | Origem |
|---|---|
| Duração de uma fase | do commit que concluiu a última dependência (ou do `created` do plano) até o primeiro commit com o trailer da fase |
| Ritmo do projeto | mediana das últimas 10 fases concluídas, de todos os planos; com menos de 3, não há ritmo |
| Previsão | hoje + fases restantes × ritmo (a fase ativa desconta o tempo já passado); assume um dev, fases em sequência |
| Estado da meta | no prazo · em risco (previsão depois da meta) · atrasado (meta vencida com fase pendente) · sem histórico |

Não há estimativa por fase: estimativa é estado escrito à mão e erra mais que o ritmo observado. Sem histórico suficiente, a UI diz isso em vez de mostrar um número.

Sobre esses dados ficam duas projeções sem IA: o **próximo passo** (fases liberadas, ordenadas por meta vencida ou em risco, prioridade e folga), mostrado no painel e numa linha do `SessionStart`; e **alertas de andamento** (fase parada, plano parado, mudança fora dos `files` da fase).

A IA entra só onde há julgamento, e sem criar estado novo:

- **Notas no commit da fase:** `Feito:`, `Desvios:` e `Pendente:` no corpo do commit que fecha a fase. O git é o registro: compartilhado entre devs, imutável, sem conflito.
- **Nota de retomada:** escrita pelo `/wrap` em `.dev/.local/notes/`, fora do git, sobrescrita a cada sessão e injetada pelo `SessionStart` enquanto a fase está ativa. É retomada, não memória, e por isso não passa pelo critério de durabilidade.
- **`/panorama`:** sob demanda, o modelo da sessão lê um relatório determinístico (`builderdev report`) e escreve o estado, o maior risco e o próximo passo. Não grava nada.

Implementação: plano [`v3-planejamento`](.dev/plans/v3-planejamento.md).

---

## 4. Projeto 1 — Plugin

### 4.1 Estrutura de arquivos

```
CLAUDE.md / AGENTS.md    shim de 1–3 linhas: @.dev/CLAUDE.md (hosts não leem .dev/ sozinhos)
.dev/
  CLAUDE.md              ~120 linhas · estável · IMUTÁVEL durante a sessão
  memory/                trilha de conhecimento (convenções, decisões, padrões)
    index.md             GERADO · gitignored · 1 linha por entrada
    enquadramento-camera.md      slug, não data · frontmatter validado · máx 40 linhas
  errors/                trilha de bugs (sintoma, causa, correção)
    index.md             GERADO · gitignored
    viewshed-crs-metrico.md
  ideas/                 banco de ideias (§3.5) · fora do contexto da sessão
    index.md             GERADO · gitignored
    grafo-de-imports.md  slug · problema, porquê, referências
  plans/                 planos no formato da §3 (sem active/ e done/: status é derivado)
  refs/                  notas de pesquisa versionadas · fora do contexto da sessão
    index.md             GERADO · gitignored
  skills.yml             mapa de papéis e motivos · versionado
  templates/plan.md      copiado do plugin pelo /setup
  builderdev.json        versão do plugin e hashes do que ele entregou (§4.5) · versionado
  map.md
  DESIGN.md
  .local/                gitignored · fase ativa, logs de hooks, métricas
```

**Frontmatter das entradas** (adaptado do compound): `track` (conhecimento | bug), `type` de um enum fechado, `module`, `summary` (uma linha; vira a linha do índice), `tags` (máx 8, vocabulário do próprio corpus), `applies_when`, `created`, `updated`. Bugs exigem também `symptoms`, `root_cause`, `resolution` e `occurrences` (incrementado quando o mesmo erro volta, em vez de criar entrada nova). O enum fechado e a regra "reusar o valor que o corpus já usa" resolvem a degradação por tag livre.

**Frontmatter das ideias** *(rev. 2)*: `summary` (vira a linha do índice), `tags`, `module` (opcional), `created` e, se necessário, `priority`. Um arquivo por ideia, e não um `IDEAS.md` único, pelos mesmos motivos que derrubaram o monólito na §1: crescimento sem fim e conflito de merge. O `index.md` de ideias **não** entra na abertura de sessão; ideias só entram sob demanda, via `/plan` ou `/recall`.

**Índices gerados:** `builderdev reindex` monta cada `index.md` a partir do frontmatter. O hook de sessão regenera os de memória e erros a cada abertura. Os índices ficam fora do git.

**Biblioteca de referências.** Cada nota em `.dev/refs/` registra `source` (URL), `read` (data), `revision` (commit ou versão, opcional), `summary`, `tags` e `feeds` (papéis ou tipos de plano). O lint limita o corpo a 40 linhas. Perfis com `research: true` consultam o índice antes de pesquisar fora, e `builderdev recall --refs <termos>` busca só nessa biblioteca.

**Abertura de sessão:** `CLAUDE.md` + estado injetado pelo hook + os dois `index.md` ≈ **3k tokens**, no lugar dos 33–71k atuais. O resto entra sob demanda.

**Linha de descoberta no `CLAUDE.md` — informativa, não imperativa.** "`.dev/memory/` e `.dev/errors/`: aprendizados do projeto com frontmatter (module, tags); relevantes ao implementar ou depurar áreas documentadas." Nunca "sempre leia antes de começar": o compound mediu que a forma imperativa causa leituras redundantes — é o defeito do `atlas/CLAUDE.md` hoje.

**Sobreposição com a memória nativa.** O Claude Code já tem memória automática (índice + um fato por arquivo, por usuário, fora do repo). O BuilderDev se diferencia por viver no repo, ser compartilhado via git, portável entre hosts e visualizável. O `/setup` deve orientar a não duplicar conteúdo entre as duas.

### 4.2 Portabilidade entre IAs

O cenário mudou desde a primeira versão (fonte: manifestos do compound e do superpowers, que suportam 14–16 hosts):

- Vários hosts **leem o manifesto de plugin do Claude Code nativamente** (Copilot CLI, Factory Droid, Qwen Code, Grok CLI). Cursor, Codex, Kimi e outros têm manifesto próprio, que é um JSON fino no mesmo repo.
- Segundo o README do compound, o Gemini CLI de consumo foi substituído pelo **Antigravity CLI (`agy`)**, que lê `GEMINI.md`.
- O custo real de portabilidade está no **formato de saída dos hooks**: o `session-start` do superpowers emite JSON diferente para Claude Code, Cursor e Copilot.

**Abordagem revisada:** `.dev/` continua neutro e canônico; toda a inteligência fica em markdown neutro e em scripts. Em vez de um gerador por host, o plugin publica manifestos nativos no próprio repo (como fazem as referências) e um único script de hook com saída por host.

> ⚠️ **A verificar** na documentação atual de cada host antes de virar decisão: formatos de manifesto, eventos de hook disponíveis e a substituição Gemini CLI → `agy`.

### 4.3 Comandos

Os comandos se partem em dois regimes econômicos opostos, e tratá-los igual é o erro que encarece os plugins concorrentes.

**Geradores** — rodam raro, produzem arquivo, podem gastar:

- `/setup` — modo greenfield (perguntas + estrutura do zero) e modo existente (absorve o que seria `/organize`: detecta faltantes, migra `MEMORY.md`/`ERRORS.md`, propõe plano de organização). No modo existente, respeita a lista do que **nunca muda em silêncio**: URLs, rótulos de navegação, nomes de campos de formulário, marca.
- `/plan` — preenche [`templates/plan.md`](templates/plan.md). Roda **na mesma sessão** da conversa que o originou: o valor vem do contexto acumulado, e reconstruí-lo num subagente custaria em dobro. Instrução-base (o prompt que já funciona, mais três pedidos):
  > Crie um plano completo para esta implementação seguindo o template. Veja se é necessário dividir em fases; caso contrário, trate como uma única fase. Cada fase começa com uma explicação simples do que será desenvolvido, seguida do escopo detalhado (código, interface e testes), dos arquivos envolvidos, dos comandos que provam que funciona e do checklist de validação visual. Termine cada fase com a mensagem de commit no padrão `tipo: texto curto`. Registre o que fica fora do escopo e as restrições herdadas de `.dev/memory` e `.dev/errors`.

  Pode receber uma ideia como entrada (`/plan <slug>`): lê `.dev/ideas/<slug>.md` e preenche `from_idea` *(rev. 2)*.
- `/identidade-visual` — perguntas + identidade. Segue o método do Refero: pesquisa → **reference lock** (direção primária, traços a preservar, o que rejeitar) → **decision ledger** (toda decisão aponta para uma fonte). Uma única autoridade de design: as referências de design se contradizem entre si (ver `referencias/`).
- `/stitch` — prompts do Stitch + `DESIGN.md` no formato semântico do `stitch-skill` (nome + hex + papel de cada cor) e os três dials (variância, motion, densidade).

**Auditores** — rodam sempre, precisam ser baratos:

- `/performance`
- `/security` — checklist derivado de fontes mantidas (OWASP da comunidade, Trail of Bits) em vez de escrito do zero.
- Checagens de design mecânicas (contagem de travessões, de eyebrows, contraste, cores fora dos tokens) viram script, não prosa.

Padrão obrigatório dos auditores: **script coleta evidência, modelo só julga.** `/security` roda `npm audit`, grep de segredos e o checklist de N pontos versionado no plugin, e entrega ~200 linhas ao modelo. Deixar o modelo ler o codebase custa de 10 a 50 vezes mais e acerta menos.

**Os comandos que sustentam o sistema:**

- `/wrap` — fim de sessão. Aplica o **critério de durabilidade**: *se esta entrada sumisse, alguém lendo o código final repetiria o erro ou refaria uma investigação grande?* Se não, não escreve nada — é um resultado válido, não uma falha. Narrativa de sessão e "o que foi mudado" nunca passam (o git já registra). Divisão de trabalho: o **modelo da sessão**, com o contexto em cache, decide e redige no máximo uma entrada curta (julgamento); um **script** valida frontmatter, orçamento de tamanho, detecta duplicata por slug e tags e regenera os índices (mecânica).
- `/recall <tema>` — carga dirigida: grep no frontmatter (`tags`, `module`, `applies_when`, título), leitura dos primeiros ~30 linhas dos candidatos, leitura completa só dos relevantes, no máximo 5.
- `/idea <texto>` *(rev. 2)* — registro rápido e barato. O modelo escolhe slug e tags reusando o vocabulário do corpus; um script valida o frontmatter e regenera o índice. Não planeja nem avalia a ideia.
- `/refresh [escopo]` *(novo)* — manutenção contra o apodrecimento, adaptado do `ce-compound-refresh`. Cada entrada recebe um de cinco desfechos: **Keep, Update, Consolidate, Replace, Delete**. Não existe `_archived/`: o git é o arquivo. Idade sozinha não é obsolescência; afirmação não verificável não é falsa. Delete automático só quando a implementação sumiu, o problema sumiu e nenhuma entrada depende dela.

### 4.4 Regras de escrita das skills e do CLAUDE.md

`builderdev skills [--json]` inventaria os arquivos `SKILL.md` do projeto, do usuário e dos plugins instalados pelo Claude Code. A cópia em `.dev/.local/skills.md` é local e fica fora do contexto da sessão. `/setup` e `/plan` cruzam o inventário com a stack e registram `skill` e `why` por papel em `.dev/skills.yml`. Os papéis aceitos são `design`, `identidade-visual`, `ux`, `seguranca`, `performance`, `testes` e `docs`. Instalações variam por máquina, por isso o lint emite um aviso quando o vínculo não consta do inventário local.

Medidas pelas referências e aplicáveis a todo texto que o plugin coloca em contexto:

- **Corpo de skill ≤ ~8 KB, com o essencial no topo.** Truncamentos conhecidos preservam o começo: o Codex corta em 8.000 bytes; segundo o compound, o Claude Code reanexa após compactação só os primeiros ~5k tokens de cada skill (teto combinado ~25k).
- **Leitura obrigatória nomeada no ponto de uso**, não mencionada de passagem no início. O compound mediu que o Claude tende a ler todas as referências de uma skill logo no carregamento — a economia de "carregar sob demanda" precisa ser medida, não presumida.
- **Receita positiva para composição; proibição só para ação discreta.** "Não reescreva o spec" saiu pela culatra nos testes do superpowers; "sua mensagem deve conter (1)…(5)" funcionou. Listas de "red flags" e tripwires funcionam.
- **Ênfase em uma linha, não em várias.** "IMPORTANT" em tudo não destaca nada (guia oficial); "se houver 1% de chance você ABSOLUTAMENTE DEVE" empurrou tarefa trivial para cerimônia completa em 5/5 (eval do superpowers).
- **Se é validável por regex ou script, vira script.** Documentação fica para julgamento.
- **Autonomia, com parada declarada** *(rev. 4)*. Toda skill trata uma lacuna por um de três casos: o que dá para **derivar** dos arquivos é decidido sem comentar; o que dá para **inferir** é decidido e registrado (na seção `## Premissas` do plano ou do relatório); só o que não dá para derivar **e** é caro de reverter vira pergunta. Todo ponto em que a skill espera o usuário é escrito como `**Parada (<motivo>):** ...`, com um de quatro motivos:
  - `irreversivel`: a ação apaga ou sobrescreve algo que não volta pelo git;
  - `negocio`: o que o projeto faz e para quem, ou outra decisão que só o dono sabe;
  - `gosto`: escolha estética ou de preferência sem critério objetivo entre as opções;
  - `contradicao`: uma regra do projeto nega uma do plugin, ou o pedido nega o que está escrito.

  Fora do marcador, a skill não manda esperar, aguardar nem perguntar. Um teste (`tests/skills/paradas.test.ts`) confere o marcador, os motivos e o orçamento de paradas de cada skill.

### 4.5 Atualização dos projetos *(rev. 3)*

Hooks, CLI e skills rodam do plugin instalado (`${CLAUDE_PLUGIN_ROOT}`), então todo projeto usa sempre a versão mais recente deles. O que envelhece são as **cópias** que ficaram no projeto: `.dev/templates/plan.md`, as seções do `.dev/CLAUDE.md` que vêm do template (Como trabalhar, Memória do projeto, Fluxo de fases, Ao compactar), as regras do `.gitignore` e o bloco do git hook. Uma mudança no formato ou no fluxo só chega aos projetos em uso se alguém levar essas cópias adiante.

`.dev/builderdev.json`, versionado, guarda a versão do plugin e o hash do que ele entregou na última sincronização. Com três hashes (plugin, registrado, disco), cada item fica num de cinco estados: atual, desatualizado (o projeto não mexeu, o plugin mudou), editado (só o projeto mexeu), conflito (os dois mexeram) ou ausente. É a regra dos arquivos de configuração dos gerenciadores de pacote: **só se substitui sozinho o que o projeto não tocou.**

- `builderdev sync` é mecânica: compara, substitui os desatualizados, reinstala hook e `.gitignore` e registra os hashes. `--check` só compara.
- `/sync` é julgamento: para cada conflito, mostra as duas versões, propõe a fusão e grava só com aprovação.
- O `SessionStart` só **avisa** quando a versão do projeto difere da do plugin, numa linha e sem calcular hash. Nunca sincroniza sozinho: reescrever o `.dev/CLAUDE.md` na abertura quebraria a regra de arquivo auto-carregado imutável (§5, item 4) e mudaria arquivos versionados sem ninguém pedir.

A versão não fica no `CLAUDE.md`: ele é lido a cada turno, e o número não serve à IA durante o trabalho. Consequência para o release: **toda versão que muda um arquivo copiado sobe o `version` do `plugin.json`**, senão o aviso não aparece.

---

## 5. Mapa de economia de tokens

Em ordem de impacto, para o caso medido na seção 1:

1. **Índice + entradas curtas no lugar do monólito.** 10–25x na abertura de sessão. Sozinho justifica o plugin. Com o critério de durabilidade, o volume também cresce mais devagar.
2. **Hook `SessionStart` injetando o estado.** Branch, `git log -5`, `diff --stat`, fase ativa. Injetado direto na sessão (como faz o superpowers), com matcher `startup|clear|compact` para **reinjetar após compactação**. Geração custa zero tokens, leitura ~300, zero tool calls, e elimina cinco chamadas de reorientação.
3. **Tudo determinístico vira hook, não instrução.** "Rode o build ao final" é um hook `Stop` rodando o `verify` da fase — com a ressalva de que o Claude Code encerra o turno após 8 bloqueios consecutivos. Commit com trailer é `prepare-commit-msg`.
4. **Respeitar o cache de prompt.** O prefixo (system + `CLAUDE.md`) só é barato enquanto não muda; reescrevê-lo no meio da sessão invalida o cache inteiro. Daí a regra: **arquivo auto-carregado é imutável durante a sessão**; escrita vai para `.local/` e `memory/`, lidos sob demanda.
5. **Disciplina de subagente.** Só compensa quando o input é grande e o output é pequeno (varredura → conclusão). Regra prática: só spawna se a leitura esperada passa de ~20k tokens e a resposta cabe em 1k. Ao delegar, **passe caminhos, não conteúdo**. É o oposto dos plugins de quinze subagentes — o superpowers mede ~US$13 por execução com um subagente por tarefa.
6. **Contexto escopado por fase.** Garantido pelo campo `files:` e pela extração do bloco da fase ativa.
7. **Orçamento de tamanho versionado.** `index.md` ≤ 200 linhas, entrada ≤ 40 linhas, `CLAUDE.md` ≤ 150 linhas, corpo de skill ≤ 8 KB; o script do `/wrap` e o `builderdev lint` falham se estourar. Sem isso, o sistema regride ao estado atual em três meses.
8. **Roteamento de modelo: barateie mecânica, nunca julgamento.** Regenerar índice, validar formato e montar changelog vão para script ou modelo barato. Decidir o que vira memória, calibrar severidade e revisar ficam no modelo da sessão. Evidência: no superpowers, revisores baratos sinalizaram corretamente 0 de 10 defeitos plantados e defenderam os defeitos. Níveis nomeados semanticamente (extração / geração / teto), sem nome de modelo fixo no texto.
9. **Medição.** Hook que loga tokens por arquivo lido e resultados do `verify`. Sem número, a otimização é no escuro — e é essa métrica que alimenta a view de atividade dos agentes, se ela existir. Medir também **qualidade**, não só tokens: modelos fortes mascaram mudanças de prompt, e economizar tokens piorando o resultado passa despercebido.

---

## 6. Projeto 2 — Visualizador

### 6.1 O que ele é

Não é um Trello para desenvolvimento. **O board é uma projeção do estado do repositório.** Planos, memória, erros e git já são o banco de dados — hoje ilegíveis porque estão em arquivos de 185 KB. A plataforma é a camada de leitura humana da mesma estrutura que o plugin escreve.

O funil da §3.5 é a resposta a "e o gerenciamento de tarefas?": parece um kanban, mas é uma projeção. Nenhum card é arrastado, porque nenhuma coluna é estado escrito *(rev. 2)*.

Consequência de projeto: a UI define o formato. Cada seção fixa do plano (§3.2) existe porque tem um componente correspondente. Os dois projetos são um só contrato.

### 6.2 Arquitetura

```
builderdev watch  →  fs.watch em .dev/ + git log  →  parse  →  SQLite local (gitignored)
                                                                     ↓
                                                             UI web em localhost
                                                                     ↓
                                                   ação do usuário → escreve .md → git
```

O SQLite é **cache puro, 100% reconstruível dos arquivos e do git** (`builderdev reindex`), incluindo o status derivado das fases.

Isso elimina o risco clássico do modelo híbrido: não existe reconciliação, porque o banco nunca é fonte de nada. A IA edita o arquivo direto e o board acompanha — que é exatamente o comportamento necessário.

Multiusuário acontece pelo git: cada dev roda a sua instância local apontando para o clone, e o compartilhamento é o próprio repositório. Sem auth, sem infra, sem código saindo da máquina. A fase *ativa* é local de cada dev; *concluída* e *bloqueada* são globais, porque vêm do git.

### 6.3 As três views

**Planos como fluxo.** Montada a partir das seções fixas do plano:

| Parte do `.md` | Componente |
|---|---|
| `phases` + `needs` | Grafo: nós e arestas; cadeia linear quando não há `needs` |
| Status derivado (§3.3) | Cor do nó |
| Contexto | Cabeçalho do plano |
| Fora do escopo | Faixa fixa, visível em todas as fases |
| Restrições herdadas | Links que abrem a view de memória/erros |
| Objetivo | Resumo no card do nó |
| Escopo › Código / Interface / Testes | Abas do painel da fase |
| `files` | Lista de arquivos; após o commit, cada um abre seu diff |
| `verify` | Comandos com o último resultado registrado pelo hook `Stop` |
| Validação visual | Checklist de instruções |
| `commit_msg` / trailer | Mensagem sugerida; após o commit, link para o commit real |

É a view que precisa estar visualmente impecável — é ela que vende o produto.

**Memória e erros navegáveis.** Busca e filtro por `track`, `type`, `module` e `tags` sobre o frontmatter. A menos vistosa e a que resolve a dor comprovada de hoje. Inclui o relatório do `/refresh` (entradas marcadas como obsoletas).

**Mapa do projeto.** A única com risco real de virar diagrama bonito e mentiroso. Blindagem: **nós e arestas saem do código** (grafo de imports/dependências, determinístico); a IA escreve apenas o rótulo de intenção de cada módulo. A topologia nunca é inventada pelo modelo.

**Ideias e funil** *(rev. 2, fora da v1)*. Lista de ideias com busca por `tags` e `module`, e o funil da §3.5 como colunas derivadas. O campo "nova ideia" grava `.dev/ideas/<slug>.md`, como prevê a §6.2.

### 6.4 Concorrência

Mapeada a partir da awesome-list (detalhes em `referencias/concorrentes.md`): **feature-track** cobre boa parte da metade "memória no repo"; **plannotator** revisa planos no navegador, mas sem grafo nem status; **plasma-ai/wiki** gera índices de markdown de forma determinística. O que ninguém faz junto: plano como grafo com status derivado do git + memória com critério de durabilidade + hooks.

### 6.5 O que o painel escreve *(rev. 4)*

O painel deixa de ser só leitura, mas continua sem status editável: ele escreve só o que já era decisão do humano ou intenção declarada no plano, e o status segue saindo dos commits (§3.3).

| Escrita | O que grava | Por que não é status editável |
|---|---|---|
| Aprovar fase entregue | Commit vazio com `Plan-Approve: <plano>/<fase>`, o mesmo do `builderdev approve` | O status "concluída" continua derivado do trailer; o painel só cria o commit que o humano criaria no terminal |
| Rejeitar fase entregue | Motivo no topo da nota de retomada (`.dev/.local/notes/`) e a fase reativada, como o `builderdev reject` | Local: sem aprovação, a fase já não está concluída para ninguém |
| Meta e prioridade | As linhas `target` e `priority` do frontmatter, e só elas | São intenção no frontmatter (§3.1), não estado; o estado da meta (no prazo, em risco, atrasado) continua calculado |
| Commit da meta | `docs: meta do plano <id>`, só com o arquivo do plano, sem trailer | O histórico da linha `target` é o que mostra "meta adiada N vezes" |

Aprovar e Rejeitar ficam no painel da fase, ao lado da evidência (notas do commit, linha `Validado:`, arquivos fora do escopo e os itens `(humano)` do checklist), nunca numa lista.

O cabeçalho do plano informa o tipo e o nó de cada fase mostra seus portões. A tela de aprovação exibe a nota `Auditoria:` e destaca os portões sem resultado no commit mais recente.

**Proteção.** O servidor escuta só em `127.0.0.1` e aceita `POST` apenas com o `Host` do próprio painel, o `Origin` igual a ele e o token gerado a cada execução, entregue numa `<meta>` da página; qualquer falha é 403 sem detalhe. Isso barra outro site aberto no navegador e o DNS rebinding. Contra a IA, que roda na mesma máquina e poderia ler o token, valem duas camadas: o servidor iniciado numa sessão de agente recusa aprovar e rejeitar (a mesma recusa do CLI), e o hook `PreToolUse` nega comando de shell com as rotas `/phases/<fase>/approve` e `/reject`.

---

## 7. Ordem de construção

1. **Formato de plano + template + `builderdev lint` + `/plan`.** É o contrato entre os dois projetos; tudo depende dele. Validar o template reescrevendo 2–3 planos reais já existentes.
2. **Migração do MDT** *(o `atlas` está pausado)*. Quebrar `MEMORY.md`/`ERRORS.md` em entradas com frontmatter, aplicando o critério de durabilidade (espera-se descartar boa parte), e gerar os índices por script. **Medir o antes/depois** com `builderdev stats`, que lê os históricos de sessão já gravados pelo Claude Code (19 sessões do MDT como linha de base). Critérios combinados em 22/09/2026: tokens na abertura ≥ 10× menores (~38k → ≤ 4k), menos tool calls até a primeira edição útil, compactações iguais ou menores, e nenhum erro já registrado se repetindo. A migração do MDT para pywebview é o uso real que alimenta a comparação. Se o número não aparecer aqui, a tese está errada — e é melhor descobrir agora.
3. **Hooks + `/wrap`.** `SessionStart` (com reinjeção após compactação), `Stop` rodando `verify`, `prepare-commit-msg` com trailer. Fecha o ciclo: o sistema passa a se manter sozinho.
4. **`builderdev watch` + view de fluxo.** Só depois de existirem planos reais, com commits reais, para renderizar.
5. **`/refresh`.** Quando o corpus migrado tiver algumas semanas de uso.
6. **Ideias + funil derivado** *(rev. 2)*. Primeiro `.dev/ideas/`, `/idea`, `from_idea` e a view de ideias com escrita; depois o trailer `Closes-Idea` e o funil. Entra depois da view de fluxo; as primeiras escritas do painel chegaram antes, com a aprovação de fases (§6.5).
7. **Prioridade, meta e previsão** *(rev. 3)*. Primeiro o `sync` (§4.5), porque as fases seguintes mudam o template e o `.dev/CLAUDE.md` dos projetos em uso; depois `priority` e `target` no formato, ritmo e previsão do git, próximo passo e alertas, depois as notas da IA (§3.6). Não depende das ideias; o `priority` das ideias usa o mesmo enum quando elas chegarem.

O passo 2 é o teste da hipótese inteira e pode ser feito imediatamente.

---

## 8. Questões em aberto

**Resolvidas na revisão 1:**

- ~~Vocabulário de tags~~ → enum fechado para `type` + regra "reusar o valor do corpus" para campos abertos, validado por script (§4.1).
- ~~Política de arquivamento~~ → não há arquivamento: `/refresh` com cinco desfechos; o git é o arquivo (§4.3).
- ~~Formato de instrução por host~~ → parcialmente: manifestos nativos em vez de gerador (§4.2); falta verificar na documentação atual.

**Abertas:**

- Confirmar na documentação de cada host: formato de manifesto, eventos de hook e a substituição Gemini CLI → `agy`.
- Decidir se a view de atividade dos agentes (custo por sessão, arquivos tocados) entra na v1 ou espera a métrica do item 9 da seção 5.
- Medir se o carregamento sob demanda de fato economiza no Claude, dado que ele tende a ler referências antecipadamente (§4.4).
- Títulos do template em português: fixar o idioma ou aceitar sinônimos no parser?
- Como tratar planos que mudam no meio da execução: fases novas recebem o próximo id livre e ids nunca são renumerados (regra do compound) — falta decidir como a UI mostra fases removidas.
- Coexistência com a memória nativa do Claude Code: orientar, detectar duplicata ou ignorar?
- "Quem está fazendo o quê" entre devs: a fase ativa é local. Derivar das branches remotas com commits do plano, ou aceitar que o funil só mostra o estado global? *(rev. 2)*
- O `/recall` busca também em `.dev/ideas/`, ou ideias ficam só para o `/plan`? *(rev. 2)*

---

## 9. Referências

Análise completa das referências trazidas em `IDEAS.md` — o que cada uma oferece, o que vale trazer, o que não vale e por quê — em [`referencias/README.md`](referencias/README.md).
