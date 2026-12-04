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
  desktopBridge,
} from './api';
import { renderAwaiting } from './awaiting';
import { initCaptureModal, openCaptureModal } from './capture-modal';
import { deadlineLine, hasAttention, hasChanges, isIdle, renderBar, renderCard, renderSkeletons } from './cards';
import { renderConfigPage } from './config-page';
import { formatDate, h, markdown, plural } from './dom';
import type { MemoryEntry, MemoryKind } from '../memory-view';
import { writeToken } from './api';
import { createIcon } from './icons';
import { openOnboarding, shouldShowOnboarding } from './onboarding';
import { closeOverlays, initOverlays, showToast } from './overlays';
import { type PaletteContext, initPalette, openPalette } from './palette';
import { renderPlanPage } from './plan-page';
import { renderProjectPage } from './project-page';
import { DEFAULT_WIP_LIMIT, pickCurrentPlan, priorityOf } from './projects-model';
import { openProjectCardMenu } from './quadro-projects';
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
  const awaitingTasks = state.tasks.filter(t => t.status === 'aguardando-validacao').length;
  const totalAwaiting = awaitingCount + awaitingTasks;

  const headline = totalAwaiting
    ? `${greetingLabel(nowDate)} ${plural(totalAwaiting, 'entrega espera', 'entregas esperam')} você.`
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

  const agentTasks = state.tasks.filter(t => t.owner === 'agente' && !['concluida', 'descartada'].includes(t.status));
  const humanTasks = state.tasks.filter(t => (t.owner === 'humano' || t.status === 'aguardando-validacao') && !['concluida', 'descartada'].includes(t.status));
  const taskRows = (tasks: TaskRecord[]) => tasks.map(t => {
    const button = h('button', { class: 'link-button', type: 'button' }, `${t.project} · ${t.title} · ${t.status}`);
    button.addEventListener('click', () => openTaskDetail(t));
    return h('li', {}, button);
  });
  const columns = h('div', { class: 'agora-columns' },
    h('section', { class: 'card' }, h('h2', {}, `Para você · ${humanTasks.length + awaitingCount}`),
      scan ? h('div', {}, ...renderAwaiting(scan.awaiting, nowMs)) : null,
      humanTasks.length ? h('ul', {}, ...taskRows(humanTasks)) : h('p', {}, 'Nenhuma tarefa sua em aberto.')),
    h('section', { class: 'card' }, h('h2', {}, `Com agentes · ${agentTasks.length}`),
      h('p', {}, 'Tarefas atribuídas a agentes; execução ao vivo chega na Fase 2.'),
      agentTasks.length ? h('ul', {}, ...taskRows(agentTasks)) : h('p', {}, 'Nenhuma tarefa atribuída a agentes.')),
    h('section', { class: 'card' }, h('h2', {}, `Projetos · ${projects.length}`),
      projects.length ? h('ul', {}, ...projects.map(p => h('li', {}, h('a', { href: routeHash({ view: 'project', name: p.name }) }, p.name)))) : h('p', {}, 'Nenhum projeto encontrado.')),
  );
  host.replaceChildren(brief, columns);
}

let memoryEntries: MemoryEntry[] | null = null;
let memoryLoading = false;
let memoryError = '';
let memoryKind: MemoryKind | 'all' = 'all';
let memoryProject = '';
let memoryQuery = '';
let memorySelected = '';

