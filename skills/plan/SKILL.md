---
name: plan
description: Transforma a conversa num plano de implementação por fases em .dev/plans/, validado por builderdev lint. Use quando a conversa convergiu para uma mudança de mais de um commit e o usuário sinalizou que quer seguir.
argument-hint: "[foco ou restrição adicional]"
---

# Plano de implementação

Transforme o que foi discutido nesta conversa num plano gravado em `.dev/plans/`. Pedido adicional do usuário (pode estar vazio): $ARGUMENTS

Siga os passos abaixo, nesta ordem.

Se `builderdev` não estiver no PATH, use `node "${CLAUDE_PLUGIN_ROOT}/dist/cli.js"` no lugar.

## 1. Trabalhe nesta sessão, a partir da conversa

O contexto que vale está nesta conversa: decisões tomadas, alternativas descartadas, arquivos já lidos, restrições ditas pelo usuário. Escreva o plano aqui mesmo, sem subagente. Lacunas da conversa (caminhos, nomes, comandos, onde a mudança entra, como o código atual se comporta) se resolvem lendo o código, não perguntando. O que você inferiu sem a conversa ter dito vai para `## Premissas` do plano, uma decisão por linha.

## 2. Confira se a mudança pede um plano

Se o diff inteiro cabe numa frase (renomear uma variável, corrigir um texto, trocar um valor), não gere plano. Aplique a mudança e responda em até 3 linhas com o que mudou. Esse é um resultado válido.

## 3. Identifique o tipo de plano

Escolha o tipo pela entrega principal combinada na conversa. Use `feature` para uma capacidade nova, `bugfix` para corrigir comportamento, `refactor` para reorganizar preservando comportamento, `ui` para criar ou revisar uma interface, `performance` para medir e melhorar um indicador, `migracao` para mover dados ou trocar uma base técnica e `investigacao` para responder uma pergunta ou tomar uma decisão.

**Parada (negocio):** se dois tipos levam a entregas materialmente diferentes e as decisões da conversa não desempataram, mostre a diferença e pergunte qual é a entrega principal.

Diga em uma linha como entendeu a mudança, por exemplo “Entendi como refactor”. Registre o tipo e o motivo em `## Premissas`. Leia apenas `${CLAUDE_PLUGIN_ROOT}/templates/types/<tipo>.md` e siga as seções e orientações do perfil.

Com `research: true`, siga `${CLAUDE_PLUGIN_ROOT}/skills/plan/referencias.md` antes de pesquisar fora.

## 4. Preencha o template

Leia o template em `.dev/templates/plan.md` se ele existir no projeto; senão, em `${CLAUDE_PLUGIN_ROOT}/templates/plan.md`. Preencha seguindo esta instrução:

> Crie um plano completo para esta implementação seguindo o template. Veja se é necessário dividir em fases; caso contrário, trate como uma única fase. Cada fase começa com uma explicação simples do que será desenvolvido, seguida do escopo detalhado (código, interface e testes), dos arquivos envolvidos, dos comandos que provam que funciona e do checklist de validação visual, dividido entre o que a IA confere sozinha e o que fica para o humano. Termine cada fase com a mensagem de commit no padrão `tipo: texto curto`. Registre o que fica fora do escopo e as restrições herdadas de `.dev/memory` e `.dev/errors`.

O plano pronto tem:

