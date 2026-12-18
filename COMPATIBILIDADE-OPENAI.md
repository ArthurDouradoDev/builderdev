# BuilderDev — Compatibilidade com ChatGPT e Codex

**Data:** 15/10/2026  
**Foco:** plugin para desenvolvimento local.  
**Status:** consolidação da análise e proposta de arquitetura; a integração ainda não foi implementada nem validada em execução.

## 1. Objetivo

Disponibilizar o BuilderDev como plugin no ambiente local do Codex, reaproveitando a implementação existente para Claude Code e mantendo uma única base de desenvolvimento.

A adaptação inicial deve estabelecer o suporte aos dois ambientes. Nas versões seguintes, o processo deve ser de manutenção e empacotamento, sem repetir uma conversão manual completa.

O foco é o ambiente de desenvolvimento com acesso autorizado ao disco, ao Git e à execução de comandos. Instalar um plugin no ChatGPT na web, por si só, não disponibiliza os scripts e repositórios da máquina do usuário.

## 2. Formas de integração

Segundo a documentação oficial consultada, plugins podem combinar:

- **Skills:** instruções e recursos para orientar fluxos de trabalho.
- **Servidor MCP:** ferramentas com entradas e saídas definidas, para acesso controlado a dados e operações.
- **Interface opcional:** componentes visuais para interação dentro do chat.
- **Hooks de ciclo de vida:** comandos executados em eventos do ambiente, sujeitos às regras de suporte e confiança do cliente.

Para o BuilderDev local, a proposta inicial é **skills + CLI + hooks compatíveis**. Um servidor MCP não é obrigatório quando as ferramentas do ambiente já permitem executar a CLI e acessar os arquivos necessários.

