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
    ? `${greetingLabel(nowDate)} ${plural(totalAwaiting, 'entrega espera', 'entregas esperam')} você.`
    : `${greetingLabel(nowDate)} Nada espera você agora.`;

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
    h('div', {}, h('h1', {}, headline), h('p', {}, summary)),
    h('div', { class: 'today' }, day, h('br'), h('span', { class: 'mono' }, time)),
  );

  const agentTasks = tasks.filter((t) => t.owner === 'agente' && !['concluida', 'descartada'].includes(t.status));
  const humanTasks = tasks.filter(
    (t) => (t.owner === 'humano' || t.status === 'aguardando-validacao') && !['concluida', 'descartada'].includes(t.status),
  );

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

  const colYou = h(
    'section',
    { class: 'card agora-col', 'aria-label': 'Para você' },
    h(
      'div',
      { class: 'col-h' },
      h('span', { class: 'av e', 'aria-hidden': 'true' }, createIcon('user')),
      h('h2', {}, 'Para você'),
      h('span', { class: 'n' }, String(humanTasks.length + awaitingCount)),
      reviewQueueBtn ? h('span', { class: 'aside' }, reviewQueueBtn) : null,
    ),
    h(
      'div',
      { class: 'agora-list' },
      scan && scan.awaiting.length ? h('div', { class: 'agora-awaiting' }, ...renderAwaiting(scan.awaiting, nowMs)) : null,
      ...(humanTasks.length
        ? humanTasks.map(renderTaskItem)
        : !awaitingCount
          ? [h('p', { class: 'empty' }, 'Nada esperando você. Nenhuma tarefa sua em aberto.')]
          : []),
    ),
    h(
      'div',
      { class: 'agora-foot' },
      h('span', { class: 'muted' }, `${plural(humanTasks.length, 'tarefa aberta', 'tarefas abertas')}`),
      h('a', { class: 'link', href: routeHash({ view: 'quadro' }) }, 'Quadro →'),
    ),
  );

  const colAgents = h(
    'section',
    { class: 'card agora-col', 'aria-label': 'Com agentes' },
    h(
      'div',
      { class: 'col-h' },
      h('span', { class: 'av a', 'aria-hidden': 'true' }, createIcon('bot')),
      h('h2', {}, 'Com agentes'),
      h('span', { class: 'n' }, String(agentTasks.length)),
    ),
    h(
      'div',
      { class: 'agora-list' },
      h('p', { class: 'agora-note muted' }, 'Tarefas atribuídas a agentes; execução ao vivo via ACP chega na Fase 2.'),
      ...(agentTasks.length
        ? agentTasks.map(renderTaskItem)
        : [h('p', { class: 'empty' }, 'Nenhuma tarefa atribuída a agentes.')]),
    ),
    h(
      'div',
      { class: 'agora-foot' },
      h('span', { class: 'muted' }, 'Sessões e custos locais'),
      h('a', { class: 'link', href: routeHash({ view: 'agentes' }) }, 'Agentes →'),
    ),
  );

  const shownProjects = activeProjects.length ? activeProjects : projects.slice(0, 10);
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

  const columns = h('div', { class: 'agora-columns' }, colYou, colAgents, colProjects);
  host.replaceChildren(brief, columns);
}