- **Frontmatter com a estrutura, corpo com a prosa.** Cada informação fica num lugar só.
- **`id`** em minúsculas com hífen; é também o nome do arquivo. `created` com a data de hoje.
- **`type`** com o tipo escolhido no passo 3.
- **`priority` e `target`** (opcionais): `priority` é `alta`, `media` ou `baixa` (sem acento) e `target` é a data-meta de entrega do plano no formato `AAAA-MM-DD`. Use só se a conversa os definiu; se não, omita os dois e não invente uma data.
- **Fases `f1`, `f2`...** Um plano de fase única usa `f1`. Uma fase é uma entrega que vale um commit e pode ser verificada sozinha.
- **`title` da fase idêntico** ao texto depois de `## fN · ` no corpo.
- **`needs`** só quando há paralelismo real. Sem `needs`, a fase depende da anterior.
- **`files`**: arquivos e pastas que a fase cria ou altera; é o que será carregado quando ela estiver ativa.
- O campo **`gates`** reúne os portões padrão do perfil que se aplicam à fase e os sugeridos por `builderdev gates <caminhos de files...>`. Execute o comando para os caminhos de cada fase. Se dispensar todos os sugeridos, declare `gates: []` e registre o motivo em `## Premissas`.
- Declare **`skills`** com os papéis do perfil que se aplicam à fase (por padrão, todos os papéis do perfil). Cada portão também aciona seu papel. Use `skills: []` se a fase só precisar dos papéis trazidos pelos portões.
- **`verify`**: comandos que já existem no projeto (ou que a própria fase cria), rodam sem interação e falham quando algo está errado.
- **`commit_msg`** no formato `tipo: texto curto`, com tipo `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `style`, `build` ou `ci`.
- **`## Contexto`** com 2 a 4 linhas sobre por que o plano existe, tiradas da conversa.
- **`## Fora do escopo`** com o que a conversa deixou de fora de propósito.
- **`## Premissas`** com as decisões tomadas sem perguntar e de onde cada uma saiu. Omita a seção se não houver.
- **`## Restrições herdadas`**: se existirem `.dev/memory/index.md` ou `.dev/errors/index.md`, leia os índices e liste só as entradas que se aplicam, com link. Se nenhuma se aplica, omita a seção.
- **Em cada fase:** `### Objetivo` com até 3 linhas em linguagem simples; `### Escopo` com `#### Código` e, quando houver, `#### Interface` e `#### Testes` (omita o título que não se aplica); `### Validação visual` com o checklist, um item por linha começando por `(auto)` (a IA executa e anota a evidência: comando, teste, saída do CLI) ou `(humano)` (exige olho: aparência, sensação de uso, decisão de gosto). Prefira `(auto)` sempre que um comando prove o item; item sem marcador conta como `(humano)`.
- **Só estrutura e prosa.** O status de cada fase vem dos commits, então o plano fica sem campos de status, hashes e caixas marcadas.

Para os papéis necessários sem dono em `.dev/skills.yml`, rode `builderdev skills` e compare as candidatas com a stack e as convenções do projeto. Acrescente ao mapa versionado cada papel com `skill` (o identificador listado, com prefixo se houver) e `why` (a evidência da escolha). Preserve os demais vínculos. Papel sem candidata vira premissa, com a indicação do checklist do plugin.

**Parada (gosto):** se duas skills instaladas disputam um papel necessário e a stack e as convenções não dão uma diferença objetiva, mostre as duas abordagens e peça a preferência.

## 5. Grave o arquivo

Grave em `.dev/plans/<id>.md`. Se a pasta `.dev/` não existir, rode `builderdev init` antes. Se já existir um plano com esse id e o assunto for outro, escolha outro id.

**Parada (irreversivel):** se o plano existente trata do mesmo assunto, esta é uma revisão dele. Antes de sobrescrever, mostre em poucas linhas o que muda (fases novas, removidas ou alteradas) e espere a confirmação; fases já commitadas mantêm o id.

## 6. Valide com o lint

Rode `builderdev lint .dev/plans/<id>.md`. Corrija cada erro apontado e rode de novo, até a última linha mostrar `0 erros`. Corrija também os avisos, a menos que haja motivo claro para mantê-los.

Se alterou `.dev/skills.yml`, valide-o também com `builderdev lint .dev/skills.yml`.

Termine respondendo com o caminho do arquivo, a lista de fases (`id · título`), uma por linha, e as premissas. Sem `target`, acrescente a previsão pelo ritmo (a linha do plano em `builderdev status <id>`) e como definir a meta: `target: AAAA-MM-DD` no frontmatter.
