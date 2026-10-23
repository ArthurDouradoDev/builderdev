---
id: v3-planejamento
title: Planejamento derivado - prioridade, meta, previsão e próximo passo
branch: feat/v3-planejamento
created: 2026-10-22
phases:
  - id: f1
    title: Versão do projeto e /sync
    files:
      - src/sync.ts
      - src/init.ts
      - src/git/hooks-install.ts
      - src/cli.ts
      - src/hooks/session-start.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/alerts.ts
      - src/dashboard/ui/
      - skills/sync/SKILL.md
      - skills/setup/SKILL.md
      - .dev/builderdev.json
      - dist/
      - tests/sync/
      - tests/init/
      - tests/hooks/
      - tests/dashboard/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: versão do BuilderDev no projeto e /sync"
  - id: f2
    title: Prioridade e meta no formato do plano
    files:
      - templates/plan.md
      - src/plan/lint.ts
      - src/plan/status.ts
      - src/cli.ts
      - skills/plan/SKILL.md
      - dist/
      - tests/plan/
    verify:
      - "npm run typecheck"
      - "npx vitest run tests/plan"
      - "npm run build"
    commit_msg: "feat: prioridade e meta no frontmatter do plano"
  - id: f3
    title: Ritmo e previsão derivados do git
    files:
      - src/plan/pace.ts
      - src/git/log.ts
      - src/plan/status.ts
      - src/cli.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/alerts.ts
      - src/dashboard/ui/
      - dist/
      - tests/plan/
      - tests/dashboard/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: previsão de entrega pelo ritmo das fases concluídas"
  - id: f4
    title: Próximo passo e alertas de andamento
    files:
      - src/plan/next.ts
      - src/plan/scope.ts
      - src/hooks/session-start.ts
      - src/dashboard/alerts.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/scan.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/ui/
      - dist/
      - tests/plan/
      - tests/hooks/
      - tests/dashboard/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: próximo passo sugerido e alertas de andamento"
  - id: f5
    title: Notas da IA no commit, nota de retomada e /panorama
    files:
      - src/commit-msg.ts
      - src/plan/notes.ts
      - src/hooks/session-start.ts
      - src/report.ts
      - src/cli.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/ui/
      - skills/wrap/SKILL.md
      - skills/panorama/SKILL.md
      - templates/CLAUDE.md
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: notas de fase no commit, nota de retomada e /panorama"
---

# Planejamento derivado - prioridade, meta, previsão e próximo passo

## Contexto

O painel da v2 mostra em que pé cada projeto está, mas não responde "o que eu faço agora?" nem "vai dar tempo?". Este plano acrescenta planejamento sem trazer estado editável:

- prioridade e meta entram no frontmatter e mudam raramente;
- a previsão sai do ritmo real das fases no git;
- a IA escreve só o que precisa de julgamento: o resumo da fase no commit e a nota de retomada.

