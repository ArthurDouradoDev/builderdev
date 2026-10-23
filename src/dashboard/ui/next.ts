import { nextState } from '../../plan/next';
import type { NextItem } from './api';
import { priorityBadge } from './cards';
import { h } from './dom';
import { routeHash } from './router';

/** Mensagem da faixa quando nenhum projeto tem fase liberada. */
export const NEXT_EMPTY = 'Nenhuma fase liberada. Planeje a próxima com ';

/**
 * Conteúdo da faixa "Agora" da tela geral: as fases que podem começar, na ordem do servidor. Cada linha é um link para
 * o grafo do plano com a fase selecionada. A situação da meta vai em texto (com ▲ quando pede atenção), nunca só em cor.
 */
export function renderNext(items: NextItem[], now: number): HTMLElement[] {
  const title = h('h2', { class: 'now__title', id: 'now-title' }, 'Agora');
  if (!items.length) return [title, h('p', { class: 'now__empty' }, NEXT_EMPTY, h('code', {}, '/plan'), '.')];
  return [title, h('ul', { class: 'now__list' }, ...items.map((item) => nextRow(item, now)))];
}

function nextRow(item: NextItem, now: number): HTMLElement {
  const href = routeHash({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
  const state = nextState(item, new Date(now));
  const attention = item.deadline === 'atrasado' || item.deadline === 'em-risco';

  return h(
    'li',
    { class: `now__item${item.active ? ' now__item--ativa' : ''}` },
    h(
      'a',
      { class: 'now__link', href },
      h('span', { class: 'now__project' }, h('span', { class: 'now__dot', 'aria-hidden': 'true' }, item.active ? '●' : ''), item.project),
      h('span', { class: 'now__phase' }, h('span', { class: 'mono' }, `${item.plan}/${item.phase}`), ` · ${item.title || 'sem título'}`),
      h(
        'span',
        { class: 'now__tags' },
        item.active ? h('span', { class: 'now__active' }, 'ativa') : null,
        item.priority ? priorityBadge(item.priority) : null,
        state
          ? h(
              'span',
              { class: `now__state${attention ? ' now__state--atencao' : ''}` },
              attention ? h('span', { class: 'deadline__icon', 'aria-hidden': 'true' }, '▲') : null,
              state,
            )
          : null,
      ),
    ),
  );
}
