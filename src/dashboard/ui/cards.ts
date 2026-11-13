import { formatAge } from '../alerts';
import { DEADLINE_LABEL, PACE_MIN, deadlineText, formatPace, localDay, shortDate } from '../../plan/pace';
import type { Alert, BuilderdevInfo, Confidence, DeadlineStatus, PhaseStatus, PlanSummary, Priority, Project } from './api';
import { formatDate, h, plural } from './dom';
import { routeHash } from './router';

// Tudo que vem do projeto entra por textContent ou atributos; nunca por innerHTML.

/** Mesmos rótulos do `builderdev status` (STATUS_LABEL em src/plan/status.ts, que não entra no bundle do navegador). */
export const STATUS_LABEL: Record<PhaseStatus, string> = {
  concluida: 'concluída',
  ativa: 'ativa',
  entregue: 'entregue',
  bloqueada: 'bloqueada',
  pendente: 'pendente',
};

/** Forma exibida da prioridade (PRIORITY_LABEL em src/plan/status.ts). */
export const PRIORITY_LABEL: Record<Priority, string> = { alta: 'alta', media: 'média', baixa: 'baixa' };

/** Forma exibida da confiança da nota de retomada (CONFIDENCE_LABEL em src/plan/notes.ts, que lê arquivos). */
export const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: 'alta', media: 'média', baixa: 'baixa' };

type Tone = 'atencao' | 'ok' | 'neutro';
type Outlook = Pick<PlanSummary, 'deadline' | 'target' | 'forecast'>;

const TONE: Record<DeadlineStatus, Tone> = {
  concluido: 'neutro',
  'sem-meta': 'neutro',
  'no-prazo': 'ok',
  'em-risco': 'atencao',
  atrasado: 'atencao',
  'sem-historico': 'neutro',
};

/** Selo da prioridade: o texto diz o valor, a cor só reforça. */
export function priorityBadge(priority: Priority): HTMLElement {
  return h(
    'span',
    { class: `prio prio--${priority}`, title: `prioridade ${PRIORITY_LABEL[priority]}` },
    h('span', { class: 'sr-only' }, 'prioridade '),
    PRIORITY_LABEL[priority],
  );
}

/** Estado da meta com ícone e texto ("▲ em risco: previsão 18/11, meta 15/11"); `null` sem meta ou com o plano concluído. */
export function deadlineLine(plan: Outlook, now: number, extra = ''): HTMLElement | null {
  const text = deadlineText(plan, new Date(now));
  if (!text) return null;
  const tone = TONE[plan.deadline];
  return h(
    'p',
    { class: `card__line deadline deadline--${tone}${extra ? ` ${extra}` : ''}` },
    h('span', { class: 'deadline__icon', 'aria-hidden': 'true' }, tone === 'atencao' ? '▲' : '●'),
    text,
  );
}

/**
 * Prioridade, meta e previsão do plano em uma linha ("alta · meta 15/11 · previsão 18/11 · ▲ em risco"), para as
 * páginas do projeto e do plano. `null` quando o plano não tem nada disso.
 */
export function outlookLine(plan: Outlook & { priority: Priority | null }, now: number, className: string): HTMLElement | null {
  const date = new Date(now);
  const parts: Array<Node | string> = [];
  if (plan.priority) parts.push(priorityBadge(plan.priority));
  if (plan.target) parts.push(`meta ${shortDate(plan.target, date)}`);
  if (plan.deadline === 'sem-historico') {
    parts.push(`previsão depois de ${PACE_MIN} fases concluídas`);
  } else if (plan.forecast) {
    parts.push(`previsão ${shortDate(localDay(new Date(plan.forecast)), date)}`);
  }
  if (plan.deadline === 'atrasado' || plan.deadline === 'em-risco' || plan.deadline === 'no-prazo') {
    const tone = TONE[plan.deadline];
    parts.push(
      h('span', { class: `deadline deadline--${tone}` }, h('span', { class: 'deadline__icon', 'aria-hidden': 'true' }, tone === 'atencao' ? '▲' : '●'), DEADLINE_LABEL[plan.deadline]),
    );
  }
  if (!parts.length) return null;
  const line = h('p', { class: className });
  parts.forEach((part, i) => line.append(...(i ? [' · ', part] : [part])));
  return line;
}

