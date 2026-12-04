import {
  ApiError,
  type ConfigResponse,
  type PlanSummary,
  type PlanView,
  type Project,
  type ProjectPage,
  type Scan,
  type TaskRecord,
  type ThemeMode,
  type UserConfig,
  fetchConfig,
  fetchPlan,
  fetchProject,
  fetchProjects,
  fetchTasks,
  saveConfig,
} from './api';
import { renderAwaiting } from './awaiting';
import { initCaptureModal, openCaptureModal } from './capture-modal';
import { deadlineLine, hasAttention, hasChanges, isIdle, renderBar, renderCard, renderSkeletons } from './cards';
import { renderConfigPage } from './config-page';
import { formatDate, h, plural } from './dom';
import { createIcon } from './icons';
import { renderNext } from './next';
import { openOnboarding, shouldShowOnboarding } from './onboarding';
import { closeOverlays, initOverlays, showToast } from './overlays';
import { type PaletteContext, initPalette, openPalette } from './palette';
import { renderPlanPage } from './plan-page';
import { renderProjectPage } from './project-page';
import { DEFAULT_WIP_LIMIT } from './projects-model';
import { createQuadroState, readQuadroHash, renderQuadroView } from './quadro-tasks';
import {
  type Route,
  type TorreView,
  VIEW_NAME,
  activeShellView,
  parseRoute,
  routeHash,
} from './router';
import {
  applyThemeMode,
  navigateRoute,
  readStoredRail,
  readStoredTheme,
  renderActivityPopover,
  renderShellChrome,
  replaceRoute,
  setRailCollapsed,
} from './shell';
import { openReviewSequenceDrawer, openTaskDrawer } from './task-drawer';

type Filter = 'todos' | 'atencao' | 'builderdev' | 'parados';

const FILTERS: ReadonlyArray<{ id: Filter; label: string; test: (p: Project) => boolean }> = [
  { id: 'todos', label: 'Todos', test: () => true },
  { id: 'atencao', label: 'Com atenção', test: hasAttention },
  { id: 'builderdev', label: 'BuilderDev', test: (p) => p.kind === 'builderdev' },
  { id: 'parados', label: 'Parados', test: isIdle },
];

const AUTO_REFRESH_MS = 60_000;
const STALE_ON_FOCUS_MS = 5_000;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const initialQuery = new URLSearchParams(typeof window !== 'undefined' ? location.search : '');

function resolveInitialRoute(): Route {
  if (location.hash) return parseRoute(location.hash);
  const viewParam = initialQuery.get('view');
  if (viewParam) return parseRoute(`#/${viewParam}`);
  return { view: 'agora' };
}

let route: Route = resolveInitialRoute();
let scanGen = 0;

const state = {
  scan: null as Scan | null,
  tasks: [] as TaskRecord[],
  receivedAt: 0,
  loading: false,
  config: null as UserConfig | null,
  defaultRootDir: '',
  theme: 'auto' as ThemeMode,
  railCollapsed: false,
  showPaused: false,
  activityFilter: 'voce' as 'voce' | 'tudo',
  filter: 'todos' as Filter,
  query: '',
  quadro: createQuadroState(typeof window !== 'undefined' ? location.search : ''),
  gPending: false,
};

let gTimer: ReturnType<typeof setTimeout> | null = null;

const page = {
  key: '',
  data: null as ProjectPage | PlanView | null,
  json: '',
  receivedAt: 0,
  inflight: '',
  error: null as ApiError | null,
};

const pageKey = (r: Route) =>
  r.view === 'project' ? `p:${r.name}` : r.view === 'plan' ? `g:${r.name}\0${r.plan}` : '';

function currentRootDir(): string {
  return state.config?.rootDir || state.scan?.root || state.defaultRootDir || '';
}

function activeProjectName(): string | null {
  if (route.view === 'project' || route.view === 'plan') return route.name;
  if (route.view === 'quadro' && state.quadro.project !== 'todos') return state.quadro.project;
  return state.scan?.projects.find((p) => p.kind === 'builderdev')?.name ?? null;
}

function awaitingTasksCount(): number {
  return state.tasks.filter((t) => t.status === 'aguardando-validacao').length;
}

function readFilterHash(): void {
  const query = location.hash.split('?')[1] ?? '';
  const params = new URLSearchParams(query);
  const f = params.get('filtro');
  state.filter = f && FILTERS.some((x) => x.id === f) ? (f as Filter) : 'todos';
  state.query = params.get('busca') ?? '';
}

