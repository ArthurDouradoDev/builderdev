# Decisões de interface · Fase 1

Telas da Fase 1 do `CONCEPCAO.md` (rev. 5), exploradas em três rodadas e **aplicadas em `prototype/torre/` (03/12)**. As explorações foram apagadas depois da aplicação. As referências abaixo abrem a torre direto no estado de cada tela (`torre/index.html?…`); `&study=0` esconde a barra de estudo e `&theme=dark` abre no escuro.

Regra que vale para todas as telas: a estrutura da Superfície fica. O menu lateral usa a cor de fundo, e a área principal é uma superfície mais clara com cantos arredondados. Os tokens são os de `design-system/project/tokens.css`: laranja `--human` quer dizer "esperando você", azul `--ai` quer dizer agente e vermelho `--risk` quer dizer risco.

---

## 1. Casca · aprovada na rodada 3

Referência: `torre/index.html` (com `?rail=1`, abre recolhido; a tecla `[` alterna e a escolha fica salva).

- **Menu lateral sem "Para você".** Esse conteúdo já está na tela Agora e não se repete na lateral.
- **Menu retrátil.** Abre expandido (248 px) por padrão. O botão de recolher fica ao lado do nome do workspace. Recolhido, o menu vira um trilho de 64 px que mostra só os ícones, com o rótulo na dica ao passar o mouse.
  - Para expandir de novo: clique no logo ou tecla `[`, que alterna entre os dois estados.
  - O estado fica salvo no navegador (`bd.rail`).
- **Rodapé de agentes (46 px).** Uma faixa fixa embaixo da superfície, com:
  - uma pílula por agente rodando;
  - um botão para parar;
  - `+ Delegar`;
  - o gasto do dia;
  - o estado de git e dos MCPs.
  Com o menu recolhido, o rodapé ocupa a largura toda. O indicador de sincronização saiu da barra do topo e foi para esse rodapé.
- **Por quê:** o menu recolhido devolve 184 px ao Quadro e à Agora, e o rodapé deixa os agentes visíveis em qualquer tela sem ocupar a lateral.

## 2. Agora · opção A, aprovada na rodada 2

Referência: `torre/index.html?view=agora`.

- **Briefing por quem age.** No topo, uma frase resume o dia. Abaixo, três colunas: **Para você**, **Com agentes** e **Projetos**.
- **Por quê:** responde de cara "o que depende de mim, o que está andando sem mim e como estão os projetos", sem precisar abrir o Quadro.

## 3. Agentes · opção B, escolhida na rodada 2

Referência: `torre/index.html?view=agentes` (custos em `&ag=costs`).

- **Caixa de sessões.** À esquerda, a lista de sessões agrupada por estado. À direita, o detalhe da sessão selecionada, com:
  - a saída do agente chegando em tempo real (streaming);
  - os tokens gastos;
  - um campo para orientar o agente.
- **Custos agregados saem da tela principal.** Ficam numa subpágina aberta por "Tokens e custos →". Na opção A, eles ocupavam espaço demais.
- **Por quê:** acompanhar e orientar uma sessão é a tarefa frequente, e ver o custo total é a ocasional.

## 4. Quadro · A2 com três visões

Referência: `torre/index.html?view=quadro&qmode=raias|eis|lista`.

### 4.1 Estrutura comum

- **Faixa "Aguardando você" no topo, em todas as visões.** Mostra o que os agentes entregaram e que só você pode concluir. Cada card tem **Conferir**, que leva a tarefa para Concluído, e **Rejeitar**, que a devolve para Em andamento junto com o motivo. **Conferir em sequência** (tecla `R`) passa pelos cards um a um.
- O seletor de visão (KanBan · Eisenhower · Lista) fica no cabeçalho, com **Nova tarefa** (tecla `N`) e o filtro por quadrante (Todos, Q1–Q4).

### 4.2 Nomes das colunas

| Status no arquivo (`.dev/tasks/`) | Rótulo na tela | Linha de apoio |
|---|---|---|
| `ideia` | Ideia | solta, ainda sem critério |
| `pronto` | **A fazer** | refinada · pode começar |
| `em-andamento` | Em andamento | — |
| `aguardando-validacao` | (faixa "Aguardando você") | agentes entregaram · só você conclui |
| `concluida` | Concluído | conferida e fechada |

- **"Pronto" virou "A fazer" só na tela.** O status no arquivo continua `pronto`. "Pronto" se confundia com "Concluído".
- **Concluído quer dizer que a tarefa foi conferida e fechada por um humano.** Um agente nunca conclui uma tarefa.

