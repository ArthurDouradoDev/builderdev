// Dados e cenários da demo: BuilderDev · Alinhamento Declarativo (Questions Mode)
(function () {
const SCENARIOS = [
  {
    id: 'ui-landing',
    pill: 'UI / Landing',
    project: 'smart-events',
    type: 'ui',
    runner: 'Claude Code · ACP',
    prompt: 'Criar landing page e identidade visual para a página pública de eventos do Smart Events',
    analyzeSteps: [
      'Lendo .dev/memory/index.md e .dev/DESIGN.md (1,1k tokens)...',
      'Detectada intenção visual/frontend · ativando controles de comparação visual...',
      'Validando AlignmentBlock contra schema Zod v1 (0 erros)...'
    ],
    alignment: {
      summary: 'Construir landing page de eventos B2B com identidade própria, evitando visual genérico e definindo paleta, tipografia, estrutura e densidade antes de gerar código.',
      assumptions: [
        { id: 'audience', label: 'Público-alvo', assumedValue: 'Organizadores de eventos técnicos B2B', source: 'inferido', editable: true },
        { id: 'theme', label: 'Tema padrão', assumedValue: 'Claro com suporte a tema escuro', source: 'memória', editable: true },
        { id: 'cta', label: 'Conversão principal', assumedValue: 'Ver agenda + reservar vaga', source: 'inferido', editable: true },
        { id: 'stack', label: 'Stack de saída', assumedValue: 'HTML semântico + CSS tokens locais', source: 'repo', editable: true }
      ],
      controls: [
        {
          id: 'palette',
          type: 'palette_compare',
          label: 'Direção de paleta',
          reason: 'Substitui adjetivos vagos ("moderno", "limpo") por tokens reais de contraste.',
          defaultValue: 'claro-editorial',
          palettes: [
            {
              id: 'claro-editorial',
              name: 'Claro Editorial',
              colors: { bg: '#f4f3ef', surface: '#fbfaf7', primary: '#1b1b19', accent: '#cf430c', text: '#1b1b19' },
              promptInstruction: 'Use fundo papel claro (#f4f3ef), cartões #fbfaf7, tinta #1b1b19 e acento laranja queimado #cf430c.'
            },
            {
              id: 'noturno-preciso',
              name: 'Noturno Preciso',
              colors: { bg: '#111214', surface: '#181a1d', primary: '#efeee8', accent: '#64a8e8', text: '#efeee8' },
              promptInstruction: 'Use tema escuro técnico (#111214), superfícies #181a1d, tinta clara #efeee8 e acento azul técnico #64a8e8.'
            },
            {
              id: 'quente-tecnico',
              name: 'Quente Técnico',
              colors: { bg: '#f8f2e8', surface: '#fffdf9', primary: '#2b241d', accent: '#2e7d4a', text: '#2b241d' },
              promptInstruction: 'Use base creme quente (#f8f2e8), superfícies #fffdf9, tinta marrom carvão #2b241d e acento verde botânico #2e7d4a.'
            }
          ]
        },
        {
          id: 'fonts',
          type: 'font_pair_compare',
          label: 'Par tipográfico',
          reason: 'Define voz editorial vs. precisão técnica já na primeira geração.',
          defaultValue: 'hanken-mono',
          pairs: [
            {
              id: 'hanken-mono',
              name: 'Hanken + JetBrains Mono',
              headingFont: '"Hanken Grotesk", sans-serif',
              headingWeight: 600,
              bodyFont: '"Hanken Grotesk", sans-serif',
              monoFont: '"JetBrains Mono", monospace',
              sampleHeading: 'Eventos técnicos sem ruído',
              sampleBody: 'Inscrições, trilha de palestras e credenciamento em 120 ms.',
              promptInstruction: 'Títulos em Hanken Grotesk 600 com tracking negativo e metadados em JetBrains Mono.'
            },
            {
              id: 'instrument-hanken',
              name: 'Instrument Serif + Hanken',
              headingFont: '"Instrument Serif", Georgia, serif',
              headingWeight: 400,
              bodyFont: '"Hanken Grotesk", sans-serif',
              monoFont: '"JetBrains Mono", monospace',
              sampleHeading: 'Encontros pensados nos detalhes',
              sampleBody: 'Curadoria editorial, agenda clara e confirmação imediata.',
              promptInstruction: 'Títulos principais em Instrument Serif 400 para contraste editorial e corpo em Hanken Grotesk.'
            },
            {
              id: 'space-ibm',
              name: 'Space Grotesk + IBM Plex Mono',
              headingFont: '"Space Grotesk", sans-serif',
              headingWeight: 600,
              bodyFont: '"Hanken Grotesk", sans-serif',
              monoFont: '"IBM Plex Mono", monospace',
              sampleHeading: 'Infraestrutura para conferências',
              sampleBody: 'Capacidade em tempo real, lotes e check-in offline.',
              promptInstruction: 'Títulos geométricos em Space Grotesk 600 combinados com IBM Plex Mono para horários e métricas.'
            }
          ]
        },
        {
          id: 'layout',
          type: 'layout_preview_compare',
          label: 'Estrutura da dobra inicial',
          reason: 'Evita retrabalho completo de grid após o código gerado.',
          defaultValue: 'split_editorial',
          layouts: [
            {
              id: 'hero_centered',
              name: 'Hero Centralizado',
              variant: 'hero_centered',
              caption: 'Foco direto no título e CTA único.',
              promptInstruction: 'Use hero centralizado com largura máxima de 64ch e faixa única de prova abaixo.'
            },
            {
              id: 'split_editorial',
              name: 'Split Assimétrico',
              variant: 'split_editorial',
              caption: 'Proposta à esquerda e agenda viva à direita.',
              promptInstruction: 'Use hero dividido em duas colunas: proposta + CTA à esquerda e cartão de próxima edição à direita.'
            },
            {
              id: 'bento_grid',
              name: 'Bento Modular',
              variant: 'bento_grid',
              caption: 'Grade de 3 blocos com métricas e trilhas.',
              promptInstruction: 'Use hero compacto seguido de bento grid de 3 cartões destacando trilhas, palestrantes e vagas.'
            }
          ]
        },
        {
          id: 'density',
          type: 'tradeoff_slider',
          label: 'Densidade visual e ritmo',
          reason: 'Calibra respiro, quantidade de blocos e tamanho de tipografia.',
          leftLabel: 'Minimalista / espaçoso',
          rightLabel: 'Denso / informativo',
          min: 0,
          max: 100,
          defaultValue: 32
        }
      ]
    },
    skeletonTemplate: (state) => {
      const a = state.assumptions;
      const c = state.controls;
      return [
        { type: 'text', value: 'Gerar página pública do Smart Events voltada para ' },
        { type: 'blank', kind: 'assumption', id: 'audience', value: a.audience },
        { type: 'text', value: ' com paleta ' },
        { type: 'blank', kind: 'control', id: 'palette', value: c.palette },
        { type: 'text', value: ', tipografia ' },
        { type: 'blank', kind: 'control', id: 'fonts', value: c.fonts },
        { type: 'text', value: ' e dobra ' },
        { type: 'blank', kind: 'control', id: 'layout', value: c.layout },
        { type: 'text', value: '. O botão principal deve conduzir para ' },
        { type: 'blank', kind: 'assumption', id: 'cta', value: a.cta },
        { type: 'text', value: '.' }
      ];
    },
    normalOutcome: {
      tokens: 18400,
      reworkTokens: 7200,
      turns: 3,
      silentGuesses: [
        'Assumiu paleta azul padrão (#2563eb) ignorando a preferência por contraste editorial do Smart Events.',
        'Gerou 420 linhas de JSX/Tailwind em vez de HTML semântico + tokens CSS do repositório.',
        'Colocou formulário longo de 7 campos acima da dobra em vez de CTA direto para agenda.'
      ]
    },
    alignedTokens: { alignment: 980, generation: 8600 }
  },
  {
    id: 'eng-costs',
    pill: 'Feature / Custos',
    project: 'betterdev',
    type: 'feature',
    runner: 'Codex CLI · ACP',
    prompt: 'Adicionar filtro de sessões por custo estimado e alerta de compactação no painel',
    analyzeSteps: [
      'Consultando src/stats/transcripts.ts e .dev/memory/identidade-visual-superficie.md...',
      'Verificando regras de aprovação humana e contratos existentes no dashboard...',
      'Validando AlignmentBlock contra schema Zod v1 (0 erros)...'
    ],
    alignment: {
      summary: 'Estender a leitura de transcripts em src/stats/ para calcular custo estimado por modelo, filtrar sessões e sinalizar risco de compactação na UI Superfície.',
      assumptions: [
        { id: 'source', label: 'Fonte de tokens', assumedValue: 'src/stats/transcripts.ts (.jsonl local)', source: 'repo', editable: true },
        { id: 'ui', label: 'Identidade visual', assumedValue: 'Superfície · tokens em prototype/design-system', source: 'memória', editable: true },
        { id: 'gate', label: 'Regra de controle', assumedValue: 'Apenas leitura no painel · sem auto-aprovação', source: 'repo', editable: true },
        { id: 'currency', label: 'Estimativa de custo', assumedValue: 'Tabela local em US$ por modelo', source: 'inferido', editable: true }
      ],
      controls: [
        {
          id: 'pricing_store',
          type: 'single_select',
          label: 'Onde persistir a tabela de preços por modelo?',
          reason: 'Decisão arquitetural que afeta portabilidade e overrides do usuário.',
          defaultValue: 'local-json',
          allowCustom: true,
          options: [
            { id: 'local-json', label: 'JSON versionado + override local', promptInstruction: 'Manter tabela padrão versionada em src/stats/pricing.json com override opcional em .dev/.local/.' },
            { id: 'builderdev-json', label: 'Dentro de .dev/builderdev.json', promptInstruction: 'Armazenar tabela de preços sob a chave pricing em .dev/builderdev.json.' },
            { id: 'env-only', label: 'Somente cálculo em memória (sem arquivo)', promptInstruction: 'Usar mapa estático em TypeScript sem persistência em disco.' }
          ]
        },
        {
          id: 'refactor_scope',
          type: 'tradeoff_slider',
          label: 'Amplitude da mudança no código',
          reason: 'Controla se o agente altera só o necessário ou reorganiza o módulo stats.',
          leftLabel: 'Cirúrgico / mínimo',
          rightLabel: 'Refatoração estrutural',
          min: 0,
          max: 100,
          defaultValue: 25
        },
        {
          id: 'files_scope',
          type: 'multi_select',
          label: 'Escopo de arquivos e verificação',
          reason: 'Define exatamente o que entra no patch e no verify da entrega.',
          defaultValue: ['src/stats/transcripts.ts', 'src/dashboard/ui/', 'tests/stats/report.test.ts'],
          allowCustom: false,
          options: [
            { id: 'src/stats/transcripts.ts', label: 'src/stats/transcripts.ts', promptInstruction: 'Extrair model e usage por turno para cálculo de custo.' },
            { id: 'src/dashboard/ui/', label: 'src/dashboard/ui/', promptInstruction: 'Adicionar filtro de custo e badge de compactação no painel.' },
            { id: 'tests/stats/report.test.ts', label: 'tests/stats/report.test.ts', promptInstruction: 'Cobrir cálculo de custo e limiar COMPACT_DROP.' },
            { id: 'CONCEPCAO.md', label: 'Atualizar CONCEPCAO.md', promptInstruction: 'Documentar formato da tabela de preços na seção de questões em aberto.' }
          ]
        },
        {
          id: 'ui_skill',
          type: 'single_select',
          label: 'Parada (gosto): skill de interface para esta entrega',
          reason: 'Duas skills candidatas atendem o módulo dashboard com orçamentos diferentes.',
          defaultValue: 'superficie-tokens',
          allowCustom: false,
          options: [
            { id: 'superficie-tokens', label: 'superficie-tokens (1,2k tok)', promptInstruction: 'Ativar skill superficie-tokens respeitando tokens semânticos human/ai/risk.' },
            { id: 'minimal-dashboard-ui', label: 'minimal-dashboard-ui (2,4k tok)', promptInstruction: 'Ativar skill minimal-dashboard-ui com foco em tabelas densas.' }
          ]
        }
      ]
    },
    skeletonTemplate: (state) => {
      const a = state.assumptions;
      const c = state.controls;
      return [
        { type: 'text', value: 'Ler sessões de ' },
        { type: 'blank', kind: 'assumption', id: 'source', value: a.source },
        { type: 'text', value: ', persistir preços via ' },
        { type: 'blank', kind: 'control', id: 'pricing_store', value: c.pricing_store },
        { type: 'text', value: ' usando a skill ' },
        { type: 'blank', kind: 'control', id: 'ui_skill', value: c.ui_skill },
        { type: 'text', value: ' e seguindo a identidade ' },
        { type: 'blank', kind: 'assumption', id: 'ui', value: a.ui },
        { type: 'text', value: '.' }
      ];
    },
    normalOutcome: {
      tokens: 21600,
      reworkTokens: 9400,
      turns: 4,
      silentGuesses: [
        'Criou uma dependência externa de preços via fetch remoto em vez de tabela local offline.',
        'Usou cores verde e azul genéricas para "custo baixo" em desacordo com a regra da Superfície.',
        'Esqueceu de atualizar os testes em tests/stats/report.test.ts.'
      ]
    },
    alignedTokens: { alignment: 1120, generation: 9100 }
  },
  {
    id: 'plan-viewshed',
    pill: 'Ideia → Plano',
    project: 'atlas',
    type: 'refactor',
    runner: 'Gemini CLI · ACP',
    prompt: 'Promover ideia: separar cálculo de viewshed da rota HTTP e suportar comparação A/B',
    analyzeSteps: [
      'Lendo .dev/tasks/comparacao-espacial.md e grafo de rotas em api/routes/analysis.py...',
      'Verificando critérios de verificação existentes (pytest tests/geom -q)...',
      'Estruturando fases e portões para plano em .dev/plans/...'
    ],
    alignment: {
      summary: 'Promover a tarefa comparacao-espacial para um plano em .dev/plans/ separando o núcleo geométrico da camada HTTP com portões de qualidade explícitos.',
      assumptions: [
        { id: 'origin', label: 'Origem em .dev/tasks', assumedValue: '.dev/tasks/comparacao-espacial.md', source: 'repo', editable: true },
        { id: 'oracle', label: 'Oráculo de verify', assumedValue: 'pytest tests/geom -q && pytest tests/api -q', source: 'repo', editable: true },
        { id: 'parallel', label: 'Paralelismo (needs)', assumedValue: 'f2 (rota) depende apenas da assinatura de f1', source: 'inferido', editable: true }
      ],
      controls: [
        {
          id: 'granularity',
          type: 'tradeoff_slider',
          label: 'Granularidade das fases do plano',
          reason: 'Equilibra velocidade de entrega vs. revisões intermediárias por commit.',
          leftLabel: '1 fase consolidada',
          rightLabel: 'Fases granulares por camada',
          min: 0,
          max: 100,
          defaultValue: 68
        },
        {
          id: 'gates',
          type: 'multi_select',
          label: 'Portões de auditoria obrigatórios',
          reason: 'Exige linha Auditoria: no commit de entrega para cada portão selecionado.',
          defaultValue: ['performance', 'seguranca'],
          allowCustom: false,
          options: [
            { id: 'performance', label: 'performance', promptInstruction: 'Incluir portão performance validando tempo de máscara em raster 2k×2k.' },
            { id: 'seguranca', label: 'seguranca', promptInstruction: 'Incluir portão seguranca validando limites de payload e path traversal.' },
            { id: 'ux', label: 'ux', promptInstruction: 'Incluir portão ux para mensagens de erro da comparação A/B.' }
          ]
        },
        {
          id: 'compat',
          type: 'single_select',
          label: 'Compatibilidade do endpoint atual',
          reason: 'Mudar assinatura sem alias pode quebrar clientes ativos do Atlas.',
          defaultValue: 'alias',
          allowCustom: true,
          options: [
            { id: 'alias', label: 'Manter rota atual como alias', promptInstruction: 'Preservar POST /analysis compatível e adicionar parâmetro compare_ab.' },
            { id: 'v2-route', label: 'Nova rota /v2/analysis/diff', promptInstruction: 'Criar novo endpoint /v2/analysis/diff mantendo v1 intocado.' },
            { id: 'breaking', label: 'Substituir contrato diretamente', promptInstruction: 'Atualizar rota atual e clientes internos em uma única entrega.' }
          ]
        }
      ]
    },
    skeletonTemplate: (state) => {
      const a = state.assumptions;
      const c = state.controls;
      return [
        { type: 'text', value: 'Promover ' },
        { type: 'blank', kind: 'assumption', id: 'origin', value: a.origin },
        { type: 'text', value: ' usando estratégia de API ' },
        { type: 'blank', kind: 'control', id: 'compat', value: c.compat },
        { type: 'text', value: ', portões ' },
        { type: 'blank', kind: 'control', id: 'gates', value: c.gates },
        { type: 'text', value: ' e verificação ' },
        { type: 'blank', kind: 'assumption', id: 'oracle', value: a.oracle },
        { type: 'text', value: '.' }
      ];
    },
    normalOutcome: {
      tokens: 15200,
      reworkTokens: 6100,
      turns: 3,
      silentGuesses: [
        'Gerou plano monolítico de fase única misturando refatoração geométrica e mudança de contrato HTTP.',
        'Quebrou a rota v1 sem aviso nem alias de compatibilidade.',
        'Deixou o portão de performance de fora das exigências do commit.'
      ]
    },
    alignedTokens: { alignment: 840, generation: 6400 }
  }
];

function buildCustomAlignment(promptText) {
  const lower = promptText.toLowerCase();
  const isUi = /(landing|ui|design|paleta|fonte|tipografia|tela|página|pagina|card|dashboard|layout|visual)/.test(lower);

  if (isUi) {
    return {
      id: 'custom-ui',
      pill: 'Personalizado',
      project: 'projeto-atual',
      type: 'ui',
      runner: 'Claude Code · ACP',
      prompt: promptText,
      analyzeSteps: [
        'Lendo .dev/CLAUDE.md e .dev/memory/index.md...',
        'Intenção visual detectada no pedido livre · montando controles de comparação...',
        'Schema Zod v1 validado com padrões pré-selecionados...'
      ],
      alignment: {
        summary: `Alinhar direção visual, estrutura e densidade para: "${promptText.slice(0, 96)}${promptText.length > 96 ? '...' : ''}"`,
        assumptions: [
          { id: 'c-stack', label: 'Stack alvo', assumedValue: 'HTML/CSS/TS limpo com tokens locais', source: 'repo', editable: true },
          { id: 'c-theme', label: 'Contraste', assumedValue: 'Acessível AA em tema claro e escuro', source: 'memória', editable: true },
          { id: 'c-scope', label: 'Fora do escopo', assumedValue: 'Backend e persistência em banco', source: 'inferido', editable: true }
        ],
        controls: [
          SCENARIOS[0].alignment.controls[0],
          SCENARIOS[0].alignment.controls[1],
          SCENARIOS[0].alignment.controls[2],
          SCENARIOS[0].alignment.controls[3]
        ]
      },
      skeletonTemplate: (state) => [
        { type: 'text', value: 'Construir interface usando ' },
        { type: 'blank', kind: 'assumption', id: 'c-stack', value: state.assumptions['c-stack'] },
        { type: 'text', value: ', paleta ' },
        { type: 'blank', kind: 'control', id: 'palette', value: state.controls.palette },
        { type: 'text', value: ' e estrutura ' },
        { type: 'blank', kind: 'control', id: 'layout', value: state.controls.layout },
        { type: 'text', value: '.' }
      ],
      normalOutcome: {
        tokens: 16800,
        reworkTokens: 6400,
        turns: 3,
        silentGuesses: [
          'Escolheu paleta padrão genérica sem consultar preferência.',
          'Aplicou tipografia de sistema sem hierarquia de dados.'
        ]
      },
      alignedTokens: { alignment: 920, generation: 7800 }
    };
  }

  return {
    id: 'custom-eng',
    pill: 'Personalizado',
    project: 'projeto-atual',
    type: 'feature',
    runner: 'Codex CLI · ACP',
    prompt: promptText,
    analyzeSteps: [
      'Lendo .dev/CLAUDE.md e .dev/errors/index.md...',
      'Mapeando arquivos impactados e critérios de verificação...',
      'Validando AlignmentBlock contra schema Zod v1...'
    ],
    alignment: {
      summary: `Confirmar abordagem técnica, amplitude de mudança e critério de aceite para: "${promptText.slice(0, 96)}${promptText.length > 96 ? '...' : ''}"`,
      assumptions: [
        { id: 'c-verify', label: 'Verificação', assumedValue: 'Rodar typecheck + testes existentes antes do commit', source: 'repo', editable: true },
        { id: 'c-deliver', label: 'Entrega', assumedValue: 'Parar em aguardando-validacao sem auto-aprovar', source: 'repo', editable: true },
        { id: 'c-compat', label: 'Compatibilidade', assumedValue: 'Preservar contratos públicos atuais', source: 'inferido', editable: true }
      ],
      controls: [
        {
          id: 'approach',
          type: 'single_select',
          label: 'Estratégia de implementação',
          reason: 'Evita que o agente escolha uma arquitetura difícil de reverter.',
          defaultValue: 'incremental',
          allowCustom: true,
          options: [
            { id: 'incremental', label: 'Extensão incremental no módulo atual', promptInstruction: 'Estender módulo existente preservando assinaturas.' },
            { id: 'isolated', label: 'Novo módulo isolado com adaptador', promptInstruction: 'Isolar lógica nova e conectar via adaptador fino.' }
          ]
        },
        {
          id: 'rigor',
          type: 'tradeoff_slider',
          label: 'Velocidade vs. robustez',
          reason: 'Ajusta profundidade de validação de bordas e cobertura de testes.',
          leftLabel: 'Rápido / enxuto',
          rightLabel: 'Exaustivo / defensivo',
          min: 0,
          max: 100,
          defaultValue: 45
        }
      ]
    },
    skeletonTemplate: (state) => [
      { type: 'text', value: 'Implementar seguindo ' },
      { type: 'blank', kind: 'control', id: 'approach', value: state.controls.approach },
      { type: 'text', value: ' com verificação ' },
      { type: 'blank', kind: 'assumption', id: 'c-verify', value: state.assumptions['c-verify'] },
      { type: 'text', value: '.' }
    ],
    normalOutcome: {
      tokens: 14900,
      reworkTokens: 5200,
      turns: 3,
      silentGuesses: [
        'Criou abstrações extras não pedidas e alterou interfaces vizinhas.',
        'Assumiu comportamento de erro sem validação explícita.'
      ]
    },
    alignedTokens: { alignment: 790, generation: 6300 }
  };
}

const INITIAL_PARADAS = [
  {
    id: 'parada-betterdev-f4',
    project: 'betterdev',
    phase: 'f4 · painel-custos',
    branch: 'feat/painel-custos',
    runner: 'Codex CLI · ACP',
    reasonTag: 'Parada (negocio)',
    elapsed: 'há 4 min',
    status: 'waiting', // waiting | running | done
    streamTail: [
      '[18:36:12] lido src/stats/transcripts.ts (244 linhas)',
      '[18:36:15] detectada divergência entre estimativa por turno e cache_read_input_tokens',
      '[18:36:18] **Parada (negocio):** definir se tokens lidos de cache entram com desconto no filtro de custo.'
    ],
    alignment: {
      summary: 'Definir regra de contabilização de cache e ação ao atingir o limiar de compactação.',
      assumptions: [
        { id: 'p1-a1', label: 'Taxa de cache', assumedValue: '10% do valor base de input (padrão Anthropic/OpenAI)', source: 'inferido', editable: true },
        { id: 'p1-a2', label: 'Limiar de compactação', assumedValue: 'COMPACT_DROP = 0.5 em transcripts.ts', source: 'repo', editable: true }
      ],
      controls: [
        {
          id: 'cache_billing',
          type: 'single_select',
          label: 'Como exibir o custo no filtro de sessões?',
          reason: 'Altera os totais exibidos na Home e na aba Agentes & Custos.',
          defaultValue: 'efetivo',
          allowCustom: true,
          options: [
            { id: 'efetivo', label: 'Custo efetivo (com desconto de cache)', promptInstruction: 'Calcular custo aplicando tarifa reduzida em cache_read_input_tokens.' },
            { id: 'bruto', label: 'Custo bruto + linha de economia', promptInstruction: 'Mostrar custo sem cache e exibir economia separada.' }
          ]
        },
        {
          id: 'alert_sensitivity',
          type: 'tradeoff_slider',
          label: 'Sensibilidade do alerta de compactação',
          reason: 'Define quando sinalizar risco na barra da sessão.',
          leftLabel: 'Só casos críticos',
          rightLabel: 'Alertar cedo',
          min: 0,
          max: 100,
          defaultValue: 60
        }
      ]
    },
    resumeLines: [
      '[retomando] regra de cálculo aplicada em src/stats/pricing.ts',
      '[verify] npm run typecheck && vitest run tests/stats/report.test.ts -> 14/14 ok',
      '[entregue] commit 4d91a0e · Plan-Step: v5-custos/f4 · aguardando você'
    ]
  },
  {
    id: 'parada-smart-f2',
    project: 'smart-events',
    phase: 'f2 · cabecalho-agenda',
    branch: 'feat/agenda-publica',
    runner: 'Claude Code · ACP',
    reasonTag: 'Parada (gosto)',
    elapsed: 'há 11 min',
    status: 'waiting',
    streamTail: [
      '[18:29:04] componentes da lista de palestras renderizados em src/pages/Agenda.tsx',
      '[18:29:09] duas composições possíveis para o cabeçalho fixo com filtro de trilhas',
      '[18:29:11] **Parada (gosto):** escolha visual antes de finalizar os snapshots CSS.'
    ],
    alignment: {
      summary: 'Escolher variação de cabeçalho e paleta da página de agenda pública antes dos testes visuais.',
      assumptions: [
        { id: 'p2-a1', label: 'Comportamento mobile', assumedValue: 'Filtros em linha rolável horizontal', source: 'inferido', editable: true }
      ],
      controls: [
        SCENARIOS[0].alignment.controls[2],
        SCENARIOS[0].alignment.controls[0]
      ]
    },
    resumeLines: [
      '[retomando] layout e paleta gravados em src/styles/agenda.css',
      '[verify] playwright visual check desktop + mobile -> 0 regressões',
      '[entregue] commit c12e8b4 · Plan-Step: agenda/f2 · aguardando você'
    ]
  }
];

const CATALOG_SCHEMA_MAP = {
  single_select: 'Escolha única discreta com valor padrão e opção customizada opcional ("Outro...").',
  multi_select: 'Seleção múltipla para escopo de arquivos, portões de auditoria ou critérios.',
  tradeoff_slider: 'Controle contínuo (Fuzzy UI / DimSteer) entre dois polos sem adjetivos ambíguos.',
  palette_compare: 'Mini-prévias reais de superfície, contraste e CTA com tokens hex.',
  font_pair_compare: 'Espécimes tipográficos renderizados com as fontes reais antes do build.',
  layout_preview_compare: 'Mini-wireframes estruturais para decidir composição da dobra/página.',
  assumptions: 'Pílulas de feedforward pré-marcadas com origem (repo, memória, inferido) e edição inline.'
};

const INITIAL_TELEMETRY = [
  { id: 't1', date: '02/12 14:10', project: 'smart-events', mode: 'normal', prompt: 'Landing page inicial', alignmentTokens: 0, generationTokens: 17900, reworkTokens: 8400, alignmentMs: 0, turns: 3, defaultsAccepted: 0, defaultsTotal: 0, firstTry: false },
  { id: 't2', date: '02/12 15:22', project: 'betterdev', mode: 'normal', prompt: 'Filtro de erros por módulo', alignmentTokens: 0, generationTokens: 14200, reworkTokens: 6100, alignmentMs: 0, turns: 3, defaultsAccepted: 0, defaultsTotal: 0, firstTry: false },
  { id: 't3', date: '02/12 16:05', project: 'atlas', mode: 'normal', prompt: 'Cache de máscara viewshed', alignmentTokens: 0, generationTokens: 19100, reworkTokens: 7800, alignmentMs: 0, turns: 4, defaultsAccepted: 0, defaultsTotal: 0, firstTry: false },
  { id: 't4', date: '02/12 16:40', project: 'DT', mode: 'normal', prompt: 'Exportação CSV de logs', alignmentTokens: 0, generationTokens: 12400, reworkTokens: 4300, alignmentMs: 0, turns: 2, defaultsAccepted: 0, defaultsTotal: 0, firstTry: true },
  { id: 't5', date: '02/12 17:12', project: 'smart-events', mode: 'questions', prompt: 'Checkout de lotes B2B', alignmentTokens: 960, generationTokens: 8400, reworkTokens: 0, alignmentMs: 1180, turns: 1, defaultsAccepted: 5, defaultsTotal: 7, firstTry: true },
  { id: 't6', date: '02/12 17:48', project: 'betterdev', mode: 'questions', prompt: 'Painel de capacidades MCP', alignmentTokens: 1050, generationTokens: 8900, reworkTokens: 0, alignmentMs: 1240, turns: 1, defaultsAccepted: 6, defaultsTotal: 8, firstTry: true },
  { id: 't7', date: '02/12 18:10', project: 'atlas', mode: 'questions', prompt: 'Endpoint de diff A/B', alignmentTokens: 820, generationTokens: 6700, reworkTokens: 1100, alignmentMs: 990, turns: 2, defaultsAccepted: 4, defaultsTotal: 6, firstTry: false },
  { id: 't8', date: '03/12 08:05', project: 'betterdev', mode: 'questions', prompt: 'Hooks de proteção PreToolUse', alignmentTokens: 780, generationTokens: 6200, reworkTokens: 0, alignmentMs: 910, turns: 1, defaultsAccepted: 5, defaultsTotal: 6, firstTry: true }
];

window.BD_ALIGN_DATA = {
  SCENARIOS,
  INITIAL_PARADAS,
  CATALOG_SCHEMA_MAP,
  INITIAL_TELEMETRY,
  buildCustomAlignment
};
})();