function renderMemoryView(): void {
  const host = el('v-memoria');
  if (!host) return;
  if (!memoryEntries && !memoryLoading && !memoryError) {
    memoryLoading = true;
    void fetch('/api/memory', { headers: { 'x-builderdev-token': writeToken() }, cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error(`Erro ${response.status} ao ler memória`);
        return response.json() as Promise<{ entries: MemoryEntry[] }>;
      }).then(data => { memoryEntries = data.entries; })
      .catch((err: Error) => { memoryError = err.message; })
      .finally(() => { memoryLoading = false; if (route.view === 'memoria') renderMemoryView(); });
  }
  const head = h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, 'Memória e erros'), h('p', {}, 'Conhecimento, erros e referências dos projetos.')));
  if (!memoryEntries) {
    host.replaceChildren(head, h('p', { class: 'empty' }, memoryError || 'Carregando memória…'));
    return;
  }
  const tabs = h('div', { class: 'memory-tabs' });
  for (const [kind, label] of [['all', 'Tudo'], ['memory', 'Conhecimento'], ['errors', 'Erros'], ['refs', 'Referências']] as const) {
    const button = h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': String(memoryKind === kind) }, label);
    button.addEventListener('click', () => { memoryKind = kind; renderMemoryView(); });
    tabs.append(button);
  }
  const project = h('select', { 'aria-label': 'Filtrar por projeto' }, h('option', { value: '' }, 'Todos os projetos'),
    ...Array.from(new Set(memoryEntries.map(e => e.project))).sort().map(name => h('option', { value: name, selected: memoryProject === name }, name)));
  project.addEventListener('change', () => { memoryProject = project.value; renderMemoryView(); });
  const search = h('input', { id: 'memory-q', type: 'search', placeholder: 'Buscar na memória', 'aria-label': 'Buscar na memória', value: memoryQuery });
  const list = h('div', { class: 'memory-list' });
  const reader = h('article', { class: 'card memory-reader' });
  const update = () => {
    const term = fold(memoryQuery.trim());
    const items = memoryEntries!.filter(e => (memoryKind === 'all' || e.kind === memoryKind) && (!memoryProject || e.project === memoryProject) && (!term || fold(`${e.project} ${e.name} ${e.content}`).includes(term)));
    list.replaceChildren(...items.map(e => {
      const key = `${e.project}/${e.kind}/${e.name}`;
      const b = h('button', { type: 'button', class: 'memory-item', 'aria-pressed': String(memorySelected === key) }, h('strong', {}, e.name), h('span', {}, `${e.project} · ${e.kind} · ${e.size} bytes`));
      b.addEventListener('click', () => { memorySelected = key; update(); });
      return b;
    }));
    if (!items.length) list.append(h('p', { class: 'empty' }, 'Nenhum documento encontrado.'));
    const selected = items.find(e => `${e.project}/${e.kind}/${e.name}` === memorySelected) ?? items[0];
    reader.replaceChildren(...(selected ? [h('h2', {}, selected.name), h('p', {}, `${selected.project} · ${selected.size} bytes`), markdown(selected.content)] : [h('p', {}, 'Selecione um documento.')]));
  };
  search.addEventListener('input', () => { memoryQuery = search.value; update(); });
  update();
  const indexBytes = memoryEntries.filter(e => e.kind === 'memory' && e.name === 'index.md').reduce((sum, e) => sum + e.size, 0);
  host.replaceChildren(head, h('div', { class: 'memory-filters' }, h('span', { class: 'memory-index' }, `index.md · ${indexBytes} bytes`), project), tabs, h('div', { class: 'memory-layout' }, h('div', { class: 'memory-list-wrap' }, search, list), reader));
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

  const search = h('input', { id: 'cart-q', type: 'search', placeholder: 'Buscar por projeto ou plano', 'aria-label': 'Buscar projeto ou plano', value: state.query });
  const result = h('div', { class: 'inventory' });
  const bridge = desktopBridge();
  const openAction = (label: string, p: Project, action: 'showInExplorer' | 'openInEditor' | 'openInTerminal') => {
    const button = h('button', { type: 'button', class: 'btn sec sm', title: bridge ? label : 'Disponível no aplicativo desktop', disabled: !bridge }, label);
    button.addEventListener('click', () => { if (bridge) void bridge[action](p.path).then(r => { if (!r.ok) showToast(r.error || 'Não foi possível abrir'); }); });
    return button;
  };
  const draw = () => {
    const term = fold(search.value.trim());
    const projects = scan?.projects ?? [];
    const matches = (p: Project) => !term || fold(`${p.name} ${(p.builderdev?.plans ?? []).map(x => `${x.id} ${x.title}`).join(' ')}`).includes(term);
    const rows = projects.filter(p => p.kind === 'builderdev' && matches(p)).map(p => {
      const plan = pickCurrentPlan(p);
      const priority = h('button', { type: 'button', class: 'btn sec sm' }, priorityOf(p));
      priority.addEventListener('click', (event) => { event.stopPropagation(); openProjectCardMenu(priority, p, {
        host, projMode: 'port', search: '', reviewedProjects: new Set(), scan: state.scan, tasks: state.tasks,
        wipLimit: state.config?.wipLimit ?? DEFAULT_WIP_LIMIT, now: Date.now(), onSelectMode: () => {},
        onOpenProjectTasks: () => navigateRoute({ view: 'quadro' }), onStateChange: () => {},
        onProjectsMutated: () => refreshHome(true), onNavigate: navigateRoute,
      }); });
      const phases = h('span', { class: 'track', 'aria-label': plan ? `${plan.done} de ${plan.total} fases concluídas` : 'Sem plano' },
        ...(plan?.phases ?? []).map(ph => h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] })));
      return h('tr', {}, h('td', {}, h('a', { href: routeHash({ view: 'project', name: p.name }) }, p.name)), h('td', {}, priority),
        h('td', {}, plan ? h('a', { href: routeHash({ view: 'plan', name: p.name, plan: plan.id, phase: null }) }, plan.title || plan.id) : 'Sem plano', phases),
        h('td', {}, plural(p.git?.commitsLast7Days ?? 0, 'commit', 'commits')), h('td', {}, plan?.forecast ? formatDate(plan.forecast) : 'Sem previsão'),
        h('td', {}, p.alerts.map(a => a.message).join(' · ') || 'Sem sinais'),
        h('td', {}, openAction('Explorer', p, 'showInExplorer'), openAction('Editor', p, 'openInEditor'), openAction('Terminal', p, 'openInTerminal')));
    });
    const table = h('table', { class: 'inventory-table' }, h('thead', {}, h('tr', {}, ...['Projeto', 'Prioridade', 'Plano', 'Uso 7d', 'Previsão', 'Sinais', 'Abrir'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, ...rows));
    const other = (kind: 'git' | 'sem-git', label: string) => {
      const list = projects.filter(p => p.kind === kind && matches(p));
      return h('details', {}, h('summary', {}, `${label} · ${list.length}`), list.length ? h('ul', {}, ...list.map(p => h('li', {}, p.name, ' ', openAction('Explorer', p, 'showInExplorer'), openAction('Editor', p, 'openInEditor'), openAction('Terminal', p, 'openInTerminal')))) : h('p', {}, 'Nenhuma pasta encontrada.'));
    };
    result.replaceChildren(rows.length ? table : h('p', { class: 'empty' }, scan ? 'Nenhum projeto BuilderDev encontrado.' : 'Carregando projetos…'), other('git', 'Só git'), other('sem-git', 'Sem git'));
  };
  search.addEventListener('input', () => { state.query = search.value; draw(); });
  draw();
  host.replaceChildren(head, search, result);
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
      renderPlaceholderView(route.view);
      break;
    case 'memoria':
      renderMemoryView();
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
    if (state.scan?.root !== nextScan.root) { memoryEntries = null; memoryError = ''; memorySelected = ''; }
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
