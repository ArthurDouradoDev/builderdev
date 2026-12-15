---
track: bug
type: build
module: client
summary: Regex com U+2028 ou U+FEFF literal passa no tsc, mas o vitest (oxc) falha com "Unterminated regular expression"
tags: [regex, vitest, oxc, unicode, esquema]
symptoms:
  - "[PARSE_ERROR] Unterminated regular expression em src/client/schema.ts:38 ao rodar o vitest"
  - Suítes que importam o módulo falham com 0 testes, enquanto `tsc --noEmit` passa
root_cause: O texto do regex foi gravado com o separador de linha U+2028 (e um BOM U+FEFF) literais; o tsc os tolera, mas o parser do vitest os trata como quebra de linha dentro do literal.
resolution: Escrever sempre como escape ( , ﻿) e conferir o arquivo com um scan de pontos de código fora do ASCII visível.
occurrences: 1
applies_when:
  - Escrever classes de caracteres Unicode invisíveis em regex ou string
  - Um módulo novo faz suítes inteiras falharem sem nenhum teste executado
created: 2026-12-15
updated: 2026-12-15
---

# Regex com caractere invisível literal

`FORBIDDEN_SINGLE` e `FORBIDDEN_TEXT` em `src/client/schema.ts`, e o `replace(/^﻿/u, '')` em `src/harness/identity.ts`, chegaram ao disco com os caracteres reais no lugar dos escapes. Só o vitest acusou; o `typecheck` e o build não.

Antes de entregar um arquivo com regex de caracteres invisíveis, confira que não restou nenhum U+2028, U+2029, U+202A-202E, U+2066-2069, U+0080-009F ou U+FEFF literal. Ferramentas que reescrevem texto podem converter ` ` em caractere real.