function writeFilterHash(): void {
  const base = route.view === 'carteira' ? '#/carteira' : '#/';
  const params = new URLSearchParams();
  if (state.filter !== 'todos') params.set('filtro', state.filter);
  if (state.query) params.set('busca', state.query);
  const q = params.toString();
  history.replaceState(null, '', `${base}${q ? `?${q}` : ''}`);
}

function greetingLabel(now: Date): string {
  const h24 = now.getHours();
  if (h24 < 12) return 'Bom dia.';
  if (h24 < 18) return 'Boa tarde.';
  return 'Boa noite.';
}

function formatTodayMeta(now: Date): { day: string; time: string } {
  const day = now.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return { day, time };
}

function buildFilterableProjectsCard(searchId: string, onRefreshClick: () => void): {
  card: HTMLElement;
  updateGrid: () => void;
} {
  const searchInput = h('input', {
    id: searchId,
    type: 'search',
    value: state.query,
    placeholder: 'Filtrar pelo nome',
    'aria-label': 'Buscar projeto pelo nome',
    autocomplete: 'off',
    spellcheck: false,
  }) as HTMLInputElement;

  const filterBtns = FILTERS.map((f) => {
    const count = h('span', { class: 'filter__count' });
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'filter-btn',
        'data-filter': f.id,
        'aria-pressed': String(f.id === state.filter),
      },
      f.label,
      ' ',
      count,
    );
    btn.addEventListener('click', () => {
      state.filter = f.id;
      writeFilterHash();
      updateGrid();
    });
    return { id: f.id, test: f.test, btn, count };
  });

  const refreshBtn = h('button', { type: 'button', class: 'btn sec sm' }, 'Atualizar') as HTMLButtonElement;
  refreshBtn.addEventListener('click', onRefreshClick);

  const grid = h('div', { class: 'grid', id: searchId === 'agora-q' ? 'grid' : 'cart-grid', 'aria-busy': String(!state.scan) });
  const empty = h('p', { class: 'empty', hidden: true });

  const toolbar = h(
    'div',
    { class: 'toolbar' },
    h('div', { class: 'filters', role: 'group', 'aria-label': 'Filtrar projetos' }, ...filterBtns.map((f) => f.btn)),
    h(
      'div',
      { class: 'right' },
      h('label', { class: 'filter' }, createIcon('search'), searchInput, h('span', { class: 'kbd' }, '/')),
      refreshBtn,
    ),
  );

  const card = h('section', { class: 'card' }, toolbar, h('div', { class: 'grid-wrap' }, grid, empty));

  const updateGrid = () => {
    refreshBtn.disabled = state.loading;
    if (searchInput.value !== state.query) searchInput.value = state.query;

    for (const f of filterBtns) {
      f.btn.setAttribute('aria-pressed', String(f.id === state.filter));
      f.count.textContent = state.scan ? `(${state.scan.projects.filter(f.test).length})` : '';
    }

    if (!state.scan) {
      grid.setAttribute('aria-busy', 'true');
      grid.replaceChildren(renderSkeletons(6));
      empty.hidden = true;
      return;
    }

    const now = Date.now();
    const projects = state.scan.projects;
    const activeFilter = FILTERS.find((f) => f.id === state.filter) ?? FILTERS[0]!;
    const term = fold(state.query.trim());
    const visible = projects.filter((p) => activeFilter.test(p) && (!term || fold(p.name).includes(term)));

    grid.setAttribute('aria-busy', 'false');
    grid.replaceChildren(...visible.map((p) => renderCard(p, now)));
    empty.hidden = visible.length > 0;
    empty.textContent = !projects.length
      ? `Nenhuma pasta em ${state.scan.root}.`
      : term
        ? `Nenhum projeto com “${state.query.trim()}” neste filtro.`
        : 'Nenhum projeto neste filtro.';
  };

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    writeFilterHash();
    updateGrid();
  });

  updateGrid();
  return { card, updateGrid };
}

