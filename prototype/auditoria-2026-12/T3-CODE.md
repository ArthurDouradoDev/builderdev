# T3 Code como executor do BuilderDev

**Decisão proposta · 14/12/2026** · [Auditoria de UX](README.md)

Começar com o T3 Code oficial na máquina do usuário e uma integração local pequena. Preservar o núcleo, o painel e o CLI do BuilderDev. Considerar um fork limitado à interface se o usuário precisar decidir e agir dentro da conversa com frequência. Só assumir o servidor e a distribuição se houver uma limitação comprovada das interfaces públicas.

## 1. Onde os produtos se encontram

O [plano do BuilderDev](../../CONCEPCAO.md#44-meta-harness-via-acp-e-vínculo-com-sessões-existentes-rev-5) prevê seleção de capacidades, agentes plugáveis, vínculo a sessões, acompanhamento e decisão humana. O [T3 Code](https://github.com/pingdotgg/t3code/tree/v0.1.16) já cobre boa parte da execução. Também oferece [workflows em Labs](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/workflows.md) com etapas, gatilhos e aprovações. Replicar chat, terminal e automações consumiria esforço justamente onde o produto externo já investe.

**Oportunidade própria.** Ao abrir a torre, descobrir o que bloqueia três projetos, qual entrega atende aos critérios, quais decisões ainda valem, onde há capacidade e por que o plano mudou. Cada tarefa deve permitir reconstruir a sequência ideia → critério → fase ou tarefa leve → execução → alteração → validação humana → memória. Não exigir plano para uma correção pequena.

| Necessidade | Cobertura encontrada em v0.1.16 | Lacuna a verificar |
|---|---|---|
| Codex, Claude e ACP | [Provedores nativos e ACP](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/providers-acp.md) | Testar Gemini e capacidades por provedor. Não prometer equivalência de login, custo ou retomada |
| Iniciar e acompanhar localmente | [CLI do host](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/outside-agents.md#host-scripts-t3-thread) e [implementação](https://github.com/pingdotgg/t3code/blob/v0.1.16/apps/server/src/cli/thread.ts) com start, list, show, send, JSON, opções de modelo e worktree | Verificar formato, cancelamento e recuperação. A saída final não comprova transmissão de tokens |
| Monitorar, interromper, receber eventos | [MCP externo](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/outside-agents.md) com permissões e eventos | Histórico de eventos em memória limitado aos últimos mil marcos, concessões de até uma hora. Reconciliar ao reconectar. Ferramentas internas como delegate_task não são a API do cliente externo |
| Retomar terminal aberto fora do T3 | A CLI opera threads do T3 | Não encontrei garantia de adoção transparente de sessão externa arbitrária. Preservar hooks, vínculo de leitura e adaptadores específicos. Nunca controlar a mesma sessão por dois caminhos |
| Gestão, histórico de decisões e aceite | A [arquitetura T3](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/internals/01_architecture.md) mantém execução e estado no servidor | BuilderDev conserva .dev, Git, prioridades, critérios, memória e aprovação. Conclusão de uma interação não prova entrega |
| Uma única janela | [Frontend personalizado no desktop](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/custom-frontends.md) aceita um build compatível e permite restaurar a interface oficial | Substitui a interface inteira e herda permissões do desktop. Não equivale a um espaço isolado para plugins |

## 2. Comparação das alternativas

| Caminho | Vantagem | Custo recorrente e risco | Quando escolher |
|---|---|---|---|
| ACP direto | Controle do fluxo e independência do T3 | Construir e manter sessões, permissões, retomada, diffs e variações por agente | Provedor essencial sem suporte ou exigência de execução independente |
| CLI local + MCP sob demanda | Aproveita instalação oficial, testa rápido e preserva a torre existente | Duas interfaces para trabalho profundo, dependência dos contratos e processos locais | **Primeiro piloto** |
| Fork só da UI | Integra contexto e decisão junto à conversa, reutiliza servidor e desktop oficiais | Compatibilidade com versão instalada, desenvolvimento da ponte local e manutenção da interface web | Segunda experiência se alternar janelas causar perda mensurável |
| Fork completo | Controle do servidor, interface, empacotamento e ciclo de atualização | Rebase ou merge contínuo, banco, migrações, credenciais, distribuição, suporte e regressões | Só se os outros caminhos falharem em requisito central documentado |

O [projeto local](../../package.json) usa npm, TypeScript, DOM, esbuild e Electron. O [monorepo T3](https://github.com/pingdotgg/t3code/blob/67a08ed5d899b0dda6e8ae1007b47ac0829713b7/package.json) usa pnpm, Vite+, React na web, runtime compartilhado, contratos e servidor próprios. Um fork completo exigiria decidir qual aplicativo hospeda qual processo, como integrar o núcleo e como atualizar o conjunto. Manter duas cópias editáveis do mesmo quadro gera divergência.

A [licença MIT](https://github.com/pingdotgg/t3code/blob/v0.1.16/LICENSE) permite modificar e distribuir preservando o aviso de copyright e a licença nas cópias ou partes substanciais. Antes de distribuir, revisar [licenças de terceiros](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/open-source-licenses.md), nome, ícones, assinatura, canal próprio de atualização e termos dos serviços conectados. A licença do código não resolve esses demais pontos.

## 3. Quanto muda por semana

Medi o histórico do primeiro pai da branch padrão até [67a08ed](https://github.com/pingdotgg/t3code/commit/67a08ed5d899b0dda6e8ae1007b47ac0829713b7). Limites de segunda-feira à meia-noite em São Paulo. Para cada par, contei commits com `git rev-list --count --first-parent A..B` e caminhos com diferença líquida via `git diff --name-only --no-renames A B`. Os totais incluem testes, traduções, documentação e arquivos gerados. As colunas por área são subconjuntos.

| Semana | Commits | Arquivos | Web | Servidor | Contratos | Desktop | Runtime cliente |
|---|---:|---:|---:|---:|---:|---:|---:|
| [16–22 nov](https://github.com/pingdotgg/t3code/compare/6b7027b1f43e...b9c310971001) | 1.197 | 4.711 | 1.180 | 685 | 49 | 80 | 234 |
| [23–29 nov](https://github.com/pingdotgg/t3code/compare/b9c310971001...05bd8e5cc0a3) | 2.021 | 3.525 | 936 | 652 | 52 | 114 | 184 |
| [30 nov–6 dez](https://github.com/pingdotgg/t3code/compare/05bd8e5cc0a3...635c19b29fe4) | 2.004 | 6.614 | 1.696 | 982 | 76 | 190 | 415 |
| [7–13 dez](https://github.com/pingdotgg/t3code/compare/635c19b29fe4...9684408ca8f6) | 2.067 | 3.691 | 943 | 833 | 45 | 160 | 217 |

**1.058 caminhos mudaram em todas as semanas**, entre eles ChatComposer.tsx, ChatHeader.tsx, BranchToolbar.tsx e apps/server/src/cli/thread.ts. A própria CLI precisa de testes de contrato. Isso não permite prever horas ou conflitos. Um fork isolado em componentes novos pode integrar limpo. Mudanças de comportamento também podem quebrar um build que compilou. Para estimar custo real, aplicar a mesma pequena personalização em quatro limites históricos e registrar conflitos, testes quebrados e tempo de reparo.

## 4. Arquitetura mínima e experiência

1. **Preparar.** Botão “Executar com…” em tarefa pronta ou fase liberada. Mostrar projeto, pasta, branch base, provedor, permissões, contexto selecionado e validação esperada. Uma ideia só pode ser refinada. Atribuição não inicia processo.
2. **Registrar tentativa.** No servidor local do BuilderDev, persistir identificador próprio antes de iniciar. Em .dev/.local, associar repositório canônico, projeto, tarefa ou plano/fase, tentativa, provedor, ambiente, threadId, runId quando disponível, worktree, SHA base e último evento. Não versionar conversas ou segredos. Preservar os estados atuais de tarefa e representar execução separadamente.
3. **Executar.** Chamar a CLI como processo local com argumentos separados, sem interpolar shell, usando entrada padrão para contexto. Capturar o identificador cedo com start e JSON. Consultar show e list com limites de frequência. Confirmar no Windows os caminhos com espaços, a resolução do executável e qual servidor atende a chamada. Não abrir um segundo ambiente por engano.
4. **Observar.** Exibir iniciando, rodando, precisa de resposta, falhou ou estado desconhecido segundo evidência. No modo de espera, código 2 sinaliza entrada pendente e 1 pode indicar falha ou parada. Timeout após envio pede reconciliação antes de repetir. Não inferir cancelamento ao fechar o processo cliente. Se a CLI for insuficiente, adicionar MCP com acesso mínimo e reconciliação após perda de eventos.
5. **Entregar.** Mostrar alterações, testes, riscos e critérios pendentes. Verificar contra o SHA correto da worktree. Registrar entrega explícita pela via do núcleo. Fases usam Plan-Step e Plan-Approve conforme o fluxo atual. Tarefas usam revisão humana. Devolver com motivo cria nova tentativa vinculada. Permitir comando no executor nunca equivale a aprovar a entrega.
6. **Retomar.** A torre continua útil sem T3. Falha do conector preserva tarefa, pasta e histórico. Uma sessão externa ativa fica somente em observação até transferência explícita de controle. Não duplicar execuções ao reiniciar o desktop.

**Duas direções do MCP.** BuilderDev como cliente controla threads no T3. BuilderDev como servidor futuro oferece a agentes acesso limitado a tarefas, contexto e entrega. Manter as autorizações separadas. Evitar um ciclo em que uma atualização de cartão dispare outra sessão.

**Privacidade.** A [telemetria do T3](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/telemetry.md) inclui eventos de uso por padrão. Para o piloto local, desativar no servidor apropriado, manter acesso remoto desligado e explicar o envio de contexto ao provedor escolhido. Não abrir banco interno do T3, reutilizar tokens de assinatura ou expor ao renderer comandos arbitrários. Conferir uma worktree isolada antes de integrar mudanças no repositório principal.

## 5. Roteiro de decisão e sincronização

**Piloto sem fork.** A versão de referência é [v0.1.16](https://github.com/pingdotgg/t3code/releases/tag/v0.1.16), de 12/12, verificada no código e na documentação. Não instalei o T3 nem rodei uma sessão autenticada. Validar primeiro em projeto descartável, com um provedor já autorizado, depois repetir com outro. Ensaiar uma tarefa leve e uma fase, pergunta, rejeição, parada, falha, queda de conexão, reinício e duas tarefas de mesmo nome em projetos distintos. Exigir vínculo correto em todos os casos, nenhuma execução duplicada, zero aprovações automáticas e retorno ao trabalho pelo cartão. Registrar quantas vezes o usuário precisou procurar contexto em outra janela.

**Todo fim de semana.** Revisar [releases](https://github.com/pingdotgg/t3code/releases) e [compatibilidade](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/updating.md). Se não houver versão estável relevante, manter a homologada. Testar a candidata em perfil isolado, validar formatos JSON, eventos, permissões, retomada e revisão antes de atualizar. Conferir também os provedores. Correções críticas exigem avaliação fora da cadência. O retorno de versão pode ser bloqueado por migração do banco. Preparar cópia recuperável e testar restauração antes de atualizar dados reais.

**Se a janela única fizer diferença.** Criar repositório separado a partir da tag do desktop instalado. Prototipar somente um painel “Tarefa vinculada” com objetivo, critérios, estado e link para a torre. Isolar módulo próprio e um ponto de montagem. Usar o frontend personalizado e testar a volta ao frontend original. Não carregar código remoto não confiável em uma interface com permissões de desktop.

**Se o fork for adotado.** Manter upstream intacto, integração em branch temporária por versão, commits próprios pequenos, CI e revisão do diff antes de promover. Nunca sincronizar diretamente sobre a versão de uso diário. Medir por quatro ciclos horas, conflitos e regressões. Como orçamento experimental, combinar até duas horas por semana e reavaliar após dois excessos consecutivos. Esse é um limite sugerido, não uma previsão. Só assumir o fork completo com benefício específico que compense manter instalador, servidor, dados e atualizações.

**Ordem de entrega.** Corrigir captura e vocabulário → unificar quadro e revisão → provar tarefa até aceite com CLI → validar MCP e sessões externas → decidir se a interface precisa morar dentro do T3. Cada etapa pode ser útil mesmo se a próxima for abandonada.
