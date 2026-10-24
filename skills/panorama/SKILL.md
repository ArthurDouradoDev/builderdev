---
name: panorama
description: Panorama do projeto em até 3 parágrafos curtos - onde está, o maior risco com a evidência e o que fazer a seguir - escrito a partir do builderdev report. Responde no chat e não grava nada.
disable-model-invocation: true
---

# Panorama

Diga ao usuário em que pé o projeto está, com base só no relatório do `builderdev`. Siga os três passos abaixo, nesta ordem.

Se os comandos `builderdev` não estiverem no PATH, use `node "${CLAUDE_PLUGIN_ROOT}/dist/cli.js"` no lugar.

## 1. Leia o relatório

```bash
builderdev report
```

O relatório tem até 4000 caracteres, feitos por script a partir dos planos, do git e das notas, e traz:

- cada plano com progresso, prioridade, meta, previsão e o ritmo (dias por fase);
- `próximo:` e `depois:`, as fases que podem começar, na ordem em que o painel as mostra;
- os alertas, com o código entre colchetes;
- `nota (<fase>)`, a nota de retomada da fase ativa, com a confiança;
- as últimas fases concluídas, com o `Feito`, os `Desvios` e o `Pendente` do commit de cada uma;
- os arquivos fora do escopo e a versão do projeto frente à do plugin.

Se o comando falhar (sem `.dev/`, fora de um repositório), diga isso ao usuário e termine aqui.

## 2. Escreva o panorama

No máximo **3 parágrafos curtos**, nesta ordem:

1. **Onde o projeto está:** os planos em andamento, o progresso e a meta com a previsão, quando houver.
2. **O maior risco**, com a evidência que o sustenta: o número, o alerta ou a linha do relatório. Escolha um só. Sem meta, sem alerta e sem pendência que preocupem, diga que não há risco visível no relatório.
3. **O que fazer a seguir:** a fase de `próximo:` ou o risco do parágrafo anterior, em uma ação concreta.

Regras:

- Cite só o que está no relatório. Não deduza o que ele não mostra: causa de atraso, trabalho de outra pessoa, estado do código. Se uma informação faz falta, diga que o relatório não a traz.
- `sem notas no commit` quer dizer que o commit não tem as linhas de nota, não que a fase deu certo ou errado.
- `previsão depois de 3 fases concluídas` quer dizer que ainda falta histórico para prever: não invente data.
- Escreva em português, em prosa, sem tabela e sem lista. Números e nomes de fase como estão no relatório.

## 3. Termine

Responda no chat. Não grave arquivo, não rode `builderdev start`, `stop` nem `sync`, e não corrija nada: o panorama só descreve.
