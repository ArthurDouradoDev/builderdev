import { positionOverlay } from './position';
import { type AwaitingItem, type NextItem, type Project, type Scan, type ThemeMode } from './api';
import { ago } from './cards';
import { h, plural } from './dom';
import { type IconName, createIcon, createLogo } from './icons';
import { showToast } from './overlays';
import { type Route, activeShellView, routeHash } from './router';
import {
  buildBreadcrumbs,
  countDirtyProjects,
  partitionSidebarProjects,
  projectDotState,
  projectInitials,
  resolveTheme,
  workspaceSubtitle,
} from './shell-model';

export const RAIL_STORAGE_KEY = 'bd.rail';
export const THEME_STORAGE_KEY = 'bd.theme';

/** Mesmo lugar, outro estado (ex.: fase selecionada): troca a URL sem criar entrada no histórico. */
export function replaceRoute(route: Route): void {
  const hash = routeHash(route);
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

/** Navega para a rota atualizando `location.hash`. */
export function navigateRoute(route: Route): void {
  const hash = routeHash(route);
  if (location.hash === hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  location.hash = hash;
}

export interface NavItemSpec {
  view: 'agora' | 'quadro' | 'carteira' | 'plano' | 'agentes' | 'capacidades' | 'memoria';
  label: string;
  icon: IconName;
  shortcut?: string;
  separatedAfter?: boolean;
}

export const PRIMARY_NAV_ITEMS: readonly NavItemSpec[] = [
  { view: 'agora', label: 'Agora', icon: 'agora' },
  { view: 'quadro', label: 'Quadro', icon: 'quadro', shortcut: 'G Q' },
  { view: 'carteira', label: 'Carteira', icon: 'carteira', shortcut: 'G C' },
  { view: 'plano', label: 'Planos', icon: 'plano', shortcut: 'G P', separatedAfter: true },
  { view: 'agentes', label: 'Agentes', icon: 'agentes', shortcut: 'G E' },
  { view: 'capacidades', label: 'Capacidades', icon: 'capacidades', shortcut: 'G S' },
  { view: 'memoria', label: 'Memória e erros', icon: 'memoria' },
];

export interface ShellRenderContext {
  route: Route;
  scan: Scan | null;
  awaitingTasksCount?: number;
  todayCostUsd?: number | null;
  mcpCount?: number | null;
  rootDir: string;
  showPaused: boolean;
  activityFilter: 'voce' | 'tudo';
  now: number;
  onNavigate: (route: Route) => void;
  onToggleRail: () => void;
  onTogglePaused: () => void;
  onOpenPalette: () => void;
}

/** Lê o tema salvo em `localStorage`, se válido. */
export function readStoredTheme(): ThemeMode | null {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    return val === 'light' || val === 'dark' || val === 'auto' ? val : null;
  } catch {
    return null;
  }
}

export function applyThemeMode(mode: ThemeMode, persistLocal = true): 'light' | 'dark' {
  const systemDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
  const resolved = resolveTheme(mode, systemDark);

  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    const app = document.getElementById('app');
    if (app) app.dataset.theme = resolved;
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-theme]')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.theme === mode));
    }
  }
  if (persistLocal) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // storage indisponível (modo privado)
    }
  }
  return resolved;
}

/** Lê o estado do trilho salvo em `localStorage`. */
export function readStoredRail(): boolean | null {
  try {
    const val = localStorage.getItem(RAIL_STORAGE_KEY);
    if (val === '1') return true;
    if (val === '0') return false;
    return null;
  } catch {
    return null;
  }
}

