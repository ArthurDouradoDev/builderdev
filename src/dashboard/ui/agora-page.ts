import type { Scan, TaskRecord } from './api';
import { renderAwaiting } from './awaiting';
import { h, plural } from './dom';
import { createIcon } from './icons';
import { pickCurrentPlan } from './projects-model';
import { routeHash } from './router';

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

export function renderAgoraView(host: HTMLElement, scan: Scan | null, tasks: TaskRecord[], onOpenTask: (task: TaskRecord) => void): void {

  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const { day, time } = formatTodayMeta(nowDate);
  const awaitingCount = scan?.awaiting.length ?? 0;
  const projects = scan?.projects ?? [];
  const awaitingTasks = tasks.filter(t => t.status === 'aguardando-validacao').length;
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

  const agentTasks = tasks.filter(t => t.owner === 'agente' && !['concluida', 'descartada'].includes(t.status));
  const humanTasks = tasks.filter(t => (t.owner === 'humano' || t.status === 'aguardando-validacao') && !['concluida', 'descartada'].includes(t.status));
  const taskRows = (tasks: TaskRecord[]) => tasks.map(t => {
    const button = h('button', { class: 'link-button', type: 'button' }, `${t.project} · ${t.title} · ${t.status}`);
    button.addEventListener('click', () => onOpenTask(t));
    return h('li', {}, button);
  });
  const columns = h('div', { class: 'agora-columns' },
    h('section', { class: 'card' }, h('h2', {}, createIcon('user'), ` Para você · ${humanTasks.length + awaitingCount}`),
      scan ? h('div', {}, ...renderAwaiting(scan.awaiting, nowMs)) : null,
      humanTasks.length ? h('ul', {}, ...taskRows(humanTasks)) : h('p', {}, 'Nenhuma tarefa sua em aberto.')),
    h('section', { class: 'card' }, h('h2', {}, createIcon('bot'), ` Com agentes · ${agentTasks.length}`),
      h('p', {}, 'Tarefas atribuídas a agentes; execução ao vivo chega na Fase 2.'),
      agentTasks.length ? h('ul', {}, ...taskRows(agentTasks)) : h('p', {}, 'Nenhuma tarefa atribuída a agentes.')),
    h('section', { class: 'card' }, h('h2', {}, createIcon('carteira'), ` Projetos · ${projects.length}`),
      projects.length ? h('ul', {}, ...projects.map(p => {
        const plan = pickCurrentPlan(p);
        const projectHref = routeHash({ view: 'project', name: p.name });
        const phases = plan ? h('span', { class: 'track', 'aria-hidden': 'true' }, ...plan.phases.map(ph => h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] }))) : null;
        return h('li', {}, h('a', { href: projectHref }, p.name),
          plan ? h('a', { class: 'agora-project-plan', href: routeHash({ view: 'plan', name: p.name, plan: plan.id, phase: null }) }, ` · ${plan.done}/${plan.total} fases`, phases) : null,
          p.alerts.length ? h('a', { class: 'agora-project-signal', href: projectHref }, ` · ${p.alerts.map(a => a.message).join(' · ')}`) : null);
      })) : h('p', {}, 'Nenhum projeto encontrado.')),
  );
  host.replaceChildren(brief, columns);
}

