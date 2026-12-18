# Piloto de tarefa com T3 Code

O piloto da F1 está desligado por padrão. Ele envia uma tarefa leve para uma sessão de um T3 local e permite registrar uma entrega em `aguardando-validacao`. A conferência continua no Quadro. Use um clone sintético, sem segredos ou acesso a projetos de trabalho.

## Validação automatizada

No Windows, rode o script abaixo no terminal, a partir da raiz do repositório.

```powershell
.\scripts\validar-f1.bat
```

O script informa a etapa que falhou e retorna um código de saída diferente de zero. Em outros sistemas, rode os mesmos comandos pelo npm.

```powershell
npm run typecheck
npm run build
npm test -- tests/harness/pilot.test.ts
```

A suíte cria clones e perfis temporários. O executor simulado roda em um processo real e verifica argumentos, stdin, filtragem de ambiente e o uso de executável em caminho com espaços. Os cenários incluem envio concorrente, resposta inválida, perda da resposta depois do aceite, recusa em sessão de agente, pergunta e falha. O teste de sucesso comprova uma sessão, registro explícito de evidência e tarefa ainda aberta para conferência.

## Ensaio no Windows com T3 real

Use o executável nativo da [release v0.1.16](https://github.com/pingdotgg/t3code/releases/tag/v0.1.16) em uma conta de teste ou VM. Crie diretórios novos para o perfil BuilderDev e para os dados do T3. Use um provedor de teste escolhido e autorizado por você, com permissões supervisionadas. O perfil separado isola o estado do T3. Os processos e ferramentas do provedor ainda executam com as permissões da conta local. Revise também as contas e a configuração herdada pelo próprio servidor T3 antes de iniciá-lo.

No checkout do BuilderDev, gere o clone limpo, a tarefa sintética e os diretórios de perfil com o script. Substitua `$lab` pelo caminho informado na saída e `$t3` pelo executável instalado.

```powershell
.\scripts\validar-f1.bat laboratorio
$builder = (Resolve-Path .\dist\cli.js).Path
$lab = 'C:\caminho\informado\pelo\script'
$clone = Join-Path $lab 'clone de teste'
$t3Base = Join-Path $lab 'estado t3'
$env:BUILDERDEV_CONFIG_DIR = Join-Path $lab 'estado builderdev'
$t3 = 'C:\Ferramentas\T3 Code\t3.exe'
```

Inicie o servidor em outro terminal, usando o mesmo executável e diretório de dados. Abra a interface pelo endereço de pareamento local fornecido no terminal. Desative conexões remotas e registre somente o clone descartável.

```powershell
# Use os valores de $t3 e $t3Base do primeiro terminal.
& $t3 serve --host 127.0.0.1 --base-dir $t3Base
```

Cadastre o caminho exato do clone. Copie o ID da mensagem `Added project <id> ... at <caminho>` e confira o caminho informado. Use o provedor e o modelo disponíveis na interface desse perfil. Evite projetos ancestrais, pastas rastreadas fora do clone e worktrees. [Referência da CLI do T3](https://github.com/pingdotgg/t3code/blob/v0.1.16/docs/user/cli.md).

```powershell
& $t3 project add $clone --base-dir $t3Base

@{
  enabled = $true
  project = $clone
  executable = $t3
  t3BaseDir = $t3Base
  projectId = '<id informado por project add>'
  provider = '<id da instância do provedor>'
  model = '<slug do modelo>'
} | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $env:BUILDERDEV_CONFIG_DIR 'harness-pilot.json')

Set-Location $clone
node $builder pilot start criar-ola-txt
node $builder pilot start criar-ola-txt --confirm
node $builder pilot status criar-ola-txt
```

Na prévia, confira destino, provedor e contexto. Digite `ENVIAR` apenas depois dessa revisão. Procure **BuilderDev piloto <id da tentativa>** no T3. Pela CLI do T3, use `thread show <id da sessão> --base-dir <diretório>`. Se houver uma pergunta, leia e responda no T3. A consulta do BuilderDev acompanha a interação original e informa divergência caso a sessão já contenha outra execução.

Quando aparecer `encerrada`, abra o diff no T3, confira que o arquivo foi criado no clone e leia seu conteúdo. Registre a entrega com os resultados que você observou.

```powershell
git status --short
Get-Content .\ola.txt
node $builder pilot deliver criar-ola-txt --summary 'Criou ola.txt conforme o pedido' --evidence 'Get-Content .\ola.txt exibiu Ola, piloto. O diff do T3 mostrou somente a alteração esperada.'
node $builder task list --status aguardando-validacao
```

Confira no Quadro que a tarefa aparece em **Aguardando validação**, com resumo e evidência no corpo. Registre a decisão humana no próprio Quadro. Encerre o servidor depois do teste e desabilite o perfil com `enabled: false`.

## Reconciliação

Se o envio perder a resposta, rode `builderdev pilot status <slug>` e procure pelo título indicado no mesmo perfil T3. Use `builderdev pilot reconcile <slug>` para recuperar o vínculo. A CLI exige um único título correspondente, o projeto configurado e a mensagem original da primeira execução. Se esses dados estiverem ausentes ou divergirem, confira manualmente a sessão e preserve o perfil para investigação. Reexecutar `pilot start` para a mesma tarefa e clone permanece bloqueado. O timeout encerra a CLI local, enquanto o turno aceito pode seguir no servidor.

Desde a F3, a tentativa fica no diário durável (`harness/journal.sqlite` dentro do perfil; veja [diario.md](diario.md)): a intenção é gravada **antes** do envio, o vínculo da sessão e a entrega têm campos próprios, e um envio sem confirmação aparece como `indeterminada` mesmo depois de fechar e reabrir o aplicativo. Os registros da F1 em `harness-pilot/` são importados uma única vez e **permanecem no disco**; não os apague até conferir `builderdev pilot status <slug>`. Um registro ilegível bloqueia a tarefa em vez de liberá-la. A prévia e a resposta aparecem no terminal. O Markdown da tarefa guarda o resumo e a evidência informados pela pessoa. Use o mesmo perfil e caminho do clone até reconciliar a tentativa.

## Matriz de homologação

Em 14/12/2026, o T3 Code v0.1.16 executou a tarefa `criar-ola-txt` com Antigravity e o modelo `gemini-4-hydrogen` no Windows. O ensaio usou um servidor em loopback, perfis separados e um clone descartável. Uma única sessão terminou e criou `ola.txt` com o conteúdo esperado.

O ID da execução retornado pelo T3 continha `%3A`. A versão inicial do adaptador recusou esse formato e deixou o envio indeterminado. Após a correção, a consulta ao T3 recuperou o vínculo e a resposta encerrada da sessão original. O registro local da entrega da tarefa e o aceite da fase exigem ação humana.

| Verificação | Automação isolada | Resultado no T3 real |
| --- | --- | --- |
| Versão e comandos | `--version`, `thread start ... - --json`, `thread list` e `thread show` | CLI e servidor v0.1.16. IDs da sessão e da execução conferidos |
| Isolamento | Clone limpo, perfil explícito, caminho do executável com espaços e escuta em loopback | Servidor em loopback e `ola.txt` no clone descartável |
| Pergunta | Estado `aguardando-entrada` e entrega recusada | A tarefa de teste terminou sem pedir entrada |
| Erro e retorno | Falha do provedor, JSON inválido, timeout após aceite e reconciliação sem novo envio | A consulta do adaptador corrigido recuperou a sessão após a recusa inicial do ID. Falha do provedor e timeout foram exercitados em simulação |
| Entrega | Evidência registrada pelo núcleo e conclusão recusada para agente | Alteração e resposta conferidas. Registro no núcleo e aceite humano pendentes neste ensaio |

Registre a versão da CLI e do servidor, provedor/modelo, ambiente, resultado de cada linha e lacunas, com evidências sanitizadas. Mantenha a execução restrita ao ensaio descartável até concluir essa matriz. Caso o T3 aponte para outro projeto ou escape do ambiente de teste, desabilite o perfil e trate a rota como incompatível. Reaproveite o contrato do piloto no adaptador ACP antes de habilitar execução nesse cenário.