/** Aplica o estado recolhido/expandido do menu lateral e grava `bd.rail` no `localStorage`. */
export function setRailCollapsed(collapsed: boolean, persistLocal = true): void {
  if (typeof document !== 'undefined') {
    const app = document.getElementById('app');
    app?.classList.toggle('rail', collapsed);
    if (!collapsed) hideRailTooltip();
  }
  if (persistLocal) {
    try {
      localStorage.setItem(RAIL_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // storage indisponível
    }
  }
}

/** Atualiza toda a casca da Torre (barra lateral, trilho, barra superior, rodapé e popover de atividade). */
export function renderShellChrome(ctx: ShellRenderContext): void {
  const awaitingTotal = (ctx.scan?.awaiting.length ?? 0) + (ctx.awaitingTasksCount ?? 0);
  renderWorkspaceHeader(ctx.rootDir);
  renderPrimaryNav(ctx.route, awaitingTotal);
  renderSidebarProjects(ctx);
  renderBreadcrumbs(ctx.route, ctx.onNavigate);
  renderRail(ctx, awaitingTotal);
  renderDock(ctx.scan, ctx.todayCostUsd, ctx.mcpCount);
  renderActivityPopover(ctx.scan, ctx.activityFilter, ctx.now, ctx.onNavigate);
}

function renderWorkspaceHeader(rootDir: string): void {
  const sub = document.getElementById('ws-root');
  const btn = document.getElementById('ws-btn');
  if (sub) sub.textContent = workspaceSubtitle(rootDir);
  if (btn && rootDir) btn.title = `${rootDir} · Abrir paleta (Ctrl K)`;
}

function renderPrimaryNav(route: Route, awaitingCount: number): void {
  const currentView = activeShellView(route);
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.nav button[data-go], .side-foot .foot-btn[data-go]')) {
    const view = btn.dataset.go;
    btn.setAttribute('aria-current', view === currentView ? 'page' : 'false');
  }

  const navCount = document.getElementById('nav-count');
  if (navCount) {
    navCount.textContent = String(awaitingCount);
    navCount.hidden = awaitingCount === 0;
  }

  const agentsBadge = document.getElementById('nav-agents');
  if (agentsBadge) {
    agentsBadge.textContent = '0';
    agentsBadge.hidden = true;
  }
}

function renderSidebarProjects(ctx: ShellRenderContext): void {
  const container = document.getElementById('repos');
  const pausedBtn = document.getElementById('paused-toggle');
  if (!container || !pausedBtn) return;

  const projects = ctx.scan?.projects ?? [];
  const { primary, paused } = partitionSidebarProjects(projects);
  const selectedName = ctx.route.view === 'project' || ctx.route.view === 'plan' ? ctx.route.name : null;

  const nodes: HTMLElement[] = [];
  const appendGroup = (label: string, list: Project[]) => {
    if (!list.length) return;
    nodes.push(h('div', { class: 'sub' }, label));
    for (const p of list) {
      const dot = projectDotState(p);
      const count = p.builderdev?.awaiting.length ?? 0;
      const btn = h(
        'button',
        {
          type: 'button',
          'data-open-proj': p.name,
          'aria-current': selectedName === p.name ? 'true' : 'false',
          title: p.name,
        },
        h('i', { class: `pdot${dot ? ` ${dot}` : ''}`, 'aria-hidden': 'true' }),
        h('span', { class: 'ell' }, p.name),
        count > 0 ? h('span', { class: 'mono' }, String(count)) : null,
      );
      btn.addEventListener('click', () => ctx.onNavigate({ view: 'project', name: p.name }));
      nodes.push(btn);
    }
  };

  if (primary.length || (ctx.showPaused && paused.length)) {
    appendGroup('Ativos', primary);
    if (ctx.showPaused) appendGroup('Parados', paused);
  } else if (paused.length) {
    nodes.push(h('div', { class: 'repos-empty' }, `${plural(paused.length, 'projeto parado', 'projetos parados')}`));
  } else if (ctx.scan) {
    nodes.push(h('div', { class: 'repos-empty' }, 'Nenhum projeto encontrado'));
  }

  container.replaceChildren(...nodes);

  if (paused.length) {
    pausedBtn.hidden = false;
    pausedBtn.textContent = ctx.showPaused ? 'ocultar parados' : `+${paused.length} parados`;
  } else {
    pausedBtn.hidden = true;
    pausedBtn.textContent = '';
  }
}

function renderBreadcrumbs(route: Route, onNavigate: (route: Route) => void): void {
  const crumb = document.getElementById('crumb');
  if (!crumb) return;
  const parts = buildBreadcrumbs(route);
  const nodes: HTMLElement[] = [];

  parts.forEach((seg, idx) => {
    if (idx > 0) nodes.push(h('span', { 'aria-hidden': 'true' }, '/'));
    if (seg.route && !seg.current) {
      const btn = h('button', { type: 'button', class: seg.mono ? 'mono' : '' }, seg.label);
      btn.addEventListener('click', () => onNavigate(seg.route!));
      nodes.push(btn);
    } else {
      nodes.push(h(seg.current ? 'b' : 'span', { class: seg.mono ? 'mono' : '' }, seg.label));
    }
  });
  crumb.replaceChildren(...nodes);
}

