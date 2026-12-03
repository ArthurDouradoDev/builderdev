# BuilderDev — referência compartilhada do time (CTO · Engenheiro · QA)

Raiz dos projetos: `C:\Users\awx1530897\Desktop\Projetos`. Cada subpasta com `.dev/` é um projeto BuilderDev.
Antes de agir num projeto, **entre na pasta dele** (o `.dev/CLAUDE.md` e os hooks valem lá dentro).

## Estado provisório (até o MCP `builderdev` existir)

O MCP de tarefas (`builderdev mcp --role …`) e a CLI `builderdev task` ainda não foram construídos.
Até lá, o quadro é feito à mão em `.dev/tasks/<slug>.md`, **seguindo exatamente o schema abaixo**.
Quando o MCP chegar, troque a edição manual pelas ferramentas equivalentes:
`task_list/next/get/create/update/claim/note/block/submit/review`.

## CLI disponível hoje (`builderdev`, rode dentro do projeto)

| Comando | Para quê |
|---|---|
| `builderdev report` | estado do projeto: planos, previsão, alertas, próximo passo |
| `builderdev status [plano]` | status das fases derivado do git, com previsão |
| `builderdev brief [plano/fase]` | bloco da fase com contexto e portões |
| `builderdev recall <termos>` | memória e erros já registrados |
| `builderdev skills` | skills instaladas |
| `builderdev lint` | valida planos, memória e `.dev/CLAUDE.md` |
| `builderdev dashboard --root <raiz>` | painel (uso humano) |

`builderdev approve` / `reject` são **exclusivos do humano**. Nenhum agente roda.

## Card (`.dev/tasks/<slug>.md`)

```yaml
---
id: <slug>
title: <título curto>
status: pronto        # ideia | pronto | em-andamento | em-revisao | aguardando-validacao | concluida | descartada
owner: agente         # humano | agente
assignee: engenheiro  # cto | engenheiro | qa | humano
size: M               # P | M | G  (G ⇒ promover a plano em .dev/plans/)
urgency: alta         # alta | baixa
importance: alta      # alta | baixa
due: null             # opcional, meta (não estimativa)
parent: null
files: []             # o que pode mudar
acceptance: []        # 2–6 critérios verificáveis
verify: []            # comandos que provam os critérios
gates: []             # seguranca | performance | design | ux
skills: []
attempts: 0           # reprovações do QA
agent: null           # quem pegou
branch: null          # task/<slug>
plan: null
module: null
created: AAAA-MM-DD
---
## Contexto
## Fora do escopo
## Premissas
## Notas          (log datado, só acréscimo: "- 2026-12-03 engenheiro: …")
## Revisão QA     (último veredito + achados)
```

## Transições (quem pode)

| De → para | Quem |
|---|---|
| ideia → pronto | CTO |
| pronto → em-andamento | Engenheiro (pega o card: grava `agent`, `branch`) |
| em-andamento → em-revisao | Engenheiro (após commit com trailer `Task: <slug>`) |
| em-revisao → pronto | QA reprova (`attempts + 1`; na 3ª, `assignee: cto`) |
| em-revisao → aguardando-validacao | QA aprova |
| aguardando-validacao → concluida / descartada | **só o humano** |

## Regras comuns

- **Autonomia com parada declarada:** derive dos arquivos; infira e registre em `## Premissas`;
  pergunte só com `**Parada (irreversivel|negocio|gosto|contradicao):**`.
- Commits de agente: `<tipo>: <msg curta>` + linha `Task: <slug>`. Sem push, sem merge.
- Mensagens entre agentes levam **só o slug e o projeto** ("revisar betterdev/filtro-custo").
  O conteúdo está no card.
- Nada de estado só na conversa: decisão vai para o card, o plano ou `.dev/memory` (via skill wrap).
