# Reconhecimento do repositório

O passo 3 do `/setup` manda para cá. Leia o repositório uma vez, grave o que achar em `.dev/.local/migration/inventario.md` e faça ao usuário uma pergunta só. Os passos seguintes leem o inventário em vez de procurar de novo.

Aqui só se lê: nada é movido, apagado ou reescrito. Em repositório grande, se o host tiver subagente de leitura, delegue a ele a varredura e peça de volta só as seções do inventário.

Procure com Glob, fora de `node_modules/`, `dist/`, `build/`, `vendor/`, `.venv/` e `.dev/.local/`.

## 1. Arquivos de instrução e de memória

- **instrução**: `CLAUDE.md` (raiz e subpastas), `.claude/CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/`, `.windsurfrules`, `.github/copilot-instructions.md`, `CONVENTIONS.md`, `CONTRIBUTING.md` e os arquivos que eles citam com `@` ou mandam ler;
- **memória**: `MEMORY.md`, `ERRORS.md`, os indicados pelo usuário e os arquivos com `notes`, `notas`, `learnings`, `aprendizados`, `lessons`, `decisions`, `decisoes`, `adr`, `gotchas` ou `troubleshooting` no nome, inclusive as pastas `docs/adr/` e `docs/decisions/`.

Leia o começo de cada um e classifique. É memória quando registra aprendizados, erros resolvidos ou decisões que o código não mostra. README, guia de uso e referência de API são documentação e ficam como estão. Um arquivo de instrução com seções de aprendizado entra também como memória. O `CLAUDE.local.md` é pessoal e fica fora.

## 2. Planos

- arquivos `.md`, `.txt` ou `.pdf` com `plan`, `plano`, `roadmap`, `todo`, `tasks`, `tarefas`, `fases` ou `spec` no nome;
- as pastas `docs/`, `.claude/`, `.cursor/` e `.kiro/specs/`;
- os planos que o README e os arquivos de instrução citam.

É plano de implementação quando descreve trabalho em etapas ou fases. Changelog, ADR e especificação de produto sem etapas ficam de fora, assim como os arquivos de `.dev/plans/` que já passam no `builderdev lint`. Para cada plano, conte as etapas feitas (caixa marcada, "concluído" ou já presente no código) e as pendentes.

## 3. Comandos

Leia o manifesto e os scripts (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `Makefile`, `justfile`...), as configs de CI e as de lint e formatação. Anote cada comando com a fonte, como `npm test ← package.json scripts.test` ou `ruff check . ← .github/workflows/ci.yml:23`: instalar, testar, testar um arquivo só, build, lint, formatar, checar tipos e rodar. Comando sem fonte não entra. Anote também o que o CI roda e o uso local não.

## 4. Convenções

Só o que foge do padrão da linguagem, cada item com a evidência:

- commits: o padrão de `git log --format=%s -100` (prefixo, escopo, idioma, trailers);
- branches: o padrão de `git branch -a --format="%(refname:short)"`;
- testes: pasta, nome dos arquivos e framework;
- estilo: regras de lint e formatação diferentes do padrão;
- ambiente: versões fixadas (`.nvmrc`, `engines`, `.python-version`), sistema operacional, deploy e os nomes das variáveis de `.env.example`, nunca os valores.

## 5. Módulos

De 5 a 15 áreas do projeto, pelas pastas de código e pelos pontos de entrada: um nome curto em kebab-case e as pastas de cada uma. É a lista de `module` do passo 5.

Sem manifesto e sem fontes, escreva `sem código` nesta seção: o passo 6 segue `${CLAUDE_PLUGIN_ROOT}/skills/setup/greenfield.md`.

## 6. Pendências

O que a leitura não resolveu: comandos sem fonte, o comando de verificação e a divisão em fases de cada plano, convenções ambíguas.

## Pergunte uma vez

Grave o inventário com as seções `## Instrução`, `## Memória`, `## Documentação`, `## Planos`, `## Comandos`, `## Convenções`, `## Módulos` e `## Pendências`. Depois mostre ao usuário, numa mensagem só:

- os arquivos de memória que vão para a migração;
- os planos, um por linha: caminho, etapas feitas e etapas pendentes;
- as pendências;
- sem código, as perguntas do `greenfield.md`.

Pergunte se a lista de memória está certa, quais planos converter e as respostas das pendências. Espere a resposta e registre-a no inventário. Daí até o passo 7, siga sem perguntar: o que continuar em aberto vira pendente no relatório.