Fonte: [Arquitetura de plugins](https://developers.openai.com/plugins/concepts/plugins).

## 3. Situação atual do projeto

A inspeção do repositório identificou um núcleo em TypeScript, uma CLI, skills, hooks específicos do Claude Code e um dashboard local.

| Parte existente | Situação e adaptação proposta |
|---|---|
| Núcleo e CLI em `src/` | Reaproveitar a lógica de planos, memória, estado e Git. |
| Skills `setup`, `plan`, `recall` e `wrap` | Compartilhar as instruções de negócio e adaptar referências específicas do ambiente. |
| `.claude-plugin/plugin.json` | Preservar o suporte ao Claude e adicionar o manifesto correspondente para OpenAI. |
| `hooks/hooks.json` | Validar eventos, configuração, argumentos e respostas no Codex. |
| Hooks `SessionStart`, `Stop` e `PostCompact` | Mapear o comportamento disponível em cada ambiente; não presumir equivalência apenas pelo nome. |
| Instruções e templates ligados a `CLAUDE.md` | Preparar a descoberta de instruções via `AGENTS.md`, conforme o mecanismo do Codex. |
| Estatísticas em `src/stats/` | Hoje dependem dos históricos do Claude Code; exigem outra fonte para métricas equivalentes no Codex. |
| Dashboard em `src/dashboard/` | Pode continuar como aplicação local compartilhada. |

O servidor atual do dashboard escuta em `127.0.0.1` e oferece rotas HTTP para a interface. Isso não o torna automaticamente um servidor MCP.

## 4. Processo de adaptação inicial

### 4.1. Definir o pacote para OpenAI

Preparar a identidade, versão e declaração dos recursos do plugin.

A documentação admite um manifesto portátil `plugin.json` na raiz, com configurações específicas em `extensions.com.openai`, ou o formato de compatibilidade `.codex-plugin/plugin.json`. A escolha final deve ser validada com o cliente utilizado.

O pacote para Claude pode continuar sendo produzido pelo mesmo repositório. Não é necessário manter uma cópia independente do sistema para cada plataforma.

Fonte: [Empacotamento de plugins](https://developers.openai.com/plugins/build/plugins).

### 4.2. Adaptar as skills

Revisar as skills para separar regras do BuilderDev de detalhes do ambiente:

- Manter compartilhadas as regras de planejamento, durabilidade da memória, busca e encerramento.
- Ajustar nomes de ferramentas e formas de ler arquivos ou executar comandos.
- Revisar caminhos de templates e scripts empacotados.
- Tratar referências a `${CLAUDE_PLUGIN_ROOT}` e demais variáveis conforme o contexto em que são utilizadas.
- Evitar pressupor que um comando, variável ou mecanismo de argumentos do Claude funciona da mesma forma no Codex.

A documentação informa que o Codex fornece `PLUGIN_ROOT` e `PLUGIN_DATA` para comandos de hooks, além de variáveis `CLAUDE_PLUGIN_ROOT` e `CLAUDE_PLUGIN_DATA` por compatibilidade. Essa compatibilidade não dispensa validar o restante da integração e não deve ser generalizada para qualquer contexto de execução.

Fontes: [Conversão de plugins do Claude Code](https://developers.openai.com/plugins/guides/submit-claude-plugin) e [empacotamento e hooks](https://developers.openai.com/plugins/build/plugins).

### 4.3. Adaptar os hooks

Para cada hook, verificar:

1. Se o evento existe e em quais condições é disparado.
2. Qual configuração registra o comando.
3. Qual entrada o processo recebe.
4. Como contexto, falhas e resultados devem ser devolvidos.
5. Quais limites de tempo e permissões se aplicam.

A função que monta o contexto da fase pode ser compartilhada; a tradução desse contexto para o protocolo de cada cliente pode precisar de implementações diferentes.

O mesmo vale para a validação ao fim do turno e para o acompanhamento de compactações. Se o ambiente não oferecer um evento equivalente, será necessário escolher um fluxo alternativo e documentar a diferença.

Na documentação consultada, hooks de plugins são suportados para instalação manual no Codex desktop e precisam ser revisados e marcados como confiáveis pelo usuário. Plugins com hooks de ciclo de vida não são elegíveis ao diretório público nesse formato.

Fonte: [Hooks empacotados e regras de distribuição](https://developers.openai.com/plugins/build/plugins).

### 4.4. Preparar as instruções dos projetos

Garantir que o Codex encontre as regras do BuilderDev pelo mecanismo de `AGENTS.md`, mantendo consistência com as instruções usadas no Claude.

A forma atual de referência a `.dev/CLAUDE.md` deve ser validada no ambiente de destino. A adaptação não deve assumir que a sintaxe de inclusão de arquivos de um cliente é interpretada pelo outro.

Os arquivos de planos, memória e erros em `.dev/` devem continuar compartilhados. Alterações no formato desses dados, quando necessárias, devem ter uma estratégia própria de migração, independente do empacotamento do plugin.

### 4.5. Instalar e validar localmente

Registrar o plugin em um marketplace local ou pessoal, instalar o pacote no cliente compatível e testar o fluxo completo:

- Descoberta das skills e execução da CLI empacotada.
- Setup em um projeto de teste.
- Carregamento do contexto e da fase ativa.
- Busca de memória e leitura apenas das entradas relevantes.
- Ativação de fases e status derivado do Git.
- Validação de uma fase, incluindo sucesso e falha.
- Retomada de sessão e comportamento após compactação, quando suportado.
- Encerramento e registro de aprendizados.
- Acesso ao dashboard local.

A validação deve cobrir também a preservação do funcionamento no Claude Code. A aprovação dos testes do núcleo, sozinha, não comprova que hooks e skills se comportam corretamente nos dois clientes.

Fonte: [Instalação e atualização local](https://developers.openai.com/plugins/build/plugins).

## 5. Arquitetura proposta para manutenção

A recomendação é manter três grupos de recursos:

| Grupo | Responsabilidade |
|---|---|
| Núcleo compartilhado | Planos, memória, estado, Git, validação e dashboard. |
| Instruções compartilhadas | Regras e procedimentos das skills, templates e critérios de qualidade. |
| Integrações por ambiente | Manifestos, configuração dos hooks, tradução de eventos, descoberta de instruções e fontes de métricas. |

Fluxo proposto:

```text
Núcleo + instruções compartilhadas
                |
         Build dos pacotes
           /          \
      Claude Code     Codex
```

Essa é uma proposta de organização, não uma estrutura já implementada. O build poderá compartilhar arquivos diretamente ou gerar versões específicas a partir de fontes comuns. Diferenças entre ambientes devem ficar explícitas, evitando substituições automáticas indiscriminadas em textos e caminhos.

## 6. É necessário converter a cada nova versão?

**Não. A adaptação inicial cria o suporte permanente ao outro ambiente. Depois disso, cada versão é compilada, validada e empacotada para os destinos suportados.**

| Tipo de melhoria | Trabalho esperado |
|---|---|
| Correção na busca de memória | Alterar o núcleo uma vez e gerar os pacotes. |
| Melhoria no status dos planos | Alterar o núcleo uma vez e verificar os dois ambientes. |
| Ajuste em uma regra compartilhada de planejamento | Editar a fonte comum da skill e gerar os pacotes. |
| Novo hook ou mudança no ciclo de sessão | Integrar e validar o comportamento em cada ambiente compatível. |
| Recurso exclusivo do Claude ou Codex | Alterar a integração correspondente. |
| Mudança de formato dos arquivos `.dev/` | Planejar compatibilidade e eventual migração dos dados. |
| Mudança nas APIs ou regras dos clientes | Revisar a integração afetada. |

O esforço recorrente será proporcional à mudança. Melhorias no núcleo tendem a ser compartilhadas; alterações nos contratos dos clientes exigem manutenção específica.

## 7. Ciclo de publicação e atualização local

O processo de release pode ser automatizado para:

1. Executar a compilação e as verificações apropriadas.
2. Montar os pacotes com CLI, skills, templates e integrações corretas.
3. Sincronizar a versão nos manifestos e metadados necessários.
4. Validar os caminhos e a presença dos arquivos exigidos.
5. Disponibilizar cada pacote para atualização da instalação local.

Conforme a documentação consultada, após mudar um plugin local, deve-se atualizar a pasta indicada pelo marketplace e reiniciar o aplicativo para carregar os novos arquivos. O procedimento exato deve seguir o cliente e a forma de instalação utilizados.

Não se deve presumir atualização automática apenas porque o código do repositório mudou. Se a instalação utiliza uma cópia empacotada, essa cópia precisa ser atualizada. Mudanças nas definições de hooks também devem respeitar o mecanismo de revisão e confiança do cliente.

**Gerar e instalar uma nova versão é atualizar o plugin; não é refazer a conversão inicial.**

Fonte: [Empacotamento, marketplace e atualização local](https://developers.openai.com/plugins/build/plugins).

## 8. Possível evolução para ChatGPT na web

Essa etapa fica fora do foco inicial, mas pode aproveitar o mesmo núcleo.

Para disponibilizar operações do BuilderDev ao ChatGPT pela web, uma opção é acrescentar um servidor MCP com ferramentas como:

- `list_projects`: listar projetos autorizados.
- `get_plan_status`: consultar fases e dependências.
- `get_phase_brief`: carregar o contexto de uma fase.
- `recall_memory`: buscar aprendizados relevantes.
- `start_phase`: ativar uma fase.
- `save_memory_entry`: registrar conhecimento.

O servidor chamaria as funções compartilhadas do BuilderDev. Seria necessário definir onde ele executa e como acessa os repositórios. A conexão poderia usar um endpoint HTTPS ou, nos ambientes compatíveis, Secure MCP Tunnel. Dados privados e ações exigiriam autenticação e autorização adequadas.

O dashboard poderia continuar separado. Uma interface dentro do chat seria uma extensão opcional; não é requisito para expor ferramentas MCP.

Fontes: [Construção de servidor MCP](https://developers.openai.com/plugins/build/mcp-server), [conexão e testes](https://developers.openai.com/plugins/deploy/connect-chatgpt) e [autenticação](https://developers.openai.com/plugins/build/auth).

## 9. Recomendação para o BuilderDev

Começar pelo plugin local, preservando os formatos de planos e memória e reaproveitando a CLI. Priorizar o empacotamento, as skills e a validação dos hooks. Tratar métricas específicas dos clientes como uma integração independente.

Automatizar a geração dos dois pacotes assim que a primeira integração estiver validada. Dessa forma, suporte a Claude Code e Codex passa a integrar o desenvolvimento normal do BuilderDev.

As capacidades dos clientes e regras de distribuição podem mudar. Este documento registra a documentação consultada em 15/10/2026; a implementação deve confirmar os contratos vigentes, especialmente para hooks, instalação e atualização.
