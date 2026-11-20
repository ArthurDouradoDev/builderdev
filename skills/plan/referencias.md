# Pesquisa e biblioteca de referências

Consulte primeiro `.dev/refs/index.md`. Rode `builderdev reindex` se faltar. Leia as notas relevantes e use `builderdev recall --refs <termos>` para localizar notas pelo frontmatter. Pesquise fora apenas as lacunas. Cite as fontes na seção pedida pelo perfil e grave cada nova referência em `.dev/refs/<slug>.md`, criando a pasta se faltar.

```yaml
---
source: https://exemplo.org/projeto
read: AAAA-MM-DD
revision: "<commit ou versão, se disponível>"
summary: "<uma linha sobre a contribuição da fonte>"
tags: [tema]
feeds: [design, ui]
---
```

Use em `feeds` os papéis ou tipos de plano atendidos. Em até 40 linhas de corpo, descreva o que a fonte oferece, o que se aplica e por quê. Valide com `builderdev lint .dev/refs` e regenere com `builderdev reindex`.
