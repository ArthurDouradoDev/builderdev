---
name: setup
description: Migra um projeto existente para o BuilderDev. Mede a linha de base das sessões, cria .dev/, faz um reconhecimento do repositório, divide os arquivos de memória em candidatos, decide cada um pelo critério de durabilidade, monta o .dev/CLAUDE.md e converte os planos existentes.
disable-model-invocation: true
argument-hint: "[arquivos de memória além dos que o reconhecimento achar]"
---

# Setup de um projeto existente

Migre este projeto para o BuilderDev seguindo os onze passos abaixo, nesta ordem. Arquivos de memória indicados pelo usuário (pode estar vazio): $ARGUMENTS

Antes do passo 1, confira com `git status` que a pasta é um repositório git, que a árvore está limpa e que a branch atual não é a principal. Sem repositório, proponha `git init` e espere a resposta. Na principal, proponha `git switch -c chore/builderdev-setup` e espere a resposta.

Se os comandos `builderdev` não estiverem no PATH, use `node "${CLAUDE_PLUGIN_ROOT}/dist/cli.js"` no lugar.

## 1. Registre a linha de base

```bash
builderdev stats
```

Anote o número de sessões e a mediana de tokens na abertura: eles entram no relatório do passo 11. Anote também a data de hoje, que será o `--split-at` das comparações futuras. Como o Claude Code apaga históricos antigos, a linha de base também vai para um arquivo no passo 2.

## 2. Crie a estrutura

```bash
builderdev init
builderdev stats --json > .dev/.local/linha-de-base.json
```

Sem históricos do Claude Code no passo 1, rode só o `init` e registre isso no relatório.

## 3. Reconheça o repositório

Siga `${CLAUDE_PLUGIN_ROOT}/skills/setup/reconhecimento.md`. Ele grava `.dev/.local/migration/inventario.md` e faz ao usuário a única pergunta até o passo 7. Os passos seguintes leem do inventário.

## 4. Divida os arquivos de memória

Passe os arquivos de `## Memória` do inventário confirmados pelo usuário:

```bash
builderdev migrate split MEMORY.md ERRORS.md
```

Se não houver nenhum, pule este passo e os passos 5 e 8: o `.dev/CLAUDE.md` do passo 6 sai do inventário.

A saída lista um candidato por linha; os arquivos ficam em `.dev/.local/migration/NNN.md`.

## 5. Decida cada candidato

Use como valores de `module` a lista de `## Módulos` do inventário, a mesma em todas as entradas. Acrescente uma área só quando um candidato não couber em nenhuma.

Trabalhe em lotes de 10 a 15 candidatos: abra cada `NNN.md` do lote com Read e aplique a pergunta do critério de durabilidade:

> Se esta entrada sumisse, alguém lendo o código final repetiria o erro ou refaria uma investigação grande?

Cada candidato recebe exatamente uma decisão:

- **criar entrada**: passa no critério. Rode `builderdev entry new --track <bug|conhecimento> --slug <assunto>` e preencha o arquivo: `summary` de uma linha que permite decidir pelo índice, `module` da lista, `tags` reusadas, e na trilha `bug` os `symptoms`, `root_cause`, `resolution` e `occurrences: 1`. Corpo de até 40 linhas, só com o que o frontmatter não cobre, citando arquivos e funções pelo nome.
- **fundir com NNN**: trata do mesmo assunto que outro candidato. A entrada é uma só e reúne os dois.
- **claude-md**: vale para qualquer tarefa no projeto. Vai para o `.dev/CLAUDE.md` no passo 6.
- **descartar**: narrativa de sessão, lista de mudanças, o que o código, um comentário, o `git log` ou o README já deixam claro, ou o que já está na memória automática do Claude Code.

Registre cada decisão em `.dev/.local/migration/decisoes.md`, uma linha por candidato:

```markdown
| candidato | origem | decisão | motivo |
|---|---|---|---|
| 007 | ERRORS.md:40-58 | entrada viewshed-crs-metrico | causa não aparece no código |
```

Ao fim de cada lote, rode `builderdev lint` e corrija o que ele apontar. Avisos `corpus-module` e `corpus-tag` sugerem um valor já usado: troque por ele.

## 6. Monte o .dev/CLAUDE.md

