# Papéis de skills

Rode `builderdev skills` e cruze as descrições e origens com os módulos, a stack, os testes e as convenções do inventário. Preserve as escolhas existentes que ainda servem ao projeto. Considere os papéis `design`, `identidade-visual`, `ux`, `seguranca`, `performance`, `testes` e `docs` que se aplicam à stack. Prefira uma candidata com compatibilidade demonstrável com o código, os comandos ou as convenções do projeto.

**Parada (gosto):** se duas skills instaladas disputam um papel necessário e as evidências da stack e do inventário não distinguem as duas, mostre a diferença de abordagem e peça a preferência.

Grave `.dev/skills.yml` para versionar. Use o identificador exibido pelo comando (inclusive o prefixo do plugin) e um motivo específico do projeto:

```yaml
design:
  skill: frontend-design
  why: front em React com tokens próprios em src/styles/tokens.css
```

Deixe sem entrada o papel sem candidata, registre em `## Premissas` do inventário o uso do checklist do plugin e use `{}` se o mapa ficar vazio.
