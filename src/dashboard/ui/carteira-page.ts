import { type Project, type Scan, type TaskRecord, type UserConfig, desktopBridge } from './api';
import { formatDate, h, plural } from './dom';
import { showToast } from './overlays';
import { DEFAULT_WIP_LIMIT, pickCurrentPlan, priorityOf } from './projects-model';
import { openProjectCardMenu } from './quadro-projects';
import { type Route, routeHash } from './router';
import { projectDotState } from './shell-model';

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
let query = '';
type InventoryFilter = 'todos' | 'foco' | 'aguardando' | 'executando' | 'pausados';
let filter: InventoryFilter = 'todos';

/** Resume alertas verbosos (ex.: lista de 10 fases) para caber em um chip compacto; o texto completo vai no `title`. */
function shortSignalText(code: string, message: string): string {
  if (code === 'aguardando-validacao' || message.includes('aguardando validação:')) {
    const colon = message.indexOf(':');
    if (colon > 0) return message.slice(0, colon);
  }
  if (message.length > 44) return `${message.slice(0, 41).trimEnd()}…`;
  return message;
}

export function renderCarteiraView(
  host: HTMLElement,
  scan: Scan | null,
  tasks: TaskRecord[],
  config: UserConfig | null,
  root: string,
  onRefresh: () => Promise<void>,
  onNavigate: (route: Route) => void,
): void {
  const bdCount = scan ? scan.projects.filter((p) => p.kind === 'builderdev').length : 0;
  const gitCount = scan ? scan.projects.filter((p) => p.kind === 'git').length : 0;

  const planProjBtn = h(
    'button',
    { type: 'button', class: 'btn sec sm', title: 'Abrir Portfólio, Linha do tempo e Revisão de projetos' },
    'Planejar projetos →',
  );
  planProjBtn.addEventListener('click', () => {
    location.hash = '#/quadro?side=projetos';
  });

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
    h('div', { class: 'actions' }, planProjBtn),
  );

  const search = h('input', {
    id: 'cart-q',
    type: 'search',
    placeholder: 'Buscar projetos ou planos',
    'aria-label': 'Buscar projeto ou plano',
    value: query,
  });
  const result = h('div', { class: 'inventory-body' });
  const filters = h('div', { class: 'inventory-filters', role: 'group', 'aria-label': 'Filtrar projetos' });
  const bridge = desktopBridge();

  const openAction = (
    label: string,
    shortLabel: string,
    p: Project,
    action: 'showInExplorer' | 'openInEditor' | 'openInTerminal',
  ) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'btn ghost sm',
        title: bridge ? label : 'Disponível no aplicativo desktop',
        'aria-label': `${label} (${p.name})`,
        disabled: !bridge,
      },
      shortLabel,
    );
    button.addEventListener('click', () => {
      if (bridge) {
        void bridge[action](p.path).then((r) => {
          if (!r.ok) showToast(r.error || 'Não foi possível abrir');
        });
      }
    });
    return button;
  };

  const draw = () => {
    const term = fold(search.value.trim());
    const projects = scan?.projects ?? [];
    const matches = (p: Project) =>
      !term || fold(`${p.name} ${(p.builderdev?.plans ?? []).map((x) => `${x.id} ${x.title}`).join(' ')}`).includes(term);
    const bd = projects.filter((p) => p.kind === 'builderdev');
    const belongs = (p: Project, f: InventoryFilter) => {
      if (f === 'todos') return true;
      if (f === 'foco') return priorityOf(p) === 'foco';
      if (f === 'pausados') return priorityOf(p) === 'pausado';
      const own = tasks.filter((t) => t.project === p.name);
      if (f === 'aguardando') return !!p.builderdev?.awaiting.length || own.some((t) => t.status === 'aguardando-validacao');
      return p.builderdev?.active?.status === 'ativa' || own.some((t) => t.status === 'em-andamento');
    };

    filters.replaceChildren(
      ...(
        [
          ['todos', 'Todos'],
          ['foco', 'Foco'],
          ['aguardando', 'Aguardando'],
          ['executando', 'Executando'],
          ['pausados', 'Pausados'],
        ] as const
      ).map(([id, label]) => {
        const button = h(
          'button',
          {
            type: 'button',
            'aria-pressed': String(filter === id),
            title: id === 'executando' ? 'Estado registrado em fases ou tarefas; não indica execução ao vivo' : '',
          },
          `${label} ${bd.filter((p) => belongs(p, id)).length}`,
        );
        button.addEventListener('click', () => {
          filter = id;
          draw();
        });
        return button;
      }),
    );

    const rows = bd
      .filter((p) => matches(p) && belongs(p, filter))
      .map((p) => {
        const plan = pickCurrentPlan(p);
        const prio = priorityOf(p);
        const dot = projectDotState(p);
        const priority = h(
          'button',
          { type: 'button', class: `prio-pill ${prio}`, title: 'Clique para alterar prioridade ou planejar projeto' },
          prio,
        );
        priority.addEventListener('click', (event) => {
          event.stopPropagation();
          openProjectCardMenu(priority, p, {
            host,
            projMode: 'port',
            search: '',
            reviewedProjects: new Set(),
            scan,
            tasks,
            wipLimit: config?.wipLimit ?? DEFAULT_WIP_LIMIT,
            now: Date.now(),
            onSelectMode: () => {},
            onOpenProjectTasks: (name) => {
              location.hash = `#/quadro?proj=${encodeURIComponent(name)}`;
            },
            onStateChange: () => {},
            onProjectsMutated: onRefresh,
            onNavigate,
          });
        });

        const phases = h(
          'span',
          { class: 'track', 'aria-label': plan ? `${plan.done} de ${plan.total} fases concluídas` : 'Sem plano' },
          ...(plan?.phases ?? []).map((ph) =>
            h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] }),
          ),
        );

        const projectTasks = tasks.filter((t) => t.project === p.name);
        const updated7d = projectTasks.filter((t) => {
          const at = Date.parse(t.updated ?? t.created);
          return Number.isFinite(at) && at <= Date.now() && at >= Date.now() - 7 * 86400000;
        }).length;

        const signalsWrap = h(
          'div',
          { class: 'inventory-signals' },
          ...(p.alerts.length
            ? p.alerts.map((a) => {
                const tone = ['plano-atrasado', 'verify-falhou', 'plano-invalido', 'erro-repetido'].includes(a.code)
                  ? 'risk'
                  : a.severity === 'atencao'
                    ? 'warn'
                    : 'info';
                return h(
                  'span',
                  { class: `inventory-signal inventory-signal--${tone}`, title: a.message },
                  shortSignalText(a.code, a.message),
                );
              })
            : [h('span', { class: 'muted' }, 'Sem sinais')]),
        );

        const actionsWrap = h(
          'div',
          { class: 'inventory-actions' },
          openAction('Explorer', 'Explorer', p, 'showInExplorer'),
          openAction('Editor', 'Editor', p, 'openInEditor'),
          openAction('Terminal', 'Terminal', p, 'openInTerminal'),
        );

        return h(
          'tr',
          {},
          h(
            'td',
            { class: 'col-nowrap' },
            h(
              'div',
              { class: 'cart-proj-cell' },
              h('i', { class: `pdot${dot ? ` ${dot}` : ''}`, 'aria-hidden': 'true' }),
              h(
                'div',
                {},
                h('a', { href: routeHash({ view: 'project', name: p.name }), class: 'cart-proj-name' }, p.name),
                p.git?.branch ? h('small', { class: 'mono muted cart-proj-branch' }, p.git.branch) : null,
              ),
            ),
          ),
          h('td', { class: 'col-nowrap' }, priority),
          h(
            'td',
            { class: 'col-plan' },
            plan
              ? h('a', { href: routeHash({ view: 'plan', name: p.name, plan: plan.id, phase: null }) }, plan.title || plan.id)
              : h('span', { class: 'muted' }, 'Sem plano'),
            plan ? phases : null,
          ),
          h(
            'td',
            { class: 'col-nowrap' },
            h('div', { class: 'mono' }, plural(p.git?.commitsLast7Days ?? 0, 'commit', 'commits')),
            h('small', { class: 'muted' }, `${plural(updated7d, 'att.', 'att.')} · ${plural(projectTasks.length, 'tarefa', 'tarefas')}`),
          ),
          h(
            'td',
            { class: 'col-nowrap' },
            plan?.forecast ? h('span', { class: 'readout' }, formatDate(plan.forecast)) : h('span', { class: 'muted' }, 'Sem previsão'),
          ),
          h('td', { class: 'col-signals' }, signalsWrap),
          h('td', { class: 'col-nowrap' }, actionsWrap),
        );
      });

    const table = h(
      'table',
      { class: 'inventory-table' },
      h(
        'thead',
        {},
        h('tr', {}, ...['Projeto', 'Prioridade', 'Plano', 'Uso 7d', 'Previsão', 'Sinais', 'Abrir'].map((x) => h('th', { scope: 'col' }, x))),
      ),
      h('tbody', {}, ...rows),
    );

    const other = (kind: 'git' | 'sem-git', label: string) => {
      const list = projects.filter((p) => p.kind === kind && matches(p));
      return h(
        'details',
        {},
        h('summary', {}, `${label} · ${list.length}`),
        list.length
          ? h(
              'ul',
              { class: 'inventory-other-list' },
              ...list.map((p) =>
                h(
                  'li',
                  {},
                  h('span', { class: 'mono' }, p.name),
                  h(
                    'span',
                    { class: 'inventory-actions' },
                    openAction('Explorer', 'Explorer', p, 'showInExplorer'),
                    openAction('Editor', 'Editor', p, 'openInEditor'),
                    openAction('Terminal', 'Terminal', p, 'openInTerminal'),
                  ),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'Nenhuma pasta encontrada.'),
      );
    };

    result.replaceChildren(
      rows.length ? table : h('p', { class: 'empty' }, scan ? 'Nenhum projeto BuilderDev encontrado.' : 'Carregando projetos…'),
      other('git', 'Só git'),
      other('sem-git', 'Sem git'),
    );
  };

  search.addEventListener('input', () => {
    query = search.value;
    draw();
  });
  draw();

  const card = h(
    'section',
    { class: 'inventory card' },
    h('div', { class: 'toolbar inventory-toolbar' }, filters, search),
    result,
  );
  host.replaceChildren(head, card);
}
