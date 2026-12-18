# Diário durável do harness

O diário guarda, no computador do usuário, cada tentativa de delegar uma tarefa a um executor, o comando que a pediu e a história do que aconteceu com ela. Ele existe para que fechar o aplicativo, perder a rede ou cair no meio de um envio **não** repita trabalho nem faça uma tentativa desaparecer.

O código fica em `src/harness/store/` (armazenamento), `src/harness/events.ts` (estados, eventos e cursor, sem Node) e `src/harness/pilot.ts` (o piloto que o usa). A leitura pelo protocolo está em [protocolo-v1.md](protocolo-v1.md).

## O que o diário promete e o que não promete

- **Intenção antes do efeito.** O comando, a tentativa e o primeiro evento são gravados numa única transação antes de qualquer chamada ao executor. Se o processo cair depois disso, a intenção está lá.
- **Nunca reenvia sozinho.** Nenhuma função do diário chama um executor. Um envio que ficou sem confirmação vira `indeterminada` e assim permanece até a pessoa reconciliar (`builderdev pilot reconcile <tarefa>`). Repetir o comando com a mesma chave devolve a mesma tentativa incerta.
- **Sem promessa de "exatamente uma vez" no provedor.** O diário não controla o que o provedor fez com um pedido cuja resposta se perdeu. Ele garante o que está ao seu alcance: uma única tentativa ativa por trabalho e nenhum reenvio automático de um comando ambíguo.
- **Estado e evento mudam juntos.** Cada mudança grava a nova versão da tentativa e o evento correspondente na mesma transação. A sequência (`seq`) é do host e cresce sem lacunas.
- **Só o que é seguro entra.** Eventos carregam estados, booleanos, códigos curtos e contagens. Resultado do agente, texto de conversa, caminhos, comandos, credenciais e os identificadores reais do executor ficam fora dos eventos. O resultado técnico é guardado só como impressão digital (SHA-256) e tamanho. Segredos nunca entram no diário.

## Onde fica

```text
<perfil do BuilderDev>/harness/journal.sqlite        (+ journal.sqlite-wal e -shm enquanto aberto)
<perfil do BuilderDev>/harness/journal.sqlite.backup-v<versão>-<instante>   (cópias antes de migrar)
<perfil do BuilderDev>/harness/identity.json         (identidade do host e dos projetos)
```

O perfil é `BUILDERDEV_CONFIG_DIR`, a pasta de dados do aplicativo ou `~/.builderdev`, nessa ordem. Há **um diário por usuário e host**: o `hostId` fica gravado dentro dele e um diário só abre para o host que o criou. A pasta é criada com permissão `0700` e o arquivo com `0600` onde o sistema respeita (no Windows vale a ACL do perfil do usuário).

> Mantenha o perfil em disco local. O SQLite em modo WAL não é seguro em pasta de rede ou sincronizada por nuvem; copiar o arquivo com o aplicativo aberto pode levar um instantâneo incoerente (use as cópias do próprio diário, abaixo).

## Armazenamento

O diário usa o SQLite embutido (`node:sqlite`), o mesmo que vem no Node 24 e no Electron do aplicativo. Não há módulo nativo para compilar nem dependência nova. Os testes abrem o mesmo pacote no Node e no Electron do BuilderDev.

- Requer **Node 24 ou o Electron do aplicativo**. A CLI e os hooks continuam funcionando sem o SQLite em um Node mais antigo (o campo `engines` segue em `>=20`); só os comandos que usam o diário respondem `unsupported_runtime`.
- Ajustes de durabilidade na abertura: `journal_mode=WAL`, `synchronous=FULL` (a intenção gravada sobrevive a queda de energia, não só do processo), `foreign_keys=ON`, `trusted_schema=OFF` e espera de até 5 s por outro processo (`busy_timeout`).
- O diário abre, usa e fecha a cada operação. Não há conexão presa entre chamadas.

### Tabelas

