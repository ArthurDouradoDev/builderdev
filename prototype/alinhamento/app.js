(function () {
const {
  SCENARIOS,
  INITIAL_PARADAS,
  CATALOG_SCHEMA_MAP,
  INITIAL_TELEMETRY,
  buildCustomAlignment
} = window.BD_ALIGN_DATA;

// =====================================================================
// Helpers DOM & Utilitários
// =====================================================================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtNum(n) {
  return new Intl.NumberFormat('pt-BR').format(Math.round(n));
}

function fmtTokens(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace('.', ',')}k`;
  return String(n);
}

function fuzzyLabel(val, left, right) {
  if (val <= 18) return `Fortemente: ${left}`;
  if (val <= 42) return `Por volta de ${val}% · inclinado a ${left.toLowerCase()}`;
  if (val < 58) return `Equilibrado (${val}%)`;
  if (val <= 82) return `Por volta de ${val}% · inclinado a ${right.toLowerCase()}`;
  return `Fortemente: ${right}`;
}

function nowTimeLabel() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

// =====================================================================
// Estado Global da Demo
// =====================================================================
const state = {
  view: 'alinhamento',
  theme: 'light',
  mode: 'questions', // 'normal' | 'questions'
  turnStyle: 'gatekeeper', // 'gatekeeper' | 'skeleton'
  runner: SCENARIOS[0].runner,
  activeScenarioId: SCENARIOS[0].id,
  activeScenario: SCENARIOS[0],
  promptText: SCENARIOS[0].prompt,
  phase: 'idle', // idle | analyzing | aligning | executing | done | normal_executing | normal_done
  collapsed: false,
  approved: false,
  previewDevice: 'desktop',
  engPreviewTab: 'artifact', // 'artifact' | 'widget'
  editingAssumptionId: null,
  customInputs: {},
  answers: {
    assumptions: {},
    controls: {},
    initialAssumptions: {},
    initialControls: {}
  },
  pins: [
    { id: 'pin-superficie', label: 'Identidade Superfície', value: 'Laranja #cf430c só para ação humana · tokens locais' }
  ],
  paradas: structuredClone(INITIAL_PARADAS),
  paradaAnswers: {},
  catalogSelected: 'palette_compare',
  catalogAnswers: {
    single_select: 'local-json',
    multi_select: ['performance', 'seguranca'],
    tradeoff_slider: 35,
    palette_compare: 'claro-editorial',
    font_pair_compare: 'hanken-mono',
    layout_preview_compare: 'split_editorial',
    assumptions: { cat1: 'Organizadores de eventos B2B' }
  },
  telemetry: structuredClone(INITIAL_TELEMETRY),
  drawerOpen: false,
  drawerTab: 'json',
  tourOpen: false,
  runCounter: 0
};

let timers = [];
function clearTimers() {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
}

function initScenarioAnswers(scenario) {
  const assumptions = {};
  for (const a of scenario.alignment.assumptions) {
    assumptions[a.id] = a.assumedValue;
  }
  const controls = {};
  for (const c of scenario.alignment.controls) {
    controls[c.id] = Array.isArray(c.defaultValue) ? [...c.defaultValue] : c.defaultValue;
  }
  state.answers = {
    assumptions: { ...assumptions },
    controls: structuredClone(controls),
    initialAssumptions: { ...assumptions },
    initialControls: structuredClone(controls)
  };
  state.customInputs = {};
  state.editingAssumptionId = null;
}

initScenarioAnswers(state.activeScenario);
for (const p of state.paradas) {
  const aMap = {};
  p.alignment.assumptions.forEach((a) => { aMap[a.id] = a.assumedValue; });
  const cMap = {};
  p.alignment.controls.forEach((c) => {
    cMap[c.id] = Array.isArray(c.defaultValue) ? [...c.defaultValue] : c.defaultValue;
  });
  state.paradaAnswers[p.id] = { assumptions: aMap, controls: cMap };
}

// =====================================================================
// Toast & Status
// =====================================================================
let toastTimer = null;
function showToast(msg) {
  const el = $('#toast');
  $('#toast-t').textContent = msg;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3200);
}

function updateSideStatus(kind, text) {
  const led = $('#side-led');
  led.className = `led ${kind}`;
  $('#side-status-text').textContent = text;
}

function updateParadasBadge() {
  const waitingCount = state.paradas.filter((p) => p.status === 'waiting').length;
  const badge = $('#nav-paradas');
  badge.textContent = String(waitingCount);
  badge.classList.toggle('zero', waitingCount === 0);
}

// =====================================================================
// Serialização do AlignmentBlock, Prompt Enriquecido & Frontmatter
// =====================================================================
function getControlSummaryValue(ctrl, val) {
  if (!ctrl) return String(val ?? '');
  if (ctrl.type === 'palette_compare') {
    const p = ctrl.palettes.find((x) => x.id === val) || ctrl.palettes[0];
    return p ? p.name : String(val);
  }
  if (ctrl.type === 'font_pair_compare') {
    const f = ctrl.pairs.find((x) => x.id === val) || ctrl.pairs[0];
    return f ? f.name : String(val);
  }
  if (ctrl.type === 'layout_preview_compare') {
    const l = ctrl.layouts.find((x) => x.id === val) || ctrl.layouts[0];
    return l ? l.name : String(val);
  }
  if (ctrl.type === 'tradeoff_slider') {
    return `${val}%`;
  }
  if (ctrl.type === 'single_select') {
    if (val === '__custom__') return state.customInputs[ctrl.id] || 'Personalizado';
    const o = ctrl.options.find((x) => x.id === val);
    return o ? o.label : String(val);
  }
  if (ctrl.type === 'multi_select') {
    const arr = Array.isArray(val) ? val : [];
    return arr.length ? arr.join(', ') : 'Nenhum';
  }
  return String(val ?? '');
}

function getControlInstruction(ctrl, val) {
  if (!ctrl) return '';
  if (ctrl.type === 'palette_compare') {
    return (ctrl.palettes.find((x) => x.id === val) || ctrl.palettes[0])?.promptInstruction || '';
  }
  if (ctrl.type === 'font_pair_compare') {
    return (ctrl.pairs.find((x) => x.id === val) || ctrl.pairs[0])?.promptInstruction || '';
  }
  if (ctrl.type === 'layout_preview_compare') {
    return (ctrl.layouts.find((x) => x.id === val) || ctrl.layouts[0])?.promptInstruction || '';
  }
  if (ctrl.type === 'tradeoff_slider') {
    return `${ctrl.label}: ${fuzzyLabel(Number(val), ctrl.leftLabel, ctrl.rightLabel)} (${val}/100).`;
  }
  if (ctrl.type === 'single_select') {
    if (val === '__custom__') {
      return `Instrução customizada para ${ctrl.label}: ${state.customInputs[ctrl.id] || '(não preenchido)'}.`;
    }
    return ctrl.options.find((x) => x.id === val)?.promptInstruction || '';
  }
  if (ctrl.type === 'multi_select') {
    const arr = Array.isArray(val) ? val : [];
    const matched = ctrl.options.filter((x) => arr.includes(x.id)).map((x) => x.promptInstruction);
    return matched.join(' ');
  }
  return '';
}

function countAdjustments() {
  let changed = 0;
  let total = 0;
  for (const a of state.activeScenario.alignment.assumptions) {
    total += 1;
    if (state.answers.assumptions[a.id] !== state.answers.initialAssumptions[a.id]) changed += 1;
  }
  for (const c of state.activeScenario.alignment.controls) {
    total += 1;
    const cur = state.answers.controls[c.id];
    const ini = state.answers.initialControls[c.id];
    if (JSON.stringify(cur) !== JSON.stringify(ini)) changed += 1;
  }
  return { changed, total };
}

function buildAlignmentJson() {
  const sc = state.activeScenario;
  return {
    schemaVersion: 'builderdev.alignment/v1',
    project: sc.project,
    type: sc.type,
    runner: state.runner,
    summary: sc.alignment.summary,
    assumptions: sc.alignment.assumptions.map((a) => ({
      id: a.id,
      label: a.label,
      assumedValue: state.answers.assumptions[a.id],
      source: a.source,
      edited: state.answers.assumptions[a.id] !== state.answers.initialAssumptions[a.id]
    })),
    controls: sc.alignment.controls.map((c) => ({
      id: c.id,
      type: c.type,
      label: c.label,
      value: state.answers.controls[c.id],
      customValue: state.answers.controls[c.id] === '__custom__' ? (state.customInputs[c.id] || '') : undefined
    })),
    sessionPins: state.pins.map((p) => `${p.label}: ${p.value}`)
  };
}

function buildEnrichedPrompt() {
  const sc = state.activeScenario;
  const lines = [
    `# Pedido original`,
    state.promptText.trim(),
    '',
    `# Contexto e Premissas Confirmadas (${sc.project} · ${sc.type})`,
    ...sc.alignment.assumptions.map((a) => `- ${a.label}: ${state.answers.assumptions[a.id]} [${a.source}]`),
    '',
    `# Decisões Declarativas`
  ];
  for (const c of sc.alignment.controls) {
    lines.push(`- ${c.label}: ${getControlSummaryValue(c, state.answers.controls[c.id])}`);
    const instr = getControlInstruction(c, state.answers.controls[c.id]);
    if (instr) lines.push(`  -> ${instr}`);
  }
  if (state.pins.length) {
    lines.push('', '# Preferências Fixadas na Sessão');
    for (const p of state.pins) lines.push(`- ${p.label}: ${p.value}`);
  }
  lines.push(
    '',
    '# Guardrails BuilderDev',
    '- Investigar apenas os arquivos no escopo definido antes de editar.',
    '- Executar os comandos de verificação antes do commit.',
    '- Parar em aguardando-validacao; nunca auto-aprovar.'
  );
  return lines.join('\n');
}