/** "agora" ou "há 3 h", relativo a `now`. */
export function ago(iso: string, now: number): string {
  const ms = now - Date.parse(iso);
  return ms < 60_000 ? 'agora' : `há ${formatAge(ms)}`;
}

export function hasAttention(p: Project): boolean {
  return p.alerts.some((a) => a.severity === 'atencao');
}

export function hasChanges(p: Project): boolean {
  return !!p.git && p.git.changes.modified + p.git.changes.untracked > 0;
}

export function isIdle(p: Project): boolean {
  return p.alerts.some((a) => a.code === 'parado');
}

export function renderCard(p: Project, now: number): HTMLElement {
  const card = clone<HTMLElement>('card-template');
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => card.querySelector<T>(sel)!;
  card.dataset.name = p.name;
  // Só os projetos com BuilderDev têm página; o link cobre o card inteiro (ver .card__link no CSS).
  if (p.kind === 'builderdev' && !p.error) {
    const link = document.createElement('a');
    link.className = 'card__link';
    link.href = routeHash({ view: 'project', name: p.name });
    link.textContent = p.name;
    $('.card__name').append(link);
    card.classList.add('card--link');
    // Clique em qualquer ponto do card navega, menos em outro link e ao selecionar texto.
    card.addEventListener('click', (e) => {
      if ((e.target as Element).closest('a') || getSelection()?.toString()) return;
      location.hash = link.hash;
    });
  } else {
    $('.card__name').textContent = p.name;
  }

  const badge = $('.badge');
  const showBadge = (kind: string, text: string) => {
    badge.hidden = false;
    badge.classList.add(`badge--${kind}`);
    badge.textContent = `● ${text}`;
  };

  const when = $<HTMLTimeElement>('.card__ago');
  if (p.lastActivity) {
    when.dateTime = p.lastActivity;
    when.textContent = ago(p.lastActivity, now);
    when.title = `última atividade: ${new Date(p.lastActivity).toLocaleString('pt-BR')}`;
  } else {
    $('.card__sep').remove();
    when.remove();
  }

  if (p.error) {
    card.classList.add('card--erro');
    showBadge('erro', 'erro');
    $('.card__branch').textContent = p.kind === 'sem-git' ? 'sem git' : 'git';
    const error = $('.card__error');
    error.hidden = false;
    error.textContent = p.error;
    for (const sel of ['.card__commit', '.card__changes', '.card__pace']) $(sel).remove();
  } else if (!p.git) {
    card.classList.add('card--sem-git');
    showBadge('sem-git', 'sem git');
    $('.card__branch').textContent = 'pasta sem git';
    for (const sel of ['.card__commit', '.card__changes', '.card__pace']) $(sel).remove();
  } else {
    const g = p.git;
    $('.card__branch').textContent = g.detached ? `destacado em ${g.branch}` : g.branch;

    const commit = $('.card__commit');
    if (g.lastCommit) {
      commit.textContent = `“${g.lastCommit.subject}”`;
      const when = new Date(g.lastCommit.date).toLocaleString('pt-BR');
      commit.title = `${g.lastCommit.hash} · ${g.lastCommit.author} · ${when}\n${g.lastCommit.subject}`;
    } else {
      commit.textContent = 'nenhum commit ainda';
      commit.classList.add('card__commit--none');
    }

    renderChanges($('.card__changes'), p);
    $('.card__pace').textContent =
      g.commitsLast7Days > 0 ? `${plural(g.commitsLast7Days, 'commit', 'commits')} em 7 dias` : 'nenhum commit em 7 dias';
  }

  if (p.builderdev) renderBuilderdev($('.bd'), p.builderdev, now, p.name);
  else $('.bd').remove();
  if (p.kind === 'git' && !p.error) $('.card__adopt').hidden = false;
  else $('.card__adopt').remove();

  if (hasAttention(p)) {
    card.classList.add('card--atencao');
    if (!p.error) showBadge('atencao', 'atenção');
  }

  renderAlerts($('.card__alerts'), p.alerts);
  return card;
}