Leia o template em `${CLAUDE_PLUGIN_ROOT}/templates/CLAUDE.md` (ou o `.dev/CLAUDE.md`, se um setup anterior já o criou) e os arquivos de `## Instrução` do inventário: `CLAUDE.md`, `.claude/CLAUDE.md`, `AGENTS.md`, `GEMINI.md` e os de outras ferramentas. O `CLAUDE.local.md` é pessoal e fica fora. Os `CLAUDE.md` de subpastas e os de outras ferramentas ficam onde estão: traga deles só o que vale para o repositório todo. Se `## Módulos` marca `sem código`, siga `${CLAUDE_PLUGIN_ROOT}/skills/setup/greenfield.md`.

Grave `.dev/CLAUDE.md` assim:

- preencha o template com o `CLAUDE.md` atual, os candidatos `claude-md` e as seções `## Comandos` e `## Convenções` do inventário. Sem `CLAUDE.md` e sem candidatos, o inventário é a única fonte;
- para cada linha, pergunte: removê-la faria o Claude errar? Se não, corte. Entram comandos que não se adivinham, estilo que difere do padrão da linguagem, como testar, convenção de commits e branches, decisões de arquitetura e peculiaridades do ambiente. Ficam de fora o que se descobre lendo o código, convenções padrão, descrição arquivo por arquivo, o que muda com frequência e óbvios;
- cada linha tem evidência no inventário, num candidato ou na resposta do usuário. Os comandos vêm de `## Comandos`, nunca de suposição; o que faltar vira pendente no passo 7;
- remova as instruções de ler `MEMORY.md`, `ERRORS.md` ou qualquer arquivo "antes de começar", também dos `CLAUDE.md` de subpastas: a linha de descoberta do template substitui todas;
- quando o `CLAUDE.md` atual já tiver regras equivalentes às de "Como trabalhar", mantenha uma versão só;
- apague os comentários `<!-- -->` e os marcadores `<...>` do template.

Rode `builderdev lint .dev/CLAUDE.md`: o limite é de 150 linhas.

## 7. Peça confirmação antes de trocar o CLAUDE.md da raiz

Mostre ao usuário: o tamanho do `CLAUDE.md` atual e do novo `.dev/CLAUDE.md` em linhas, o que saiu do texto antigo e os pendentes. Pergunte se pode trocar o conteúdo do `CLAUDE.md` atual (ou criar um na raiz, se não houver) e do `AGENTS.md` e do `GEMINI.md` que existirem por uma única linha:

```markdown
@.dev/CLAUDE.md
```

Espere a resposta. Com a aprovação, faça a troca. Sem ela, deixe o `CLAUDE.md` da raiz como está, pule o passo 8 (os arquivos antigos continuam sendo lidos por ele) e diga no relatório que a troca ficou pendente.

## 8. Remova os arquivos antigos num commit próprio

```bash
git rm MEMORY.md ERRORS.md
git commit -m "chore: remove MEMORY.md e ERRORS.md migrados para .dev/" -- MEMORY.md ERRORS.md
```

Inclua os outros arquivos de memória migrados no passo 4, e só os que existiam. O conteúdo continua no histórico do git.

## 9. Valide e instale os hooks

```bash
builderdev lint
builderdev reindex
builderdev hooks install
builderdev sync --keep-all
```

Corrija o que o `lint` apontar e rode de novo até sair sem erro. O `sync --keep-all` registra a versão e as seções adaptadas em `.dev/builderdev.json`.

## 10. Converta os planos existentes

Siga `${CLAUDE_PLUGIN_ROOT}/skills/setup/planos.md` para levar a `.dev/plans/` os planos que o usuário escolheu no passo 3.

## 11. Reporte

Sua resposta final contém:

1. candidatos: total, quantos viraram entrada, fundidos, foram para o `.dev/CLAUDE.md` e descartados (conte pelo `decisoes.md`), ou que não havia arquivos de memória;
2. as entradas criadas, por trilha e `module`;
3. o contexto de abertura antes: a mediana do passo 1;
4. o contexto de abertura depois, estimado: some os bytes de `CLAUDE.md`, `.dev/CLAUDE.md`, `.dev/memory/index.md` e `.dev/errors/index.md` (`wc -c`) e divida por 4. Explique que a mediana do passo 1 inclui o prompt de sistema e as ferramentas e que a medida real vem de `builderdev stats --split-at <data de hoje>` depois de algumas sessões;
5. os planos convertidos, arquivados e deixados de fora no passo 10;
6. os arquivos novos e alterados que o usuário deve revisar e commitar (`.dev/`, `CLAUDE.md`, `.gitignore`) e os pendentes, com o inventário como referência.