### 4.3 KanBan (antes chamado Raias)

- Cada coluna é um status, e **arrastar o card para outra coluna muda o status** no arquivo.
- **Arrastar dentro da mesma coluna muda a prioridade**: quem está acima tem prioridade maior.
- Regras por causa dos agentes:
  - A faixa "Aguardando você" **não aceita cards arrastados**. Só um agente põe uma tarefa ali, e ela sai por Conferir ou Rejeitar.
  - Uma tarefa de agente que está Em andamento **não pode ir direto para Concluído**; ela passa pela conferência. Uma tarefa sua pode.
  - Arrastar uma tarefa de agente para Em andamento **inicia o agente**, e por isso pede confirmação.
- Ao passar o mouse, o card mostra botões rápidos (Iniciar, Delegar).

### 4.4 Eisenhower

- Matriz com os eixos de urgência e importância. Cada linha mostra a etapa da tarefa e o dono.
- **Arrastar entre quadrantes muda a urgência e a importância**, não o status.
- Cada quadrante tem uma ação em lote:
  - Q2 **Planejar**: manda as tarefas para A fazer.
  - Q3 **Delegar N ao agente**.
  - Q4 **Arquivar N**.
- Tarefas concluídas ou aguardando conferência não aparecem na matriz; as que aguardam já estão na faixa.

### 4.5 Lista

- Tabela agrupada por etapa (Em andamento, A fazer, Ideia, Concluído) e ordenada por quadrante dentro de cada grupo. As colunas são: Tarefa · Dono · Quad. · Skills · Atualizada.
- **Não tem arrastar**; é a visão para editar várias tarefas de uma vez:
  - caixas de seleção, com uma barra de ações em lote (status, dono, quadrante, arquivar);
  - dono e quadrante editáveis na própria célula;
  - ordenação clicando no cabeçalho de cada coluna.

### 4.6 Em todas as visões

- Um clique no card abre o detalhe da tarefa.
- O menu ⋯ do card tem: trocar dono, mudar quadrante, abrir no plano e arquivar.

### 4.7 Lado Projetos · protótipo em avaliação (03/12)

Referência: `torre/index.html?view=quadro&side=projetos&pmode=port|tempo|rev`.

- **Seletor `Tarefas | Projetos` ao lado do título do Quadro.** Os dois lados têm visões próprias, porque projeto se planeja em outro nível: o recurso escasso é a atenção, a urgência é derivada (meta × previsão do Git, dias parado) e a decisão é focar, enfileirar, pausar ou encerrar. Eisenhower não vale para projetos: urgência marcada à mão mente, e todo projeto ativo parece "importante".
- **Portfólio** (padrão): colunas Foco · Ativo · Próximo · Pausado, agrupadas em **Agora** (Foco e Ativo) e **Depois** (Próximo e Pausado). O grupo Depois tem um tom rebaixado de ponta a ponta e as colunas não têm cantos arredondados, para lerem como faixas da tabela e não como blocos soltos. Foco e Ativo têm **limite de WIP** (Foco 2, Ativo 3, em `portfolioRules`). Soltar numa coluna cheia abre "quem sai?", e há "Entrar mesmo assim", que deixa o excesso em vermelho. O card mostra o marco atual (`goal`), a saúde derivada, o plano com a fase atual, o **apetite** consumido e as tarefas abertas, Q1 e aguardando você. Clicar abre o lado Tarefas filtrado pelo projeto.
- **Linha do tempo:** uma linha por projeto, com a barra do plano até a previsão do ritmo, ◆ meta, ┊ fim do apetite e a faixa vermelha quando a previsão passa da meta.
- **Revisão** (semanal): só os projetos que pedem decisão, em ordem de gravidade. Primeiro atrasado ou com apetite estourado (Apostar +1 semana · Cortar escopo · Pausar), depois parado ocupando vaga, marco entregue (Novo marco · Arquivar), pausado há 10 dias ou mais (Pôr em Próximo · Arquivar), fila com vaga (Ativar) e no limite (Ciente).
- **Elo com as tarefas:** no Eisenhower, tarefas de projeto em foco sobem dentro do quadrante e as de projeto pausado descem esmaecidas, no Eisenhower e no KanBan. Ninguém precisa remarcar nada.
- **Modelo proposto:** `projectPriority` ganha `proximo` e `arquivado`; `goal` (marco atual) e `apetite` (semanas) entram em `.dev/builderdev.json`; `wipLimit` vai para a configuração global. A saúde nunca é escrita à mão.
- **Carteira continua como inventário** (tabela e repositórios só git); a decisão de portfólio fica no lado Projetos do Quadro.

