# BuilderDev

BuilderDev organiza planos por fases, tarefas e memória em arquivos do projeto e oferece uma Torre de Controle local para acompanhar projetos.

## Instalação e Torre no Windows

Execute `BuilderDev-Setup-0.4.0.exe` e escolha a pasta de instalação. O instalador NSIS instala para o usuário atual, sem administrador. O aplicativo e o atalho BuilderDev no menu Iniciar abrem a Torre; na primeira abertura, escolha a pasta que contém os projetos. Em Configurações é possível alterar a pasta, tema, limites de WIP, editor e terminal.

O executável ainda não tem assinatura de código. O Windows SmartScreen pode mostrar um aviso para instaladores desconhecidos; confira a origem do arquivo antes de optar por executá-lo.

## CLI

Requer Node.js 20 ou posterior. Neste checkout execute `npm ci` e `npm run build`; use `node dist/cli.js --help` para ver todas as opções. Exemplos:

```powershell
node dist/cli.js init
node dist/cli.js lint
node dist/cli.js status
node dist/cli.js task add "Revisar documentação"
node dist/cli.js task list
node dist/cli.js dashboard --root "C:\Projetos" --port 0
```

Os arquivos em `.dev/tasks/`, `.dev/plans/` e `.dev/builderdev.json` são a fonte da verdade. Status de fases é derivado dos commits. Aprovação de fases e conclusão ou descarte de tarefas são ações humanas.

## Segurança e Fase 2

A Torre mantém um servidor local em `127.0.0.1`, valida Host e Origin e exige token por execução para POSTs. O Electron usa isolamento de contexto, sandbox e ponte restrita; valores de ambiente dos MCPs são redigidos. Não exponha o servidor local a redes externas. A delegação ativa, runners ACP, servidor MCP local, atualizações automáticas e assinatura do instalador pertencem a trabalho futuro; os controles correspondentes permanecem desabilitados.

## Desenvolvimento e verificação

```powershell
npm run typecheck
npm run build
npx vitest run --maxWorkers=2
npx vitest run tests/e2e --maxWorkers=1
node dist/cli.js lint
npm run desktop:dist
```

Os testes Electron exigem Windows com sessão gráfica disponível. Antes de distribuir, instale como usuário padrão e confira manualmente o atalho do menu Iniciar, a abertura da Torre, a escolha de uma pasta de projetos, o teclado e os dois temas. `BUILDERDEV_CONFIG_DIR` permite isolar a configuração durante testes. O artefato de instalação é gerado em `release/` e não deve ser versionado.