function renderAgoraView(): void {
  const host = el('v-agora');
  if (!host) return;

  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const { day, time } = formatTodayMeta(nowDate);
  const scan = state.scan;
  const awaitingCount = scan?.awaiting.length ?? 0;
  const projects = scan?.projects ?? [];

  const headline = awaitingCount
    ? `${greetingLabel(nowDate)} ${plural(awaitingCount, 'entrega espera', 'entregas esperam')} você.`
    : `${greetingLabel(nowDate)} Nada espera você agora.`;

  const summary = scan
    ? `${plural(projects.length, 'pasta monitorada', 'pastas monitoradas')} em ${scan.root}.`
    : 'Lendo repositórios e planos locais…';

  const brief = h(
    'div',
    { class: 'brief' },
    h('div', {}, h('h1', {}, headline), h('p', {}, summary)),
    h('div', { class: 'today' }, day, h('br'), h('span', { class: 'mono' }, time)),
  );

  const instr = h(
    'div',
    { class: 'instr', 'aria-label': 'Resumo' },
    statCard('Projetos', scan ? String(projects.length) : '–'),
    statCard('Com atenção', scan ? String(projects.filter(hasAttention).length) : '–', projects.some(hasAttention) ? 'warn' : ''),
    statCard('Mudanças sem commit', scan ? String(projects.filter(hasChanges).length) : '–'),
    statCard('Parados', scan ? String(projects.filter(isIdle).length) : '–'),
  );

  const lanes = h(
    'div',
    { class: 'lanes' },
    h('section', { class: 'now', id: 'now', 'aria-labelledby': 'now-title' }, ...(scan ? renderNext(scan.next, nowMs) : [h('h2', { class: 'now__title', id: 'now-title' }, 'Agora'), h('p', { class: 'now__empty' }, 'Carregando…')])),
    h('section', { class: 'now now--awaiting', id: 'awaiting', 'aria-labelledby': 'awaiting-title' }, ...(scan ? renderAwaiting(scan.awaiting, nowMs) : [h('h2', { class: 'now__title', id: 'awaiting-title' }, 'Aguardando validação'), h('p', { class: 'now__empty' }, 'Carregando…')])),
  );

  const { card } = buildFilterableProjectsCard('agora-q', () => void refreshHome());
  host.replaceChildren(brief, lanes, instr, card);
}

function statCard(label: string, value: string, valueClass = ''): HTMLElement {
  return h('div', {}, h('small', {}, label), h('b', { class: valueClass }, value));
}

function renderCarteiraView(): void {
  const host = el('v-carteira');
  if (!host) return;

  const scan = state.scan;
  const bdCount = scan ? scan.projects.filter((p) => p.kind === 'builderdev').length : 0;
  const gitCount = scan ? scan.projects.filter((p) => p.kind === 'git').length : 0;
  const root = currentRootDir();

  const head = h(
    'div',
    { class: 'pagehead' },
    h(
      'div',
      {},
      h('h1', {}, 'Carteira'),
      h(
        'p',
        {},
        scan
          ? `${plural(bdCount, 'projeto BuilderDev', 'projetos BuilderDev')} e ${plural(gitCount, 'repositório só git', 'repositórios só git')} em `
          : 'Inventário de repositórios em ',
        h('span', { class: 'mono' }, root || '…'),
        '.',
      ),
    ),
  );

  const { card } = buildFilterableProjectsCard('cart-q', () => void refreshHome());
  host.replaceChildren(head, card);
}

function renderPlanosIndexView(): void {
  const host = el('v-plano');
  if (!host) return;
  const now = Date.now();
  const scan = state.scan;

  const head = h(
    'div',
    { class: 'pagehead' },
    h('div', {}, h('h1', {}, 'Planos'), h('p', {}, 'Planos ativos e concluídos em todos os projetos BuilderDev.')),
  );

  if (!scan) {
    host.replaceChildren(head, h('p', { class: 'page__loading', role: 'status' }, 'Carregando planos…'));
    return;
  }

  const allPlans: Array<{ project: string; activePhase: string | null; plan: PlanSummary }> = [];
  for (const p of scan.projects) {
    if (p.kind !== 'builderdev' || !p.builderdev) continue;
    const activePlan = p.builderdev.active?.plan ?? null;
    for (const plan of p.builderdev.plans) {
      allPlans.push({
        project: p.name,
        activePhase: plan.id === activePlan ? p.builderdev.active!.phase : null,
        plan,
      });
    }
  }

  if (!allPlans.length) {
    host.replaceChildren(
      head,
      h('p', { class: 'empty' }, 'Nenhum plano encontrado nos projetos BuilderDev desta pasta.'),
    );
    return;
  }

  const list = h(
    'ul',
    { class: 'plans' },
    ...allPlans.map(({ project, activePhase, plan }) => {
      const href = routeHash({ view: 'plan', name: project, plan: plan.id, phase: null });
      const bar = h('span', { class: 'bar', role: 'img' });
      if (!plan.error) renderBar(bar, plan);
      const deadline = !plan.error ? deadlineLine(plan, now, 'plan-row__outlook') : null;
      return h(
        'li',
        { class: `plan-row${activePhase ? ' plan-row--active' : ''}${plan.error ? ' plan-row--erro' : ''}` },
        h(
          'h3',
          { class: 'plan-row__title' },
          h('a', { class: 'plan-row__link', href }, plan.title || plan.id),
        ),
        h(
          'p',
          { class: 'plan-row__meta' },
          h('span', { class: 'mono' }, `${project} / ${plan.id}`),
          plan.created ? ` · criado em ${formatDate(plan.created)}` : null,
        ),
        !plan.error
          ? h(
              'div',
              { class: 'plan-row__progress' },
              bar,
              h('span', { class: 'bd__count' }, plan.total ? `${plan.done}/${plural(plan.total, 'fase', 'fases')}` : 'sem fases'),
            )
          : h('p', { class: 'card__error' }, plan.error),
        deadline,
      );
    }),
  );

  host.replaceChildren(head, list);
}

