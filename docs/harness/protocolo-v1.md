# Protocolo v1 do harness

O protocolo v1 é o contrato entre o host (o computador que guarda os projetos) e qualquer cliente: o painel, a CLI, o desktop e, depois, o celular e o MCP. Ele existe para que todos peçam a mesma operação sem conhecer pastas, comandos ou segredos do computador. Os esquemas executáveis ficam em `src/harness/contracts.ts`, a política em `src/harness/policy.ts`, a identidade em `src/harness/identity.ts`, o serviço em `src/harness/service.ts` e o cliente portátil em `src/client/`.

A versão atual é a **1.1** (1.0 mais o diário durável, o snapshot e os eventos; um cliente 1.0 continua funcionando). O que ela ainda não faz está em [Limites desta versão](#limites-desta-versão). O armazenamento está em [diario.md](diario.md).

## Versão e negociação

- A versão é `major.minor`. O `major` vai na URL (`/api/v1`) e só muda com uma quebra. O `minor` só cresce com acréscimos: campos, comandos, ações e valores novos.
- O cliente manda `x-builderdev-protocol: <major>.<minor>` em todo pedido. Sem o cabeçalho, vale o protocolo mais antigo que o host atende. O host responde sempre com o seu `major.minor`.
- Se o `major` difere, o host responde `426 protocol_incompatible` com `details.supported` (`major`, `minMinor`, `maxMinor`). Cabeçalho malformado responde `400 invalid_request`.
- Se o `minor` do cliente é menor que `minClientMinor` do host, o cliente é antigo demais e deve se atualizar. Fora isso, o cliente usa o menor `minor` entre os dois.
- `GET /api/v1` devolve a meta: `protocol`, `host.id`, `server`, `capabilities` e o `actor` que o host reconheceu. O cliente confere uma capacidade antes de usá-la (`client.requires('attempts.start')`) em vez de supor que o host tem a mesma versão.

Capacidades da versão 1.0: `projects.list`, `work.list`, `work.read`, `attempts.preview`, `attempts.start`, `attempts.read`, `commands.idempotency`, `commands.expected-revision`. A 1.1 acrescenta `attempts.snapshot` e `events.read`. `minClientMinor` continua 0: nada que um cliente 1.0 usa mudou.

### Como o contrato evolui

| Mudança | Versão | Como o cliente antigo reage |
| --- | --- | --- |
| Campo novo numa resposta | `minor` | Ignora: os esquemas de resposta descartam o que não conhecem. |
| Valor novo numa enumeração de resposta (estado, tipo de projeto) | `minor` | Troca por um valor seguro (`desconhecido`, `git`). |
| Código de erro novo | `minor` | Aceita como texto e trata pelo `status` e por `retryable`. |
| Capacidade, rota ou ação nova | `minor` | Só usa o que `capabilities` e `allowedActions` listam. |
| Campo novo num comando | `minor`, negociado | O host recusa o campo desconhecido; o cliente só o envia depois de conferir a capacidade. |
| Remover ou mudar o sentido de algo | `major` | Recebe `426` e para. |

As fixtures de `tests/fixtures/harness/protocol-1.0/` congelam o que um host 1.0 envia, e as de `protocol-1.1/` o que a 1.1 acrescentou (snapshot, página de eventos e `cursor_expired`). Toda versão futura precisa continuar lendo essas fixtures, e os testes comparam as respostas reais com elas: um campo novo que aparece sem atualizar a fixture e a versão derruba o teste.

## Identificação

Cada fato do protocolo diz onde aconteceu com identificadores opacos. Nenhum é nome de pasta, título ou caminho.

| Campo | Formato | Observação |
| --- | --- | --- |
| `hostId` | `hst_` + 32 hex | Um por perfil do usuário no computador. Só vale junto com os demais ids. |
| `projectId` | `prj_` + 32 hex | Estável por clone. Não muda se a pasta for renomeada ou movida. |
| tarefa | `taskId` (slug da tarefa) ou fase (`planId` + `phaseId`) | Só vale dentro de um `projectId`: duas tarefas `mesma-tarefa` em projetos diferentes são trabalhos diferentes. |
| `attemptId` | UUID | Uma tentativa de delegar uma tarefa a um executor. |
| `session` | `ses_` + 32 hex | Referência opaca da sessão do executor. O id real do executor não sai do host. |
| `interactionId` | `int_` + 32 hex | Reservado para as perguntas ao vivo (f6). |
| `eventId` | `evt_` + 32 hex | Um por evento do diário. |
| `requestId` | 8 a 128 caracteres | Rastreia um envio. Vai no cabeçalho `x-request-id` ou em `meta.requestId`. |

### Como o host identifica um projeto

O nome da pasta nunca identifica. O host grava um marcador dentro do próprio diretório `.git` do clone (`.git/builderdev-project.json`). O marcador não vai para o Git, acompanha a pasta quando ela é movida e não é copiado por `git clone`. O perfil do usuário guarda o mapa de id para a pasta canônica em `harness/identity.json`.

- **Pasta renomeada ou movida:** o marcador vai junto, o id é o mesmo e o mapa é atualizado.
- **Pasta copiada:** o marcador também é copiado, mas a pasta original ainda existe com o mesmo marcador. O host dá um id novo à cópia.
- **Dois clones com a mesma pasta final** (`a/app` e `b/app`) recebem ids diferentes.
- **Worktrees e submódulos** (`.git` é um arquivo) e pastas sem Git não recebem id e não aparecem na API.
- **Localizar por id** só procura entre as pastas diretas da raiz configurada. Um id de outra raiz, um registro ilegível ou um caminho fora da raiz respondem `404`.
- Um registro `identity.json` ilegível é preservado como `identity.json.ilegivel-<instante>` e refeito; os ids dos projetos continuam nos marcadores.

## Autenticação e atores

Todo pedido da API precisa de uma credencial. O host resolve o ator a partir dela e nunca a partir do corpo ou de cabeçalhos do pedido.

| Ator | Como o host o reconhece |
| --- | --- |
| `user` | O token da página do painel num processo sem variáveis de sessão de agente. |
| `agent` | O mesmo token, quando o processo que subiu o servidor tem uma das variáveis de sessão de agente (`CLAUDECODE`, `ANTIGRAVITY_AGENT`, `CODEX_THREAD_ID`). Uma sessão de agente continua sendo agente. |
| `device` | Uma credencial extra que só a API v1 aceita, com as concessões que o host lhe deu. Não existe pareamento de dispositivos nesta fase; a opção `credentials` de `startServer` é interna e a f16 a usará. |

Regras de transporte, nesta ordem:

1. **Host** do cabeçalho precisa ser `127.0.0.1:<porta>` ou `localhost:<porta>`.
2. **Credencial** no cabeçalho `x-builderdev-token`. Sem ela, `401 unauthenticated` e nenhuma informação sobre o host.
3. **Origin.** Escrever (`POST`) exige exatamente a origem do painel. Ler aceita pedido sem `Origin` (cliente que não é navegador), mas recusa uma origem estranha.
4. **Versão** (acima), depois a rota.

Um corpo com `actor`, `role` ou qualquer campo fora do esquema é `400 invalid_request`: os comandos são estritos justamente para que ninguém declare o próprio papel.

## Política de ações

Toda entrada passa pela mesma função, `authorize(ator, ação, { projectId })`: a CLI, as rotas de escrita do painel (inclusive o lote) e a API v1. Negar é o padrão.

| Ação | Nível | Só humano | O que cobre |
| --- | --- | --- | --- |
| `project.read` | leitura | não | Listar e abrir o projeto. |
| `work.read` | leitura | não | Listar e ler tarefas e fases. |
| `attempt.preview` | leitura | não | Ver o contexto que seria enviado. |
| `attempt.read` | leitura | não | Consultar uma tentativa. |
| `attempt.start` | controle | **sim** | Enviar a tarefa ao executor (`pilot start --confirm`, `POST …/attempts`). |
| `attempt.deliver` | controle | **sim** | Registrar a entrega do piloto. |
| `task.write` | controle | não | Criar, mover, ordenar e promover tarefas. |
| `task.decide` | aprovação | **sim** | Concluir, descartar e validar tarefas, em lote ou não. |
| `project.write` | controle | não | Metas, planos e skills do projeto. |
| `plan.decide` | aprovação | **sim** | Aprovar ou rejeitar fase (`approve`, `reject`). |
| `config.write` | controle | não | Configuração do host. Nunca delegável. |

- **Escopo local implícito.** Um `user` ou `agent` sem concessões age no computador onde está: a pessoa no terminal ou no painel, o agente na própria sessão. Ações "só humano" são recusadas ao agente com a mensagem de sempre (`… é decisão do humano e foi recusado dentro de uma sessão de agente …`).
- **Concessões.** Um ator com `grants` (`{ [projectId]: 'read' | 'reply' | 'control' | 'approve' }`) só alcança o que elas listam, e só até o nível concedido. Um `device` sempre precisa de concessões.
- **Só humano vale mesmo com concessão.** Dispositivo e agente nunca decidem, nem com `approve`. A exceção do dispositivo fica para a f16.
- **Sem acesso, sem existência.** Quem não tem `project.read` num projeto recebe o mesmo `404` de um id que não existe.
- **O servidor guarda a decisão.** Os clientes só mostram controles para o que `allowedActions` lista, mas quem decide é o host a cada pedido.
- As rotas de escrita do painel não sabem o projeto antes de abrir o corpo, por isso recusam qualquer ator que tenha concessões por projeto.

## Endpoints

Todas as respostas são JSON, trazem `x-request-id` e `x-builderdev-protocol`, e passam pelo mesmo esquema que o cliente usa antes de sair do host. Uma resposta fora do contrato vira `500 internal`.

| Método e rota | Ação | Resposta |
| --- | --- | --- |
| `GET /api/v1` | autenticado | Meta: protocolo, host, capacidades, ator. |
| `GET /api/v1/projects?limit&cursor` | `project.read` | Página de projetos com `allowedActions`. |
| `GET /api/v1/projects/{p}/work?kind=task\|phase&limit&cursor` | `work.read` | Página de resumos de trabalho. |
| `GET /api/v1/projects/{p}/work/tasks/{t}` | `work.read` | Detalhe da tarefa, `revision`, delegação e tentativa. |
| `GET /api/v1/projects/{p}/work/phases/{plano}/{fase}` | `work.read` | Detalhe da fase (somente leitura). |
| `GET /api/v1/projects/{p}/work/tasks/{t}/attempt-preview` | `attempt.preview` | Contexto integral, commit de partida, destino e `confirmation`. |
| `POST /api/v1/projects/{p}/work/tasks/{t}/attempts` | `attempt.start` | `201` com a tentativa. Exige `application/json` de até 8 KiB. |
| `GET /api/v1/projects/{p}/work/tasks/{t}/attempts/{a}` | `attempt.read` | Estado atual da tentativa, com resultado e aviso filtrados. |
| `GET /api/v1/snapshot?limit&cursor` | `attempt.read` | **1.1.** Página das tentativas visíveis ao ator, com `asOf`: o cursor de eventos do mesmo instante. |
| `GET /api/v1/events?after&limit` | `attempt.read` | **1.1.** Eventos do diário depois do cursor, em ordem. |

As rotas anteriores do painel (`/api/projects`, `/api/tasks/…` e as demais) continuam como estavam e seguem a mesma política.

### Paginação

Listas devolvem `{ items, nextCursor }`. `limit` vai de 1 a 100 (padrão 50). O cursor é opaco, por chave (estável quando a lista muda entre uma página e outra) e só vale para a lista que o gerou: cursor adulterado ou de outra consulta é `400 invalid_request`. `client.pages(…)` percorre todas as páginas.

### Revisões, confirmação e idempotência

- Cada tarefa e fase tem uma `revision` (32 hex) que muda com o conteúdo. O comando pode mandar `meta.expectedRevision`; se a tarefa mudou depois que a pessoa a viu, o host responde `409 stale_revision` com `details.expectedRevision` e `details.currentRevision`, sem enviar nada.
- A **prévia** mostra exatamente o que seguirá para o executor e para o provedor, e devolve `confirmation`: um HMAC, com segredo do processo, sobre projeto, tarefa, revisão, commit, contexto e destino. O início só vale para o que foi visto; se algo mudou, `409 conflict` (`details.reason: preview_changed`) e uma nova prévia.
- Todo comando leva `meta.requestId` (rastreio de um envio) e `meta.idempotencyKey` (16 a 128 caracteres, a intenção). Repetir a mesma chave com o mesmo conteúdo devolve o mesmo resultado, com o cabeçalho `x-builderdev-replayed: true`, e **não** envia de novo. A mesma chave com outro conteúdo é `422 idempotency_mismatch`.
- Duas confirmações simultâneas para a mesma tarefa são serializadas: só uma envia. Com chaves diferentes, a segunda recebe `409 precondition_failed` (já há uma tentativa).
- Se o executor aceita sem confirmar (`timeout`, resposta inválida), a resposta é `409 attempt_indeterminate` com `details.attemptId`. O host nunca reenvia: a pessoa reconcilia (`builderdev pilot reconcile <slug>`) e consulta o estado `indeterminada`.

### Erros

```json
{ "error": { "code": "stale_revision", "message": "…", "requestId": "…", "retryable": false,
             "details": { "expectedRevision": "…", "currentRevision": "…" } } }
```

| Código | HTTP | Quando |
| --- | --- | --- |
| `invalid_request` | 400 | Corpo, parâmetro, cursor ou cabeçalho fora do contrato (`details.issues`). |
| `unauthenticated` | 401 | Credencial ausente ou inválida. |
| `forbidden` | 403 | Origem não permitida. |
| `action_not_allowed` | 403 | A política recusou (`details.action`, `details.reason`: `human_only`, `no_grant`, `insufficient_level`, `not_delegable`, `no_scope`). |
| `not_found` | 404 | Rota, projeto, tarefa, fase ou tentativa inexistente, ou sem acesso. |
| `method_not_allowed` | 405 | Método fora da rota (`Allow` lista os aceitos). |
| `conflict` / `precondition_failed` | 409 | A prévia mudou; tarefa inelegível; já há tentativa; perfil do piloto desligado (`details.reason`). |
| `stale_revision` | 409 | A tarefa mudou depois de vista. |
| `attempt_indeterminate` | 409 | Envio sem confirmação do executor. |
| `payload_too_large` | 413 | Comando acima de 8 KiB. |
| `idempotency_mismatch` | 422 | Chave repetida com outro conteúdo. |
| `cursor_expired` | 410 | **1.1.** O cursor de eventos é de outro host, está à frente do diário ou ficou fora do que a retenção manteve. Recomece pelo snapshot. |
| `protocol_incompatible` | 426 | `major` diferente ou cliente antigo demais. |
| `internal` / `unavailable` | 500 / 503 | Falha do host; só estes são `retryable`. |

A mensagem de erro, o resultado do agente e os avisos passam por um filtro de saída: caminhos do computador (a raiz, o perfil, a pasta do usuário e qualquer caminho de unidade, de rede ou de raiz Unix) viram `<local>` ou `<caminho>`, caracteres de controle saem e o tamanho é limitado. O contexto da prévia é a única exceção deliberada, porque ele é exatamente o que será enviado.

## Eventos

O envelope de evento (`eventEnvelope`): `id`, `seq` (sequência do host, sem lacunas), `at` (UTC), `type`, `scope` (host, projeto, trabalho, tentativa, sessão, interação), `version` da entidade, `correlationId` e `data` reduzido a escalares curtos (texto de conversa, resultado do agente e caminhos ficam fora; cada tipo só aceita os campos do seu catálogo). O diário durável (f3) emite `attempt.requested`, `attempt.accepted`, `attempt.state_changed`, `attempt.indeterminate`, `attempt.reconciled`, `attempt.delivered` e `attempt.imported`. `work.changed` segue reservado e a conversa ao vivo chega na f6.

## Diário, snapshot e eventos

A tentativa e o comando que a pediu são gravados no diário **antes** de qualquer efeito externo (ver [diario.md](diario.md)). Quem lê usa dois endpoints:

1. **Snapshot** (`GET /api/v1/snapshot`): as tentativas em páginas por identificador. Cada tentativa traz `state`, `version`, `session.ref` (referência opaca), `outcome`, `delivered` (a entrega é um fato separado do resultado técnico), `imported` e as datas. A resposta traz `asOf`, o cursor de eventos no instante da leitura da primeira página.
2. **Eventos** (`GET /api/v1/events?after=<cursor>`): tudo o que aconteceu depois do cursor, em ordem, com `cursor` (onde retomar) e `hasMore`.

O cursor (`e1_<host>_<seq>`) é opaco para o cliente e só vale para o host que o emitiu. Regras:

- **Aplicar eventos é idempotente.** Cada evento leva a `version` da tentativa. O cliente aplica um evento só se ele for o seguinte (`versão conhecida + 1`); repetido é ignorado e uma lacuna significa que o espelho está defasado e deve recomeçar pelo snapshot. `createMirror`/`client.sync` fazem isso.
- **A sequência pode saltar para o cliente.** `seq` é do host inteiro; os eventos de projetos aos quais o ator não tem acesso não aparecem. Sem nada visível a ler, o `cursor` devolvido é o fim do diário.
- **Cursor vencido é `410 cursor_expired`.** Acontece quando o cursor é de outro host (perfil recriado), está à frente do diário ou ficou para trás do que a retenção manteve. O cliente recomeça pelo snapshot; nada é reenviado ao executor por causa disso. Cursor malformado é `400 invalid_request`.
- **Permissões.** Ambos os endpoints exigem `attempt.read` e só mostram projetos que o ator pode ler. Quem não tem acesso a nenhum recebe páginas vazias.
- O snapshot e os eventos **nunca** mostram o identificador real da sessão do executor, caminhos do computador nem o resultado do agente.

```ts
const mirror = createMirror();
await client.sync(mirror);   // snapshot na primeira vez (ou se o cursor venceu), depois só os eventos novos
```

## Cliente portátil

`src/client/` não conhece Node, DOM, caminho local nem segredo de provedor. O transporte (HTTP em loopback hoje, outro canal autenticado depois) e o gerador de ids entram por injeção:

```ts
import { createClient } from './src/client';

const client = createClient({
  transport: { async send({ method, path, headers, body }) { /* … devolve { status, headers, body } */ } },
});
await client.meta();                        // confere versão e capacidades
const page = await client.listProjects({ limit: 20 });
const preview = await client.previewAttempt(projectId, 'minha-tarefa');
const key = client.newKey();                // guarde-a para repetir o envio depois de uma falha de rede
await client.startAttempt(projectId, 'minha-tarefa', {
  confirmation: preview.confirmation, idempotencyKey: key, expectedRevision: preview.revision,
});
```

Erros do host chegam como `ApiError` (`code`, `status`, `requestId`, `retryable`, `details`). Resposta que não cumpre o contrato, host de outro `major` e capacidade ausente chegam como `ClientError` (`invalid_response`, `incompatible_host`, `missing_capability`). `src/client/tsconfig.json` compila o cliente sem tipos de Node ou do navegador.

## Limites desta versão

- A idempotência é durável (diário SQLite) e vale por 24 horas por chave; depois a chave é esquecida, mas a regra "uma tentativa por tarefa" continua valendo.
- Os eventos são lidos por consulta (`events`), sem transmissão ao vivo. A conversa ao vivo e as perguntas chegam na f6.
- Fases são somente leitura na API. Aprovar e rejeitar continuam pela CLI e pelo painel.
- Só clones Git com diretório `.git` próprio recebem `projectId`.
- A API só inicia a tentativa de uma tarefa de agente já elegível pelo piloto (f1). Entrega e reconciliação continuam na CLI.
- Não há pareamento de dispositivos, TLS nem acesso fora do loopback. A opção `credentials` existe para a f16 e para os testes.
- A exceção que deixaria um dispositivo confirmar um início fica para a f16, com identidade e aprovação próprias.

## Validação

```powershell
npm run typecheck
npm run build
npm test -- tests/harness/contracts.test.ts
npm test -- tests/harness/journal.test.ts
```

A suíte sobe o painel em loopback com um executor simulado e cobre: o mesmo cenário pela CLI e pelo HTTP (inclusive tarefas homônimas em dois projetos), versão anterior, campo novo, cliente incompatível, ator sem acesso, revisão vencida, repetição idempotente, envio concorrente e envio indeterminado, além do empacotamento do cliente para uma plataforma neutra e da compilação sem tipos de Node.