As fases mudam arquivos que cada projeto copiou do plugin (o template do plano e o `.dev/CLAUDE.md`). Por isso a f1 cria antes o `/sync`, para os projetos já em uso receberem essas mudanças sem perder o que foi editado neles. As decisões estão na [CONCEPCAO §3.6](../../CONCEPCAO.md#36-prioridade-meta-e-previsão-rev-3) e na [§4.5](../../CONCEPCAO.md#45-atualização-dos-projetos-rev-3).

## Fora do escopo

- Status editável, arrastar cards, responsável por fase e qualquer escrita pela UI. O painel continua só lendo.
- Estimativa por fase (horas, pontos, tamanho). A previsão usa o ritmo observado.
- Burndown e gráficos históricos de velocidade.
- `priority` nas ideias: entra com `.dev/ideas/` (passo 6 da ordem de construção), com o mesmo enum.
- Previsão em dias úteis ou com calendário. Os dias são corridos.
- "Quem está fazendo o quê" entre devs (questão aberta da CONCEPCAO §8).
- Gerar o `/panorama` automaticamente ou guardar o texto dele.
- `/sync` automático: o `SessionStart` só avisa, nunca escreve. Também ficam de fora a migração do conteúdo dos planos e memórias (que o `lint` acusa) e o processo de release, ou seja, quando subir a versão.
- `/sync` dos shims de outros hosts (`AGENTS.md`, `GEMINI.md`).

## Restrições herdadas

Ainda não há entradas em `.dev/memory` neste repositório. Restrições que vêm da concepção e da v2-dashboard:

- **Estado derivado, nunca escrito:** `priority` e `target` são intenção, não status. Nada que muda a cada commit entra no plano ([CONCEPCAO §3.1](../../CONCEPCAO.md#31-frontmatter--o-que-a-máquina-consome)).
- **Uma implementação do status:** previsão, próximo passo e alertas partem de `planStatus` e `readPlanSteps`. A lógica pura fica em `src/plan/`, para o CLI, o hook e o painel usarem a mesma ([CONCEPCAO §3.3](../../CONCEPCAO.md#33-status-derivado)).
- **Arquivo auto-carregado é imutável na sessão; o contexto injetado tem teto:** o `SessionStart` ganha no máximo 4 linhas e continua dentro do `CONTEXT_MAX`. O `/sync` nunca reescreve o `.dev/CLAUDE.md` sozinho no meio de uma sessão ([CONCEPCAO §5](../../CONCEPCAO.md#5-mapa-de-economia-de-tokens), itens 2 e 4).
- **Julgamento no modelo da sessão, mecânica em script:** o texto das notas e a fusão de uma seção editada são da IA. Formato, tamanho, comparação e onde gravar são do script ([CONCEPCAO §5](../../CONCEPCAO.md#5-mapa-de-economia-de-tokens), item 8).
- **`dist/` é versionado; Windows primeiro:** `git` chamado sem shell, caminhos com espaço e com `\`, e comparação de arquivos sem diferenciar CRLF de LF.

## f1 · Versão do projeto e /sync

### Objetivo

Cada projeto passa a registrar em `.dev/builderdev.json` a versão do BuilderDev com que foi montado e o que recebeu do plugin. O `builderdev sync` compara isso com o plugin instalado e atualiza o que é seguro. O `/sync` resolve com o usuário o que foi editado no projeto. A sessão e o painel avisam quando o projeto ficou para trás.

### Escopo

#### Código

- **`.dev/builderdev.json`**, versionado no git (as cópias também são, e todos os devs as compartilham). Muda só no `init`, no `/setup` e no `sync`:

  ```json
  {
    "version": "0.2.0",
    "synced": "2026-10-22",
    "managed": {
      ".dev/templates/plan.md": "sha256:9f2c…",
      ".dev/CLAUDE.md#Como trabalhar": "sha256:41ab…",
      ".dev/CLAUDE.md#Fluxo de fases": "sha256:7d0e…"
    }
  }
  ```

  `managed` guarda o hash do que o plugin entregou na última vez, não do que está no disco. É ele que separa "o projeto não mexeu" de "o projeto editou".
- **`src/sync.ts`:**
  - `pluginVersion()` lê o `version` de `.claude-plugin/plugin.json`, ao lado da pasta `templates/` (mesma regra de `pluginTemplatesDir`);
  - `managedItems(templatesDir)` lista o que o plugin entrega ao projeto:
    - `.dev/templates/plan.md` inteiro;
    - as seções `## Como trabalhar`, `## Memória do projeto`, `## Fluxo de fases` e `## Ao compactar` do `.dev/CLAUDE.md`, encontradas pelo título como no template. `## Comandos` e `## Contexto do projeto` são do projeto e nunca entram na conta;
  - o hash é calculado com LF e sem espaço no fim das linhas;
  - `checkSync(root)` dá a cada item um estado, comparando três hashes: o do plugin, o registrado e o do disco.

    | Estado | Condição | O que o `sync` faz |
    |---|---|---|
    | `atual` | disco = plugin | nada |
    | `desatualizado` | disco = registrado ≠ plugin | substitui |
    | `editado` | disco ≠ registrado, plugin = registrado | nada: a edição é do projeto |
    | `conflito` | disco ≠ registrado ≠ plugin | nada: vai para o `/sync` |
    | `ausente` | arquivo ou seção não existe | cria o arquivo; seção ausente vai para o `/sync` |

    Sem registro (projeto anterior a esta versão), disco igual ao plugin vira `atual`, e qualquer diferença vira `conflito`. Na dúvida, nada é sobrescrito;
  - verifica também, como itens à parte, as regras do `.gitignore` (`IGNORED` do `init`) e o bloco do `prepare-commit-msg` (`isHookInstalled` mais a comparação do bloco com `HOOK_BLOCK`). O hook é de cada clone, por isso não entra em `managed`;
  - `applySync(root)` aplica só `desatualizado`, arquivo `ausente`, `.gitignore` e hook (`installHook`). Grava os hashes do plugin para os itens atualizados ou já `atual`. Itens em `editado` mantêm o registro; os em `conflito` também. Devolve uma linha por mudança;
  - `version` só passa para a do plugin quando não sobra pendência (conflito ou seção ausente). Até lá fica a anterior, ou `null` num projeto sem registro, e o aviso continua;
  - `keep` (`--keep <item>` ou `--keep-all`) resolve um item pendente mantendo a versão do projeto. Registra o hash do plugin, ou uma marca de "retirado", para uma seção que o projeto não quer, e o item passa a `editado` até o plugin mudar de novo. O `/setup` usa `--keep-all` para as seções que acabou de adaptar.
  - `hookStatus` em `src/git/hooks-install.ts` diz se o bloco instalado é igual ao `HOOK_BLOCK`.
- **`src/init.ts`:** cria `.dev/builderdev.json` quando não existe, registrando a versão e os itens que acabou de copiar.
- **`src/cli.ts`:** `builderdev sync [--check] [--json] [--keep <item>] [--keep-all]`. Com `--check`, só compara e sai com código 1 se houver item que não esteja `atual` ou `editado` (serve para CI). Entra no `USAGE`.
- **`src/hooks/session-start.ts`:** quando o `version` do projeto é diferente do plugin, ou o arquivo não existe num projeto com `.dev/`, entra uma linha no cabeçalho: `Aviso: projeto no builderdev 0.2.0, plugin 0.3.0; /builderdev:sync compara e atualiza`. Ela só compara versões, sem hash, para não custar nada a cada sessão.
- **`src/dashboard/builderdev.ts` e `alerts.ts`:** `BuilderdevInfo` ganha `version` (do projeto) e `pluginVersion`. Nova regra `builderdev-desatualizado` (info): as duas diferem, ou o projeto não tem o arquivo.
- **`skills/sync/SKILL.md`** (`disable-model-invocation: true`), em cinco passos:
  1. rodar `builderdev sync --check --json` e mostrar a tabela de estados;
  2. rodar `builderdev sync` para o que é seguro;
  3. para cada `conflito` e seção `ausente`, mostrar a versão do projeto e a do plugin lado a lado. Propor uma fusão que mantenha as regras do projeto e traga o que o plugin mudou, e gravar só com a aprovação do usuário. Depois rodar `builderdev sync` de novo para registrar o hash;
  4. rodar `builderdev lint` e `builderdev reindex`: uma versão nova pode trazer regra nova de formato, e o que o lint apontar nos planos vai para o relatório, sem ser corrigido aqui;
  5. reportar o que mudou e lembrar de commitar `.dev/builderdev.json` junto com os arquivos atualizados.

  Avisa que o `.dev/CLAUDE.md` novo vale a partir da próxima sessão.
- **`skills/setup/SKILL.md`:** no passo 9, depois do `hooks install`, rodar `builderdev sync` para registrar os hashes do `.dev/CLAUDE.md` que o `/setup` acabou de montar.
- **`.dev/builderdev.json` deste repositório:** gerado com `builderdev sync` ao final da fase.

#### Interface

```
$ builderdev sync --check
builderdev 0.2.0 → 0.3.0 (sincronizado em 22/10/2026)
  .dev/templates/plan.md              desatualizado   o sync substitui
  .dev/CLAUDE.md#Como trabalhar       atual
  .dev/CLAUDE.md#Fluxo de fases       conflito        editado aqui e no plugin: /builderdev:sync
  .dev/CLAUDE.md#Ao compactar         editado         mantido
  .gitignore                          atual
  git hook prepare-commit-msg         ausente         o sync instala
2 para atualizar, 1 conflito
```

No painel, o card mostra a linha discreta `builderdev 0.2.0 · plugin 0.3.0 · /builderdev:sync`.

#### Testes

- `tests/sync/sync.test.ts`, em projetos temporários criados com `init` e um `templatesDir` de fixture com duas versões:
  - os cinco estados, um caso cada, montados com a combinação certa dos três hashes;
  - projeto sem `builderdev.json`: igual ao plugin vira `atual`, diferente vira `conflito`, e o `applySync` não toca nele;
  - a diferença só de CRLF/LF não conta como edição;
  - `## Comandos` editado não aparece em nenhum item;
  - `applySync` substitui o `desatualizado`, mantém o `conflito` e grava os hashes certos; uma segunda chamada não muda nada;
  - `--check` sai com 1 quando há `desatualizado` ou `conflito` e com 0 quando só há `atual` e `editado`.
- `tests/sync/init.test.ts`: `init` cria o `builderdev.json` com a versão e o hash do template; rodar de novo não o altera.
- `tests/hooks/session-start.test.ts`: versão diferente gera a linha de aviso; versão igual, não; projeto sem o arquivo também avisa.
- `tests/dashboard/alerts.test.ts`: a regra `builderdev-desatualizado`.

### Validação visual

- Rodar `builderdev sync --check` neste repositório, que ainda não tem `builderdev.json`: o `.dev/templates/plan.md` e as seções do `.dev/CLAUDE.md`, se existirem, aparecem como `atual` ou `conflito`, e nada foi escrito.
- Rodar `builderdev sync` e abrir o `.dev/builderdev.json`: a versão é a do `plugin.json` e há um hash por item.
- Editar uma linha da seção `## Fluxo de fases` no `templates/CLAUDE.md` do plugin, sem mexer no projeto, e rodar `--check`: a seção aparece `desatualizado`. Editar também no projeto: vira `conflito`. Desfazer as duas.
- Subir a versão em `.claude-plugin/plugin.json` para `0.3.0` numa cópia de teste e abrir uma sessão nova: o contexto traz a linha de aviso. O painel mostra a linha `builderdev 0.2.0 · plugin 0.3.0`.
- Rodar `/builderdev:sync` com um conflito montado: a skill mostra as duas versões, propõe a fusão e só grava depois da aprovação.
- Num projeto migrado pelo `/setup` (o MDT, se já estiver), rodar só `builderdev sync --check` e anotar quantos conflitos aparecem. É a medida de quanto a primeira sincronização vai pedir.

## f2 · Prioridade e meta no formato do plano

### Objetivo

O plano passa a aceitar dois campos opcionais no frontmatter: `priority` (alta, media ou baixa) e `target` (a data que se quer cumprir). O lint valida os dois, o `/plan` pergunta por eles e o `builderdev status` mostra.

### Escopo

#### Código

- **`templates/plan.md`:** dois campos comentados depois de `created`:

  ```yaml
  # priority: alta              # opcional: alta | media | baixa; muda raramente
  # target: AAAA-MM-DD          # opcional: meta de entrega, não prazo de fase
  ```

  É a primeira mudança no template depois da f1. Os projetos a recebem pelo `builderdev sync`.
- **`src/plan/lint.ts`:**
  - `priority-invalid` (erro): `priority` presente e fora de `alta | media | baixa`. O valor fica sem acento, como os status no JSON, e a mensagem sugere `media` quando vier `média`;
  - `target-invalid` (erro): `target` presente e não é uma data `AAAA-MM-DD` válida. O `yaml` lê data sem aspas como `Date`, e os dois casos são aceitos;
  - `target-before-created` (aviso): `target` anterior a `created`;
  - `PRIORITIES` exportado, junto de `COMMIT_TYPES`.
- **`src/plan/status.ts`:** `PlanStatus` ganha `priority: Priority | null` e `target: string | null` (sempre `AAAA-MM-DD`), lidos do frontmatter. Valor inválido vira `null`, porque quem acusa é o lint. `PRIORITY_LABEL` dá a forma exibida (`média`).
- **`src/cli.ts`:** o cabeçalho do `builderdev status` mostra os campos presentes: `v3-planejamento · Planejamento derivado ... · alta · meta 15/11/2026`. O `--json` inclui `priority` e `target`.
- **`skills/plan/SKILL.md`:** um item em "O plano pronto tem". Use `priority` e `target` só se a conversa os definiu. Se não, pergunte uma vez ao final ("Há prioridade ou data-meta para este plano?") e omita os dois se a resposta for não. Não invente uma data.

#### Interface

```
$ builderdev status v3-planejamento
v3-planejamento · Planejamento derivado - prioridade, meta, previsão e próximo passo · alta · meta 15/11/2026
  f1  concluída  Versão do projeto e /sync                 a1b2c3d
  f2  pendente   Prioridade e meta no formato do plano
  f3  bloqueada  Ritmo e previsão derivados do git         aguarda f2
  ...
```

#### Testes

- `tests/plan/lint.test.ts`:
  - `priority: alta`, `media` e `baixa` passam;
  - `priority: urgente` e `priority: média` dão `priority-invalid`, e a mensagem do segundo sugere `media`;
  - `target: 2026-11-15` com e sem aspas passa;
  - `target: 2026-02-30` e `target: amanhã` dão `target-invalid`;
  - `target` antes de `created` dá o aviso;
  - plano sem os dois campos continua sem nenhum problema novo.
- `tests/plan/status.test.ts`: `priority` e `target` lidos; valor inválido vira `null`.

### Validação visual

- Acrescentar `priority: alta` e `target: 2026-11-15` a este plano e rodar `builderdev status v3-planejamento`: o cabeçalho mostra "alta · meta 15/11/2026".
- Trocar para `priority: média` e rodar `builderdev lint`: o erro sugere `media`. Desfazer.
- Rodar `builderdev lint` em `.dev/plans/`: a `v1-nucleo` e a `v2-dashboard`, sem os campos, continuam com 0 erros.
- Rodar `builderdev sync --check`: o `.dev/templates/plan.md` aparece `desatualizado`. Rodar `builderdev sync` e conferir que ele recebeu os dois campos comentados.
- Abrir `templates/plan.md` e conferir que os comentários dos campos novos são claros para quem nunca viu o formato.

## f3 · Ritmo e previsão derivados do git

### Objetivo

Calcular quanto tempo as fases levam de verdade neste projeto e, com isso, prever quando cada plano termina. Com meta, o plano aparece como no prazo, em risco ou atrasado, no `status` e no painel. Sem histórico suficiente, o painel diz isso em vez de inventar.

### Escopo

#### Código

- **`src/git/log.ts`:** `commitDates(cwd, hashes)` devolve `Map<hash, ISO>` com a data do commit (`%cI`). Usa `git log --no-walk` em lotes de 200 hashes, como o `plan-view.ts`, que passa a reusar esta função.
- **`src/plan/pace.ts`**, funções puras com `now` injetado:
  - `phaseDurations(plans, dates)`: para cada fase concluída, `fim` é a data do commit mais antigo com o trailer da fase. `início` é o maior `fim` entre os `dependsOn`; fase sem dependência começa no `created` do plano. A fase sem início conhecido fica de fora. Durações em dias corridos, com fração;
  - `projectPace(durations)`: mediana das últimas `PACE_SAMPLE = 10` fases concluídas do projeto, de todos os planos. Com menos de `PACE_MIN = 3`, devolve `null`;
  - `forecast(plan, pace, active, now)`: cada fase não concluída conta como `pace`, e a fase ativa conta como `max(0, pace - dias desde startedAt)`. A previsão é `now` mais a soma. Assume um dev, fases em sequência; o paralelismo de `needs` não encurta a previsão;
  - `deadlineStatus(plan, forecast, now)`: `concluido` | `sem-meta` | `no-prazo` | `em-risco` (previsão depois da meta) | `atrasado` (hoje depois da meta, com fase pendente) | `sem-historico` (tem meta, não tem ritmo);
  - limites exportados como constantes, sem configuração.
- **`src/plan/status.ts`:** nada muda em `planStatus`. A previsão é uma camada por cima, para o `status` simples continuar sem custo extra de git.
- **`src/cli.ts`:** `builderdev status` mostra uma linha a mais por plano com meta ou ritmo, por exemplo `previsão 18/11 · em risco (meta 15/11) · ritmo 2,5 dias/fase`. O `--json` inclui `pace` e `forecast`.
- **`src/dashboard/builderdev.ts`:** `PlanSummary` ganha `priority`, `target`, `forecast` e `deadline`. `BuilderdevInfo` ganha `pace`.
- **`src/dashboard/plan-view.ts`:** `PlanView` ganha os mesmos campos; cada `PhaseView` concluída ganha `durationDays`.
- **`src/dashboard/alerts.ts`:** regras novas:
  - `plano-atrasado` (atenção): `deadline === 'atrasado'`;
  - `plano-em-risco` (atenção): `deadline === 'em-risco'`.
- **`src/dashboard/ui/`:**
  - card: na linha do plano atual, um selo de prioridade e o estado da meta (`● em risco · meta 15/11`);
  - página do projeto: cada plano mostra prioridade, meta e previsão;
  - página do plano: o cabeçalho ganha "meta 15/11 · previsão 18/11 · em risco", e o nó concluído mostra a duração ("2,1 dias").

#### Interface

```
┌───────────────────────────────────────────┐
│ betterdev                     ● atenção   │
│ feat/v3-planejamento · há 20 min          │
│ v3-planejamento · alta                    │
│ ████░░░░░░░░  2/5 fases                   │
│ ▲ em risco: previsão 18/11, meta 15/11    │
│ ativa: f3 · Ritmo e previsão derivados... │
└───────────────────────────────────────────┘
```

- `sem-historico`: "meta 15/11 · previsão depois de 3 fases concluídas", em tom neutro.
- O estado da meta usa texto e cor, nunca só cor. "atrasado" e "em risco" usam a cor de atenção da f1 da v2.

#### Testes

- `tests/plan/pace.test.ts`, com datas fixas:
  - cadeia linear: a duração de f2 vai do fim de f1 até o fim de f2, e a de f1 conta a partir de `created`;
  - `needs` paralelo: f4 depende de f2 e f3 e começa no fim da mais tardia;
  - fase com dois commits usa o mais antigo;
  - mediana com 2 fases dá `null`; com 3, 4 e 11 fases, a mediana certa (11 usa as 10 mais recentes);
  - previsão com fase ativa iniciada há mais tempo que o ritmo conta 0 para ela;
  - os seis valores de `deadlineStatus`, incluindo a meta exatamente hoje (`no-prazo`).
- `tests/git/log.test.ts`: `commitDates` com 250 hashes (dois lotes) num repositório real; hash inexistente fica fora do mapa sem lançar erro.
- `tests/dashboard/alerts.test.ts`: um caso por regra nova.
- `tests/dashboard/builderdev.test.ts`: a fixture da v2 com `target` num dos planos traz `forecast` e `deadline`.

### Validação visual

- Rodar `builderdev status` neste repositório: a `v1-nucleo` e a `v2-dashboard` dão um ritmo. Conferir à mão duas durações contra `git log --format="%h %cI %s"` (do fim de uma fase até o fim da seguinte).
- Dar a este plano uma meta para daqui a 2 dias: o painel mostra "em risco". Mudar para daqui a um mês: "no prazo". Mudar para ontem: "atrasado", com o alerta de atenção.
- Num repositório de teste com uma só fase concluída, o card mostra "previsão depois de 3 fases concluídas", sem número inventado.
- Abrir a página da `v1-nucleo`: cada nó concluído mostra a duração, e os números parecem plausíveis para quem fez o trabalho.
- Ver card e cabeçalho em tema claro e escuro: o estado da meta é legível pelo texto.

## f4 · Próximo passo e alertas de andamento

### Objetivo

Responder "o que fazer agora?". O painel ganha, no topo, a lista das fases que podem começar, ordenada por prioridade e pressão da meta. Novos alertas apontam fase parada, plano parado e mudança fora dos arquivos da fase. A sessão do Claude já começa com uma linha dizendo o próximo passo.

### Escopo

#### Código

- **`src/plan/next.ts`:** `nextPhases(plans, pace, active, now)`, função pura. Devolve as fases `pendente` sem `blockedBy` e a fase ativa (sempre primeiro), cada uma com plano, título, prioridade, meta e `deadline`. Ordem:
  1. ativa;
  2. `deadline` `atrasado`, depois `em-risco`;
  3. `priority` alta > media > baixa > sem prioridade;
  4. folga (`target - forecast`), menor primeiro; sem meta vai para o fim;
  5. `created` do plano, mais antigo primeiro; depois a ordem do YAML.

  Só a primeira fase liberada de cada plano entra, para um plano grande não tomar a lista.
- **`src/plan/scope.ts`:** `outOfScope(files, changed)` devolve os caminhos alterados que não batem com nenhum item de `files`. Um item terminado em `/` cobre a pasta inteira; os outros, só o caminho exato. A comparação usa `/` e não diferencia maiúsculas no Windows. `.dev/` e `dist/` sempre ficam de fora da conta.
- **`src/dashboard/alerts.ts`:** regras novas, com os limites em constantes:
  - `fase-parada` (atenção): há fase ativa há mais de `STALLED_PHASE_MS = 3 dias` e a última atividade do projeto é anterior a esse limite;
  - `plano-parado` (info): plano com fase pendente, sem commit `Plan-Step` dele há mais de `IDLE_PLAN_MS = 14 dias` e sem nenhuma fase ativa;
  - `fora-do-escopo` (info): mudanças sem commit fora dos `files` da fase ativa. A mensagem diz quantos arquivos e cita o primeiro.
- **`src/dashboard/builderdev.ts` e `scan.ts`:** `BuilderdevInfo` ganha `next` (as 3 primeiras do projeto). O `Scan` ganha `next`, juntando as listas de todos os projetos na mesma ordem, com o nome do projeto em cada item e no máximo 8.
- **`src/dashboard/plan-view.ts`:** cada `PhaseView` concluída ganha `outOfScope`: os arquivos dos commits da fase (`git show --name-only --format=` em cada hash) que estão fora dos `files` declarados.
- **`src/hooks/session-start.ts`:** no cabeçalho, logo depois das linhas da fase, no máximo duas linhas:
  - sem fase ativa: `Próximo: <plano>/<fase> - <título> (alta · meta em 4 dias)`, ou nada se a lista estiver vazia;
  - `Atenção:` com até 2 alertas de atenção de planejamento (`plano-atrasado`, `plano-em-risco`, `fase-parada`), separados por ` · `.

  O cálculo é o de `src/plan/`, sem chamar o painel. As linhas entram antes do diff e dos índices, então são as últimas a sofrer corte.
- **`src/dashboard/ui/`:**
  - `next.ts`: faixa "Agora" no topo da tela geral, acima da faixa de resumo;
  - painel da fase: bloco "Fora do escopo" com os arquivos, quando a lista não está vazia.

#### Interface

Faixa "Agora" na tela geral:

```
Agora
 ● betterdev   v3-planejamento/f3 · Ritmo e previsão...   ativa · alta · em risco
   MDT         pywebview/f3 · Ponte de eventos             alta · meta em 9 dias
   atlas       e4-comparacao/f2 · Endpoint de diff A/B     media
```

- Cada linha leva ao grafo do plano com a fase selecionada (`#/p/<projeto>/<plano>/<fase>`).
- Lista vazia: "Nenhuma fase liberada. Planeje a próxima com /plan."
- Telas estreitas: o projeto vai para cima do título e os selos para baixo.

Contexto da sessão, sem fase ativa:

```
[builderdev] branch main · nenhuma fase ativa (planos: builderdev status)
Próximo: v3-planejamento/f3 - Ritmo e previsão derivados do git (alta · meta em 4 dias)
Atenção: v3-planejamento em risco: previsão 18/11, meta 15/11
```

#### Testes

- `tests/plan/next.test.ts`: cada critério de ordem isolado; a ativa sempre primeiro; uma fase por plano; fase bloqueada nunca entra; lista vazia.
- `tests/plan/scope.test.ts`: pasta com `/` cobre arquivos aninhados; arquivo exato; `src\dashboard\x.ts` bate com `src/dashboard/`; maiúsculas no Windows; `.dev/` e `dist/` ignorados.
- `tests/dashboard/alerts.test.ts`: as três regras novas no limite (3 dias exatos não alerta).
- `tests/hooks/session-start.test.ts`:
  - sem fase ativa, aparece a linha `Próximo:`;
  - com fase ativa, a linha não aparece;
  - com plano atrasado, aparece a linha `Atenção:`;
  - com um índice enorme, as linhas novas e o aviso de versão da f1 sobrevivem ao corte, e o total fica dentro de `CONTEXT_MAX`.
- `tests/dashboard/plan-view.test.ts`: commit de fase que mexe num arquivo fora de `files` aparece em `outOfScope`.

### Validação visual

- Abrir o painel na pasta `Projetos`: a faixa "Agora" mostra a fase ativa do `betterdev` primeiro, e cada linha leva ao nó certo.
- `builderdev stop` e abrir uma sessão nova do Claude neste repositório: o contexto injetado traz a linha `Próximo:` apontando para a fase liberada certa. `builderdev start` de volta.
- Com fase ativa, editar um arquivo fora dos `files` dela (um `README.md`) e voltar ao painel: o card mostra o alerta "fora do escopo". Desfazer.
- Abrir a página da `v2-dashboard` e conferir se alguma fase concluída mostra arquivos fora do escopo. Se mostrar, olhar o commit e decidir se o alerta está certo. É a primeira medida real de quanto as fases fogem do plano.
- Ver a faixa "Agora" com a janela estreita: nada transborda.

## f5 · Notas da IA no commit, nota de retomada e /panorama

### Objetivo

A IA passa a registrar o que só ela sabe explicar. O commit que fecha a fase leva três linhas: o que foi feito, os desvios do plano e o que ficou pendente. A fase em andamento ganha uma nota local de retomada. O `/panorama` escreve, sob demanda, um parágrafo sobre o estado real do projeto a partir desses dados.

### Escopo

#### Código

- **Notas no commit** (`src/commit-msg.ts`, `src/plan/notes.ts`, `templates/CLAUDE.md`):
  - o commit da fase ganha, no corpo e antes do trailer, até três linhas com prefixo fixo, cada uma com até 200 caracteres. Linha que não se aplica é omitida:

    ```
    Feito: varredura e cards com git; cache ficou de fora (580 ms com 14 projetos)
    Desvios: gitAsync ganhou env para o teste do upstream
    Pendente: tema escuro do grafo com contraste baixo nas arestas
    ```

  - `templates/CLAUDE.md`, em "Fluxo de fases": o commit da fase leva essas linhas, escritas pela IA a partir da sessão e mostradas ao humano junto com o checklist, antes de commitar. A seção é gerenciada pelo `sync` da f1, que leva a mudança aos projetos;
  - `prepareCommitMsg`: quando preenche o `commit_msg` numa mensagem vazia, acrescenta as três linhas como comentário (`# Feito:` ...), para quem commita à mão. Comentário some no commit e não muda nada para quem não usa;
  - `src/plan/notes.ts`: `parsePhaseNotes(body)` lê as três linhas do corpo do commit, sem diferenciar maiúsculas e aceitando `Desvio:`. `notesFor(cwd, hashes)` lê os corpos (`%B`) numa chamada só.
- **Nota de retomada** (`skills/wrap/SKILL.md`, `src/hooks/session-start.ts`):
  - `/wrap` ganha um passo depois do registro da memória: com fase ativa, sobrescreve `.dev/.local/notes/<plano>--<fase>.md` com até 8 linhas (onde parou, próximo passo, o que trava e a confiança, alta, média ou baixa, de que a fase fecha como está no plano). Sem fase ativa, pula. A nota é local de propósito: é retomada, não registro, e não passa pelo critério de durabilidade;
  - `builderdev lint` acusa nota com mais de 8 linhas (`note-too-long`, aviso);
  - `SessionStart`: com fase ativa e nota existente, injeta a nota depois da linha de verificação, com até 600 caracteres e o marcador de corte do padrão.
- **`/panorama`** (`src/report.ts`, `src/cli.ts`, `skills/panorama/SKILL.md`):
  - `builderdev report [--json]` junta, de forma determinística e em até 4000 caracteres:
    - planos com progresso, prioridade, meta, previsão e ritmo;
    - a lista do próximo passo e os alertas;
    - a nota de retomada;
    - as notas dos últimos 5 commits de fase;
    - os arquivos fora do escopo;
    - a situação do `sync` (versão do projeto e do plugin).

    Sem IA e sem gravar nada;
  - `skills/panorama/SKILL.md` (`disable-model-invocation: true`) roda o `report` e escreve até 3 parágrafos curtos: onde o projeto está, o maior risco com a evidência que o sustenta e o que fazer a seguir. Cita só o que está no relatório e responde no chat, sem gravar arquivo. O nome evita o `/status` nativo do Claude Code.
- **Painel** (`src/dashboard/plan-view.ts`, `src/dashboard/builderdev.ts`, `src/dashboard/ui/`):
  - no painel da fase concluída, o bloco "Commit" mostra Feito, Desvios e Pendente acima da lista de commits;
  - "Pendente" de fase concluída também aparece no cabeçalho do plano, numa lista "Ficou para depois", porque é o que mais se perde;
  - o card da fase ativa mostra a primeira linha da nota de retomada e a confiança.

#### Interface

```
$ builderdev report
v3-planejamento · alta · 3/5 fases · meta 15/11 · previsão 18/11 (em risco) · ritmo 2,5 dias/fase
próximo: f4 · Próximo passo e alertas de andamento
alertas: plano-em-risco
nota (f4): parou no cálculo de folga; travado em como tratar plano sem meta · confiança média
últimas fases: f3 Feito: ... · Pendente: ...
builderdev: projeto 0.3.0 · plugin 0.3.0
```

Card com nota de retomada:

```
│ ativa: f4 · Próximo passo e alertas...    │
│ ✎ parou no cálculo de folga · conf. média │
```

#### Testes

- `tests/plan/notes.test.ts`: as três linhas; linha omitida; `desvio:` aceito; corpo sem notas devolve vazio; linha com mais de 200 caracteres é cortada na leitura.
- `tests/commit-msg.test.ts`: mensagem vazia recebe `commit_msg` mais as três linhas comentadas, e o commit final não as contém; mensagem já escrita não ganha comentário.
- `tests/hooks/session-start.test.ts`: nota injetada com fase ativa; nota de 2000 caracteres cortada em 600 com marcador; sem fase ativa, nota ignorada.
- `tests/report.test.ts`: o relatório da fixture fica dentro de 4000 caracteres e contém meta, próximo passo e as notas; `--json` tem as mesmas chaves.
- `tests/dashboard/plan-view.test.ts`: fase concluída com notas no commit traz `notes`; "Ficou para depois" junta os `Pendente` das fases.

### Validação visual

- Fechar a f4 deste plano com o fluxo novo: a IA mostra as três linhas junto com o checklist antes de commitar, e `git log -1` mostra as linhas antes do `Plan-Step`.
- Abrir o painel da f4 concluída: Feito, Desvios e Pendente aparecem no bloco "Commit", e o Pendente aparece em "Ficou para depois".
- Rodar `builderdev sync --check` neste repositório: a seção `## Fluxo de fases` do `.dev/CLAUDE.md` aparece `desatualizado` ou `conflito`. Rodar `/builderdev:sync` e conferir que a instrução das notas chegou.
- Rodar `/wrap` com a f5 ativa e abrir `.dev/.local/notes/`: a nota tem até 8 linhas e diz onde parou. Abrir uma sessão nova e conferir que a nota veio no contexto.
- Rodar `/panorama`: o texto cita a meta e o risco que o `builderdev report` mostra e não afirma nada que não esteja nele. Comparar os dois lado a lado.
- `git commit` sem `-m` com fase ativa: o editor abre com o `commit_msg` e as três linhas comentadas.
