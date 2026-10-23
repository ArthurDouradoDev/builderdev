---
name: sync
description: Leva ao projeto o que mudou no plugin desde a última sincronização (template do plano, seções do .dev/CLAUDE.md, .gitignore e git hook). O script atualiza o que o projeto não editou; os conflitos são resolvidos com o usuário, um a um.
disable-model-invocation: true
---

# Sync

Atualize as cópias do plugin neste projeto sem perder o que foi editado nele. Siga os cinco passos abaixo, nesta ordem.

Se os comandos `builderdev` não estiverem no PATH, use `node "${CLAUDE_PLUGIN_ROOT}/dist/cli.js"` no lugar.

## 1. Compare

```bash
builderdev sync --check
```

Mostre a tabela ao usuário. Cada item está num destes estados:

- `atual`: igual ao plugin;
- `desatualizado`: o projeto não mexeu e o plugin mudou; o script substitui;
- `editado`: só o projeto mexeu; fica como está;
- `conflito`: o projeto e o plugin mexeram, ou não há registro anterior para saber quem mexeu;
- `ausente`: não existe no projeto.

Se a última linha for `tudo em dia`, diga isso e termine aqui.

## 2. Aplique o que é seguro

```bash
builderdev sync
```

O script substitui os itens desatualizados, cria o template ausente, completa o `.gitignore` e instala ou atualiza o git hook. Ele nunca toca em item `editado` ou `conflito`.

## 3. Resolva cada conflito com o usuário

Para cada item que ainda estiver em `conflito`, e para cada seção do `.dev/CLAUDE.md` em `ausente`:

1. Leia a versão do projeto (a seção `## <título>` do `.dev/CLAUDE.md`, ou o arquivo) e a do plugin, em `${CLAUDE_PLUGIN_ROOT}/templates/CLAUDE.md` ou `${CLAUDE_PLUGIN_ROOT}/templates/plan.md`.
2. Mostre ao usuário o que difere, em poucas linhas: o que o plugin trouxe de novo e o que o projeto tem de seu.
3. Proponha uma versão que mantenha as regras do projeto e traga o que o plugin mudou. Seção ausente: proponha o texto do plugin e onde entra.
4. Espere a resposta. Grave só o que o usuário aprovou. Se ele preferir manter a versão do projeto como está, ou não quiser a seção ausente, não grave nada e anote o item.

Depois de resolver todos, rode `builderdev sync` de novo, com um `--keep <item>` para cada item anotado (a chave como aparece na tabela, por exemplo `--keep ".dev/CLAUDE.md#Fluxo de fases"`). O `--keep` registra a versão do plugin como vista: o item passa a `editado` e só volta a pedir atenção quando o plugin mudar de novo. A versão do projeto passa para a do plugin quando não sobra pendência.

## 4. Valide

```bash
builderdev lint
builderdev reindex
```

Uma versão nova pode trazer regra nova de formato. Se o `lint` apontar erro em plano ou entrada, liste no relatório e não corrija aqui: é outra tarefa. Erro no `.dev/CLAUDE.md` que você acabou de gravar, corrija.

## 5. Reporte

Em até 6 linhas:

1. a versão antes e depois (primeira linha do `builderdev sync --check`);
2. o que foi substituído, criado ou fundido, e o que ficou como estava a pedido do usuário;
3. o que o `lint` apontou, se apontou;
4. os arquivos para revisar e commitar juntos: `.dev/builderdev.json` e os atualizados;
5. que o `.dev/CLAUDE.md` novo vale a partir da próxima sessão.