async function refreshTasks(alsoScan = false): Promise<void> {
  try {
    const res = await fetchTasks();
    state.tasks = res.tasks;
    renderShell();
    if (route.view === 'quadro') renderQuadro();
  } catch {
    // mantém lista atual em caso de falha transitória
  }
  if (alsoScan) {
    await refreshHome(true);
  }
}

function openTaskDetail(task: TaskRecord): void {
  openTaskDrawer(task, {
    scan: state.scan,
    onMutated: () => refreshTasks(true),
    onNavigate: (next) => navigateRoute(next),
  });
}

function openReviewSequence(): void {
  openReviewSequenceDrawer({
    scan: state.scan,
    getTasks: () => state.tasks,
    getScan: () => state.scan,
    onMutated: () => refreshTasks(true),
    onNavigate: (next) => navigateRoute(next),
  });
}

function renderQuadro(): void {
  const host = el('v-quadro');
  if (!host) return;
  renderQuadroView({
    host,
    state: state.quadro,
    tasks: state.tasks,
    scan: state.scan,
    wipLimit: state.config?.wipLimit ?? DEFAULT_WIP_LIMIT,
    now: Date.now(),
    onStateChange: () => renderQuadro(),
    onMutated: () => refreshTasks(false),
    onProjectsMutated: () => refreshHome(true),
    onOpenTask: (task) => openTaskDetail(task),
    onOpenReviewSequence: () => openReviewSequence(),
    onOpenCapture: (defaultProj) =>
      openCaptureModal(state.scan?.projects ?? [], defaultProj ?? activeProjectName() ?? undefined),
    onNavigate: (next) => navigateRoute(next),
  });
}

function renderPlaceholderView(view: 'agentes' | 'capacidades' | 'memoria'): void {
  const host = el(`v-${view}`);
  if (!host) return;
  const scan = state.scan;

  const specs: Record<typeof view, { title: string; subtitle: string; body: string; note: string }> = {
    agentes: {
      title: 'Agentes',
      subtitle: 'Sessões locais, tokens gastos e supervisão de runners ACP.',
      body: 'Nenhum agente conectado pelo painel na Fase 1.',
      note: 'A leitura de transcripts e custos estimados entra na fase f7; delegação via ACP ao vivo chega na Fase 2.',
    },
    capacidades: {
      title: 'Capacidades',
      subtitle: 'Catálogo de skills por tipo e servidores MCP descobertos.',
      body: 'Inspeção de skills, peso de abertura de sessão e MCPs redigidos.',
      note: 'Esta visão entra na fase f7.',
    },
    memoria: {
      title: 'Memória e erros',
      subtitle: 'Aprendizados e registros de bugs salvos em .dev/memory/ e .dev/errors/.',
      body: (() => {
        if (!scan) return 'Aguardando leitura dos projetos.';
        const knowledge = scan.projects.reduce((acc, p) => acc + (p.builderdev?.memory.knowledge ?? 0), 0);
        const bugs = scan.projects.reduce((acc, p) => acc + (p.builderdev?.memory.bugs ?? 0), 0);
        const repeated = scan.projects.reduce((acc, p) => acc + (p.builderdev?.memory.repeated ?? 0), 0);
        return `${knowledge} entradas de conhecimento · ${bugs} registros de erro${repeated ? ` (${repeated} repetidos)` : ''}.`;
      })(),
      note: 'O leitor completo de memória e erros entra na fase f6.',
    },
  };

  const s = specs[view];
  const backBtn = h('button', { type: 'button', class: 'btn pri sm' }, 'Ir para Agora');
  backBtn.addEventListener('click', () => navigateRoute({ view: 'agora' }));
  const cartBtn = h('button', { type: 'button', class: 'btn sec sm' }, 'Abrir Carteira');
  cartBtn.addEventListener('click', () => navigateRoute({ view: 'carteira' }));

  host.replaceChildren(
    h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, s.title), h('p', {}, s.subtitle))),
    h(
      'section',
      { class: 'card placeholder-card' },
      h('h2', {}, s.body),
      h('p', {}, s.note),
      h('div', { class: 'placeholder-actions' }, backBtn, cartBtn),
    ),
  );
}