| Tabela | Conteúdo |
| --- | --- |
| `meta` | Identificador do host, instante de criação e `compacted_through` (até onde a retenção já removeu eventos). |
| `attempts` | Uma linha por tentativa: trabalho, estado, versão, sessão do executor, prazo do envio, resultado técnico e entrega (campos distintos). Índice único parcial: **uma tentativa ativa por trabalho**. |
| `commands` | Chave idempotente (hash do ator, projeto, tipo e chave), impressão digital do conteúdo, `pending`/`accepted`/`indeterminate`. |
| `events` | O diário em si: `seq`, instante UTC, tipo, escopo, versão da entidade, correlação e `data` reduzido. |

### Estados da tentativa

`fila` · `iniciando` · `executando` · `aguardando-entrada` · `cancelamento-solicitado` · `encerrada` · `falha` · `cancelada` · `indeterminada`.

`encerrada`, `falha` e `cancelada` são definitivos. **Resultado técnico** (`encerrada`, `falha`, `cancelada`) e **entrega** são campos separados: encerrar não entrega, e entregar não altera o resultado. A entrega só vale para uma tentativa `encerrada` e é registrada uma única vez.

## Migrações

O esquema tem versão (`PRAGMA user_version`). Ao abrir:

1. **Confere** o arquivo sem alterar nada: uma versão mais nova que a do executável é recusada (`newer_schema`), e um banco que não é um diário do BuilderDev é recusado (`foreign_database`), sem mexer no arquivo.
2. **Copia** o banco antes de migrar, se ele já tiver dados: `journal.sqlite.backup-v<versão anterior>-<instante>` (instante em UTC, com `-` no lugar de `:` e `.`). A cópia é feita com `VACUUM INTO` e é um diário íntegro, consistente mesmo com o WAL. Ficam as **três** cópias mais recentes.
3. **Migra** cada versão numa transação própria que só avança `user_version` ao final. Uma falha ou queda no meio deixa o banco inteiro na versão anterior (`migration_failed`, com o nome da cópia na mensagem).

Um banco migrado **não volta atrás** por trocar o executável por um mais antigo: restaure uma cópia.

## Recuperação

A abertura sempre faz duas coisas: marca como `indeterminada` toda tentativa que ficou em `iniciando` além do prazo do envio (2 minutos) e aplica a retenção. Quem abre o diário depois de uma queda encontra tudo coerente.

| O que aconteceu | O que o diário mostra | O que fazer |
| --- | --- | --- |
| Caiu antes de gravar a intenção | Nada. O comando nunca existiu. | Repetir o comando. |
| Caiu depois da intenção e antes de enviar | `indeterminada`, sem sessão | Reconciliar: se não há sessão no executor, a tentativa fica registrada como incerta e a tarefa continua bloqueada até a pessoa decidir. |
| Caiu depois de enviar e antes de gravar a sessão | `indeterminada`, sem sessão (o identificador se perdeu) | `builderdev pilot reconcile <tarefa>` procura no executor e vincula a **única** sessão correspondente. Nenhum novo envio. |
| Caiu depois de gravar a sessão | `executando` com a sessão | Nada: o estado seguinte vem da observação do executor. |
| O servidor foi reiniciado | A mesma chave idempotente devolve a mesma resposta (`x-builderdev-replayed: true`), inclusive `attempt_indeterminate`. | Nada. |

Comandos repetidos valem por 24 horas; depois disso a chave é esquecida, mas a tentativa e seus eventos seguem no diário.

### Quando o diário não abre

| Código | Significa | Faça |
| --- | --- | --- |
| `busy` | Outro processo está escrevendo há mais de 5 s | Tentar de novo; verificar se há outro BuilderDev preso. |
| `corrupt` | O arquivo não é um banco legível | **Preserve o arquivo.** Restaure a cópia mais recente (abaixo). |
| `newer_schema` | O diário foi gravado por uma versão mais nova do BuilderDev | Atualize o BuilderDev. Não apague o arquivo. |
| `foreign_database` | O arquivo existe, mas não é um diário nosso | Preserve-o; mova-o para outro lugar se quiser começar um novo. |
| `host_mismatch` | O diário pertence a outro host | Veja abaixo. |
| `migration_failed` | A migração foi desfeita; o banco segue na versão anterior | Envie a mensagem do erro; a cópia citada nela está íntegra. |
| `unsupported_runtime` | O Node em uso não tem `node:sqlite` | Usar o aplicativo (Electron) ou o Node 24. |
| `legacy_unreadable` | Um registro do piloto antigo está ilegível | Preserve o perfil e confira a sessão no executor; a tarefa continua bloqueada de propósito. |

