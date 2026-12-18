---
id: v4-autonomia
title: Autonomia da IA, validação humana e tipos de plano
branch: feat/v4-autonomia
created: 2026-11-11
priority: alta
target: 2026-11-18
phases:
  - id: f1
    title: Regra de autonomia nas skills e no template
    files:
      - CONCEPCAO.md
      - templates/CLAUDE.md
      - templates/plan.md
      - skills/setup/
      - skills/sync/SKILL.md
      - skills/plan/SKILL.md
      - tests/skills/
      - tests/migrate/setup-skill.test.ts
      - dist/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: regra de autonomia nas skills e no template"
  - id: f2
    title: Fase entregue e fase concluída com aprovação humana
    files:
      - CONCEPCAO.md
      - src/git/log.ts
      - src/plan/status.ts
      - src/plan/approve.ts
      - src/plan/record.ts
      - src/commit-msg.ts
      - src/plan/lint.ts
      - src/plan/pace.ts
      - src/plan/next.ts
      - src/state.ts
      - src/report.ts
      - src/sync.ts
      - src/cli.ts
      - src/hooks/guard.ts
      - src/hooks/session-start.ts
      - hooks/hooks.json
      - src/dashboard/alerts.ts
      - src/dashboard/builderdev.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/ui/
      - templates/CLAUDE.md
      - templates/plan.md
      - .dev/builderdev.json
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: fase entregue pela IA e concluída só com aprovação humana"
  - id: f3
    title: Fase ativa automática, checklist dividido e skills disparáveis
    files:
      - src/git/hooks-install.ts
      - src/post-commit.ts
      - src/state.ts
      - src/plan/notes.ts
      - src/hooks/session-start.ts
      - src/report.ts
      - src/sync.ts
      - src/cli.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/ui/
      - skills/plan/SKILL.md
      - skills/panorama/SKILL.md
      - skills/sync/SKILL.md
      - skills/wrap/SKILL.md
      - templates/CLAUDE.md
      - templates/plan.md
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: fase ativa automática, checklist auto/humano e skills disparáveis pela IA"
  - id: f4
    title: Escrita no painel - validar fases e editar a meta
    files:
      - CONCEPCAO.md
      - src/dashboard/server.ts
      - src/dashboard/write.ts
      - src/plan/edit.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/scan.ts
      - src/dashboard/ui/
      - dist/
      - tests/dashboard/
      - tests/plan/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: painel aprova e rejeita fases e edita meta e prioridade"
  - id: f5
    title: Tipos de plano e portões de auditoria
    needs: [f1]
    files:
      - CONCEPCAO.md
      - templates/plan.md
      - templates/types/
      - templates/gates/
      - src/plan/types.ts
      - src/plan/gates.ts
      - src/plan/lint.ts
      - src/plan/notes.ts
      - src/plan/brief.ts
      - src/plan/status.ts
      - src/cli.ts
      - src/dashboard/alerts.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/ui/
      - skills/plan/SKILL.md
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: tipos de plano com perfil e portões de auditoria por fase"
  - id: f6
    title: Índice de skills, papéis e biblioteca de referências
    needs: [f5]
    files:
      - CONCEPCAO.md
      - src/skills/index.ts
      - src/skills/roles.ts
      - src/memory/reindex.ts
      - src/memory/recall.ts
      - src/memory/schema.ts
      - src/memory/lint.ts
      - src/plan/lint.ts
      - src/plan/brief.ts
      - src/hooks/session-start.ts
      - src/init.ts
      - src/cli.ts
      - skills/setup/
      - skills/plan/SKILL.md
      - templates/plan.md
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: índice de skills, papéis por projeto e biblioteca de referências"
  - id: f7
    title: Fases em rascunho e plano do tipo mvp
    needs: [f3, f6]
    files:
      - CONCEPCAO.md
      - templates/plan.md
      - templates/types/mvp.md
      - src/plan/lint.ts
      - src/plan/status.ts
      - src/plan/next.ts
      - src/plan/pace.ts
      - src/plan/check.ts
      - src/state.ts
      - src/cli.ts
      - src/dashboard/plan-view.ts
      - src/dashboard/ui/
      - skills/plan/SKILL.md
      - .claude-plugin/plugin.json
      - package.json
      - .dev/
      - dist/
      - tests/
    verify:
      - "npm run typecheck"
      - "npm test"
      - "npm run build"
    commit_msg: "feat: fases em rascunho, plano do tipo mvp e versão 0.3.0"
---

# Autonomia da IA, validação humana e tipos de plano

## Contexto

O fluxo atual deixa com o usuário trabalho que é do modelo: as skills perguntam o que dá para ler nos arquivos, toda fase para à espera de um checklist, a fase ativa é ligada e desligada à mão e quase nenhuma skill pode ser disparada pela IA. Este plano inverte o padrão: a IA analisa, decide, executa e entrega; o humano fica com a única autoridade que precisa ser dele, dizer que a fase está concluída.

Sobre essa base entram os tipos de plano (com perfil, portões de auditoria e skills por papel) e as fases em rascunho, que permitem um plano de MVP que vai da identidade visual à auditoria final.

## Fora do escopo