function renderConfigView(): void {
  const host = el('v-config');
  if (!host) return;

  if (!state.config) {
    host.replaceChildren(
      h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, 'Configurações'))),
      h('p', { class: 'page__loading', role: 'status' }, 'Carregando configurações…'),
    );
    return;
  }

  const section = route.view === 'config' ? route.section : 'geral';
  host.replaceChildren(
    renderConfigPage({
      config: state.config,
      defaultRootDir: state.defaultRootDir,
      activeProjectName: activeProjectName(),
      activeSection: section,
      onThemePreview: (mode) => {
        state.theme = mode;
        applyThemeMode(mode, true);
      },
      onConfigUpdated: async (res: ConfigResponse, rootChanged: boolean) => {
        state.config = res.config;
        state.defaultRootDir = res.defaultRootDir;
        if (!initialQuery.has('theme')) {
          state.theme = res.config.theme;
          applyThemeMode(state.theme, true);
        }
        renderShell();
        if (rootChanged) {
          page.key = '';
          await refreshHome(true);
        }
      },
      onNavigate: (next) => navigateRoute(next),
    }),
  );
}

function renderProjectOrPlanPage(): void {
  const view = el('v-plano');
  if (!view) return;
  if (route.view !== 'project' && route.view !== 'plan') return;

  const r = route;
  const now = Date.now();
  const projectCrumbs: Array<[string, string]> = [['Carteira', routeHash({ view: 'carteira' })]];
  if (r.view === 'plan') projectCrumbs.push([r.name, routeHash({ view: 'project', name: r.name })]);

  if (page.key !== pageKey(r)) {
    document.title = `${r.view === 'plan' ? r.plan : r.name} · BuilderDev`;
    view.replaceChildren(
      h(
        'div',
        { class: 'page' },
        h('p', { class: 'page__loading', role: 'status' }, 'carregando…'),
      ),
    );
    view.setAttribute('aria-busy', 'true');
    return;
  }
  view.setAttribute('aria-busy', 'false');

  if (page.error || !page.data) {
    const notFound = page.error?.status === 404;
    document.title = `${notFound ? 'não encontrado' : 'erro'} · BuilderDev`;
    view.replaceChildren(
      h(
        'div',
        { class: 'page' },
        h('h1', { class: 'page__title' }, notFound ? (r.view === 'plan' ? 'Plano não encontrado' : 'Projeto não encontrado') : 'Não foi possível carregar'),
        h('p', { class: 'card__error page__error' }, page.error?.message ?? 'resposta vazia do servidor'),
      ),
    );
    return;
  }

  if (r.view === 'project') {
    const data = page.data as ProjectPage;
    document.title = `${data.project.name} · BuilderDev`;
    view.replaceChildren(renderProjectPage(data, now));
    return;
  }

  const data = page.data as PlanView;
  document.title = `${data.id} · ${r.name} · BuilderDev`;
  const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.graph [data-phase]')?.dataset.phase;
  const rendered = renderPlanPage(
    r.name,
    data,
    r.phase,
    now,
    (id) => {
      if (route.view !== 'plan') return;
      route = { ...route, phase: id };
      replaceRoute(route);
    },
    () => refreshPage(true),
  );
  view.replaceChildren(rendered.el);
  if (rendered.phase && rendered.phase !== r.phase) {
    route = { ...r, phase: rendered.phase };
    replaceRoute(route);
  }
  if (focused) rendered.focusPhase(focused);
}

