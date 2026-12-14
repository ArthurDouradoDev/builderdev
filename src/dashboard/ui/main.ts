import {
  ApiError,
  type ConfigResponse,
  type PlanSummary,
  type PlanView,
  type ProjectMeta,
  type ProjectPage,
  type Scan,
  type TaskRecord,
  type ThemeMode,
  type UserConfig,
  createPlanApi,
  fetchConfig,
  fetchPlan,
  fetchProject,
  fetchProjects,
  fetchTasks,
  saveConfig,
} from './api';
import { initCaptureModal, openCaptureModal } from './capture-modal';
import { deadlineLine, renderBar } from './cards';
import { renderConfigPage } from './config-page';
import { formatDate, h, plural } from './dom';
import { createIcon } from './icons';
import { openOnboarding, shouldShowOnboarding } from './onboarding';
import { closeAsk, closeContextMenu, closeOverlays, initOverlays, showAsk, showToast } from './overlays';
import { type PaletteContext, initPalette, openPalette } from './palette';
import { renderPlanPage } from './plan-page';
import { renderProjectPage } from './project-page';
import { appetiteOfProject, DEFAULT_WIP_LIMIT, healthOfProject } from './projects-model';
import { renderAgoraView } from './agora-page';
import { renderCarteiraView } from './carteira-page';
import { createMemoryPage } from './memoria-page';
import { createAgentsPage } from './agentes-page';
import { createCapabilitiesPage } from './capacidades-page';
import { createQuadroState, readQuadroHash, renderQuadroView } from './quadro-tasks';
import { taskKey } from './quadro-model';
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

const AUTO_REFRESH_MS = 60_000;
const STALE_ON_FOCUS_MS = 30_000;

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;

const initialQuery = new URLSearchParams(typeof window !== 'undefined' ? location.search : '');

function resolveInitialRoute(): Route {
  if (location.hash) return parseRoute(location.hash);
  const viewParam = initialQuery.get('view');
  if (viewParam) return parseRoute(`#/${viewParam}`);
  return { view: 'agora' };
}

let route: Route = resolveInitialRoute();
let scanGen = 0;
let scanAbort: AbortController | null = null;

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
  quadro: createQuadroState(typeof window !== 'undefined' ? location.search : ''),
  gPending: false,
  todayCostUsd: null as number | null,
  mcpCount: null as number | null,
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

const PAGE_CACHE_MAX = 24;
const pageCache = new Map<string, { data: ProjectPage | PlanView; json: string; receivedAt: number }>();
const prefetchInflight = new Set<string>();

function cachePage(key: string, data: ProjectPage | PlanView, json: string, receivedAt: number): void {
  pageCache.delete(key);
  pageCache.set(key, { data, json, receivedAt });
  if (pageCache.size > PAGE_CACHE_MAX) {
    const oldest = pageCache.keys().next().value;
    if (oldest !== undefined) pageCache.delete(oldest);
  }
}

function prefetchPlan(project: string, planId: string): void {
  const key = `g:${project}\0${planId}`;
  const hit = pageCache.get(key);
  if ((hit && Date.now() - hit.receivedAt < STALE_ON_FOCUS_MS) || prefetchInflight.has(key)) return;
  prefetchInflight.add(key);
  void fetchPlan(project, planId)
    .then((data) => {
      cachePage(key, data, JSON.stringify(data), Date.now());
    })
    .catch(() => undefined)
    .finally(() => {
      prefetchInflight.delete(key);
    });
}

let lastScanJson = '';
let lastTasksJson = '';
let lastRenderedPanelView: TorreView | null = null;
let enterAnimTimer: ReturnType<typeof setTimeout> | null = null;

const pageKey = (r: Route) =>
  r.view === 'project' ? `p:${r.name}` : r.view === 'plan' ? `g:${r.name}\0${r.plan}` : '';

function currentRootDir(): string {
  return state.config?.rootDir || state.scan?.root || state.defaultRootDir || '';
}

const memoryPage = createMemoryPage(el('v-memoria')!, () => route.view === 'memoria', currentRootDir);
const agentsPage = createAgentsPage(
  el('v-agentes')!,
  () => route.view === 'agentes',
  currentRootDir,
  ({ todayCostUsd }) => {
    if (state.todayCostUsd !== todayCostUsd) {
      state.todayCostUsd = todayCostUsd;
      renderShell();
    }
  },
);
const capabilitiesPage = createCapabilitiesPage(
  el('v-capacidades')!,
  () => route.view === 'capacidades',
  currentRootDir,
  ({ mcpCount }) => {
    if (state.mcpCount !== mcpCount) {
      state.mcpCount = mcpCount;
      renderShell();
    }
  },
);
let agentsEntered = false;
let capabilitiesEntered = false;
let memoryEntered = false;

