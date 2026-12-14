import type { Scan, TaskRecord } from './api';
import { renderAwaiting } from './awaiting';
import { h, plural } from './dom';
import { createIcon } from './icons';
import { pickCurrentPlan, priorityOf } from './projects-model';
import { routeHash } from './router';
import { projectDotState } from './shell-model';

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

const STATUS_LABEL_SHORT: Record<string, string> = {
  ideia: 'ideia',
  pronto: 'a fazer',
  'em-andamento': 'em andamento',
  'aguardando-validacao': 'aguardando você',
  concluida: 'concluído',
  descartada: 'descartada',
};

export function renderAgoraView(
  host: HTMLElement,
  scan: Scan | null,
  tasks: TaskRecord[],
  onOpenTask: (task: TaskRecord) => void,
  onOpenReviewSequence?: () => void,
): void {
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const { day, time } = formatTodayMeta(nowDate);
  const awaitingCount = scan?.awaiting.length ?? 0;
  const projects = scan?.projects ?? [];
  const bdProjects = projects.filter((p) => p.kind === 'builderdev');
  const activeProjects = bdProjects
    .filter((p) => priorityOf(p) !== 'pausado' && priorityOf(p) !== 'arquivado')
    .sort((a, b) => {
      const rank = { foco: 0, ativo: 1, proximo: 2, pausado: 3, arquivado: 4 };
      return rank[priorityOf(a)] - rank[priorityOf(b)];
    });
  const pausedCount = bdProjects.length - activeProjects.length;
  const lateProjects = activeProjects.filter((p) => p.alerts.some((a) => a.code === 'plano-atrasado'));

  const awaitingTasks = tasks.filter((t) => t.status === 'aguardando-validacao').length;
  const totalAwaiting = awaitingCount + awaitingTasks;

  const headline = totalAwaiting
    ? plural(totalAwaiting, 'entrega para conferir', 'entregas para conferir')
    : 'Nenhuma entrega para conferir';

  const summaryParts: string[] = [];
  if (scan) {
    summaryParts.push(`${plural(bdProjects.length, 'projeto BuilderDev', 'projetos BuilderDev')} (${plural(projects.length, 'pasta monitorada', 'pastas monitoradas')})`);
    if (lateProjects.length) {
      summaryParts.push(`${plural(lateProjects.length, 'projeto atrasado', 'projetos atrasados')}: ${lateProjects.map((p) => p.name).join(', ')}`);
    } else if (bdProjects.length) {
      summaryParts.push('os projetos ativos seguem no ritmo');
    }
  }
  const summary = scan ? `${summaryParts.join(' · ')}.` : 'Lendo repositórios e planos locais…';

  const brief = h(
    'div',
    { class: 'brief' },
    h('div', {}, h('p', {}, greetingLabel(nowDate)), h('h1', {}, headline), h('p', {}, summary)),
    h('div', { class: 'today' }, day, h('br'), h('span', { class: 'mono' }, time)),
  );

  const waiting = tasks.filter((task) => task.status === 'aguardando-validacao')
    .sort((a, b) => (a.updated || a.created).localeCompare(b.updated || b.created));
  const actionable = tasks.filter((task) => task.status === 'em-andamento' || task.status === 'pronto')
    .sort((a, b) => Number(b.status === 'em-andamento') - Number(a.status === 'em-andamento'));
  const agentTasks = actionable.filter((task) => task.owner === 'agente');
  const humanTasks = actionable.filter((task) => task.owner === 'humano');
  const ideas = tasks.filter((task) => task.status === 'ideia').length;
  const blocked = activeProjects.flatMap((project) => (project.builderdev?.plans ?? []).flatMap((plan) =>
    plan.phases.filter((phase) => phase.status === 'bloqueada').map((phase) => ({ project, plan, phase })),
  ));

  const renderTaskItem = (t: TaskRecord) => {
    const isWaiting = t.status === 'aguardando-validacao';
    const button = h(
      'button',
      { class: `agora-row${isWaiting ? ' is-waiting' : ''}`, type: 'button' },
      h('i', { class: `pdot${isWaiting ? ' e' : t.owner === 'agente' ? ' a' : ''}`, 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'agora-row-main' },
        h('b', { class: 'ell' }, t.title),
        h('small', { class: 'muted' }, `${t.project} · ${STATUS_LABEL_SHORT[t.status] ?? t.status}`),
      ),
    );
    button.addEventListener('click', () => onOpenTask(t));
    return button;
  };

  const reviewQueueBtn =
    totalAwaiting > 0 && onOpenReviewSequence
      ? (() => {
          const btn = h('button', { type: 'button', class: 'link' }, 'Abrir fila ', h('span', { class: 'kbd' }, 'R'));
          btn.addEventListener('click', () => onOpenReviewSequence());
          return btn;
        })()
      : null;

  const decisions = totalAwaiting ? h('section', { class: 'card agora-col agora-decisions' },
    h('div', { class: 'col-h' }, h('h2', {}, 'Decisões pendentes'), reviewQueueBtn),
    h('div', { class: 'agora-list' },
      awaitingCount ? h('div', { class: 'agora-awaiting' }, ...renderAwaiting(scan!.awaiting.slice(0, 3), nowMs)) : null,
      ...waiting.slice(0, 3).map(renderTaskItem),
    ),
  ) : null;
  const blocks = blocked.length ? h('section', { class: 'card agora-col agora-decisions' },
    h('div', { class: 'col-h' }, h('h2', {}, 'Fases bloqueadas'), h('span', { class: 'n' }, String(blocked.length))),
    h('div', { class: 'agora-list' }, ...blocked.slice(0, 3).map(({ project, plan, phase }) =>
      h('a', { class: 'agora-row', href: routeHash({ view: 'plan', name: project.name, plan: plan.id, phase: phase.id }) },
        h('span', { class: 'agora-row-main' }, h('b', {}, phase.title),
          h('small', {}, `${project.name} · aguarda ${phase.blockedBy.join(', ')}`))),
    )),
  ) : null;

  const taskSection = (label: string, rows: TaskRecord[], link: string, empty: string, note?: string) => h(
    'section',
    { class: 'card agora-col', 'aria-label': label },
    h('div', { class: 'col-h' }, h('h2', {}, label), h('span', { class: 'n' }, String(rows.length))),
    h('div', { class: 'agora-list' },
      note ? h('p', { class: 'agora-note muted' }, note) : null,
      ...(rows.length ? rows.slice(0, 5).map(renderTaskItem) : [h('p', { class: 'empty' }, empty)])),
    h('div', { class: 'agora-foot' }, h('a', { class: 'link', href: link }, 'Ver todas →')),
  );
  const colAgents = taskSection('Com agentes', agentTasks, '#/quadro?side=tarefas&owner=agente',
    'Nenhuma tarefa a fazer ou em andamento.', 'Andamento registrado no quadro · status ao vivo indisponível.');
  const colYou = taskSection('Seu próximo trabalho', humanTasks, '#/quadro?side=tarefas&owner=humano',
    'Nenhuma tarefa a fazer ou em andamento.');

  const shownProjects = activeProjects.length ? [...lateProjects, ...activeProjects.filter((project) => !lateProjects.includes(project))].slice(0, 6) : projects.slice(0, 6);
  const colProjects = h(
    'section',
    { class: 'card agora-col', 'aria-label': 'Projetos' },
    h(
      'div',
      { class: 'col-h' },
      h('span', { class: 'av', 'aria-hidden': 'true' }, createIcon('carteira')),
      h('h2', {}, 'Projetos'),
      h('span', { class: 'n' }, String(activeProjects.length || projects.length)),
    ),
    h(
      'div',
      { class: 'agora-list' },
      ...(shownProjects.length
        ? shownProjects.map((p) => {
            const plan = pickCurrentPlan(p);
            const dot = projectDotState(p);
            const prio = priorityOf(p);
            const projectHref = routeHash({ view: 'project', name: p.name });
            const phases = plan
              ? h(
                  'span',
                  { class: 'track', 'aria-hidden': 'true' },
                  ...plan.phases.map((ph) =>
                    h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] }),
                  ),
                )
              : null;
            const firstAlert = p.alerts[0];
            return h(
              'div',
              { class: 'agora-proj-item' },
              h(
                'div',
                { class: 'agora-proj-top' },
                h('i', { class: `pdot${dot ? ` ${dot}` : ''}`, 'aria-hidden': 'true' }),
                h('a', { href: projectHref, class: 'agora-proj-name' }, p.name),
                p.kind === 'builderdev' ? h('span', { class: `prio-pill ${prio}` }, prio) : null,
                plan
                  ? h(
                      'a',
                      { class: 'agora-project-plan mono', href: routeHash({ view: 'plan', name: p.name, plan: plan.id, phase: null }) },
                      `${plan.done}/${plan.total}`,
                    )
                  : null,
              ),
              phases,
              firstAlert
                ? h('a', { class: 'agora-project-signal', href: projectHref, title: firstAlert.message }, firstAlert.message.length > 64 ? `${firstAlert.message.slice(0, 61).trimEnd()}…` : firstAlert.message)
                : null,
            );
          })
        : [h('p', { class: 'empty' }, 'Nenhum projeto encontrado.')]),
    ),
    h(
      'div',
      { class: 'agora-foot' },
      h('span', { class: 'muted' }, pausedCount ? plural(pausedCount, 'pausado', 'pausados') : `${projects.length} pastas`),
      h(
        'div',
        { class: 'agora-foot-links' },
        h('a', { class: 'link', href: '#/quadro?side=projetos' }, 'Planejar →'),
        h('a', { class: 'link', href: routeHash({ view: 'carteira' }) }, 'Carteira →'),
      ),
    ),
  );

  const columns = h('div', { class: 'agora-columns' }, colAgents, colYou, colProjects);
  host.replaceChildren(brief);
  if (decisions) host.append(decisions);
  if (blocks) host.append(blocks);
  host.append(columns);
  if (ideas) host.append(h('p', { class: 'agora-ideas' },
    plural(ideas, 'ideia para triagem', 'ideias para triagem'), ' · ',
    h('a', { class: 'link', href: '#/quadro?side=tarefas&owner=todos&qmode=raias' }, 'Abrir quadro')));

}
