---
id: v6-harness
title: Harness de desenvolvimento e clientes conectados
branch: codex/v6-harness
created: 2026-12-14
type: feature
phases:
  - id: f1
    title: Piloto de tarefa com T3 Code
    files:
      - src/harness/pilot.ts
      - src/harness/contracts.ts
      - src/harness/runners/t3.ts
      - src/cli.ts
      - src/tasks/store.ts
      - docs/harness/piloto.md
      - tests/harness/pilot.test.ts
      - dist/
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/pilot.test.ts"
    commit_msg: "feat: piloto de tarefa com T3 Code"
  - id: f2
    title: Contratos versionados e controle de ações
    files:
      - src/harness/contracts.ts
      - src/harness/policy.ts
      - src/harness/identity.ts
      - src/harness/service.ts
      - src/harness/pilot.ts
      - src/client/
      - src/dashboard/server.ts
      - src/dashboard/api-v1.ts
      - src/dashboard/write.ts
      - src/cli.ts
      - docs/harness/protocolo-v1.md
      - tests/harness/contracts.test.ts
      - tests/fixtures/harness/
      - dist/
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/contracts.test.ts"
    commit_msg: "feat: contratos versionados e controle de ações"
  - id: f3
    title: Diário durável e recuperação de tentativas
    files:
      - src/harness/store/
      - src/harness/events.ts
      - src/harness/pilot.ts
      - src/client/
      - src/user-config.ts
      - tests/harness/journal.test.ts
      - dist/
      - package.json
      - package-lock.json
    gates: [seguranca, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/journal.test.ts"
    commit_msg: "feat: diário durável e recuperação de tentativas"
  - id: f4
    title: Worktrees e fila de execução segura
    files:
      - src/harness/workspaces.ts
      - src/harness/queue.ts
      - src/git/
      - src/state.ts
      - src/plan/next.ts
      - src/user-config.ts
      - tests/harness/workspace.test.ts
      - dist/
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/workspace.test.ts"
    commit_msg: "feat: worktrees e fila de execução segura"
  - id: f5
    title: Delegação pelo cartão e pela fase
    files:
      - src/harness/dispatch.ts
      - src/dashboard/server.ts
      - src/dashboard/ui/api.ts
      - src/dashboard/ui/task-drawer.ts
      - src/dashboard/ui/phase-panel.ts
      - src/dashboard/ui/config-page.ts
      - src/dashboard/ui/styles.css
      - tests/harness/dispatch.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/dispatch.test.ts"
    commit_msg: "feat: delegação pelo cartão e pela fase"
  - id: f6
    title: Conversa ao vivo e interrupções
    files:
      - src/harness/runners/t3.ts
      - src/harness/stream.ts
      - src/client/
      - src/dashboard/server.ts
      - src/dashboard/ui/agentes-page.ts
      - src/dashboard/ui/api.ts
      - src/dashboard/ui/styles.css
      - tests/harness/conversation.test.ts
      - dist/
      - package.json
      - package-lock.json
    gates: [seguranca, design, ux, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/conversation.test.ts"
    commit_msg: "feat: conversa ao vivo e interrupções"
  - id: f7
    title: Entrega, evidências e aceite humano
    files:
      - src/harness/review.ts
      - src/tasks/schema.ts
      - src/tasks/store.ts
      - src/plan/approve.ts
      - src/plan/status.ts
      - src/dashboard/write.ts
      - src/dashboard/ui/awaiting.ts
      - src/dashboard/ui/phase-panel.ts
      - src/dashboard/ui/task-drawer.ts
      - tests/harness/review.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/review.test.ts"
    commit_msg: "feat: entrega, evidências e aceite humano"
  - id: f8
    title: ACP direto e seleção de provedores
    needs: [f7]
    files:
      - src/harness/runners/
      - src/user-config.ts
      - src/dashboard/ui/config-page.ts
      - package.json
      - package-lock.json
      - tests/harness/acp.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/acp.test.ts"
    commit_msg: "feat: ACP direto e seleção de provedores"
  - id: f9
    title: Servidor MCP do BuilderDev
    needs: [f7]
    files:
      - src/mcp/
      - src/cli.ts
      - src/harness/policy.ts
      - src/tasks/store.ts
      - src/plan/brief.ts
      - src/memory/
      - package.json
      - package-lock.json
      - docs/harness/mcp.md
      - tests/harness/mcp.test.ts
      - dist/
    gates: [seguranca]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/mcp.test.ts"
    commit_msg: "feat: servidor MCP do BuilderDev"
  - id: f10
    title: Vínculo com sessões já abertas
    needs: [f8, f9]
    files:
      - src/harness/external.ts
      - src/hooks/session-start.ts
      - src/hooks/stop.ts
      - src/hooks/post-compact.ts
      - src/dashboard/agents-view.ts
      - src/dashboard/ui/agentes-page.ts
      - src/stats/transcripts.ts
      - tests/harness/external.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/external.test.ts"
    commit_msg: "feat: vínculo com sessões já abertas"
  - id: f11
    title: Contexto, skills e aprendizado por tentativa
    needs: [f9]
    files:
      - src/harness/context.ts
      - src/harness/dispatch.ts
      - src/skills/
      - src/memory/
      - src/dashboard/capabilities-view.ts
      - src/dashboard/ui/capacidades-page.ts
      - src/dashboard/ui/memoria-page.ts
      - src/mcp/
      - tests/harness/context.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/context.test.ts"
    commit_msg: "feat: contexto, skills e aprendizado por tentativa"
  - id: f12
    title: Credenciais, consumo e limites de gasto
    needs: [f8]
    files:
      - src/harness/usage.ts
      - src/harness/credentials.ts
      - src/harness/runners/
      - src/stats/
      - src/user-config.ts
      - src/dashboard/ui/config-page.ts
      - src/dashboard/ui/agentes-page.ts
      - tests/harness/usage.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/usage.test.ts"
    commit_msg: "feat: credenciais, consumo e limites de gasto"
  - id: f13
    title: Autonomia limitada e sequência de fases
    needs: [f10, f11, f12]
    files:
      - src/harness/scheduler.ts
      - src/harness/queue.ts
      - src/plan/next.ts
      - src/plan/brief.ts
      - src/dashboard/ui/config-page.ts
      - src/dashboard/ui/plan-page.ts
      - tests/harness/automation.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/automation.test.ts"
    commit_msg: "feat: autonomia limitada e sequência de fases"
  - id: f14
    title: Torre de decisões e rastreabilidade
    needs: [f13]
    files:
      - src/dashboard/agents-view.ts
      - src/dashboard/portfolio.ts
      - src/dashboard/ui/agora-page.ts
      - src/dashboard/ui/quadro-tasks.ts
      - src/dashboard/ui/carteira-page.ts
      - src/dashboard/ui/shell.ts
      - src/dashboard/ui/styles.css
      - src/client/
      - tests/harness/tower.test.ts
      - dist/
    gates: [seguranca, design, ux, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/tower.test.ts"
    commit_msg: "feat: torre de decisões e rastreabilidade"
  - id: f15
    title: Host independente da janela do desktop
    needs: [f14]
    files:
      - src/host/
      - src/cli.ts
      - src/desktop/server-host.ts
      - src/desktop/server-client.ts
      - src/desktop/server-protocol.ts
      - src/desktop/main.ts
      - src/dashboard/server.ts
      - scripts/build.mjs
      - electron-builder.yml
      - tests/harness/host.test.ts
      - dist/
    gates: [seguranca, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/host.test.ts"
    commit_msg: "feat: host independente da janela do desktop"
  - id: f16
    title: Pareamento e acesso remoto opcional
    needs: [f15]
    files:
      - src/host/devices/
      - src/host/gateway.ts
      - src/harness/policy.ts
      - src/client/
      - src/dashboard/ui/config-page.ts
      - src/dashboard/ui/styles.css
      - docs/harness/acesso-remoto.md
      - tests/harness/devices.test.ts
      - dist/
    gates: [seguranca, design, ux]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/devices.test.ts"
    commit_msg: "feat: pareamento e acesso remoto opcional"
  - id: f17
    title: Prova de continuidade no celular
    needs: [f16]
    files:
      - src/client/
      - examples/companion/
      - scripts/build.mjs
      - docs/harness/mobile.md
      - tests/e2e/companion.test.ts
      - tests/harness/companion.test.ts
      - dist/
    gates: [seguranca, design, ux, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/companion.test.ts tests/e2e/companion.test.ts"
    commit_msg: "feat: prova de continuidade no celular"
  - id: f18
    title: Homologação, distribuição e reversão
    needs: [f17]
    files:
      - README.md
      - docs/harness/
      - package.json
      - package-lock.json
      - .claude-plugin/plugin.json
      - scripts/build.mjs
      - electron-builder.yml
      - src/desktop/updater.ts
      - tests/e2e/
      - tests/harness/release.test.ts
      - dist/
    gates: [seguranca, performance]
    verify:
      - "npm run typecheck"
      - "npm run build"
      - "npm test -- tests/harness/release.test.ts"
      - "node dist/cli.js lint"
      - "npm test -- --no-file-parallelism"
      - "npm run desktop:dist"
    commit_msg: "build: homologação, distribuição e reversão"
---

# Harness de desenvolvimento e clientes conectados

## Contexto

A Torre já reúne projetos, tarefas, planos, memória e histórico. Falta executar o trabalho e transformar decisões e evidências em um ciclo rastreável.
O usuário quer acompanhar o mesmo trabalho pelo computador e, futuramente, pelo celular. O repositório e os agentes ficam na máquina que executa o trabalho.
O primeiro resultado deve ser uma tarefa real entregue para conferência. O último deve provar que outro cliente pode continuar a conversa sem depender da janela do desktop.
Em cada fase, consultar neste plano as restrições herdadas e o contrato entre as entregas. Rodar verify com perfis isolados, sem credenciais nem consumo real. Registrar a prova em ambiente real separadamente.

## Fora do escopo

- Construir e publicar apps iOS/Android, escolher framework móvel, operar serviço público de túneis ou enviar notificações reais de produção. A prova de segundo cliente, o pareamento e o contrato para notificações entram nesta versão.
- Fork permanente do T3 Code, reprodução integral do editor e terminal, sincronização automática de upstream, modelo próprio, hospedagem multiempresa e faturamento.
- Reabrir a revisão visual da Torre, migrar todos os projetos ou exigir um executor para usar a CLI e o quadro existentes. Push, merge, publicação e aprovação autônomos ficam de fora.

## Premissas

- Tipo `feature` porque a mudança entrega execução e supervisão de ponta a ponta. Seguir o fluxo de [CONCEPCAO.md](../../CONCEPCAO.md) §§3–7 e o [parecer de integração](../../prototype/auditoria-2026-12/T3-CODE.md). A v5 tem entregas pendentes de conferência. Preservar essas decisões e os ajustes já feitos no quadro.
- Proposta de implantação local no Windows primeiro, compatível com a base Node 20 e Electron do projeto. Manter npm, TypeScript, Vitest e Playwright. Nenhum papel global de testes, UX, design, segurança ou desempenho tem candidato abrangente no catálogo local. Usar os checklists de `templates/gates/` e registrar `Auditoria` por portão. Skills Postman têm escopo específico.
- Adotar o [T3 Code via CLI](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/outside-agents.md) como primeiro adaptador opcional. A versão citada é uma referência, sujeita a homologação. ACP direto dá uma segunda rota. Reavaliar fork só com lacuna demonstrada e ensaio de manutenção. Não presumir token a token, preços, retomada, login ou cancelamento uniformes.
- Separar host e clientes conforme a [arquitetura do T3 Code](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/internals/01_architecture.md) e seu [modelo de acesso remoto](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/remote-access.md). O BuilderDev controla sua própria API e identidade. Nenhuma dependência de conta T3 para gerenciar projetos.
- Manter o modo otimista do planejador para desenvolver as fases. A liberação de uma dependência não concede autorização para aprovar entregas, habilitar rede, executar comandos em outro projeto ou gastar créditos. Sem prazo ou prioridade combinados.
- Cada fase cria os testes indicados no cabeçalho. Verificações automáticas usam apenas perfis temporários, executores simulados ou gravações sanitizadas. Registrar separadamente a validação real, com versão, provedor, ambiente, resultado e lacunas. Sem credenciais, marcar o piloto como não homologado.

## Restrições herdadas

- [Superfície](../memory/identidade-visual-superficie.md) preserva tokens, temas e contraste da identidade escolhida.
- [Torre](../memory/interface-fase1-torre.md) preserva revisão humana, A fazer, as três visões do quadro e classificação externa de skills. A implementação atual do quadro unificado prevalece sobre o antigo desenho de raias.
- `.dev/tasks` e Git continuam canônicos para trabalho e aceite. Uma sessão pode ter várias interações e um trabalho pode ter várias tentativas. Nenhum evento de processo conclui tarefa ou cria `Plan-Approve`.
- O servidor atual valida Host, Origin e token em loopback. Preservar essa proteção. O acesso de outro dispositivo exige conexão própria, opcional, autenticada e revogável.

## Contrato entre as entregas

| Dono | Responsabilidade e persistência |
|---|---|
| Núcleo | Ideia, tarefa, promoção, plano, dependências, memória, portões, entrega e aprovação nos formatos atuais |
| Host | Identidade do ambiente e dos projetos, fila, permissões, worktrees, processos, diário e reconciliação. Estado operacional privado fora do Git, independente da worktree |
| Adaptador | Traduz comandos e eventos por capacidade. IDs e mensagens específicos ficam atrás dessa fronteira |
| Cliente compartilhado | Contratos serializáveis, redução de eventos, cache e retomada por cursor. Sem Node, Electron, DOM, caminho local ou segredo de provedor |
| Desktop, web e futuro celular | Usam os mesmos comandos e decisões. IPC fica restrito às conveniências da plataforma. O host pode ficar offline e o cliente nunca substitui sua execução |

**Exemplo de aceite.** Capturar uma ideia, refiná-la, escolher tarefa leve ou plano, preparar contexto e delegar. Fechar a janela. Responder pelo segundo cliente, voltar ao desktop, comparar alterações, devolver com motivo, validar nova evidência e registrar uma lição. Ao reabrir, a decisão aparece uma única vez em todos os clientes.

**Marcos.** F1 prova a integração. F2–F7 entregam o ciclo local recuperável. F8–F14 ampliam execução, contexto e supervisão. F15–F17 provam operação sem janela e continuidade entre dispositivos. F18 decide a liberação. Manter flags separadas para execução, autonomia e acesso remoto, com desligamento independente.

## f1 · Piloto de tarefa com T3 Code

### Objetivo

Enviar uma tarefa pronta a uma sessão local, recuperar o resultado e pedir conferência em um projeto descartável.

### Escopo

#### Código

- Criar comando experimental explícito com prévia e confirmação. Resolver projeto e tarefa, exigir clone de teste limpo, executor instalado e perfil habilitado. Registrar tentativa local antes de invocar. Iniciar com argumentos separados, sem shell, contexto via stdin e JSON validado. Testar executável com espaços no Windows.
- Definir contrato mínimo sem tipos do T3. Capturar IDs de thread e tentativa, consultar andamento e mostrar resultado. Registrar entrega explícita com resumo e evidência pelo núcleo. Diante de resposta ambígua, bloquear reenvio e orientar reconciliação. Nenhum disparo automático por atribuição.
- Anotar matriz real de versão, comandos, isolamento, pergunta, erro e retorno. Se o T3 falhar no vínculo ou isolamento, conservar o contrato, antecipar o adaptador ACP e bloquear o caminho incompatível.

#### Interface

CLI mostra destino, contexto a compartilhar, estado e comando para reencontrar a sessão. Sem alterações no fluxo normal da Torre.

#### Testes

Simular sucesso, binário ausente, JSON inválido, timeout após aceite, ideia inelegível e recusa de conclusão pelo agente.

### Validação visual

- (auto) Demonstrar uma única sessão por tentativa e nenhuma conclusão implícita.
- (humano) Em repositório descartável, conferir uma alteração real e o vínculo no T3 antes de liberar uso em projetos reais.

**Ensaio real em 14/12/2026.** T3 Code v0.1.16 e Antigravity com `gemini-4-hydrogen` no Windows. Uma única sessão criou `ola.txt` no clone descartável e retornou a resposta. O ensaio revelou um ID de execução com escape percentual. Após a correção, o adaptador localizou a sessão original e leu a resposta encerrada sem reenvio. O registro da entrega da tarefa e o aceite da fase ficam para o terminal humano. A [matriz do piloto](../../docs/harness/piloto.md#matriz-de-homologação) registra o que foi observado.

## f2 · Contratos versionados e controle de ações

### Objetivo

Oferecer a mesma operação aos clientes sem expor caminhos ou comandos internos do computador.

### Escopo

#### Código

- Publicar esquemas executáveis de comandos, respostas, eventos e erros. Identificar host, projeto estável, tarefa ou plano/fase, tentativa, sessão, interação e evento. Mapear diretório canônico no host. Tratar mudança de pasta e clones distintos sem usar nome como identidade.
- Implementar serviço de aplicação com identidade resolvida no servidor, ações permitidas por projeto, requestId, chave idempotente, expectedRevision e erro de conflito. Diferenciar usuário, dispositivo e agente. Nunca confiar em papel declarado no corpo. Aplicar regras também à CLI e às escritas em lote.
- Versionar /api/v1 com negociação de versão e capacidades. Fornecer lista paginada de projetos, detalhe de trabalho, iniciar e consultar tentativa. Criar cliente TS portátil com transporte injetável e fixtures de compatibilidade. Conservar as rotas existentes durante a migração.

#### Testes

Rodar o mesmo cenário pela CLI e HTTP local, incluindo projeto homônimo, versão anterior, campo novo, cliente incompatível, ator sem acesso e revisão obsoleta.

### Validação visual

- (auto) Compilar o cliente sem dependências nativas e demonstrar paridade das respostas.

## f3 · Diário durável e recuperação de tentativas

### Objetivo

Reabrir o aplicativo e recuperar tentativas sem repetir trabalho, mesmo após queda no envio.

### Escopo

#### Código

- Implementar armazenamento transacional por usuário e host, com migrações, cópia antes de migrar e recuperação documentada. Preferir SQLite após provar empacotamento Node/Electron. Se exigir dependência, fixar versões e validar os dois runtimes. Importar registros do piloto uma vez.
- Persistir comando e intenção antes do efeito externo. Controlar fila, iniciando, executando, aguardando entrada, cancelamento solicitado, encerrada, falha, cancelada e indeterminada. Registrar resultado técnico e entrega em campos distintos. Usar chave única por comando, digest do payload e trava por trabalho. Não prometer exatamente uma execução no provedor.
- Anexar eventos com sequência de host, versão de entidade, instante UTC, tipo, correlação e conteúdo reduzido. Gravar estado e evento juntos. Recuperar por snapshot consistente e cursor, limitar retenção e reconciliar com o executor antes de repetir. Guardar segredos fora do diário.

#### Testes

Injetar queda antes e depois do spawn, perda do ID, duas escritas simultâneas, migração interrompida, reabertura e cursor expirado.

### Validação visual

- (auto) Reproduzir o diário até o mesmo snapshot e mostrar zero reenvios automáticos de comandos ambíguos.

## f4 · Worktrees e fila de execução segura

### Objetivo

Executar trabalhos independentes sem misturar alterações do usuário ou fases de outros clones.

### Escopo

#### Código

- Fixar repositório, branch e SHA base, criar branch e worktree exclusivas em raiz autorizada pelo host. Usar um único criador de worktree por adaptador. Resolver links e recusas de caminho. Identificar .dev não versionado e enviar apenas contexto selecionado. Nunca copiar credenciais ou a pasta local inteira.
- Guardar o estado da fase ativa em cada clone conforme src/state.ts. Relacionar alterações ao projeto canônico e atualizar tarefas somente por esse núcleo. Serializar alterações da mesma referência e limitar simultaneidade por host, projeto e provedor. Diferenciar WIP de projetos da fila de processos.
- Bloquear duplicatas e dependências inelegíveis. Trabalho interrompido preserva diff e caminho para recuperação. Remoção apenas de área gerenciada, limpa e comprovadamente integrada ou descartada com autorização explícita.

#### Testes

Git temporário com alterações staged e unstaged, dois slugs iguais, duas fases, branch avançada, processo órfão e cancelamento na fila.

### Validação visual

- (auto) Comparar hashes e índice originais após falha, verificar isolamento e recuperação da fila.

## f5 · Delegação pelo cartão e pela fase

### Objetivo

Preparar e iniciar uma tarefa ou fase elegível pela Torre com destino, permissões e contexto visíveis.

### Escopo

#### Código

- Compor a entrada da tarefa ou o brief da fase, critérios, restrições e verificações. Validar dependências, configuração, saúde do adaptador e custo autorizado antes de reservar a tentativa. Revalidar a revisão no envio. Integrar a fila ao serviço de comandos.
- Reusar a promoção existente para ligar tarefa e plano. Após promoção, impedir execução paralela acidental do cartão pai e de suas fases. Manter atribuição, etapa e execução independentes. Exibir andamento real apenas com confirmação do provedor.

#### Interface

Mostrar Executar com… em A fazer e fase liberada. Apresentar pasta, branch, agente, modelo, capacidades, contexto removível, destino de dados e limites. Oferecer refinamento em ideias. Preservar atalhos, filtros e foco ao fechar.

#### Testes

Playwright cobre teclado, clique duplo, tarefa alterada durante a prévia, executor ausente, plano promovido e fase bloqueada.

### Validação visual

- (auto) Comprovar que atribuir, arrastar e criar uma ideia não iniciam processos.
- (humano) Conferir se a prévia deixa claro o que será enviado e em qual projeto.

## f6 · Conversa ao vivo e interrupções

### Objetivo

Ler a conversa, responder perguntas e interromper uma execução sem perder o vínculo com o trabalho.

### Escopo

#### Código

- Expor snapshot, histórico paginado e fluxo incremental autenticado em HTTP com cursor retomável e transporte substituível. Entregar marcos por consulta incremental quando não houver streaming de texto. Implementar cliente MCP externo do T3 para capacidades ausentes na CLI, com consentimento e escopo mínimo.
- Distinguir mensagem, pergunta bloqueante, autorização de ferramenta, parada de negócio e falha. Correlacionar resposta com ID pendente, prazo e versão. Exigir ação específica por autorização. Confirmar parada no provedor e manter estado desconhecido em desconexão. Não encerrar outro processo ao fechar a janela.
- Reduzir eventos duplicados, limitar buffers, paginar saídas, sanitizar Markdown, caminhos e anexos. Abrir conversa original no T3 quando a operação não puder ser reproduzida com fidelidade.

#### Interface

Agentes mostra conversa, atividade de ferramentas, arquivos, pergunta fixa e ações disponíveis. Histórico importado permanece distinguível de sessão ativa. Permissão pontual não aprova a entrega.

#### Testes

Testar reconexão intermediária, evento duplicado ou fora de ordem, resposta simultânea, pergunta expirada, cancelamento recusado e saída extensa.

### Validação visual

- (auto) Comprovar um efeito por resposta e recuperação após perda do fluxo.
- (humano) Responder uma pergunta real e confirmar a interrupção no executor.

## f7 · Entrega, evidências e aceite humano

### Objetivo

Conferir o diff e os testes da revisão certa, devolver com motivo e registrar a decisão uma única vez.

### Escopo

#### Código

- Gerar pacote de entrega por tentativa, SHA base e final, alterações fora do escopo, comandos permitidos, resultados dos portões e pendências. Tratar scripts do projeto como código que exige confiança, tempo limite e ambiente restrito. Exigir solicitação explícita de entrega e invalidar evidência após mudança.
- Para tarefa, transitar por aguardando-validacao e review. Para fase, validar Plan-Step na referência de trabalho e criar Plan-Approve pelo caminho humano existente na referência correta. Exibir branch e integração pendente. Nunca confundir aprovação com merge. Preservar histórico se a branch alvo avançar.
- Exigir identidade de usuário autorizada além das proteções existentes. Recusar autoaprovação, inclusive por troca de dono, lote e MCP. Serializar decisão por revisão. Registrar intenção e reconciliar Git e Markdown após falha parcial. Rejeição exige motivo e nova tentativa vinculada.
- Oferecer integração local separada após aceite, com autorização humana explícita, prévia das referências e avanço direto somente se a base continuar compatível e a árvore de destino estiver limpa. Em divergência, preservar ambas as branches e orientar integração manual. Confirmar por ancestralidade no Git antes de marcar como integrada. Revalidar mudanças de conteúdo e nunca publicar automaticamente.

#### Interface

Fila única reúne tarefas e fases, mantendo escopo de projeto. Distinguir Aprovar entrega, Devolver e Integrar. Mostrar diferenças desde a tentativa anterior e próxima pendência.

#### Testes

Cobrir revisão concorrente, evidência vencida, rejeição, nova entrega, alteração manual, tentativa de agente, queda após commit, índice sujo, avanço direto autorizado e destino divergente.

### Validação visual

- (auto) Provar uma decisão por entrega e nenhum commit com arquivos do índice do usuário.
- (humano) Conferir uma tarefa e uma fase reais, devolver uma delas e validar a correção.

## f8 · ACP direto e seleção de provedores

### Objetivo

Usar um segundo caminho de execução e continuar trabalhando sem T3 instalado.

### Escopo

#### Código

- Formalizar operações de diagnóstico, início, observação, resposta, interrupção e retomada por capacidade. Implementar cliente ACP de processo local com negociação, streaming, limites e encerramento controlado. Conter comandos de lançamento em perfis aprovados pelo usuário.
- Homologar ao menos um agente ACP independente e registrar matriz de Claude Code, Codex e Gemini CLI por versão, autenticação, opções, retomada e uso medido. Mostrar incompatibilidade explícita. Nunca trocar provedor depois de enviar dados sem autorização.

#### Interface

Configurações apresenta disponibilidade, versão, teste de conexão, modelo e opções suportadas. Ausência de T3 preserva execução ACP e gestão offline.

#### Testes

Submeter T3 e ACP à mesma suíte com servidor simulado, capacidade ausente, falha de login e encerramento anormal.

### Validação visual

- (auto) Provar execução simulada com T3 ausente e compatibilidade dos eventos.
- (humano) Executar o mesmo caso com dois provedores e documentar diferenças.

## f9 · Servidor MCP do BuilderDev

### Objetivo

Permitir que agentes autorizados consultem a Torre, atualizem progresso e submetam uma entrega.

### Escopo

#### Código

- Criar builderdev mcp em stdio com mensagens de protocolo isoladas dos logs. Definir schemas e paginação para projetos permitidos, tarefas, brief, recall e catálogo. Associar cliente a escopo concedido pelo host e iniciar em leitura. Reutilizar comandos do núcleo.
- Permitir captura de ideia, progresso, declaração de skills, assumir delegação e pedir revisão no trabalho concedido. Proibir aprovação, conclusão, ampliação de permissões e novas execuções implícitas. Não oferecer leitura arbitrária de arquivos. Diferenciar o servidor BuilderDev do cliente MCP usado para controlar T3.
- Fornecer exemplos de configuração por cliente com remoção reversível, sem editar perfis externos automaticamente.

#### Testes

Cliente de teste negocia protocolo, valida lista e schemas, consulta brief, tenta acesso cruzado, repete escrita e simula agente pedindo aprovação.

### Validação visual

- (auto) Mostrar atualização no painel pelo mesmo ID e recusa de ações humanas e de execução recursiva.

## f10 · Vínculo com sessões já abertas

### Objetivo

Encontrar sessões iniciadas fora da Torre e continuar apenas quando houver controle exclusivo comprovado.

### Escopo

#### Código

- Registrar IDs de sessão, cliente, projeto, worktree, última atividade e origem pelos hooks disponíveis. Correlacionar importações por identidade composta, nunca só por nome de pasta. Separar sessão BuilderDev, thread T3 e sessão nativa. Oferecer vínculo manual quando a correlação for incerta.
- Observar terminal ativo sem enviar comandos. Transferir controle apenas com suporte do provedor, consentimento e exclusividade verificável. Inatividade isolada não prova liberação. Se não for possível, abrir origem ou iniciar outra tentativa com resumo aprovado. Liberar posse na desconexão confirmada.

#### Interface

Agentes distingue Observando, Sob controle, Histórico e Desconhecido. Exibir o trabalho associado e motivo de indisponibilidade de Retomar.

#### Testes

Simular sessão nativa ativa, compactação, reuso de ID em outra máquina, dois pedidos de retomada e sessão sem suporte.

### Validação visual

- (auto) Verificar que descoberta não dispara trabalho nem duplica consumo.
- (humano) Abrir uma sessão externa e verificar que o terminal conserva o controle.

## f11 · Contexto, skills e aprendizado por tentativa

### Objetivo

Montar contexto enxuto, permitir seleção supervisionada de capacidades e transformar decisões recorrentes em memória.

### Escopo

#### Código

- Compor brief ou tarefa, critérios, índice de erros, memória pertinente e catálogo reduzido conforme orçamento. Consultar detalhes sob demanda. Respeitar papéis obrigatórios, registrar escolha, motivo, origem, estimativa e versão por tentativa. Evitar carregar transcrições inteiras.
- Aplicar políticas por projeto e por ferramenta. Escolha autônoma só dentro da lista permitida, sem instalar ou elevar privilégios. Usar os mesmos limites na API e no MCP. Tratar texto vindo de arquivos e ferramentas como dados.
- Ao encerrar, propor entrada durável com fonte e regra de aplicação. Detectar duplicatas, mostrar diff, escrever após confirmação e reindexar. Não versionar prompts privados.

#### Interface

Na prévia, listar contexto incluído e omitido. Em Capacidades, distinguir descoberto, permitido, escolhido e usado. Na entrega, permitir revisar ou ignorar sugestão de memória.

#### Testes

Testar orçamento curto, papel obrigatório indisponível, segredo em fixture, skill homônima, seleção indevida e memória repetida.

### Validação visual

- (auto) Comparar o manifesto enviado pelo runner com a prévia e verificar que nenhum SKILL.md foi editado.
- (humano) Validar se uma tarefa pequena abre sem carregar o plano completo.

## f12 · Credenciais, consumo e limites de gasto

### Objetivo

Controlar destino dos dados, autenticação e gasto por sessão, projeto e provedor.

### Escopo

#### Código

- Preferir login gerenciado pelo agente. Suportar perfil com chave própria por referência ao cofre do sistema nos provedores compatíveis. Implementar um perfil BYOK real por adaptador homologado. Para Login com ChatGPT, usar somente fluxo oficial disponível para o cliente registrado ou encaminhar ao login nativo do Codex. Não importar tokens. Desativar opções sem suporte.
- Normalizar uso de entrada, saída, cache, fonte, moeda, período e tabela de preços datada com sobreposição local. Eliminar duplicação entre logs e eventos. Separar medição, estimativa, assinatura e desconhecido. Evitar somar moedas distintas.
- Reservar orçamento ao enfileirar e reconciliar ao fechar. Permitir avisos e bloqueio antes do início. Onde faltar medição confiável, impedir execução automática com teto rígido. Comunicar limites que não podem interromper em tempo real.

#### Interface

Mostrar cobertura, custo por trabalho, histórico por projeto, política de telemetria, consentimento e revogação. Nunca renderizar chave salva.

#### Testes

Testar chave revogada, preço ausente, cache, concorrência no limite, assinatura e sanitização de logs e relatórios.

### Validação visual

- (auto) Demonstrar orçamento consistente e nenhum segredo em arquivos versionados ou respostas do cliente.
- (humano) Validar o diagnóstico de login e o significado de custo indisponível.

## f13 · Autonomia limitada e sequência de fases

### Objetivo

Conduzir uma sequência de fases autorizadas e parar com explicação quando faltar decisão, capacidade ou orçamento.

### Escopo

#### Código

- Oferecer execução manual por padrão e sequência opt-in por plano, com prévia das dependências, limites de tentativas, tempo e custo. Usar next e estado Git para respeitar aprovação otimista ou estrita. A elegibilidade não autoriza integrar código. Nunca sobrescrever a única fase ativa de outro clone.
- Executar apenas etapas independentes em paralelo dentro das cotas. Persistir ponto de retomada e histórico causal. Suspender em conflito, falha de portão, escopo alterado, credencial expirada, decisão irreversível, negócio, gosto ou contradição. Não repetir efeitos externos por retry.
- Disponibilizar pausa global, impedir novas reservas e oferecer cancelamento separado do trabalho confirmado. Exigir nova autorização se plano, permissões ou limites mudarem.

#### Interface

Exibir próximas fases, paralelismo, bloqueios, custo disponível, justificativa de parada e comando para retomar. Tarefas leves continuam sem plano obrigatório.

#### Testes

Testar grafo em diamante, dependência estrita, reinício entre etapas, edição do plano, cota excedida e pausa durante envio.

### Validação visual

- (auto) Provar que nenhuma fase bloqueada inicia e que toda parada contém motivo e ação possível.
- (humano) Comparar a sequência sugerida com o fluxo esperado em um plano existente.

## f14 · Torre de decisões e rastreabilidade

### Objetivo

Saber onde intervir e reconstruir a história de uma entrega sem navegar por todas as conversas.

### Escopo

#### Código

- Projetar do diário uma fila única por decisão com projeto, tarefa ou fase, motivo, data, gravidade e ação. Relacionar ideia, tarefa, plano, tentativa, thread, diff, testes, decisão e memória. Distinguir bloqueio de permissão, pergunta, falha e revisão final.
- Atualizar incrementalmente a Torre e o rodapé sem nova varredura Git por evento. Medir espera humana, duração de execução, devoluções, uso e cobertura. Deduplicar IDs entre origens, preservar busca e filtros. Gerar eventos de notificação por decisão, com ID opaco, sem conteúdo privado.

#### Interface

Complementar os cartões atuais com executor confirmado e ação contextual. Destacar decisões no Agora, riscos na Carteira e linha do tempo em Agentes. Preservar as visões, temas, movimento reduzido e teclado já implementados.

#### Testes

Playwright com 25 projetos, entregas simultâneas, muitos eventos, duas larguras desktop, tema escuro e reconexão. Comparar o trabalho exibido com o diário de eventos.

### Validação visual

- (auto) Verificar uma ocorrência por decisão e nenhuma varredura de portfólio por fragmento recebido.
- (humano) Localizar um bloqueio e conferir sua evidência a partir do Agora.

## f15 · Host independente da janela do desktop

### Objetivo

Manter fila, agentes e acesso dos clientes quando a janela fechar ou o desktop reiniciar.

### Escopo

#### Código

- Extrair o serviço de aplicação do ciclo de vida da janela. Criar builderdev host start, status e stop com perfil próprio, processo supervisionado e modo em segundo plano opcional por usuário. Reutilizar o host saudável no desktop e na CLI. Manter o modo local efêmero anterior quando não habilitado.
- Gerir instância única, aquisição atômica de posse, descoberta privada, negociação de versão, migração do piloto e desligamento seguro. Isolar varredura bloqueante do fluxo de eventos. Drenar comandos, reconciliar sessões após reinício e impedir que dois hosts assumam a mesma fila.
- Distinguir fechar janela, sair do cliente, parar serviço e interromper executor externo. Documentar suspensão do computador e falha de energia. Disponibilizar diagnóstico e parada pelo terminal sem Electron instalado.

#### Testes

Subir processo real em perfil temporário, conectar desktop e cliente sem DOM, fechar a janela, reiniciar host, testar versão incompatível e verificar ausência de processos órfãos próprios.

### Validação visual

- (auto) Demonstrar que uma sessão iniciada no desktop continua acessível por outro cliente após fechar a janela.
- (humano) Validar no Windows instalado que a opção de segundo plano é explícita e reversível.

## f16 · Pareamento e acesso remoto opcional

### Objetivo

Conectar e revogar um dispositivo de teste sem tornar o painel local acessível pela rede.

### Escopo

#### Código

- Manter painel e token de página restritos a loopback. Criar entrada independente, desligada por padrão, expondo somente a API de cliente sobre transporte autenticado e cifrado. No piloto usar rede privada com TLS e identidade de host validada. Não abrir portas públicas, alterar firewall ou exigir relay. Prever transporte substituível para VPN ou relay futuro.
- Parear com convite curto de uso único, QR ou código, confirmação local do dispositivo e vínculo à chave dele. Definir validade, renovação, armazenamento seguro, revogação imediata e auditoria local. Revalidar acesso a cada comando e assinatura. Ao revogar, fechar fluxos e invalidar credenciais.
- Separar escopos por projeto para leitura, resposta, controle e aprovação. Iniciar em leitura. Exigir confirmação recente e usuário humano autorizado para decisão sensível. Filtrar caminhos absolutos, variáveis, dados de outros projetos e credenciais. Limitar tamanho e frequência. Documentar riscos de perda do dispositivo, máquina compartilhada e atraso na remoção de cache offline.

#### Interface

Configurações mostra estado da conexão, dispositivo, projetos, poderes, última atividade e botão de revogação. Explicar que o computador deve permanecer ligado e conectado.

#### Testes

Integração em loopback TLS isolado com expiração, uso duplicado do convite, perfil errado, escopo insuficiente, revogação no meio do fluxo e garantia de isolamento do painel antigo.

### Validação visual

- (auto) Comprovar nenhuma escuta externa por padrão e nenhuma ação aceita após revogação.
- (humano) Parear um segundo dispositivo autorizado, limitar a um projeto e revogar durante uma sessão.

## f17 · Prova de continuidade no celular

### Objetivo

Validar em tela pequena que um segundo cliente usa o mesmo host e as mesmas decisões sem depender de Electron.

### Escopo

#### Código

- Construir cliente mínimo de referência separado da UI desktop, consumindo apenas o pacote portátil e o transporte autenticado. Provar compilação sem fs, path, process, window ou IPC no núcleo compartilhado. Injetar armazenamento seguro, rede, ciclo de vida, relógio e entrega de notificações.
- Na volta do segundo plano, renovar autorização, recuperar cursor ou snapshot e invalidar permissões antigas. Cache privado mínimo por host, usuário e projeto. Modo offline somente leitura com horário da última atualização. Não reenviar automaticamente decisões vencidas. Descartar cache no logout e na revogação detectada.
- Definir link interno por identificadores opacos e evento de aviso sem texto de conversa. Simular push duplicado, abrir destino após nova autorização e lidar com item já resolvido. Documentar como acrescentar APNs/FCM e cliente nativo depois, incluindo consentimento, cofre, expiração e limites de segundo plano.

#### Interface

Prova em 360 e 390 px com fila de decisões, conversa, resposta, diff resumido, testes, devolução e aceite autorizado. Sem hover. Permitir abrir evidência completa antes de aprovar e encaminhar ao desktop se indisponível.

#### Testes

Dois clientes e um host real com executor simulado. Desconectar, expirar cursor, responder simultaneamente, suspender, revogar e reabrir. Testar cliente anterior contra host novo e rejeição explicada da versão incompatível.

### Validação visual

- (auto) Executar do cartão ao aceite com a janela fechada, sem efeitos duplicados ou caminhos locais no contrato.
- (humano) Em telefone real na rede privada, responder a uma pergunta, conferir no desktop e validar leitura, toque e recuperação após perda de rede.

## f18 · Homologação, distribuição e reversão

### Objetivo

Liberar o harness com matriz de compatibilidade, recuperação comprovada e caminho de volta à torre local.

### Escopo

#### Código

- Empacotar CLI, host e desktop Windows. Validar atualização de instalação anterior, instalação limpa, preservação de .dev e remoção opcional do serviço. Documentar configuração, dados locais, telemetria, permissões, acessibilidade, limites, custos, backup e diagnóstico sem segredos.
- Ensaiar desligamento das flags, drenagem, cópia consistente e restauração com binário compatível. Não reverter banco migrado por simples troca de executável. Testar restauração sem repetir execuções nem perder decisões. Manter tarefas, planos e memória disponíveis sem T3 e sem rede.
- Publicar matriz de provedores e versões testadas, gravações sanitizadas, checklist de atualização semanal por versão estável e critérios de suspensão. Medir latência de decisão e uso de memória em 25 projetos contra baseline local. Registrar limitações conhecidas. Separar homologação local e remota. Sem teste físico, manter acesso remoto experimental e desligado.
- Registrar decisão sobre a etapa móvel seguinte com contrato validado, telas, integrações nativas restantes, responsabilidades do relay, privacidade e política de atualização. Avaliar fork da interface só com evidência de atrito entre janelas.

#### Testes

Executar suíte completa em série e E2E no instalado com perfil descartável. Cobrir tarefa, plano, pergunta, recusa, reentrega, aceite, memória, dois clientes, perda do host, migração e restauração.

### Validação visual

- (auto) Registrar lint, build, instalação, suíte e restauração, incluindo falhas e testes pulados. Bloquear liberação em duplicação, perda de dados, vazamento ou aceite indevido.
- (humano) Validar uma entrega leve e outra por fases na instalação final com provedor real e conferir se o modo local funciona após desabilitar o harness.