function activeProjectName(): string | null {
  if (route.view === 'project' || route.view === 'plan') return route.name;
  if (route.view === 'quadro' && state.quadro.project !== 'todos') return state.quadro.project;
  return state.scan?.projects.find((p) => p.kind === 'builderdev')?.name ?? null;
}

function captureProjectName(): string | undefined {
  if (route.view === 'project' || route.view === 'plan') return route.name;
  if (route.view === 'quadro' && state.quadro.side === 'tarefas' && state.quadro.project !== 'todos') {
    return state.quadro.project;
  }
  return undefined;
}

function awaitingTasksCount(): number {
  return state.tasks.filter((t) => t.status === 'aguardando-validacao').length;
}

function renderPlanosIndexView(): void {
  const host = el('v-plano');
  if (!host) return;
  const now = Date.now();
  const scan = state.scan;

  const bdProjects = (scan?.projects ?? []).filter((p) => p.kind === 'builderdev');
  const newPlanBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn pri sm',
      disabled: !bdProjects.length,
      title: bdProjects.length ? 'Criar novo plano em fases' : 'Nenhum projeto BuilderDev encontrado',
    },
    '+ Novo plano',
  );
  newPlanBtn.addEventListener('click', () => {
    const targetProject = activeProjectName() ?? bdProjects[0]?.name;
    if (!targetProject) return;
    showAsk({
      title: `Novo plano em ${targetProject}`,
      body: 'Cria um arquivo de plano válido em .dev/plans/<slug>.md com a fase inicial f1.',
      okLabel: 'Criar plano',
      input: true,
      requireInput: true,
      emptyInputMessage: 'Informe o título do plano',
      placeholder: 'Ex.: Refatorar fluxo de notificações',
      onConfirm: async (title) => {
        try {
          const res = await createPlanApi(targetProject, { title });
          await refreshHome(true);
          showToast(`Plano criado em ${res.planPath}`);
          navigateRoute({ view: 'plan', name: targetProject, plan: res.planId, phase: null });
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível criar o plano');
        }
      },
    });
  });

  const head = h(
    'div',
    { class: 'pagehead' },
    h('div', {}, h('h1', {}, 'Planos'), h('p', {}, 'Planos ativos e concluídos em todos os projetos BuilderDev.')),
    h('div', { class: 'actions' }, newPlanBtn),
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
      const link = h('a', { class: 'plan-row__link', href }, plan.title || plan.id);
      const warm = () => prefetchPlan(project, plan.id);
      link.addEventListener('pointerenter', warm, { passive: true });
      link.addEventListener('focus', warm, { passive: true });
      return h(
        'li',
        { class: `plan-row${activePhase ? ' plan-row--active' : ''}${plan.error ? ' plan-row--erro' : ''}` },
        h('h3', { class: 'plan-row__title' }, link),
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

// Cada leitura de tarefas recebe um número; só a mais recente grava `state.tasks`. Sem isso, a lista lida no início
// de uma varredura lenta sobrescrevia, ao fim dela, mutações feitas no meio-tempo (ex.: arquivar logo após delegar).
let tasksSeq = 0;
let projectMetaRevision = 0;

function applyCommittedTasks(tasks: TaskRecord[]): void {
  ++tasksSeq;
  const updates = new Map(tasks.map((task) => [taskKey(task), task]));
  state.tasks = state.tasks.map((task) => updates.get(taskKey(task)) ?? task);
  lastTasksJson = JSON.stringify(state.tasks);
  renderShell();
  if (route.view === 'quadro' || route.view === 'agora' || route.view === 'carteira') renderCurrentView();
}

function applyCommittedProjectMetas(updates: Array<{ name: string; meta: ProjectMeta }>): void {
  if (!state.scan) return;
  ++projectMetaRevision;
  const root = currentRootDir();
  const metas = new Map(updates.map(({ name, meta }) => [name, meta]));
  const now = Date.now();
  state.scan.projects = state.scan.projects.map((project) => {
    const meta = metas.get(project.name);
    if (!meta) return project;
    const updated = { ...project, meta, health: undefined, appetite: undefined };
    return { ...updated, health: healthOfProject(updated, now), appetite: appetiteOfProject(updated, now) };
  });
  renderShell();
  if (route.view === 'quadro' || route.view === 'agora' || route.view === 'carteira') renderCurrentView();

  for (const { name, meta } of updates) {
    pageCache.delete(pageKey({ view: 'project', name }));
    void fetchProject(name).then(({ project }) => {
      const scan = state.scan;
      if (!scan || currentRootDir() !== root) return;
      const index = scan.projects.findIndex((item) => item.name === name && item.meta === meta);
      if (index < 0 || !project.builderdev) return;
      scan.projects[index] = project;
      renderShell();
      if (route.view === 'quadro' && el('v-quadro')?.querySelector('.dragging')) return;
      if (route.view === 'quadro' || route.view === 'agora' || route.view === 'carteira') renderCurrentView();
    }).catch(() => undefined);
  }
}

async function refreshTasks(alsoScan = false): Promise<void> {
  const seq = ++tasksSeq;
  try {
    const res = await fetchTasks();
    if (seq !== tasksSeq) return;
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
  const root = currentRootDir();
  renderQuadroView({
    host,
    state: state.quadro,
    tasks: state.tasks,
    scan: state.scan,
    wipLimit: state.config?.wipLimit ?? DEFAULT_WIP_LIMIT,
    now: Date.now(),
    onStateChange: () => renderQuadro(),
    onMutated: () => refreshTasks(false),
    onTasksCommitted: (tasks) => {
      if (root === currentRootDir()) applyCommittedTasks(tasks);
    },
    onProjectsMutated: () => refreshHome(true),
    onProjectMetasCommitted: (updates) => {
      if (root === currentRootDir()) applyCommittedProjectMetas(updates);
    },
    onOpenTask: (task) => openTaskDetail(task),
    onOpenReviewSequence: () => openReviewSequence(),
    onNavigate: (next) => navigateRoute(next),
  });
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
          memoryPage.invalidate();
          agentsPage.invalidate();
          capabilitiesPage.invalidate();
          pageCache.clear();
          page.key = '';
          lastScanJson = '';
          lastTasksJson = '';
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
    const cachedEntry = pageCache.get(pageKey(r));
    if (cachedEntry) {
      Object.assign(page, { key: pageKey(r), data: cachedEntry.data, json: cachedEntry.json, receivedAt: cachedEntry.receivedAt, error: null });
    }
  }

  if (page.key !== pageKey(r)) {
    document.title = `${r.view === 'plan' ? r.plan : r.name} · BuilderDev`;
    if (r.view === 'project' && state.scan) {
      const cached = state.scan.projects.find((p) => p.name === r.name);
      if (cached) {
        const plans = [...(cached.builderdev?.plans ?? [])].sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''));
        view.replaceChildren(
          renderProjectPage(
            { project: cached, plans },
            now,
            async () => {
              await refreshHome(true);
              await refreshPage(true);
            },
            (next) => navigateRoute(next),
          ),
        );
        view.setAttribute('aria-busy', 'true');
        return;
      }
    }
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
    view.replaceChildren(
      renderProjectPage(
        data,
        now,
        async () => {
          await refreshHome(true);
          await refreshPage(true);
        },
        (next) => navigateRoute(next),
      ),
    );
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
    todayCostUsd: state.todayCostUsd,
    mcpCount: state.mcpCount,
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
  const viewSwitched = lastRenderedPanelView !== null && lastRenderedPanelView !== panelView;
  lastRenderedPanelView = panelView;
  for (const sec of document.querySelectorAll<HTMLElement>('#content > section.view')) {
    const isTarget = sec.id === `v-${panelView}`;
    sec.classList.toggle('on', isTarget);
    sec.classList.toggle('entering', isTarget && viewSwitched);
  }
  if (viewSwitched) {
    if (enterAnimTimer) clearTimeout(enterAnimTimer);
    enterAnimTimer = setTimeout(() => {
      el(`v-${panelView}`)?.classList.remove('entering');
      enterAnimTimer = null;
    }, 240);
  }

  if (route.view === 'project' || route.view === 'plan') {
    renderProjectOrPlanPage();
    return;
  }

  document.title = `${VIEW_NAME[route.view]} · BuilderDev`;
  switch (route.view) {
    case 'agora':
      { const host = el('v-agora'); if (host) renderAgoraView(host, state.scan, state.tasks, openTaskDetail, openReviewSequence); }
      break;
    case 'quadro':
      renderQuadro();
      break;
    case 'carteira': {
      const host = el('v-carteira');
      const root = currentRootDir();
      if (host) renderCarteiraView(host, state.scan, state.tasks, state.config, root, () => refreshHome(true), (updates) => {
        if (root === currentRootDir()) applyCommittedProjectMetas(updates);
      }, navigateRoute);
      break;
    }
    case 'plano':
      renderPlanosIndexView();
      break;
    case 'config':
      renderConfigView();
      break;
    case 'agentes':
      agentsPage.render();
      if (!agentsEntered) { agentsEntered = true; void agentsPage.reload(); }
      break;
    case 'capacidades':
      capabilitiesPage.render();
      if (!capabilitiesEntered) { capabilitiesEntered = true; void capabilitiesPage.reload(); }
      break;
    case 'memoria':
      memoryPage.render();
      if (!memoryEntered) { memoryEntered = true; void memoryPage.reload(); }
      break;
  }
}

async function refreshHome(force = false): Promise<void> {
  if (state.loading && !force) return;
  const gen = ++scanGen;
  const revision = projectMetaRevision;
  scanAbort?.abort();
  const controller = new AbortController();
  scanAbort = controller;
  state.loading = true;
  const seq = ++tasksSeq;
  let changed = state.scan === null;
  try {
    const [nextScan, tasksRes] = await Promise.all([
      fetchProjects(controller.signal, force),
      fetchTasks(undefined, controller.signal).catch(() => ({ tasks: state.tasks })),
    ]);
    if (gen !== scanGen || revision !== projectMetaRevision) return;
    const previousRoot = currentRootDir();
    const rootChanged = state.scan !== null && state.scan.root !== nextScan.root;
    const nextScanJson = JSON.stringify(nextScan);
    const nextTasksJson = JSON.stringify(tasksRes.tasks);
    if (nextScanJson !== lastScanJson) {
      lastScanJson = nextScanJson;
      changed = true;
    }
    state.scan = nextScan;
    if (rootChanged) {
      pageCache.clear();
      memoryPage.invalidate();
      agentsPage.invalidate();
      capabilitiesPage.invalidate();
      changed = true;
    }
    if (rootChanged || currentRootDir() !== previousRoot) reloadActiveInventory();
    if (seq === tasksSeq) {
      if (nextTasksJson !== lastTasksJson) {
        lastTasksJson = nextTasksJson;
        changed = true;
      }
      state.tasks = tasksRes.tasks;
    }
    state.receivedAt = Date.now();
    const off = el('offline');
    if (off) off.hidden = true;
  } catch {
    if (gen !== scanGen) return;
    const off = el('offline');
    if (off) off.hidden = false;
  } finally {
    if (gen === scanGen) {
      scanAbort = null;
      state.loading = false;
      if (changed || force) {
        renderShell();
        if (route.view !== 'project' && route.view !== 'plan' && route.view !== 'config') {
          renderCurrentView();
        }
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
    const now = Date.now();
    cachePage(key, data, json, now);
    Object.assign(page, { key, data, json, receivedAt: now, error: null });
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

  if (previous.view === 'memoria' && route.view !== 'memoria') memoryEntered = false;
  if (previous.view === 'agentes' && route.view !== 'agentes') agentsEntered = false;
  if (previous.view === 'capacidades' && route.view !== 'capacidades') capabilitiesEntered = false;
  if (route.view === 'quadro') {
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
    onOpenCapture: () => openCaptureModal(state.scan?.projects ?? [], captureProjectName()),
    onOpenTask: (task) => openTaskDetail(task),
    onToggleRail: () => toggleRail(),
    onCycleTheme: () => cycleTheme(),
    onRefresh: () => void refresh(),
  };
}

function refresh(): void {
  if (route.view === 'memoria') void memoryPage.reload();
  if (route.view === 'agentes') void agentsPage.reload();
  if (route.view === 'capacidades') void capabilitiesPage.reload();
  void (route.view === 'project' || route.view === 'plan' ? refreshPage() : refreshHome());
}

function refreshIfStale(): void {
  const at = route.view === 'project' || route.view === 'plan' ? page.receivedAt : state.receivedAt;
  if (document.visibilityState === 'visible' && Date.now() - at > STALE_ON_FOCUS_MS) refresh();
}

function reloadActiveInventory(): void {
  if (route.view === 'memoria') void memoryPage.reload();
  if (route.view === 'agentes') void agentsPage.reload();
  if (route.view === 'capacidades') void capabilitiesPage.reload();
}

async function loadInitialConfig(): Promise<void> {
  try {
    const res = await fetchConfig();
    const previousRoot = currentRootDir();
    state.config = res.config;
    state.defaultRootDir = res.defaultRootDir;
    if (currentRootDir() !== previousRoot) reloadActiveInventory();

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
      openCaptureModal(state.scan?.projects ?? [], captureProjectName());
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
      if (app?.classList.contains('ask-open')) { closeAsk(); return; }
      if (el('cmenu')?.classList.contains('on')) { closeContextMenu(); return; }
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
      openCaptureModal(state.scan?.projects ?? [], captureProjectName());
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
              : route.view === 'memoria'
                ? el('memory-q')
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
