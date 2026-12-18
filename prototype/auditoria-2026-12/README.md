# BuilderDev · Do quadro à execução assistida

**Parecer de produto e engenharia · 14/12/2026**  
[Experimentar o quadro](quadro.html) · [Tela atual](bd-audit.png) · [Janela estreita](bd-narrow.png) · [Proposta](proposta.png)

**Decisão recomendada.** Unificar as colunas por etapa, mostrar o responsável no cartão e destacar decisões humanas. Manter o BuilderDev como gestor de projetos e experimentar o T3 Code como primeiro executor opcional pela CLI local. Reservar o fork da interface para uma necessidade comprovada de integrar o trabalho dentro do chat.

## 1. Evidência e limites

Revisei o código e o painel local compilado, inclusive as mudanças ainda sem commit. Percorri 13 rotas e variações no Chromium com Playwright, em cópias temporárias com planos, memória e tarefas do projeto, repositório sem histórico e cartões sintéticos. Simulei o onboarding concluído na resposta de configuração para medir a interface sem alterar preferências. O histórico vazio afeta os alertas. Não houve pesquisa com usuários, ensaio com leitor de tela, certificação de contraste, validação de desempenho no Electron ou execução real de agentes. Medidas de geometria descrevem esses casos, não tempos típicos de uso.

- O [diagnóstico anterior](../../ANALISE-INTERFACE.md) descreve uma geração anterior. A navegação persistente, a marca, os ícones, a busca e as visões alternativas já resolvem parte dele. Manter a identidade [Superfície](../../.dev/memory/identidade-visual-superficie.md) e os atalhos.
- A [memória da torre](../../.dev/memory/interface-fase1-torre.md) escolheu o quadro A2 e a conferência humana. A [concepção §4.4 e §7](../../CONCEPCAO.md) prevê ACP, executores plugáveis e sessões existentes. O [plano v5](../../.dev/plans/v5-torre-desktop.md) deixa execução ativa fora da primeira fase. A troca de raias revisa o layout e preserva essa política.
- As [três ideias registradas](../../.dev/tasks/index.md) pedem captura mais rápida, menus melhores e correção das setas. Duas já têm responsável agente. Apagar essa atribuição perderia informação.

## 2. O que o quadro esconde

![Quadro atual com doze tarefas humanas e três ideias](bd-audit.png)

Em 1366 × 768, com a lateral aberta, a primeira raia começou em y=334 e a segunda em y=1.531. As três ideias entram na contagem, mas só uma aparece antes da rolagem. A maior célula humana determina a altura das demais. Inverter a ordem das raias só muda quem fica escondido. Mesmo unificando, uma coluna longa ainda pode ocultar trabalho urgente dentro dela. Por isso a fila de decisões precisa estar acima do quadro.

