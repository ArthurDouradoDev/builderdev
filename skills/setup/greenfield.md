# Setup de um projeto sem código

Vale quando o reconhecimento marca `sem código` em `## Módulos`: sem manifesto, sem fontes, no máximo README, LICENSE e `.gitignore`. A leitura do projeto não diz o que ele é, então essa resposta vem do usuário; o resto é recomendação sua. O reconhecimento (passo 3 do `/setup`) faz a parada abaixo, e o passo 6 manda para cá na hora de gravar.

## A parada

**Parada (negocio):** pergunte numa mensagem só o que o projeto faz, em uma ou duas linhas, e para quem; se já houver uma ideia de stack, peça que o usuário a diga junto. Espere a resposta e registre-a no inventário.

## Recomende o resto

Com a resposta, decida e grave em `## Premissas` do inventário, cada item com o motivo:

1. a stack: linguagem e versão, framework e gerenciador de pacotes, pela que o usuário citou ou pela mais comum para esse tipo de projeto;
2. os comandos de testes, build, lint e para rodar: os padrões da stack escolhida, mesmo que ainda não existam;
3. as convenções: commits no padrão `tipo: texto curto` e branches `feat/<assunto>`, salvo indicação na resposta;
4. as restrições de ambiente que a resposta deixar claras (sistema operacional, deploy).

## Preencha o template

Use a resposta e as premissas, com os mesmos critérios do passo 6: cada linha precisa evitar um erro do Claude. Os comandos recomendados entram também em `## Premissas` do relatório, para o usuário trocar o que não quiser. "Contexto do projeto" pode sair curto; um arquivo curto é o resultado esperado aqui.

O setup só prepara o `.dev/` e o `CLAUDE.md`: código, manifesto e estrutura de pastas ficam para a primeira fase do `/plan`. Diga isso no relatório do passo 11 e volte ao passo 6, na gravação do `.dev/CLAUDE.md`.
