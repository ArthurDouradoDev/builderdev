# DESIGN.md — BuilderDev (Identidade Visual & Sistema de Decisão)

## 1. Design Read

> Estou lendo isto como uma **bancada tática de decisão, planejamento derivado do git e supervisão de IA** para desenvolvedores operando múltiplos repositórios locais, com linguagem **técnica, sóbria e de alta precisão** (*Precision Technical Editorial*), priorizando escaneabilidade imediata, separação nítida entre leitura e julgamento humano, e zero ruído decorativo.

---

## 2. Três Dials

| Dial | Valor | Tradução no layout |
|---|---|---|
| **Variância de layout** | `4 / 10` | Grade racional e previsível: cockpit em 2 zonas no topo, matriz tabular na carteira, grafo em largura total + split 2 colunas no plano. |
| **Densidade visual** | `7 / 10` | Alta densidade útil (métricas, ritmo, previsão e status visíveis sem hover), compensada por hairlines de `1px`, tipografia calibrada e agrupamento de ruído. |
| **Intensidade de movimento** | `3 / 10` | Transições discretas de estado (`110ms` hover, `180ms` abertura de gaveta/popover) com `cubic-bezier(0.2, 0, 0, 1)`; zero loops infinitos ou animações decorativas. |

---

## 3. Reference Lock

- **Direção primária:** Instrumentação técnica editorial (linhas finas de `1px`, neutros quentes de papel técnico/grafite, hierarquia tipográfica clara com `IBM Plex Sans` + `IBM Plex Mono`).
- **Traços obrigatórios que devem sobreviver em toda tela:**
  1. **Assinatura da Barra Segmentada de Fases:** presente nos projetos, na lista de planos e na própria logomarca geométrica do BuilderDev.
  2. **Separação estrita entre CTA sólido (`--ink`) e cor de status:** botões de decisão final usam tinta sólida; status usa cor semântica apenas em badges, segmentos e filetes.
  3. **Hierarquia por papel (Humana × IA × Risco):** checkpoints humanos usam **Ouro-Sinal**; execução ativa da IA usa **Teal Técnico**; bloqueios estruturais de dependência usam **Grafite Hachurado neutro** (sem alarme falso).
  4. **Superfícies planas por hairline (sem carditis):** evitar caixas arredondadas dentro de caixas com sombra; usar divisórias de `1px` (`--line`) e contraste sutil entre `--bg` e `--surface`.
- **Explicitamente rejeitado:** azul padrão Tailwind (`#2563eb`), roxo/índigo sem motivo de marca (`#7c3aed`), dot-grid genérico de canvas, KPI cards repetindo filtros, glifos Unicode de sistema (`▲ ● ◐ ✓ ✕`), prefixo `"Atenção:"` redundante e texto acima de `72ch`.

---

## 4. Paleta Semântica (Nome Descritivo + Hex + Papel)

### Modo Claro — *Papel Técnico* (padrão editorial de alta clareza)

| Token | Nome | Hex | Papel obrigatório |
|---|---|---|---|
| `--bg` | Papel Linho Técnico | `#F6F5F1` | Fundo global da bancada. |
| `--surface` | Folha Branca | `#FFFFFF` | Superfície de matriz, painéis de decisão, nós do grafo e popovers. |
| `--surface-subtle` | Pedra Suave | `#ECEAE3` | Faixa do grafo, blocos de código, abas inativas e chips neutros. |
| `--surface-hover` | Linho Quente | `#F1EFE9` | Realce sutil de linha interativa ou botão secundário no hover. |
| `--ink` | Tinta Carvão | `#161614` | Texto primário, títulos e **fundo sólido de CTAs primários de decisão**. |
| `--ink-2` | Grafite Médio | `#525049` | Texto secundário, descrições de suporte e metadados legíveis. |
| `--ink-3` | Grafite Mudo | `#7B786F` | Rótulos de coluna, timestamps discretos e separadores textuais. |
| `--line` | Hairline Pedra | `#E2DFD7` | Divisórias estruturais de `1px` entre linhas e painéis. |
| `--line-strong` | Divisor Técnico | `#C9C5B9` | Bordas de campos de formulário, botões secundários e foco estrutural. |

### Modo Escuro — *Grafite de Bancada* (neutros quentes, zero slate-blue)

