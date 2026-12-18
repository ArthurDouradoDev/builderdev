# Análise da interface do painel

Data: 12/11/2026 · Escopo: `src/dashboard/ui/` (home, página de projeto e página de plano, nos temas claro e escuro).

## Resumo

O painel tem boa base técnica (tokens, tema escuro, acessibilidade), mas parece genérico porque quase tudo é o padrão: fonte do sistema, azul padrão, e toda informação dentro de uma caixa arredondada com o mesmo peso. O próprio CSS admite isso na linha 1 de `styles.css`: "tokens provisórios, trocáveis quando houver identidade visual".

## Cores

- **Azul genérico com dois significados.** O `#2563eb` sobre cinza-azulado é a paleta mais comum de dashboard gerado. Pior: `--accent` e `--st-ativa` são a mesma cor, então "fase ativa", botão primário, filtro selecionado, prioridade alta, links e hash de commit competem entre si.
- **Laranja de atenção banalizado.** 9 dos 18 cards estão "com atenção", cada um com selo, borda lateral, borda colorida e caixa de alerta. Quando metade da tela grita, nada se destaca.
- **Destaque no lugar errado.** O único botão sólido da tela é "Atualizar", uma ação secundária.
- **Sugestão:** deixar os neutros carregarem a interface, reservar cor só para status e escolher um acento que não seja azul nem coincida com um status.

## Fontes

- **Sem personalidade.** `system-ui` vira Segoe UI no Windows. Os pesos 550 e 650 não existem nela e são arredondados, então o resultado varia por plataforma.
- **Escala comprimida.** Quase tudo é 13px em cinza; título de card (15px) e texto (13px) mal se distinguem.
- **Rótulos em caixa alta repetidos.** AGORA, CONTEXTO, OBJETIVO, FASES, PLANOS, FICOU PARA DEPOIS, FORA DO ESCOPO e RESTRIÇÕES HERDADAS usam o mesmo estilo em maiúsculas espaçadas, a marca mais reconhecível de interface gerada.
- **Sugestão:** a identidade natural da ferramenta é a monoespaçada (branches, ids de plano, comandos). Usar IBM Plex Sans + IBM Plex Mono servidas localmente, com a mono nos títulos e ids, e trocar metade dos rótulos em caixa alta por títulos normais.

## Espaçamento e harmonia

- **Caixa dentro de caixa.** Indicadores, "Agora", cards, contexto, painel da fase, nós do grafo e alertas têm todos borda, raio de 10px e sombra. Falta contraste entre o que é contêiner e o que é conteúdo.
- **Grade irregular na home.** O card do DT tem uns 450px de altura (12 alertas) ao lado de cards de 100px.
- **Card sem hierarquia interna.** São 8 a 10 linhas de 13px separadas por " · ", todas com o mesmo peso.
- **Página do plano desbalanceada.** O grafo ocupa uma faixa de 120px com rolagem horizontal para 5 nós e deixa um vazio enorme embaixo. O conteúdo real fica espremido num painel de 440px com rolagem própria e blocos de código com outra rolagem dentro.
- **Linhas longas demais.** O bloco de contexto chega a cerca de 150 caracteres por linha; o confortável é 70 a 80.

## UX

- **Indicadores duplicados.** Os quatro blocos de números (18, 9, 11, 5) repetem as contagens dos filtros logo abaixo. Dá para remover e manter só os filtros.
- **Alertas sem agrupamento.** O DT lista 7 vezes "plano X parado"; deveria ser "7 planos parados". No card, mostrar no máximo 2 e "+N". O prefixo "Atenção:" repete o que ícone, cor e selo já dizem.
- **Ruído permanente.** "memória 0 · erros 0" e "verify: aprovado, sem mudança desde então" aparecem sempre; deveriam aparecer só quando há problema.
- **Carregamento.** As páginas de projeto e plano ficam de 2 a 3 segundos numa tela vazia com "carregando…", enquanto a home tem esqueleto. Dá para renderizar na hora com os dados que a home já tem.
- **Ícones de fonte.** ▲ ● ✓ ✕ ✎ variam por sistema; um conjunto pequeno de SVG resolve.
- **Sem marca.** O título é "Projetos" com um caminho de pasta, o favicon está vazio e nada diz BuilderDev.
- **Informação escondida em `title`.** Hash, autor, comando do verify e ritmo só aparecem ao passar o mouse.

## O que manter

- A faixa "Agora" é a melhor ideia da tela.
- A barra segmentada de fases é o elemento mais próprio do produto e pode virar a assinatura visual.
- Os sinais que não dependem de cor (listras, ícone + texto) e o foco de teclado estão bem resolvidos.

## Ordem sugerida

1. **Ajustes rápidos, só CSS e texto:** remover os indicadores, separar acento de status, rebaixar "Atualizar", tirar bordas e sombras internas, limitar largura de leitura, agrupar alertas.
2. **Estrutura:** trocar a grade de cards da home por linhas densas (projeto, branch, barra de fases, estado), e dar ao painel da fase a largura principal na página do plano.
3. **Identidade:** fonte, acento, ícones SVG, nome e favicon.