function renderShell(): void {
  renderShellChrome({
    route,
    scan: state.scan,
    awaitingTasksCount: awaitingTasksCount(),
    rootDir: currentRootDir(),
    showPaused: state.showPaused,
    activityFilter: state.activityFilter,
    now: Date.now(),
    onNavigate: (next) => {
      closeOverlays();
      navigateRoute(next);
    },
    onToggleRail: () => toggleRail(),
    onTogglePaused: () => {
      state.showPaused = !state.showPaused;
      renderShell();
    },
    onOpenPalette: () => openPalette(getPaletteContext()),
  });
}

function renderCurrentView(): void {
  const panelView: TorreView =
    route.view === 'project' || route.view === 'plan' ? 'plano' : activeShellView(route);
  for (const sec of document.querySelectorAll<HTMLElement>('#content > section.view')) {
    sec.classList.toggle('on', sec.id === `v-${panelView}`);
  }

  if (route.view === 'project' || route.view === 'plan') {
    renderProjectOrPlanPage();
    return;
  }

  document.title = `${VIEW_NAME[route.view]} · BuilderDev`;
  switch (route.view) {
    case 'agora':
      renderAgoraView();
      break;
    case 'quadro':
      renderQuadro();
      break;
    case 'carteira':
      renderCarteiraView();
      break;
    case 'plano':
      renderPlanosIndexView();
      break;
    case 'config':
      renderConfigView();
      break;
    case 'agentes':
    case 'capacidades':
    case 'memoria':
      renderPlaceholderView(route.view);
      break;
  }
}

async function refreshHome(force = false): Promise<void> {
  if (state.loading && !force) return;
  const gen = ++scanGen;
  state.loading = true;
  try {
    const [nextScan, tasksRes] = await Promise.all([
      fetchProjects(),
      fetchTasks().catch(() => ({ tasks: state.tasks })),
    ]);
    if (gen !== scanGen) return;
    state.scan = nextScan;
    state.tasks = tasksRes.tasks;
    state.receivedAt = Date.now();
    const off = el('offline');
    if (off) off.hidden = true;
  } catch {
    if (gen !== scanGen) return;
    const off = el('offline');
    if (off) off.hidden = false;
  } finally {
    if (gen === scanGen) {
      state.loading = false;
      renderShell();
      if (route.view !== 'project' && route.view !== 'plan' && route.view !== 'config') {
        renderCurrentView();
      }
    }
  }
}

async function refreshPage(force = false): Promise<void> {
  const r = route;
  const key = pageKey(r);
  if ((r.view !== 'project' && r.view !== 'plan') || (page.inflight === key && !force)) return;
  page.inflight = key;
  try {
    const data = r.view === 'project' ? await fetchProject(r.name) : await fetchPlan(r.name, r.plan);
    if (pageKey(route) !== key) return;
    const json = JSON.stringify(data);
    const changed = page.key !== key || json !== page.json || page.error !== null;
    if (changed && !force && page.key === key && el('v-plano')?.querySelector('[data-editing]')) return;
    Object.assign(page, { key, data, json, receivedAt: Date.now(), error: null });
    const off = el('offline');
    if (off) off.hidden = true;
    if (changed) renderProjectOrPlanPage();
  } catch (err) {
    if (pageKey(route) !== key) return;
    const error = err instanceof ApiError ? err : new ApiError((err as Error).message);
    if (error.status === 0) {
      const off = el('offline');
      if (off) off.hidden = false;
      if (page.key === key && page.data) return;
    }
    Object.assign(page, { key, data: null, json: '', receivedAt: Date.now(), error });
    renderProjectOrPlanPage();
  } finally {
    if (page.inflight === key) page.inflight = '';
  }
}

function showRoute(): void {
  const previous = route;
  route = location.hash ? parseRoute(location.hash) : resolveInitialRoute();
  if (pageKey(previous) !== pageKey(route)) {
    const content = el('content');
    if (content) content.scrollTop = 0;
  }

  if (route.view === 'agora' || route.view === 'carteira') {
    readFilterHash();
  } else if (route.view === 'quadro') {
    readQuadroHash(state.quadro, location.hash);
  }

  renderShell();
  renderCurrentView();

  if (route.view === 'project' || route.view === 'plan') {
    if (page.key !== pageKey(route) || Date.now() - page.receivedAt > STALE_ON_FOCUS_MS) {
      void refreshPage();
    }
  } else if (Date.now() - state.receivedAt > STALE_ON_FOCUS_MS) {
    void refreshHome();
  }
}

function toggleRail(): void {
  state.railCollapsed = !state.railCollapsed;
  setRailCollapsed(state.railCollapsed, true);
  void saveConfig({ railCollapsed: state.railCollapsed }).catch(() => {
    // Sem token ou servidor offline: escolha continua salva em localStorage.
  });
}