| Token | Nome | Hex | Papel obrigatório |
|---|---|---|---|
| `--bg` | Obsidiana Neutra | `#111110` | Fundo global da bancada em ambiente escuro. |
| `--surface` | Grafite de Bancada | `#181816` | Superfície de matriz, painéis de decisão, nós do grafo e popovers. |
| `--surface-subtle` | Ardósia Neutra | `#20201D` | Faixa do grafo, blocos de código e chips neutros. |
| `--surface-hover` | Grafite Elevado | `#262622` | Realce sutil de linha interativa no hover. |
| `--ink` | Giz Técnico | `#F2F0EA` | Texto primário, títulos e **fundo sólido de CTAs primários de decisão**. |
| `--ink-2` | Cinza Técnico | `#A6A399` | Texto secundário e corpo de especificações. |
| `--ink-3` | Chumbo | `#78756C` | Rótulos de coluna e metadados discretos. |
| `--line` | Hairline Grafite | `#282824` | Divisórias estruturais de `1px`. |
| `--line-strong` | Divisor Grafite | `#3C3B36` | Bordas de inputs, botões secundários e controles. |

### Cores Semânticas e de Status (Claro / Escuro)

| Papel | Nome | Claro | Escuro | Regra de uso |
|---|---|---|---|---|
| **Acento / Ativa** | **Petróleo Técnico** | `#0D6E72` (`bg #E6F4F4`, `bd #ADD7D9`) | `#33C2C6` (`bg #122526`, `bd #204D50`) | Foco de teclado, links de navegação, aba ativa, nó selecionado e fase `ativa` (IA executando). |
| **Entrega Humana** | **Ouro-Sinal** | `#A45E08` (`bg #FDF4E3`, `bd #E8C98F`) | `#F0B429` (`bg #292110`, `bd #5E4819`) | Exclusivo de fases `entregue` aguardando validação humana e contadores da fila de decisão. |
| **Concluída / OK** | **Verde Técnico** | `#1B7A4E` (`bg #E9F5EE`, `bd #B4DEC6`) | `#3FC285` (`bg #14261E`, `bd #25523D`) | Fases `concluida`, planos no prazo e `verify` aprovado. |
| **Atenção / Em Risco** | **Âmbar Queimado** | `#AD4E07` (`bg #FEF2E6`, `bd #ECC299`) | `#EC9A3E` (`bg #2A1E12`, `bd #60401E`) | Risco de meta (`em risco`), mudanças antigas sem commit, erros no lint, portão sem auditoria. |
| **Atrasado / Erro / Rejeitar** | **Vermelho Tijolo** | `#B83227` (`bg #FCECEB`, `bd #E8B2AE`) | `#F06458` (`bg #2D1615`, `bd #662B27`) | Meta `atrasado`, `verify` falhou, erro de leitura git e confirmação de rejeição. |
| **Bloqueada (Dependência)** | **Grafite Hachurado** | `#6D6A62` | `#8A877E` | Hachura diagonal neutra de `45°` para dependência estrutural normal (nunca alarme laranja). |
| **Pendente** | **Pedra Neutra** | `#D5D2C8` (texto `#6B685F`) | `#33332E` (texto `#949188`) | Segmento futuro ainda não iniciado nem bloqueado. |

---

## 5. Regras de Tipografia

- **Famílias:** `'IBM Plex Sans'` (pesos `400`, `500`, `600`) para interface, leitura e títulos; `'IBM Plex Mono'` (`400`, `500`, `600`) para IDs de plano/fase, nomes de branch, caminhos de arquivo, hashes, comandos e cabeçalhos de coluna.
- **Escala tipográfica:**
  - `11.5px` (`--text-2xs`): cabeçalhos de coluna mono e micro-legendas.
  - `12.5px` (`--text-xs`): badges, metadados secundários e contadores tabulares.
  - `14px` (`--text-sm`): linhas da matriz, botões, abas e listas de evidência.
  - `15.5px` (`--text-md`): corpo de especificação Markdown, objetivos e nomes de projeto (`font-weight: 600`).
  - `20px` (`--text-lg`): títulos de seção e título da fase selecionada (`font-weight: 600`, `line-height: 1.25`).
  - `26px` (`--text-xl`): título principal de projeto ou plano (`font-weight: 600`, `letter-spacing: -0.02em`, `text-wrap: balance`).
- **Alinhamento numérico e leitura:** `font-variant-numeric: tabular-nums` obrigatório em contagens (`4/7`), datas (`18/11`), durações (`2,9 dias`) e diffs (`27 mod`); medida máxima de `68ch–72ch` em todo texto corrido.

---

