# Planos existentes

O passo 10 do `/setup` manda para cá. Converta para o formato do BuilderDev os planos que o usuário escolheu no reconhecimento (seção `## Planos` de `.dev/.local/migration/inventario.md`) e guarde cada original em `.dev/plans/originais/`. Sem planos escolhidos, volte ao passo 11 e diga no relatório que não havia planos ou que o usuário não escolheu nenhum.

## 1. Converta cada plano

Leia o original inteiro e as regras de "O plano pronto tem", no passo 3 de `${CLAUDE_PLUGIN_ROOT}/skills/plan/SKILL.md`. Grave `.dev/plans/<id>.md` a partir de `.dev/templates/plan.md`:

- só o trabalho pendente vira fase, de `f1` em diante. O status do BuilderDev vem de commits com o trailer `Plan-Step`, que as etapas antigas não têm: uma etapa feita (caixa marcada, "concluído" ou já presente no código) viraria fase pendente. Resuma o que foi feito numa linha do `## Contexto`;
- um plano todo concluído não vira plano: só vai para `originais/` no item 2;
- leve do original as decisões, as restrições e o que ficou fora do escopo;
- `files` são caminhos que existem ou que a fase cria; `verify` usa os comandos do `.dev/CLAUDE.md`;
- `branch` é a citada no original ou `feat/<id>`; `created` é a data em que o original entrou no git (`git log --follow --diff-filter=A --format=%as -- <arquivo>`) ou a de hoje;
- o `## Contexto` termina com o link para o original em `originais/`.

O que o original não diz e o código não mostra (comando de verificação, divisão em fases) já foi perguntado no reconhecimento: use a resposta registrada no inventário. Se a leitura completa revelar uma lacuna nova, decida pelo que o original e o código sugerem e anote a decisão como pendente no relatório. Rode `builderdev lint .dev/plans/<id>.md` até a última linha mostrar `0 erros`. Se o id já existir em `.dev/plans/`, escolha outro.

## 2. Guarde os originais

```bash
mkdir -p .dev/plans/originais
git mv <caminho> .dev/plans/originais/
```

Use `mv` para arquivo fora do git. O `lint`, o `status` e o painel leem só os `.md` direto em `.dev/plans/`, então a subpasta fica fora deles. Atualize os links que apontavam para o caminho antigo (Grep pelo nome do arquivo).

Para o relatório, anote: cada plano convertido (original → id, número de fases), os arquivados por estarem concluídos e os candidatos que o usuário deixou de fora.