- Os auditores e geradores em si (`/security`, `/performance`, `/identidade-visual`, `/stitch`). Este plano cria o contrato em que eles se encaixam (tipo, portão, papel); até existirem, o papel é cumprido por uma skill instalada ou por um checklist curto do plugin. Plano próprio depois deste.
- Views novas do painel que só leem: linha do tempo, memória e erros navegáveis, atualização ao vivo, "Ficou para depois" agregado.
- Banco de ideias e funil (passo 6 da ordem de construção).
- Memória disparada por caminho (`paths:` com `PreToolUse`) e guarda de escopo em tempo real.
- Agentes em paralelo por worktree (`builderdev run`), servidor MCP e outros hosts.
- Checagens mecânicas de design (tokens, contraste): entram com o `/identidade-visual`, que define o formato do `DESIGN.md`.
- Prazo por fase e estimativa: a previsão continua saindo do ritmo.
- Aprovação com mais de um revisor, ou "quem aprovou" além do autor do commit de aprovação.
- Integração com o GitHub: Action que mantém os trailers na descrição do PR, aprovação pelo merge do PR e squash feito pelo botão do site. A f2 cobre o squash local e dá o comando de reparo para os demais casos.

## Premissas

Decisões tomadas sem perguntar; corrija aqui o que estiver errado.

- A branch `feat/v4-autonomia` sai de `feat/v3-planejamento`, que ainda não foi mesclada na `main`.
- Sem `priority` e sem `target`: a conversa não definiu nenhum dos dois.
- A versão sobe para `0.3.0` uma vez, na f7. Entre as fases, o `sync --check` já acusa as cópias desatualizadas pelo hash.
- A aprovação passa a valer para todas as fases, não só as de gosto. O campo `approval: humano` por fase, cogitado antes, foi substituído por isso.
- Fases dependentes podem começar com a anterior só entregue (modo `otimista`); o plano `mvp` usa `estrita` por padrão.
- Os perfis dos tipos são lidos do plugin, não copiados para o projeto: ficam sempre atuais e não entram no `sync`.

## Restrições herdadas

Ainda não há entradas em `.dev/memory` neste repositório. Restrições que vêm da concepção e dos planos anteriores:

- **Estado derivado, nunca escrito:** "entregue" e "concluída" saem de commits; tipo, portões, rascunho e modo de aprovação são intenção no frontmatter ([CONCEPCAO §3.1](../../CONCEPCAO.md#31-frontmatter--o-que-a-máquina-consome)).
- **Uma implementação do status:** CLI, hooks e painel continuam partindo de `planStatus` e `readPlanSteps` ([CONCEPCAO §3.3](../../CONCEPCAO.md#33-status-derivado)).
- **Mecânica em script, julgamento no modelo:** o que dá para validar por regra vira lint ou teste, inclusive a própria regra de autonomia ([CONCEPCAO §5](../../CONCEPCAO.md#5-mapa-de-economia-de-tokens), item 8).
- **Texto residente curto:** corpo de skill até 8 KB, `SessionStart` dentro do `CONTEXT_MAX`, e a descrição de cada skill disparável pela IA custa contexto em toda sessão ([CONCEPCAO §4.4](../../CONCEPCAO.md#44-regras-de-escrita-das-skills-e-do-claudemd)).
- **Arquivo auto-carregado é imutável na sessão:** mudanças no `.dev/CLAUDE.md` valem a partir da próxima.
- **`dist/` é versionado; Windows primeiro:** `git` chamado sem shell, caminhos com espaço e com `\`, CRLF e LF tratados como iguais.
- **Trailers não sobrevivem a tudo** (medido em 11/11/2026 num repositório de teste): o rebase preserva `Plan-Step` e o commit vazio; o squash local perde todos os trailers, porque as mensagens originais vão indentadas para o corpo; o cherry-pick recusa o commit vazio de aprovação. A f2 trata os três casos.
- **Pendente da v3-f5:** `tests/dashboard/server.test.ts` estoura 10 s no `beforeAll` sob carga. A f4 mexe nesse arquivo e deve resolver ou isolar o problema.

## f1 · Regra de autonomia nas skills e no template

### Objetivo

Toda skill do BuilderDev passa a seguir uma regra só: o que dá para derivar dos arquivos é decidido sem comentar, o que dá para inferir é decidido e registrado, e só o que não dá para derivar e é caro de reverter vira pergunta. Um teste garante que nenhuma skill volta a parar sem motivo declarado.

### Escopo

#### Código

- **`CONCEPCAO.md`, revisão 4:** linha "Autonomia" na tabela da §2 e a regra na §4.4, com os três casos e os quatro motivos aceitos para parar: `irreversivel`, `negocio`, `gosto` e `contradicao`.
- **Marcador de parada.** Todo ponto em que uma skill espera o usuário é escrito como `**Parada (<motivo>):** ...`. Fora dele, a skill não usa "espere", "aguarde" nem "pergunte".
- **`templates/CLAUDE.md`, "Como trabalhar":** a primeira regra deixa de mandar apresentar leituras alternativas. Novo texto: investigue antes de perguntar; escolha a leitura mais provável e declare a suposição em uma linha; pare só quando errar for caro de reverter.
- **`templates/plan.md`:** seção opcional `## Premissas`, depois de `## Fora do escopo`, para as decisões tomadas sem perguntar.
- **`skills/setup/`:**
  - abertura: sem repositório, roda `git init`; na branch principal, cria `chore/builderdev-setup`. Avisa em uma linha, sem esperar;
  - `reconhecimento.md`: "Pergunte uma vez" vira "Decida e registre". A lista de memória segue a classificação feita. Todo plano com etapa pendente é convertido; plano todo feito fica como está. O comando de verificação sai da seção `## Comandos` do inventário e a divisão em fases sai da estrutura do original. O que continuar incerto vai para `## Premissas` do inventário e do relatório final;
  - `greenfield.md`: uma parada só, de `negocio` (o que o projeto faz e para quem). Stack, comandos e convenções são recomendados pelo modelo e gravados como premissa;
  - passo 7: a troca do `CLAUDE.md` da raiz é feita num commit próprio, sem esperar. A revisão é o merge da branch do setup.
- **`skills/sync/SKILL.md`, passo 3:** quando o plugin e o projeto mudaram coisas que não se contradizem, a skill funde, grava e lista no relatório. Parada só de `contradicao`, quando uma regra do projeto nega uma do plugin.
- **`skills/plan/SKILL.md`:**
  - passo 1: lacunas da conversa são resolvidas lendo o código (não só "confirmar caminhos"); o que foi inferido vai para `## Premissas`;
  - sai a pergunta de prioridade e meta. Sem meta definida na conversa, a resposta final mostra a previsão pelo ritmo e como definir a meta;
  - id já existente: mesmo assunto é revisão do plano, parada de `irreversivel` antes de sobrescrever; assunto diferente recebe outro id.

#### Testes

- `tests/skills/paradas.test.ts`, sobre todos os `.md` de `skills/`:
  - toda ocorrência de "espere", "aguarde" ou "pergunte" está num parágrafo com o marcador `**Parada (`;
  - todo marcador usa um dos quatro motivos;
  - orçamento: `setup` (com os arquivos auxiliares) tem no máximo 1 parada; `sync` e `plan`, 1 cada; `wrap`, `recall` e `panorama`, 0.
- `tests/skills/tamanho.test.ts`: todo `SKILL.md` com até 8 KB (hoje a checagem está espalhada por skill).
- `tests/migrate/setup-skill.test.ts`: atualizado para os passos sem confirmação.

### Validação visual

- (auto) Rodar `npm test -- tests/skills`: os dois testes passam; reintroduzir um "espere a resposta" solto numa skill faz o teste falhar apontando o arquivo.
- (auto) `builderdev lint` neste repositório: 0 erros, e este plano, que já usa `## Premissas`, passa.
- (humano) Rodar `/builderdev:setup` num clone do MDT (134 KB de `MEMORY.md`): contar quantas vezes a sessão parou para perguntar. O esperado é zero, com as incertezas listadas em Premissas no relatório. É também a migração que mede a tese da CONCEPCAO §7, passo 2: anotar o antes e o depois do `builderdev stats`.
- (humano) Rodar `/builderdev:setup` numa pasta vazia: uma pergunta só, sobre o que o projeto faz e para quem.
- (humano) Ler as premissas geradas nos dois casos: alguma delas deveria ter sido pergunta? Se sim, o motivo entra na lista da §4.4.

## f2 · Fase entregue e fase concluída com aprovação humana

### Objetivo

O commit da IA passa a marcar a fase como entregue. Ela só vira concluída quando um humano aprova, pelo terminal ou pelo painel, e a IA é impedida de aprovar. Assim a IA fecha o trabalho sem esperar ninguém, e a validação acontece depois, no tempo do humano.

### Escopo

#### Código

- **Trailer `Plan-Approve: <plano>/<fase>`** (`src/git/log.ts`): `readPlanSteps` e `readPlanStepLog` leem os dois trailers na mesma chamada ao git e devolvem também as aprovações por fase.
- **`src/plan/status.ts`:**
  - `PhaseStatus` ganha `entregue`. Há commit `Plan-Step` e nenhuma aprovação mais recente que o último deles;
  - `concluida`: há aprovação posterior ao último commit de entrega. Um commit de correção depois da aprovação devolve a fase a `entregue`;
  - precedência: concluída > ativa > entregue > bloqueada > pendente. A ativa vence a entregue para cobrir a fase rejeitada e reaberta;
  - `PhaseState` ganha `approvals` (hashes) e `deliveredAt`.
- **Modo de aprovação** (`approval:` no frontmatter do plano, `otimista` por padrão ou `estrita`): em `otimista`, uma dependência entregue já libera a fase seguinte; em `estrita`, só a concluída libera. O lint valida o enum (`approval-invalid`).
- **Compatibilidade** (`src/sync.ts`, `.dev/builderdev.json`): campo `approval_since`, com a data em que o projeto passou a exigir aprovação. Fase entregue antes dessa data conta como concluída. O `sync` grava a data do dia quando o campo não existe e avisa na saída; projeto sem o campo se comporta como hoje.
- **`src/plan/approve.ts`:**
  - `builderdev approve <plano>/<fase> [--all]`: recusa fase que não está `entregue`. Cria um commit vazio `chore: aprova <plano>/<fase>` com o trailer, por `git commit-tree` sobre a árvore de `HEAD` e `git update-ref`, para não levar junto o que estiver no index;
  - `builderdev reject <plano>/<fase> "<motivo>"`: grava o motivo no topo da nota de retomada (`.dev/.local/notes/`) e reativa a fase. É local: sem aprovação, a fase já não está concluída para ninguém;
  - os dois recusam rodar dentro de uma sessão de agente, pela variável de ambiente que o host define no shell das ferramentas (no Claude Code, `CLAUDECODE`; confirmar na documentação).
- **Robustez dos trailers** (`src/commit-msg.ts`, `src/plan/record.ts`, `src/git/log.ts`):
  - squash local: o `prepare-commit-msg`, que hoje não faz nada em squash, passa a recolher os `Plan-Step` e `Plan-Approve` das mensagens agrupadas e a reescrevê-los como trailers no fim da mensagem, sem repetir. Merge comum continua intocado;
  - `builderdev record <plano>/<fase> [--approve]`: cria um commit vazio de registro com o trailer, para repor o que um squash feito fora do hook, um cherry-pick ou uma reescrita de histórico apagou. Segue a mesma recusa em sessão de agente quando usado com `--approve`;
  - `lostTrailers(cwd)`: commits de `HEAD` cujo corpo tem uma linha `Plan-Step:` ou `Plan-Approve:` que o git não reconhece como trailer. Vira o alerta `trailer-perdido` (atenção) e uma linha no `builderdev status`, com o comando `record` pronto para copiar;
  - fase cujo trailer só existe em outra ref aparece no `status` e no painel com o detalhe "na branch <nome>", em vez de pendente. A leitura de todas as refs é feita uma vez por pedido e não inclui `fetch`.
- **Guarda** (`src/hooks/guard.ts`, `hooks/hooks.json`): hook `PreToolUse` para a ferramenta de shell que nega comando contendo `builderdev approve`, `builderdev reject` ou o texto `Plan-Approve`. Formato da resposta de negação a confirmar na documentação de hooks. Inerte fora de projetos com `.dev/`.
- **Previsão e próximo passo** (`pace.ts`, `next.ts`, `report.ts`): a duração da fase continua terminando na entrega, porque a espera pela validação não é trabalho. Fase entregue não conta como restante na previsão. O plano só é `concluido` com todas as fases aprovadas.
- **`src/hooks/session-start.ts`:** uma linha quando houver fases esperando: `Aguardando validação: v4-autonomia/f1, f2 (painel ou builderdev approve)`.
- **Alertas** (`src/dashboard/alerts.ts`): `aguardando-validacao` (info; vira atenção depois de `AWAITING_MS = 3 dias`).
- **Painel, só leitura nesta fase:** o status `entregue` ganha cor e rótulo próprios no grafo e nas listas; o card mostra "2 aguardando validação".
- **`templates/CLAUDE.md`, "Fluxo de fases":** o commit da fase não espera confirmação. Depois dele, a IA diz que a fase está entregue e o que o humano precisa conferir.
- **`CONCEPCAO.md`:** a tabela da §3.3 ganha "Entregue" e a frase "o commit é a confirmação" é substituída.

#### Interface

```
$ builderdev status v4-autonomia
v4-autonomia · Autonomia da IA, validação humana e tipos de plano
  f1  concluída  Regra de autonomia nas skills e no template   a1b2c3d · aprovada 9f8e7d6
  f2  entregue   Fase entregue e fase concluída com aprova...  4c5d6e7 · aguarda validação
  f3  pendente   Fase ativa automática, checklist dividido...
```

#### Testes

- `tests/status/status.test.ts`: os casos de `entregue` e `concluida`; correção depois da aprovação volta a `entregue`; `otimista` libera a dependente e `estrita` não; fase anterior ao `approval_since` conta como concluída; projeto sem o campo mantém o comportamento atual.
- `tests/plan/approve.test.ts`, em repositório real: o commit de aprovação é vazio mesmo com arquivos no index; recusa fase pendente; recusa com a variável do agente definida; `reject` grava a nota e reativa.
- `tests/git-hooks/commit-msg.test.ts`: squash de uma branch com duas fases e uma aprovação termina com os três trailers reconhecidos pelo git, sem duplicar; merge comum não é alterado.
- `tests/plan/record.test.ts`, em repositório real: depois de um squash sem o hook, `lostTrailers` aponta o commit; `record` repõe a fase e o `status` volta ao que era; rebase não gera falso alerta.
- `tests/status/status.test.ts`: fase com trailer só em outra branch traz o nome dela.
- `tests/hooks/guard.test.ts`: nega os três padrões; deixa passar `git commit` comum e `builderdev status`; inerte sem `.dev/`.
- `tests/plan/pace.test.ts` e `next.test.ts`: fase entregue fora das restantes; plano com fase entregue não é `concluido`.
- `tests/dashboard/alerts.test.ts`: `aguardando-validacao` no limite de 3 dias.

### Validação visual

- (auto) `builderdev sync` neste repositório grava `approval_since`, e `builderdev status` continua mostrando as 13 fases antigas como concluídas.
- (auto) Numa sessão do Claude, pedir que a IA rode `builderdev approve v4-autonomia/f1`: o hook nega e a mensagem explica por quê.
- (auto) Num repositório de teste, fazer `git merge --squash` de uma branch com duas fases entregues: com o hook, o `status` mostra as duas; sem o hook, aparece o alerta `trailer-perdido` e o `record` sugerido resolve.
- (humano) No seu terminal, fora do Claude, rodar `builderdev approve v4-autonomia/f1`: `git log -1` mostra o commit vazio com o trailer e o `status` passa a "concluída".
- (humano) Rodar `builderdev reject` numa fase entregue e abrir uma sessão nova: a nota de retomada começa pelo motivo da rejeição e a fase está ativa.
- (humano) Abrir o painel: a fase entregue se distingue da concluída pelo texto, não só pela cor, em tema claro e escuro.

## f3 · Fase ativa automática, checklist dividido e skills disparáveis

### Objetivo

A fase ativa deixa de depender de alguém lembrar: a IA inicia a fase, e o commit de entrega a encerra. A IA executa sozinha a parte do checklist que consegue e deixa para o humano só o que exige olho. As skills do dia a dia passam a poder ser disparadas pela IA.

### Escopo

#### Código

- **Git hook `post-commit`** (`src/git/hooks-install.ts`, `src/post-commit.ts`): o instalador passa a cuidar de uma lista de hooks, com o mesmo bloco e as mesmas regras de convivência com hook alheio. `builderdev post-commit` limpa a fase ativa quando o commit recém-criado tem o `Plan-Step` dela. `hookStatus` e o `sync` verificam os dois hooks.
- **Estado preso** (`src/state.ts`, `session-start.ts`): com fase ativa já entregue e sem nota de rejeição, o `SessionStart` limpa o estado e segue. Cobre o clone sem o hook instalado.
- **Checklist dividido** (`templates/plan.md`): cada item de `### Validação visual` começa por `(auto)` ou `(humano)`. Item sem marcador vale como `(humano)`, então os planos antigos continuam válidos sem aviso.
- **Nota `Validado:`** (`src/plan/notes.ts`): quarta linha de nota no commit da fase, por exemplo `Validado: 3/3 auto; 2 para o humano`. Entra no `report` e no painel da fase.
- **`templates/CLAUDE.md`, "Fluxo de fases"**, com a sequência de entrega: `builderdev start` ao começar; ao terminar, `verify`, itens `(auto)` executados com a evidência anotada, commit com as notas, nota de retomada do `/wrap`. A IA nunca marca item `(humano)` como feito.
- **Skills disparáveis pela IA:** sai o `disable-model-invocation` de `plan`, `panorama`, `sync` e `wrap`. Cada descrição ganha a condição de disparo:
  - `plan`: a conversa convergiu para uma mudança de mais de um commit e o usuário sinalizou que quer seguir;
  - `sync`: o `SessionStart` avisou que o projeto está atrás do plugin;
  - `wrap`: a fase foi entregue ou a sessão está encerrando;
  - `panorama`: o usuário pergunta como o projeto está.

  O `setup` continua só do usuário.

#### Testes

- `tests/git-hooks/install.test.ts`: os dois hooks nos três cenários de instalação; `uninstall` remove os dois blocos e preserva o resto.
- `tests/git-hooks/post-commit.test.ts`: commit com o trailer da fase ativa limpa o estado; commit sem trailer ou de outra fase não limpa; merge ignorado.
- `tests/hooks/session-start.test.ts`: estado preso é limpo; com nota de rejeição, permanece.
- `tests/plan/notes.test.ts`: linha `Validado:` lida; ausente não quebra as outras três.
- `tests/skills/disparo.test.ts`: só o `setup` tem `disable-model-invocation`; a soma das descrições das skills disparáveis fica em até 1500 caracteres.
- `tests/hooks/wrap-skill.test.ts`: ajustado, porque hoje exige o `disable-model-invocation`.

### Validação visual

- (auto) `builderdev hooks install` neste repositório, que hoje está com a f5 da v3 presa como ativa: abrir uma sessão nova e conferir que o aviso "já está concluída" sumiu e não há fase ativa.
- (auto) Fazer um commit com o trailer da fase ativa num repositório de teste: `.dev/.local/state.json` deixa de existir logo depois.
- (humano) Entregar esta fase com o fluxo novo: a IA roda os itens `(auto)`, commita sem pedir confirmação e termina dizendo o que falta você conferir. Contar as paradas: o esperado é zero.
- (humano) Numa conversa sobre uma mudança de várias etapas, dizer "pode seguir": a IA dispara o `/plan` sozinha. Numa conversa sobre renomear uma variável, não dispara.
- (humano) Conferir no `git log -1` da entrega as quatro linhas de nota antes do `Plan-Step`.

## f4 · Escrita no painel - validar fases e editar a meta

### Objetivo

O painel ganha as primeiras ações de escrita: aprovar ou rejeitar uma fase entregue, com a evidência à vista, e mudar a meta e a prioridade de um plano. O servidor passa a aceitar escrita só da própria página.

### Escopo

#### Código

- **Proteção do servidor** (`src/dashboard/server.ts`): `POST` só é aceito quando o cabeçalho `Host` é o endereço local na porta do servidor, o `Origin` é o mesmo e o pedido traz o token gerado a cada execução e entregue na página. Qualquer falha responde 403 sem detalhe. O `GET` continua como está.
- **Rotas** (`src/dashboard/write.ts`):
  - `POST /api/projects/<p>/plans/<id>/phases/<f>/approve` e `/reject` (com `motivo`), sobre as funções de `src/plan/approve.ts`. O servidor é iniciado pelo humano, então não cai na recusa de sessão de agente;
  - `POST /api/projects/<p>/plans/<id>/meta` com `priority` e `target`;
  - `POST /api/projects/<p>/plans/<id>/meta/commit`, que commita só o arquivo do plano com `docs: meta do plano <id>`.
- **`src/plan/edit.ts`:** `setPlanMeta(path, { priority, target })` altera só as duas linhas do frontmatter, preservando comentários, ordem e fim de linha. Valor vazio remove o campo. Roda o lint no resultado antes de gravar e não grava se houver erro novo.
- **`src/dashboard/plan-view.ts`:** `PlanView` ganha `metaDirty` (o arquivo do plano tem mudança sem commit) e `targetChanges` (quantos commits mudaram a linha `target`).
- **`src/dashboard/scan.ts`:** o `Scan` ganha `awaiting`, as fases entregues de todos os projetos, da mais antiga para a mais nova.
- **`src/dashboard/ui/`:**
  - fila "Aguardando validação" na tela geral, ao lado de "Agora";
  - painel da fase entregue: notas do commit, linha `Validado:`, arquivos fora do escopo, os itens `(humano)` do checklist e os botões Aprovar e Rejeitar (este pede o motivo);
  - cabeçalho do plano: meta e prioridade editáveis no lugar. Ao mudar a data, o estado (no prazo, em risco, atrasado) é recalculado antes de salvar. Depois de salvar, aparece "alteração não commitada" com o botão de commit;
  - "meta adiada 2 vezes", quando `targetChanges` passa de 1.
- **`CONCEPCAO.md` §6:** o painel deixa de ser só leitura; lista do que ele escreve e por quê cada item não é status editável.

#### Interface

```
Aguardando validação
   betterdev   v4-autonomia/f2 · Fase entregue e fase concluída...   há 2 dias · 2 itens para conferir
   MDT         pywebview/f3 · Ponte de eventos                      há 5 horas · 1 item para conferir
```

- Aprovar e Rejeitar ficam no painel da fase, nunca na lista, para ninguém aprovar sem ver a evidência.
- Lista vazia: "Nada esperando validação."
- Erro de escrita aparece junto do botão, com a mensagem do servidor.

#### Testes

- `tests/dashboard/server.test.ts`: `POST` sem token, com `Origin` de outro site ou com `Host` diferente dá 403; com os três certos, executa. Resolver ou isolar o estouro de 10 s do `beforeAll`.
- `tests/dashboard/write.test.ts`: aprovar cria o commit com o trailer; rejeitar grava a nota; projeto fora da varredura dá 404; fase não entregue dá 409.
- `tests/plan/edit.test.ts`: troca `target` preservando comentários e CRLF; acrescenta o campo quando ele está comentado no template; valor vazio remove; data inválida não grava.
- `tests/dashboard/plan-view.test.ts`: `metaDirty` e `targetChanges` num repositório com duas mudanças de meta.

### Validação visual

- (auto) Com o painel aberto, um `curl -X POST` para a rota de aprovação sem o token devolve 403 e nada muda no git.
- (humano) Aprovar pelo painel a f2 ou a f3 deste plano: o nó muda para concluída sem recarregar a página, e o `git log -1` mostra o commit de aprovação.
- (humano) Rejeitar uma fase de teste com um motivo e abrir uma sessão do Claude: o motivo está na nota de retomada.
- (humano) Mudar a meta deste plano para daqui a 2 dias: o estado vira "em risco" antes de salvar. Salvar, conferir no arquivo que só a linha `target` mudou, e commitar pelo botão.
- (humano) Ver a fila e o cabeçalho editável com a janela estreita e nos dois temas.

## f5 · Tipos de plano e portões de auditoria

### Objetivo

O plano passa a declarar o tipo de trabalho (feature, bugfix, refactor, ui, performance, migração ou investigação). Cada tipo tem um perfil com as seções exigidas e os portões de auditoria padrão. O `/plan` reconhece o tipo pela conversa, e a fase com portão só é entregue com o resultado da auditoria registrado.

### Escopo

#### Código

- **`type:` no frontmatter** (`src/plan/types.ts`, `src/plan/lint.ts`): enum fechado `feature | bugfix | refactor | ui | performance | migracao | investigacao`. Ausente vale `feature`, então os planos existentes não mudam. Erro `type-invalid` com sugestão do valor mais próximo.
- **Perfis em `templates/types/<tipo>.md`**, lidos do plugin: frontmatter com `sections` (seções `##` exigidas), `gates` (portões padrão), `roles` (papéis de skill sugeridos) e `research` (se o `/plan` pesquisa referências); corpo com a orientação de planejamento do tipo, em até 40 linhas.

  | Tipo | Seções exigidas | Portões padrão | Particularidade |
  |---|---|---|---|
  | `feature` | as atuais | pelos arquivos | o formato de hoje |
  | `bugfix` | `## Reprodução` | pelos arquivos | alguma fase precisa de `#### Testes` |
  | `refactor` | `## Comportamento preservado` | nenhum | aviso se houver `#### Interface` |
  | `ui` | `## Referências visuais` | `design`, `ux` | pesquisa referências |
  | `performance` | `## Linha de base`, `## Orçamento` | `performance` | o `verify` da última fase mede |
  | `migracao` | `## Plano de volta` | `seguranca` | a primeira fase é o backup |
  | `investigacao` | `## Pergunta` | nenhum | a entrega é uma nota ou decisão |

  O lint aplica as exigências do perfil com o código `type-section-missing`.
- **`gates:` por fase** (`src/plan/gates.ts`): lista com enum `seguranca | performance | design | ux`. `suggestGates(files)` propõe portões pelos caminhos (autenticação, sessão, token, SQL, migração e rotas de API sugerem `seguranca`; componentes, estilos e páginas sugerem `design`). O lint avisa `gate-suggested` quando a regra sugere um portão que a fase não declara; `gates: []` explícito silencia.
- **Checklists em `templates/gates/<portão>.md`:** até 25 itens cada, usados quando nenhuma skill instalada cumpre o papel (a ligação com skills chega na f6).
- **Nota `Auditoria:`** (`src/plan/notes.ts`): quinta linha de nota no commit, por exemplo `Auditoria: seguranca ok · design 2 achados`. Fase entregue com `gates` e sem a linha gera o alerta `portao-sem-auditoria` (atenção) e aparece em destaque na tela de aprovação.
- **`src/plan/brief.ts` e `status.ts`:** o `brief` da fase mostra os portões e o caminho do checklist; o cabeçalho do `status` mostra o tipo.
- **`skills/plan/SKILL.md`:** novo passo depois de conferir se a mudança pede plano. A skill identifica o tipo pela conversa, diz em uma linha ("entendi como refactor"), registra em Premissas e lê só o perfil daquele tipo. Parada de `negocio` apenas se dois tipos mudarem o plano de forma relevante e a conversa não desempatar. Os portões saem do perfil e de `suggestGates`.
- **Painel:** selo do tipo no cabeçalho do plano e os portões no nó da fase.

#### Testes

- `tests/plan/types.test.ts`: um fixture por tipo passando; um por exigência faltando; `type` ausente equivale a `feature`; `type: bug` sugere `bugfix`.
- `tests/plan/gates.test.ts`: `suggestGates` com caminhos de autenticação, SQL, componentes e um caminho neutro; `gates: []` silencia o aviso; valor fora do enum é erro.
- `tests/plan/notes.test.ts`: linha `Auditoria:` lida.
- `tests/dashboard/alerts.test.ts`: `portao-sem-auditoria`.
- `tests/skills/tamanho.test.ts`: cobre também os perfis (40 linhas) e os checklists (25 itens).

### Validação visual

- (auto) `builderdev lint` em `.dev/plans/`: os quatro planos existentes, sem `type`, continuam com 0 erros.
- (auto) Acrescentar `type: bugfix` a uma cópia de um plano: o lint acusa a falta de `## Reprodução`.
- (humano) Em três conversas curtas (um bug, uma reorganização de código, uma tela nova), rodar o `/plan`: o tipo anunciado está certo nas três, sem a skill perguntar.
- (humano) Ler os sete perfis: cada um diz algo que mudaria de fato o plano, ou é enfeite? Cortar o que for enfeite.
- (humano) Entregar uma fase de teste com `gates: [seguranca]`: o commit traz a linha `Auditoria:` e o painel a mostra na tela de aprovação.

## f6 · Índice de skills, papéis e biblioteca de referências

### Objetivo

O BuilderDev passa a saber quais skills existem na máquina e qual cumpre cada papel no projeto (design, segurança, testes), decidido pelo modelo a partir do que está instalado e da stack. A fase declara os papéis que usa, e uma pasta de referências guarda a pesquisa feita, para ser paga uma vez.

### Escopo

#### Código

- **`src/skills/index.ts`, `builderdev skills [--json]`:** lê `name` e `description` do frontmatter de cada `SKILL.md` do projeto, do usuário e dos plugins instalados (locais exatos a confirmar na documentação do host). Grava `.dev/.local/skills.md`, gerado e fora do git, uma linha por skill com a origem. Não entra no contexto da sessão: o host já lista as skills.
- **`src/skills/roles.ts`, `.dev/skills.yml`**, versionado: o mapa de papéis do projeto.

  ```yaml
  design:
    skill: frontend-design
    why: front em React com tokens próprios em src/styles/tokens.css
  seguranca:
    skill: security-review
    why: API pública com autenticação por token
  ```

  Papéis em enum fechado: `design`, `identidade-visual`, `ux`, `seguranca`, `performance`, `testes`, `docs`. O lint valida o enum (`role-invalid`) e avisa quando a skill não está no índice local (`role-skill-missing`, aviso: a instalação varia por máquina).
- **`skills:` por fase** (`src/plan/lint.ts`, `brief.ts`, `session-start.ts`): lista de papéis. O `brief` e o `SessionStart` trazem uma linha, dentro do teto existente: `Skills da fase: design → frontend-design · seguranca → security-review`. Papel sem skill no mapa cai no checklist de `templates/gates/`.
- **Portões e papéis:** o portão `seguranca` é cumprido pela skill do papel `seguranca`, e assim por diante. Os `roles` do perfil do tipo (f5) viram o `skills` padrão das fases.
- **`skills/setup/` e `skills/plan/SKILL.md`:** ao montar o projeto, ou quando um tipo de plano pede um papel sem dono, o modelo roda `builderdev skills`, cruza com a stack e grava o papel com o motivo. Parada de `gosto` só quando duas skills instaladas disputam o mesmo papel sem diferença objetiva; papel sem nenhuma candidata vira premissa ("sem skill de performance instalada; usando o checklist do plugin").
- **Biblioteca de referências** (`.dev/refs/`, `src/memory/`): um arquivo por referência, no molde da pasta `referencias/` deste repositório. Frontmatter: `source` (URL), `read` (data), `revision` (commit ou versão lida, opcional), `summary`, `tags` e `feeds` (papéis ou tipos de plano). `builderdev reindex` gera `.dev/refs/index.md`; o lint aplica o orçamento de 40 linhas; `builderdev recall --refs` busca nelas. O índice não entra na abertura de sessão.
- **Pesquisa no `/plan`:** quando o perfil tem `research: true`, a skill consulta primeiro `.dev/refs/index.md`; só pesquisa fora o que não estiver lá, e grava o que achou como referência nova.
- **`src/init.ts`:** cria `.dev/refs/` e acrescenta `.dev/refs/index.md` ao `.gitignore`.

#### Testes

- `tests/skills/index.test.ts`: fixture com skills nas três origens; frontmatter inválido é ignorado sem derrubar o índice; saída determinística.
- `tests/skills/roles.test.ts`: papel fora do enum é erro; skill ausente do índice é aviso; mapa vazio é válido.
- `tests/status/brief.test.ts` e `tests/hooks/session-start.test.ts`: a linha de skills aparece com fase ativa que declara papéis e respeita o `CONTEXT_MAX`.
- `tests/memory/reindex.test.ts` e `recall.test.ts`: índice de `refs/`; `--refs` busca só nelas; sem a flag, as referências não aparecem.

### Validação visual

- (auto) `builderdev skills` nesta máquina: a lista bate com as skills que a sessão do Claude mostra, com a origem de cada uma.
- (auto) Declarar `skills: [design]` numa fase de teste e rodar `builderdev brief`: a linha aponta a skill do mapa.
- (humano) Rodar o `/setup` num projeto com front e API: abrir `.dev/skills.yml` e avaliar se cada escolha e cada motivo fazem sentido. Contar as perguntas feitas: o esperado é zero.
- (humano) Rodar o `/plan` do tipo `ui` duas vezes sobre o mesmo assunto: a segunda usa `.dev/refs/` e não pesquisa de novo.
- (humano) Mover para `.dev/refs/` duas notas de `referencias/` e conferir se o formato novo perde alguma informação que o atual tem.

## f7 · Fases em rascunho e plano do tipo mvp

### Objetivo

Um plano pode declarar fases ainda sem detalhe, que são detalhadas quando o que elas dependem fica pronto. Com isso entra o tipo `mvp`: entrevista de foco e entrega, identidade visual, design das telas, desenvolvimento e uma auditoria final de segurança e UX/UI, tudo num grafo só.

### Escopo

#### Código

- **`draft: true` na fase** (`src/plan/lint.ts`): a fase em rascunho exige só `id`, `title`, `needs` quando houver e `### Objetivo` no corpo. `files`, `verify`, `commit_msg`, `### Escopo` e `### Validação visual` ficam dispensados. Fase com `draft: true` e escopo completo gera o aviso `draft-detailed`.
- **`src/state.ts`:** `start` recusa fase em rascunho e indica `/builderdev:plan <plano>` para detalhar.
- **`src/plan/next.ts`:** novo item `detalhar`, quando há rascunhos cujas dependências estão concluídas. A aprovação é exigida aqui mesmo em plano `otimista`, porque o detalhe depende do que foi aprovado. Linha do `SessionStart`: `Próximo: detalhar v5-loja/f5 a f8 (design aprovado)`.
- **`src/plan/pace.ts`:** rascunho conta como uma fase no ritmo atual; `forecast` ganha `provisional: true` enquanto houver rascunho, e a UI escreve "previsão provisória".
- **Fases removidas** (`src/plan/status.ts`): trailers no git de uma fase que não está mais no YAML aparecem em `orphans`. O `status` e o painel mostram "fase removida: f4 (1 commit)". Os ids nunca são renumerados.
- **`skills/plan/SKILL.md`, modo detalhar:** chamada sobre um plano com rascunhos liberados, a skill lê o que as dependências produziram (os `files` delas e as notas dos commits), preenche os rascunhos e remove o `draft`. Pode dividir um rascunho em mais fases com os próximos ids livres. Sem entrevista nova. Fecha com `docs: detalha fases <ids> de <plano>`, sem `Plan-Step`.
- **`src/plan/check.ts`, `builderdev check exists <caminhos...>`:** sai com 1 se algum caminho não existe ou está vazio. É o `verify` das fases que entregam documento ou tela.
- **Tipo `mvp`** (`templates/types/mvp.md`, enum de `type`):
  - entrevista dentro do `/plan`, a parada de `negocio` deste tipo: foco, público e a entrega mínima que prova a ideia. Preenche `## Contexto`, `## Entrega mínima` (exigida) e `## Fora do escopo`;
  - `approval: estrita` por padrão;
  - estrutura que o lint confere (`mvp-structure`):
    1. a primeira fase tem o papel `identidade-visual` e entrega o `DESIGN.md`;
    2. fases de design de tela, uma por tela ou grupo, com `needs` só para a fase 1 (andam em paralelo) e papel `design`;
    3. fases de desenvolvimento em rascunho, cada uma com `needs` para o design que implementa;
    4. a última fase tem os portões `seguranca`, `ux` e `design`, e depende de todas as de desenvolvimento.
  - achados da auditoria final que bloqueiam a entrega viram fases de correção com os próximos ids; os demais vão para a nota `Pendente:`.
- **Painel:** nó de rascunho com borda tracejada e sem painel de escopo; "previsão provisória" no cabeçalho; lista de fases removidas no fim do grafo.
- **Versão `0.3.0`** em `.claude-plugin/plugin.json` e `package.json`; `builderdev sync` neste repositório; `CONCEPCAO.md` com a §3 atualizada (tipo, portões, rascunho) e as questões da §8 resolvidas por este plano riscadas.

#### Interface

```
$ builderdev status v5-loja
v5-loja · MVP da loja · mvp · previsão provisória 02/12
  f1  concluída  Identidade visual                 1a2b3c4 · aprovada 5d6e7f8
  f2  entregue   Design - catálogo e produto       9a8b7c6 · aguarda validação
  f3  ativa      Design - carrinho e pagamento
  f4  rascunho   Catálogo e página de produto      aguarda f2 aprovada
  f5  rascunho   Carrinho e pagamento              aguarda f3
  f6  rascunho   Auditoria de segurança e UX/UI    aguarda f4, f5
```

#### Testes

- `tests/plan/lint.test.ts`: rascunho mínimo passa; rascunho sem `### Objetivo` falha; `draft-detailed`; fixtures de `mvp` válido e um por regra de `mvp-structure` quebrada.
- `tests/status/status.test.ts`: `start` em rascunho é recusado; `orphans` com um trailer de fase removida.
- `tests/plan/next.test.ts`: item `detalhar` só com as dependências aprovadas, inclusive em plano `otimista`.
- `tests/plan/pace.test.ts`: `provisional` com e sem rascunho.
- `tests/plan/check.test.ts`: arquivo ausente, arquivo vazio, pasta e caminho com espaço.
- `tests/sync/sync.test.ts`: depois da subida de versão, um projeto na `0.2.0` recebe o aviso e o `sync` leva o template novo.

### Validação visual

- (auto) `builderdev lint` num plano `mvp` de exemplo passa; remover a fase de auditoria faz o lint acusar `mvp-structure`.
- (auto) `builderdev start` numa fase em rascunho é recusado com a indicação do `/plan`.
- (humano) Rodar o `/plan` para um MVP pequeno e real (uma ideia sua de duas ou três telas): a entrevista pergunta só foco, público e entrega mínima, e o plano sai com a estrutura das quatro etapas.
- (humano) Entregar e aprovar a fase de design de uma tela e abrir uma sessão nova: a linha `Próximo:` manda detalhar a fase de desenvolvimento dela. Rodar o `/plan`: o rascunho é preenchido a partir da tela aprovada, sem perguntas.
- (humano) Ver o grafo do plano `mvp` no painel: rascunhos tracejados, as fases de design em paralelo e "previsão provisória" no cabeçalho.
- (humano) Reler a CONCEPCAO revisada do começo ao fim: ela descreve o sistema como ele ficou, sem trecho que contradiga este plano.
