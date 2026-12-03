'use strict';

(() => {
  const D = window.TORRE_DATA;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const app = $('#app');

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTok = (n) => (n >= 1_000_000 ? (n / 1_000_000).toFixed(2).replace('.', ',') + 'M' : n >= 1000 ? (n / 1000).toFixed(1).replace('.', ',') + 'k' : String(n));
  const fmtUsd = (n) => 'US$ ' + Number(n || 0).toFixed(2).replace('.', ',');

  const ST_LABEL = { c: 'Concluída', e: 'Aguarda você', a: 'IA executando', b: 'Bloqueada', p: 'Pendente' };
  // status no arquivo continua "pronto"; na tela vira "A fazer" (DECISOES-FASE1 · 4.2)
  const TASK_ST = [
    { id: 'ideia', label: 'Ideia', led: '' },
    { id: 'pronto', label: 'A fazer', led: '' },
    { id: 'em-andamento', label: 'Em andamento', led: 'a' },
    { id: 'aguardando-validacao', label: 'Aguardando você', led: 'e' },
    { id: 'concluida', label: 'Concluído', led: 'c' },
  ];
  const VIEW_NAME = {
    agora: 'Agora',
    quadro: 'Quadro',
    carteira: 'Carteira',
    plano: 'Planos',
    agentes: 'Agentes',
    capacidades: 'Capacidades',
    memoria: 'Memória e erros',
    config: 'Configurações',
  };

  /* ---------- ícones e utilitários da Fase 1 ---------- */
  const ICON = {
    agora: '<path d="M2.5 8.5 6 12l7.5-8"/>',
    quadro: '<rect x="2" y="2.5" width="3.3" height="11" rx="1"/><rect x="6.35" y="2.5" width="3.3" height="7.5" rx="1"/><rect x="10.7" y="2.5" width="3.3" height="9.5" rx="1"/>',
    carteira: '<rect x="2" y="2.5" width="12" height="11" rx="2.5"/><path d="M2 6.5h12M6 6.5v7"/>',
    plano: '<circle cx="4" cy="4" r="1.7"/><circle cx="12" cy="4" r="1.7"/><circle cx="8" cy="12" r="1.7"/><path d="M5.2 5.3 7 10.5M10.8 5.3 9 10.5"/>',
    agentes: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/>',
    capacidades: '<path d="M8 2 13 5v6l-5 3-5-3V5z"/><path d="M8 8v6M13 5 8 8 3 5"/>',
    memoria: '<path d="M3.5 2.5h6l3 3v8h-9z"/><path d="M6 8.5h4M6 11h3"/>',
    config: '<g transform="scale(.6667)" stroke-width="2.3"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/></g>',
    sidebar: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M6 3v10"/>',
    plus: '<path d="M8 3.5v9M3.5 8h9"/>',
    user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5"/>',
    bot: '<rect x="3" y="5" width="10" height="8" rx="2.5"/><path d="M8 2.5V5M6 9h.01M10 9h.01"/>',
    arrow: '<path d="M3.5 8h9M9 4.5 12.5 8 9 11.5"/>',
    chev: '<path d="m6 4 4 4-4 4"/>',
    check: '<path d="m3.5 8.5 3 3 6-7"/>',
    pause: '<path d="M5.5 3.5v9M10.5 3.5v9"/>',
    plan: '<path d="M3 4h10M3 8h7M3 12h4"/>',
    term: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="m5 7 2 1.5L5 10M8.5 10.5H11"/>',
    spark: '<path d="M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2"/>',
    more: '<circle cx="4" cy="8" r=".8"/><circle cx="8" cy="8" r=".8"/><circle cx="12" cy="8" r=".8"/>',
  };
  const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;
  const LOGO = '<svg class="logo" viewBox="0 0 28 28"><rect width="28" height="28" rx="8" fill="var(--ink)"/><rect x="7" y="14.5" width="3.4" height="6.5" rx="1.7" fill="var(--bg)"/><rect x="12.3" y="10.5" width="3.4" height="10.5" rx="1.7" fill="var(--bg)"/><rect x="17.6" y="6.5" width="3.4" height="14.5" rx="1.7" fill="var(--human)"/></svg>';
  const pname = (id) => (D.projects.find((p) => p.id === id) || { name: id }).name;
  const task = (id) => D.tasks.find((t) => t.id === id);
  const projPrio = (id) => (D.projects.find((p) => p.id === id) || {}).priority || 'ativo';
  const PRIO_W = { foco: 0, ativo: 1, proximo: 2, pausado: 3, arquivado: 4 };
  const quadOf = (t) => (t.urgency === 'alta' ? (t.importance === 'alta' ? 1 : 3) : t.importance === 'alta' ? 2 : 4);
  const QUAD_UI = { 1: ['alta', 'alta'], 2: ['baixa', 'alta'], 3: ['alta', 'baixa'], 4: ['baixa', 'baixa'] };
  const setQuad = (t, q) => { [t.urgency, t.importance] = QUAD_UI[q]; t.updated = 'agora'; };
  const ownerPill = (o) => (o === 'agente' ? `<span class="owner ag">${icon('bot')}Agente</span>` : `<span class="owner">${icon('user')}Você</span>`);
  // estado do projeto: laranja = espera você · azul = agente rodando · vermelho = risco
  const projState = (p) => {
    if (D.reviews.some((r) => r.project === p.id) || D.agentsLive.some((a) => a.project === p.id && a.status === 'paused_stop')) return 'e';
    if (D.agentsLive.some((a) => a.project === p.id)) return 'a';
    if ((p.sig || []).some((s) => s[0] === 'r')) return 'r';
    return '';
  };
  const openCount = (id) => D.tasks.filter((t) => t.project === id && !t.archived && !['concluida', 'descartada'].includes(t.status)).length;
  const pendingTotal = () => D.reviews.length + D.agentsLive.filter((r) => r.status === 'paused_stop').length;
  const elapsedShort = (e) => String(e).replace(/ min /, ':').replace(/ s$/, '');
  // gasto do dia: mesma regra do filtro "Hoje" de Tokens e custos (22% da semana)
  const todayTok = () => Math.round(D.projects.reduce((s, p) => s + p.tokens7d, 0) * 0.22);
  const todayCost = () => D.projects.reduce((s, p) => s + p.cost7d, 0) * 0.22;
  // abertura de sessão = base (CLAUDE.md + índices) + MCPs ativos que valem no projeto
  const mcpApplies = (m, pid) => m.scope === 'global' || (Array.isArray(m.scope) && m.scope.includes(pid));
  const baseOf = (pid) => (D.projects.find((x) => x.id === pid) || {}).baseTok ?? 1900;
  const openingOf = (pid) => baseOf(pid) + D.mcps.filter((m) => m.status === 'ativo' && mcpApplies(m, pid)).reduce((s, m) => s + m.tokensPerTurn, 0);
  const openCls = (n) => (n > 8000 ? 'late' : n > 4000 ? 'warn' : 'ok');
  const kb = (n) => n.toFixed(1).replace('.', ',') + ' KB';

  const state = {
    view: 'agora',
    projectId: 'betterdev',
    phaseIdx: 4,
    quadroSide: 'tarefas',
    quadroMode: 'raias',
    projMode: 'port',
    quadroProj: 'todos',
    quadroQuad: 'todos',
    quadroSearch: '',
    listSel: new Set(),
    listSort: null,
    showPaused: false,
    cmTask: null,
    cartFilter: 'todos',
    cartSearch: '',
    agTab: 'live',
    agPeriod: '7d',
    agSel: 'ses_98f2a1',
    agFilter: 'todas',
    agDetTab: 'stream',
    expandedCost: new Set(['betterdev']),
    capTab: 'skills',
    capGroup: 'tipo',
    capProj: 'betterdev',
    capAdding: null,
    capHow: 'copiar',
    selectedSkill: 'frontend-design',
    capSearch: '',
    memProj: 'todos',
    memTrack: 'todos',
    memSearch: '',
    selectedMem: D.memories[0].id,
    actFilter: 'voce',
    theme: 'light',
    gPending: false,
  };

  /* ================= TOAST ================= */
  let toastTimer = null;
  function toast(msg) {
    $('#toast-t').textContent = msg;
    $('#toast').classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 3200);
  }

  /* ================= TEMA ================= */
  function applyTheme(mode) {
    state.theme = mode;
    const resolved = mode === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : mode;
    app.dataset.theme = resolved;
    $$('button[data-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === mode)));
  }

  /* ================= TRACK HELPER ================= */
  function renderTrack(ph, withLabels = false) {
    const segs = [...ph].map((c) => `<i class="${c === 'p' ? '' : c}"></i>`).join('');
    if (!withLabels) return `<div class="track">${segs}</div>`;
    const lbls = [...ph].map((c, i) => `<span class="${c === 'e' ? 'e' : ''}">F${i + 1}</span>`).join('');
    return `<div><div class="track lg">${segs}</div><div class="track-lbl">${lbls}</div></div>`;
  }

  function projectLed(p) {
    if (p.ph.includes('e')) return 'e';
    if (p.ph.includes('a')) return 'a';
    if (p.sig.some(([t]) => t === 'r')) return 'r';
    if (p.sig.some(([t]) => t === 'w')) return 'w';
    if ([...p.ph].every((c) => c === 'c')) return 'c';
    return '';
  }

  /* ================= NAVEGAÇÃO E CASCA (MENU RETRÁTIL · TRILHO · RODAPÉ) ================= */
  function go(view, opts = {}) {
    closeOverlays();
    state.view = view;
    if (opts.projectId) state.projectId = opts.projectId;
    if (opts.quadroProj) state.quadroProj = opts.quadroProj;
    if (opts.agTab) state.agTab = opts.agTab;
    if (opts.agSel) { state.agSel = opts.agSel; state.agTab = 'live'; state.agDetTab = 'stream'; }
    if (opts.capTab) state.capTab = opts.capTab;
    $$('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${view}`));
    $$('.nav button[data-go], .side-foot .foot-btn[data-go]').forEach((b) => {
      b.setAttribute('aria-current', b.dataset.go === view ? 'page' : 'false');
    });
    renderAll();
    $('#content').scrollTop = 0;
  }

  // menu recolhido: trilho de 64 px; lembra a escolha (DECISOES-FASE1 · 1)
  function setRail(on, save = true) {
    app.classList.toggle('rail', on);
    if (save) { try { localStorage.setItem('bd.rail', on ? '1' : '0'); } catch { /* sem storage */ } }
  }

  function renderSidebar() {
    const pend = pendingTotal();
    const navCount = $('#nav-count');
    navCount.textContent = String(pend);
    navCount.style.display = pend ? '' : 'none';
    const liveCount = D.agentsLive.length;
    $('#nav-agents').textContent = String(liveCount);
    $('#nav-agents').style.display = liveCount ? '' : 'none';

    const paused = D.projects.filter((p) => p.priority === 'pausado' || p.priority === 'proximo');
    const groups = [['foco', 'Foco'], ['ativo', 'Ativos'], ...(state.showPaused ? [['proximo', 'Próximos'], ['pausado', 'Pausados']] : [])];
    let html = '';
    for (const [key, label] of groups) {
      const items = D.projects.filter((p) => p.priority === key);
      if (!items.length) continue;
      html += `<div class="sub">${label}</div>`;
      for (const p of items) {
        const active = state.view === 'plano' && state.projectId === p.id;
        html += `<button data-open-proj="${p.id}" aria-current="${active}"><i class="pdot ${projState(p)}"></i><span>${esc(p.name)}</span><span class="mono">${openCount(p.id) || ''}</span></button>`;
      }
    }
    $('#repos').innerHTML = html;
    $('#paused-toggle').textContent = paused.length ? (state.showPaused ? 'ocultar pausados' : `+${paused.length} pausados`) : '';

    const p = D.projects.find((x) => x.id === state.projectId) || D.projects[0];
    let crumb = `<b>${VIEW_NAME[state.view]}</b>`;
    if (state.view === 'plano') crumb = `<button data-go="carteira">Carteira</button><span>/</span><b>${esc(p.name)}</b><span>/</span><span class="mono">${esc(p.plan)}</span>`;
    if (state.view === 'quadro' && state.quadroSide === 'projetos') crumb = `<span>Quadro</span><span>/</span><b>Projetos</b>`;
    else if (state.view === 'quadro' && state.quadroProj !== 'todos') crumb = `<button data-reset-qproj>Quadro</button><span>/</span><b>${esc(pname(state.quadroProj))}</b>`;
    if (state.view === 'agentes' && state.agTab === 'costs') crumb = `<button data-agtab="live">Agentes</button><span>/</span><b>Tokens e custos</b>`;
    if (state.view === 'capacidades') crumb = `<span>Capacidades</span><span>/</span><b>${{ skills: 'Skills', mcps: 'MCPs', projeto: 'Por projeto' }[state.capTab]}</b>`;
    $('#crumb').innerHTML = crumb;
    renderRail();
    renderDock();
  }

  function renderRail() {
    const pend = pendingTotal();
    const live = D.agentsLive.length;
    const rb = (id, label, badge = '') => `<button class="rb" data-go="${id}" data-tip="${label}" aria-label="${label}" ${state.view === id ? 'aria-current="page"' : ''}><svg viewBox="0 0 16 16">${ICON[id]}</svg>${badge}</button>`;
    const ini = (n) => n.replace(/[^A-Za-z]/g, '').slice(0, 2).replace(/^./, (c) => c.toUpperCase());
    const projs = D.projects.map((p) => {
      const st = projState(p);
      return `<button class="rpj ${p.priority === 'foco' ? 'foco' : ''} ${p.priority === 'pausado' ? 'dim' : ''}" data-open-proj="${p.id}" data-tip="${esc(p.name)}" aria-label="${esc(p.name)}">${ini(p.name)}${st ? `<i class="${st}"></i>` : ''}</button>`;
    }).join('');
    $('#rail').innerHTML = `
      <button class="logo-btn" data-rail-toggle data-tip="Expandir menu  [" aria-label="Expandir menu">${LOGO}<span class="exp"><svg viewBox="0 0 16 16">${ICON.sidebar}</svg></span></button>
      ${rb('agora', 'Agora', pend ? `<span class="b">${pend}</span>` : '')}${rb('quadro', 'Quadro')}${rb('carteira', 'Carteira')}${rb('plano', 'Planos')}
      <div class="rsep"></div>
      ${rb('agentes', 'Agentes', live ? `<span class="b ai">${live}</span>` : '')}${rb('capacidades', 'Capacidades')}${rb('memoria', 'Memória e erros')}
      <div class="rsep"></div>
      <div class="rprojs">${projs}</div>
      <div class="rfoot">${rb('config', 'Configurações')}</div>`;
  }

  // rodapé fixo: agentes ao vivo, + Delegar, gasto do dia, git e MCP (DECISOES-FASE1 · 1)
  function renderDock() {
    const pills = D.agentsLive.map((a) => {
      const tk = task(a.task);
      const short = tk ? tk.id.split('-').slice(0, 2).join('-') : a.target.replace(/^Plano (\S+) · Fase (F\d+).*/, '$1/$2');
      if (a.status === 'paused_stop') {
        return `<button class="pill e" data-ag-open="${a.session}"><i class="led e"></i><b>${esc(pname(a.project))}</b><span class="m">${esc(short)}</span><span class="act">Responder parada</span></button>`;
      }
      const m = a.stream[a.stream.length - 1].match(/(\d+)\/(\d+) testes/);
      const prog = m ? Math.round((m[1] / m[2]) * 100) : 35;
      return `<button class="pill" data-ag-open="${a.session}"><i class="led a"></i><b>${esc(pname(a.project))}</b><span class="m">${esc(short)}${m ? ` · ${m[1]}/${m[2]} testes` : ''}</span><span class="prog"><i style="width:${prog}%"></i></span><span class="m">${elapsedShort(a.elapsed)}</span></button>`;
    }).join('');
    $('#dock').innerHTML = `
      <span class="lbl">Agentes</span>
      ${pills || '<span class="none">Nenhum agente rodando</span>'}
      <button class="pill add" data-dock-delegate>+ Delegar</button>
      <div class="r"><span>hoje ${fmtTok(todayTok())} tok · ${fmtUsd(todayCost())}</span><span><i class="led ok"></i>git 30 s · MCP local</span></div>`;
  }

  /* ---------- confirmação curta e menu do card ---------- */
  let askCb = null;
  function ask({ title, body, ok = 'Confirmar', input = false, placeholder = 'Motivo (vai junto para o agente)', onOk }) {
    closeOverlays();
    $('#ask-in').placeholder = placeholder;
    $('#ask-t').textContent = title;
    $('#ask-p').textContent = body;
    $('#ask-ok').textContent = ok;
    $('#ask').classList.toggle('with-input', input);
    $('#ask-in').value = '';
    askCb = onOk;
    app.classList.add('ask-open');
    setTimeout(() => (input ? $('#ask-in') : $('#ask-ok')).focus(), 30);
  }

  function openMenu(anchor, html) {
    const m = $('#cmenu');
    m.innerHTML = html;
    m.classList.add('on');
    const a = anchor.getBoundingClientRect();
    const r = app.getBoundingClientRect();
    const left = Math.min(a.right - r.left - 250, r.width - 262);
    let top = a.bottom - r.top + 4;
    if (top + m.offsetHeight > r.height - 8) top = a.top - r.top - m.offsetHeight - 4;
    m.style.left = `${Math.max(8, left)}px`;
    m.style.top = `${top}px`;
  }
  const closeMenu = () => $('#cmenu').classList.remove('on');

  function cardMenu(anchor, t) {
    state.cmTask = t.id;
    const q = quadOf(t);
    openMenu(anchor, `
      <div class="lb">Dono</div>
      <button data-cm="owner">${t.owner === 'agente' ? 'Passar para você' : 'Passar para o agente'}<small>${t.owner === 'agente' ? 'agente → você' : 'você → agente'}</small></button>
      <div class="lb">Quadrante</div>
      <div class="qrow">${[1, 2, 3, 4].map((n) => `<button data-cm-q="${n}" aria-pressed="${n === q}">Q${n}</button>`).join('')}</div>
      <div class="sep"></div>
      <button data-cm="plan">${t.plan ? 'Abrir no plano' : 'Promover para plano'}<small>${t.plan ? esc(t.plan) : ''}</small></button>
      <button data-cm="open">Abrir detalhe</button>
      <div class="sep"></div>
      <button class="danger" data-cm="archive">Arquivar</button>`);
  }

  /* ---------- delegar e iniciar agente ---------- */
  function startAgent(tk) {
    tk.owner = 'agente';
    tk.status = 'em-andamento';
    tk.updated = 'agora';
    const sid = `ses_${Date.now().toString(16).slice(-6)}`;
    const opening = openingOf(tk.project);
    D.sessions.unshift({ id: sid, project: tk.project, runner: 'Claude Code', model: 'Claude Sonnet 4.6', state: 'aberta', opening, total: opening, cost: 0.02, compactions: 0, when: 'agora', linked: tk.id });
    D.agentsLive.unshift({
      id: `run-${Date.now()}`, session: sid, task: tk.id, project: tk.project, target: `Tarefa · ${tk.id}`,
      runner: 'Claude Code (ACP)', model: 'Claude Sonnet 4.6',
      skill: tk.skills[0] ? `${tk.skills[0]} (vinculada)` : 'seleção autônoma',
      elapsed: '0 min 05 s', tokens: opening, cost: 0.02, status: 'running', stopReason: '', stopQuestion: '',
      stream: [`[agora] ACP conectado · sessão ${sid} · abertura ${fmtTok(opening)} tokens`, `[agora] Assumindo .dev/tasks/${tk.id}.md via MCP local`],
    });
    return sid;
  }

  function answerStop(run, reply) {
    run.status = 'running';
    run.stream.push(`[agora] Decisão humana recebida: "${reply}"`);
    run.stream.push('[agora] Agente retomado via ACP · implementando resolução…');
    renderAll();
    toast('Decisão enviada · agente retomado');
  }

  /* ================= 1. AGORA (BRIEFING POR QUEM AGE) ================= */
  const NUM = ['Nada', 'Uma', 'Duas', 'Três', 'Quatro', 'Cinco', 'Seis', 'Sete', 'Oito', 'Nove'];
  const NEXT = {
    betterdev: 'Revisar F5 · depois F6 índice de skills',
    'nucleo-rf': 'Revisar F2 · bloco RQUAL',
    plink: 'Responder parada em F3',
    cluster: '20 arquivos sem commit',
    atlas: 'Abertura 18k tok: desligar MCPs',
  };
  function renderAgora() {
    const stops = D.agentsLive.filter((r) => r.status === 'paused_stop');
    const n = D.reviews.length + stops.length;
    $('#agora-h').textContent = n ? `Boa noite. ${NUM[n] || n} ${n === 1 ? 'coisa espera' : 'coisas esperam'} você.` : 'Boa noite. Nada espera você agora.';
    const parts = [];
    if (stops.length) parts.push(`${stops.length === 1 ? 'Um agente' : `${stops.length} agentes`} <span class="e">parou em ${stops.map((s) => esc(pname(s.project))).join(', ')}</span> com uma pergunta de negócio.`);
    const late = D.projects.filter((p) => p.priority !== 'pausado' && p.delta > 0);
    late.forEach((p) => {
      const old = D.reviews.find((r) => r.project === p.id && r.kind === 'phase');
      parts.push(`<b>${esc(p.name)}</b> está <span class="r">${p.delta} dia${p.delta > 1 ? 's' : ''} atrasado</span>${old ? ` e tem uma fase entregue ${esc(old.waiting)}` : ''}.`);
    });
    parts.push(late.length || stops.length ? 'Os demais seguem no ritmo.' : 'Todos os projetos seguem no ritmo.');
    $('#agora-sub').innerHTML = parts.join(' ');

    // Para você: paradas abertas (com as opções) + entregas para conferir
    const stopCard = (a) => `<article class="di open">${icon('pause')}<div>
        <div class="k"><span class="e">Parada (${a.stopReason === 'negocio' ? 'negócio' : esc(a.stopReason)})</span> · ${esc(pname(a.project))} · ${esc(a.target.replace(/^Plano (\S+) · Fase (F\d+).*/, '$1/$2'))}</div>
        <b>${esc(a.stopTitle || 'Decisão pendente')}</b>
        <div class="q">${esc(a.stopQuestion)}</div>
        ${a.choices ? `<div class="ch">${a.choices.map((c, i) => `<button data-stop-choice="${a.id}|${i}"><b>${esc(c.t)}</b>${esc(c.d)}</button>`).join('')}</div>` : ''}
        <div class="acts"><span class="sp">O agente retoma assim que você responder</span><button class="btn ghost sm" data-ag-open="${a.session}">Outra resposta</button></div>
      </div><span class="w">há 3 min</span></article>`;
    const revCard = (r) => `<article class="di" data-open-review="${r.id}">
        ${icon(r.kind === 'phase' ? 'plano' : 'check')}
        <div><div class="k">${esc(r.badge)} · ${esc(pname(r.project))}</div><b>${esc(r.title)}</b>
        ${r.gateMiss ? `<div class="k" style="margin-top:4px;color:var(--warn)">${esc(r.gateMiss)}</div>` : ''}</div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px"><span class="w ${/dias/.test(r.waiting) && parseInt(r.waiting.replace(/\D/g, ''), 10) >= 7 ? 'late' : ''}">${esc(r.waiting)}</span><button class="btn sec sm" data-open-review="${r.id}">Revisar</button></div>
      </article>`;
    $('#agora-you').innerHTML = `
      <div class="col-h"><span class="av e">${icon('user')}</span><h2>Para você</h2><span class="n">${n}</span>
        <span class="aside">${D.reviews.length ? `<button class="link" data-open-review="${D.reviews[0].id}">Abrir fila <span class="kbd">R</span></button>` : ''}</span></div>
      <div class="dec">${stops.map(stopCard).join('')}${D.reviews.map(revCard).join('') || (stops.length ? '' : '<div class="empty">Nada esperando você. Os agentes seguem nas tarefas delegadas.</div>')}</div>`;

    // Com agentes: execuções ao vivo + fila delegada
    const runs = D.agentsLive.map((a) => {
      const tk = task(a.task);
      return `<button class="run ${a.status === 'paused_stop' ? 'stop' : ''}" data-ag-open="${a.session}">
        <div class="t"><i class="led ${a.status === 'paused_stop' ? 'e' : 'a'}"></i>${esc(pname(a.project))} · ${esc(a.runner.replace(' (ACP)', ''))}<span class="r">${esc(a.elapsed)}</span></div>
        <b>${esc(tk ? tk.title : a.target)}</b>
        <div class="log">${a.status === 'paused_stop' ? 'Esperando sua resposta em Para você' : esc(a.stream[a.stream.length - 1].replace(/^\[[^\]]+\]\s*/, ''))}</div>
        <div class="f"><span>${fmtTok(a.tokens)} tok</span><span>${fmtUsd(a.cost)}</span><span>${esc(a.skill)}</span></div>
      </button>`;
    }).join('');
    const queued = D.tasks.filter((t) => !t.archived && t.owner === 'agente' && t.status === 'pronto');
    $('#agora-ai').innerHTML = `
      <div class="col-h"><span class="av a">${icon('bot')}</span><h2>Com agentes</h2><span class="n">${D.agentsLive.length} ao vivo</span></div>
      <div class="runs">${runs || '<div class="empty">Nenhum agente rodando agora.</div>'}</div>
      ${queued.length ? `<div class="lbl">Delegadas, aguardando runner</div><div class="queued">${queued.map((t) => `<button class="row" data-open-task="${t.id}"><i class="pdot"></i><span class="grow ell">${esc(t.title)}</span><span class="mono muted">${esc(pname(t.project))}</span></button>`).join('')}</div>` : ''}
      <div class="foot"><span class="num">${fmtTok(todayTok())} tok hoje · ${fmtUsd(todayCost())}</span><button class="link" data-go="agentes">Agentes →</button></div>`;

    // Projetos: foco e ativos, com a próxima ação
    const rank = { foco: 0, ativo: 1 };
    const list = D.projects.filter((p) => p.priority !== 'pausado').sort((a, b) => rank[a.priority] - rank[b.priority]);
    const paused = D.projects.length - list.length;
    $('#agora-proj').innerHTML = `
      <div class="col-h"><span class="av">${icon('carteira')}</span><h2>Projetos</h2><span class="n">${list.filter((p) => p.priority === 'foco').length} em foco · ${list.filter((p) => p.priority === 'ativo').length} ativos</span></div>
      <div class="projs">${list.map((p) => {
        const d = p.delta;
        const ro = d > 0 ? `<span class="readout late">+${d}d</span>` : d < 0 ? `<span class="readout ok">${d}d</span>` : '<span class="readout">no prazo</span>';
        return `<button class="pj" data-open-proj="${p.id}">
          <div class="h"><i class="pdot ${projState(p)}"></i><b>${esc(p.name)}</b><span class="pl">${esc(p.plan || '')}</span>${ro}</div>
          ${renderTrack(p.ph)}
          <div class="nx">${icon('arrow')}${esc(NEXT[p.id] || 'Sem pendências')}</div>
        </button>`;
      }).join('')}</div>
      <div class="foot"><span>${paused} pausado${paused === 1 ? '' : 's'}</span><button class="link" data-go="carteira">Carteira →</button></div>`;
  }

  /* ================= 2. QUADRO (FAIXA + KANBAN / EISENHOWER / LISTA) ================= */
  const COLS = [
    ['ideia', 'Ideia', 'solta, ainda sem critério'],
    ['pronto', 'A fazer', 'refinada · pode começar'],
    ['em-andamento', 'Em andamento', ''],
    ['concluida', 'Concluído', 'conferida e fechada'],
  ];
  const ST_SHORT = { ideia: 'ideia', pronto: 'a fazer', 'em-andamento': 'em andamento', 'aguardando-validacao': 'aguardando você', concluida: 'concluído' };
  const stLabel = (id) => TASK_ST.find((s) => s.id === id)?.label || id;

  function visibleTasks({ ignoreQuad = false } = {}) {
    const q = state.quadroSearch.trim().toLowerCase();
    return D.tasks.filter((t) => {
      if (t.archived) return false;
      if (state.quadroProj !== 'todos' && t.project !== state.quadroProj) return false;
      if (!ignoreQuad && state.quadroQuad !== 'todos' && String(quadOf(t)) !== state.quadroQuad) return false;
      if (q && !(t.title.toLowerCase().includes(q) || t.project.toLowerCase().includes(q) || t.skills.join(' ').toLowerCase().includes(q))) return false;
      return true;
    });
  }

  // regras de movimento (DECISOES-FASE1 · 4.3)
  function moveCheck(t, status, owner) {
    if (status === 'aguardando-validacao') return { ok: false, msg: 'Só um agente põe uma tarefa em Aguardando você, quando entrega.' };
    if (t.status === 'aguardando-validacao' && status !== t.status) return { ok: false, msg: 'Saia de Aguardando você por Conferir ou Rejeitar.' };
    if (status === 'concluida' && t.owner === 'agente' && t.status === 'em-andamento') return { ok: false, msg: 'Tarefa de agente em andamento passa pela sua conferência antes de Concluído.' };
    const start = owner === 'agente' && status === 'em-andamento' && !(t.owner === 'agente' && t.status === 'em-andamento');
    return { ok: true, start };
  }

  function reorder(t, beforeId) {
    if (!beforeId || beforeId === t.id) return;
    D.tasks.splice(D.tasks.indexOf(t), 1);
    const j = D.tasks.findIndex((x) => x.id === beforeId);
    D.tasks.splice(j < 0 ? D.tasks.length : j, 0, t);
  }

  function applyMove(t, status, owner, beforeId = null) {
    const chk = moveCheck(t, status, owner);
    if (!chk.ok) { toast(chk.msg); renderQuadro(); return; }
    const before = { status: t.status, owner: t.owner };
    const doIt = () => {
      reorder(t, beforeId);
      if (chk.start) startAgent(t);
      else { t.status = status; t.owner = owner; t.updated = 'agora'; }
      renderAll();
      if (chk.start) toast(`Agente iniciado em ${t.id} · acompanhe no rodapé`);
      else if (before.status !== status) toast(`Movida para ${stLabel(status)} · .dev/tasks/${t.id}.md`);
      else if (before.owner !== owner) toast(`Dono agora: ${owner === 'agente' ? 'agente' : 'você'}`);
      else toast(`Prioridade ajustada em ${stLabel(status)}`);
    };
    if (chk.start) {
      ask({ title: 'Iniciar o agente nesta tarefa?', body: `"${t.title}" vai para Em andamento e o Claude Code (ACP) começa a trabalhar nela agora.`, ok: 'Iniciar agente', onOk: doIt });
    } else doIt();
  }

  const reviewFor = (t) => D.reviews.find((r) => r.taskId === t.id) || (t.plan ? D.reviews.find((r) => r.kind === 'phase' && r.project === t.project) : null);

  function renderBand(list) {
    const band = $('#q-band');
    const waiting = list.filter((t) => t.status === 'aguardando-validacao');
    if (!waiting.length) { band.className = 'band empty'; band.innerHTML = 'Nada aguardando sua conferência.'; return; }
    band.className = 'band';
    band.innerHTML = `
      <div class="band-h"><i class="led e"></i>Aguardando você <span class="n">${waiting.length}</span><span class="sub">agentes entregaram · só você conclui</span>${D.reviews.length ? '<button class="link r" data-review-seq>Conferir em sequência <span class="kbd">R</span></button>' : ''}</div>
      <div class="band-row">${waiting.map((t) => `
        <article class="tc waitc" data-card="${t.id}">
          <div class="body">
            <div class="top"><i class="pdot e"></i>${esc(pname(t.project))} · ${t.plan ? `plano ${esc(t.plan)}` : 'tarefa leve'}<span class="qb ${quadOf(t) === 1 ? 'q1' : ''}">Q${quadOf(t)}</span></div>
            <h4>${esc(t.title)}</h4>
            <div class="note">${esc((t.agentNote || 'Entrega pronta para conferência').split('.')[0])}.</div>
          </div>
          <div class="act"><button class="btn sec sm" data-reject="${t.id}">Rejeitar</button><button class="btn go sm" data-confer="${t.id}">Conferir</button></div>
        </article>`).join('')}</div>`;
  }

  function tcard(t) {
    const q = quadOf(t);
    if (t.status === 'concluida') {
      return `<article class="tc mini" draggable="true" data-card="${t.id}"><div class="top"><i class="pdot"></i>${esc(pname(t.project))}</div><h4>${esc(t.title)}</h4></article>`;
    }
    const run = D.agentsLive.find((a) => a.task === t.id);
    let extra = '';
    if (run && run.status === 'paused_stop') extra = `<div class="live e"><i class="led e"></i><span>Parada (negócio) · responder</span></div>`;
    else if (run) {
      const m = run.stream[run.stream.length - 1].match(/(\d+\/\d+) testes/);
      extra = `<div class="live"><i class="led a"></i><span>${m ? `${m[1]} testes` : 'executando'} · ${elapsedShort(run.elapsed)}</span></div>`;
    }
    const skills = t.skills.slice(0, 2).map((s) => `<span class="skill-chip ${(t.autoSkills || []).includes(s) ? 'auto' : ''}">${esc(s.replace('builderdev:', ''))}</span>`).join('');
    const plan = t.plan ? `<span class="plan">${icon('plan')}${esc(t.plan)}</span>` : '';
    const quick = [];
    if (t.status === 'pronto') quick.push(`<button class="btn sec sm" data-q-start="${t.id}">Iniciar</button>`);
    if (t.owner === 'humano' && t.status !== 'em-andamento') quick.push(`<button class="btn ghost sm" data-q-delegate="${t.id}">Delegar</button>`);
    return `<article class="tc ${projPrio(t.project) === 'pausado' ? 'dim' : ''}" draggable="true" data-card="${t.id}">
      <button class="more" data-cmenu="${t.id}" aria-label="Mais ações">${icon('more')}</button>
      <div class="top"><i class="pdot"></i>${esc(pname(t.project))}<span class="qb ${q === 1 ? 'q1' : ''}">Q${q}</span></div>
      <h4>${esc(t.title)}</h4>
      ${extra}
      ${skills || plan ? `<div class="ft">${plan}${skills}<span class="when">${esc(t.updated || t.created)}</span></div>` : ''}
      ${quick.length ? `<div class="quick">${quick.join('')}</div>` : ''}
    </article>`;
  }

  function renderRaias(items) {
    const count = (st) => items.filter((t) => t.status === st).length;
    const lanes = [
      { owner: 'humano', label: 'Você', ic: 'user' },
      { owner: 'agente', label: 'Agentes', ic: 'bot' },
    ];
    let html = '<div class="colh corner"></div>' + COLS.map(([id, l, sub]) =>
      `<div class="colh">${l}${id === 'em-andamento' ? '<span class="wip">lim. 3</span>' : ''}<span class="n">${count(id)}</span>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`).join('');
    lanes.forEach((ln, i) => {
      const mine = items.filter((t) => t.owner === ln.owner && t.status !== 'concluida' && t.status !== 'aguardando-validacao');
      const doing = mine.filter((t) => t.status === 'em-andamento').length;
      const live = D.agentsLive.length;
      if (i) html += '<div class="lane-sep"></div>';
      html += `<div class="lane-h ${ln.owner === 'agente' ? 'ag' : ''}">
        <div class="who"><span class="av">${icon(ln.ic)}</span>${ln.label}</div>
        <small>${mine.length} aberta${mine.length === 1 ? '' : 's'}<br>${ln.owner === 'agente' ? `${live} ao vivo` : `${doing} em andamento`}</small>
        <div class="meter" title="em andamento / limite 3"><i class="${ln.owner === 'agente' ? 'a' : ''}" style="width:${Math.min(100, (doing / 3) * 100)}%"></i></div>
      </div>`;
      COLS.forEach(([id]) => {
        const list = items.filter((t) => t.status === id && t.owner === ln.owner);
        let inner = list.map(tcard).join('');
        if (id === 'ideia' && ln.owner === 'humano') inner = `<form class="capture" id="k-quick-form">${icon('plus')}<input id="k-quick-in" placeholder="Ideia rápida… ↵" aria-label="Adicionar ideia rápida"></form>` + inner;
        if (!list.length && id === 'concluida') inner += '<div class="lane-done">Chega aqui depois da sua conferência ↑</div>';
        html += `<div class="cell ${id === 'concluida' ? 'done' : ''}" data-drop="${id}|${ln.owner}">${inner}</div>`;
      });
    });
    return `<div class="board">${html}</div>
      <div class="legend-row">
        <span class="row"><span class="qb q1">Q1</span> quadrante Eisenhower</span>
        <span class="row"><span class="skill-chip auto">skill</span> escolhida pelo agente</span>
        <span class="row"><i class="led a"></i> sessão ao vivo</span>
        <span class="r">Arraste para mudar etapa, dono ou prioridade · tarefa de agente só conclui pela conferência</span>
      </div>`;
  }

  function renderEis(items) {
    const open = items.filter((t) => !['concluida', 'aguardando-validacao', 'descartada'].includes(t.status));
    const erow = (t) => { const pr = projPrio(t.project); return `<div class="er ${pr === 'pausado' ? 'dim' : ''}" draggable="true" data-card="${t.id}"><i class="pdot ${t.status === 'em-andamento' && t.owner === 'agente' ? 'a' : ''}"></i>
        <span class="t">${esc(t.title)}<small>${esc(pname(t.project))}${pr === 'foco' ? ' · <b class="pf">foco</b>' : pr === 'pausado' ? ' · pausado' : ''}</small></span>
        <span class="st">${ST_SHORT[t.status] || ''}</span>${ownerPill(t.owner)}</div>`; };
    const Q = [
      { q: 1, n: 'Fazer agora', s: 'urgente e importante', cls: 'q1 b-r b-b' },
      { q: 2, n: 'Agendar', s: 'importante, sem pressa', cls: 'b-b' },
      { q: 3, n: 'Delegar', s: 'urgente, pouco importante', cls: 'b-r' },
      { q: 4, n: 'Descartar ou adiar', s: 'nem urgente nem importante', cls: '' },
    ];
    const eq = (d) => {
      const list = open.filter((t) => quadOf(t) === d.q).sort((a, b) => PRIO_W[projPrio(a.project)] - PRIO_W[projPrio(b.project)]);
      let act = '';
      if (d.q === 2) { const n = list.filter((t) => t.status === 'ideia').length; if (n) act = `<button class="btn ghost sm" data-eis-plan>Planejar ${n}</button>`; }
      if (d.q === 3) { const n = list.filter((t) => t.owner === 'humano').length; if (n) act = `<button class="btn sec sm" data-eis-delegate>Delegar ${n} ao agente</button>`; }
      if (d.q === 4 && list.length) act = `<button class="btn ghost sm" data-eis-archive>Arquivar ${list.length}</button>`;
      return `<div class="eq ${d.cls}" data-qdrop="${d.q}"><div class="eq-h"><span class="qb ${d.q === 1 ? 'q1' : ''}">Q${d.q}</span><b>${d.n}</b><small>${d.s} · ${list.length}</small>${act}</div>
        ${list.map(erow).join('') || '<div class="er none">Nada aqui</div>'}</div>`;
    };
    return `<div class="eis">
        <div class="ax h" style="border-right:1px solid var(--line)"></div><div class="ax h" style="border-right:1px solid var(--line)">Urgente</div><div class="ax h">Não urgente</div>
        <div class="ax v">Importante</div>${eq(Q[0])}${eq(Q[1])}
        <div class="ax v">Pouco importante</div>${eq(Q[2])}${eq(Q[3])}
      </div>
      <div class="legend-row"><span>Dentro do quadrante, tarefas de projeto em foco sobem e as de projeto pausado descem esmaecidas · Q2 Planejar manda as ideias para A fazer</span><span class="r">Arraste entre quadrantes para mudar urgência e importância</span></div>`;
  }

  const ageMin = (u = '') => {
    if (/agora/.test(u)) return 0;
    const n = parseInt(u.replace(/\D/g, ''), 10) || 0;
    return /min/.test(u) ? n : /h\b/.test(u) ? n * 60 : /dia/.test(u) ? n * 1440 : 99999;
  };
  function renderLista(items) {
    const groups = [['em-andamento', 'Em andamento', ''], ['pronto', 'A fazer', 'refinadas, podem começar'], ['ideia', 'Ideia', 'ainda sem critério'], ['concluida', 'Concluído', 'conferidas e fechadas']];
    const s = state.listSort;
    const keyFn = { titulo: (t) => t.title.toLowerCase(), dono: (t) => t.owner, quad: quadOf, atualizada: (t) => ageMin(t.updated) };
    const cmp = (a, b) => {
      if (!s) return quadOf(a) - quadOf(b);
      const x = keyFn[s.key](a); const y = keyFn[s.key](b);
      return (x > y ? 1 : x < y ? -1 : 0) * (s.dir === 'desc' ? -1 : 1);
    };
    const shown = items.filter((t) => t.status !== 'aguardando-validacao');
    for (const id of [...state.listSel]) if (!shown.some((t) => t.id === id)) state.listSel.delete(id);
    const n = state.listSel.size;
    const th = (key, label) => `<th><button data-lsort="${key}" aria-sort="${s && s.key === key ? (s.dir === 'desc' ? 'descending' : 'ascending') : 'none'}">${label}</button></th>`;
    const row = (t) => {
      const q = quadOf(t);
      const sk = t.skills.slice(0, 2).map((x) => `<span class="skill-chip ${(t.autoSkills || []).includes(x) ? 'auto' : ''}">${esc(x.replace('builderdev:', ''))}</span>`).join(' ');
      return `<tr class="${state.listSel.has(t.id) ? 'sel' : ''}">
        <td class="ck"><input type="checkbox" data-lsel="${t.id}" ${state.listSel.has(t.id) ? 'checked' : ''} aria-label="Selecionar"></td>
        <td class="t" data-card="${t.id}"><b>${esc(t.title)}</b><small>${esc(pname(t.project))}${t.plan ? ` · plano ${esc(t.plan)}` : ''}</small></td>
        <td><select class="inl" data-lowner="${t.id}" aria-label="Dono"><option value="humano" ${t.owner === 'humano' ? 'selected' : ''}>Você</option><option value="agente" ${t.owner === 'agente' ? 'selected' : ''}>Agente</option></select></td>
        <td><select class="inl" data-lquad="${t.id}" aria-label="Quadrante">${[1, 2, 3, 4].map((x) => `<option value="${x}" ${x === q ? 'selected' : ''}>Q${x}</option>`).join('')}</select></td>
        <td>${sk || '<span class="m">—</span>'}</td>
        <td class="m">${esc(t.updated || t.created)}</td>
      </tr>`;
    };
    const bulk = n ? `<div class="bulk"><b>${n} selecionada${n > 1 ? 's' : ''}</b>
        <select class="select" data-bulk="status" aria-label="Mudar etapa"><option value="">Mudar etapa…</option>${COLS.map(([id, l]) => `<option value="${id}">${l}</option>`).join('')}</select>
        <select class="select" data-bulk="owner" aria-label="Mudar dono"><option value="">Mudar dono…</option><option value="humano">Você</option><option value="agente">Agente</option></select>
        <select class="select" data-bulk="quad" aria-label="Mudar quadrante"><option value="">Mudar quadrante…</option>${[1, 2, 3, 4].map((x) => `<option value="${x}">Q${x}</option>`).join('')}</select>
        <button class="btn sec sm" data-bulk-archive>Arquivar</button>
        <button class="link r" data-bulk-clear>Limpar seleção</button></div>` : '';
    return `${bulk}<table class="lt"><thead><tr><th class="ck"><input type="checkbox" data-lsel-all aria-label="Selecionar todas" ${n && n === shown.length ? 'checked' : ''}></th>${th('titulo', 'Tarefa')}${th('dono', 'Dono')}${th('quad', 'Quad.')}<th>Skills</th>${th('atualizada', 'Atualizada')}</tr></thead><tbody>
      ${groups.map(([st, l, sub]) => {
        const list = shown.filter((t) => t.status === st).sort(cmp);
        return list.length ? `<tr class="g"><td colspan="6">${l} <span class="mono" style="color:var(--ink3);font-weight:400">${list.length}</span><small>${sub}</small></td></tr>${list.map(row).join('')}` : '';
      }).join('')}</tbody></table>
      <div class="legend-row"><span>Edite dono e quadrante na própria linha · marque várias para editar em lote</span><span class="r">Clique no cabeçalho para ordenar</span></div>`;
  }

  function renderQuadro() {
    const sel = $('#q-proj');
    if (!sel.options.length) {
      sel.innerHTML = '<option value="todos">Todos os projetos</option>' + D.projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    }
    sel.value = state.quadroProj;
    const proj = state.quadroSide === 'projetos';
    $('#v-quadro').classList.toggle('side-proj', proj);
    $$('#quadro-side button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.qside === state.quadroSide)));
    $('#q-search').placeholder = proj ? 'Filtrar projetos ou planos' : 'Filtrar tarefas ou skills';
    const nRev = proj ? reviewItems().length : 0;
    const modes = proj ? [['port', 'Portfólio'], ['tempo', 'Linha do tempo'], ['rev', 'Revisão']] : [['raias', 'KanBan'], ['eis', 'Eisenhower'], ['lista', 'Lista']];
    const cur = proj ? state.projMode : state.quadroMode;
    $('#quadro-mode').innerHTML = modes.map(([id, l]) => `<button data-${proj ? 'pmode' : 'qmode'}="${id}" aria-pressed="${id === cur}">${l}${id === 'rev' && nRev ? ` <span class="n hum">${nRev}</span>` : ''}</button>`).join('');
    if (proj) { renderProjetos(); return; }
    $('#p-sum').innerHTML = '';

    const base = visibleTasks({ ignoreQuad: true });
    const openBase = base.filter((t) => t.status !== 'concluida');
    $('#q-quad').innerHTML = `<button data-qquad="todos" aria-pressed="${state.quadroQuad === 'todos'}">Todos</button>` +
      [1, 2, 3, 4].map((q) => `<button data-qquad="${q}" aria-pressed="${state.quadroQuad === String(q)}">Q${q} <span class="n">${openBase.filter((t) => quadOf(t) === q).length}</span></button>`).join('');

    const waiting = base.filter((t) => t.status === 'aguardando-validacao').length;
    const agentWork = base.filter((t) => t.owner === 'agente' && ['pronto', 'em-andamento'].includes(t.status)).length;
    $('#q-sub').innerHTML = `${base.length} itens em <span class="mono">.dev/tasks/</span> · ${waiting} aguardando sua conferência · agentes com ${agentWork} em execução ou fila`;

    const items = visibleTasks();
    renderBand(base);
    const stage = $('#quadro-stage');
    if (state.quadroMode === 'eis') stage.innerHTML = renderEis(items);
    else if (state.quadroMode === 'lista') stage.innerHTML = renderLista(items);
    else stage.innerHTML = renderRaias(items);
  }

  /* ================= 2b. QUADRO · PROJETOS (PORTFÓLIO / LINHA DO TEMPO / REVISÃO) ================= */
  // Projeto é planejado em outro nível que a tarefa: o recurso escasso é a atenção (limite de WIP),
  // a urgência é derivada (meta × previsão do Git, dias parado) e a decisão é focar, enfileirar, pausar ou encerrar.
  const PRIO = ['foco', 'ativo', 'proximo', 'pausado'];
  const PCOL = {
    foco: { l: 'Foco', s: 'onde vai sua atenção agora' },
    ativo: { l: 'Ativo', s: 'andando, sem ser o centro' },
    proximo: { l: 'Próximo', s: 'entra quando abrir vaga' },
    pausado: { l: 'Pausado', s: 'fora da cabeça, sem culpa' },
    arquivado: { l: 'Arquivado', s: '' },
  };
  const LIM = D.portfolioRules || { foco: 2, ativo: 3 };
  const pDate = (s) => { const m = /^(\d{2})\/(\d{2})$/.exec(s || ''); return m ? new Date(2026, Number(m[2]) - 1, Number(m[1])) : null; };
  const TODAY = pDate(D.today) || new Date();
  const dDays = (a, b) => Math.round((b - a) / 864e5);
  const fmtDay = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  const fmt1 = (n) => n.toFixed(1).replace('.', ',').replace(',0', '');
  const idleDays = (p) => (/dia/.test(p.act) ? parseInt(p.act.replace(/\D/g, ''), 10) || 0 : 0);
  const liveProjects = () => D.projects.filter((p) => p.priority !== 'arquivado');

  function healthOf(p) {
    if (p.ph && [...p.ph].every((c) => c === 'c')) return { k: 'entregue', l: 'Marco entregue', c: 'ok' };
    if (p.priority === 'pausado') return { k: 'pausado', l: `Pausado há ${idleDays(p)} d`, c: '' };
    if (p.priority === 'proximo') return { k: 'fila', l: 'Na fila', c: '' };
    if (p.delta > 0) return { k: 'atrasado', l: `Atrasado +${p.delta} d`, c: 'r' };
    if (idleDays(p) >= 5) return { k: 'parado', l: `Parado há ${idleDays(p)} d`, c: 'w' };
    if (p.delta === 0) return { k: 'limite', l: 'No limite', c: 'w' };
    if (p.delta < 0) return { k: 'prazo', l: 'No prazo', c: 'ok' };
    return { k: 'semmeta', l: 'Sem meta', c: '' };
  }
  // apetite (Shape Up): quanto tempo o projeto MERECE, não quanto vai levar
  function appetiteOf(p) {
    const s = pDate(p.start);
    if (!s || !p.apetite || p.priority === 'pausado') return null;
    const used = Math.max(0, dDays(s, TODAY) / 7);
    return { used, total: p.apetite, over: used > p.apetite };
  }

  function reviewItems() {
    const vagaAtivo = liveProjects().filter((x) => x.priority === 'ativo').length < LIM.ativo;
    return liveProjects().filter((p) => !p.reviewed).map((p) => {
      const h = healthOf(p); const ap = appetiteOf(p);
      let sev = 0; let why = ''; let acts = [];
      if (h.k === 'atrasado' || (ap && ap.over)) {
        sev = 1;
        const parts = [];
        if (h.k === 'atrasado') parts.push(`a previsão do ritmo (${p.prev}) passou da meta (${p.meta}) em ${p.delta} dias`);
        if (ap && ap.over) parts.push(`já consumiu ${fmt1(ap.used)} das ${ap.total} semanas de apetite`);
        why = `${parts.join(' e ')[0].toUpperCase()}${parts.join(' e ').slice(1)}. Aposta de novo, corta escopo ou pausa?`;
        acts = [['bet', 'Apostar +1 semana', 'sec'], ['cut', 'Cortar escopo', 'ghost'], ['pause', 'Pausar', 'ghost']];
      } else if (h.k === 'parado') {
        sev = 2; why = `Sem commit há ${idleDays(p)} dias, mas ocupa uma vaga em ${PCOL[p.priority].l}. Volta a andar ou libera a vaga.`;
        acts = [['pause', 'Pausar', 'sec'], ['keep', 'Manter', 'ghost']];
      } else if (h.k === 'entregue') {
        sev = 3; why = 'Todas as fases do plano foram concluídas. Defina o próximo marco ou arquive.';
        acts = [['milestone', 'Novo marco', 'sec'], ['archive', 'Arquivar', 'ghost']];
      } else if (p.priority === 'pausado' && idleDays(p) >= 10) {
        sev = 4; why = `Pausado há ${idleDays(p)} dias. Pausa longa costuma ser uma decisão adiada.`;
        acts = [['queue', 'Pôr em Próximo', 'sec'], ['archive', 'Arquivar', 'ghost']];
      } else if (p.priority === 'proximo' && vagaAtivo) {
        sev = 5; why = 'Há vaga em Ativo. É o próximo da fila.';
        acts = [['activate', 'Ativar', 'sec'], ['keep', 'Deixar na fila', 'ghost']];
      } else if (h.k === 'limite') {
        sev = 6; why = `A previsão é exatamente a meta (${p.meta}): qualquer atraso estoura.`;
        acts = [['keep', 'Ciente', 'ghost']];
      }
      return { p, h, ap, sev, why, acts };
    }).filter((x) => x.sev).sort((a, b) => a.sev - b.sev);
  }

  function projSearch(p) {
    const q = state.quadroSearch.trim().toLowerCase();
    return !q || p.name.toLowerCase().includes(q) || (p.plan || '').toLowerCase().includes(q) || (p.goal || '').toLowerCase().includes(q);
  }

  function pcard(p) {
    const h = healthOf(p); const ap = appetiteOf(p);
    const open = D.tasks.filter((t) => t.project === p.id && !t.archived && !['concluida', 'descartada'].includes(t.status));
    const wait = open.filter((t) => t.status === 'aguardando-validacao').length + (p.ph.includes('e') ? 1 : 0);
    const q1 = open.filter((t) => quadOf(t) === 1).length;
    const cur = p.phases.find((f) => f.st === 'e' || f.st === 'a') || p.phases.find((f) => f.st === 'p' || f.st === 'b');
    return `<article class="pc ${p.priority}" draggable="true" data-pcard="${p.id}" tabindex="0">
      <div class="top"><i class="led ${projectLed(p)}"></i><b>${esc(p.name)}</b><span class="tag ${h.c}">${esc(h.l)}</span></div>
      <p class="goal" title="Marco atual (goal em .dev/builderdev.json)">${esc(p.goal || p.desc)}</p>
      <div class="pl">${renderTrack(p.ph)}<span class="mono">${esc(p.plan)}${cur ? ` · ${cur.id}` : ''}</span></div>
      ${ap ? `<div class="ap ${ap.over ? 'over' : ''}" title="Apetite: quanto tempo este marco merece"><div class="bar"><i style="width:${Math.min(100, (ap.used / ap.total) * 100)}%"></i></div><span class="mono">${fmt1(ap.used)} de ${ap.total} sem</span></div>` : ''}
      <div class="ft"><span class="mono">${open.length} tarefa${open.length === 1 ? '' : 's'}</span>${q1 ? `<span class="mono q">${q1} Q1</span>` : ''}${wait ? `<span class="mono w">${wait} aguardando você</span>` : ''}<button class="link r" data-ptasks="${p.id}">Tarefas →</button></div>
    </article>`;
  }

  function renderPortfolio() {
    const all = liveProjects();
    const cols = PRIO.map((k) => {
      const list = all.filter((p) => p.priority === k);
      const shown = list.filter(projSearch);
      const lim = LIM[k];
      const full = lim && list.length >= lim;
      const over = lim && list.length > lim;
      return `<div class="pcol ${k}" data-pdrop="${k}">
        <div class="pch"><b>${PCOL[k].l}</b>${lim ? `<span class="lim ${over ? 'over' : full ? 'full' : ''}">${list.length} de ${lim}</span>` : `<span class="n">${list.length}</span>`}<span class="sub">${PCOL[k].s}</span>
          ${lim ? `<div class="slots">${Array.from({ length: Math.max(lim, list.length) }, (_, i) => `<i class="${i < list.length ? (i >= lim ? 'x' : 'on') : ''}"></i>`).join('')}</div>` : '<div class="slots ghost" aria-hidden="true"><i></i></div>'}</div>
        <div class="pcards">${shown.map(pcard).join('') || `<div class="pempty">${k === 'proximo' ? 'Fila vazia · arraste um pausado para cá' : 'Nada aqui'}</div>`}</div>
      </div>`;
    }).join('');
    const arch = D.projects.filter((p) => p.priority === 'arquivado').length;
    const nowN = all.filter((p) => p.priority === 'foco' || p.priority === 'ativo').length;
    return `<div class="pboard"><div class="pgrp agora"><b>Agora</b><span>${nowN} projeto${nowN === 1 ? '' : 's'} disputando sua atenção</span></div><div class="pgrp depois"><b>Depois</b><span>fora da cabeça até abrir vaga</span></div>${cols}</div>
      <div class="legend-row"><span class="row"><span class="lim">2 de 2</span> limite de WIP: projeto a mais em foco divide sua atenção</span><span class="row"><span class="ap mini"><span class="bar"><i style="width:70%"></i></span></span> apetite consumido</span>${arch ? `<span class="row">${arch} arquivado${arch > 1 ? 's' : ''}</span>` : ''}<span class="r">Arraste para mudar a prioridade · coluna cheia pede quem sai</span></div>`;
  }

  function renderTimeline() {
    const t0 = pDate('27/10'); const t1 = pDate('28/12');
    const span = dDays(t0, t1);
    const x = (d) => `${Math.max(0, Math.min(100, (dDays(t0, d) / span) * 100)).toFixed(2)}%`;
    const weeks = []; for (let d = new Date(t0); d <= t1; d = new Date(d.getTime() + 7 * 864e5)) weeks.push(new Date(d));
    const today = `<i class="today" style="left:${x(TODAY)}"></i>`;
    const rows = liveProjects().filter(projSearch).sort((a, b) => PRIO.indexOf(a.priority) - PRIO.indexOf(b.priority)).map((p) => {
      const h = healthOf(p);
      const s = pDate(p.start); const meta = pDate(p.meta); const prev = pDate(p.prev);
      let track = '';
      if (!s) {
        track = `<span class="none">${p.priority === 'proximo' ? 'Na fila · começa quando abrir vaga em Ativo' : 'Não começou · pausado'}${p.apetite ? ` · apetite ${p.apetite} sem` : ''}</span>`;
      } else {
        const end = prev || meta || TODAY;
        const segs = [...p.ph].map((c) => `<i class="${c}"></i>`).join('');
        track += `<div class="bar ${p.priority}" style="left:${x(s)};width:calc(${x(end)} - ${x(s)})">${segs}</div>`;
        if (meta && prev && prev > meta) track += `<div class="overrun" style="left:${x(meta)};width:calc(${x(prev)} - ${x(meta)})" title="Previsão passou da meta em ${p.delta} dias"></div>`;
        if (meta) track += `<i class="mk meta" style="left:${x(meta)}" title="Meta ${p.meta}"></i>`;
        if (p.apetite) { const ae = new Date(s.getTime() + p.apetite * 7 * 864e5); track += `<i class="mk ape ${ae < (prev || end) ? 'over' : ''}" style="left:${x(ae)}" title="Fim do apetite: ${fmtDay(ae)}"></i>`; }
        track += `<span class="lbl" style="left:calc(${x(meta && meta > end ? meta : end)} + 10px)">${prev ? `prev. ${p.prev}` : p.meta !== '—' ? `meta ${p.meta}` : ''}</span>`;
      }
      return `<div class="tl-r ${p.priority}"><div class="tl-n" data-ptasks="${p.id}"><i class="led ${projectLed(p)}"></i><div><b>${esc(p.name)}</b><small><span class="prio-pill ${p.priority}">${PCOL[p.priority].l.toLowerCase()}</span> <span class="tag ${h.c}">${esc(h.l)}</span></small></div></div><div class="tl-t">${today}${track}</div></div>`;
    }).join('');
    return `<div class="tl">
        <div class="tl-r head"><div class="tl-n"></div><div class="tl-t">${weeks.map((w) => `<span class="wk" style="left:${x(w)}">${fmtDay(w)}</span>`).join('')}<span class="now" style="left:${x(TODAY)}">hoje ${D.today}</span>${today}</div></div>
        ${rows}
      </div>
      <div class="legend-row"><span class="row"><span class="lg-bar"></span> plano até a previsão do ritmo do Git</span><span class="row"><i class="lg-meta"></i> meta</span><span class="row"><i class="lg-ape"></i> fim do apetite</span><span class="row"><span class="lg-over"></span> previsão além da meta</span><span class="r">Previsão passou do apetite? A decisão fica na Revisão</span></div>`;
  }

  function renderRevisao() {
    const items = reviewItems().filter((it) => projSearch(it.p));
    const okList = liveProjects().filter((p) => !items.some((it) => it.p === p));
    const row = ({ p, h, ap, why, acts }) => `<div class="rv">
        <div class="rv-n"><i class="led ${projectLed(p)}"></i><div><b>${esc(p.name)}</b><small><span class="prio-pill ${p.priority}">${PCOL[p.priority].l.toLowerCase()}</span> ${esc(p.goal || '')}</small></div></div>
        <div class="rv-w"><span class="tag ${h.c}">${esc(h.l)}</span><p>${esc(why)}</p>
          <div class="facts mono">${p.meta !== '—' ? `meta ${p.meta}` : 'sem meta'}${p.prev !== '—' ? ` · previsão ${p.prev}` : ''}${ap ? ` · apetite ${fmt1(ap.used)}/${ap.total} sem` : ''} · última atividade ${esc(p.act)}</div></div>
        <div class="rv-a">${acts.map(([a, l, k]) => `<button class="btn ${k} sm" data-pact="${a}|${p.id}">${l}</button>`).join('')}</div>
      </div>`;
    return `${items.length ? items.map(row).join('') : '<div class="rv-empty">Nenhum projeto pede decisão agora.</div>'}
      ${okList.length ? `<div class="rv-ok"><b>Sem decisão pendente</b>${okList.map((p) => `<span><i class="led ${projectLed(p)}"></i>${esc(p.name)}</span>`).join('')}</div>` : ''}
      <div class="legend-row"><span>Revisão semanal: atrasado ou apetite estourado primeiro, depois parado, entregue, pausado há muito e a fila</span><span class="r">Cada decisão grava em .dev/builderdev.json ou no plano</span></div>`;
  }

  function renderProjetos() {
    const all = liveProjects();
    const foco = all.filter((p) => p.priority === 'foco').length;
    const ativo = all.filter((p) => p.priority === 'ativo').length;
    const nRev = reviewItems().length;
    $('#q-sub').innerHTML = `${all.length} projetos · ${foco} de ${LIM.foco} em foco · ${ativo} de ${LIM.ativo} ativos · ${nRev ? `<button class="link" data-pmode="rev">${nRev} pedem decisão</button>` : 'nada pede decisão'}`;
    const late = all.filter((p) => healthOf(p).k === 'atrasado');
    const andando = foco + ativo;
    $('#p-sum').innerHTML = `
      <div><small>Atenção</small><b>${andando} projeto${andando === 1 ? '' : 's'} andando</b><span>${foco > LIM.foco ? `<em class="r">foco acima do limite</em>` : `${LIM.foco - foco ? `${LIM.foco - foco} vaga em foco` : 'foco cheio'} · ${LIM.ativo - ativo > 0 ? `${LIM.ativo - ativo} vaga${LIM.ativo - ativo > 1 ? 's' : ''} em ativo` : 'ativo cheio'}`}</span></div>
      <div><small>Metas</small><b>${late.length ? `${late.length} atrasado${late.length > 1 ? 's' : ''}` : 'Todas no prazo'}</b><span>${late.map((p) => `${esc(p.name)} +${p.delta} d`).join(' · ') || 'previsão pelo ritmo do Git'}</span></div>
      <div><small>Esperando você</small><b>${all.reduce((n, p) => n + D.tasks.filter((t) => t.project === p.id && t.status === 'aguardando-validacao').length + (p.ph.includes('e') ? 1 : 0), 0)} entregas</b><span>em ${all.filter((p) => p.ph.includes('e') || D.tasks.some((t) => t.project === p.id && t.status === 'aguardando-validacao')).map((p) => esc(p.name)).join(', ')}</span></div>
      <div><small>Fila</small><b>${all.filter((p) => p.priority === 'proximo').length} em Próximo</b><span>${all.filter((p) => p.priority === 'pausado').length} pausados</span></div>`;
    const stage = $('#quadro-stage');
    if (state.projMode === 'tempo') stage.innerHTML = renderTimeline();
    else if (state.projMode === 'rev') stage.innerHTML = renderRevisao();
    else stage.innerHTML = renderPortfolio();
  }

  function setPrio(p, to, quiet = false) {
    const from = p.priority;
    p.priority = to;
    if (to === 'ativo' || to === 'foco') { if (!p.start) p.start = D.today; p.act = 'agora'; }
    if (!quiet) toast(`${p.name}: ${PCOL[from].l} → ${PCOL[to].l} · .dev/builderdev.json`);
  }

  function moveProject(p, to, anchor) {
    if (!p || p.priority === to) return;
    const inCol = liveProjects().filter((x) => x.priority === to);
    if (LIM[to] && inCol.length >= LIM[to]) {
      const next = to === 'foco' ? 'ativo' : 'proximo';
      openMenu(anchor, `<div class="lb">${PCOL[to].l} está cheio (${inCol.length} de ${LIM[to]}). Quem sai para ${p.name} entrar?</div>
        ${inCol.map((x) => `<button data-pswap="${p.id}|${x.id}|${to}|${next}">${esc(x.name)}<small>→ ${PCOL[next].l}</small></button>`).join('')}
        <div class="sep"></div><button data-pswap-force="${p.id}|${to}">Entrar mesmo assim<small>${inCol.length + 1} de ${LIM[to]}</small></button>`);
      return;
    }
    setPrio(p, to);
    renderAll();
  }

  function projAction(act, p) {
    const meta = pDate(p.meta);
    if (act === 'bet') {
      const nm = meta ? fmtDay(new Date(meta.getTime() + 7 * 864e5)) : null;
      ask({
        title: `Apostar mais 1 semana em ${p.name}?`,
        body: `${nm ? `A meta passa de ${p.meta} para ${nm} em .dev/plans/${p.plan}.md` : 'O plano ganha 1 semana'} e o apetite vai de ${p.apetite} para ${p.apetite + 1} semanas. Se estourar de novo, a pergunta volta na Revisão.`,
        ok: 'Apostar',
        onOk: () => {
          if (nm) { p.meta = nm; const pv = pDate(p.prev); if (pv) p.delta = dDays(pDate(nm), pv); }
          p.apetite += 1; p.reviewed = true;
          if (p.delta <= 0) p.sig = p.sig.filter(([c]) => c !== 'r');
          renderAll(); toast(`${p.name}: meta ${p.meta} · apetite ${p.apetite} sem`);
        },
      });
      return;
    }
    if (act === 'cut') { go('plano', { projectId: p.id }); toast('Escolha as fases que saem; elas vão para "Fora do escopo" do plano'); return; }
    if (act === 'pause') { setPrio(p, 'pausado'); renderAll(); return; }
    if (act === 'queue') { setPrio(p, 'proximo'); renderAll(); return; }
    if (act === 'activate') { moveProject(p, 'ativo', $('#quadro-mode')); return; }
    if (act === 'keep') { p.reviewed = true; renderAll(); toast(`${p.name} sai da Revisão desta semana`); return; }
    if (act === 'archive') {
      ask({ title: `Arquivar ${p.name}?`, body: 'Sai do portfólio, do menu lateral e da abertura das sessões. Os arquivos e o histórico no Git continuam; dá para reativar pela Carteira.', ok: 'Arquivar', onOk: () => { p.priority = 'arquivado'; renderAll(); toast(`${p.name} arquivado · .dev/builderdev.json`); } });
      return;
    }
    if (act === 'milestone') {
      ask({ title: `Próximo marco de ${p.name}`, body: 'Uma linha dizendo o que é "pronto". Vira o goal do projeto; depois, /plan cria o plano em fases.', ok: 'Definir marco', input: true, placeholder: 'Ex.: lembretes por e-mail funcionando para 10 usuários', onOk: (v) => { if (!v) return; p.goal = v; p.reviewed = true; renderAll(); toast(`Marco definido em .dev/builderdev.json · rode /plan para as fases`); } });
    }
  }

  /* ================= 3. CARTEIRA ================= */
  function renderCarteira() {
    const filters = [
      { id: 'todos', label: 'Todos', fn: () => true },
      { id: 'foco', label: 'Foco', fn: (p) => p.priority === 'foco' },
      { id: 'aguardando', label: 'Aguardando', fn: (p) => p.ph.includes('e') },
      { id: 'executando', label: 'Executando', fn: (p) => p.ph.includes('a') },
      { id: 'pausado', label: 'Pausados', fn: (p) => p.priority === 'pausado' },
    ];
    $('#cart-seg').innerHTML = filters.map((f) => `<button data-cfilter="${f.id}" aria-pressed="${state.cartFilter === f.id}">${f.label} <span class="n">${D.projects.filter(f.fn).length}</span></button>`).join('');

    const activeFn = filters.find((f) => f.id === state.cartFilter).fn;
    const q = state.cartSearch.trim().toLowerCase();
    const list = D.projects.filter((p) => activeFn(p) && (!q || p.name.toLowerCase().includes(q) || p.plan.toLowerCase().includes(q)));

    $('#cart-rows').innerHTML = list.map((p) => {
      const tasksOpen = D.tasks.filter((t) => t.project === p.id && t.status !== 'concluida');
      const q1Count = tasksOpen.filter((t) => t.urgency === 'alta' && t.importance === 'alta').length;
      const donePh = [...p.ph].filter((c) => c === 'c').length;
      return `<tr data-open-proj="${p.id}">
        <td><div class="pn"><i class="led ${projectLed(p)}"></i><div><b>${esc(p.name)}</b><small class="mono">${esc(p.branch)}</small></div></div></td>
        <td><button class="prio-pill ${p.priority}" data-cycle-prio="${p.id}" title="Clique para alternar prioridade">${p.priority}</button></td>
        <td><div class="trk">${renderTrack(p.ph)}<span class="mono">${donePh}/${p.ph.length}</span></div><small>${esc(p.plan)}</small></td>
        <td>
          <div class="mono" style="font-size:12px">${tasksOpen.length} tarefa${tasksOpen.length === 1 ? '' : 's'}${q1Count ? ` · <span style="color:var(--human-ink)">${q1Count} Q1</span>` : ''}</div>
          <small class="mono">${fmtTok(p.tokens7d)} tok · ${fmtUsd(p.cost7d)}</small>
        </td>
        <td><span class="readout ${p.delta > 0 ? 'late' : ''}">${esc(p.prev)}</span>${p.delta ? `<span class="delta ${p.delta > 0 ? 'late' : 'ok'}">${p.delta > 0 ? '+' : ''}${p.delta}d</span>` : ''}</td>
        <td><div class="sig">${p.sig.map(([cls, txt]) => `<span class="tag ${cls === 'dirty' ? 'w' : cls}">${esc(txt)}</span>`).join('') || '<span class="muted">—</span>'}</div></td>
        <td><div class="row-acts">
          <button class="btn ghost sm" data-capture-proj="${p.id}" title="Nova tarefa neste projeto">+ Tarefa</button>
          <button class="btn ghost sm" data-q-proj-go="${p.id}" title="Abrir Quadro deste projeto">Quadro</button>
        </div></td>
      </tr>`;
    }).join('');

    $('#gitonly-box').innerHTML = `<summary>${D.gitOnlyRepos.length} repositórios só git, sem configuração BuilderDev</summary><div class="chips">${D.gitOnlyRepos.map((r) => `<span>${esc(r)}</span>`).join('')}</div>`;
  }

  /* ================= 4. PLANO ================= */
  // liga as fases dependentes com curvas; refeito no resize porque depende do tamanho real dos cards
  function drawEdges(g, edges, p) {
    const svg = g.querySelector('.pt-edges'); if (!svg) return;
    const gr = g.getBoundingClientRect();
    svg.setAttribute('width', g.scrollWidth); svg.setAttribute('height', g.scrollHeight);
    svg.innerHTML = edges.map(([from, to]) => {
      const a = g.querySelector(`[data-ph="${from}"]`)?.getBoundingClientRect();
      const b = g.querySelector(`[data-ph="${to}"]`)?.getBoundingClientRect();
      if (!a || !b) return '';
      const x1 = a.right - gr.left + g.scrollLeft; const y1 = a.top + a.height / 2 - gr.top;
      const x2 = b.left - gr.left + g.scrollLeft; const y2 = b.top + b.height / 2 - gr.top;
      const c = Math.max(14, (x2 - x1) / 2);
      const st = p.phases.find((x) => x.id === from)?.st;
      return `<path class="${st === 'c' ? 'done' : st === 'e' ? 'wait' : ''}" d="M${x1} ${y1} C${x1 + c} ${y1}, ${x2 - c} ${y2}, ${x2} ${y2}"/>`;
    }).join('');
    g._edges = edges; g._plan = p;
  }
  window.addEventListener('resize', () => { const g = document.getElementById('plan-graph'); if (g && g._edges && g.offsetParent) drawEdges(g, g._edges, g._plan); });

  function renderPlano() {
    const p = D.projects.find((x) => x.id === state.projectId) || D.projects[0];
    if (state.phaseIdx >= p.phases.length) state.phaseIdx = 0;
    const done = p.phases.filter((f) => f.st === 'c').length;
    const stCls = (st) => ({ c: 'c', e: 'e', a: 'a', b: 'b', p: 'p' }[st] || 'p');

    $('#plan-head').innerHTML = `
      <div class="ph-main">
        <div class="crumbs">
          <span class="mono">${esc(p.name)} / ${esc(p.plan)}</span>
          <span class="prio-pill ${p.priority}" data-cycle-prio="${p.id}">${p.priority}</span>
          ${p.fromTask ? `<button class="tag" data-open-task="${p.fromTask}">Origem: .dev/tasks/${esc(p.fromTask)}</button>` : ''}
        </div>
        <h2>${esc(p.planTitle)}</h2>
        <p>${esc(p.desc)}</p>
      </div>
      <dl class="ph-stats">
        <div><dt>Progresso</dt><dd>${done}<span>/${p.phases.length}</span></dd></div>
        <div><dt>Meta</dt><dd>${esc(p.meta)}</dd></div>
        <div><dt>Previsão</dt><dd class="${p.delta > 0 ? 'late' : ''}">${esc(p.prev)}</dd></div>
        <div><dt>Ritmo</dt><dd>${esc(p.ritmo)}</dd></div>
      </dl>
      <div class="ph-bar" aria-hidden="true">${p.phases.map((f) => `<i class="${stCls(f.st)}"></i>`).join('')}</div>`;

    // Grafo de fases: colunas pela profundidade de dependência; fases da mesma coluna podem correr em paralelo.
    // Sem "deps" declarado, a fase depende da anterior (plano linear).
    const depsOf = (f, i) => f.deps || (i > 0 ? [p.phases[i - 1].id] : []);
    const lvl = {}; const rowsAt = {}; const pos = {};
    p.phases.forEach((f, i) => {
      lvl[f.id] = Math.max(0, ...depsOf(f, i).map((d) => (lvl[d] ?? 0) + 1));
      rowsAt[lvl[f.id]] = (rowsAt[lvl[f.id]] || 0) + 1;
      pos[f.id] = rowsAt[lvl[f.id]];
    });
    const cols = Math.max(...Object.values(lvl)) + 1;
    const ready = p.phases.filter((f, i) => f.st === 'p' && depsOf(f, i).every((d) => p.phases.find((x) => x.id === d)?.st === 'c'));
    const parCols = Object.values(rowsAt).filter((n) => n > 1).length;
    $('#plan-par').textContent = ready.length > 1 ? `${ready.length} fases podem começar em paralelo`
      : ready.length === 1 ? `${ready[0].id.toUpperCase()} já pode começar${parCols ? ' · há fases em paralelo' : ''}`
      : parCols ? 'Fases na mesma coluna correm em paralelo' : 'Clique numa fase para inspecionar';
    const g = $('#plan-graph');
    g.style.setProperty('--cols', cols);
    g.innerHTML = '<svg class="pt-edges" aria-hidden="true"></svg>' + p.phases.map((f, i) => {
      const dp = depsOf(f, i);
      const nonLinear = f.deps && !(dp.length === 1 && i > 0 && dp[0] === p.phases[i - 1].id);
      return `<button class="pt ${stCls(f.st)}${ready.includes(f) ? ' ready' : ''}" data-pick-phase="${i}" data-ph="${f.id}" aria-pressed="${i === state.phaseIdx}" style="grid-column:${lvl[f.id] + 1};grid-row:${pos[f.id]}">
        <span class="pt-k"><span class="pt-dot">${f.st === 'c' ? icon('check') : ''}</span><span class="mono">${f.id.toUpperCase()}</span><span class="pt-st">${ready.includes(f) ? 'Pode começar' : ST_LABEL[f.st]}</span></span>
        <span class="pt-t">${esc(f.title)}</span>
        <span class="pt-m">${nonLinear ? `após ${dp.map((d) => d.toUpperCase()).join(' + ')}` : `${f.files.length} arquivo${f.files.length === 1 ? '' : 's'}`}${f.gates.length ? ` · ${f.gates.length} portão${f.gates.length === 1 ? '' : 'ões'}` : ''}</span>
      </button>`;
    }).join('');
    const edges = [];
    p.phases.forEach((f, i) => depsOf(f, i).forEach((d) => edges.push([d, f.id])));
    drawEdges(g, edges, p);

    $('#plan-legend').textContent = `${done} de ${p.phases.length} concluídas`;
    $('#steps').innerHTML = p.phases.map((f, i) => `
      <li data-pick-phase="${i}" aria-selected="${i === state.phaseIdx}">
        <span class="num ${f.st}">${f.id.toUpperCase()}</span>
        <div><b>${esc(f.title)}</b><small>${f.files.length} arquivo${f.files.length === 1 ? '' : 's'}${f.gates.length ? ` · portões: ${f.gates.join(', ')}` : ''}</small></div>
        <span class="tag ${f.st === 'e' ? 'e' : f.st === 'a' ? 'a' : ''}">${ST_LABEL[f.st]}</span>
      </li>`).join('');

    const cur = p.phases[state.phaseIdx];
    const matchRev = D.reviews.find((r) => r.project === p.id && r.kind === 'phase');
    const action = cur.st === 'e' && matchRev ? `<button class="btn go" data-open-review="${matchRev.id}">Revisar entrega</button>`
      : cur.st === 'p' ? `<button class="btn pri" data-delegate-phase="${p.id}/${cur.id}">Executar fase com agente (ACP)</button>`
      : cur.st === 'a' ? `<button class="btn sec" data-go="agentes">Acompanhar execução →</button>` : '';
    $('#plan-detail').innerHTML = `
      <div class="pd-top">
        <span class="tag ${cur.st === 'e' ? 'e' : cur.st === 'a' ? 'a' : ''}">${cur.id.toUpperCase()} · ${ST_LABEL[cur.st]}</span>
        ${cur.commit && cur.commit !== '—' ? `<span class="mono muted">${esc(cur.commit)}</span>` : ''}
      </div>
      <div>
        <h3>${esc(cur.title)}</h3>
        <p>${esc(cur.goal)}</p>
      </div>
      <dl class="pd-meta">
        <div><dt>Verificação</dt><dd class="mono">${esc(cur.verify)}</dd></div>
        <div><dt>Portões</dt><dd>${cur.gates.length ? cur.gates.map((g) => `<span class="tag">${esc(g)}</span>`).join('') : '<span class="muted">nenhum</span>'}</dd></div>
        <div><dt>Depende de</dt><dd>${depsOf(cur, state.phaseIdx).length ? depsOf(cur, state.phaseIdx).map((d) => `<span class="tag">${d.toUpperCase()}</span>`).join("") : '<span class="muted">início do plano</span>'}</dd></div>
        <div><dt>Libera</dt><dd>${(() => { const nx = p.phases.filter((f, i) => depsOf(f, i).includes(cur.id)); return nx.length ? nx.map((f) => `<span class="tag">${f.id.toUpperCase()}</span>`).join("") : '<span class="muted">fim do plano</span>'; })()}</dd></div>
        <div class="wide"><dt>Skills vinculadas</dt><dd>${cur.skills.length ? cur.skills.map((s) => `<span class="tag">${esc(s)}</span>`).join('') : '<span class="muted">Agente escolhe do catálogo</span>'}</dd></div>
      </dl>
      <div>
        <h4>Escopo de arquivos <span class="muted">${cur.files.length}</span></h4>
        <ul class="files">${cur.files.map((fp) => `<li><span>${esc(fp)}</span></li>`).join('')}</ul>
      </div>
      ${action ? `<div class="pd-act">${action}</div>` : ''}`;
  }

  /* ================= 5. AGENTES (CAIXA DE SESSÕES · SUBPÁGINA TOKENS E CUSTOS) ================= */
  function sessionItems() {
    return D.sessions.map((s) => {
      const run = D.agentsLive.find((a) => a.session === s.id);
      const st = run ? (run.status === 'paused_stop' ? 'stop' : 'run') : s.state === 'ociosa' ? 'idle' : s.state === 'encerrada' ? 'done' : 'open';
      return { s, run, st };
    });
  }

  function renderAgentes() {
    $('#v-agentes').classList.toggle('costs', state.agTab === 'costs');
    if (state.agTab === 'costs') { renderCustos(); return; }
    $('#ag-head').innerHTML = `
      <div><h1>Agentes</h1><p>Cada execução ou sessão é uma conversa. Abra, acompanhe, responda ou retome.</p></div>
      <div class="actions"><button class="link" data-agtab="costs">Tokens e custos →</button><button class="btn pri" data-dock-delegate>Delegar tarefa</button></div>`;

    const all = sessionItems();
    const list = all.filter((x) => state.agFilter === 'todas' || (state.agFilter === 'acp' ? x.run : !x.run));
    if (!all.some((x) => x.s.id === state.agSel)) state.agSel = all[0]?.s.id;
    const G = [['stop', 'Esperando você', 'e'], ['run', 'Executando', ''], ['open', 'Abertas no terminal', ''], ['idle', 'Ociosas', ''], ['done', 'Encerradas', '']];
    const item = ({ s, run, st }) => {
      const tk = task(run?.task || s.linked);
      const title = run ? (tk ? tk.title : run.target) : s.linked;
      return `<button class="si" data-ag-sel="${s.id}" aria-selected="${s.id === state.agSel}">
        <i class="led ${st === 'stop' ? 'e' : st === 'run' ? 'a' : st === 'done' ? 'c' : ''}"></i>
        <div style="min-width:0"><b>${esc(title)}</b><small>${esc(pname(s.project))} · ${esc(s.runner)} · ${esc(s.id)}</small>${st === 'stop' ? `<div class="q">Parada (negócio): ${esc(run.stopTitle || run.stopQuestion)}</div>` : ''}</div>
        <div class="r">${run ? elapsedShort(run.elapsed) : esc(s.when)}<span>${fmtTok(run ? run.tokens : s.total)}</span></div>
      </button>`;
    };
    const listHtml = G.map(([k, l, cls]) => {
      const g = list.filter((x) => x.st === k);
      return g.length ? `<div class="g ${cls}">${l} · ${g.length}</div>${g.map(item).join('')}` : '';
    }).join('') || '<div class="g">Nenhuma sessão neste filtro</div>';
    const tok7 = D.projects.reduce((s, p) => s + p.tokens7d, 0);
    const cost7 = D.projects.reduce((s, p) => s + p.cost7d, 0);

    $('#ag-stage').innerHTML = `<div class="mail">
      <section class="card list" aria-label="Sessões">
        <div class="list-h"><div class="segmented" role="group" aria-label="Filtrar sessões">
          <button data-ag-filter="todas" aria-pressed="${state.agFilter === 'todas'}">Todas <span class="n">${all.length}</span></button>
          <button data-ag-filter="acp" aria-pressed="${state.agFilter === 'acp'}">ACP <span class="n">${all.filter((x) => x.run).length}</span></button>
          <button data-ag-filter="vinc" aria-pressed="${state.agFilter === 'vinc'}">Vinculadas <span class="n">${all.filter((x) => !x.run).length}</span></button>
        </div></div>
        <div style="overflow:auto;padding-bottom:8px">${listHtml}</div>
        <div class="list-f"><span>7 dias</span><span>${fmtTok(tok7)} tok</span><span>${fmtUsd(cost7)}</span></div>
      </section>
      <section class="card det" aria-label="Detalhe">${renderSessao(all.find((x) => x.s.id === state.agSel))}</section>
    </div>`;
  }

  function renderSessao(x) {
    if (!x) return '<div class="idle">Selecione uma sessão.</div>';
    const { s, run, st } = x;
    const tk = task(run?.task || s.linked);
    const opening = st === 'run' || st === 'stop' || st === 'open' ? openingOf(s.project) : s.opening;
    const title = run ? (tk ? tk.title : run.target) : `Sessão vinculada a ${s.linked}`;
    const kind = tk ? (tk.plan ? `plano ${tk.plan}` : 'tarefa leve') : 'fase de plano';
    const stateTxt = { run: `Executando há ${run?.elapsed.split(' ')[0]} min`, stop: 'Parada declarada há 3 min', open: 'Aberta no terminal', idle: `Ociosa · última atividade ${s.when}`, done: `Encerrada ${s.when}` }[st];
    const acts = {
      run: `<button class="btn ghost sm" data-toast="Sinal de pausa enviado ao runner ACP">${icon('pause')}Pausar</button><button class="btn sec sm" data-toast="Abrindo ${s.id} no terminal">${icon('term')}Abrir no terminal</button>`,
      stop: `<button class="btn sec sm" data-toast="Abrindo ${s.id} no terminal">${icon('term')}Abrir no terminal</button>`,
      open: `<button class="btn sec sm" data-toast="Sessão ${s.id} vinculada via ponte MCP local">Vincular a tarefa</button>`,
      idle: `<button class="btn sec sm" data-ag-resume="${s.id}">Retomar</button>`,
      done: '',
    }[st];
    const files = (tk && tk.files && tk.files.length) ? tk.files : [];
    const tab = state.agDetTab;
    const lines = run ? run.stream.map((l) => { const m = l.match(/^\[([^\]]+)\]\s*(.*)$/); return m ? [m[1], m[2]] : ['', l]; }) : [];
    let body = '';
    if (!run) {
      body = `<div class="idle">${st === 'done' ? `Sessão encerrada ${esc(s.when)}, com ${fmtTok(s.total)} tokens e ${s.compactions} compactaç${s.compactions === 1 ? 'ão' : 'ões'}.` : `Sem execução ativa. ${st === 'idle' ? `Retome para continuar <span class="mono">${esc(s.linked)}</span> de onde parou (<span class="mono">--resume ${esc(s.id)}</span>).` : 'Vincule a uma tarefa para o agente reportar no Quadro.'}`}</div>`;
    } else if (tab === 'files') {
      body = `<div class="log"><ul class="files">${files.length ? files.map((f) => `<li><span>${esc(f.path || f)}</span><span>${f.add != null ? `<span class="add">+${f.add}</span> <span class="del">−${f.del}</span>` : ''}</span></li>`).join('') : '<li>Nenhum arquivo alterado ainda</li>'}</ul></div>`;
    } else if (tab === 'ctx') {
      const mcps = D.mcps.filter((m) => m.status === 'ativo' && mcpApplies(m, s.project));
      body = `<div class="log"><div class="l"><span class="ts">base</span><span>CLAUDE.md, índices e catálogo de skills · ${fmtTok(baseOf(s.project))}</span></div>${mcps.map((m) => `<div class="l"><span class="ts">mcp</span><span>${esc(m.name)} · ${m.tools} tools · ${fmtTok(m.tokensPerTurn)}</span></div>`).join('')}<div class="l now"><span class="ts">total</span><span>${fmtTok(opening)} na abertura · meta ≤ 4k</span></div></div>`;
    } else {
      body = `<div class="log">${lines.map((l, i) => `<div class="l ${i === lines.length - 1 ? `now ${st === 'run' ? 'live' : ''}` : ''}"><span class="ts">${esc(l[0])}</span><span class="${/Decisão humana|Orientação humana/.test(l[1]) ? 'hu' : ''}">${esc(l[1])}</span></div>`).join('')}</div>`;
    }
    const pts = [0, 0.09, 0.19, 0.37, 0.57, 0.8, 1];
    const W = 198; const H = 50;
    const path = pts.map((v, i) => `${(i / (pts.length - 1)) * W},${H - v * H}`).join(' ');
    return `
      <div class="det-h">
        <div class="top"><i class="led ${st === 'stop' ? 'e' : st === 'run' ? 'a' : st === 'done' ? 'c' : ''}"></i>${esc(stateTxt)} · ${esc(pname(s.project))} · ${esc(kind)}<div class="r">${acts}</div></div>
        <h2>${esc(title)}</h2>
        <div class="ro">
          <span class="readout"><small>runner</small>${esc(s.runner)}${run ? ' · ACP' : ''}</span>
          <span class="readout"><small>modelo</small>${esc(s.model.replace('Claude ', ''))}</span>
          <span class="readout"><small>tokens</small>${fmtTok(run ? run.tokens : s.total)}</span>
          <span class="readout"><small>custo</small>${fmtUsd(run ? run.cost : s.cost)}</span>
          <span class="readout ${openCls(opening)}"><small>abertura</small>${fmtTok(opening)}</span>
        </div>
      </div>
      ${st === 'stop' ? `<div class="stopq"><b style="font-weight:500">${esc(run.stopTitle || 'Parada declarada')}:</b> ${esc(run.stopQuestion)}
        ${run.choices ? `<div class="ch">${run.choices.map((c, i) => `<button data-stop-choice="${run.id}|${i}"><b>${esc(c.t)}</b>${esc(c.d)}</button>`).join('')}</div>` : ''}</div>` : ''}
      ${run ? `<div class="tabs" role="group" aria-label="Detalhe">
        <button data-ag-tab="stream" aria-pressed="${tab === 'stream'}">Streaming</button>
        <button data-ag-tab="files" aria-pressed="${tab === 'files'}">Arquivos <span class="n">${files.length}</span></button>
        <button data-ag-tab="ctx" aria-pressed="${tab === 'ctx'}">Contexto carregado</button>
      </div>` : ''}
      <div class="body">
        ${body}
        <aside class="side2">
          <div><h4>Tokens nesta sessão</h4>
            <svg class="spark" viewBox="0 0 ${W} ${H + 2}" preserveAspectRatio="none" aria-label="Tokens acumulados"><polyline points="0,${H} ${path} ${W},${H}" fill="var(--ai-bg)" stroke="none" opacity=".8"/><polyline points="${path}" fill="none" stroke="var(--ai)" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>
            <div class="row" style="font-size:11.5px;color:var(--ink3)">início<span class="num">${run ? 'agora' : esc(s.when)}</span></div>
          </div>
          <div><h4>Skills ativas</h4>${run ? `<span class="skill-chip ${/autônoma/.test(run.skill) ? 'auto' : ''}">${esc(run.skill.replace(/ \(.*\)/, ''))}</span>` : '<span class="muted" style="font-size:12px">nenhuma</span>'}</div>
          <div><h4>Vínculo</h4>
            <div class="row">${tk ? 'Tarefa' : 'Plano'}<span class="num ell" style="max-width:120px">${esc(tk ? tk.id : s.linked)}</span></div>
            <div class="row">Compactações<span class="num">${s.compactions}</span></div>
            <div class="row">Paradas<span class="num">${st === 'stop' ? 1 : 0}</span></div>
          </div>
        </aside>
      </div>
      ${run ? `<div class="comp"><input id="ag-msg" placeholder="${st === 'stop' ? 'Ou escreva outra resposta para destravar o agente…' : 'Mandar orientação ao agente pela ponte MCP…'}" aria-label="Mensagem ao agente"><button class="btn ${st === 'stop' ? 'go' : 'sec'}" data-ag-send="${run.id}">${st === 'stop' ? 'Responder e retomar' : 'Enviar'}</button></div>` : ''}`;
  }

  function renderCustos() {
    const mult = state.agPeriod === 'hoje' ? 0.22 : state.agPeriod === '30d' ? 3.8 : 1;
    const totalTok = Math.round(D.projects.reduce((s, p) => s + p.tokens7d, 0) * mult);
    const totalCost = D.projects.reduce((s, p) => s + p.cost7d, 0) * mult;
    const totalComp = Math.round(D.projects.reduce((s, p) => s + p.compactions7d, 0) * mult);
    $('#ag-head').innerHTML = `
      <div><h1>Tokens e custos</h1><p>Consumo lido dos transcripts e do ACP, por projeto e por modelo.</p></div>
      <div class="actions">
        <button class="link" data-agtab="live">← Agentes</button>
        <select class="select" id="ag-period" aria-label="Período">
          <option value="7d" ${state.agPeriod === '7d' ? 'selected' : ''}>Últimos 7 dias</option>
          <option value="hoje" ${state.agPeriod === 'hoje' ? 'selected' : ''}>Hoje</option>
          <option value="30d" ${state.agPeriod === '30d' ? 'selected' : ''}>Últimos 30 dias</option>
        </select>
      </div>`;
    const rows = D.projects.map((p) => {
      const exp = state.expandedCost.has(p.id);
      const op = openingOf(p.id);
      return `
        <tr data-toggle-cost="${p.id}">
          <td><b>${esc(p.name)}</b><small>${p.sessionsCount} sessões · clique para detalhar modelos</small></td>
          <td><span class="readout ${openCls(op)}">${fmtTok(op)}</span></td>
          <td class="mono">${fmtTok(Math.round(p.tokens7d * mult))}</td>
          <td class="mono ${p.compactions7d >= 3 ? 'late' : ''}">${p.compactions7d}</td>
          <td class="mono"><b>${fmtUsd(p.cost7d * mult)}</b></td>
        </tr>
        ${exp && p.models.length ? `<tr class="expand-row"><td colspan="5"><div class="model-sub">${p.models.map((m) => `<div><span>${esc(m.model)}</span><span class="muted">(${esc(m.runner)})</span><span class="mono">${fmtTok(Math.round(m.tokens * mult))} tok · ${fmtUsd(m.cost * mult)}</span></div>`).join('')}</div></td></tr>` : ''}`;
    }).join('');
    const globals = D.mcps.filter((m) => m.status === 'ativo' && m.scope === 'global' && !m.builtin);
    const gTok = globals.reduce((s, m) => s + m.tokensPerTurn, 0);
    $('#ag-stage').innerHTML = `
      <div class="instr">
        <div><small><i class="led a"></i>Ativos agora</small><b class="ai">${D.agentsLive.length}</b><span class="sub">${D.agentsLive.filter((r) => r.status === 'paused_stop').length} aguardando resposta</span></div>
        <div><small>Tokens (${state.agPeriod})</small><b>${fmtTok(totalTok)}</b><span class="sub">lidos de transcripts + ACP</span></div>
        <div><small>Custo estimado</small><b>${fmtUsd(totalCost)}</b><span class="sub">assinatura local + tabela de ref.</span></div>
        <div><small>Compactações</small><b class="${totalComp >= 5 ? 'late' : ''}">${totalComp}</b><span class="sub">${totalComp >= 5 ? 'atlas concentrou 4 eventos' : 'dentro do saudável'}</span></div>
      </div>
      <section class="card">
        <div class="card-h"><h2>Consumo e custo estimado por projeto</h2><div class="aside"><span>Meta de abertura: ≤ 4k tokens</span></div></div>
        <table class="tbl">
          <thead><tr><th>Projeto</th><th>Abertura</th><th>Tokens (${state.agPeriod})</th><th>Compactações</th><th>Custo est.</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </section>
      ${gTok ? `<section class="card" style="padding:16px 18px;display:flex;align-items:center;gap:12px">
        <i class="led w"></i>
        <div style="font-size:13.5px"><b>Diagnóstico de contexto:</b> ${globals.map((m) => esc(m.name)).join(' e ')} carregam ${fmtTok(gTok)} em toda abertura, nos 7 projetos. <span class="mono">atlas</span> chega a ${fmtTok(openingOf('atlas'))}. Desligar onde não são usados devolve esse peso.</div>
        <button class="btn sec sm" style="margin-left:auto" data-go="capacidades" data-cap-tab="projeto">Revisar por projeto</button>
      </section>` : ''}`;
  }

  /* ================= 6. CAPACIDADES (SKILLS POR TIPO · MCPS · POR PROJETO) ================= */
  const TIPOS = {
    sem: { l: 'Sem tipo', s: 'importadas e ainda não classificadas', ic: 'plus' },
    fluxo: { l: 'Fluxo BuilderDev', s: 'o ciclo de cada tarefa: planejar, lembrar, encerrar', ic: 'plan' },
    portao: { l: 'Portões de auditoria', s: 'chamadas pela auditoria da fase, por papel', ic: 'check' },
    especialidade: { l: 'Especialidades', s: 'conhecimento técnico, lido sob demanda', ic: 'spark' },
  };
  const ORL = { plugin: 'plugin', usuario: 'usuário', projeto: 'projeto' };
  const ORIGIN = {
    projeto: { l: 'Do projeto', s: '.claude/skills · versionadas no repositório' },
    usuario: { l: 'Do usuário', s: '~/.claude/skills · valem em todos os projetos' },
    plugin: { l: 'De plugins', s: 'valem onde o plugin está ativo' },
  };
  const PAPEIS = ['design', 'segurança', 'ux', 'dados'];
  const MCP_USE = { 'builderdev-local': { betterdev: 9, 'nucleo-rf': 4, plink: 3, atlas: 2 }, neon: { cluster: 3, atlas: 2 }, github: { betterdev: 1 }, playwright: { betterdev: 6 } };

  function renderCapacidades() {
    const active = D.mcps.filter((m) => m.status === 'ativo');
    const tools = active.reduce((s, m) => s + m.tools, 0);
    const opens = D.projects.map((p) => openingOf(p.id));
    const lo = Math.min(...opens); const hi = Math.max(...opens);
    const globals = active.filter((m) => m.scope === 'global' && !m.builtin);
    $('#cap-instr').innerHTML = `
      <div><small>Skills instaladas</small><b>${D.skills.length}</b><span class="sub">${D.skills.filter((s) => s.autoAllowed).length} liberadas p/ escolha autônoma</span></div>
      <div><small>MCPs ativos</small><b>${active.length} · ${tools} tools</b><span class="sub">inclui MCP local BuilderDev</span></div>
      <div><small>Abertura por sessão</small><b class="${lo > 8000 ? 'late' : lo > 4000 ? 'warn' : ''}">${fmtTok(lo)}${hi !== lo ? `–${fmtTok(hi)}` : ''}</b><span class="sub">${globals.length ? `${globals.map((m) => m.name.split(' ')[0]).join(' + ')} pesam em todos · meta ≤ 4k` : 'dentro da meta de 4k'}</span></div>`;
    $('#cap-tabs').innerHTML = `
      <button data-captab="skills" aria-pressed="${state.capTab === 'skills'}">Skills <span class="n">${D.skills.length}</span></button>
      <button data-captab="mcps" aria-pressed="${state.capTab === 'mcps'}">MCPs <span class="n">${D.mcps.length}</span></button>
      <button data-captab="projeto" aria-pressed="${state.capTab === 'projeto'}">Por projeto</button>`;
    const stage = $('#cap-stage');
    if (state.capTab === 'skills') stage.innerHTML = capSkills();
    else if (state.capTab === 'projeto') stage.innerHTML = capProjeto();
    else stage.innerHTML = capMcps();
  }

  function capSkills() {
    const q = state.capSearch.trim().toLowerCase();
    const filtered = D.skills.filter((s) => !q || [s.id, s.description, s.papel, s.src, TIPOS[s.tipo].l].join(' ').toLowerCase().includes(q));
    const sel = D.skills.find((s) => s.id === state.selectedSkill) || filtered[0] || D.skills[0];
    const item = (s) => `<button class="it" data-pick-skill="${s.id}" aria-selected="${s.id === sel.id}">
        <b>${esc(s.id)}${s.papel && state.capGroup === 'tipo' ? `<span class="pp">${esc(s.papel)}</span>` : ''}${state.capGroup === 'origem' ? `<span class="pp">${esc(TIPOS[s.tipo].l.split(' ')[0].toLowerCase())}</span>` : ''}${s.off ? '<span class="pp off">plugin desativado</span>' : ''}${s.fresh ? `<span class="pp new">${esc(s.fresh)}</span>` : ''}</b>
        <span class="k ${s.sizeKb > 8 ? 'w' : ''}">${kb(s.sizeKb)}</span>
        <small>${state.capGroup === 'tipo' ? `${ORL[s.origin]} · ` : ''}${s.uses ? `${s.uses}× usada` : 'nunca usada'} · ${esc(s.description)}</small>
      </button>`;
    let groups;
    if (state.capGroup === 'tipo') {
      groups = Object.keys(TIPOS).map((t) => {
        const list = filtered.filter((s) => s.tipo === t);
        if (!list.length) return '';
        const total = list.reduce((a, s) => a + s.sizeKb, 0);
        const sug = t === 'sem' ? list.find((s) => s.suggest) : null;
        const covered = t === 'portao' ? PAPEIS.map((p) => (D.skills.some((s) => s.tipo === 'portao' && s.papel === p) ? `<span class="c">${icon('check')}${p}</span>` : `<span class="c miss">${p} · sem skill</span>`)).join('') : '';
        return `<div class="tg-h">${icon(TIPOS[t].ic)}<b>${TIPOS[t].l}</b><span class="n">${list.length}</span><span class="r">${kb(total)}</span></div>
          <div class="tg-s">${TIPOS[t].s}</div>
          ${covered ? `<div class="cover">Papéis cobertos ${covered}</div>` : ''}
          ${sug ? `<div class="classify"><span>Sugestão pelo conteúdo: <b style="font-weight:500">${TIPOS[sug.suggest].l}</b></span><button class="btn sec sm" data-apply-tipo="${sug.id}|${sug.suggest}">Aplicar</button></div>` : ''}
          ${list.map(item).join('')}`;
      }).join('');
    } else {
      groups = Object.keys(ORIGIN).map((o) => {
        const list = filtered.filter((s) => s.origin === o);
        if (!list.length) return '';
        return `<div class="tg-h">${icon('capacidades')}<b>${ORIGIN[o].l}</b><span class="n">${list.length}</span><span class="r">${kb(list.reduce((a, s) => a + s.sizeKb, 0))}</span></div>
          <div class="tg-s">${ORIGIN[o].s}</div>${list.map(item).join('')}`;
      }).join('');
    }
    return `<div class="cap-grid">
      <section class="card">
        <div class="cap-tools">
          <label class="filter"><input id="cap-q" value="${esc(state.capSearch)}" placeholder="Buscar skill, papel ou origem" aria-label="Buscar skill"></label>
          <div class="row">Agrupar por
            <div class="segmented" role="group" aria-label="Agrupar"><button data-cap-group="tipo" aria-pressed="${state.capGroup === 'tipo'}">Tipo</button><button data-cap-group="origem" aria-pressed="${state.capGroup === 'origem'}">Origem</button></div>
          </div>
        </div>
        <div class="cap-list">${groups || '<div class="tg-s" style="padding:14px">Nenhuma skill encontrada.</div>'}</div>
      </section>
      ${skillReader(sel)}
    </div>`;
  }

  function skillReader(s) {
    return `<section class="card reader">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="tag">${ORL[s.origin]}</span>${s.papel ? `<span class="tag">portão: ${esc(s.papel)}</span>` : ''}${s.off ? '<span class="tag w">plugin desativado</span>' : ''}
        <span class="readout ${s.sizeKb > 8 ? 'warn' : 'ok'}" style="margin-left:auto">${kb(s.sizeKb)} · orçamento ≤ 8 KB</span>
      </div>
      <h2 class="mono">${esc(s.id)}</h2>
      <p style="color:var(--ink2)">${esc(s.description)}</p>
      <div class="kvr">
        <span>Tipo</span><span><select class="select" data-skill-tipo="${s.id}" aria-label="Tipo">${Object.entries(TIPOS).map(([id, t]) => `<option value="${id}" ${id === s.tipo ? 'selected' : ''}>${t.l}</option>`).join('')}</select></span>
        <span>Vem de</span><code>${esc(s.src)}</code>
        ${s.papel ? `<span>Papel</span><span>chamada no portão <b style="font-weight:500">${esc(s.papel)}</b> da auditoria de fase</span>` : ''}
        <span>Vale em</span><span style="font-size:12.5px;color:var(--ink2)">${s.projects.length === D.projects.length ? 'todos os projetos' : s.projects.length ? s.projects.map(pname).join(', ') : 'nenhum projeto'}</span>
      </div>
      <div class="setting" style="padding:14px 0">
        <div><b>Permitir escolha autônoma pela IA</b><small>Quando ligado, o agente vê esta skill no catálogo resumido e pode ativá-la por tarefa, registrando no card.</small></div>
        <input type="checkbox" class="switch" data-toggle-auto="${s.id}" ${s.autoAllowed ? 'checked' : ''}>
      </div>
      <div>
        <h4 style="font-size:12px;color:var(--ink3);margin-bottom:6px">Usada recentemente (${s.uses}x)</h4>
        <div class="chips-row">${s.usedIn.length ? s.usedIn.map((u) => `<span class="readout">${esc(u)}</span>`).join('') : '<span class="muted" style="font-size:12.5px">ainda não usada</span>'}</div>
      </div>
      <div style="display:flex;gap:8px;padding-top:10px;border-top:1px solid var(--line)">
        <button class="btn pri sm" data-toast="Skill ${esc(s.id)} pronta para vincular no Quadro" data-go="quadro">Vincular a uma tarefa</button>
        <button class="btn ghost sm" data-toast="Abrindo ${esc(s.path)}">Abrir SKILL.md</button>
      </div>
      <p class="muted" style="font-size:11.5px">O tipo fica no índice de skills do BuilderDev; o SKILL.md não é alterado.</p>
    </section>`;
  }

  function capProjeto() {
    const pid = state.capProj;
    const pn = pname(pid);
    const ptabs = D.projects.map((p) => {
      const v = openingOf(p.id);
      return `<button class="ptab ${p.priority === 'pausado' ? 'dim' : ''}" data-cap-proj="${p.id}" aria-pressed="${p.id === pid}"><i class="pdot ${projState(p)}"></i>${esc(p.name)}<span class="readout ${v > 15000 ? 'late' : v > 6000 ? 'warn' : ''}">${fmtTok(v)}</span></button>`;
    }).join('');
    const total = openingOf(pid);
    const mcps = D.mcps.filter((m) => mcpApplies(m, pid));
    const on = mcps.filter((m) => m.status === 'ativo');
    const local = on.filter((m) => m.builtin);
    const unused = on.filter((m) => !m.builtin && !(MCP_USE[m.id] || {})[pid]);
    const used = on.filter((m) => !m.builtin && (MCP_USE[m.id] || {})[pid]);
    const scale = Math.max(16000, total);
    const segs = [[baseOf(pid), ''], ...local.map((m) => [m.tokensPerTurn, '']), ...unused.map((m) => [m.tokensPerTurn, 'r']), ...used.map((m) => [m.tokensPerTurn, 'w'])];
    const here = D.skills.filter((s) => s.projects.includes(pid));
    const tipoTag = (s) => `<span class="scope">${TIPOS[s.tipo].l.split(' ')[0].toLowerCase()}${s.papel ? ` · ${esc(s.papel)}` : ''}</span>`;
    const row = (s) => {
      const u = (s.use7d || {})[pid];
      const scope = s.origin === 'usuario' ? `<span class="scope ${Object.keys(s.use7d || {}).length <= 2 ? 'warn' : ''}">todos os ${D.projects.length} projetos</span>` : s.origin === 'projeto' && s.projects.length > 1 ? `<span class="scope">também em ${s.projects.filter((x) => x !== pid).map(pname).join(', ')}</span>` : '';
      return `<div class="sr2">
        <div style="min-width:0"><b>${esc(s.id)}${tipoTag(s)}${scope}</b><small>${esc(s.path)}</small></div>
        <span class="num ${s.sizeKb > 8 ? 'w' : ''}">${kb(s.sizeKb)}</span>
        <span class="num">${u ? `${u}× 7d` : '—'}</span>
        <input type="checkbox" class="switch" data-toggle-auto="${s.id}" ${s.autoAllowed ? 'checked' : ''} aria-label="Escolha autônoma">
        <button class="more" data-skill-menu="${s.id}" aria-label="Mais ações">${icon('more')}</button>
      </div>`;
    };
    const group = (o) => {
      const list = here.filter((s) => s.origin === o);
      return list.length ? `<div class="og"><div class="og-h"><b>${ORIGIN[o].l}</b><span class="n">${list.length}</span><small>${ORIGIN[o].s}</small></div>${list.map(row).join('')}</div>` : '';
    };
    const mrow = (m) => `<div class="sr2">
        <div style="min-width:0"><b>${esc(m.name)}${m.scope === 'global' && !m.builtin ? '<span class="scope warn">global</span>' : ''}</b><small>${m.tools} tools · ${esc(m.source)}</small></div>
        <span class="num ${m.tokensPerTurn >= 4000 ? 'r' : m.tokensPerTurn >= 3000 ? 'w' : ''}">${m.status === 'ativo' ? fmtTok(m.tokensPerTurn) : 'off'}</span>
        <span class="num">${(MCP_USE[m.id] || {})[pid] ? `${MCP_USE[m.id][pid]}× 7d` : '—'}</span>
        <input type="checkbox" class="switch" data-toggle-mcp="${m.id}" ${m.status === 'ativo' ? 'checked' : ''} ${m.builtin ? 'disabled' : ''} aria-label="Ativo">
        <span></span>
      </div>`;
    const lib = D.skills.filter((s) => !s.projects.includes(pid));
    const libItem = (s) => {
      const from = s.off ? `plugin ${s.plugin} desativado` : s.projects.length ? s.projects.map(pname).join(', ') : s.src;
      if (state.capAdding !== s.id) {
        return `<div class="li"><div class="t"><b>${esc(s.id)}</b><span class="tag" style="height:20px;font-size:11px">${esc(from)}</span><button class="btn sec sm" data-lib-add="${s.id}">+ Adicionar</button></div><small>${esc(s.src)} · ${kb(s.sizeKb)}</small></div>`;
      }
      const how = s.off ? '' : `<div class="how" role="group" aria-label="Como adicionar">
          <button data-how="copiar" aria-pressed="${state.capHow === 'copiar'}"><b>Copiar</b><small>versiona em ${esc(pn)} e diverge à vontade</small></button>
          <button data-how="promover" aria-pressed="${state.capHow === 'promover'}"><b>Promover ao usuário</b><small>move para ~/.claude/skills e vale em todos</small></button>
        </div>`;
      return `<div class="li adding">
        <div class="t"><b>${esc(s.id)}</b><span class="tag" style="height:20px;font-size:11px">${esc(from)}</span></div>
        <p>${esc(s.description)}</p>
        <small>${esc(s.path)} · ${kb(s.sizeKb)}</small>
        ${how}
        <div class="row" style="justify-content:flex-end;gap:6px"><button class="btn ghost sm" data-lib-cancel>Cancelar</button><button class="btn pri sm" data-lib-confirm="${s.id}">${s.off ? `Ativar ${esc(s.plugin)} em ${esc(pn)}` : `Adicionar ao ${esc(pn)}`}</button></div>
      </div>`;
    };
    return `
      <div class="ptabs" role="group" aria-label="Projeto">${ptabs}</div>
      <div class="lay">
        <section class="card">
          <div class="bud">
            <div class="big"><small>Abertura de sessão</small><b class="${total > 8000 ? 'late' : ''}">${fmtTok(total)}</b><span>/ 4k</span></div>
            <div><div class="mini">${segs.map(([v, c]) => `<i class="${c}" style="width:${(v / scale) * 100}%"></i>`).join('')}<span class="goal" style="left:${(4000 / scale) * 100}%"></span></div>
              <div class="lg"><span>CLAUDE.md + índices + MCP local ${fmtTok(baseOf(pid) + local.reduce((a, m) => a + m.tokensPerTurn, 0))}</span>${unused.length ? `<span style="color:var(--risk)">${unused.map((m) => esc(m.name.split(' ')[0])).join(' + ')} ${fmtTok(unused.reduce((a, m) => a + m.tokensPerTurn, 0))} sem uso aqui</span>` : ''}${used.map((m) => `<span style="color:var(--warn)">${esc(m.name.split(' ')[0])} ${fmtTok(m.tokensPerTurn)}</span>`).join('')}</div></div>
            <button class="btn sec sm" data-toast="Simulação: desligar ${unused.map((m) => m.name.split(' ')[0]).join(' e ') || 'nada'} em ${esc(pn)} leva a abertura para ${fmtTok(total - unused.reduce((a, m) => a + m.tokensPerTurn, 0))}">Simular ajustes</button>
          </div>
          <div class="colh2"><span>Skill · de onde vem</span><span>Corpo</span><span>Uso</span><span>Auto</span><span></span></div>
          ${group('projeto')}${group('usuario')}${group('plugin')}
          <div class="og"><div class="og-h"><b>MCPs</b><span class="n">${mcps.length}</span><small>pesam em toda abertura</small></div>
            <div class="colh2" style="padding-top:0"><span></span><span>Abertura</span><span>Uso</span><span>Ativo</span><span></span></div>${mcps.map(mrow).join('')}</div>
        </section>
        <aside class="card lib" aria-label="Biblioteca">
          <div class="lib-h"><h2>Adicionar ao ${esc(pn)}</h2><p>Skills de outros projetos e plugins instalados que ainda não estão aqui.</p></div>
          ${lib.map(libItem).join('') || '<div class="li"><small>Todas as skills do catálogo já valem aqui.</small></div>'}
          <div class="lib-f"><button class="btn sec sm" data-toast="Importar de pasta: a skill entra em Sem tipo">Importar de pasta</button><button class="btn sec sm" data-toast="Instalar plugin: abre o catálogo de plugins do Claude Code">Instalar plugin</button></div>
        </aside>
      </div>`;
  }

  function capMcps() {
    const builtin = D.mcps.find((m) => m.builtin);
    const others = D.mcps.filter((m) => !m.builtin);
    return `
      <div style="display:flex;flex-direction:column;gap:14px">
        <section class="card mcp-card">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
            <i class="led ok"></i><b>${esc(builtin.name)}</b><span class="mono muted">${esc(builtin.source)}</span>
            <span class="tag ok" style="margin-left:auto">${esc(builtin.guard)}</span>
          </div>
          <div style="font-size:13px;color:var(--ink2)">Expõe leitura/escrita controlada de tarefas, memória, planos e capacidades para qualquer agente local (Claude Code, Codex, IDEs).</div>
          <div class="chips-row">${builtin.toolNames.map((t) => `<span class="readout">${esc(t)}</span>`).join('')}</div>
        </section>
        <section class="card">
          <div class="card-h"><h2>Servidores MCP descobertos</h2><div class="aside"><span>Desligue servidores ociosos para reduzir o custo fixo de abertura</span></div></div>
          <div>
            ${others.map((m) => {
              const pct = Math.min(100, Math.round((m.tokensPerTurn / 5000) * 100));
              const cls = m.tokensPerTurn >= 4000 ? 'r' : m.tokensPerTurn >= 2500 ? 'w' : '';
              return `<div class="mcp-row">
                <div><b>${esc(m.name)}</b><small class="mono">${esc(m.source)} · ${m.tools} tools · ${m.scope === 'global' ? 'todos os projetos' : m.scope.map(pname).join(', ')}</small>
                  ${m.warn && m.status === 'ativo' ? `<small style="color:var(--warn);margin-top:2px">${esc(m.warn)}</small>` : ''}</div>
                <div><span class="readout ${cls === 'r' ? 'late' : cls === 'w' ? 'warn' : ''}">~${fmtTok(m.tokensPerTurn)} tok/turno</span></div>
                <div><div style="font-size:11.5px;color:var(--ink3)">Impacto na abertura</div><div class="weight-bar"><i class="${cls}" style="width:${pct}%"></i></div></div>
                <input type="checkbox" class="switch" data-toggle-mcp="${m.id}" ${m.status === 'ativo' ? 'checked' : ''} aria-label="Ativar ${esc(m.name)}">
              </div>`;
            }).join('')}
          </div>
        </section>
      </div>`;
  }

  /* ================= 7. MEMÓRIA E ERROS ================= */
  function renderMemoria() {
    $('#mem-proj').value = state.memProj;
    $$('#mem-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mtrack === state.memTrack)));
    const q = state.memSearch.trim().toLowerCase();
    const list = D.memories.filter((m) => {
      if (state.memProj !== 'todos' && m.project !== state.memProj) return false;
      if (state.memTrack !== 'todos' && m.track !== state.memTrack) return false;
      if (q && !(m.title.toLowerCase().includes(q) || m.tags.join(' ').toLowerCase().includes(q) || m.module.toLowerCase().includes(q))) return false;
      return true;
    });
    const sel = list.find((m) => m.id === state.selectedMem) || list[0];

    $('#mem-items').innerHTML = list.map((m) => `<li data-pick-mem="${m.id}" aria-selected="${sel && m.id === sel.id}">
      <div class="top"><span class="mono">${esc(m.project)} · ${esc(m.type)}</span>${m.lint ? '<span class="tag w">lint</span>' : ''}<span class="t">${esc(m.updated)}</span></div>
      <b>${esc(m.title)}</b>
      <p>${esc(m.summary)}</p>
    </li>`).join('') || '<li class="muted">Nenhuma entrada encontrada.</li>';

    if (!sel) { $('#mem-reader').innerHTML = '<p class="muted">Selecione uma entrada.</p>'; return; }
    $('#mem-reader').innerHTML = `
      <div class="mono muted">.dev/${sel.track === 'erro' ? 'errors' : sel.track === 'referencia' ? 'refs' : 'memory'}/${esc(sel.id)}.md · recall ${sel.recalls}x</div>
      <h2>${esc(sel.title)}</h2>
      <p style="color:var(--ink2)">${esc(sel.summary)}</p>
      ${sel.lint ? `<div class="run-stop" style="background:var(--warn-bg)"><b style="color:var(--warn)">Aviso de lint:</b> ${esc(sel.lint)}</div>` : ''}
      ${sel.rootCause ? `<div class="cause"><div class="rc"><h4>Causa raiz</h4><p>${esc(sel.rootCause)}</p></div><div class="res"><h4>Resolução</h4><p>${esc(sel.resolution)}</p></div></div>` : ''}
      <p style="font-size:14px;color:var(--ink2);line-height:1.65">${esc(sel.body)}</p>
      <div class="chips-row">${sel.tags.map((t) => `<span class="readout">#${esc(t)}</span>`).join('')}</div>`;
  }

  /* ================= GAVETA UNIFICADA ================= */
  function openReviewDrawer(revId) {
    const r = D.reviews.find((x) => x.id === revId);
    if (!r) return;
    $('#d-top').innerHTML = `<span class="tag e">${esc(r.badge)}</span><span class="readout">${esc(r.waiting)}</span><button class="icon-btn x" data-close aria-label="Fechar"><svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg></button>`;
    $('#d-title').textContent = r.title;
    $('#d-meta').textContent = `${r.project} · ${r.kind === 'phase' ? `commit ${r.commit}` : `.dev/tasks/${r.taskId}.md`}`;

    $('#d-body').innerHTML = `
      <div class="agent-note"><b>Resumo do agente:</b> ${esc(r.summary)}</div>
      <div><h4>Evidências</h4><div class="evi">${r.evidences.map((e) => `<div class="${e.ok ? '' : 'miss'}"><i class="led ${e.ok ? 'ok' : 'r'}"></i><div><b>${esc(e.title)}</b><small>${esc(e.detail)}</small></div></div>`).join('')}</div></div>
      <div><h4><span>Conferência humana</span><span class="mono" id="chk-prog">0/${r.checks.length}</span></h4>
        <div class="checks">${r.checks.map((c) => `<label><input type="checkbox" class="switch rev-chk"><span>${esc(c)}</span></label>`).join('')}</div>
      </div>
      <div><h4>Arquivos (${r.files.length})</h4><ul class="files">${r.files.map((f) => `<li><span>${esc(f.path)}</span><span><span class="add">+${f.add}</span> <span class="del">−${f.del}</span></span></li>`).join('')}</ul></div>`;

    $('#d-foot').innerHTML = `
      <button class="btn go" id="btn-approve-rev" data-approve-rev="${r.id}" disabled>${r.kind === 'phase' ? 'Aprovar fase' : 'Concluir tarefa'}</button>
      <button class="btn sec" data-return-rev="${r.id}">Devolver</button>
      <span class="hint">Conclua a conferência para liberar</span>`;

    closeOverlays();
    app.classList.add('drawer-open');
  }

  function openTaskDrawer(taskId) {
    const t = D.tasks.find((x) => x.id === taskId);
    if (!t) return;
    $('#d-top').innerHTML = `<span class="tag ${t.status === 'aguardando-validacao' ? 'e' : t.owner === 'agente' ? 'a' : ''}">${esc(t.project)} · ${TASK_ST.find((s) => s.id === t.status)?.label}</span><span class="readout">${esc(t.updated)}</span><button class="icon-btn x" data-close aria-label="Fechar"><svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg></button>`;
    $('#d-title').textContent = t.title;
    $('#d-meta').textContent = `.dev/tasks/${t.id}.md`;

    $('#d-body').innerHTML = `
      <div class="form-grid">
        <div class="field"><label>Status</label>
          <select id="dt-status">${TASK_ST.map((s) => `<option value="${s.id}" ${s.id === t.status ? 'selected' : ''}>${s.label}</option>`).join('')}</select>
        </div>
        <div class="field"><label>Responsável</label>
          <select id="dt-owner"><option value="humano" ${t.owner === 'humano' ? 'selected' : ''}>Você</option><option value="agente" ${t.owner === 'agente' ? 'selected' : ''}>Agente</option></select>
        </div>
        <div class="field"><label>Urgência</label>
          <select id="dt-urg"><option value="alta" ${t.urgency === 'alta' ? 'selected' : ''}>Alta</option><option value="baixa" ${t.urgency === 'baixa' ? 'selected' : ''}>Baixa</option></select>
        </div>
        <div class="field"><label>Importância</label>
          <select id="dt-imp"><option value="alta" ${t.importance === 'alta' ? 'selected' : ''}>Alta</option><option value="baixa" ${t.importance === 'baixa' ? 'selected' : ''}>Baixa</option></select>
        </div>
      </div>
      <div class="field"><label>Contexto</label><textarea id="dt-desc">${esc(t.desc)}</textarea></div>
      <div>
        <h4>Skills vinculadas (clique para ativar/remover)</h4>
        <div class="chips-row">${D.skills.map((s) => `<button class="chip" data-task-skill="${t.id}|${s.id}" aria-pressed="${t.skills.includes(s.id)}">${esc(s.id)}</button>`).join('')}</div>
      </div>
      ${t.plan ? `<div class="agent-note"><b>Plano vinculado:</b> <span class="mono">${esc(t.plan)}</span> · <button class="link" data-open-proj="${t.project}">Abrir plano →</button></div>` : ''}
      ${t.agentNote ? `<div class="agent-note"><b>Nota do agente:</b> ${esc(t.agentNote)}</div>` : ''}`;

    $('#d-foot').innerHTML = `
      <button class="btn pri sm" data-save-task="${t.id}">Salvar</button>
      ${!t.plan ? `<button class="btn sec sm" data-promote-task="${t.id}">Promover para plano</button>` : ''}
      <button class="btn sec sm" data-delegate-task="${t.id}">Delegar para agente (ACP)</button>
      ${t.status === 'aguardando-validacao' ? `<button class="btn go sm" style="margin-left:auto" data-conclude-task="${t.id}">Concluir</button>` : ''}`;

    closeOverlays();
    app.classList.add('drawer-open');
  }

  function openRunDrawer(runId) {
    const r = D.agentsLive.find((x) => x.id === runId);
    if (!r) return;
    $('#d-top').innerHTML = `<span class="tag ${r.status === 'paused_stop' ? 'e' : 'a'}">${r.status === 'paused_stop' ? `Parada (${r.stopReason})` : 'Streaming ACP'}</span><span class="readout">${esc(r.elapsed)}</span><button class="icon-btn x" data-close aria-label="Fechar"><svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg></button>`;
    $('#d-title').textContent = r.target;
    $('#d-meta').textContent = `${r.project} · ${r.runner} · ${r.model}`;

    $('#d-body').innerHTML = `
      <div class="agent-note"><b>Skill ativa:</b> <span class="mono">${esc(r.skill)}</span> · consumo: <span class="mono">${fmtTok(r.tokens)} tok (${fmtUsd(r.cost)})</span></div>
      ${r.status === 'paused_stop' ? `
        <div class="run-stop"><b>Parada (${esc(r.stopReason)}):</b> ${esc(r.stopQuestion)}</div>
        <div class="field"><label for="stop-reply">Sua decisão para destravar o agente</label><textarea id="stop-reply" placeholder="Ex.: Usar LWW por padrão e registrar log de conflito em .dev/conflicts/"></textarea></div>` : ''}
      <div><h4>Log ao vivo</h4><div class="stream-log">${r.stream.map((l) => `<div>${esc(l)}</div>`).join('')}</div></div>`;

    $('#d-foot').innerHTML = r.status === 'paused_stop'
      ? `<button class="btn go" data-answer-stop="${r.id}">Enviar resposta e retomar</button><button class="btn sec" data-close>Fechar</button>`
      : `<button class="btn sec" data-toast="Sinal de pausa enviado ao runner ACP">Pausar agente</button><button class="btn ghost" data-close>Fechar</button>`;

    closeOverlays();
    app.classList.add('drawer-open');
  }

  /* ================= CAPTURA RÁPIDA, PALETA, ATIVIDADE ================= */
  function openCapture(defaultProj) {
    closeOverlays();
    const sel = $('#cap-proj');
    sel.innerHTML = D.projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
    sel.value = defaultProj || (state.quadroProj !== 'todos' ? state.quadroProj : 'betterdev');
    $('#cap-title').value = '';
    $('#cap-desc').value = '';
    app.classList.add('cap-open');
    setTimeout(() => $('#cap-title').focus(), 40);
  }

  function saveCapture() {
    const title = $('#cap-title').value.trim();
    if (!title) { toast('Digite um título para salvar'); return; }
    const proj = $('#cap-proj').value;
    const status = $('#cap-status').value;
    const owner = $('#cap-owner').value;
    const [urgency, importance] = $('#cap-quad').value.split('-');
    const slug = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'nova-tarefa';
    D.tasks.unshift({
      id: `${slug}-${Date.now().toString().slice(-3)}`,
      project: proj,
      title,
      status,
      owner,
      urgency,
      importance,
      skills: [],
      autoSkills: [],
      plan: null,
      created: 'hoje',
      updated: 'agora',
      desc: $('#cap-desc').value.trim() || 'Criado via captura rápida.',
      agentNote: '',
      files: [],
      checks: [],
    });
    closeOverlays();
    renderAll();
    toast(`Salvo em ${proj} · .dev/tasks/${slug}.md`);
  }

  function renderPalette(q = '') {
    const term = q.trim().toLowerCase();
    const entries = [
      { g: 'Ações rápidas', label: 'Nova tarefa ou ideia (N)', act: () => openCapture() },
      { g: 'Telas', label: 'Ir para Agora', act: () => go('agora') },
      { g: 'Telas', label: 'Ir para Quadro (KanBan / Eisenhower / Lista)', act: () => go('quadro') },
      { g: 'Telas', label: 'Ir para Carteira', act: () => go('carteira') },
      { g: 'Telas', label: 'Ir para Agentes', act: () => go('agentes', { agTab: 'live' }) },
      { g: 'Telas', label: 'Ir para Tokens e custos', act: () => go('agentes', { agTab: 'costs' }) },
      { g: 'Telas', label: 'Ir para Capacidades (Skills, MCPs, Por projeto)', act: () => go('capacidades') },
      ...D.projects.map((p) => ({ g: 'Projetos', label: `${p.name} · ${p.plan}`, sub: p.priority, act: () => go('plano', { projectId: p.id }) })),
      ...D.tasks.slice(0, 6).map((t) => ({ g: 'Tarefas', label: t.title, sub: t.project, act: () => openTaskDrawer(t.id) })),
      ...D.skills.map((s) => ({ g: 'Skills', label: s.id, sub: s.role, act: () => { state.selectedSkill = s.id; go('capacidades', { capTab: 'skills' }); } })),
    ].filter((e) => !term || e.label.toLowerCase().includes(term) || (e.sub || '').toLowerCase().includes(term));

    let html = '';
    let lastG = '';
    entries.slice(0, 12).forEach((e, idx) => {
      if (e.g !== lastG) { html += `<div class="g">${e.g}</div>`; lastG = e.g; }
      html += `<button data-pal-idx="${idx}">${esc(e.label)}${e.sub ? `<small>${esc(e.sub)}</small>` : ''}</button>`;
    });
    $('#pal-list').innerHTML = html || '<div class="g">Nenhum resultado</div>';
    $('#pal-list')._entries = entries.slice(0, 12);
  }

  function renderActivity() {
    $$('#act-filter button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.af === state.actFilter)));
    const items = D.activities.filter((a) => state.actFilter === 'tudo' || a.forYou);
    $('#act-list').innerHTML = items.map((a) => `
      <li data-act-id="${a.id}">
        <i class="led ${a.led}"></i>
        <div><b>${esc(a.title)}</b><small>${esc(a.sub)}</small></div>
        <span class="t">${esc(a.time)}</span>
      </li>`).join('');
    $('#act-dot').style.display = D.activities.some((a) => a.unread) ? '' : 'none';
  }

  function closeOverlays() {
    app.classList.remove('drawer-open', 'pal-open', 'cap-open', 'act-open', 'onb-open', 'ask-open');
    $('#cmenu')?.classList.remove('on');
    $('#act-btn').setAttribute('aria-expanded', 'false');
  }

  function renderAll() {
    renderSidebar();
    if (state.view === 'agora') renderAgora();
    if (state.view === 'quadro') renderQuadro();
    if (state.view === 'carteira') renderCarteira();
    if (state.view === 'plano') renderPlano();
    if (state.view === 'agentes') renderAgentes();
    if (state.view === 'capacidades') renderCapacidades();
    if (state.view === 'memoria') renderMemoria();
    renderActivity();
  }

  /* ================= EVENTOS ================= */
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('button, li, tr, g, [data-close], [data-capture], [data-pal]');
    if (!t) return;

    if (t.matches('[data-close]')) { closeOverlays(); return; }
    if (t.matches('[data-capture]')) { openCapture(); return; }
    if (t.matches('[data-capture-proj]')) { ev.stopPropagation(); openCapture(t.dataset.captureProj); return; }
    if (t.matches('[data-pal]')) { closeOverlays(); app.classList.add('pal-open'); $('#pal-q').value = ''; renderPalette(''); setTimeout(() => $('#pal-q').focus(), 30); return; }
    if (t.matches('[data-toast]')) { toast(t.dataset.toast); if (!t.dataset.go) return; }
    if (t.matches('[data-theme]')) { applyTheme(t.dataset.theme); return; }
    if (t.matches('[data-go]')) {
      go(t.dataset.go, { capTab: t.dataset.capTab, agTab: t.dataset.agTab });
      return;
    }
    if (t.matches('[data-q-proj-go]')) { ev.stopPropagation(); go('quadro', { quadroProj: t.dataset.qProjGo }); return; }
    if (t.matches('[data-reset-qproj]')) { state.quadroProj = 'todos'; renderAll(); return; }
    if (t.matches('[data-cycle-prio]')) {
      ev.stopPropagation();
      const p = D.projects.find((x) => x.id === t.dataset.cyclePrio);
      const order = ['foco', 'ativo', 'proximo', 'pausado'];
      p.priority = order[(order.indexOf(p.priority) + 1) % order.length];
      renderAll();
      toast(`${p.name} definido como "${p.priority}" em .dev/builderdev.json`);
      return;
    }
    if (t.matches('[data-open-proj]')) { go('plano', { projectId: t.dataset.openProj }); return; }
    if (t.matches('[data-open-review]')) { openReviewDrawer(t.dataset.openReview); return; }
    if (t.matches('[data-open-task]')) { openTaskDrawer(t.dataset.openTask); return; }
    if (t.matches('[data-open-run]')) { openRunDrawer(t.dataset.openRun); return; }

    // Quadro controles
    if (t.matches('[data-qmode]')) { state.quadroMode = t.dataset.qmode; renderQuadro(); return; }
    if (t.matches('[data-owner]')) { state.quadroOwner = t.dataset.owner; renderQuadro(); return; }
    if (t.matches('[data-cfilter]')) { state.cartFilter = t.dataset.cfilter; renderCarteira(); return; }
    if (t.matches('[data-pick-phase]')) { state.phaseIdx = Number(t.dataset.pickPhase); renderPlano(); return; }
    if (t.matches('[data-agtab]')) { state.agTab = t.dataset.agtab; renderAll(); $('#content').scrollTop = 0; return; }
    if (t.matches('[data-toggle-cost]')) {
      const id = t.dataset.toggleCost;
      state.expandedCost.has(id) ? state.expandedCost.delete(id) : state.expandedCost.add(id);
      renderAgentes();
      return;
    }
    if (t.matches('[data-captab]')) { state.capTab = t.dataset.captab; renderAll(); return; }
    if (t.matches('[data-corigin]')) { state.capOrigin = t.dataset.corigin; renderCapacidades(); return; }
    if (t.matches('[data-pick-skill]')) { state.selectedSkill = t.dataset.pickSkill; renderCapacidades(); return; }
    if (t.matches('[data-mtrack]')) { state.memTrack = t.dataset.mtrack; renderMemoria(); return; }
    if (t.matches('[data-pick-mem]')) { state.selectedMem = t.dataset.pickMem; renderMemoria(); return; }
    if (t.matches('[data-af]')) { state.actFilter = t.dataset.af; renderActivity(); return; }

    // Ações na Gaveta
    if (t.matches('[data-approve-rev]')) {
      const idx = D.reviews.findIndex((r) => r.id === t.dataset.approveRev);
      if (idx > -1) {
        const [removed] = D.reviews.splice(idx, 1);
        if (removed.taskId) {
          const tk = D.tasks.find((x) => x.id === removed.taskId);
          if (tk) tk.status = 'concluida';
        } else {
          const tk = D.tasks.find((x) => x.status === 'aguardando-validacao' && x.project === removed.project && x.plan);
          if (tk) tk.status = 'concluida';
        }
        closeOverlays();
        renderAll();
        toast(removed.kind === 'phase' ? `Fase aprovada · commit Plan-Approve gravado` : `Tarefa concluída · ${removed.taskId}`);
      }
      return;
    }
    if (t.matches('[data-return-rev]')) {
      closeOverlays();
      toast('Devolvida com nota de retomada para o agente');
      return;
    }
    if (t.matches('[data-task-skill]')) {
      const [tid, sid] = t.dataset.taskSkill.split('|');
      const tk = D.tasks.find((x) => x.id === tid);
      if (tk) {
        const i = tk.skills.indexOf(sid);
        i >= 0 ? tk.skills.splice(i, 1) : tk.skills.push(sid);
        openTaskDrawer(tid);
      }
      return;
    }
    if (t.matches('[data-save-task]')) {
      const tk = D.tasks.find((x) => x.id === t.dataset.saveTask);
      if (tk) {
        const nst = $('#dt-status').value; const now = $('#dt-owner').value;
        const chk = moveCheck(tk, nst, now);
        if (!chk.ok && (nst !== tk.status || now !== tk.owner)) { toast(chk.msg); return; }
        if (chk.start) startAgent(tk); else { tk.status = nst; tk.owner = now; }
        tk.urgency = $('#dt-urg').value;
        tk.importance = $('#dt-imp').value;
        tk.desc = $('#dt-desc').value;
        tk.updated = 'agora';
        closeOverlays();
        renderAll();
        toast(`Atualizado .dev/tasks/${tk.id}.md`);
      }
      return;
    }
    if (t.matches('[data-promote-task]')) {
      const tk = D.tasks.find((x) => x.id === t.dataset.promoteTask);
      if (tk) {
        tk.plan = `plano-${tk.id.slice(0, 12)}`;
        closeOverlays();
        renderAll();
        toast(`Tarefa promovida para .dev/plans/${tk.plan}.md`);
      }
      return;
    }
    if (t.matches('[data-delegate-task]')) {
      const tk = D.tasks.find((x) => x.id === t.dataset.delegateTask);
      if (tk) {
        const sid = startAgent(tk);
        closeOverlays();
        go('agentes', { agSel: sid });
        toast('Tarefa delegada para Claude Code (ACP)');
      }
      return;
    }
    if (t.matches('[data-delegate-phase]')) {
      toast(`Fase ${t.dataset.delegatePhase} enviada ao runner ACP`);
      go('agentes', { agTab: 'live' });
      return;
    }
    if (t.matches('[data-conclude-task]')) {
      const tk = D.tasks.find((x) => x.id === t.dataset.concludeTask);
      if (tk) {
        tk.status = 'concluida';
        const rIdx = D.reviews.findIndex((r) => r.taskId === tk.id);
        if (rIdx > -1) D.reviews.splice(rIdx, 1);
        closeOverlays();
        renderAll();
        toast(`Tarefa concluída · ${tk.id}`);
      }
      return;
    }
    if (t.matches('[data-answer-stop]')) {
      const run = D.agentsLive.find((x) => x.id === t.dataset.answerStop);
      const reply = ($('#stop-reply')?.value || '').trim() || 'Usar última gravação (LWW) com log de conflito.';
      if (run) {
        run.status = 'running';
        run.stream.push(`[agora] Decisão humana recebida: "${reply}"`);
        run.stream.push('[agora] Agente retomado via ACP · implementando resolução…');
        closeOverlays();
        renderAll();
        toast('Decisão enviada · agente retomado');
      }
      return;
    }
    if (t.matches('[data-pal-idx]')) {
      const entry = $('#pal-list')._entries?.[Number(t.dataset.palIdx)];
      closeOverlays();
      if (entry) entry.act();
      return;
    }
    if (t.matches('[data-act-id]')) {
      const a = D.activities.find((x) => x.id === t.dataset.actId);
      if (a) {
        a.unread = false;
        closeOverlays();
        if (a.openReview) openReviewDrawer(a.openReview);
        else if (a.openRun) { go('agentes'); openRunDrawer(a.openRun); }
        else go(a.go);
      }
      return;
    }
  });

  /* ================= EVENTOS DA FASE 1 ================= */
  document.addEventListener('click', (ev) => {
    const tg = ev.target;
    if (!tg.closest('#cmenu') && !tg.closest('[data-cmenu],[data-skill-menu]')) closeMenu();
    const el = tg.closest('[data-rail-toggle],[data-ag-open],[data-dock-delegate],[data-stop-choice],[data-confer],[data-reject],[data-review-seq],[data-q-start],[data-q-delegate],[data-cmenu],[data-cm],[data-cm-q],[data-qquad],[data-eis-plan],[data-eis-delegate],[data-eis-archive],[data-lsort],[data-bulk-archive],[data-bulk-clear],[data-ag-sel],[data-ag-filter],[data-ag-tab],[data-ag-send],[data-ag-resume],[data-cap-group],[data-apply-tipo],[data-cap-proj],[data-skill-menu],[data-sm],[data-lib-add],[data-lib-cancel],[data-lib-confirm],[data-how],[data-ask],#paused-toggle');
    if (el) {
      const d = el.dataset;
      if (el.id === 'paused-toggle') { state.showPaused = !state.showPaused; renderSidebar(); return; }
      if (d.railToggle !== undefined) { setRail(!app.classList.contains('rail')); return; }
      if (d.ask) {
        const cb = askCb; const val = $('#ask-in').value.trim();
        askCb = null; closeOverlays();
        if (d.ask === 'yes' && cb) cb(val);
        return;
      }
      if (d.agOpen) { go('agentes', { agSel: d.agOpen }); return; }
      if (d.dockDelegate !== undefined) { go('quadro'); toast('Escolha um card e clique em Delegar, ou arraste para Em andamento na linha Agentes do KanBan'); return; }
      if (d.stopChoice) {
        const [rid, i] = d.stopChoice.split('|');
        const run = D.agentsLive.find((a) => a.id === rid);
        if (run && run.choices) answerStop(run, run.choices[Number(i)].reply);
        return;
      }
      if (d.reviewSeq !== undefined) { if (D.reviews.length) openReviewDrawer(D.reviews[0].id); return; }
      if (d.confer) {
        const t = task(d.confer); const r = reviewFor(t);
        if (r) { openReviewDrawer(r.id); return; }
        t.status = 'concluida'; t.updated = 'agora'; renderAll(); toast(`Tarefa concluída · ${t.id}`);
        return;
      }
      if (d.reject) {
        const t = task(d.reject);
        ask({ title: 'Rejeitar e devolver ao agente?', body: `"${t.title}" volta para Em andamento com o motivo abaixo.`, ok: 'Devolver', input: true, onOk: (why) => {
          t.status = 'em-andamento'; t.updated = 'agora';
          t.agentNote = `Devolvida: ${why || 'sem motivo informado'}. ${t.agentNote || ''}`;
          const i = D.reviews.findIndex((r) => r === reviewFor(t)); if (i > -1) D.reviews.splice(i, 1);
          renderAll(); toast('Devolvida ao agente com o motivo');
        } });
        return;
      }
      if (d.qStart) { const t = task(d.qStart); applyMove(t, 'em-andamento', t.owner); return; }
      if (d.qDelegate) {
        const t = task(d.qDelegate);
        if (t.status === 'pronto') applyMove(t, 'em-andamento', 'agente');
        else { t.owner = 'agente'; t.updated = 'agora'; renderAll(); toast('Delegada: o agente assume quando estiver em A fazer'); }
        return;
      }
      if (d.cmenu) { cardMenu(el, task(d.cmenu)); return; }
      if (d.cmQ) { const t = task(state.cmTask); setQuad(t, Number(d.cmQ)); closeMenu(); renderAll(); toast(`Quadrante Q${d.cmQ} · .dev/tasks/${t.id}.md`); return; }
      if (d.cm) {
        const t = task(state.cmTask); closeMenu();
        if (d.cm === 'owner') applyMove(t, t.status, t.owner === 'agente' ? 'humano' : 'agente');
        if (d.cm === 'open') openTaskDrawer(t.id);
        if (d.cm === 'plan') {
          if (t.plan) go('plano', { projectId: t.project });
          else { t.plan = `plano-${t.id.slice(0, 12)}`; renderAll(); toast(`Tarefa promovida para .dev/plans/${t.plan}.md`); }
        }
        if (d.cm === 'archive') { t.archived = true; renderAll(); toast(`Arquivada · ${t.id}`); }
        return;
      }
      if (d.qquad) { state.quadroQuad = d.qquad; renderQuadro(); return; }
      if (d.eisPlan !== undefined) {
        const list = visibleTasks().filter((t) => quadOf(t) === 2 && t.status === 'ideia');
        list.forEach((t) => { t.status = 'pronto'; t.updated = 'agora'; });
        renderAll(); toast(`${list.length} ideia${list.length > 1 ? 's' : ''} de Q2 foram para A fazer`);
        return;
      }
      if (d.eisDelegate !== undefined) {
        const list = visibleTasks().filter((t) => quadOf(t) === 3 && t.owner === 'humano' && !['concluida', 'aguardando-validacao'].includes(t.status));
        list.forEach((t) => { t.owner = 'agente'; if (t.status === 'em-andamento') t.status = 'pronto'; t.updated = 'agora'; });
        renderAll(); toast(`${list.length} tarefa${list.length > 1 ? 's' : ''} de Q3 delegada${list.length > 1 ? 's' : ''} ao agente`);
        return;
      }
      if (d.eisArchive !== undefined) {
        const list = visibleTasks().filter((t) => quadOf(t) === 4 && !['concluida', 'aguardando-validacao'].includes(t.status));
        list.forEach((t) => { t.archived = true; });
        renderAll(); toast(`${list.length} arquivada${list.length > 1 ? 's' : ''} de Q4`);
        return;
      }
      if (d.lsort) {
        const s = state.listSort;
        state.listSort = s && s.key === d.lsort ? (s.dir === 'asc' ? { key: d.lsort, dir: 'desc' } : null) : { key: d.lsort, dir: 'asc' };
        renderQuadro();
        return;
      }
      if (d.bulkArchive !== undefined) { state.listSel.forEach((id) => { task(id).archived = true; }); const n = state.listSel.size; state.listSel.clear(); renderAll(); toast(`${n} arquivada${n > 1 ? 's' : ''}`); return; }
      if (d.bulkClear !== undefined) { state.listSel.clear(); renderQuadro(); return; }
      if (d.agSel) { state.agSel = d.agSel; state.agDetTab = 'stream'; renderAgentes(); return; }
      if (d.agFilter) { state.agFilter = d.agFilter; renderAgentes(); return; }
      if (d.agTab) { state.agDetTab = d.agTab; renderAgentes(); return; }
      if (d.agSend) {
        const run = D.agentsLive.find((a) => a.id === d.agSend);
        const msg = ($('#ag-msg')?.value || '').trim();
        if (!run) return;
        if (run.status === 'paused_stop') { if (!msg) { toast('Escolha uma opção ou escreva a resposta'); return; } answerStop(run, msg); return; }
        if (!msg) { toast('Escreva a orientação antes de enviar'); return; }
        run.stream.push(`[agora] Orientação humana: "${msg}"`);
        renderAgentes(); toast('Orientação enviada pela ponte MCP');
        return;
      }
      if (d.agResume) {
        const s = D.sessions.find((x) => x.id === d.agResume);
        s.state = 'aberta';
        const opening = openingOf(s.project);
        D.agentsLive.unshift({ id: `run-${Date.now()}`, session: s.id, task: null, project: s.project, target: `Plano ${s.linked.replace(' / ', ' · Fase ').replace(/f(\d)/, 'F$1')}`, runner: `${s.runner} (ACP)`, model: s.model, skill: 'seleção autônoma', elapsed: '0 min 03 s', tokens: s.total, cost: s.cost, status: 'running', stopReason: '', stopQuestion: '', stream: [`[agora] Sessão ${s.id} retomada (--resume) · abertura ${fmtTok(opening)} tokens`, '[agora] Relendo nota de retomada da fase…'] });
        renderAll(); toast(`Sessão ${s.id} retomada`);
        return;
      }
      if (d.capGroup) { state.capGroup = d.capGroup; renderCapacidades(); return; }
      if (d.applyTipo) {
        const [id, tipo] = d.applyTipo.split('|');
        const s = D.skills.find((x) => x.id === id);
        s.tipo = tipo; delete s.suggest; if (tipo !== 'sem') delete s.fresh;
        state.selectedSkill = id; renderCapacidades();
        toast(`${id} agora é ${TIPOS[tipo].l} · gravado no índice de skills do BuilderDev`);
        return;
      }
      if (d.capProj) { state.capProj = d.capProj; state.capAdding = null; renderCapacidades(); return; }
      if (d.skillMenu) {
        const s = D.skills.find((x) => x.id === d.skillMenu);
        state.cmTask = s.id;
        const pn = pname(state.capProj);
        openMenu(el, `
          <button data-sm="restrict">Restringir a projetos…</button>
          ${s.origin !== 'projeto' ? `<button data-sm="copy">Copiar para ${esc(pn)}</button>` : ''}
          <button data-sm="open">Abrir SKILL.md</button>
          <div class="sep"></div>
          <button class="danger" data-sm="off">Desativar em ${esc(pn)}</button>`);
        return;
      }
      if (d.sm) {
        const s = D.skills.find((x) => x.id === state.cmTask); const pn = pname(state.capProj); closeMenu();
        if (d.sm === 'restrict') toast(`${s.id}: escolha os projetos (grava em .dev/skills.yml de cada um)`);
        if (d.sm === 'copy') toast(`Copiada para ${pn}/.claude/skills/${s.id}/ · versionada no repositório`);
        if (d.sm === 'open') toast(`Abrindo ${s.path}`);
        if (d.sm === 'off') { s.projects = s.projects.filter((p) => p !== state.capProj); renderCapacidades(); toast(`${s.id} desativada em ${pn} · gravado em .dev/skills.yml`); }
        return;
      }
      if (d.libAdd) { state.capAdding = d.libAdd; state.capHow = 'copiar'; renderCapacidades(); return; }
      if (d.libCancel !== undefined) { state.capAdding = null; renderCapacidades(); return; }
      if (d.how) { state.capHow = d.how; renderCapacidades(); return; }
      if (d.libConfirm) {
        const s = D.skills.find((x) => x.id === d.libConfirm); const pid = state.capProj; const pn = pname(pid);
        if (s.off) { s.off = false; s.projects.push(pid); state.capAdding = null; renderCapacidades(); toast(`Plugin ${s.plugin} ativado em ${pn}`); return; }
        if (state.capHow === 'promover') {
          // promover afeta todos os projetos: pede confirmação (DECISOES-FASE1 · 6)
          ask({ title: 'Promover para o nível do usuário?', body: `${s.id} vai para ~/.claude/skills e passa a valer nos ${D.projects.length} projetos, pesando no catálogo de todos.`, ok: 'Promover', onOk: () => {
            s.origin = 'usuario'; s.src = '~/.claude/skills'; s.path = `~/.claude/skills/${s.id}/SKILL.md`; s.projects = D.projects.map((p) => p.id);
            state.capAdding = null; renderCapacidades(); toast(`${s.id} promovida para ~/.claude/skills`);
          } });
          return;
        }
        s.projects.push(pid); state.capAdding = null; renderCapacidades();
        toast(`Copiada para ${pn}/.claude/skills/${s.id}/`);
        return;
      }
    }
    // cards e linhas do Quadro abrem o detalhe (fora de botões e campos)
    const card = tg.closest('[data-card]');
    if (card && !tg.closest('button, input, select, form')) { openTaskDrawer(card.dataset.card); return; }
    const rev = tg.closest('article[data-open-review]');
    if (rev && !tg.closest('button')) openReviewDrawer(rev.dataset.openReview);
  });

  // Quadro · Projetos: seletor, visões, cartões, troca na coluna cheia e ações da Revisão
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-qside],[data-pmode],[data-ptasks],[data-pswap],[data-pswap-force],[data-pact],[data-pcard]');
    if (!el) return;
    const d = el.dataset;
    if (d.qside) { state.quadroSide = d.qside; renderAll(); return; }
    if (d.pmode) { state.projMode = d.pmode; renderQuadro(); return; }
    if (d.pswap) {
      const [inId, outId, to, next] = d.pswap.split('|');
      const pin = D.projects.find((x) => x.id === inId); const pout = D.projects.find((x) => x.id === outId);
      setPrio(pout, next, true); setPrio(pin, to, true); closeMenu();
      const overNext = LIM[next] && liveProjects().filter((x) => x.priority === next).length > LIM[next];
      renderAll(); toast(`${pin.name} entra em ${PCOL[to].l}; ${pout.name} vai para ${PCOL[next].l}${overNext ? ` (${PCOL[next].l} acima do limite)` : ''}`);
      return;
    }
    if (d.pswapForce) { const [id, to] = d.pswapForce.split('|'); const p = D.projects.find((x) => x.id === id); setPrio(p, to); closeMenu(); renderAll(); return; }
    if (d.pact) { const [a, id] = d.pact.split('|'); projAction(a, D.projects.find((x) => x.id === id)); return; }
    const id = d.ptasks || d.pcard;
    if (id) { state.quadroSide = 'tarefas'; state.quadroProj = id; state.quadroQuad = 'todos'; renderAll(); toast(`Tarefas de ${pname(id)} · volte em Projetos no topo`); }
  });
  let pDragId = null;
  document.addEventListener('dragstart', (e) => {
    const c = e.target.closest?.('[data-pcard]');
    if (!c) return;
    pDragId = c.dataset.pcard; c.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', pDragId);
  });
  document.addEventListener('dragend', () => { pDragId = null; $$('.pcol.over').forEach((x) => x.classList.remove('over')); });
  document.addEventListener('dragover', (e) => {
    if (!pDragId) return;
    const col = e.target.closest('[data-pdrop]');
    $$('.pcol.over').forEach((x) => { if (x !== col) x.classList.remove('over'); });
    if (!col) return;
    e.preventDefault(); col.classList.add('over');
  });
  document.addEventListener('drop', (e) => {
    if (!pDragId) return;
    const col = e.target.closest('[data-pdrop]');
    if (!col) return;
    e.preventDefault(); col.classList.remove('over');
    const p = D.projects.find((x) => x.id === pDragId); pDragId = null;
    moveProject(p, col.dataset.pdrop, col.querySelector('.pch'));
  });

  // arrastar e soltar: raias (etapa, dono, prioridade) e quadrantes (urgência, importância)
  let dragId = null;
  const clearDrop = (keep) => $$('.over,.deny').forEach((x) => { if (x !== keep) x.classList.remove('over', 'deny'); });
  document.addEventListener('dragstart', (e) => {
    const c = e.target.closest?.('[data-card][draggable="true"]');
    if (!c) return;
    dragId = c.dataset.card;
    c.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragId);
  });
  document.addEventListener('dragend', () => { $$('.dragging').forEach((x) => x.classList.remove('dragging')); clearDrop(); dragId = null; });
  document.addEventListener('dragover', (e) => {
    if (!dragId) return;
    const cell = e.target.closest('[data-drop],[data-qdrop]');
    clearDrop(cell);
    if (!cell) return;
    e.preventDefault();
    if (cell.dataset.drop) {
      const [st, ow] = cell.dataset.drop.split('|');
      const chk = moveCheck(task(dragId), st, ow);
      cell.classList.toggle('deny', !chk.ok);
      cell.classList.toggle('over', chk.ok);
      e.dataTransfer.dropEffect = chk.ok ? 'move' : 'none';
    } else cell.classList.add('over');
  });
  document.addEventListener('drop', (e) => {
    if (!dragId) return;
    const cell = e.target.closest('[data-drop],[data-qdrop]');
    if (!cell) return;
    e.preventDefault();
    const t = task(dragId);
    clearDrop();
    if (cell.dataset.qdrop) {
      const q = Number(cell.dataset.qdrop);
      if (quadOf(t) !== q) { setQuad(t, q); renderAll(); toast(`Quadrante Q${q} · urgência ${t.urgency}, importância ${t.importance}`); }
      return;
    }
    const [st, ow] = cell.dataset.drop.split('|');
    const over = e.target.closest('[data-card]');
    const beforeId = over && over.dataset.card !== t.id ? over.dataset.card : null;
    if (st === t.status && ow === t.owner && !beforeId) return;
    applyMove(t, st, ow, beforeId);
  });

  // campos da Fase 1: Lista (seleção, edição na linha, lote) e Capacidades (tipo)
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    const d = el.dataset;
    if (d.lsel) { el.checked ? state.listSel.add(d.lsel) : state.listSel.delete(d.lsel); renderQuadro(); return; }
    if (d.lselAll !== undefined) {
      const shown = visibleTasks().filter((t) => t.status !== 'aguardando-validacao');
      if (el.checked) shown.forEach((t) => state.listSel.add(t.id)); else state.listSel.clear();
      renderQuadro(); return;
    }
    if (d.lowner) { const t = task(d.lowner); applyMove(t, t.status, el.value); return; }
    if (d.lquad) { const t = task(d.lquad); setQuad(t, Number(el.value)); renderAll(); toast(`Quadrante Q${el.value} · .dev/tasks/${t.id}.md`); return; }
    if (d.bulk && el.value) {
      let ok = 0; let skip = 0;
      state.listSel.forEach((id) => {
        const t = task(id);
        if (d.bulk === 'quad') { setQuad(t, Number(el.value)); ok++; return; }
        const st = d.bulk === 'status' ? el.value : t.status;
        const ow = d.bulk === 'owner' ? el.value : t.owner;
        const chk = moveCheck(t, st, ow);
        if (!chk.ok || chk.start) { skip++; return; }
        t.status = st; t.owner = ow; t.updated = 'agora'; ok++;
      });
      renderAll();
      toast(`${ok} atualizada${ok === 1 ? '' : 's'}${skip ? ` · ${skip} pedem ação individual (conferência ou início de agente)` : ''}`);
      return;
    }
    if (d.skillTipo) {
      const s = D.skills.find((x) => x.id === d.skillTipo);
      s.tipo = el.value; delete s.suggest; if (el.value !== 'sem') delete s.fresh;
      renderCapacidades();
      toast(`${s.id} agora é ${TIPOS[el.value].l} · gravado no índice de skills do BuilderDev`);
    }
  });

  document.addEventListener('keydown', (e) => {
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === 'Enter' && document.activeElement.id === 'ag-msg') { e.preventDefault(); $('[data-ag-send]')?.click(); return; }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && app.classList.contains('ask-open')) { e.preventDefault(); $('#ask-ok').click(); return; }
    if (inField) return;
    if (e.key === '[') { e.preventDefault(); setRail(!app.classList.contains('rail')); }
  });

  // Checkboxes e switches dinâmicos
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.classList.contains('rev-chk')) {
      const all = $$('.rev-chk');
      const done = all.filter((c) => c.checked).length;
      $('#chk-prog').textContent = `${done}/${all.length}`;
      $('#btn-approve-rev').disabled = done < all.length;
    }
    if (el.matches('[data-toggle-auto]')) {
      const s = D.skills.find((x) => x.id === el.dataset.toggleAuto);
      if (s) { s.autoAllowed = el.checked; renderCapacidades(); toast(`${s.id}: escolha autônoma ${s.autoAllowed ? 'ativada' : 'desativada'}`); }
    }
    if (el.matches('[data-toggle-mcp]')) {
      const m = D.mcps.find((x) => x.id === el.dataset.toggleMcp);
      if (m) { m.status = el.checked ? 'ativo' : 'inativo'; renderCapacidades(); toast(`${m.name} ${m.status === 'ativo' ? 'ativado' : 'desativado'} · abertura recalculada`); }
    }
    if (el.id === 'q-proj') { state.quadroProj = el.value; renderQuadro(); renderSidebar(); }
    if (el.id === 'ag-period') { state.agPeriod = el.value; renderAgentes(); }
    if (el.id === 'mem-proj') { state.memProj = el.value; renderMemoria(); }
  });

  // Inputs de busca e captura inline
  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.id === 'q-search') { state.quadroSearch = el.value; renderQuadro(); }
    if (el.id === 'cart-q') { state.cartSearch = el.value; renderCarteira(); }
    if (el.id === 'cap-q') { state.capSearch = el.value; renderCapacidades(); $('#cap-q')?.focus(); }
    if (el.id === 'mem-q') { state.memSearch = el.value; renderMemoria(); }
    if (el.id === 'pal-q') { renderPalette(el.value); }
  });

  document.addEventListener('submit', (ev) => {
    if (ev.target.id === 'k-quick-form') {
      ev.preventDefault();
      const input = $('#k-quick-in');
      const title = input.value.trim();
      if (!title) return;
      const proj = state.quadroProj !== 'todos' ? state.quadroProj : 'betterdev';
      D.tasks.unshift({
        id: `ideia-${Date.now().toString().slice(-4)}`,
        project: proj,
        title,
        status: 'ideia',
        owner: 'humano',
        urgency: 'baixa',
        importance: 'baixa',
        skills: [],
        autoSkills: [],
        plan: null,
        created: 'hoje',
        updated: 'agora',
        desc: 'Capturada direto na coluna Ideia.',
        agentNote: '',
        files: [],
        checks: [],
      });
      renderAll();
      toast(`Ideia adicionada em ${proj}`);
    }
  });

  // Botões fixos
  $('#cap-save').addEventListener('click', saveCapture);
  $('#act-btn').addEventListener('click', () => {
    const open = app.classList.toggle('act-open');
    $('#act-btn').setAttribute('aria-expanded', String(open));
  });
  $('#onb-btn').addEventListener('click', () => { closeOverlays(); app.classList.add('onb-open'); });
  $('#onb-done').addEventListener('click', closeOverlays);
  $('#onb-install').addEventListener('click', (e) => { e.target.textContent = 'Instalado'; e.target.disabled = true; toast('Git hooks instalados nos 4 projetos'); });
  $('#guide-btn').addEventListener('click', (e) => {
    const on = $('#guide').classList.toggle('on');
    e.target.setAttribute('aria-pressed', String(on));
  });
  $$('#cfg-nav button').forEach((b) => b.addEventListener('click', () => {
    $$('#cfg-nav button').forEach((x) => x.setAttribute('aria-current', String(x === b)));
    $(`#cfg-body [data-sec="${b.dataset.sec}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  // Atalhos de teclado
  document.addEventListener('keydown', (e) => {
    const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      closeOverlays();
      app.classList.add('pal-open');
      $('#pal-q').value = '';
      renderPalette('');
      setTimeout(() => $('#pal-q').focus(), 20);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && app.classList.contains('cap-open')) {
      e.preventDefault();
      saveCapture();
      return;
    }
    if (e.key === 'Escape') { closeOverlays(); $('#guide').classList.remove('on'); return; }
    if (inField) return;

    const k = e.key.toLowerCase();
    if (state.gPending) {
      state.gPending = false;
      const map = { a: 'agora', q: 'quadro', c: 'carteira', p: 'plano', e: 'agentes', s: 'capacidades', m: 'memoria' };
      if (map[k]) { e.preventDefault(); go(map[k]); }
      return;
    }
    if (k === 'g') { state.gPending = true; setTimeout(() => { state.gPending = false; }, 900); return; }
    if (k === 'n') { e.preventDefault(); openCapture(); return; }
    if (k === 'r' && D.reviews.length) { e.preventDefault(); openReviewDrawer(D.reviews[0].id); return; }
    if (k === '/') {
      e.preventDefault();
      const target = state.view === 'quadro' ? '#q-search' : state.view === 'carteira' ? '#cart-q' : state.view === 'memoria' ? '#mem-q' : null;
      if (target) $(target)?.focus();
    }
  });

  // Inicialização
  const qs = new URLSearchParams(location.search);
  let railSaved = false;
  try { railSaved = localStorage.getItem('bd.rail') === '1'; } catch { /* sem storage */ }
  setRail(qs.has('rail') ? qs.get('rail') === '1' : railSaved, false);
  if (qs.get('qmode')) state.quadroMode = qs.get('qmode');
  if (qs.get('side')) state.quadroSide = qs.get('side');
  if (qs.get('pmode')) state.projMode = qs.get('pmode');
  if (qs.get('cap')) state.capTab = qs.get('cap');
  if (qs.get('ag')) state.agTab = qs.get('ag');
  if (qs.get('sel')) state.agSel = qs.get('sel');
  if (qs.get('study') === '0') { document.querySelector('.study')?.remove(); app.style.height = '100vh'; }
  applyTheme(qs.get('theme') || 'light');
  go(qs.get('view') || 'agora');
})();
