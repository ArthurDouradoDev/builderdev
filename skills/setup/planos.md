# Planos existentes

O passo 9 do `/setup` manda para cá. Converta os planos de implementação do projeto para o formato do BuilderDev e guarde cada original em `.dev/plans/originais/`.

## 1. Encontre os candidatos

Procure com Glob, fora de `node_modules/`, `dist/`, `vendor/` e `.dev/.local/`:

- arquivos `.md`, `.txt` ou `.pdf` com `plan`, `plano`, `roadmap`, `todo`, `tasks`, `tarefas`, `fases` ou `spec` no nome;
- as pastas `docs/`, `.claude/`, `.cursor/` e `.kiro/specs/`;
- os planos que o README e os arquivos de instrução do passo 5 citam.

Leia o começo de cada um. É plano de implementação quando descreve trabalho em etapas ou fases. Changelog, ADR, documentação e especificação de produto sem etapas ficam como estão, assim como os arquivos de `.dev/plans/` que já passam no `builderdev lint`.

## 2. Confirme a lista

Mostre os candidatos, um por linha: caminho, etapas feitas e etapas pendentes. Pergunte quais converter e espere a resposta. Sem candidatos, volte ao passo 10 e diga no relatório que não havia planos.

## 3. Converta cada plano

Leia o original inteiro e as regras de "O plano pronto tem", no passo 3 de `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md`. Grave `.dev/plans/<id>.md` a partir de `.dev/templates/plan.md`:

- só o trabalho pendente vira fase, de `f1` em diante. O status do BuilderDev vem de commits com o trailer `Plan-Step`, que as etapas antigas não têm: uma etapa feita (caixa marcada, "concluído" ou já presente no código) viraria fase pendente. Resuma o que foi feito numa linha do `## Contexto`;
- um plano todo concluído não vira plano: só vai para `originais/` no item 4;
- leve do original as decisões, as restrições e o que ficou fora do escopo;
- `files` são caminhos que existem ou que a fase cria; `verify` usa os comandos do `.dev/CLAUDE.md`;
- `branch` é a citada no original ou `feat/<id>`; `created` é a data em que o original entrou no git (`git log --follow --diff-filter=A --format=%as -- <arquivo>`) ou a de hoje;
- o `## Contexto` termina com o link para o original em `originais/`.

O que o original não diz e o código não mostra (comando de verificação, divisão em fases), junte numa pergunta só para todos os planos e espere a resposta. Rode `builderdev lint .dev/plans/<id>.md` até a última linha mostrar `0 erros`. Se o id já existir em `.dev/plans/`, escolha outro.

## 4. Guarde os originais

```bash
mkdir -p .dev/plans/originais
git mv <caminho> .dev/plans/originais/
```

Use `mv` para arquivo fora do git. O `lint`, o `status` e o painel leem só os `.md` direto em `.dev/plans/`, então a subpasta fica fora deles. Atualize os links que apontavam para o caminho antigo (Grep pelo nome do arquivo).

Para o relatório, anote: cada plano convertido (original → id, número de fases), os arquivados por estarem concluídos e os candidatos que o usuário deixou de fora.
