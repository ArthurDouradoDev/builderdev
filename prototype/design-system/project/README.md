BuilderDev é um painel local para quem coordena agentes de código em vários repositórios. A interface existe para uma pergunta: **o que está esperando por mim agora?** Tudo o que segue serve a essa pergunta. A superfície é calma e neutra, e a cor aparece só onde há algo a fazer.

## A regra de cor

Só o que pede ação tem cor. Antes de pintar qualquer coisa, pergunte qual destes quatro estados ela é:

| Estado | Token | Onde aparece |
|---|---|---|
| Espera por você | `human` (texto: `human-ink`, fundo: `human-bg`) | fase entregue, botão `go`, LED `e`, contador da navegação, anel de foco |
| A IA está executando | `ai` (`ai-ink`, `ai-bg`) | LED `a` pulsando, segmento `a` da trilha, passo em execução |
| Risco real | `risk` (`risk-bg`) | atraso, portão faltando, causa raiz de erro, linhas removidas |
| Nenhum dos três | `done`, `pend`, `ink*` | todo o resto |

- **Concluído não é verde.** Trabalho concluído recua para `done`, um neutro escuro. Verde (`ok`) significa só "a verificação passou": switch ligado, testes, resolução de um erro.
- `warn` é atenção sem bloqueio (árvore suja, aviso de lint). Use pouco.
- Por tela, deixe um único elemento laranja dominante: o destaque de revisão ou o botão Aprovar. Se dois competem, um deles está errado.
- Laranja e azul diferem em claridade além de matiz, e todo estado vem com texto ou forma (LED + nome, tag com palavra). Nunca dependa só da cor.

## Profundidade

Três níveis, nunca mais:

1. **Bandeja**: `bg`. A barra lateral fica direto sobre ela, sem caixa.
2. **Elevado**: `surface` (a área de conteúdo, `r-lg`, `sh1`) e, sobre ela, cartões em `panel` com `sh1`. Camadas flutuantes (gaveta, paleta, atividade, toast) usam `sh-pop`.
3. **Rebaixado**: `sunken` + `inset`. Tudo onde se lê um valor ou se digita: inputs, busca, readouts, trilhos, segmentados, instrumentos.

Dentro de um cartão, separe com `line` (1px) ou com blocos `panel2`. Não coloque cartão dentro de cartão. A barra vertical de 3px existe em dois lugares só: o destaque de revisão (`human`) e o item selecionado de uma lista (`ink`), sempre encostada na borda.

## Tipografia

- **Hanken Grotesk** para interface e texto (`--font-sans`); **JetBrains Mono** para tudo que é dado (`--font-mono`): caminhos, branches, datas, contagens, atalhos, rótulos de fase. Carregue as duas do Google Fonts nos pesos 400/500/600/700 e 400/500.
- Mono sempre com `font-variant-numeric: tabular-nums`.
- Títulos em 600 com tracking negativo (`page-title` −0.028em). Texto em `body` (14px/1.5). Interface densa em `ui` (13.5px).
- Rótulos de grupo em `label`, em caixa de frase. A única caixa alta é `overline`, nos subgrupos da lista de repositórios.
- Texto corrido até 72ch (`prose`).

## Forma e espaço

- Raios: `r-sm` (9px) para controles, `r-md` (13px) para blocos internos, `r-lg` (18px) para cartões e camadas, `r-pill` para tags e contadores. Nada fica com canto vivo.
- Espaçamento segue os passos de `space-2` a `space-28`. Entre cartões, `space-16`; padding de cartão, `space-18`; padding de página, `space-28`.
- Layout: barra lateral de 248px + surface com 8px de respiro até a janela; conteúdo centralizado até 1160px.

## Movimento

- Hover e troca de cor em `dur-fast` (120ms). Tema e véu em `dur-med`. Gaveta em `dur-drawer` com `cubic-bezier(.2,.8,.2,1)`.
- Ao trocar de tela, os blocos sobem 6px em sequência (40ms de intervalo). Uma vez, não em loop.
- Só duas animações contínuas: o pulso do LED `a` e a varredura do segmento `a`. Ambas dizem "a IA está trabalhando".
- Botões táteis afundam 2px ao clicar (`pri`, `go`).
- Respeite `prefers-reduced-motion`: tudo desliga.

## Foco e teclado

- Anel de foco: 2px sólido em `human`, offset 2px, `r-xs`.
- O app é operável pelo teclado: R abre a próxima revisão, Ctrl K a paleta, Ctrl ⏎ aprova, / foca o filtro, G C / G P / G R navegam, Esc fecha. Mostre o atalho (`.kbd`) junto da ação.

## Voz e texto

- Português do Brasil, segunda pessoa implícita, frases curtas. "A F5 espera sua conferência", não "Atenção: há uma fase pendente de validação".
- Nomeie pelo que a pessoa reconhece: "Memória e erros", "Carteira", "Devolver", não os nomes de arquivo internos. Caminhos aparecem em mono quando são o dado (`.dev/config.json`).
- Botões começam com verbo: Aprovar fase, Devolver, Sincronizar, Instalar nos 4.
- Toasts no passado e com prova: "F5 aprovada · commit a96e6f7", com Desfazer quando der.
- Erros dizem o que faltou e onde: "Portão de design sem registro nesta fase".
- Sem emoji, sem ponto de exclamação, sem "Atenção:".

## Iconografia

Ícones de traço, 16px, `stroke-width` 1.6, pontas e junções arredondadas, `currentColor`, desenhados à mão no protótipo. São **provisórios**: ao implementar, troque por um conjunto de traço com a mesma espessura (Lucide em 1.5–1.75 é o mais próximo) e mantenha o tamanho de 16px na navegação e 17px nos botões de ícone. Nada de glifos Unicode (▲ ● ✓) como ícone.

## Marca

A marca é um quadrado `ink` com três barras crescentes, a última em `human`. Ver o grupo Logos. Não há wordmark; o nome é texto em Hanken Grotesk 600.

## Contraste

Verificado nos dois temas (WCAG 2):

- `ink` e `ink2` passam com folga em qualquer superfície. `ink3` passa sobre `panel` e `panel2` e cai para 3.8:1 sobre `sunken` no claro: use-o lá só para placeholder de 13px ou mais.
- `ink4` não é cor de texto; serve para chevrons e marcadores.
- Pares tingidos (`human-ink` sobre `human-bg`, `risk` sobre `risk-bg`, `warn`, `ok`) ficam entre 4.35 e 4.5:1 no claro, no limite de AA. Use-os só em rótulos curtos de peso 500.
- **Decidido (27/11):** `human` no claro passou de `#f0561d` para `#cf430c`, e o rótulo branco do botão `go` chega a 4.7:1 (AA). `#d9480f` dava só 4.3:1. No escuro, `on-human` já é tinta escura (6.5:1).
- Diferenças em relação ao protótipo: o botão desabilitado e os rótulos inativos da trilha passaram de `ink4` para `ink3`, para serem legíveis.