## 6. Layout e Componentes Principais

1. **Topbar (`52px`):** logomarca geométrica + `BuilderDev` + breadcrumb dinâmico + `Atualizar` (ghost) + `Identidade` (`#/design`) + toggle `Claro / Escuro` + `Resetar demo` (contextual).
2. **Cockpit (`#/`):**
   - Zona superior em 2 colunas (`1.15fr / 1fr`): `Aguardando sua decisão` (com link direto `Revisar →`) e `Próximo passo` (ordenado por urgência e folga).
   - Barra de filtro segmentada com busca instantânea (`/` foca).
   - Matriz de projetos BuilderDev (4 colunas, altura previsível, alertas agrupados em no máximo 2 chips + popover `+N`), seguida por lista compacta de repositórios só Git e disclosure recolhido para pastas sem git.
3. **Workspace do Plano (`#/p/<nome>/<plano>[/<fase>]`):**
   - Cabeçalho com editor inline de meta/prioridade + gavetas colapsáveis para `Contexto e escopo` e `Ficou para depois`.
   - Grafo DAG em **100% da largura** sobre fundo `--surface-subtle` sem dot-grid.
   - Split inferior equilibrado (`minmax(0, 1.45fr) 400px`): Especificação & Abas (com tabelas Markdown renderizadas) à esquerda + Card de Decisão Humana / Evidência Técnica `sticky` à direita.

---

## 7. Padrões Proibidos

- Usar `font-weight: 550` ou `650` (pesos quebram entre plataformas).
- Misturar cor de CTA com cor de status (`#2563eb` em tudo).
- Empilhar mais de 2 alertas por projeto sem agrupamento.
- Esconder ritmo observado ou resultado de `verify` falho atrás de `title=""`.
- Usar `transition: all` ou animações contínuas em loop.

---

## 8. Torre de Controle · Fase 1 (decidido em 03/12)

Aplicado em `prototype/torre/`; o registro completo, com os controles de cada visão, está em `prototype/DECISOES-FASE1.md`.

- **Casca:** menu lateral recolhível para um trilho de `64px` (tecla `[`, escolha lembrada). Os agentes rodando vivem num **rodapé** de `46px` que atravessa a tela, inclusive vazio ("Nenhum agente rodando"). Não existe item "Para você" no menu: isso é a tela Agora.
- **Agora:** frase-resumo + três colunas (você, agentes, projetos). Uma parada de agente aparece com as opções de resposta no próprio cartão.
- **Quadro:** faixa fixa "Aguardando você" no topo (só você conclui o que um agente entregou) + três visões do mesmo dado: **KanBan** (etapa × dono), **Eisenhower** e **Lista**. A etapa `pronto` se chama **"A fazer"**.
- **Regras de movimento (valem em qualquer visão e na gaveta):** nada entra em "Aguardando validação" arrastando; só sai por Conferir ou Rejeitar; tarefa de agente em andamento não pula para Concluído; mover para agente + em andamento inicia o agente após confirmação.
- **Agentes:** caixa de entrada de sessões (parado → rodando → abertas → ociosas → concluídas) + leitor da sessão. Custos saíram para a subpágina "Tokens e custos".
- **Capacidades:** skills agrupadas por **tipo** (Sem tipo, Fluxo, Portões, Especialidades) com a linha de papéis cobertos, aba **Por projeto** e aba MCPs. O tipo fica no índice do BuilderDev, nunca no `SKILL.md`. Promover skill para o usuário pede confirmação.
- **Abertura de sessão:** um número só em todas as telas, base + MCPs que valem para o projeto.
- **Plano · grafo de fases:** as colunas seguem a profundidade de dependência (`deps` de cada fase; sem `deps`, a fase depende da anterior). Fases que podem correr em paralelo ficam empilhadas na mesma coluna, e as curvas mostram ramificação e junção. A ligação sai sólida de uma fase concluída e tracejada nos outros casos. A fase pendente cujas dependências estão concluídas aparece como "Pode começar". O detalhe da fase mostra "Depende de" e "Libera". O cabeçalho usa números em linha e uma barra segmentada por fase, sem caixas.
- **Configurações e tema:** Configurações usa ícone de engrenagem e fica fixa no pé do menu (no trilho, os projetos rolam acima dela). O tema (Claro, Escuro, Sistema) mora em Configurações › Geral, não no menu.
- **Foco:** o anel de foco é neutro. O laranja fica reservado para "espera por você", e o título da captura rápida não tem anel.