function cycleTheme(): void {
  const order: ThemeMode[] = ['light', 'dark', 'auto'];
  const next = order[(order.indexOf(state.theme) + 1) % order.length]!;
  state.theme = next;
  applyThemeMode(next, true);
  if (state.config) state.config = { ...state.config, theme: next };
  if (route.view === 'config') renderConfigView();
  showToast(`Tema: ${next === 'light' ? 'Claro' : next === 'dark' ? 'Escuro' : 'Sistema'}`);
  void saveConfig({ theme: next }).catch(() => {
    // Sem token ou servidor offline: escolha continua salva em localStorage.
  });
}

function getPaletteContext(): PaletteContext {
  return {
    scan: state.scan,
    tasks: state.tasks,
    rootDir: currentRootDir(),
    theme: state.theme,
    railCollapsed: state.railCollapsed,
    onNavigate: (next) => navigateRoute(next),
    onOpenCapture: () => openCaptureModal(state.scan?.projects ?? [], activeProjectName() ?? undefined),
    onOpenTask: (task) => openTaskDetail(task),
    onToggleRail: () => toggleRail(),
    onCycleTheme: () => cycleTheme(),
    onRefresh: () => void refresh(),
  };
}

function refresh(): void {
  void (route.view === 'project' || route.view === 'plan' ? refreshPage() : refreshHome());
}

function refreshIfStale(): void {
  const at = route.view === 'project' || route.view === 'plan' ? page.receivedAt : state.receivedAt;
  if (document.visibilityState === 'visible' && Date.now() - at > STALE_ON_FOCUS_MS) refresh();
}

async function loadInitialConfig(): Promise<void> {
  try {
    const res = await fetchConfig();
    state.config = res.config;
    state.defaultRootDir = res.defaultRootDir;

    if (!initialQuery.has('theme')) {
      state.theme = res.config.theme;
      applyThemeMode(state.theme, true);
    }
    if (!initialQuery.has('rail')) {
      state.railCollapsed = res.config.railCollapsed;
      setRailCollapsed(state.railCollapsed, true);
    }

    renderShell();
    if (route.view === 'config') renderConfigView();
    if (route.view === 'quadro') renderQuadro();

    if (shouldShowOnboarding(res.config, location.search)) {
      openOnboarding({
        config: res.config,
        defaultRootDir: res.defaultRootDir,
        onComplete: async (updated) => {
          state.config = updated.config;
          state.defaultRootDir = updated.defaultRootDir;
          renderShell();
          await refreshHome(true);
          if (route.view === 'config') renderConfigView();
        },
      });
    }
  } catch {
    if (shouldShowOnboarding(null, location.search)) {
      openOnboarding({
        config: null,
        defaultRootDir: '',
        onComplete: async (updated) => {
          state.config = updated.config;
          state.defaultRootDir = updated.defaultRootDir;
          renderShell();
          await refreshHome(true);
        },
      });
    }
  }
}