## 5. Capacidades · G com os papéis da H

Referências: `torre/index.html?view=capacidades` (aba Skills), `&cap=projeto` (aba Por projeto) e `&cap=mcps`. A linha de papéis cobertos veio da exploração H.

### 5.1 Base

- **Ponto de partida: a tela atual da torre.** Ela continua com o cabeçalho (Importar skill, Nova skill) e três indicadores: número de skills, MCPs e ferramentas, e o peso de abertura da sessão.
- **Três abas:** **Skills · MCPs · Por projeto**.

### 5.2 Aba Skills: organizada por tipo

- **Quatro tipos:**
  - **Fluxo BuilderDev**
  - **Portões de auditoria**, separados por papel: design, segurança, ux…
  - **Especialidades**
  - **Sem tipo**: skills importadas que ainda não foram classificadas.
- A lista fica ao lado do detalhe, como hoje, mas **agrupada por tipo**.
  - Cada grupo mostra quantas skills tem e o peso total.
  - Um seletor **Tipo / Origem** volta ao agrupamento antigo.
- "Sem tipo" aparece primeiro, com uma **sugestão de tipo tirada do conteúdo** da skill e um botão Aplicar.
- **No grupo Portões, uma linha "Papéis cobertos"** (vinda da H). Ela mostra quais papéis da auditoria têm skill (design ✓, segurança ✓, ux ✓) e marca os que não têm (dados · sem skill).
- Cada item mostra:
  - o nome;
  - uma etiqueta com o papel, nas skills de portão;
  - o peso;
  - a origem, o uso nos últimos 30 dias e a descrição.
- O detalhe ganha três campos: **Tipo** (editável), **Vem de** (a origem) e **Papel**.
- **Onde o tipo fica gravado:** no índice de skills do BuilderDev. O `SKILL.md` não é alterado, para não mexer em arquivos que vêm de plugin.

### 5.3 Aba Por projeto (a tela E)

- Uma aba por projeto, com o peso de abertura da sessão daquele projeto.
- Skills agrupadas por origem (plugin, do usuário, do projeto), com a etiqueta de tipo.
- MCPs do projeto.
- **Menu ⋮** em cada skill, para desativar no projeto ou promovê-la para o nível do usuário. A desativação fica gravada em `.dev/skills.yml`.
- Um painel **"Adicionar ao betterdev"** lista as skills disponíveis que ainda não estão ativas no projeto.

### 5.4 Opções descartadas

- **H, tipos como pastas:** escala melhor, mas adiciona uma coluna e aperta a lista e o detalhe. Dela, só a linha de papéis cobertos ficou.
- **I, prateleiras com arrastar:** classificar fica rápido, mas o detalhe sai da tela.

---

## 6. Em aberto

| Questão | Proposta atual |
|---|---|
| Os quatro tipos de skill são a divisão certa? | Manter os quatro; "Sem tipo" funciona como caixa de entrada. |
| Rótulo "A fazer" ou "Pronto p/ começar"? | "A fazer". |
| Onde ficam os custos agregados? | Subpágina de Agentes ("Tokens e custos →"). |
| O rodapé aparece quando nenhum agente está rodando? | Decidido: aparece, com “Nenhum agente rodando” e o atalho Delegar. |
| Promover uma skill para o nível do usuário pede confirmação? | Decidido: pede, porque afeta todos os projetos. |
| Controles do Quadro (4.3–4.6) | Aplicados e funcionando na torre: arrastar entre células e reordenar, menu ⋯, Conferir/Rejeitar, lotes do Eisenhower, edição em massa e inline na Lista. |

**Dados de exemplo unificados:** a abertura de sessão agora sai de uma conta só (base de 1,9k + MCPs ativos que valem para o projeto): betterdev 14,5k, atlas 18,4k (base maior) e os demais 11,4k, iguais em Agentes, Custos e Capacidades.

## 7. Estado

1. Aplicado em `prototype/torre/`: Casca, Agora A, Agentes B, Quadro A2 (três visões) e Capacidades G com os papéis da H.
2. O que é durável foi para o `prototype/DESIGN.md` (seção 8) e para `.dev/memory` (`interface-fase1-torre`).
3. `prototype/explorations/` apagada.
4. Falta: levar para o painel real (`src/dashboard`) quando a Fase 1 for implementada.
