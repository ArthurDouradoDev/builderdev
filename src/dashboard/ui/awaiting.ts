import type { AwaitingItem } from './api';
import { ago } from './cards';
import { h, plural } from './dom';
import { routeHash } from './router';

/** Mensagem da fila quando nenhuma fase espera validação. */
export const AWAITING_EMPTY = 'Nada esperando validação.';

/**
 * Conteúdo da fila "Aguardando validação" da tela geral, da entrega mais antiga para a mais nova. Cada linha leva ao
 * painel da fase, onde ficam a evidência e os botões: aprovar e rejeitar nunca ficam na lista.
 */
export function renderAwaiting(items: AwaitingItem[], now: number): HTMLElement[] {
  const title = h('h2', { class: 'now__title', id: 'awaiting-title' }, 'Aguardando validação');
  if (!items.length) return [title, h('p', { class: 'now__empty' }, AWAITING_EMPTY)];
  return [title, h('ul', { class: 'now__list' }, ...items.map((item) => awaitingRow(item, now)))];
}

function awaitingRow(item: AwaitingItem, now: number): HTMLElement {
  const href = routeHash({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
  const when = item.deliveredAt ? ago(item.deliveredAt, now) : 'entrega sem data';
  const checks = item.humanChecks ? plural(item.humanChecks, 'item para conferir', 'itens para conferir') : 'nada marcado para o humano';
  return h(
    'li',
    { class: 'now__item now__item--entregue' },
    h(
      'a',
      { class: 'now__link', href },
      h('span', { class: 'now__project' }, h('span', { class: 'now__dot', 'aria-hidden': 'true' }, '◐'), item.project),
      h('span', { class: 'now__phase' }, h('span', { class: 'mono' }, `${item.plan}/${item.phase}`), ` · ${item.title || 'sem título'}`),
      h('span', { class: 'now__tags' }, h('span', { class: 'now__state' }, `${when} · ${checks}`)),
    ),
  );
}
