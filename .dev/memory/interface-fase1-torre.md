---
track: conhecimento
type: decisao
module: dashboard
summary: Telas da Fase 1 decididas e aplicadas em prototype/torre (casca com trilho e rodapé de agentes, Agora A, Quadro A2 com 3 visões, Agentes B, Capacidades G+H)
tags: [design, interface, quadro, agentes, capacidades]
applies_when: [Ao implementar as telas da Fase 1 no painel real, Ao propor nova variação de Agora/Quadro/Agentes/Capacidades, Ao mexer nas regras de movimento de tarefas]
created: 2026-12-03
---

# Interface da Fase 1: escolhas aplicadas na torre

Exploradas em três rodadas e aplicadas em `prototype/torre/` em 03/12. O detalhe está em `prototype/DECISOES-FASE1.md` e o resumo em `prototype/DESIGN.md` §8. As explorações foram apagadas.

## O que foi escolhido

- **Casca:** trilho de 64px (`[`), rodapé com os agentes rodando e nenhum item "Para você" no menu.
- **Agora:** variante A.
- **Agentes:** variante B (caixa de sessões), com os custos numa subpágina.
- **Quadro:** variante A2, com a faixa "Aguardando você" e as visões KanBan, Eisenhower e Lista.
- **Capacidades:** variante G, com os papéis da H e a aba Por projeto.

## Regras que não são óbvias

- Só o humano conclui o que um agente entregou. Nada entra em "Aguardando validação" arrastando, e só se sai dele por Conferir ou Rejeitar.
- `pronto` aparece como **"A fazer"**, e não como "Pronto p/ começar".
- O tipo de skill fica gravado no índice do BuilderDev, nunca no `SKILL.md`, porque o arquivo pode vir de um plugin.

## Descartadas, para não serem propostas de novo

- **H**, com tipos como pastas.
- **I**, com prateleiras de arrastar.
- Um item "Para você" no menu.
