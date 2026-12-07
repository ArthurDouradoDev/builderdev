import type { Task } from '../../tasks/schema';
import type { ThemeMode, UserConfig } from '../../user-config';
import type { Project, Scan } from '../scan';
import { type Route, VIEW_NAME } from './router';

/** Tarefa serializada pelas rotas `/api/tasks` e `/api/projects/<p>/tasks`. */
export type TaskRecord = Omit<Task, 'path'> & {
  project: string;
  path?: string;
};

export type ConfigSection = 'geral' | 'runners' | 'atalhos' | 'mcp' | 'fluxo';

export const CONFIG_SECTIONS: readonly ConfigSection[] = ['geral', 'runners', 'atalhos', 'mcp', 'fluxo'];
const VALID_SECTIONS = new Set<string>(CONFIG_SECTIONS);

export interface CrumbSegment {
  label: string;
  route?: Route;
  mono?: boolean;
  current?: boolean;
}

export interface PaletteEntry {
  id: string;
  group: string;
  label: string;
  sub?: string;
  keywords?: string;
  run: () => void;
}

export interface PaletteDataContext {
  scan: Scan | null;
  tasks?: TaskRecord[];
  rootDir: string;
  theme: ThemeMode;
  railCollapsed: boolean;
  isDesktop: boolean;
  onNavigate: (route: Route) => void;
  onOpenCapture: () => void;
  onOpenTask?: (task: TaskRecord) => void;
  onToggleRail: () => void;
  onCycleTheme: () => void;
  onRefresh: () => void;
  onOpenRootExplorer?: () => void;
}

export const foldText = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Resolve o tema efetivo (`light` ou `dark`) dado o modo escolhido e a preferência do sistema. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): 'light' | 'dark' {
  if (mode === 'auto') return systemDark ? 'dark' : 'light';
  return mode;
}

/** Último segmento de caminho para exibir no workspace da barra lateral. */
export function workspaceSubtitle(rootDir: string): string {
  const clean = rootDir.replace(/[\\/]+$/, '');
  const parts = clean.split(/[\\/]/).filter(Boolean);
  const base = parts[parts.length - 1];
  return base ? `${base} · local` : 'Projetos · local';
}

/** Estado visual do ponto do projeto: espera humano (`e`), fase ativa (`a`), risco (`r`) ou neutro (`''`). */
export function projectDotState(p: Project): 'e' | 'a' | 'r' | '' {
  if ((p.builderdev?.awaiting.length ?? 0) > 0) return 'e';
  if (p.builderdev?.active?.status === 'ativa') return 'a';
  if (p.error || p.alerts.some((a) => a.severity === 'atencao' && a.code !== 'parado')) return 'r';
  return '';
}

/** Iniciais de 2 letras para o botão do projeto no trilho de 64 px. */
export function projectInitials(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, '');
  if (!letters) return 'PR';
  return letters.slice(0, 2).replace(/^./, (c) => c.toUpperCase());
}

/** Separa os projetos da barra lateral em ativos/principais e pausados (`parado`). */
export function partitionSidebarProjects(projects: Project[]): { primary: Project[]; paused: Project[] } {
  const bd = projects.filter((p) => p.kind === 'builderdev');
  const isIdle = (p: Project) => p.alerts.some((a) => a.code === 'parado');
  if (bd.length > 0) {
    return {
      primary: bd.filter((p) => !isIdle(p)),
      paused: bd.filter(isIdle),
    };
  }
  const gitRepos = projects.filter((p) => p.kind === 'git');
  return {
    primary: gitRepos.filter((p) => !isIdle(p)),
    paused: gitRepos.filter(isIdle),
  };
}

/** Quantos projetos possuem modificações ou arquivos novos sem commit. */
export function countDirtyProjects(projects: Project[]): number {
  return projects.filter((p) => p.git && p.git.changes.modified + p.git.changes.untracked > 0).length;
}

/** Segmentos dinâmicos do breadcrumb da barra superior. */
export function buildBreadcrumbs(route: Route): CrumbSegment[] {
  if (route.view === 'project') {
    return [
      { label: 'Carteira', route: { view: 'carteira' } },
      { label: route.name, current: true },
    ];
  }
  if (route.view === 'plan') {
    return [
      { label: 'Carteira', route: { view: 'carteira' } },
      { label: route.name, route: { view: 'project', name: route.name } },
      { label: route.plan, mono: true, current: true },
    ];
  }
  return [{ label: VIEW_NAME[route.view], current: true }];
}

/** Decide se o modal de primeira abertura deve ser exibido. */
export function shouldShowOnboarding(config: UserConfig | null, search: string): boolean {
  const qs = new URLSearchParams(search);
  if (qs.get('onboarding') === '1') return true;
  return config !== null && config.onboardingDone === false;
}

/** Normaliza a seção de Configurações para um valor válido. */
export function normalizeConfigSection(section?: string): ConfigSection {
  return section && VALID_SECTIONS.has(section) ? (section as ConfigSection) : 'geral';
}

