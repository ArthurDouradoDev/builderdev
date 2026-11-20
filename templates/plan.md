---
# Estrutura (lida por máquina). Regra: estrutura aqui, prosa no corpo, nunca os dois.
# Não há campo de status nem de hash de commit: o status é derivado do git
# (`Plan-Step: <id>/<fase>` marca a fase entregue; `Plan-Approve`, do humano, a conclui).
id: <slug-do-plano>
title: <Título do plano>
branch: <feat/nome-da-branch>
created: <AAAA-MM-DD>
# type: feature               # ausente = feature; demais perfis em templates/types/ no plugin
# priority: alta              # opcional: alta | media | baixa; muda raramente
# target: AAAA-MM-DD          # opcional: meta de entrega, não prazo de fase
# approval: estrita           # opcional: otimista (padrão: a dependência entregue já libera) | estrita (só a aprovada)
phases:
  - id: f1                      # ids nunca são renumerados; fase nova recebe o próximo id livre
    title: <Título da fase>     # idêntico ao título "## f1 · ..." no corpo
    files: [<caminho/arquivo>]  # o que a IA carrega quando esta fase estiver ativa
    # gates: [seguranca]        # seguranca | performance | design | ux; [] dispensa sugestões dos caminhos
    # skills: [testes]          # papéis; ausente = roles do perfil; portões acrescentam seus papéis
    # papéis: design | identidade-visual | ux | seguranca | performance | testes | docs
    verify: ["<comando que prova que funciona>"]   # o hook Stop roda estes comandos
    commit_msg: "<tipo>: <texto curto>"            # feat | fix | refactor | test | docs | chore | perf | style | build | ci
  # - id: f2
  #   title: <Título>
  #   needs: [f1]               # opcional; ausente = depende da fase anterior
  #   files: []
  #   verify: []
  #   commit_msg: ""
---

# <Título do plano>

## Contexto

<!-- Obrigatório. 2–4 linhas: por que este plano existe. Vem da conversa que o originou. -->

<!-- Acrescente as seções ## exigidas pelo perfil do tipo, quando houver. -->

## Fora do escopo

<!-- Recomendado. O que este plano deliberadamente não faz. -->

- <item>

## Premissas

<!-- Opcional. Decisões tomadas sem perguntar ao usuário, uma por linha, para ele corrigir o que estiver errado. -->

- <decisão e de onde ela saiu>

## Restrições herdadas

<!-- Aprendizados de .dev/memory e .dev/errors que se aplicam. Omitir a seção se não houver. -->

- [<slug>](../memory/<slug>.md): <restrição em uma linha>

## f1 · <Título da fase>

### Objetivo

<!-- Obrigatório. Até 3 linhas, linguagem simples: o que esta fase entrega. Vira o resumo do card na UI. -->

### Escopo

#### Código

<!-- Obrigatório. O que será criado ou alterado e como. -->

#### Interface

<!-- Opcional. Omita o título se a fase não muda a interface (em vez de escrever "sem mudanças"). -->

#### Testes

<!-- Opcional. Testes novos ou alterados e o que cada um cobre. -->

### Validação visual

<!-- Checklist da entrega; não é estado. Cada item começa por (auto), que a IA executa e anota a evidência antes do
     commit, ou (humano), que exige olho e fica para quem aprova a fase. Item sem marcador conta como (humano). -->

- (auto) <Rodar X e conferir que a saída mostra Y>
- (humano) <Abrir X e conferir que Y acontece>

<!-- Para cada portão em gates, rode o checklist indicado por builderdev brief e registre no commit
     uma linha Auditoria: seguranca ok · design 2 achados, com o resultado de cada portão. -->