Na [largura mínima de 960 px](bd-narrow.png), com dois projetos, os cartões tinham cerca de 120 px de largura e o quadro começou em y=443 de 660. Dois títulos ficaram praticamente iguais. No teste de captura com “Todos os projetos”, Enter criou o arquivo em Beta, primeiro da lista, sem escolha prévia. O foco voltou ao body. O código confirma a seleção automática em [quadro-tasks.ts](../../src/dashboard/ui/quadro-tasks.ts#L625).

![Estudo com responsáveis mistos e entrega em destaque](proposta.png)

O [estudo interativo](quadro.html) isola o comportamento proposto, sem a casca do app. Usa dados fictícios e perde alterações ao recarregar. Testei captura de três ideias seguidas, troca de responsável, filtro e aprovação simulada. Verifiquei largura em 1366, 960 e 390 px. Não implementa arraste, persistência ou execução. Os cenários das imagens diferem, portanto não use a posição dos cartões do estudo como medida de ganho em produção.

### Contrato de interação proposto

| Etapa | Informação no cartão | Ação principal |
|---|---|---|
| Ideias | Projeto, título, quem faz a triagem | Refinar ou arquivar. Não pedir prioridade, modelo e executor na entrada |
| A fazer | Responsável previsto, prioridade útil e bloqueio, se houver | Assumir ou atribuir. Iniciar é uma ação separada |
| Em andamento | Responsável, sessão confirmada ou “Sem sessão vinculada”, última atividade | Abrir trabalho, responder ou verificar falha |
| Aguardando você | Entrega, projeto, evidência e decisão pendente | Conferir ou devolver com motivo, sem arrastar |
| Concluídas | Resultado, autor e data | Consultar evidências. Mostrar recentes e expandir histórico |

**Ideias.** Uma única entrada. Manter o campo obrigatório humano/agente neste ciclo e identificar seu significado como triagem. Não converter registros antigos em “sem dono”. Uma ideia sugerida por um agente pode ser avaliada por você. Se a origem passar a importar, gravar autoria separada em novas capturas, sem inferir a origem das antigas. Não tratar Q4 automático como avaliação deliberada. Para distinguir prioridade ainda não avaliada de Q4 real, uma evolução de esquema precisa de sinal explícito.

**Movimento.** Arrastar altera etapa ou posição. O seletor de responsável é acionável por teclado e nunca dispara sessão. Preservar o menu “Mover para” e oferecer posição acima/abaixo. Para trabalho em curso, exigir resolução da sessão antes de trocar quem executa. Manter “Todos / Você / Agente” em Kanban, Lista e Eisenhower, com indicação de filtro ativo e ação para limpar. Se uma edição remover o item da visão, explicar onde foi parar e oferecer desfazer quando seguro.

**Persistência.** Hoje [a ordenação](../../src/dashboard/ui/quadro-model.ts#L155) prioriza grupo do projeto, depois ordem. O [store](../../src/tasks/store.ts#L83) rejeita vizinhos com outro dono. Remover só o HTML das raias quebraria o salvamento. Separar movimento de reordenação, validar vizinhos pelo status de destino, projeto autorizado, identidade composta e versão atual. Preservar o dono de cada vizinho. Manter prioridade do projeto e limitar a reordenação ao grupo visível correspondente. Desempatar ordens antigas por data e projeto/id sem regravar o acervo na leitura. Com filtros parciais, preservar posições ocultas ou desabilitar a ordenação manual com explicação. Testar atualização concorrente e restauração após falha em lote.

**Conferência.** A faixa vazia hoje consome altura e pode dizer que nada espera o usuário junto a uma ação global de revisão. Separar “Neste filtro” e “Em outros projetos”. Quando vazia globalmente, retirar a faixa. Quando cheia, mostrar contagem e primeira pendência, com acesso à sequência. Distinguir pedido de permissão, pergunta sobre o trabalho e entrega para aprovação. Manter as regras de [validação no núcleo](../../src/tasks/schema.ts#L497) também para ações em lote. Revisar a possibilidade de trocar dono e depois concluir uma entrega sem conferência. Vincular a obrigação à entrega quando houver sessão.

## 3. Auditoria por fluxo

P0 indica risco de decisão equivocada ou gravação no lugar errado. P1 indica atrito frequente. P2 agrupa refinamentos. As prioridades são recomendações, sem estimativas de incidência.

| Prioridade e superfície | Evidência ou risco | Mudança e critério de aceite |
|---|---|---|
| P0 · Captura | “Capturar N”, “Nova tarefa N” e entrada inline competem. O projeto pode ser escolhido silenciosamente | Um comando N com título em foco. Reusar projeto explícito, exigir destino visível quando houver vários. Enter mantém destino e foco, falha mantém texto. Criar cinco ideias consecutivas sem mouse |
| P0 · Agora | “Nada espera você agora” com 13 itens pessoais e um atraso. Em [agora-page.ts](../../src/dashboard/ui/agora-page.ts#L53), uma entrega de agente pode entrar nas duas listas | Cabeçalho “Nenhuma entrega para conferir”. Ordenar por decisões, bloqueios e próximo trabalho. Uma única posição por item. Resumir ideias e mostrar “Ver todas” |
| P0 · Atribuição | “Delegar” pode mudar uma tarefa pronta para andamento. O resumo soma prontas e em andamento como execução ou fila sem confirmação do processo | Usar “Atribuir ao agente” e “Marcar em andamento”. Só contar “Rodando” com sessão confirmada. Nenhuma ideia atribuída vira trabalho ativo |
| P0 · Revisão | Fases e tarefas entram na sequência global, mas filtros atuam de maneiras diferentes | Mostrar escopo e total antes de iniciar. Preservar filtro e posição ao voltar. Bloquear aprovação desatualizada se a entrega mudar |
| P1 · Kanban | Raias, subtítulos permanentes, contagens e faixa vazia deslocam conteúdo. “lim. 3” é literal no cabeçalho | Colunas independentes, cabeçalhos fixos, uma rolagem vertical. Explicitar se o limite é pessoal ou coletivo e separá-lo dos limites de projetos. Em janela estreita recolher lateral e oferecer Lista sem perder filtros |
| P1 · Eisenhower | Q1–Q4 exigem memorização. A ação de Q3 pode devolver itens em andamento para A fazer | Exibir nomes e consequência antes da operação, prévia por grupo e exceções. Não reatribuir sessões ativas em massa |
| P1 · Lista e menus | Seletores de dono, estado e ações em lote têm impactos diferentes | Padronizar estilo e rótulos. Seletor nativo para poucas opções, busca para muitos projetos. Exibir itens afetados e falhas por projeto. Escape fecha e devolve foco |
| P1 · Carteira / Quadro de projetos | Inventário de 1.023 px em área de 648 px. As duas entradas tratam dos mesmos projetos | Carteira para saúde, planejamento para foco, prazos e revisão. Entrada “Projetos” com visões e links antigos preservados. Fixar nome e estado, deslocar uso e detalhes para expansão |
| P1 · Projeto | Alertas repetidos por plano competem com o objetivo | Agrupar por causa, abrir no plano exato. Destacar próximo passo e bloqueio. Diferenciar ausência de histórico de atraso confirmado |
| P1 · Planos e fases | No plano v5, grafo de 1.468 px em janela interna de 606 px. Problema de setas registrado no backlog | Centralizar fase ativa e oferecer lista linear de dependências. Testar ponta e linha em 100%, 125% e 150%. Priorizar objetivo, escopo alterado, testes e decisão antes de detalhes Git |
| P1 · Agentes e rodapé | Histórico do Claude, status ao vivo indisponível e US$ 0,00 coexistem | Separar sessões ativas, históricas e desconhecidas. Mostrar cobertura e horário da leitura. Sem dados é “Indisponível”. Custo estimado precisa de fonte e período |
| P1 · Onboarding | A configuração anuncia funções futuras e promete que nada sai da máquina | Mostrar pasta, prévia de projetos encontrados e primeira captura. Antes de habilitar provedor, explicar o que será enviado, destino e permissões |
| P2 · Capacidades | Inventário reúne origem, instalação, papel e ações indisponíveis | Priorizar “Disponível neste projeto” e origem. Mover identificadores para detalhes. Separar instalado, permitido e usado na sessão |
| P2 · Memória e erros | Métricas de índice e tokens aparecem antes de responder quando usar o conhecimento | Mostrar resumo, aplicabilidade, projeto e link à tarefa. Oferecer prévia do contexto a enviar e manter erros pesquisáveis separadamente |
| P2 · Configurações | Opções futuras de execução convivem com regras locais e versionadas | Marcar “Neste computador” e “Neste repositório” junto ao controle. Agrupar recursos indisponíveis em seção recolhida e sinalizar o arquivo que será alterado |
| P2 · Navegação e aparência | Texto auxiliar pequeno, códigos internos e vários controles na mesma faixa | Preservar Superfície, elevar legibilidade do texto operacional, reservar mono para IDs e comandos. Ícone com texto para dono e estado. Garantir foco visível nos dois temas e ação equivalente ao hover |

**Teste de aceitação transversal.** Usar 960 × 660, 1366 × 768 e 1920 × 1080, temas claro e escuro, zoom até 200%, apenas teclado e leitor de tela. Cobrir 0, 1 e 50 cartões por dono, títulos longos, IDs iguais em projetos distintos, pastas indisponíveis, edição externa e retorno da sequência de revisão. Observar tempo até localizar a próxima decisão, erros de projeto e atribuições involuntárias. A meta inicial é zero gravações no projeto errado e zero disparos implícitos. Medir antes de fixar metas de tempo.
