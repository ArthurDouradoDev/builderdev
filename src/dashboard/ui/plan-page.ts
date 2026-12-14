import { type PhaseView, type PlanView, approvePhase, rejectPhase, writeToken } from './api';
import { STATUS_LABEL, outlookLine } from './cards';
import { formatDate, h, markdown, plural } from './dom';
import { type GraphView, renderGraph } from './graph';
import { plainInline } from './markdown';
import { renderMetaEditor } from './meta-editor';
import { type PhaseActions, commitItem, renderPhasePanel } from './phase-panel';
import { routeHash } from './router';

/** "Fora do escopo" aberto ou fechado; vale entre planos e atualizações. */
let scopeOpen = false;

/**
 * Fase aberta quando a URL não diz qual: a ativa, a primeira esperando validação, a primeira não concluída ou, com tudo
 * concluído, a última.
 */
export function defaultPhase(view: PlanView): string | null {
  const phases = view.phases;
  return (
    phases.find((p) => p.id === view.activePhase)?.id ??
    phases.find((p) => p.status === 'ativa')?.id ??
    phases.find((p) => p.status === 'entregue')?.id ??
    phases.find((p) => p.status !== 'concluida')?.id ??
    phases[phases.length - 1]?.id ??
    null
  );
}

export interface PlanPage {
  el: HTMLElement;
  /** Fase selecionada, já validada contra o plano. */
  phase: string | null;
  /** Põe o foco no nó da fase (depois de redesenhar, se ele tinha o foco). */
  focusPhase(id: string): void;
}

/**
 * Página do plano: cabeçalho, Contexto, faixa do Fora do escopo, Restrições herdadas, o grafo de fases com o painel
 * da fase selecionada ao lado e, abaixo do grafo, os commits de fases que não existem mais no YAML.
 */