function renderRail(ctx: ShellRenderContext, awaitingCount: number): void {
  const rail = document.getElementById('rail');
  if (!rail) return;

  const currentView = activeShellView(ctx.route);
  const selectedName = ctx.route.view === 'project' || ctx.route.view === 'plan' ? ctx.route.name : null;

  const logoBtn = h(
    'button',
    {
      type: 'button',
      class: 'logo-btn',
      'data-tip': 'Expandir menu  [',
      'data-rail-toggle': 'true',
      'aria-label': 'Expandir menu',
    },
    createLogo(),
    h('span', { class: 'exp', 'aria-hidden': 'true' }, createIcon('sidebar')),
  );

  const railNavBtn = (item: Pick<NavItemSpec, 'view' | 'label' | 'icon'> | { view: 'config'; label: string; icon: 'config' }, badgeCount = 0) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'rb',
        'data-go': item.view,
        'data-tip': item.label,
        'aria-label': item.label,
        'aria-current': currentView === item.view ? 'page' : 'false',
      },
      createIcon(item.icon),
      badgeCount > 0 ? h('span', { class: 'b' }, String(badgeCount)) : null,
    );
    return btn;
  };

  const projects = ctx.scan?.projects ?? [];
  const { primary, paused } = partitionSidebarProjects(projects);
  const visibleProjs = ctx.showPaused ? [...primary, ...paused] : primary;

  const projButtons = visibleProjs.map((p) => {
    const st = projectDotState(p);
    const isIdle = p.alerts.some((a) => a.code === 'parado');
    const btn = h(
      'button',
      {
        type: 'button',
        class: `rpj${isIdle ? ' dim' : ''}`,
        'data-tip': p.name,
        'aria-label': p.name,
        'aria-current': selectedName === p.name ? 'true' : 'false',
      },
      projectInitials(p.name),
      st ? h('i', { class: st, 'aria-hidden': 'true' }) : null,
    );
    btn.addEventListener('click', () => ctx.onNavigate({ view: 'project', name: p.name }));
    return btn;
  });

  const nodes: HTMLElement[] = [logoBtn];
  for (const item of PRIMARY_NAV_ITEMS) {
    nodes.push(railNavBtn(item, item.view === 'agora' ? awaitingCount : 0));
    if (item.separatedAfter) nodes.push(h('div', { class: 'rsep', 'aria-hidden': 'true' }));
  }
  nodes.push(h('div', { class: 'rsep', 'aria-hidden': 'true' }));
  nodes.push(h('div', { class: 'rprojs' }, ...projButtons));
  nodes.push(h('div', { class: 'rfoot' }, railNavBtn({ view: 'config', label: 'Configurações', icon: 'config' })));

  hideRailTooltip();
  rail.replaceChildren(...nodes);
  bindRailTooltips(rail);
}

let railTooltipsBound = false;

function hideRailTooltip(): void {
  const tip = typeof document !== 'undefined' ? document.getElementById('rail-tip') : null;
  if (tip) tip.hidden = true;
}

function showRailTooltip(target: HTMLElement): void {
  const app = document.getElementById('app');
  const tip = document.getElementById('rail-tip');
  const text = target.dataset.tip;
  if (!app || !tip || !text || !app.classList.contains('rail')) return;
  const tr = target.getBoundingClientRect();
  const ar = app.getBoundingClientRect();
  tip.textContent = text;
  const railRight = document.getElementById('rail')?.getBoundingClientRect().right ?? tr.right;
  positionOverlay('rail-tip', Math.max(tr.right, railRight) - ar.left + 8, tr.top - ar.top + tr.height / 2);
  tip.hidden = false;
}

function bindRailTooltips(rail: HTMLElement): void {
  if (railTooltipsBound) return;
  railTooltipsBound = true;
  rail.addEventListener('pointerover', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip]');
    if (btn) showRailTooltip(btn);
  });
  rail.addEventListener('pointerout', (ev) => {
    const next = ev.relatedTarget as HTMLElement | null;
    if (!next?.closest?.('#rail [data-tip]')) hideRailTooltip();
  });
  rail.addEventListener('focusin', (ev) => {
    const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip]');
    if (btn) showRailTooltip(btn);
  });
  rail.addEventListener('focusout', () => hideRailTooltip());
  rail.addEventListener('click', () => hideRailTooltip());
  rail.addEventListener('scroll', () => hideRailTooltip(), true);
}