function buildDevFrontmatter() {
  const sc = state.activeScenario;
  const slug = sc.id === 'plan-viewshed' ? 'comparacao-espacial' : sc.id === 'eng-costs' ? 'filtro-sessoes-custo' : 'landing-smart-events';
  const premissas = sc.alignment.assumptions.map((a) => `- **${a.label}:** ${state.answers.assumptions[a.id]}`);
  const decisions = sc.alignment.controls.map((c) => `- **${c.label}:** ${getControlSummaryValue(c, state.answers.controls[c.id])}`);
  const gates = sc.alignment.controls.find((c) => c.id === 'gates')
    ? state.answers.controls.gates
    : sc.type === 'ui' ? ['design', 'ux'] : [];

  return `---
id: ${slug}
project: ${sc.project}
type: ${sc.type}
status: ${state.approved ? 'concluida' : state.phase === 'done' ? 'aguardando-validacao' : 'em-andamento'}
owner: agente
runner: ${state.runner}
gates: [${gates.join(', ')}]
---

## Premissas
${premissas.join('\n')}
${decisions.join('\n')}

## Fora do escopo
- Alterações fora dos módulos acordados no bloco de alinhamento
- Aprovação automática de entrega pelo agente`;
}

// =====================================================================
// Navegação, Tema & Pins
// =====================================================================
const CRUMB_LABELS = {
  alinhamento: ['Alinhamento', 'Turno declarativo'],
  paradas: ['Paradas ACP', 'Decisões pendentes'],
  catalogo: ['Catálogo', 'Componentes declarativos'],
  telemetria: ['Telemetria', 'Comparação Normal vs. Alinhar']
};

