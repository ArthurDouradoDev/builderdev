# Setup de um projeto sem código

Vale quando o reconhecimento marca `sem código` em `## Módulos`: sem manifesto, sem fontes, no máximo README, LICENSE e `.gitignore`. A leitura do projeto não diz nada, então o `.dev/CLAUDE.md` sai das respostas do usuário. O reconhecimento (passo 3 do `/setup`) inclui as perguntas abaixo na sua pergunta única, e o passo 6 manda para cá na hora de gravar.

## Perguntas

1. O que o projeto faz, em uma ou duas linhas, e para quem.
2. A stack: linguagem e versão, framework, gerenciador de pacotes.
3. Os comandos de testes, build, lint e para rodar, mesmo que ainda não existam. Se o usuário não souber, ofereça os padrões da stack e espere a escolha.
4. As convenções que diferem do padrão: mensagens de commit, nomes de branch, estilo de código.
5. O que nunca muda em silêncio (URLs, rótulos de navegação, nomes de campos de formulário, marca) e as restrições do ambiente: sistema operacional, deploy, dependências vetadas.

Espere as respostas antes de gravar.

## Preencha o template

Use só o que o usuário respondeu, registrado no inventário, com os mesmos critérios do passo 6: cada linha precisa evitar um erro do Claude. Um comando que o usuário não confirmou fica de fora e vira pendente no passo 7. "Contexto do projeto" pode sair curto; um arquivo curto é o resultado esperado aqui.

O setup só prepara o `.dev/` e o `CLAUDE.md`: código, manifesto e estrutura de pastas ficam para a primeira fase do `/plan`. Diga isso no relatório do passo 11 e volte ao passo 6, na gravação do `.dev/CLAUDE.md`.
