import { type Project, type Scan, type TaskRecord, type UserConfig, desktopBridge } from './api';
import { formatDate, h, plural } from './dom';
import { showToast } from './overlays';
import { DEFAULT_WIP_LIMIT, pickCurrentPlan, priorityOf } from './projects-model';
import { openProjectCardMenu } from './quadro-projects';
import { type Route, routeHash } from './router';

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
let query = '';
type InventoryFilter = 'todos' | 'foco' | 'aguardando' | 'executando' | 'pausados';
let filter: InventoryFilter = 'todos';

export function renderCarteiraView(host: HTMLElement, scan: Scan | null, tasks: TaskRecord[], config: UserConfig | null, root: string, onRefresh: () => Promise<void>, onNavigate: (route: Route) => void): void {

  const bdCount = scan ? scan.projects.filter((p) => p.kind === 'builderdev').length : 0;
  const gitCount = scan ? scan.projects.filter((p) => p.kind === 'git').length : 0;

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

  const search = h('input', { id: 'cart-q', type: 'search', placeholder: 'Buscar por projeto ou plano', 'aria-label': 'Buscar projeto ou plano', value: query });
  const result = h('div', { class: 'inventory' });
  const filters = h('div', { class: 'inventory-filters', role: 'group', 'aria-label': 'Filtrar projetos' });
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
    const bd = projects.filter(p => p.kind === 'builderdev');
    const belongs = (p: Project, f: InventoryFilter) => {
      if (f === 'todos') return true;
      if (f === 'foco') return priorityOf(p) === 'foco';
      if (f === 'pausados') return priorityOf(p) === 'pausado';
      const own = tasks.filter(t => t.project === p.name);
      if (f === 'aguardando') return !!p.builderdev?.awaiting.length || own.some(t => t.status === 'aguardando-validacao');
      return p.builderdev?.active?.status === 'ativa' || own.some(t => t.status === 'em-andamento');
    };
    filters.replaceChildren(...([['todos', 'Todos'], ['foco', 'Foco'], ['aguardando', 'Aguardando'], ['executando', 'Executando'], ['pausados', 'Pausados']] as const).map(([id, label]) => {
      const button = h('button', { type: 'button', 'aria-pressed': String(filter === id), title: id === 'executando' ? 'Estado registrado em fases ou tarefas; não indica execução ao vivo' : '' }, `${label} ${bd.filter(p => belongs(p, id)).length}`);
      button.addEventListener('click', () => { filter = id; draw(); }); return button;
    }));
    const rows = bd.filter(p => matches(p) && belongs(p, filter)).map(p => {
      const plan = pickCurrentPlan(p);
      const priority = h('button', { type: 'button', class: 'btn sec sm' }, priorityOf(p));
      priority.addEventListener('click', (event) => { event.stopPropagation(); openProjectCardMenu(priority, p, {
        host, projMode: 'port', search: '', reviewedProjects: new Set(), scan: scan, tasks: tasks,
        wipLimit: config?.wipLimit ?? DEFAULT_WIP_LIMIT, now: Date.now(), onSelectMode: () => {},
        onOpenProjectTasks: () => onNavigate({ view: 'quadro' }), onStateChange: () => {},
        onProjectsMutated: onRefresh, onNavigate,
      }); });
      const phases = h('span', { class: 'track', 'aria-label': plan ? `${plan.done} de ${plan.total} fases concluídas` : 'Sem plano' },
        ...(plan?.phases ?? []).map(ph => h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] })));
      const projectTasks = tasks.filter(t => t.project === p.name);
      const updated7d = projectTasks.filter(t => { const at = Date.parse(t.updated ?? t.created); return Number.isFinite(at) && at <= Date.now() && at >= Date.now() - 7 * 86400000; }).length;
      return h('tr', {}, h('td', {}, h('a', { href: routeHash({ view: 'project', name: p.name }) }, p.name)), h('td', {}, priority),
        h('td', {}, plan ? h('a', { href: routeHash({ view: 'plan', name: p.name, plan: plan.id, phase: null }) }, plan.title || plan.id) : 'Sem plano', phases),
        h('td', {}, plural(p.git?.commitsLast7Days ?? 0, 'commit', 'commits'), h('br'), plural(updated7d, 'tarefa atualizada', 'tarefas atualizadas'), ` · ${plural(projectTasks.length, 'tarefa', 'tarefas')} no total`), h('td', {}, plan?.forecast ? formatDate(plan.forecast) : 'Sem previsão'),
        h('td', {}, ...(p.alerts.length ? p.alerts.map(a => {
          const tone = ['plano-atrasado', 'verify-falhou', 'plano-invalido', 'erro-repetido'].includes(a.code) ? 'risk' : a.severity === 'atencao' ? 'warn' : 'info';
          return h('span', { class: `inventory-signal inventory-signal--${tone}`, title: a.code }, a.message);
        }) : ['Sem sinais'])),
        h('td', {}, openAction('Explorer', p, 'showInExplorer'), openAction('Editor', p, 'openInEditor'), openAction('Terminal', p, 'openInTerminal')));
    });
    const table = h('table', { class: 'inventory-table' }, h('thead', {}, h('tr', {}, ...['Projeto', 'Prioridade', 'Plano', 'Uso 7d', 'Previsão', 'Sinais', 'Abrir'].map(x => h('th', { scope: 'col' }, x)))), h('tbody', {}, ...rows));
    const other = (kind: 'git' | 'sem-git', label: string) => {
      const list = projects.filter(p => p.kind === kind && matches(p));
      return h('details', {}, h('summary', {}, `${label} · ${list.length}`), list.length ? h('ul', {}, ...list.map(p => h('li', {}, p.name, ' ', openAction('Explorer', p, 'showInExplorer'), openAction('Editor', p, 'openInEditor'), openAction('Terminal', p, 'openInTerminal')))) : h('p', {}, 'Nenhuma pasta encontrada.'));
    };
    result.replaceChildren(rows.length ? table : h('p', { class: 'empty' }, scan ? 'Nenhum projeto BuilderDev encontrado.' : 'Carregando projetos…'), other('git', 'Só git'), other('sem-git', 'Sem git'));
  };
  search.addEventListener('input', () => { query = search.value; draw(); });
  draw();
  host.replaceChildren(head, h('div', { class: 'inventory-toolbar' }, filters, search), result);
}