/** Itens da lista de alertas, com ícone e texto (a cor nunca é o único sinal). */
export function renderAlerts(list: HTMLElement, alerts: Alert[]): void {
  for (const alert of alerts) {
    if (alert.code === 'sem-git') continue; // o card já diz
    const item = document.createElement('li');
    item.className = `alert alert--${alert.severity}`;
    const icon = document.createElement('span');
    icon.className = 'alert__icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = alert.severity === 'atencao' ? '▲' : '●';
    const text = document.createElement('span');
    text.textContent = alert.severity === 'atencao' ? `Atenção: ${alert.message}` : alert.message;
    item.append(icon, text);
    list.append(item);
  }
}

/** Preenche `bar` com um segmento por fase, colorido pelo status, e a descrição para leitor de tela. */
export function renderBar(bar: HTMLElement, plan: Pick<PlanSummary, 'phases' | 'done' | 'total'>): void {
  for (const phase of plan.phases) {
    const seg = document.createElement('span');
    seg.className = `bar__seg bar__seg--${phase.status}`;
    seg.title = `${phase.id} · ${phase.title} — ${STATUS_LABEL[phase.status]}`;
    bar.append(seg);
  }
  const awaiting = plan.phases.filter((ph) => ph.status === 'entregue').length;
  bar.setAttribute(
    'aria-label',
    `${plan.done} de ${plan.total} fases concluídas${awaiting ? `, ${awaiting} aguardando validação` : ''}: ${plan.phases.map((ph) => `${ph.id} ${STATUS_LABEL[ph.status]}`).join(', ')}`,
  );
}