function wireEvents(): void {
  initOverlays();
  initCaptureModal(() => ({
    projects: state.scan?.projects ?? [],
    onCreated: async () => {
      await refreshTasks(false);
    },
  }));
  initPalette(getPaletteContext);

  // Delegação para botões da casca (incluindo os reconstruídos no trilho)
  document.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const railBtn = target.closest('[data-rail-toggle]');
    if (railBtn) {
      toggleRail();
      return;
    }

    const palBtn = target.closest('[data-pal]');
    if (palBtn) {
      openPalette(getPaletteContext());
      return;
    }

    const capBtn = target.closest('[data-capture]');
    if (capBtn) {
      openCaptureModal(state.scan?.projects ?? [], activeProjectName() ?? undefined);
      return;
    }

    const goBtn = target.closest<HTMLElement>('[data-go]');
    if (goBtn?.dataset.go) {
      closeOverlays();
      navigateRoute({ view: goBtn.dataset.go as TorreView });
      return;
    }

    if (target.id === 'paused-toggle') {
      state.showPaused = !state.showPaused;
      renderShell();
      return;
    }

    const afBtn = target.closest<HTMLElement>('[data-af]');
    if (afBtn?.dataset.af === 'voce' || afBtn?.dataset.af === 'tudo') {
      state.activityFilter = afBtn.dataset.af;
      renderActivityPopover(state.scan, state.activityFilter, Date.now(), (next) => {
        closeOverlays();
        navigateRoute(next);
      });
    }
  });

  el('act-btn')?.addEventListener('click', () => {
    const app = el('app');
    if (!app) return;
    const willOpen = !app.classList.contains('act-open');
    closeOverlays();
    if (willOpen) {
      app.classList.add('act-open');
      el('act-btn')?.setAttribute('aria-expanded', 'true');
      renderActivityPopover(state.scan, state.activityFilter, Date.now(), (next) => {
        closeOverlays();
        navigateRoute(next);
      });
    }
  });

  window.addEventListener('hashchange', showRoute);
  document.addEventListener('visibilitychange', refreshIfStale);
  window.addEventListener('focus', refreshIfStale);

  if (typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', () => {
      if (state.theme === 'auto') applyThemeMode('auto', false);
    });
  }

  // Atalhos globais seguros fora de campos de texto e bloqueados sob modais/gaveta abertos
  document.addEventListener('keydown', (ev) => {
    const app = el('app');
    const blockingModal = Boolean(
      app &&
        (app.classList.contains('onb-open') ||
          app.classList.contains('pal-open') ||
          app.classList.contains('cap-open') ||
          app.classList.contains('ask-open') ||
          app.classList.contains('drawer-open')),
    );

    if (ev.key === 'Escape') {
      if (app?.classList.contains('onb-open')) return;
      if (
        app &&
        (app.classList.contains('pal-open') ||
          app.classList.contains('cap-open') ||
          app.classList.contains('drawer-open') ||
          app.classList.contains('ask-open') ||
          app.classList.contains('act-open') ||
          el('cmenu')?.classList.contains('on'))
      ) {
        closeOverlays();
      }
      return;
    }

    if (blockingModal) {
      state.gPending = false;
      return;
    }

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      openPalette(getPaletteContext());
      return;
    }

    const active = document.activeElement as HTMLElement | null;
    const inField = Boolean(active && (/INPUT|TEXTAREA|SELECT/.test(active.tagName) || active.isContentEditable));
    if (inField || ev.ctrlKey || ev.metaKey || ev.altKey) return;

    if (ev.key === '[') {
      ev.preventDefault();
      toggleRail();
      return;
    }

    const k = ev.key.toLowerCase();
    if (state.gPending) {
      state.gPending = false;
      if (gTimer) {
        clearTimeout(gTimer);
        gTimer = null;
      }
      const map: Record<string, TorreView> = {
        a: 'agora',
        q: 'quadro',
        c: 'carteira',
        p: 'plano',
        e: 'agentes',
        s: 'capacidades',
        m: 'memoria',
      };
      const targetView = map[k];
      if (targetView) {
        ev.preventDefault();
        navigateRoute({ view: targetView });
      }
      return;
    }

    if (k === 'g') {
      state.gPending = true;
      if (gTimer) clearTimeout(gTimer);
      gTimer = setTimeout(() => {
        state.gPending = false;
        gTimer = null;
      }, 900);
      return;
    }

    if (k === 'n') {
      ev.preventDefault();
      openCaptureModal(state.scan?.projects ?? [], activeProjectName() ?? undefined);
      return;
    }

    if (k === 'r') {
      ev.preventDefault();
      openReviewSequence();
      return;
    }

    if (ev.key === '/') {
      ev.preventDefault();
      const targetInput =
        route.view === 'quadro'
          ? el('q-search')
          : route.view === 'agora'
            ? el('agora-q')
            : route.view === 'carteira'
              ? el('cart-q')
              : null;
      if (targetInput) {
        targetInput.focus();
      } else {
        openPalette(getPaletteContext());
      }
    }
  });
}

function init(): void {
  const themeParam = initialQuery.get('theme');
  if (themeParam === 'light' || themeParam === 'dark' || themeParam === 'auto') {
    state.theme = themeParam;
    applyThemeMode(themeParam, false);
  } else {
    state.theme = readStoredTheme() ?? 'auto';
    applyThemeMode(state.theme, false);
  }

  if (initialQuery.has('rail')) {
    state.railCollapsed = initialQuery.get('rail') === '1';
    setRailCollapsed(state.railCollapsed, false);
  } else {
    state.railCollapsed = readStoredRail() ?? false;
    setRailCollapsed(state.railCollapsed, false);
  }

  wireEvents();
  showRoute();
  void loadInitialConfig();

  setInterval(() => {
    if (document.visibilityState === 'visible') refresh();
  }, AUTO_REFRESH_MS);
}

init();