**Restaurar uma cópia.** Com o aplicativo e o painel fechados:

```powershell
$h = Join-Path $env:BUILDERDEV_CONFIG_DIR 'harness'   # sem a variável, use a pasta de dados do aplicativo ou ~\.builderdev\harness
Get-ChildItem $h -Filter 'journal.sqlite*'            # veja as cópias disponíveis
Move-Item "$h\journal.sqlite" "$h\journal.sqlite.corrompido" -Force
Remove-Item "$h\journal.sqlite-wal", "$h\journal.sqlite-shm" -ErrorAction SilentlyContinue
Copy-Item "$h\journal.sqlite.backup-v1-<instante>" "$h\journal.sqlite"
```

Ao abrir, uma cópia de versão anterior é migrada de novo (e gera sua própria cópia). Eventos gravados depois da cópia se perdem; as tentativas desse período podem estar no executor e aparecem ao reconciliar.

**`host_mismatch`.** O `hostId` mora em `harness/identity.json`. Se esse arquivo foi apagado ou ficou ilegível, o host cria uma identidade nova (o ilegível é preservado como `identity.json.ilegivel-<instante>`), e o diário recusa abrir com ela: uma tentativa ou um cursor de outro host nunca deve ser confundido com os deste. Restaure o `identity.json` original (ou o arquivo `.ilegivel-…`, se o conteúdo ainda for válido). Se o perfil foi copiado de outro computador, comece com um perfil novo. O diário **não é alterado** na recusa.

## Retenção

O diário mantém tentativas para sempre e limita só os **eventos**: vale o que vencer primeiro, no máximo de eventos ou de dias. Padrão: 10 000 eventos e 90 dias. Para mudar, edite `config.json` do perfil:

```json
{ "journalRetention": { "maxEvents": 20000, "maxDays": 180 } }
```

Limites aceitos: `maxEvents` de 500 a 1 000 000 e `maxDays` de 1 a 3650. Valor fora dos limites ou de outro tipo é ignorado e o padrão do campo vale. Não há tela para isso nesta fase. A retenção roda na abertura e registra até onde removeu (`compacted_through`); eventos novos continuam a sequência sem reutilizar números.

## Leitura e recuperação de clientes

Um cliente se mantém em dia com o **snapshot** das tentativas e o **cursor** de eventos (`GET /api/v1/snapshot`, `GET /api/v1/events`). O snapshot traz `asOf`, o cursor de eventos do mesmo instante, lido na mesma transação. Depois o cliente lê os eventos a partir dele. Se o cursor ficou fora do que o diário retém (a retenção removeu eventos), é de outro host ou está à frente do diário, a resposta é `410 cursor_expired` e o cliente recomeça pelo snapshot (`client.sync` faz isso sozinho). Detalhes em [protocolo-v1.md](protocolo-v1.md#diário-snapshot-e-eventos).

## Registros do piloto da f1

O piloto da f1 guardava a tentativa em arquivos JSON (`harness-pilot/<clone>/<tarefa>/{intent,session,delivery}.json`). Na primeira abertura o diário **importa cada registro uma única vez** (evento `attempt.imported`), com sessão (`executando`) ou sem ela (`indeterminada`: o envio é tratado como incerto, nunca como livre). Os arquivos antigos **não são apagados**. Um registro ilegível interrompe a importação (`legacy_unreadable`) em vez de liberar a tarefa para um segundo envio.

## Verificar

```powershell
npm run typecheck
npm run build
npm test -- tests/harness/journal.test.ts
```

O teste reproduz as quedas (processos que se matam depois de gravar a intenção, depois de enviar e depois de vincular), a corrida de seis processos pelo mesmo trabalho, a migração interrompida, o cursor vencido, a importação do piloto, a reabertura com o mesmo snapshot e um orçamento de desempenho. A conferência `journal.verify()` repete o diário inteiro e exige o mesmo estado guardado.
