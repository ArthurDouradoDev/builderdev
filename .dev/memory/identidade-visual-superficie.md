---
track: conhecimento
type: decisao
module: dashboard
summary: Identidade visual escolhida é a Superfície (não Atlas); tokens em prototype/design-system; laranja human #cf430c por AA
tags: [design, tokens, identidade-visual]
applies_when: [Ao criar ou restilizar telas do painel, Ao trocar os tokens provisórios de src/dashboard/ui/styles.css, Ao propor nova direção visual]
created: 2026-11-27
---

# Identidade visual: Superfície

A direção escolhida (26-27/11) é a **Superfície**, um minimalista claro por padrão com tema escuro de verdade. A fonte da verdade é `prototype/design-system/project/` (`tokens.json`, `tokens.css`, README e 16 componentes), tirado de `prototype/superficie.html`.

## Descartadas, para não serem propostas de novo

- **Atlas** (`prototype/identidades.html`): a estrutura era boa (decisão primeiro, tabela densa, alertas à vista), mas o papel quente com serifa parece tema da Anthropic num plugin do Claude Code.
- **Livro-razão**, **Vidro** e **Bancada** (`prototype/direcoes.html`): o usuário rejeitou o caminho "diferentão" e quer algo moderno e minimalista. O vidro envelhece rápido e pesa na GPU do Windows.
- **Nítido** e **Traço** (`prototype/minimal.html`): peles alternativas do mesmo layout. Foi escolhida a Superfície.

## Regras que o código não explica

- Só tem cor o que pede ação: laranja (`human`) = espera por você, azul (`ai`) = IA executando, vermelho (`risk`) = risco. Concluído é neutro escuro, nunca verde.
- Profundidade em três níveis: bandeja (barra lateral), superfície (área de trabalho) e cartões, sem bordas. Campos e trilhas ficam rebaixados; botões e item ativo, elevados.
- `human` no claro é `#cf430c`, e não o `#f0561d` original: o rótulo branco do botão Aprovar precisa de 4,5:1 (AA) e chega a 4,7:1. `#d9480f` dava só 4,3:1. Não clareie esse laranja.

## Ainda em aberto (27/11)

Nada commitado. `src/dashboard/ui/styles.css` ainda usa os tokens provisórios. Os ícones são provisórios (o README sugere Lucide, traço de 1,5 a 1,75). Falta testar com dados reais.