function renderDock(scan: Scan | null, todayCostUsd?: number | null, mcpCount?: number | null): void {
  const dock = document.getElementById('dock');
  if (!dock) return;

  const dirtyCount = scan ? countDirtyProjects(scan.projects) : 0;
  const gitLabel = scan ? (dirtyCount > 0 ? `git · ${plural(dirtyCount, 'alterado', 'alterados')}` : 'git · limpo') : 'git · lendo…';
  const gitLed = dirtyCount > 0 ? 'w' : 'ok';
  const costLabel =
    todayCostUsd != null
      ? `hoje US$ ${todayCostUsd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : 'hoje US$ 0,00';
  const mcpLabel = mcpCount != null ? `MCPs: ${mcpCount}` : 'MCPs: Fase 2';

  const delegateBtn = h(
    'button',
    {
      type: 'button',
      class: 'pill add',
      id: 'dock-delegate',
      disabled: true,
      'aria-disabled': 'true',
      title: 'Delegação via ACP chega na Fase 2',
    },
    '+ Delegar',
  );
  const delegateWrap = h(
    'span',
    {
      class: 'dock-tip-wrap',
      tabindex: 0,
      role: 'group',
      title: 'Delegação via ACP chega na Fase 2',
      'data-tip': 'Delegação via ACP chega na Fase 2',
      'aria-label': 'Delegar para agente: delegação via ACP chega na Fase 2',
    },
    delegateBtn,
  );
  delegateWrap.addEventListener('click', () => {
    showToast('Delegação via ACP chega na Fase 2');
  });

  dock.replaceChildren(
    h('span', { class: 'lbl' }, 'Agentes'),
    h('span', { class: 'none' }, 'Nenhum agente rodando'),
    delegateWrap,
    h(
      'div',
      { class: 'r' },
      h('span', {}, costLabel),
      h('span', {}, h('i', { class: `led ${gitLed}`, 'aria-hidden': 'true' }), `${gitLabel} · ${mcpLabel}`),
    ),
  );
}

export function renderActivityPopover(
  scan: Scan | null,
  filter: 'voce' | 'tudo',
  now: number,
  onSelect: (route: Route) => void,
): void {
  const dot = document.getElementById('act-dot');
  const list = document.getElementById('act-list');
  const filterButtons = document.querySelectorAll<HTMLButtonElement>('#act-filter button');
  for (const btn of filterButtons) {
    btn.setAttribute('aria-pressed', String(btn.dataset.af === filter));
  }

  const awaiting = scan?.awaiting ?? [];
  if (dot) dot.hidden = awaiting.length === 0;
  if (!list) return;

  const items: HTMLElement[] = [];

  const addAwaitingRow = (item: AwaitingItem) => {
    const when = item.deliveredAt ? ago(item.deliveredAt, now) : 'sem data';
    const checks = item.humanChecks ? plural(item.humanChecks, 'item para conferir', 'itens para conferir') : 'entrega aguardando você';
    const li = h(
      'li',
      { tabindex: 0, role: 'button' },
      h('i', { class: 'led e', 'aria-hidden': 'true' }),
      h(
        'div',
        {},
        h('b', {}, `${item.plan}/${item.phase}${item.title ? ` · ${item.title}` : ''}`),
        h('small', {}, `${item.project} · ${checks}`),
      ),
      h('span', { class: 't' }, when),
    );
    const goToDelivery = () => onSelect({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
    li.addEventListener('click', goToDelivery);
    li.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        goToDelivery();
      }
    });
    items.push(li);
  };

  for (const item of awaiting) addAwaitingRow(item);

  if (filter === 'tudo' && scan) {
    const addNextRow = (item: NextItem) => {
      const li = h(
        'li',
        { tabindex: 0, role: 'button' },
        h('i', { class: `led ${item.active ? 'a' : 'ok'}`, 'aria-hidden': 'true' }),
        h(
          'div',
          {},
          h('b', {}, `${item.plan}/${item.phase}${item.title ? ` · ${item.title}` : ''}`),
          h('small', {}, `${item.project} · ${item.active ? 'fase ativa' : 'próximo passo'}`),
        ),
        h('span', { class: 't' }, item.active ? 'ativa' : 'pronta'),
      );
      const goToNext = () => onSelect({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
      li.addEventListener('click', goToNext);
      li.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          goToNext();
        }
      });
      items.push(li);
    };

    for (const item of scan.next) {
      addNextRow(item);
    }
  }

  if (!items.length) {
    items.push(
      h(
        'li',
        { class: 'act-empty' },
        h('span', { class: 'muted' }, filter === 'voce' ? 'Nada aguardando sua conferência.' : 'Nenhuma atividade recente.'),
      ),
    );
  }

  list.replaceChildren(...items);
}
