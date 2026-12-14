@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "lab="

if "%~1"=="/?" goto :ajuda
if /i "%~1"=="--help" goto :ajuda
if not "%~2"=="" goto :uso_invalido
if not "%~1"=="" if /i not "%~1"=="laboratorio" goto :uso_invalido

where.exe node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js nao encontrado no PATH. Instale Node.js 20 ou superior. 1>&2
    exit /b 1
)
where.exe npm.cmd >nul 2>&1
if errorlevel 1 (
    echo npm.cmd nao encontrado no PATH. Verifique a instalacao do Node.js. 1>&2
    exit /b 1
)
where.exe git.exe >nul 2>&1
if errorlevel 1 (
    echo Git nao encontrado no PATH. Instale o Git para Windows. 1>&2
    exit /b 1
)

pushd "%~dp0.." || exit /b 1
set "etapa=dependencias"
if not exist "node_modules\.bin\vitest.cmd" (
    echo Dependencias ausentes. Rode npm ci na raiz do repositorio. 1>&2
    goto :falha
)
if /i "%~1"=="laboratorio" goto :laboratorio

set "etapa=typecheck"
echo [1/3] Verificando tipos...
call npm.cmd run typecheck
if errorlevel 1 goto :falha

set "etapa=build"
echo [2/3] Gerando dist...
call npm.cmd run build
if errorlevel 1 goto :falha

set "etapa=testes do piloto"
echo [3/3] Executando os testes com T3 simulado...
call npm.cmd test -- tests/harness/pilot.test.ts
if errorlevel 1 goto :falha

echo.
echo Validacao automatizada da F1 passou.
echo Para preparar o ensaio com T3 real, rode validar-f1.bat laboratorio.
popd
exit /b 0

:laboratorio
set "etapa=build"
call npm.cmd run build
if errorlevel 1 goto :falha
set "builder=%CD%\dist\cli.js"

set "etapa=criacao do laboratorio"
set "lab=%TEMP%\builderdev-f1-%RANDOM%-%RANDOM%"
mkdir "%lab%" || goto :falha
set "origem=%lab%\origem"
set "clone=%lab%\clone de teste"
mkdir "%origem%\.dev" || goto :falha
mkdir "%lab%\estado t3" || goto :falha
mkdir "%lab%\estado builderdev" || goto :falha

set "etapa=criacao da tarefa sintetica"
git init -q --template= "%origem%" || goto :falha
pushd "%origem%" || goto :falha
node "%builder%" task add "Criar ola.txt" --status pronto --owner agente --body "Crie apenas ola.txt com a linha Ola, piloto. Confira o conteudo e reporte o resultado."
set "tarefa_exit=%ERRORLEVEL%"
popd
if not "%tarefa_exit%"=="0" goto :falha
git -C "%origem%" add -- .dev || goto :falha
git -C "%origem%" -c user.name=Piloto -c user.email=piloto@example.invalid -c commit.gpgSign=false -c core.hooksPath=.git/no-hooks commit -qm "Tarefa sintetica do piloto" || goto :falha

set "etapa=criacao do clone de teste"
git clone --local --no-hardlinks -q "%origem%" "%clone%" || goto :falha

echo.
echo Laboratorio preparado em "%lab%"
echo Clone limpo: "%clone%"
echo Perfil T3: "%lab%\estado t3"
echo Perfil BuilderDev: "%lab%\estado builderdev"
echo CLI: "%builder%"
echo Tarefa: criar-ola-txt
echo.
echo Continue na secao Ensaio no Windows com T3 real de "%CD%\docs\harness\piloto.md".
popd
exit /b 0

:falha
echo. 1>&2
echo Validacao interrompida na etapa "%etapa%". Confira a saida acima. 1>&2
if defined lab echo Diretorio do laboratorio: "%lab%" 1>&2
popd
exit /b 1

:uso_invalido
echo Opcao invalida. Use /? para ver os modos. 1>&2
exit /b 2

:ajuda
echo validar-f1.bat               Verifica tipos, build e testes simulados.
echo validar-f1.bat laboratorio   Prepara um clone e perfis para o ensaio com T3 real.
exit /b 0
