---
track: bug
type: build
module: harness
summary: Importar createRequire de node:module em código da CLI quebra dist/cli.js, cujo banner já declara essa variável
tags: [esbuild, bundle, createrequire, esm, sqlite]
symptoms:
  - "SyntaxError: Identifier 'createRequire' has already been declared ao executar dist/cli.js"
  - O typecheck e os testes que usam o código-fonte passam; só o pacote gerado por npm run build quebra
root_cause: scripts/build.mjs injeta no topo do pacote da CLI `import { createRequire } from 'node:module'; const require = createRequire(...)`; um import igual no código-fonte vira declaração duplicada no mesmo escopo do pacote.
resolution: Não importar createRequire nos módulos empacotados; carregar módulos embutidos com process.getBuiltinModule('node:sqlite'), como faz src/harness/store/sqlite.ts.
occurrences: 1
applies_when:
  - Adicionar código que precisa de require ou de um módulo embutido opcional na CLI ou no desktop
  - Um teste que empacota o código com esbuild passa, mas o dist/cli.js falha ao iniciar
created: 2026-12-17
updated: 2026-12-17
---

# createRequire duplicado no pacote da CLI

O banner da CLI em `scripts/build.mjs` já declara `createRequire` e `require`. Qualquer módulo empacotado que importe `createRequire` produz o erro acima; o `tsc` e o vitest não o veem, porque só o pacote junta os dois no mesmo escopo.

`loadSqlite()` em `src/harness/store/sqlite.ts` usa `process.getBuiltinModule('node:sqlite')`: não precisa de `require`, e deixa o Node sem SQLite responder `unsupported_runtime` só nos comandos que usam o diário.

Confira com `npm run build && node dist/cli.js --help` depois de adicionar um import de `node:module`.