function setView(viewName) {
  state.view = viewName;
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${viewName}`));
  $$('.nav button[data-go]').forEach((b) => {
    if (b.dataset.go === viewName) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const [rootLbl, subLbl] = CRUMB_LABELS[viewName] || ['BuilderDev', ''];
  $('#crumb').innerHTML = `<span>BuilderDev</span><span>/</span><b>${esc(rootLbl)}</b>${subLbl ? `<span class="muted">· ${esc(subLbl)}</span>` : ''}`;
  if (viewName === 'paradas') renderParadas();
  if (viewName === 'catalogo') renderCatalog();
  if (viewName === 'telemetria') renderTelemetry();
}

function applyTheme(choice) {
  state.theme = choice;
  const resolved = choice === 'auto'
    ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : choice;
  $('#app').setAttribute('data-theme', resolved);
  $$('.theme button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === choice)));
}

function renderPins() {
  const list = $('#pins-list');
  $('#pins-count').textContent = String(state.pins.length);
  if (!state.pins.length) {
    list.innerHTML = '<div class="pin-empty">Nenhum pin ativo. Fixe uma premissa no bloco de alinhamento para mantê-la nos próximos turnos.</div>';
    return;
  }
  list.innerHTML = state.pins.map((p) => `
    <div class="pin-item">
      <div>
        <b>${esc(p.label)}</b>
        <small>${esc(p.value)}</small>
      </div>
      <button class="pin-unpin" data-unpin="${esc(p.id)}" title="Remover pin" aria-label="Remover pin ${esc(p.label)}">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
      </button>
    </div>
  `).join('');
}

function togglePin(id, label, value) {
  const existing = state.pins.findIndex((p) => p.id === id);
  if (existing >= 0) {
    state.pins.splice(existing, 1);
    showToast(`Pin removido: ${label}`);
  } else {
    state.pins.push({ id, label, value });
    showToast(`Fixado na sessão: ${label}`);
  }
  renderPins();
  if (state.phase === 'aligning') renderAlignmentStage();
  if (state.drawerOpen) renderDrawer();
}

// =====================================================================
// Renderização de Controles Declarativos (Reutilizável)
// =====================================================================
function renderWireframe(variant) {
  if (variant === 'hero_centered') {
    return `
      <div class="wireframe" style="grid-template-rows:12px 1fr 18px;place-items:center">
        <div class="wf-bar" style="width:45%;height:8px"></div>
        <div style="width:76%;display:flex;flex-direction:column;align-items:center;gap:5px">
          <div class="wf-bar" style="width:85%;height:10px"></div>
          <div class="wf-accent" style="width:42%;height:12px"></div>
        </div>
        <div class="wf-block" style="width:90%;height:14px"></div>
      </div>`;
  }
  if (variant === 'split_editorial') {
    return `
      <div class="wireframe" style="grid-template-columns:1.1fr .9fr;align-items:center">
        <div style="display:flex;flex-direction:column;gap:6px">
          <div class="wf-bar" style="width:88%;height:10px"></div>
          <div class="wf-bar" style="width:70%;height:7px"></div>
          <div class="wf-accent" style="width:48%;height:13px;margin-top:2px"></div>
        </div>
        <div class="wf-block" style="height:100%"></div>
      </div>`;
  }
  return `
    <div class="wireframe" style="grid-template-rows:22px 1fr">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <div class="wf-bar" style="width:52%;height:10px"></div>
        <div class="wf-accent" style="width:24%;height:12px"></div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px">
        <div class="wf-block"></div>
        <div class="wf-block"></div>
        <div class="wf-block"></div>
      </div>
    </div>`;
}

function renderControlHtml(ctrl, currentVal, scopeAttr, customValue = '') {
  const header = `
    <div class="ctrl-head">
      <b>${esc(ctrl.label)}</b>
      <span class="ctrl-reason">${esc(ctrl.reason)}</span>
    </div>`;

  if (ctrl.type === 'palette_compare') {
    return `
      <div class="ctrl-box">
        ${header}
        <div class="visual-grid-3" role="radiogroup" aria-label="${esc(ctrl.label)}">
          ${ctrl.palettes.map((pal) => {
            const active = currentVal === pal.id;
            const isDef = ctrl.defaultValue === pal.id;
            return `
              <button type="button" class="vis-card" role="radio" aria-checked="${active}" ${scopeAttr} data-ctrl-id="${esc(ctrl.id)}" data-val="${esc(pal.id)}">
                <div class="palette-mini" style="background:${pal.colors.bg};color:${pal.colors.text}">
                  <div class="palette-mini-top">
                    <span style="font-size:11px;font-weight:600">Smart Events</span>
                    <div class="palette-mini-dots">
                      <i style="background:${pal.colors.surface}"></i>
                      <i style="background:${pal.colors.primary}"></i>
                      <i style="background:${pal.colors.accent}"></i>
                    </div>
                  </div>
                  <div style="background:${pal.colors.surface};border-radius:6px;padding:6px 8px;font-size:10.5px;border:1px solid rgba(127,127,127,.18)">
                    Agenda técnica 2026
                  </div>
                  <span class="palette-mini-cta" style="background:${pal.colors.accent};color:#fff">Reservar vaga</span>
                </div>
                <div class="vis-meta">
                  <b>${esc(pal.name)}</b>
                  ${isDef ? '<span class="opt-default">padrão</span>' : ''}
                </div>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  if (ctrl.type === 'font_pair_compare') {
    return `
      <div class="ctrl-box">
        ${header}
        <div class="visual-grid-3" role="radiogroup" aria-label="${esc(ctrl.label)}">
          ${ctrl.pairs.map((pair) => {
            const active = currentVal === pair.id;
            const isDef = ctrl.defaultValue === pair.id;
            return `
              <button type="button" class="vis-card" role="radio" aria-checked="${active}" ${scopeAttr} data-ctrl-id="${esc(ctrl.id)}" data-val="${esc(pair.id)}">
                <div class="font-specimen">
                  <span class="f-h" style="font-family:${pair.headingFont};font-weight:${pair.headingWeight}">${esc(pair.sampleHeading)}</span>
                  <span class="f-b" style="font-family:${pair.bodyFont}">${esc(pair.sampleBody)}</span>
                </div>
                <div class="vis-meta">
                  <b>${esc(pair.name)}</b>
                  ${isDef ? '<span class="opt-default">padrão</span>' : ''}
                </div>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  if (ctrl.type === 'layout_preview_compare') {
    return `
      <div class="ctrl-box">
        ${header}
        <div class="visual-grid-3" role="radiogroup" aria-label="${esc(ctrl.label)}">
          ${ctrl.layouts.map((lay) => {
            const active = currentVal === lay.id;
            const isDef = ctrl.defaultValue === lay.id;
            return `
              <button type="button" class="vis-card" role="radio" aria-checked="${active}" ${scopeAttr} data-ctrl-id="${esc(ctrl.id)}" data-val="${esc(lay.id)}">
                ${renderWireframe(lay.variant)}
                <div class="vis-meta">
                  <b>${esc(lay.name)}</b>
                  ${isDef ? '<span class="opt-default">padrão</span>' : ''}
                </div>
                <span class="muted" style="font-size:11.5px">${esc(lay.caption)}</span>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  if (ctrl.type === 'tradeoff_slider') {
    const val = Number(currentVal ?? ctrl.defaultValue);
    return `
      <div class="ctrl-box">
        ${header}
        <div class="slider-wrap">
          <div class="slider-labels">
            <span>${esc(ctrl.leftLabel)}</span>
            <span class="readout" data-slider-readout="${esc(ctrl.id)}">${esc(fuzzyLabel(val, ctrl.leftLabel, ctrl.rightLabel))}</span>
            <span>${esc(ctrl.rightLabel)}</span>
          </div>
          <div class="slider-track-row">
            <input type="range" class="tradeoff-range" min="${ctrl.min}" max="${ctrl.max}" value="${val}" ${scopeAttr} data-slider-id="${esc(ctrl.id)}" aria-label="${esc(ctrl.label)}">
            <span class="readout mono" style="min-width:44px;justify-content:center" data-slider-num="${esc(ctrl.id)}">${val}%</span>
          </div>
        </div>
      </div>`;
  }

  if (ctrl.type === 'single_select') {
    const isCustom = currentVal === '__custom__';
    return `
      <div class="ctrl-box">
        ${header}
        <div class="opt-grid" role="radiogroup" aria-label="${esc(ctrl.label)}">
          ${ctrl.options.map((o) => {
            const active = currentVal === o.id;
            const isDef = ctrl.defaultValue === o.id;
            return `
              <button type="button" class="opt-card" role="radio" aria-checked="${active}" ${scopeAttr} data-ctrl-id="${esc(ctrl.id)}" data-val="${esc(o.id)}">
                <div class="opt-card-top">
                  <span class="opt-indicator"></span>
                  <strong>${esc(o.label)}</strong>
                  ${isDef ? '<span class="opt-default">padrão</span>' : ''}
                </div>
              </button>`;
          }).join('')}
          ${ctrl.allowCustom ? `
            <button type="button" class="opt-card" role="radio" aria-checked="${isCustom}" ${scopeAttr} data-ctrl-id="${esc(ctrl.id)}" data-val="__custom__">
              <div class="opt-card-top">
                <span class="opt-indicator"></span>
                <strong>Outro...</strong>
              </div>
            </button>` : ''}
        </div>
        ${ctrl.allowCustom && isCustom ? `
          <div class="opt-custom-row">
            <input class="opt-custom-input" ${scopeAttr} data-custom-for="${esc(ctrl.id)}" value="${esc(customValue)}" placeholder="Descreva a instrução desejada...">
          </div>` : ''}
      </div>`;
  }

  if (ctrl.type === 'multi_select') {
    const arr = Array.isArray(currentVal) ? currentVal : [];
    const defArr = Array.isArray(ctrl.defaultValue) ? ctrl.defaultValue : [];
    return `
      <div class="ctrl-box">
        ${header}
        <div class="opt-grid" role="group" aria-label="${esc(ctrl.label)}">
          ${ctrl.options.map((o) => {
            const active = arr.includes(o.id);
            const isDef = defArr.includes(o.id);
            return `
              <button type="button" class="opt-card" role="checkbox" aria-checked="${active}" ${scopeAttr} data-multi-id="${esc(ctrl.id)}" data-val="${esc(o.id)}">
                <div class="opt-card-top">
                  <span class="opt-indicator sq"></span>
                  <strong>${esc(o.label)}</strong>
                  ${isDef ? '<span class="opt-default">padrão</span>' : ''}
                </div>
              </button>`;
          }).join('')}
        </div>
      </div>`;
  }

  return '';
}

// =====================================================================
// View 1: Alinhamento (Cenários, Composer, Bloco, Âncora & Prévia)
// =====================================================================
function renderScenarioPills() {
  const host = $('#scenario-pills');
  host.innerHTML = SCENARIOS.map((sc) => `
    <button type="button" class="chip" data-scenario="${esc(sc.id)}" aria-pressed="${state.activeScenarioId === sc.id}">
      ${esc(sc.pill)}
    </button>
  `).join('');
}

function syncComposerUI() {
  $('#comp-proj-tag').textContent = state.activeScenario.project;
  $('#comp-type-tag').textContent = `type: ${state.activeScenario.type}`;
  $('#prompt-input').value = state.promptText;
  $('#runner-select').value = state.runner;
  $('#turn-style-select').value = state.turnStyle;
  $('#turn-style-wrap').style.display = state.mode === 'questions' ? 'inline-flex' : 'none';

  $$('#mode-toggle button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
  });

  const btn = $('#submit-prompt-btn');
  if (state.mode === 'questions') {
    btn.innerHTML = 'Analisar e alinhar <span class="kbd">Ctrl ↵</span>';
  } else {
    btn.innerHTML = 'Executar direto <span class="kbd">Ctrl ↵</span>';
  }
  $('#reset-run-btn').hidden = state.phase === 'idle';
}

function renderAlignmentStage() {
  const stage = $('#alignment-stage');
  const sc = state.activeScenario;

  if (state.phase === 'idle') {
    stage.innerHTML = '';
    return;
  }

  if (state.phase === 'analyzing') {
    stage.innerHTML = `
      <section class="card analyzing-card">
        <div class="analyzing-head">
          <i class="led a"></i>
          <span>Investigando ${esc(sc.project)} com ${esc(state.runner)} antes de gerar código...</span>
        </div>
        <div class="scan-bar"></div>
        <div class="analyze-steps" id="analyze-steps-log"></div>
      </section>`;
    return;
  }

  if (state.phase === 'normal_executing' || state.phase === 'normal_done') {
    stage.innerHTML = '';
    return;
  }

  if (state.collapsed) {
    const { changed } = countAdjustments();
    const chips = [];
    for (const c of sc.alignment.controls) {
      const val = state.answers.controls[c.id];
      if (c.type === 'palette_compare') {
        const pal = c.palettes.find((p) => p.id === val) || c.palettes[0];
        chips.push(`<span class="anchor-chip"><i class="anchor-swatch" style="background:${pal.colors.accent}"></i>${esc(pal.name)}</span>`);
      } else {
        chips.push(`<span class="anchor-chip">${esc(getControlSummaryValue(c, val))}</span>`);
      }
    }
    if (changed > 0) {
      chips.push(`<span class="tag e">${changed} ${changed === 1 ? 'ajuste' : 'ajustes'}</span>`);
    }

    stage.innerHTML = `
      <section class="card anchor-bar">
        <div class="anchor-left">
          <span class="tag ok">Âncora viva</span>
          <div class="anchor-chips">${chips.join('')}</div>
        </div>
        <div class="anchor-actions">
          <button type="button" class="btn ghost sm" id="anchor-pin-btn">Fixar em .dev/memory/</button>
          <button type="button" class="btn ghost sm" id="anchor-json-btn">Ver prompt</button>
          <button type="button" class="btn sec sm" id="anchor-reedit-btn">Editar e regenerar</button>
        </div>
      </section>`;
    return;
  }

  // Bloco completo de Alinhamento (state.phase === 'aligning')
  const { changed } = countAdjustments();
  const statusText = changed === 0
    ? '0 ajustes · tudo pré-selecionado, confirme em 1 clique'
    : `${changed} ${changed === 1 ? 'ajuste feito' : 'ajustes feitos'} sobre os padrões`;

  const assumptionsHtml = sc.alignment.assumptions.map((a) => {
    const current = state.answers.assumptions[a.id];
    const edited = current !== state.answers.initialAssumptions[a.id];
    const isPinned = state.pins.some((p) => p.id === `assump-${a.id}`);
    const isEditing = state.editingAssumptionId === a.id;

    return `
      <div class="assumption-pill ${edited ? 'edited' : ''}">
        <div class="assumption-top">
          <span>${esc(a.label)}</span>
          <span class="assumption-src">${esc(a.source)}</span>
          ${edited ? '<span class="tag e" style="height:18px;font-size:10.5px;padding:0 6px">ajustado</span>' : ''}
          <div class="assumption-actions">
            <button type="button" class="mini-icon-btn ${isPinned ? 'pinned' : ''}" data-pin-assumption="${esc(a.id)}" title="Fixar na sessão" aria-label="Fixar premissa ${esc(a.label)}">
              <svg viewBox="0 0 16 16"><path d="M5.5 2.5h5l-.8 4 2.3 2v1.2H4V8.5l2.3-2zM8 9.7v4"/></svg>
            </button>
          </div>
        </div>
        ${isEditing
          ? `<input class="assumption-edit-input" data-assumption-input="${esc(a.id)}" value="${esc(current)}" aria-label="Editar ${esc(a.label)}">`
          : `<button type="button" class="assumption-val-btn" data-edit-assumption="${esc(a.id)}" title="Clique para editar">${esc(current)}</button>`
        }
      </div>`;
  }).join('');

  let skeletonHtml = '';
  if (state.turnStyle === 'skeleton' && typeof sc.skeletonTemplate === 'function') {
    const parts = sc.skeletonTemplate({
      assumptions: state.answers.assumptions,
      controls: Object.fromEntries(
        sc.alignment.controls.map((c) => [c.id, getControlSummaryValue(c, state.answers.controls[c.id])])
      )
    });
    skeletonHtml = `
      <div>
        <div class="sec-label">
          <h3>Esqueleto com lacunas editáveis</h3>
          <span>Clique numa pílula laranja para alternar ou ajustar direto na frase</span>
        </div>
        <div class="skeleton-box">
          ${parts.map((part) => {
            if (part.type === 'text') return esc(part.value);
            return `<button type="button" class="blank-chip" data-blank-kind="${esc(part.kind)}" data-blank-id="${esc(part.id)}">${esc(part.value)}</button>`;
          }).join('')}
        </div>
      </div>`;
  }

  const controlsHtml = sc.alignment.controls
    .map((c) => renderControlHtml(c, state.answers.controls[c.id], 'data-scope="main"', state.customInputs[c.id] || ''))
    .join('');

  stage.innerHTML = `
    <section class="card align-card">
      <div class="align-head">
        <div>
          <div class="align-title-row">
            <span class="tag e">Alinhamento pré-execução</span>
            <span class="tag ok">Schema Zod válido</span>
            <span class="mono muted">${esc(sc.project)} · ${esc(state.runner)}</span>
          </div>
          <p class="align-summary">${esc(sc.alignment.summary)}</p>
        </div>
        <button type="button" class="btn sec sm" id="align-view-json">Ver JSON</button>
      </div>

      <div class="align-body">
        ${skeletonHtml}
        <div>
          <div class="sec-label">
            <h3>O que estou assumindo (Feedforward)</h3>
            <span>Clique no valor para editar inline ou fixe no painel lateral</span>
          </div>
          <div class="assumptions-grid">${assumptionsHtml}</div>
        </div>

        <div>
          <div class="sec-label">
            <h3>O que quero confirmar com você</h3>
            <span>${sc.alignment.controls.length} controles declarativos pré-selecionados</span>
          </div>
          <div class="controls-stack">${controlsHtml}</div>
        </div>
      </div>

      <div class="align-foot">
        <div class="align-foot-status">
          <i class="led ${changed > 0 ? 'e' : 'ok'}"></i>
          <span>${esc(statusText)}</span>
        </div>
        <div class="align-foot-actions">
          <button type="button" class="btn ghost" id="skip-align-btn">Pular e gerar direto</button>
          <button type="button" class="btn go" id="confirm-align-btn">Confirmar e executar <span class="kbd">Ctrl ↵</span></button>
        </div>
      </div>
    </section>`;

  if (state.editingAssumptionId) {
    const inp = $(`[data-assumption-input="${state.editingAssumptionId}"]`);
    if (inp) {
      inp.focus();
      inp.select();
    }
  }
}

function buildLiveUiPreviewHtml() {
  const sc = state.activeScenario;
  const palCtrl = sc.alignment.controls.find((c) => c.type === 'palette_compare');
  const fontCtrl = sc.alignment.controls.find((c) => c.type === 'font_pair_compare');
  const layCtrl = sc.alignment.controls.find((c) => c.type === 'layout_preview_compare');
  const densCtrl = sc.alignment.controls.find((c) => c.type === 'tradeoff_slider');

  const pal = palCtrl?.palettes.find((p) => p.id === state.answers.controls[palCtrl.id]) || palCtrl?.palettes[0];
  const pair = fontCtrl?.pairs.find((f) => f.id === state.answers.controls[fontCtrl.id]) || fontCtrl?.pairs[0];
  const layId = state.answers.controls[layCtrl?.id] || 'split_editorial';
  const density = Number(state.answers.controls[densCtrl?.id] ?? 32);

  const audience = state.answers.assumptions.audience || state.answers.assumptions['c-stack'] || 'Equipes técnicas';
  const ctaText = state.answers.assumptions.cta || 'Reservar vaga';
  const pad = Math.round(28 - (density / 100) * 12);
  const gap = Math.round(18 - (density / 100) * 8);
  const isDense = density >= 55;
  const mutedInk = pal.id === 'noturno-preciso' ? 'rgba(239,238,232,.72)' : 'rgba(27,27,25,.68)';
  const ctaInk = pal.id === 'noturno-preciso' ? '#111214' : '#ffffff';

  const heroClass = layId === 'hero_centered' ? 'centered' : layId === 'bento_grid' ? 'bento' : 'split';
  const extraBlocks = isDense
    ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;font-size:11px;font-family:${pair.monoFont};opacity:.85">
         <span>4 trilhas técnicas</span><span>·</span><span>320 vagas</span><span>·</span><span>Check-in QR</span>
       </div>`
    : '';

  const sideScheduleCard = `
    <div class="lp-card" style="background:${pal.colors.surface};text-align:left">
      <div style="font:500 10.5px ${pair.monoFont};color:${pal.colors.accent};margin-bottom:6px">PRÓXIMA EDIÇÃO · 14 DEZ</div>
      <div style="font-family:${pair.headingFont};font-weight:${pair.headingWeight};font-size:15px;margin-bottom:8px">Arquitetura de Agentes em Produção</div>
      <div style="display:flex;flex-direction:column;gap:5px;font-size:11.5px;color:${mutedInk}">
        <div style="display:flex;justify-content:space-between"><span>09:30 · Abertura técnica</span><span style="font-family:${pair.monoFont}">Aud. A</span></div>
        <div style="display:flex;justify-content:space-between"><span>11:00 · GenUI Declarativa</span><span style="font-family:${pair.monoFont}">Sala 2</span></div>
        ${isDense ? `<div style="display:flex;justify-content:space-between"><span>14:30 · Avaliação empírica</span><span style="font-family:${pair.monoFont}">Lab 1</span></div>` : ''}
      </div>
    </div>`;

  const bentoCards = `
    <div class="lp-bento-grid" style="margin-top:${gap}px">
      <div class="lp-card" style="background:${pal.colors.surface}">
        <div style="font:500 10.5px ${pair.monoFont};color:${pal.colors.accent}">01 · AGENDA</div>
        <div style="font-size:12.5px;font-weight:600;margin-top:4px">Trilhas sincronizadas</div>
      </div>
      <div class="lp-card" style="background:${pal.colors.surface}">
        <div style="font:500 10.5px ${pair.monoFont};color:${pal.colors.accent}">02 · INGRESSOS</div>
        <div style="font-size:12.5px;font-weight:600;margin-top:4px">Lotes B2B sem atrito</div>
      </div>
      <div class="lp-card" style="background:${pal.colors.surface}">
        <div style="font:500 10.5px ${pair.monoFont};color:${pal.colors.accent}">03 · CHECK-IN</div>
        <div style="font-size:12.5px;font-weight:600;margin-top:4px">Credenciamento offline</div>
      </div>
    </div>`;

  return `
    <div class="lp" style="background:${pal.colors.bg};color:${pal.colors.text};font-family:${pair.bodyFont}">
      <div class="lp-nav">
        <strong style="font-family:${pair.headingFont};font-weight:${pair.headingWeight};letter-spacing:-.02em">Smart Events</strong>
        <div style="display:flex;gap:12px;align-items:center;font-size:11.5px;color:${mutedInk}">
          <span>Agenda</span>
          <span>Palestrantes</span>
          <span style="font-family:${pair.monoFont};color:${pal.colors.accent}">2026</span>
        </div>
      </div>
      <div style="padding:${pad}px 20px">
        <div class="lp-hero ${heroClass}" style="gap:${gap}px">
          <div style="display:flex;flex-direction:column;gap:${Math.max(8, gap - 4)}px;${layId === 'hero_centered' ? 'align-items:center;max-width:44ch' : ''}">
            <span style="display:inline-flex;align-self:${layId === 'hero_centered' ? 'center' : 'flex-start'};padding:2px 8px;border-radius:999px;font:500 10.5px ${pair.monoFont};background:${pal.colors.surface};border:1px solid rgba(127,127,127,.2)">
              Para ${esc(audience)}
            </span>
            <h2 style="margin:0;font-family:${pair.headingFont};font-weight:${pair.headingWeight};font-size:${layId === 'hero_centered' ? '26px' : '23px'};line-height:1.12;letter-spacing:-.025em">
              Encontros técnicos com organização previsível
            </h2>
            <p style="margin:0;font-size:13px;line-height:1.5;color:${mutedInk}">
              Centralize submissões, trilhas e credenciamento sem planilhas paralelas nem páginas genéricas.
            </p>
            ${extraBlocks}
            <div style="display:flex;gap:8px;align-items:center;margin-top:2px">
              <button type="button" class="lp-cta-btn" style="background:${pal.colors.accent};color:${ctaInk}">${esc(ctaText)}</button>
              <span style="font:500 11px ${pair.monoFont};color:${mutedInk}">Ver programa</span>
            </div>
          </div>
          ${layId === 'split_editorial' ? sideScheduleCard : ''}
        </div>
        ${layId === 'bento_grid' ? bentoCards : ''}
      </div>
    </div>`;
}

function buildEngWidgetPreviewHtml() {
  const pricing = state.answers.controls.pricing_store || 'local-json';
  const scopeVal = Number(state.answers.controls.refactor_scope ?? 25);
  const skill = state.answers.controls.ui_skill || 'superficie-tokens';

  return `
    <div style="padding:14px;background:var(--surface);display:flex;flex-direction:column;gap:12px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <strong style="font-size:13.5px">Sessões recentes · filtro por custo</strong>
        <span class="tag ok">${esc(skill)}</span>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <span class="chip" aria-pressed="true">Acima de US$ 0,40</span>
        <span class="chip" aria-pressed="false">Compactações &gt; 1</span>
        <span class="readout mono" style="margin-left:auto">fonte: ${esc(pricing)}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px">
        <div class="evi-row">
          <i class="led r"></i>
          <div><b>sess-9a4f · betterdev</b><br><small class="muted">3 compactações · 41,2k tokens · amplitude ${scopeVal}%</small></div>
          <span class="readout late">US$ 0,84</span>
        </div>
        <div class="evi-row">
          <i class="led ok"></i>
          <div><b>sess-4b12 · smart-events</b><br><small class="muted">0 compactações · 14,6k tokens · alinhado</small></div>
          <span class="readout ok">US$ 0,21</span>
        </div>
      </div>
    </div>`;
}

function renderExecutionStage(pulsePreview = false) {
  const stage = $('#execution-stage');
  const sc = state.activeScenario;

  if (state.phase === 'idle' || state.phase === 'analyzing' || state.phase === 'aligning') {
    stage.innerHTML = '';
    return;
  }

  // Modo Normal (sem alinhamento)
  if (state.phase === 'normal_executing' || state.phase === 'normal_done') {
    const running = state.phase === 'normal_executing';
    const norm = sc.normalOutcome;
    stage.innerHTML = `
      <div class="exec-grid">
        <section class="card exec-card">
          <div class="exec-head">
            <div style="display:flex;align-items:center;gap:8px">
              <i class="led ${running ? 'a' : 'w'}"></i>
              <b>${running ? 'Gerando em modo Normal (one-shot)...' : 'Gerado sem alinhamento prévio'}</b>
            </div>
            <span class="readout late">${fmtTokens(norm.tokens)} tok + ~${fmtTokens(norm.reworkTokens)} retrabalho</span>
          </div>
          <div class="track">
            <i class="${running ? 'a' : 'c'}"></i>
            <i class="${running ? '' : 'e'}"></i>
          </div>
          <div class="stream-log">
            <div class="line">[${esc(state.runner)}] prompt subespecificado recebido</div>
            <div class="line">[modelo] preenchendo lacunas com padrões genéricos...</div>
            ${running ? '<div class="line">[stream] escrevendo artefato completo sem confirmação prévia...</div>' : `<div class="line">[concluído] ${norm.turns} turnos estimados para corrigir desvios</div>`}
          </div>
          ${running ? '' : `
            <div class="normal-warn-card">
              <b>3 suposições silenciosas que exigem retrabalho</b>
              <div class="normal-warn-list">
                ${norm.silentGuesses.map((g) => `<span>· ${esc(g)}</span>`).join('')}
              </div>
            </div>
            <div class="exec-foot">
              <span class="muted" style="font-size:12.5px">Compare o mesmo pedido passando pelo turno declarativo.</span>
              <button type="button" class="btn go" id="compare-aligned-btn">Comparar com Alinhar antes</button>
            </div>
          `}
        </section>

        <section class="card preview-card">
          <div class="preview-toolbar">
            <strong style="font-size:13px">Saída genérica (Modo Normal)</strong>
            <span class="tag r">Sem alinhamento</span>
          </div>
          <div class="preview-body">
            <div class="preview-frame" style="background:#ffffff;color:#1e293b;padding:22px;font-family:system-ui,sans-serif">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
                <b style="color:#2563eb">Landing Genérica</b>
                <span style="font-size:12px;color:#64748b">Menu · Sobre · Contato</span>
              </div>
              <h3 style="margin:0 0 8px;font-size:20px">Bem-vindo à nossa plataforma</h3>
              <p style="margin:0 0 14px;font-size:13px;color:#64748b">Solução completa e moderna para otimizar seus resultados com alta eficiência.</p>
              <span style="display:inline-block;padding:8px 14px;border-radius:6px;background:#2563eb;color:#fff;font-size:12.5px">Começar agora</span>
            </div>
          </div>
        </section>
      </div>`;
    return;
  }

  // Modo Alinhado (executing | done)
  const running = state.phase === 'executing';
  const totalTok = sc.alignedTokens.alignment + sc.alignedTokens.generation;
  const savedTok = Math.max(0, (sc.normalOutcome.tokens + sc.normalOutcome.reworkTokens) - totalTok);

  let previewBodyHtml = '';
  if (sc.type === 'ui') {
    previewBodyHtml = `
      <div class="preview-toolbar">
        <strong style="font-size:13px">Prévia ao vivo · ${esc(sc.project)}</strong>
        <div class="segmented" id="preview-device-seg" role="group" aria-label="Tamanho da prévia">
          <button data-dev="desktop" aria-pressed="${state.previewDevice === 'desktop'}">Desktop</button>
          <button data-dev="mobile" aria-pressed="${state.previewDevice === 'mobile'}">Mobile</button>
        </div>
      </div>
      <div class="preview-body">
        <div class="preview-frame ${state.previewDevice === 'mobile' ? 'mobile' : ''}">
          ${buildLiveUiPreviewHtml()}
        </div>
      </div>`;
  } else {
    const showWidget = sc.id === 'eng-costs' && state.engPreviewTab === 'widget';
    previewBodyHtml = `
      <div class="preview-toolbar">
        <strong style="font-size:13px">Saída sincronizada · ${esc(sc.project)}</strong>
        <div class="segmented" id="eng-preview-tabs" role="group" aria-label="Modo de prévia">
          <button data-eptab="artifact" aria-pressed="${!showWidget}">Artefato .dev/</button>
          ${sc.id === 'eng-costs' ? `<button data-eptab="widget" aria-pressed="${showWidget}">Prévia do widget</button>` : ''}
        </div>
      </div>
      <div class="preview-body" style="display:block">
        ${showWidget ? `<div class="preview-frame">${buildEngWidgetPreviewHtml()}</div>` : `<pre class="yaml-pre">${esc(buildDevFrontmatter())}</pre>`}
      </div>`;
  }

  stage.innerHTML = `
    <div class="exec-grid">
      <section class="card exec-card">
        <div class="exec-head">
          <div style="display:flex;align-items:center;gap:8px">
            <i class="led ${running ? 'a' : state.approved ? 'ok' : 'e'}"></i>
            <b>${running ? 'Executando com contexto alinhado...' : state.approved ? 'Entrega aprovada por você' : 'Entregue · aguardando você'}</b>
          </div>
          <span class="readout ok">-${fmtTokens(savedTok)} tok vs. Normal</span>
        </div>

        <div class="track">
          <i class="c"></i>
          <i class="${running ? 'a' : state.approved ? 'c' : 'e'}"></i>
        </div>

        <div class="stream-log">
          <div class="line">[alinhamento] ${fmtNum(sc.alignedTokens.alignment)} tokens · 0 suposições silenciosas</div>
          <div class="line">[${esc(state.runner)}] aplicando premissas + controles declarativos...</div>
          ${running
            ? '<div class="line">[stream] gerando artefato e executando verify...</div>'
            : `<div class="line">[verify] 0 erros de tipo · testes aprovados (${fmtNum(sc.alignedTokens.generation)} tokens)</div>`
          }
        </div>

        ${running ? '' : `
          <div class="evi">
            <div class="evi-row">
              <i class="led ok"></i>
              <div><b>Verificação automática (auto)</b><br><small class="muted">Contrato Zod + checks do projeto passaram em 1º turno</small></div>
              <span class="tag ok">Passou</span>
            </div>
            <div class="evi-row">
              <i class="led ${state.approved ? 'ok' : 'e'}"></i>
              <div><b>Conferência humana</b><br><small class="muted">${state.approved ? 'Commit marcado com Plan-Approve pelo humano' : 'Revise a prévia ao lado ou ajuste a âncora acima'}</small></div>
              <span class="tag ${state.approved ? '' : 'e'}">${state.approved ? 'Concluída' : 'Aguardando'}</span>
            </div>
          </div>

          <div class="exec-foot">
            <span class="mono muted" style="font-size:11.5px">Total: ${fmtTokens(totalTok)} tok</span>
            ${state.approved
              ? '<span class="tag">Registrado na telemetria</span>'
              : '<button type="button" class="btn go" id="approve-delivery-btn">Aprovar entrega</button>'
            }
          </div>
        `}
      </section>

      <section class="card preview-card ${pulsePreview ? 'updated' : ''}" id="live-preview-card">
        ${previewBodyHtml}
      </section>
    </div>`;

  if (pulsePreview) {
    setTimeout(() => $('#live-preview-card')?.classList.remove('updated'), 900);
  }
}

// =====================================================================
// Fluxo de Execução (Normal & Alinhar antes)
// =====================================================================
function logTelemetryRun(mode, skipped = false) {
  state.runCounter += 1;
  const sc = state.activeScenario;
  const { changed, total } = countAdjustments();
  if (mode === 'normal') {
    state.telemetry.unshift({
      id: `live-${state.runCounter}`,
      date: nowTimeLabel(),
      project: sc.project,
      mode: 'normal',
      prompt: state.promptText.slice(0, 38) + (state.promptText.length > 38 ? '...' : ''),
      alignmentTokens: 0,
      generationTokens: sc.normalOutcome.tokens,
      reworkTokens: sc.normalOutcome.reworkTokens,
      alignmentMs: 0,
      turns: sc.normalOutcome.turns,
      defaultsAccepted: 0,
      defaultsTotal: 0,
      firstTry: false
    });
  } else {
    state.telemetry.unshift({
      id: `live-${state.runCounter}`,
      date: nowTimeLabel(),
      project: sc.project,
      mode: 'questions',
      prompt: state.promptText.slice(0, 38) + (state.promptText.length > 38 ? '...' : ''),
      alignmentTokens: skipped ? 420 : sc.alignedTokens.alignment,
      generationTokens: sc.alignedTokens.generation,
      reworkTokens: skipped ? 2100 : 0,
      alignmentMs: skipped ? 540 : 1080,
      turns: skipped ? 2 : 1,
      defaultsAccepted: Math.max(0, total - changed),
      defaultsTotal: total,
      firstTry: !skipped
    });
  }
}

function submitPrompt() {
  clearTimers();
  const raw = $('#prompt-input').value.trim();
  if (!raw) {
    showToast('Digite um pedido antes de enviar');
    return;
  }
  state.promptText = raw;

  // Se o texto não bate com o cenário ativo, cria um cenário dinâmico
  if (raw !== state.activeScenario.prompt) {
    const custom = buildCustomAlignment(raw);
    state.activeScenario = custom;
    state.activeScenarioId = custom.id;
    initScenarioAnswers(custom);
    renderScenarioPills();
    syncComposerUI();
  }

  state.collapsed = false;
  state.approved = false;

  if (state.mode === 'normal') {
    state.phase = 'normal_executing';
    updateSideStatus('a', 'Executando em modo Normal');
    syncComposerUI();
    renderAlignmentStage();
    renderExecutionStage();

    timers.push(setTimeout(() => {
      state.phase = 'normal_done';
      updateSideStatus('w', 'Saída genérica com suposições');
      logTelemetryRun('normal');
      renderExecutionStage();
      if (state.drawerOpen) renderDrawer();
    }, 950));
    return;
  }

  // Modo Alinhar antes
  state.phase = 'analyzing';
  updateSideStatus('a', 'Analisando repositório');
  syncComposerUI();
  renderAlignmentStage();
  renderExecutionStage();

  const steps = state.activeScenario.analyzeSteps;
  const logEl = $('#analyze-steps-log');
  steps.forEach((line, idx) => {
    timers.push(setTimeout(() => {
      if (!logEl) return;
      const div = document.createElement('div');
      div.className = 'step-line done';
      div.textContent = `> ${line}`;
      logEl.appendChild(div);
    }, idx * 210 + 70));
  });

  timers.push(setTimeout(() => {
    state.phase = 'aligning';
    updateSideStatus('e', 'Aguardando confirmação');
    renderAlignmentStage();
    if (state.drawerOpen) renderDrawer();
  }, 760));
}

function confirmAlignment(skipped = false, isRegenerate = false) {
  clearTimers();
  state.collapsed = true;
  state.approved = false;
  state.phase = 'executing';
  updateSideStatus('a', 'Gerando artefato alinhado');
  renderAlignmentStage();
  renderExecutionStage();

  timers.push(setTimeout(() => {
    state.phase = 'done';
    updateSideStatus('e', 'Entrega aguardando você');
    if (!isRegenerate) logTelemetryRun('questions', skipped);
    renderExecutionStage(isRegenerate);
    if (state.drawerOpen) renderDrawer();
    showToast(isRegenerate ? 'Artefato regenerado com as novas escolhas' : 'Entrega pronta para sua aprovação');
  }, 850));
}

// =====================================================================
// View 2: Paradas ACP
// =====================================================================
function renderParadas() {
  const list = $('#paradas-list');
  const allDone = state.paradas.every((p) => p.status === 'done');
  $('#restore-paradas-btn').hidden = !allDone && state.paradas.some((p) => p.status === 'waiting');

  list.innerHTML = state.paradas.map((p) => {
    const ans = state.paradaAnswers[p.id];
    const isWaiting = p.status === 'waiting';
    const isRunning = p.status === 'running';
    const isDone = p.status === 'done';

    const statusTag = isWaiting
      ? `<span class="tag e">${esc(p.reasonTag)}</span>`
      : isRunning
        ? '<span class="tag a">Retomando via ACP</span>'
        : '<span class="tag ok">Entregue · aguardando você</span>';

    return `
      <article class="card parada-card ${p.status}">
        <div class="parada-top">
          <i class="led ${isWaiting ? 'e' : isRunning ? 'a' : 'ok'}"></i>
          <b>${esc(p.project)} · <span class="mono">${esc(p.phase)}</span></b>
          ${statusTag}
          <span class="mono muted" style="margin-left:auto">${esc(p.branch)} · ${esc(p.runner)} · ${esc(p.elapsed)}</span>
        </div>

        <p style="font-size:14px;color:var(--ink)">${esc(p.alignment.summary)}</p>

        <div class="stream-log">
          ${(isDone ? [...p.streamTail, ...p.resumeLines] : p.streamTail).map((line) => `<div class="line">${esc(line)}</div>`).join('')}
        </div>

        ${isWaiting ? `
          <div class="assumptions-grid">
            ${p.alignment.assumptions.map((a) => `
              <div class="assumption-pill">
                <div class="assumption-top">
                  <span>${esc(a.label)}</span>
                  <span class="assumption-src">${esc(a.source)}</span>
                </div>
                <span style="font-size:13px;font-weight:500">${esc(ans.assumptions[a.id])}</span>
              </div>
            `).join('')}
          </div>
          <div class="controls-stack">
            ${p.alignment.controls.map((c) => renderControlHtml(c, ans.controls[c.id], `data-scope="parada" data-parada-id="${esc(p.id)}"`)).join('')}
          </div>
          <div class="exec-foot">
            <span class="muted" style="font-size:12.5px">Ao confirmar, o runner ACP retoma exatamente da linha onde pausou.</span>
            <button type="button" class="btn go" data-resume-parada="${esc(p.id)}">Responder e retomar</button>
          </div>
        ` : ''}
      </article>`;
  }).join('');
}

// =====================================================================
// View 3: Catálogo (7 Controles + Inspetor ao Vivo)
// =====================================================================
function renderCatalog() {
  const host = $('#catalog-controls');
  const uiScenario = SCENARIOS[0];
  const engScenario = SCENARIOS[1];

  const catalogCtrls = [
    { key: 'single_select', ctrl: engScenario.alignment.controls[0] },
    { key: 'multi_select', ctrl: engScenario.alignment.controls[2] },
    { key: 'tradeoff_slider', ctrl: uiScenario.alignment.controls[3] },
    { key: 'palette_compare', ctrl: uiScenario.alignment.controls[0] },
    { key: 'font_pair_compare', ctrl: uiScenario.alignment.controls[1] },
    { key: 'layout_preview_compare', ctrl: uiScenario.alignment.controls[2] }
  ];

  host.innerHTML = catalogCtrls.map(({ key, ctrl }) => `
    <section class="card catalog-item" data-catalog-card="${esc(key)}">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="mono tag ${state.catalogSelected === key ? 'e' : ''}">${esc(key)}</span>
        <span class="muted" style="font-size:12px">${esc(CATALOG_SCHEMA_MAP[key])}</span>
      </div>
      ${renderControlHtml({ ...ctrl, id: key }, state.catalogAnswers[key], 'data-scope="catalog"')}
    </section>
  `).join('') + `
    <section class="card catalog-item" data-catalog-card="assumptions">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
        <span class="mono tag ${state.catalogSelected === 'assumptions' ? 'e' : ''}">assumptions (feedforward)</span>
        <span class="muted" style="font-size:12px">${esc(CATALOG_SCHEMA_MAP.assumptions)}</span>
      </div>
      <div class="assumption-pill">
        <div class="assumption-top">
          <span>Público-alvo</span>
          <span class="assumption-src">inferido</span>
        </div>
        <input class="assumption-edit-input" style="box-shadow:none;background:var(--panel)" id="catalog-assump-input" value="${esc(state.catalogAnswers.assumptions.cat1)}" aria-label="Exemplo de premissa editável">
      </div>
    </section>`;

  renderCatalogInspector();
}

function renderCatalogInspector() {
  const key = state.catalogSelected;
  const val = state.catalogAnswers[key];
  const payload = {
    type: key,
    schema: 'AlignmentControlSchema.parse(payload)',
    value: val
  };

  $('#catalog-inspector').innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
      <h2 style="font-size:14px;font-weight:600">Contrato ao vivo</h2>
      <span class="tag ok">Zod válido</span>
    </div>
    <p class="muted" style="font-size:12.5px">Controle selecionado: <span class="mono">${esc(key)}</span></p>
    <pre class="yaml-pre">${esc(JSON.stringify(payload, null, 2))}</pre>
    <div style="font-size:12px;color:var(--ink2);background:var(--panel2);padding:10px 12px;border-radius:var(--r-md)">
      <b>Regra de fallback:</b> se o parsing falhar ou <code>controls: []</code>, o harness cai silenciosamente para o modelo de execução sem travar o fluxo.
    </div>`;
}

// =====================================================================
// View 4: Telemetria
// =====================================================================
function renderTelemetry() {
  const normalRuns = state.telemetry.filter((t) => t.mode === 'normal');
  const qRuns = state.telemetry.filter((t) => t.mode === 'questions');

  const avg = (arr, fn) => arr.length ? arr.reduce((s, x) => s + fn(x), 0) / arr.length : 0;

  const normAvgTotal = avg(normalRuns, (x) => x.generationTokens + x.reworkTokens);
  const normAvgGen = avg(normalRuns, (x) => x.generationTokens);
  const normAvgRew = avg(normalRuns, (x) => x.reworkTokens);

  const qAvgTotal = avg(qRuns, (x) => x.alignmentTokens + x.generationTokens + x.reworkTokens);
  const qAvgAlign = avg(qRuns, (x) => x.alignmentTokens);
  const qAvgGen = avg(qRuns, (x) => x.generationTokens);
  const qAvgRew = avg(qRuns, (x) => x.reworkTokens);

  const savingsPct = normAvgTotal > 0 ? Math.round(((normAvgTotal - qAvgTotal) / normAvgTotal) * 100) : 0;
  const avgTurnsNorm = avg(normalRuns, (x) => x.turns).toFixed(1).replace('.', ',');
  const avgTurnsQ = avg(qRuns, (x) => x.turns).toFixed(1).replace('.', ',');

  const totalDefAccepted = qRuns.reduce((s, x) => s + x.defaultsAccepted, 0);
  const totalDefAll = qRuns.reduce((s, x) => s + x.defaultsTotal, 0);
  const acceptPct = totalDefAll > 0 ? Math.round((totalDefAccepted / totalDefAll) * 100) : 0;
  const avgAlignMs = Math.round(avg(qRuns, (x) => x.alignmentMs));
  const firstTryQ = qRuns.length ? Math.round((qRuns.filter((x) => x.firstTry).length / qRuns.length) * 100) : 0;

  $('#tel-instr').innerHTML = `
    <div>
      <small>Economia líquida de tokens</small>
      <b class="ok">-${savingsPct}%</b>
      <span class="sub">${fmtTokens(qAvgTotal)} vs ${fmtTokens(normAvgTotal)} por tarefa</span>
    </div>
    <div>
      <small>Turnos até aprovação</small>
      <b>${avgTurnsQ}</b>
      <span class="sub">contra ${avgTurnsNorm} no modo Normal</span>
    </div>
    <div>
      <small>Padrões aceitos sem edição</small>
      <b class="human">${acceptPct}%</b>
      <span class="sub">${totalDefAccepted} de ${totalDefAll} suposições/controles</span>
    </div>
    <div>
      <small>Latência média do bloco</small>
      <b class="ai">${avgAlignMs} ms</b>
      <span class="sub">${firstTryQ}% aprovados no 1º turno</span>
    </div>`;

  const maxBar = Math.max(normAvgTotal, qAvgTotal, 1);
  const pct = (v) => `${Math.round((v / maxBar) * 100)}%`;

  $('#tel-bars').innerHTML = `
    <div class="card-h">
      <h2>Consumo médio por tarefa</h2>
      <span class="aside">Alinhamento · Geração · Retrabalho</span>
    </div>
    <div class="bar-group">
      <div class="stacked-row">
        <div class="stacked-head"><b>Modo Normal (one-shot)</b><span class="mono">${fmtNum(normAvgTotal)} tok</span></div>
        <div class="stacked-track">
          <div class="seg-gen" style="width:${pct(normAvgGen)}" title="Geração"></div>
          <div class="seg-rework" style="width:${pct(normAvgRew)}" title="Retrabalho"></div>
        </div>
        <span class="muted" style="font-size:12px">Geração: ${fmtNum(normAvgGen)} · Retrabalho médio: ${fmtNum(normAvgRew)}</span>
      </div>

      <div class="stacked-row">
        <div class="stacked-head"><b>Alinhar antes (Questions Mode)</b><span class="mono">${fmtNum(qAvgTotal)} tok</span></div>
        <div class="stacked-track">
          <div class="seg-align" style="width:${pct(qAvgAlign)}" title="Alinhamento"></div>
          <div class="seg-gen" style="width:${pct(qAvgGen)}" title="Geração"></div>
          <div class="seg-rework" style="width:${pct(qAvgRew)}" title="Retrabalho"></div>
        </div>
        <span class="muted" style="font-size:12px">Alinhamento: ${fmtNum(qAvgAlign)} · Geração: ${fmtNum(qAvgGen)} · Retrabalho: ${fmtNum(qAvgRew)}</span>
      </div>
    </div>`;

  $('#tel-breakdown').innerHTML = `
    <div class="card-h">
      <h2>Resumo operacional da sessão</h2>
      <span class="tag ok">${state.telemetry.length} execuções</span>
    </div>
    <div class="bar-group" style="gap:10px">
      <div class="evi-row">
        <i class="led ok"></i>
        <div><b>Base pronta para estudo empírico</b><br><small class="muted">Cada turno executado na aba Alinhamento entra ao vivo nesta tabela.</small></div>
        <span class="readout ok">local</span>
      </div>
      <div class="evi-row">
        <i class="led e"></i>
        <div><b>Pins ativos na sessão</b><br><small class="muted">${state.pins.length} preferências persistidas entre turnos</small></div>
        <span class="readout">${state.pins.length}</span>
      </div>
    </div>`;

  $('#tel-table-card').innerHTML = `
    <div class="card-h">
      <h2>Histórico de turnos</h2>
      <span class="aside">Mais recentes primeiro</span>
    </div>
    <table class="tbl">
      <thead>
        <tr>
          <th>Quando</th>
          <th>Projeto</th>
          <th>Modo</th>
          <th>Tarefa</th>
          <th>Tokens totais</th>
          <th>Turnos</th>
          <th>1º turno</th>
        </tr>
      </thead>
      <tbody>
        ${state.telemetry.map((r) => {
          const sum = r.alignmentTokens + r.generationTokens + r.reworkTokens;
          return `
            <tr>
              <td class="mono muted">${esc(r.date)}</td>
              <td class="mono">${esc(r.project)}</td>
              <td><span class="tag ${r.mode === 'questions' ? 'e' : ''}">${r.mode === 'questions' ? 'Alinhar antes' : 'Normal'}</span></td>
              <td>${esc(r.prompt)}</td>
              <td class="mono">${fmtNum(sum)}</td>
              <td class="mono">${r.turns}</td>
              <td><span class="tag ${r.firstTry ? 'ok' : 'r'}">${r.firstTry ? 'Sim' : 'Retrabalho'}</span></td>
            </tr>`;
        }).join('')}
      </tbody>
    </table>`;
}

// =====================================================================
// Gaveta Inspetor JSON / Prompt / Frontmatter
// =====================================================================
function openDrawer(tab = state.drawerTab) {
  state.drawerOpen = true;
  state.drawerTab = tab;
  $('#app').classList.add('drawer-open');
  $('#inspect-btn').setAttribute('aria-pressed', 'true');
  renderDrawer();
}

function closeDrawer() {
  state.drawerOpen = false;
  $('#app').classList.remove('drawer-open');
  $('#inspect-btn').setAttribute('aria-pressed', 'false');
}

function renderDrawer() {
  $$('#drawer-tabs button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.dtab === state.drawerTab));
  });
  let content = '';
  if (state.drawerTab === 'json') content = JSON.stringify(buildAlignmentJson(), null, 2);
  else if (state.drawerTab === 'prompt') content = buildEnrichedPrompt();
  else content = buildDevFrontmatter();

  $('#drawer-body').innerHTML = `<pre class="yaml-pre">${esc(content)}</pre>`;
}

// =====================================================================
// Eventos e Interações
// =====================================================================
function selectScenario(id) {
  clearTimers();
  const sc = SCENARIOS.find((s) => s.id === id) || SCENARIOS[0];
  state.activeScenarioId = sc.id;
  state.activeScenario = sc;
  state.promptText = sc.prompt;
  state.runner = sc.runner;
  state.phase = 'idle';
  state.collapsed = false;
  state.approved = false;
  initScenarioAnswers(sc);
  updateSideStatus('ok', 'Pronto para alinhar');
  renderScenarioPills();
  syncComposerUI();
  renderAlignmentStage();
  renderExecutionStage();
  if (state.drawerOpen) renderDrawer();
}

function handleControlSelection(target) {
  const scope = target.dataset.scope;
  const ctrlId = target.dataset.ctrlId;
  const multiId = target.dataset.multiId;
  const val = target.dataset.val;

  if (scope === 'main') {
    if (ctrlId) state.answers.controls[ctrlId] = val;
    if (multiId) {
      const cur = new Set(state.answers.controls[multiId] || []);
      if (cur.has(val)) cur.delete(val);
      else cur.add(val);
      state.answers.controls[multiId] = [...cur];
    }
    renderAlignmentStage();
    if (state.drawerOpen) renderDrawer();
  } else if (scope === 'parada') {
    const pid = target.dataset.paradaId;
    const ans = state.paradaAnswers[pid];
    if (ctrlId) ans.controls[ctrlId] = val;
    if (multiId) {
      const cur = new Set(ans.controls[multiId] || []);
      if (cur.has(val)) cur.delete(val);
      else cur.add(val);
      ans.controls[multiId] = [...cur];
    }
    renderParadas();
  } else if (scope === 'catalog') {
    const key = ctrlId || multiId;
    state.catalogSelected = key;
    if (ctrlId) state.catalogAnswers[key] = val;
    if (multiId) {
      const cur = new Set(state.catalogAnswers[key] || []);
      if (cur.has(val)) cur.delete(val);
      else cur.add(val);
      state.catalogAnswers[key] = [...cur];
    }
    renderCatalog();
  }
}

document.addEventListener('click', (e) => {
  const navBtn = e.target.closest('.nav button[data-go]');
  if (navBtn) {
    setView(navBtn.dataset.go);
    return;
  }

  const themeBtn = e.target.closest('.theme button[data-theme]');
  if (themeBtn) {
    applyTheme(themeBtn.dataset.theme);
    return;
  }

  const scenBtn = e.target.closest('[data-scenario]');
  if (scenBtn) {
    selectScenario(scenBtn.dataset.scenario);
    return;
  }

  const modeBtn = e.target.closest('#mode-toggle button[data-mode]');
  if (modeBtn) {
    state.mode = modeBtn.dataset.mode;
    syncComposerUI();
    return;
  }

  if (e.target.closest('#submit-prompt-btn')) {
    submitPrompt();
    return;
  }

  if (e.target.closest('#reset-run-btn') || e.target.closest('#ws-reset')) {
    selectScenario(SCENARIOS.some((s) => s.id === state.activeScenarioId) ? state.activeScenarioId : SCENARIOS[0].id);
    showToast('Cenário reiniciado');
    return;
  }

  const unpinBtn = e.target.closest('[data-unpin]');
  if (unpinBtn) {
    const p = state.pins.find((x) => x.id === unpinBtn.dataset.unpin);
    if (p) togglePin(p.id, p.label, p.value);
    return;
  }

  const pinAssumpBtn = e.target.closest('[data-pin-assumption]');
  if (pinAssumpBtn) {
    const id = pinAssumpBtn.dataset.pinAssumption;
    const a = state.activeScenario.alignment.assumptions.find((x) => x.id === id);
    if (a) togglePin(`assump-${id}`, a.label, state.answers.assumptions[id]);
    return;
  }

  const editAssumpBtn = e.target.closest('[data-edit-assumption]');
  if (editAssumpBtn) {
    state.editingAssumptionId = editAssumpBtn.dataset.editAssumption;
    renderAlignmentStage();
    return;
  }

  const blankBtn = e.target.closest('[data-blank-id]');
  if (blankBtn) {
    const { blankKind, blankId } = blankBtn.dataset;
    if (blankKind === 'assumption') {
      state.editingAssumptionId = blankId;
      renderAlignmentStage();
    } else {
      const ctrl = state.activeScenario.alignment.controls.find((c) => c.id === blankId);
      if (ctrl && ctrl.options?.length) {
        const idx = ctrl.options.findIndex((o) => o.id === state.answers.controls[blankId]);
        const next = ctrl.options[(idx + 1) % ctrl.options.length];
        state.answers.controls[blankId] = next.id;
        renderAlignmentStage();
      } else if (ctrl && (ctrl.palettes || ctrl.pairs || ctrl.layouts)) {
        const arr = ctrl.palettes || ctrl.pairs || ctrl.layouts;
        const idx = arr.findIndex((o) => o.id === state.answers.controls[blankId]);
        const next = arr[(idx + 1) % arr.length];
        state.answers.controls[blankId] = next.id;
        renderAlignmentStage();
      }
    }
    return;
  }

  const optTarget = e.target.closest('[data-ctrl-id], [data-multi-id]');
  if (optTarget) {
    handleControlSelection(optTarget);
    return;
  }

  if (e.target.closest('#confirm-align-btn')) {
    const wasRegenerate = state.telemetry.some((t) => t.id === `live-${state.runCounter}` && t.mode === 'questions');
    confirmAlignment(false, wasRegenerate);
    return;
  }

  if (e.target.closest('#skip-align-btn')) {
    confirmAlignment(true, false);
    return;
  }

  if (e.target.closest('#anchor-reedit-btn')) {
    state.collapsed = false;
    state.phase = 'aligning';
    updateSideStatus('e', 'Editando alinhamento');
    renderAlignmentStage();
    return;
  }

  if (e.target.closest('#anchor-pin-btn')) {
    const sc = state.activeScenario;
    const summary = sc.alignment.controls.map((c) => getControlSummaryValue(c, state.answers.controls[c.id])).slice(0, 2).join(' · ');
    togglePin(`mem-${sc.project}`, `${sc.project} (${sc.type})`, summary);
    showToast('Preferência salva em .dev/memory/');
    return;
  }

  if (e.target.closest('#anchor-json-btn')) {
    openDrawer('prompt');
    return;
  }

  if (e.target.closest('#align-view-json') || e.target.closest('#bar-inspect-btn') || e.target.closest('#inspect-btn')) {
    if (state.drawerOpen && e.target.closest('#inspect-btn')) closeDrawer();
    else openDrawer();
    return;
  }

  if (e.target.closest('#drawer-close') || e.target.closest('#scrim')) {
    closeDrawer();
    return;
  }

  const dtab = e.target.closest('#drawer-tabs button[data-dtab]');
  if (dtab) {
    state.drawerTab = dtab.dataset.dtab;
    renderDrawer();
    return;
  }

  if (e.target.closest('#drawer-copy-btn')) {
    const txt = $('#drawer-body').textContent || '';
    navigator.clipboard?.writeText(txt).catch(() => {});
    showToast('Conteúdo copiado para a área de transferência');
    return;
  }

  const devBtn = e.target.closest('#preview-device-seg button[data-dev]');
  if (devBtn) {
    state.previewDevice = devBtn.dataset.dev;
    renderExecutionStage();
    return;
  }

  const epBtn = e.target.closest('#eng-preview-tabs button[data-eptab]');
  if (epBtn) {
    state.engPreviewTab = epBtn.dataset.eptab;
    renderExecutionStage();
    return;
  }

  if (e.target.closest('#approve-delivery-btn')) {
    state.approved = true;
    updateSideStatus('ok', 'Entrega aprovada');
    renderExecutionStage();
    showToast('Entrega aprovada · commit 8f4a2c1');
    return;
  }

  if (e.target.closest('#compare-aligned-btn')) {
    state.mode = 'questions';
    syncComposerUI();
    submitPrompt();
    return;
  }

  const resumeBtn = e.target.closest('[data-resume-parada]');
  if (resumeBtn) {
    const pid = resumeBtn.dataset.resumeParada;
    const p = state.paradas.find((x) => x.id === pid);
    if (!p) return;
    p.status = 'running';
    renderParadas();
    timers.push(setTimeout(() => {
      p.status = 'done';
      updateParadasBadge();
      renderParadas();
      showToast(`Execução retomada e entregue em ${p.project}`);
    }, 950));
    return;
  }

  if (e.target.closest('#restore-paradas-btn')) {
    state.paradas = structuredClone(INITIAL_PARADAS);
    updateParadasBadge();
    renderParadas();
    showToast('Paradas de exemplo restauradas');
    return;
  }

  if (e.target.closest('#export-telemetry-btn')) {
    const blob = new Blob([JSON.stringify(state.telemetry, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'builderdev-alinhamento-telemetria.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Telemetria exportada em JSON');
    return;
  }

  // Tour guiado
  if (e.target.closest('#tour-btn')) {
    state.tourOpen = !state.tourOpen;
    $('#tour-panel').classList.toggle('on', state.tourOpen);
    $('#tour-btn').setAttribute('aria-pressed', String(state.tourOpen));
    return;
  }
  if (e.target.closest('#tour-close')) {
    state.tourOpen = false;
    $('#tour-panel').classList.remove('on');
    $('#tour-btn').setAttribute('aria-pressed', 'false');
    return;
  }

  const tourJump = e.target.closest('[data-tour-action]');
  if (tourJump) {
    const act = tourJump.dataset.tourAction;
    if (act === 'run-ui') {
      setView('alinhamento');
      selectScenario('ui-landing');
      state.mode = 'questions';
      syncComposerUI();
      submitPrompt();
    } else if (act === 'compare-normal') {
      setView('alinhamento');
      selectScenario('ui-landing');
      state.mode = 'normal';
      syncComposerUI();
      submitPrompt();
    } else if (act === 'goto-paradas') {
      setView('paradas');
    } else if (act === 'goto-catalogo') {
      setView('catalogo');
    } else if (act === 'goto-telemetria') {
      setView('telemetria');
    }
  }
});

// Input handlers (sliders, textarea, inline assumption edit, custom inputs)
document.addEventListener('input', (e) => {
  if (e.target.id === 'prompt-input') {
    state.promptText = e.target.value;
    return;
  }

  const sliderId = e.target.dataset?.sliderId;
  if (sliderId) {
    const val = Number(e.target.value);
    const scope = e.target.dataset.scope;
    const container = e.target.closest('.slider-wrap');
    if (scope === 'main') {
      state.answers.controls[sliderId] = val;
      const ctrl = state.activeScenario.alignment.controls.find((c) => c.id === sliderId);
      if (ctrl && container) {
        container.querySelector(`[data-slider-readout="${sliderId}"]`).textContent = fuzzyLabel(val, ctrl.leftLabel, ctrl.rightLabel);
        container.querySelector(`[data-slider-num="${sliderId}"]`).textContent = `${val}%`;
      }
      if (state.drawerOpen) renderDrawer();
    } else if (scope === 'parada') {
      const pid = e.target.dataset.paradaId;
      state.paradaAnswers[pid].controls[sliderId] = val;
      const p = state.paradas.find((x) => x.id === pid);
      const ctrl = p?.alignment.controls.find((c) => c.id === sliderId);
      if (ctrl && container) {
        container.querySelector(`[data-slider-readout="${sliderId}"]`).textContent = fuzzyLabel(val, ctrl.leftLabel, ctrl.rightLabel);
        container.querySelector(`[data-slider-num="${sliderId}"]`).textContent = `${val}%`;
      }
    } else if (scope === 'catalog') {
      state.catalogSelected = 'tradeoff_slider';
      state.catalogAnswers.tradeoff_slider = val;
      const ctrl = SCENARIOS[0].alignment.controls[3];
      if (container) {
        container.querySelector(`[data-slider-readout="${sliderId}"]`).textContent = fuzzyLabel(val, ctrl.leftLabel, ctrl.rightLabel);
        container.querySelector(`[data-slider-num="${sliderId}"]`).textContent = `${val}%`;
      }
      renderCatalogInspector();
    }
    return;
  }

  const customFor = e.target.dataset?.customFor;
  if (customFor) {
    state.customInputs[customFor] = e.target.value;
    if (state.drawerOpen) renderDrawer();
    return;
  }

  if (e.target.id === 'catalog-assump-input') {
    state.catalogSelected = 'assumptions';
    state.catalogAnswers.assumptions.cat1 = e.target.value;
    renderCatalogInspector();
  }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'runner-select') {
    state.runner = e.target.value;
    if (state.phase === 'aligning') renderAlignmentStage();
  }
  if (e.target.id === 'turn-style-select') {
    state.turnStyle = e.target.value;
    if (state.phase === 'aligning') renderAlignmentStage();
  }
});

// Inline assumption save on Enter / blur / Esc
document.addEventListener('keydown', (e) => {
  const inp = e.target.closest('[data-assumption-input]');
  if (inp) {
    const id = inp.dataset.assumptionInput;
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = inp.value.trim();
      if (v) state.answers.assumptions[id] = v;
      state.editingAssumptionId = null;
      renderAlignmentStage();
      if (state.drawerOpen) renderDrawer();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      state.editingAssumptionId = null;
      renderAlignmentStage();
    }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    if (state.view === 'alinhamento') {
      if (state.phase === 'aligning') {
        e.preventDefault();
        const wasRegenerate = state.telemetry.some((t) => t.id === `live-${state.runCounter}` && t.mode === 'questions');
        confirmAlignment(false, wasRegenerate);
      } else if (document.activeElement?.id === 'prompt-input' || state.phase === 'idle') {
        e.preventDefault();
        submitPrompt();
      }
    }
    return;
  }

  if (e.key === 'Escape') {
    if (state.drawerOpen) closeDrawer();
    if (state.tourOpen) {
      state.tourOpen = false;
      $('#tour-panel').classList.remove('on');
      $('#tour-btn').setAttribute('aria-pressed', 'false');
    }
  }
});

document.addEventListener('focusout', (e) => {
  const inp = e.target.closest?.('[data-assumption-input]');
  if (!inp) return;
  const id = inp.dataset.assumptionInput;
  const v = inp.value.trim();
  if (v) state.answers.assumptions[id] = v;
  state.editingAssumptionId = null;
  renderAlignmentStage();
  if (state.drawerOpen) renderDrawer();
});

// Atalhos G + A / C / T
let chordG = false;
let chordTimer = null;
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  const k = e.key.toLowerCase();
  if (k === 'g' && !e.ctrlKey && !e.metaKey) {
    chordG = true;
    clearTimeout(chordTimer);
    chordTimer = setTimeout(() => { chordG = false; }, 900);
    return;
  }
  if (chordG) {
    chordG = false;
    if (k === 'a') setView('alinhamento');
    else if (k === 'c') setView('catalogo');
    else if (k === 't') setView('telemetria');
    else if (k === 'p') setView('paradas');
  }
});

// =====================================================================
// Inicialização
// =====================================================================
setView('alinhamento');
applyTheme('light');
renderPins();
updateParadasBadge();
renderScenarioPills();
syncComposerUI();
renderAlignmentStage();
renderExecutionStage();
})();