/** Gera os itens pesquisáveis da paleta a partir das telas, ações, projetos e planos reais. */
export function buildPaletteEntries(ctx: PaletteDataContext): PaletteEntry[] {
  const entries: PaletteEntry[] = [
    {
      id: 'act-capture',
      group: 'Ações rápidas',
      label: 'Nova tarefa ou ideia (N)',
      sub: 'N',
      run: () => ctx.onOpenCapture(),
    },
    {
      id: 'act-theme',
      group: 'Ações rápidas',
      label: 'Alternar tema (Claro / Escuro / Sistema)',
      sub: ctx.theme === 'light' ? 'claro' : ctx.theme === 'dark' ? 'escuro' : 'sistema',
      keywords: 'tema claro escuro system dark light',
      run: () => ctx.onCycleTheme(),
    },
    {
      id: 'act-rail',
      group: 'Ações rápidas',
      label: ctx.railCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral',
      sub: '[',
      keywords: 'menu barra lateral trilho recolher expandir',
      run: () => ctx.onToggleRail(),
    },
    {
      id: 'act-refresh',
      group: 'Ações rápidas',
      label: 'Atualizar leitura de projetos',
      keywords: 'recarregar scan refresh',
      run: () => ctx.onRefresh(),
    },
  ];

  if (ctx.isDesktop && ctx.rootDir && ctx.onOpenRootExplorer) {
    const openExplorer = ctx.onOpenRootExplorer;
    entries.push({
      id: 'act-explorer',
      group: 'Ações rápidas',
      label: 'Abrir pasta raiz no Explorer',
      sub: ctx.rootDir,
      keywords: 'pasta raiz explorer abrir',
      run: () => openExplorer(),
    });
  }

  entries.push(
    { id: 'view-agora', group: 'Telas', label: 'Ir para Agora', sub: 'G A', run: () => ctx.onNavigate({ view: 'agora' }) },
    { id: 'view-quadro', group: 'Telas', label: 'Ir para Quadro · Tarefas', sub: 'G Q', keywords: 'kanban eisenhower lista tarefas', run: () => ctx.onNavigate({ view: 'quadro' }) },
    {
      id: 'view-quadro-projetos',
      group: 'Telas',
      label: 'Planejar projetos (Portfólio · Linha do tempo · Revisão)',
      sub: 'Quadro',
      keywords: 'planejamento projetos portfolio wip apetite revisao linha do tempo',
      run: () => {
        if (typeof location !== 'undefined') location.hash = '#/quadro?side=projetos';
        else ctx.onNavigate({ view: 'quadro' });
      },
    },
    { id: 'view-carteira', group: 'Telas', label: 'Ir para Carteira', sub: 'G C', run: () => ctx.onNavigate({ view: 'carteira' }) },
    { id: 'view-plano', group: 'Telas', label: 'Ir para Planos', sub: 'G P', run: () => ctx.onNavigate({ view: 'plano' }) },
    { id: 'view-agentes', group: 'Telas', label: 'Ir para Agentes', sub: 'G E', run: () => ctx.onNavigate({ view: 'agentes' }) },
    { id: 'view-capacidades', group: 'Telas', label: 'Ir para Capacidades', sub: 'G S', run: () => ctx.onNavigate({ view: 'capacidades' }) },
    { id: 'view-memoria', group: 'Telas', label: 'Ir para Memória e erros', run: () => ctx.onNavigate({ view: 'memoria' }) },
    { id: 'view-config', group: 'Telas', label: 'Ir para Configurações', keywords: 'config tema pasta wip', run: () => ctx.onNavigate({ view: 'config' }) },
  );

  for (const p of ctx.scan?.projects ?? []) {
    const planTag = p.builderdev?.currentPlan ? ` · ${p.builderdev.currentPlan}` : '';
    entries.push({
      id: `proj-${p.name}`,
      group: 'Projetos',
      label: `${p.name}${planTag}`,
      sub: p.kind,
      keywords: `${p.name} ${p.kind} ${p.git?.branch ?? ''}`,
      run: () => ctx.onNavigate({ view: 'project', name: p.name }),
    });
  }

  for (const p of ctx.scan?.projects ?? []) {
    for (const plan of p.builderdev?.plans ?? []) {
      entries.push({
        id: `plan-${p.name}-${plan.id}`,
        group: 'Planos',
        label: `${p.name} / ${plan.id}${plan.title ? ` · ${plan.title}` : ''}`,
        sub: `${plan.done}/${plan.total}`,
        keywords: `${p.name} ${plan.id} ${plan.title}`,
        run: () => ctx.onNavigate({ view: 'plan', name: p.name, plan: plan.id, phase: null }),
      });
    }
  }

  for (const t of ctx.tasks ?? []) {
    if (t.status === 'descartada') continue;
    entries.push({
      id: `task-${t.project}-${t.id}`,
      group: 'Tarefas',
      label: t.title,
      sub: `${t.project} · ${t.status}`,
      keywords: `${t.id} ${t.project} ${t.skills.join(' ')} ${t.tags.join(' ')}`,
      run: () => {
        if (ctx.onOpenTask) ctx.onOpenTask(t);
        else ctx.onNavigate({ view: 'quadro' });
      },
    });
  }

  return entries;
}

/** Filtra as entradas da paleta por termo (insensível a maiúsculas e acentos). */
export function filterPaletteEntries(entries: PaletteEntry[], query: string, limit = 14): PaletteEntry[] {
  const term = foldText(query.trim());
  if (!term) return entries.slice(0, limit);
  return entries
    .filter((entry) => {
      const hay = foldText(`${entry.group} ${entry.label} ${entry.sub ?? ''} ${entry.keywords ?? ''}`);
      return hay.includes(term);
    })
    .slice(0, limit);
}