export function renderPlanPage(
  project: string,
  view: PlanView,
  requested: string | null,
  now: number,
  onSelect: (id: string) => void,
  onChanged: () => Promise<void> = async () => {},
): PlanPage {
  const selected = view.phases.some((p) => p.id === requested) ? requested : defaultPhase(view);

  const meta = [
    view.branch,
    view.created ? `criado em ${formatDate(view.created)}` : null,
    `${view.done}/${plural(view.total, 'fase', 'fases')}`,
    view.awaiting ? `${view.awaiting} aguardando validação` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const page = h(
    'div',
    { class: 'page page--plan' },
    h(
      'header',
      { class: 'page__head plan-head' },
      h('h1', { class: 'page__title' }, view.title || view.id),
      h('p', { class: 'page__sub plan-head__summary' },
        view.type ? h('span', { class: 'badge badge--plan-type' }, view.type) : null,
        h('span', {}, h('span', { class: 'mono' }, view.id), ` · ${meta}`)),
      writeToken() ? renderMetaEditor(project, view, now, onChanged) : outlookLine(view, now, 'page__sub plan-head__outlook'),
      h('div', { class: 'plan-metrics' },
        ...[['Progresso', `${view.done}/${view.total}`], ['Meta', view.target ? formatDate(view.target) : '—'], ['Previsão', view.forecast ? formatDate(view.forecast) : '—'], ['Ritmo', view.paceDays != null ? `${view.paceDays.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} d/fase` : 'Sem histórico']].map(([label, value]) => h('div', {}, h('small', {}, label), h('strong', {}, value)))),
    ),
  );
  page.querySelector('.plan-head')!.append(h('div', { class: 'track', 'aria-label': `${view.done} de ${view.total} fases concluídas` },
    ...view.phases.map(ph => h('i', { class: ({ concluida: 'c', entregue: 'e', ativa: 'a', bloqueada: 'b', pendente: 'p' } as const)[ph.status] }))));

  const details = h('details', { class: 'plan-context' }, h('summary', {}, 'Contexto, escopo e restrições'));
  if (view.later.length) details.append(laterList(project, view));
  if (view.context !== null) {
    details.append(h('section', { class: 'context', 'aria-label': 'Contexto' }, h('h2', { class: 'context__label' }, 'Contexto'), markdown(view.context, '', 3)));
  }
  if (view.outOfScope !== null) details.append(scopeStrip(view.outOfScope));
  if (view.constraints !== null && view.constraints.trim()) {
    details.append(
      h(
        'details',
        { class: 'constraints' },
        h('summary', { class: 'constraints__summary' }, 'Restrições herdadas'),
        markdown(view.constraints, 'constraints__body', 3),
      ),
    );
  }

  if (!view.phases.length) {
    page.append(h('p', { class: 'empty' }, 'Este plano não tem fases no YAML.'), details);
    return { el: page, phase: null, focusPhase: () => {} };
  }

  const panelSlot = h('div', { class: 'flow__panel' });
  const byId = new Map(view.phases.map((p) => [p.id, p]));
  // Depois de aprovar ou rejeitar, a página é redesenhada com os dados novos e o foco volta ao título da fase.
  const afterWrite = async (id: string) => {
    await onChanged();
    document.getElementById(`phase-title-${id}`)?.focus();
  };
  const actions: PhaseActions | undefined = writeToken()
    ? {
        approve: async (id) => {
          await approvePhase(project, view.id, id, byId.get(id)?.commits[0]?.hash);
          await afterWrite(id);
        },
        reject: async (id, motivo) => {
          await rejectPhase(project, view.id, id, motivo, byId.get(id)?.commits[0]?.hash);
          await afterWrite(id);
        },
      }
    : undefined;
  const showPanel = (phase: PhaseView) => {
    const panel = renderPhasePanel(view.id, phase, now, actions);
    const released = view.phases.filter(p => p.dependsOn.includes(phase.id)).map(p => p.id);
    panel.querySelector('.phase__head')?.append(h('p', { class: 'phase__deps' }, `Depende de: ${phase.dependsOn.join(', ') || 'nenhuma'} · Libera: ${released.join(', ') || 'nenhuma'}`));
    panelSlot.replaceChildren(panel);
  };

  let current = selected!;
  const choosePhase = (id: string) => {
    current = id;
    graph.select(id);
    centerGraph();
    for (const [key, button] of linearButtons) button.setAttribute('aria-pressed', String(key === id));
    showPanel(byId.get(id)!);
    onSelect(id);
  };
  const graph: GraphView = renderGraph(view.phases, current, choosePhase);
  const graphScroll = h('div', { class: 'graph-scroll', tabindex: 0, 'aria-label': 'Grafo de dependências' }, graph.el);
  const centerGraph = () => {
    const node = graph.el.querySelector(`[data-phase="${CSS.escape(current)}"]`)?.getBoundingClientRect();
    if (!node || graphScroll.hidden) return;
    const frame = graphScroll.getBoundingClientRect();
    graphScroll.scrollLeft += node.left + node.width / 2 - (frame.left + frame.width / 2);
  };
  const linearButtons = new Map<string, HTMLButtonElement>();
  const phaseList = h('ol', { class: 'plan-phase-list' }, ...view.phases.map((phase) => {
    const button = h('button', { type: 'button', class: 'plan-phase-row', 'aria-pressed': String(current === phase.id) },
      h('strong', {}, phase.id),
      h('span', {}, phase.title || 'Sem título',
        phase.dependsOn.length ? h('small', {}, 'Depende de ' + phase.dependsOn.join(', ')) : null),
      h('span', {}, STATUS_LABEL[phase.status]),
    ) as HTMLButtonElement;
    linearButtons.set(phase.id, button);
    button.addEventListener('click', () => choosePhase(phase.id));
    return h('li', {}, button);
  }));
  showPanel(byId.get(current)!);

  const legend = h(
    'p',
    { class: 'legend', 'aria-hidden': 'true' },
    ...(['concluida', 'entregue', 'ativa', 'bloqueada', 'pendente'] as const).map((s) =>
      h('span', { class: `legend__item legend__item--${s}` }, h('span', { class: 'legend__swatch' }), STATUS_LABEL[s]),
    ),
    h('span', { class: 'legend__item legend__item--pending-edge' }, h('span', { class: 'legend__dash' }), 'dependência pendente'),
  );

  const ready = view.phases.filter((phase) => phase.status === 'pendente' && !phase.blockedBy.length);
  const linear = h('button', { type: 'button', 'aria-pressed': 'false' }, 'Lista');
  const diagram = h('button', { type: 'button', 'aria-pressed': 'true' }, 'Grafo');
  const modes = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Visão das fases' }, diagram, linear);
  const graphArea = h('section', { class: 'flow__graph' },
    h('div', { class: 'card-h' }, h('h2', { class: 'section-title' }, 'Sequência de fases'), modes),
    ready.length ? h('p', { class: 'muted' }, 'Pode começar · ' + ready.map((phase) => phase.id).join(', ')) : null,
    graphScroll, legend, phaseList,
  );
  const setLinear = (value: boolean) => {
    graphScroll.hidden = value;
    legend.hidden = value;
    phaseList.hidden = !value;
    linear.setAttribute('aria-pressed', String(value));
    diagram.setAttribute('aria-pressed', String(!value));
    if (!value) requestAnimationFrame(centerGraph);
  };
  linear.addEventListener('click', () => setLinear(true));
  diagram.addEventListener('click', () => setLinear(false));
  setLinear(view.phases.length > 5);
  if (view.orphans.length) graphArea.append(orphanList(view, now));
  page.append(h('div', { class: 'flow plan-detail-flow' }, graphArea, panelSlot), details);

  return {
    el: page,
    phase: selected,
    focusPhase: (id) => graphScroll.hidden ? linearButtons.get(id)?.focus() : graph.el.querySelector<HTMLButtonElement>(`[data-phase="${CSS.escape(id)}"]`)?.focus(),
  };
}

/** "Ficou para depois": o `Pendente:` dos commits das fases concluídas; cada item leva à fase que o deixou. */
function laterList(project: string, view: PlanView): HTMLElement {
  return h(
    'section',
    { class: 'later', 'aria-labelledby': 'later-title' },
    h('h2', { class: 'later__label', id: 'later-title' }, 'Ficou para depois'),
    h(
      'ul',
      { class: 'later__list' },
      ...view.later.map((item) =>
        h(
          'li',
          { class: 'later__item' },
          h('a', { class: 'later__phase mono', href: routeHash({ view: 'plan', name: project, plan: view.id, phase: item.phase }), title: item.title }, item.phase),
          ` ${item.text}`,
        ),
      ),
    ),
  );
}

/** Faixa de uma linha com o essencial de cada item; "ver tudo" abre a lista completa. */
function scopeStrip(md: string): HTMLElement {
  const items = md
    .split('\n')
    .map((l) => /^[-*+][ \t]+(.*)$/.exec(l)?.[1])
    .filter((x): x is string => !!x)
    .map(shortItem);
  const full = markdown(md, 'scope__body', 3);
  full.id = 'scope-body';
  full.hidden = !scopeOpen;

  const toggle = h('button', { type: 'button', class: 'link-button', 'aria-expanded': String(scopeOpen), 'aria-controls': 'scope-body' }, scopeOpen ? 'recolher' : 'ver tudo');
  const strip = h(
    'section',
    { class: 'scope', 'aria-label': 'Fora do escopo' },
    h(
      'div',
      { class: 'scope__line' },
      h('h2', { class: 'scope__label' }, 'Fora do escopo:'),
      h('p', { class: 'scope__summary', hidden: scopeOpen }, items.length ? items.join(' · ') : plainInline(md.split('\n')[0] ?? '')),
      toggle,
    ),
    full,
  );
  toggle.addEventListener('click', () => {
    scopeOpen = !scopeOpen;
    full.hidden = !scopeOpen;
    strip.querySelector<HTMLElement>('.scope__summary')!.hidden = scopeOpen;
    toggle.setAttribute('aria-expanded', String(scopeOpen));
    toggle.textContent = scopeOpen ? 'recolher' : 'ver tudo';
  });
  return strip;
}

/** "Qualquer escrita: o painel só lê" vira "Qualquer escrita": o trecho antes do primeiro ":" ou ".". */
function shortItem(item: string): string {
  const text = plainInline(item);
  const cut = text.search(/[:.](\s|$)/);
  const short = cut > 0 ? text.slice(0, cut) : text;
  return short.length > 60 ? `${short.slice(0, 57).trimEnd()}…` : short;
}

function orphanList(view: PlanView, now: number): HTMLElement {
  return h(
    'section',
    { class: 'orphans', 'aria-labelledby': 'orphans-title' },
    h('h3', { class: 'orphans__title', id: 'orphans-title' }, 'Commits de fases que não existem mais no plano'),
    h(
      'ul',
      { class: 'orphans__list' },
      ...view.orphans.map((o) =>
        h(
          'li',
          { class: 'orphans__phase' },
          h('code', { class: 'orphans__ref' }, `${view.id}/${o.phase}`),
          h('ul', { class: 'commits' }, ...o.commits.map((c) => commitItem(c, now))),
        ),
      ),
    ),
  );
}