/** Plano atual com a barra de fases, fase ativa (ou a próxima), último verify e memória. */
function renderBuilderdev(el: HTMLElement, bd: BuilderdevInfo, now: number, project: string): void {
  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
  el.hidden = false;
  const current = bd.plans.find((p) => p.id === bd.currentPlan);

  const planLine = $('.bd__plan');
  if (current) {
    // Atalho direto para o grafo do plano atual; fica acima do link do card.
    const link = document.createElement('a');
    link.className = 'bd__plan-link';
    link.href = routeHash({ view: 'plan', name: project, plan: current.id, phase: null });
    const name = document.createElement('strong');
    name.className = 'bd__plan-id';
    name.textContent = current.id;
    link.append(name, current.title ? ` · ${current.title}` : '');
    planLine.append(link);
    if (current.priority) planLine.append(priorityBadge(current.priority));
    link.title = [`ver o fluxo de ${current.title || current.id}`, current.created ? `criado em ${formatDate(current.created)}` : '']
      .filter(Boolean)
      .join('\n');

    renderBar($('.bar'), current);
    $('.bd__count').textContent = `${current.done}/${plural(current.total, 'fase', 'fases')}`;
    const deadline = deadlineLine(current, now, 'bd__deadline');
    if (deadline) {
      if (bd.pace !== null) deadline.title = `ritmo do projeto: ${formatPace(bd.pace)}`;
      $('.bd__active').before(deadline);
    }
  } else {
    planLine.textContent = bd.plans.length ? 'nenhum plano legível em .dev/plans' : 'nenhum plano em .dev/plans';
    planLine.classList.add('bd__none');
    $('.bd__progress').remove();
  }

  $('.bd__active').append(...activeLine(bd, current));
  const awaiting = awaitingLine(bd);
  if (awaiting) $('.bd__active').after(awaiting);
  renderNote($('.bd__note'), bd);

  const verify = $('.bd__verify');
  if (!bd.active) {
    verify.remove();
  } else if (!bd.lastVerify) {
    verify.textContent = 'verify: ainda não rodou nesta fase';
  } else {
    const v = bd.lastVerify;
    const failed = v.result === 'falhou';
    verify.classList.add(failed ? 'bd__verify--falhou' : 'bd__verify--ok');
    const icon = document.createElement('span');
    icon.className = 'bd__verify-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = failed ? '✕' : '✓';
    const what = failed ? 'falhou' : v.result === 'sem-mudanca' ? 'aprovado, sem mudança desde então' : 'aprovado';
    verify.append('verify: ', icon, ` ${what}${v.at ? ` ${ago(v.at, now)}` : ''}`);
    verify.title = [
      v.command ? `comando: ${v.command}` : '',
      v.durationMs !== null ? `duração: ${(v.durationMs / 1000).toFixed(1)} s` : '',
      v.log ? `log: ${v.log}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }

  const { knowledge, bugs, repeated } = bd.memory;
  $('.bd__memory').textContent = `memória ${knowledge} · erros ${bugs}${repeated ? ` (${plural(repeated, 'repetido', 'repetidos')})` : ''}`;
}

/** "◐ 2 aguardando validação": as fases entregues do projeto, com a lista no `title`. `null` sem nenhuma. */
function awaitingLine(bd: BuilderdevInfo): HTMLElement | null {
  const n = bd.awaiting.length;
  if (!n) return null;
  const el = h(
    'p',
    { class: 'bd__awaiting' },
    h('span', { class: 'status status--entregue' }, h('span', { class: 'status__icon', 'aria-hidden': 'true' }, '◐'), `${n} aguardando validação`),
  );
  el.title = bd.awaiting.map((a) => `${a.plan}/${a.phase} · ${a.title}`).join('\n');
  return el;
}

/** "✎ parou no cálculo de folga · conf. média": a nota de retomada da fase ativa; o texto inteiro fica no `title`. */
function renderNote(el: HTMLElement, bd: BuilderdevInfo): void {
  if (!bd.note) {
    el.remove();
    return;
  }
  const { headline, confidence } = bd.note;
  el.hidden = false;
  el.title = `nota de retomada (${bd.active?.plan}/${bd.active?.phase})`;
  el.append(
    h('span', { class: 'bd__note-icon', 'aria-hidden': 'true' }, '✎'),
    h('span', { class: 'sr-only' }, 'nota de retomada: '),
    h('span', { class: 'bd__note-text' }, headline),
    ...(confidence ? [` · conf. ${CONFIDENCE_LABEL[confidence]}`] : []),
  );
}

function activeLine(bd: BuilderdevInfo, current: PlanSummary | undefined): Array<string | Node> {
  const a = bd.active;
  if (!a) {
    // A faixa "Agora" ordena os projetos; aqui vale a primeira fase liberada do plano que o card mostra.
    const next = current?.phases.find((p) => p.status === 'pendente');
    const planDone = !!current && current.done === current.total;
    const planDelivered = !!current && !planDone && current.done + current.counts.entregue === current.total;
    const tail = next ? ` · próxima: ${next.id} · ${next.title}` : planDone ? ' · plano concluído' : planDelivered ? ' · plano entregue, aguardando validação' : '';
    return [`nenhuma fase ativa${tail}`];
  }
  const label = document.createElement('span');
  label.className = 'bd__active-label';
  label.textContent = 'ativa:';
  if (a.status === null) return [label, ` ${a.plan}/${a.phase} (não existe mais no plano)`];
  const note = a.status === 'concluida' ? ' (já concluída)' : a.status === 'entregue' ? ' (já entregue)' : a.blockedBy.length ? ` (bloqueada: aguarda ${a.blockedBy.join(', ')})` : '';
  return [label, ` ${a.phase}${a.title ? ` · ${a.title}` : ''}${note}`];
}

/** "4 modificados · 1 novo · ↑2 ↓0", com a forma falada para leitor de tela. */
export function renderChanges(el: HTMLElement, p: Pick<Project, 'git'>): void {
  const { changes, ahead, behind } = p.git!;
  const parts: string[] = [];
  if (changes.modified) parts.push(plural(changes.modified, 'modificado', 'modificados'));
  if (changes.untracked) parts.push(plural(changes.untracked, 'novo', 'novos'));
  el.append(parts.length ? parts.join(' · ') : 'sem mudanças', ' · ');

  if (ahead === null || behind === null) {
    el.append('sem upstream');
    return;
  }
  const visual = document.createElement('span');
  visual.setAttribute('aria-hidden', 'true');
  visual.textContent = `↑${ahead} ↓${behind}`;
  const spoken = document.createElement('span');
  spoken.className = 'sr-only';
  spoken.textContent = `${ahead} à frente e ${behind} atrás do remoto`;
  el.title = `${plural(ahead, 'commit', 'commits')} sem push · ${plural(behind, 'commit', 'commits')} do remoto por trazer (desde o último fetch)`;
  el.append(visual, spoken);
}

export function renderSkeletons(count: number): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < count; i++) fragment.append(clone('skeleton-template'));
  return fragment;
}

export function clone<T extends Element = Element>(id: string): T {
  const template = document.getElementById(id) as HTMLTemplateElement;
  return template.content.firstElementChild!.cloneNode(true) as T;
}
