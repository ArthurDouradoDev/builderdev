# <Nome do projeto>

<Uma ou duas linhas: o que o projeto faz e a stack principal.>

## Comandos

<!-- Os comandos para preparar o ambiente, rodar, testar e construir. Um por linha. -->
- Testes: `<comando>`
- Build: `<comando>`

## Contexto do projeto

<!-- Arquitetura, convenções e restrições que valem para qualquer tarefa neste repositório.
     O que vale só para uma área ou um erro específico vira entrada em .dev/memory/ ou .dev/errors/. -->

## Como trabalhar

- **Investigue antes de perguntar.** O que os arquivos, o código ou o git respondem não vira pergunta. Se o pedido admite leituras diferentes, escolha a mais provável e declare a suposição em uma linha; pare para perguntar só quando errar for caro de reverter.
- **Simplicidade primeiro.** Faça só o que foi pedido: nenhuma abstração de uso único, nenhuma configuração que ninguém pediu.
- **Mudanças cirúrgicas.** Siga o estilo do código ao redor, deixe o código vizinho como está e remova só o que a sua mudança deixou órfão. Cada linha alterada deve rastrear até o pedido.
- **Verifique pelo objetivo.** Transforme a tarefa num critério verificável (um teste que reproduz o erro e depois passa) e rode a verificação antes de dizer que terminou.

## Memória do projeto

- `.dev/memory/` e `.dev/errors/`: aprendizados do projeto com frontmatter (module, tags); relevantes ao implementar ou depurar áreas documentadas. `builderdev recall <termos>` busca neles.
- `.dev/plans/`: planos por fase, com o status derivado dos commits. `builderdev brief` mostra a fase ativa.

## Fluxo de fases

- Ao começar uma fase do plano, rode você mesmo `builderdev start <plano>/<fase>`; `builderdev status` lista as fases e o que está liberado.
- Uma fase termina em um commit só, e esse commit a marca como entregue e encerra a fase ativa (git hook `post-commit`). Commit de outra coisa com fase ativa: `builderdev stop` antes.
- Entrega, sem esperar confirmação em nenhum passo: rode o `verify` da fase; execute cada item `(auto)` de `### Validação visual` e anote a evidência; faça o commit com as notas; rode o `/wrap`. Item `(humano)`, ou sem marcador, nunca é dado como feito por você.
- Depois do commit, diga que a fase está entregue e liste os itens `(humano)` que faltam conferir. A fase só fica concluída quando o humano aprova (`builderdev approve`, no terminal dele, ou o painel). Aprovar e rejeitar não são seus: o hook nega esses comandos.
- Notas do commit da fase, uma linha de até 200 caracteres para cada rótulo que se aplica: `Feito:` (o que foi feito), `Desvios:` (o que mudou em relação ao plano), `Pendente:` (o que ficou para depois) e `Validado:` (por exemplo `3/3 auto; 2 para o humano`).
- Se a fase declara portões, execute os checklists indicados por `builderdev brief` antes da entrega. Registre uma quinta linha, `Auditoria:`, com o resultado de cada portão, por exemplo `Auditoria: seguranca ok · design 2 achados`. Corrija os achados que bloqueiam a entrega e anote em `Pendente:` os que ficaram para depois.
- Mensagem do commit: o `commit_msg` da fase e, em outro `-m`, as linhas de nota, uma por linha. O trailer `Plan-Step` entra pelo git hook, depois delas; sem o hook instalado (`builderdev hooks install`), acrescente `Plan-Step: <plano>/<fase>` à mão.
- Mudança pequena que fecha uma ideia sem plano: trailer `Closes-Idea: <slug>`.

## Ao compactar

Preserve no resumo: a fase ativa (plano e id), os arquivos modificados nesta sessão, os comandos de teste e de verificação da fase e os erros ainda não resolvidos.
