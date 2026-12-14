import {
  type BatchTasksPayload,
  type Scan,
  type TaskOwner,
  type TaskRecord,
  type TaskStatus,
  type WipLimit,
  batchTasksApi,
  moveTasksInBoardApi,
  type ProjectMeta,
  promoteTaskApi,
  updateTaskApi,
} from './api';
import { h } from './dom';
import { createIcon } from './icons';
import { type ContextMenuItem, openContextMenu, showAsk, showToast } from './overlays';
import { DEFAULT_WIP_LIMIT, type ProjectViewMode } from './projects-model';
import {
  type ProjectsSideContext,
  countPendingReviews,
  renderProjectsStage,
  renderProjectsSub,
  renderProjectsSummary,
} from './quadro-projects';
import {
  BOARD_COLS,
  type ListSort,
  type ListSortKey,
  type QuadFilter,
  type QuadrantNumber,
  type QuadroMode,
  type QuadroSide,
  TASK_STATUS_LABELS,
  TASK_STATUS_SHORT,
  computeReorderUpdates,
  filterBoardTasks,
  formatTaskWhen,
  PRIORITY_WEIGHT,
  moveCheck,
  projectPriorityOf,
  quadOf,
  quadToLevels,
  sortEisenhowerQuadrant,
  sortKanbanCell,
  taskKey,
  taskSummaryLine,
} from './quadro-model';
import type { Route } from './router';
import { renderAwaiting } from './awaiting';

export interface QuadroState {
  side: QuadroSide;
  mode: QuadroMode;
  projMode: ProjectViewMode;
  project: string;
  owner: TaskOwner | 'todos';
  quad: QuadFilter;
  search: string;
  listSort: ListSort;
  listSel: Set<string>;
  reviewedProjects: Set<string>;
  historyOpen: boolean;
}

export interface QuadroRenderContext {
  host: HTMLElement;
  state: QuadroState;
  tasks: TaskRecord[];
  scan: Scan | null;
  wipLimit: WipLimit;
  now: number;
  onStateChange: () => void;
  onMutated: () => Promise<void>;
  onTasksCommitted: (tasks: TaskRecord[]) => void;
  onProjectsMutated: () => Promise<void>;
  onProjectMetasCommitted: (projects: Array<{ name: string; meta: ProjectMeta }>) => void;
  onOpenTask: (task: TaskRecord) => void;
  onOpenReviewSequence: () => void;
  onNavigate: (route: Route) => void;
}

export function createQuadroState(initialSearch = ''): QuadroState {
  const qs = new URLSearchParams(initialSearch);
  const qmode = qs.get('qmode');
  const pmode = qs.get('pmode');
  const side = qs.get('side');
  const proj = qs.get('proj');
  const quad = qs.get('quad');
  return {
    side: side === 'projetos' ? 'projetos' : 'tarefas',
    mode: qmode === 'eis' || qmode === 'lista' || qmode === 'raias' ? qmode : 'raias',
    projMode: pmode === 'tempo' || pmode === 'rev' || pmode === 'port' ? pmode : 'port',
    project: proj || 'todos',
    owner: qs.get('owner') === 'humano' ? 'humano' : qs.get('owner') === 'agente' ? 'agente' : 'todos',
    quad: quad === '1' || quad === '2' || quad === '3' || quad === '4' ? quad : 'todos',
    search: '',
    listSort: null,
    listSel: new Set<string>(),
    reviewedProjects: new Set<string>(),
    historyOpen: false,
  };
}

/** Lê parâmetros `qmode`, `pmode`, `side`, `proj`, `quad` do hash (`#/quadro?...`). */
export function readQuadroHash(st: QuadroState, hash: string): void {
  const params = new URLSearchParams(hash.split('?')[1]);
  st.side = params.get('side') === 'projetos' ? 'projetos' : 'tarefas';
  if (st.side === 'tarefas' && params.has('proj')) st.owner = 'todos';
  const qmode = params.get('qmode');
  if (qmode === 'raias' || qmode === 'eis' || qmode === 'lista') st.mode = qmode;
  const pmode = params.get('pmode');
  if (pmode === 'port' || pmode === 'tempo' || pmode === 'rev') st.projMode = pmode;
  const side = params.get('side');
  if (side === 'tarefas' || side === 'projetos') st.side = side;
  const owner = params.get('owner');
  if (owner === 'todos' || owner === 'humano' || owner === 'agente') st.owner = owner;
  const proj = params.get('proj');
  if (proj) st.project = proj;
  else if (params.has('owner')) st.project = 'todos';
  const quad = params.get('quad');
  if (quad === 'todos' || quad === '1' || quad === '2' || quad === '3' || quad === '4') st.quad = quad;
}

/** Persiste o estado relevante do Quadro no hash sem empilhar histórico. */
export function writeQuadroHash(st: QuadroState): void {
  const params = new URLSearchParams();
  if (st.side !== 'tarefas') params.set('side', st.side);
  if (st.side === 'projetos') {
    if (st.projMode !== 'port') params.set('pmode', st.projMode);
  } else {
    if (st.mode !== 'raias') params.set('qmode', st.mode);
    if (st.project !== 'todos') params.set('proj', st.project);
    if (st.owner !== 'todos') params.set('owner', st.owner);
    if (st.quad !== 'todos') params.set('quad', st.quad);
  }
  const q = params.toString();
  const next = `#/quadro${q ? `?${q}` : ''}`;
  if (location.hash !== next) history.replaceState(null, '', next);
}

let draggedTask: TaskRecord | null = null;
let taskDropTarget: HTMLElement | null = null;

function setTaskDropTarget(target: HTMLElement | null, allowed = true): void {
  if (taskDropTarget === target) return;
  taskDropTarget?.classList.remove('over', 'deny');
  taskDropTarget = target;
  taskDropTarget?.classList.add(allowed ? 'over' : 'deny');
}

function ownerPill(owner: TaskOwner): HTMLElement {
  const isAg = owner === 'agente';
  return h(
    'span',
    { class: `owner${isAg ? ' ag' : ''}` },
    createIcon(isAg ? 'bot' : 'user'),
    isAg ? 'Agente' : 'Você',
  );
}

async function batchByProject(
  tasks: readonly TaskRecord[],
  payloadForProject: (ids: string[]) => BatchTasksPayload,
): Promise<void> {
  const byProject = new Map<string, string[]>();
  for (const t of tasks) {
    const list = byProject.get(t.project) ?? [];
    list.push(t.id);
    byProject.set(t.project, list);
  }
  let changed = 0;
  const failures: string[] = [];
  for (const [project, ids] of byProject) {
    try {
      await batchTasksApi(project, payloadForProject(ids));
      changed += ids.length;
    } catch (err) {
      failures.push(project + ' · ' + (err as Error).message);
    }
  }
  if (failures.length) {
    throw new Error(`${changed} de ${tasks.length} atualizadas. ${failures.join(' / ')}`);
  }
}

async function applyTaskMove(
  ctx: QuadroRenderContext,
  task: TaskRecord,
  nextStatus: TaskStatus,
  nextOwner: TaskOwner,
  cellTasksForReorder?: TaskRecord[],
  beforeKey?: string | null,
  onAbort?: () => void,
): Promise<void> {
  const chk = moveCheck(task, nextStatus, nextOwner);
  if (!chk.ok) {
    showToast(chk.msg ?? 'Movimento não permitido');
    onAbort?.();
    return;
  }

  const sameCell = task.status === nextStatus && task.owner === nextOwner;
  const focused = document.activeElement;
  const restoreFocus = focused instanceof HTMLElement && Boolean(focused.closest('[data-card], [data-row]'));
  const runMove = async () => {
    try {
      const updates = cellTasksForReorder
        ? computeReorderUpdates(cellTasksForReorder, task, beforeKey ?? null)
        : [];
      if (sameCell && !updates.length) return;
      const result = await moveTasksInBoardApi(
        { project: task.project, id: task.id, updated: task.updated ?? null, status: nextStatus, owner: nextOwner },
        updates.map(({ task: { project, id, updated }, order }) => ({ project, id, updated: updated ?? null, order })),
      );
      ctx.onTasksCommitted(result.tasks);

      if (restoreFocus && !focused?.isConnected) {
        const id = CSS.escape(task.id);
        const project = CSS.escape(task.project);
        const activeCard = ctx.host.querySelector<HTMLElement>(`[data-card="${id}"][data-project="${project}"]`);
        const anchor = activeCard?.querySelector<HTMLElement>('.task-open') ?? activeCard ??
          ctx.host.querySelector<HTMLElement>('#q-owner');
        if (ctx.host.getClientRects().length) anchor?.focus({ preventScroll: true });
      }

      if (sameCell) {
        showToast(`Posição ajustada em ${TASK_STATUS_LABELS[nextStatus]}`);
      } else if (task.status !== nextStatus) {
        showToast(`Movida para ${TASK_STATUS_LABELS[nextStatus]} · .dev/tasks/${task.id}.md`);
      } else if (task.owner !== nextOwner) {
        const label = nextOwner === 'agente' ? 'Agente' : 'Você';
        const hidden = ctx.state.owner !== 'todos' && ctx.state.owner !== nextOwner;
        showToast(`Responsável atualizado para ${label}${hidden ? '. Veja a tarefa no filtro ' + label + '.' : ''}`);
      }
    } catch (err) {
      onAbort?.();
      showToast((err as Error).message || 'Não foi possível mover a tarefa');
      void ctx.onMutated();
    }
  };

  if (chk.start) {
    showAsk({
      title: 'Marcar como em andamento?',
      body: `"${task.title}" vai para Em andamento para o agente em .dev/tasks/${task.id}.md. A etapa será atualizada no quadro.`,
      okLabel: 'Marcar em andamento',
      onConfirm: runMove,
      onCancel: () => onAbort?.(),
    });
    return;
  }

  await runMove();
}

function openTaskCardMenu(
  anchor: HTMLElement,
  task: TaskRecord,
  ctx: QuadroRenderContext,
  group: TaskRecord[] = [],
): void {
  const position = group.findIndex((item) => taskKey(item) === taskKey(task));
  const positionActions: ContextMenuItem[] = [];
  if (position > 0) {
    positionActions.push({
      type: 'item', label: 'Subir uma posição',
      onSelect: () => void applyTaskMove(ctx, task, task.status, task.owner, group, taskKey(group[position - 1]!)),
    });
  }
  if (position >= 0 && position < group.length - 1) {
    positionActions.push({
      type: 'item', label: 'Descer uma posição',
      onSelect: () => void applyTaskMove(ctx, task, task.status, task.owner, group,
        group[position + 2] ? taskKey(group[position + 2]!) : null),
    });
  }
  const currentQ = quadOf(task);
  openContextMenu(anchor, [
    { type: 'label', text: 'Mover para' },
    ...BOARD_COLS.filter((col) => col.id !== task.status && moveCheck(task, col.id, task.owner).ok)
      .map((col): ContextMenuItem => ({
        type: 'item', label: col.label, onSelect: () => void applyTaskMove(ctx, task, col.id, task.owner),
      })),
    ...positionActions,
    { type: 'label', text: 'Quadrante' },
    {
      type: 'quadRow',
      current: currentQ,
      onSelect: (q) => {
        if (q === currentQ) return;
        const { urgency, importance } = quadToLevels(q);
        void updateTaskApi(task.project, task.id, { urgency, importance })
          .then(({ task: updated }) => {
            ctx.onTasksCommitted([updated]);
            showToast(`Quadrante Q${q} · .dev/tasks/${task.id}.md`);
          })
          .catch((err: Error) => showToast(err.message || 'Erro ao atualizar quadrante'));
      },
    },
    { type: 'sep' },
    {
      type: 'item',
      label: task.plan ? 'Abrir no plano' : 'Promover para plano',
      hint: task.plan ?? undefined,
      onSelect: () => {
        if (task.plan) {
          ctx.onNavigate({ view: 'plan', name: task.project, plan: task.plan, phase: null });
          return;
        }
        void promoteTaskApi(task.project, task.id)
          .then(async (res) => {
            await ctx.onMutated();
            await ctx.onProjectsMutated();
            showToast(`Tarefa promovida para .dev/plans/${res.planId}.md`);
            ctx.onNavigate({ view: 'plan', name: task.project, plan: res.planId, phase: null });
          })
          .catch((err: Error) => showToast(err.message || 'Não foi possível promover'));
      },
    },
    {
      type: 'item',
      label: 'Abrir detalhe',
      onSelect: () => ctx.onOpenTask(task),
    },
    { type: 'sep' },
    {
      type: 'item',
      label: 'Arquivar',
      danger: true,
      onSelect: () => {
        void updateTaskApi(task.project, task.id, { status: 'descartada' })
          .then(async () => {
            await ctx.onMutated();
            showToast(`Arquivada · ${task.id}`);
          })
          .catch((err: Error) => showToast(err.message || 'Não foi possível arquivar'));
      },
    },
  ]);
}

function renderWaitingBand(visible: TaskRecord[], ctx: QuadroRenderContext): HTMLElement | null {
  const waiting = visible.filter((task) => task.status === 'aguardando-validacao');
  const phases = ctx.scan?.awaiting ?? [];
  const scopedPhases = phases.filter((phase) =>
    ctx.state.project === 'todos' || phase.project === ctx.state.project);
  const total = ctx.tasks.filter((task) => task.status === 'aguardando-validacao').length + phases.length;
  if (!total) return null;

  const here = waiting.length + scopedPhases.length;
  const sequence = h('button', { type: 'button', class: 'link r', 'data-review-seq': 'true' },
    `Conferir todas · ${total} `, h('span', { class: 'kbd' }, 'R'));
  sequence.addEventListener('click', ctx.onOpenReviewSequence);
  const first = [...waiting].sort((a, b) => (a.updated || a.created).localeCompare(b.updated || b.created))[0];
  const task = first ? h('button', { type: 'button', class: 'review-preview', 'data-confer': first.id },
    h('strong', {}, first.title), h('small', {}, first.project), h('span', {}, taskSummaryLine(first)), 'Conferir tarefa') : null;
  task?.addEventListener('click', () => ctx.onOpenTask(first!));

  const band = h('section', { class: 'band', id: 'q-band', 'aria-label': 'Aguardando você' },
    h('div', { class: 'band-h' },
      h('i', { class: 'led e', 'aria-hidden': 'true' }), 'Aguardando você',
      h('span', { class: 'sub' }, `${here} neste recorte${here < total ? ` · ${total - here} fora do recorte` : ''}`),
      sequence),
    task ?? (scopedPhases[0] ? h('div', { class: 'review-phase' }, ...renderAwaiting(scopedPhases.slice(0, 1), ctx.now)) : null));
  band.addEventListener('dragover', (event) => { if (draggedTask) event.preventDefault(); });
  band.addEventListener('drop', (event) => {
    if (!draggedTask) return;
    event.preventDefault();
    draggedTask = null;
    setTaskDropTarget(null);
    showToast('Só um agente põe uma tarefa em Aguardando você, quando entrega.');
  });
  return band;
}

function renderOwnerSelect(t: TaskRecord, ctx: QuadroRenderContext, use: 'card' | 'list'): HTMLElement {
  const isIdea = t.status === 'ideia';
  const label = isIdea ? 'Triagem' : 'Responsável';
  if (!moveCheck(t, t.status, t.owner === 'humano' ? 'agente' : 'humano').ok) return ownerPill(t.owner);
  const select = h('select', {
    class: 'select task-owner',
    [use === 'card' ? 'data-card-owner' : 'data-lowner']: t.id,
    'aria-label': `${label} de ${t.title}`,
  },
    h('option', { value: 'humano', selected: t.owner === 'humano' }, 'Você'),
    h('option', { value: 'agente', selected: t.owner === 'agente' }, 'Agente'),
  ) as HTMLSelectElement;
  select.addEventListener('change', async () => {
    select.disabled = true;
    await applyTaskMove(ctx, t, t.status, select.value as TaskOwner, undefined, undefined, () => {
      select.value = t.owner;
    });
    select.disabled = false;
  });
  return use === 'card' ? h('label', { class: 'task-assignment' }, label, select) : select;
}

function taskOpenButton(t: TaskRecord, ctx: QuadroRenderContext): HTMLElement {
  const button = h('button', { type: 'button', class: 'task-open', 'aria-label': `Abrir tarefa ${t.title}` }, t.title);
  button.addEventListener('click', () => ctx.onOpenTask(t));
  return button;
}

function renderTaskCard(t: TaskRecord, ctx: QuadroRenderContext, group: TaskRecord[]): HTMLElement {
  const q = quadOf(t);
  const paused = projectPriorityOf(ctx.scan, t.project) === 'pausado';
  const more = h('button', { type: 'button', class: 'more', 'data-cmenu': t.id, 'aria-label': `Ações de ${t.title}` },
    createIcon('more'));
  more.addEventListener('click', () => openTaskCardMenu(more, t, ctx, group));
  const open = taskOpenButton(t, ctx);
  const start = t.status === 'pronto'
    ? h('button', { type: 'button', class: 'btn sec sm', 'data-q-start': t.id }, 'Marcar em andamento')
    : null;
  start?.addEventListener('click', () => void applyTaskMove(ctx, t, 'em-andamento', t.owner));
  const when = formatTaskWhen(t.updated || t.created, ctx.now);
  const card = h('article', {
    class: `tc${paused ? ' dim' : ''}`,
    draggable: 'true',
    'data-card': t.id,
    'data-project': t.project,
  },
    more,
    h('div', { class: 'top' }, h('i', { class: 'pdot', 'aria-hidden': 'true' }), t.project,
      t.status !== 'ideia' ? h('span', { class: `qb${q === 1 ? ' q1' : ''}` }, `Q${q}`) : null),
    h('h4', {}, open),
    renderOwnerSelect(t, ctx, 'card'),
    t.status === 'em-andamento' && t.owner === 'agente' ? h('small', { class: 'muted' }, 'Sem sessão vinculada') : null,
    t.rejectionReason && t.status === 'em-andamento' ? h('small', { class: 'muted' }, `Devolvida · ${t.rejectionReason}`) : null,
    t.plan || when ? h('div', { class: 'ft' },
      t.plan ? h('span', { class: 'plan' }, createIcon('plan'), t.plan) : null,
      when ? h('span', { class: 'when' }, when) : null) : null,
    start,
  );
  attachCardInteractions(card, t, ctx);
  return card;
}

function attachCardInteractions(card: HTMLElement, t: TaskRecord, ctx: QuadroRenderContext): void {
  card.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement | null)?.closest('button, input, select, form')) return;
    card.querySelector<HTMLButtonElement>('.task-open')?.focus();
    ctx.onOpenTask(t);
  });
  card.addEventListener('dragstart', (ev) => {
    draggedTask = t;
    card.classList.add('dragging');
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', taskKey(t));
    }
  });
  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    setTaskDropTarget(null);
    draggedTask = null;
  });
}

function renderKanbanView(items: TaskRecord[], ctx: QuadroRenderContext): HTMLElement[] {
  const board = h('div', { class: 'board' });
  const canReorder = ctx.state.project === 'todos' && ctx.state.owner === 'todos' && ctx.state.quad === 'todos' && !ctx.state.search.trim();
  const weight = (task: TaskRecord) => PRIORITY_WEIGHT[projectPriorityOf(ctx.scan, task.project)];

  for (const col of BOARD_COLS) {
    const tasks = sortKanbanCell(items.filter((task) => task.status === col.id), ctx.scan);
    const groupFor = (task: TaskRecord) => tasks.filter((neighbor) => weight(neighbor) === weight(task));
    const done = col.id === 'concluida';
    const display = done ? [...tasks].sort((a, b) => (b.updated || b.created).localeCompare(a.updated || a.created)) : tasks;
    const older = done ? display.slice(6) : [];
    const cell = h('div', { class: 'cell', 'data-drop': col.id },
      ...display.slice(0, display.length - older.length)
        .map((task) => renderTaskCard(task, ctx, canReorder && !done ? groupFor(task) : [])),
      tasks.length ? null : h('p', { class: 'empty' }, 'Nenhuma tarefa nesta etapa.'),
    );
    if (older.length) {
      const history = h('details', { class: 'board-history', open: ctx.state.historyOpen },
        h('summary', {}, 'Ver histórico (' + older.length + ')'),
        h('div', {}, ...older.map((task) => renderTaskCard(task, ctx, []))));
      history.addEventListener('toggle', () => { ctx.state.historyOpen = history.open; });
      cell.append(history);
    }
    cell.addEventListener('dragover', (ev) => {
      if (!draggedTask) return;
      ev.preventDefault();
      const allowed = (!done || draggedTask.status !== col.id) && moveCheck(draggedTask, col.id, draggedTask.owner).ok;
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = allowed ? 'move' : 'none';
      setTaskDropTarget(cell, allowed);
    });
    cell.addEventListener('dragleave', (ev) => {
      if (taskDropTarget === cell && !cell.contains(ev.relatedTarget as Node | null)) setTaskDropTarget(null);
    });
    cell.addEventListener('drop', (ev) => {
      if (!draggedTask) return;
      ev.preventDefault();
      const moving = draggedTask;
      draggedTask = null;
      setTaskDropTarget(null);
      const target = (ev.target as HTMLElement).closest<HTMLElement>('[data-card]');
      const group = groupFor(moving);
      const neighbor = group.find((item) => item.id === target?.dataset.card && item.project === target.dataset.project);
      if (neighbor && taskKey(neighbor) === taskKey(moving)) return;
      if (moving.status === col.id) {
        if (done) return;
        if (!canReorder) return showToast('Limpe os filtros para reordenar.');
        if (target && !neighbor) return showToast('A ordem respeita a prioridade dos projetos.');
        const last = group.at(-1);
        if (!neighbor && last && taskKey(last) === taskKey(moving)) return;
      }
      void applyTaskMove(ctx, moving, col.id, moving.owner, canReorder && !done ? group : undefined,
        neighbor ? taskKey(neighbor) : null);
    });
    board.append(h('section', { class: 'board-column', 'aria-label': col.label },
      h('h2', { class: 'colh' }, col.label, h('span', { class: 'n' }, String(tasks.length))), cell));
  }
  return [board];
}

const QUADRANTS: ReadonlyArray<{ q: QuadrantNumber; name: string; sub: string; cls: string }> = [
  { q: 1, name: 'Fazer agora', sub: 'urgente e importante', cls: 'q1 b-r b-b' },
  { q: 2, name: 'Agendar', sub: 'importante, sem pressa', cls: 'b-b' },
  { q: 3, name: 'Atribuir', sub: 'urgente, pouco importante', cls: 'b-r' },
  { q: 4, name: 'Descartar ou adiar', sub: 'nem urgente nem importante', cls: '' },
];

function renderEisenhowerView(items: TaskRecord[], ctx: QuadroRenderContext): HTMLElement[] {
  const open = items.filter(
    (t) => t.status !== 'concluida' && t.status !== 'aguardando-validacao' && t.status !== 'descartada',
  );

  const makeQuadrant = (spec: (typeof QUADRANTS)[number]): HTMLElement => {
    const list = sortEisenhowerQuadrant(
      open.filter((t) => quadOf(t) === spec.q),
      ctx.scan,
    );

    let batchBtn: HTMLElement | null = null;
    if (spec.q === 2) {
      const ideas = list.filter((t) => t.status === 'ideia');
      if (ideas.length) {
        const btn = h('button', { type: 'button', class: 'btn ghost sm', 'data-eis-plan': 'true' }, `Planejar ${ideas.length}`);
        btn.addEventListener('click', async () => {
          try {
            await batchByProject(ideas, (ids) => ({ ids, status: 'pronto' }));
            await ctx.onMutated();
            showToast(`${ideas.length} ideia${ideas.length > 1 ? 's' : ''} de Q2 foram para A fazer`);
          } catch (err) {
            showToast((err as Error).message || 'Não foi possível planejar Q2');
            await ctx.onMutated();
          }
        });
        batchBtn = btn;
      }
    } else if (spec.q === 3) {
      const mine = list.filter((t) => t.owner === 'humano' && t.status !== 'em-andamento');
      if (mine.length) {
        const btn = h('button', { type: 'button', class: 'btn sec sm', 'data-eis-delegate': 'true' },
          `Atribuir ao agente (${mine.length})`);
        btn.addEventListener('click', () => showAsk({
          title: 'Atribuir tarefas ao agente?',
          body: mine.map((task) => `${task.project} · ${task.title}`).join('\n'),
          okLabel: 'Atribuir ao agente',
          onConfirm: async () => {
            try {
              await batchByProject(mine, (ids) => ({ ids, owner: 'agente' }));
              showToast(`${mine.length} tarefas atribuídas ao agente`);
            } catch (err) {
              showToast((err as Error).message || 'Não foi possível atribuir todas as tarefas');
            } finally {
              await ctx.onMutated();
            }
          },
        }));
        batchBtn = btn;
      }
    } else if (spec.q === 4 && list.length) {
      const btn = h(
        'button',
        { type: 'button', class: 'btn ghost sm', 'data-eis-archive': 'true' },
        `Arquivar ${list.length}`,
      );
      btn.addEventListener('click', async () => {
        try {
          await batchByProject(list, (ids) => ({ ids, discard: true }));
          await ctx.onMutated();
          showToast(`${list.length} arquivada${list.length > 1 ? 's' : ''} de Q4`);
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível arquivar Q4');
          await ctx.onMutated();
        }
      });
      batchBtn = btn;
    }

    const eq = h(
      'div',
      { class: `eq ${spec.cls}`, 'data-qdrop': String(spec.q) },
      h(
        'div',
        { class: 'eq-h' },
        h('span', { class: `qb${spec.q === 1 ? ' q1' : ''}` }, `Q${spec.q}`),
        h('b', {}, spec.name),
        h('small', {}, `${spec.sub} · ${list.length}`),
        batchBtn,
      ),
    );

    if (!list.length) {
      eq.append(h('div', { class: 'er none' }, 'Nada aqui'));
    } else {
      for (const t of list) {
        const pr = projectPriorityOf(ctx.scan, t.project);
        const smallNodes: (string | HTMLElement)[] = [t.project];
        if (pr === 'foco') {
          smallNodes.push(' · ', h('b', { class: 'pf' }, 'foco'));
        } else if (pr === 'pausado') {
          smallNodes.push(' · pausado');
        }
        const row = h(
          'div',
          {
            class: `er${pr === 'pausado' ? ' dim' : ''}`,
            draggable: 'true',
            'data-card': t.id,
            'data-project': t.project,
          },
          h('i', { class: `pdot${t.status === 'em-andamento' && t.owner === 'agente' ? ' a' : ''}`, 'aria-hidden': 'true' }),
          h('span', { class: 't' }, taskOpenButton(t, ctx), h('small', {}, ...smallNodes)),
          h('span', { class: 'st' }, TASK_STATUS_SHORT[t.status] ?? ''),
          ownerPill(t.owner),
        );
        attachCardInteractions(row, t, ctx);
        eq.append(row);
      }
    }

    eq.addEventListener('dragover', (ev) => {
      if (!draggedTask) return;
      ev.preventDefault();
      setTaskDropTarget(eq);
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    });

    eq.addEventListener('drop', (ev) => {
      if (!draggedTask) return;
      ev.preventDefault();
      const moving = draggedTask;
      draggedTask = null;
      setTaskDropTarget(null);
      if (quadOf(moving) === spec.q) return;
      const { urgency, importance } = quadToLevels(spec.q);
      void updateTaskApi(moving.project, moving.id, { urgency, importance })
        .then(({ task: updated }) => {
          ctx.onTasksCommitted([updated]);
          showToast(`Quadrante Q${spec.q} · urgência ${urgency}, importância ${importance}`);
        })
        .catch((err: Error) => showToast(err.message || 'Não foi possível mover quadrante'));
    });

    return eq;
  };

  const grid = h(
    'div',
    { class: 'eis' },
    h('div', { class: 'ax h ax-br' }),
    h('div', { class: 'ax h ax-br' }, 'Urgente'),
    h('div', { class: 'ax h' }, 'Não urgente'),
    h('div', { class: 'ax v' }, 'Importante'),
    makeQuadrant(QUADRANTS[0]!),
    makeQuadrant(QUADRANTS[1]!),
    h('div', { class: 'ax v' }, 'Pouco importante'),
    makeQuadrant(QUADRANTS[2]!),
    makeQuadrant(QUADRANTS[3]!),
  );

  const legend = h(
    'div',
    { class: 'legend-row' },
    h(
      'span',
      {},
      'Dentro do quadrante, tarefas de projeto em foco sobem e as de projeto pausado descem esmaecidas · Q2 Planejar manda ideias para A fazer',
    ),
    h('span', { class: 'r' }, 'Arraste entre quadrantes para mudar urgência e importância'),
  );

  return [grid, legend];
}

function renderListaView(items: TaskRecord[], ctx: QuadroRenderContext): HTMLElement[] {
  const groups: ReadonlyArray<{ status: TaskStatus; label: string; sub: string }> = [
    { status: 'em-andamento', label: 'Em andamento', sub: '' },
    { status: 'pronto', label: 'A fazer', sub: 'refinadas, podem começar' },
    { status: 'ideia', label: 'Ideia', sub: 'ainda sem critério' },
    { status: 'concluida', label: 'Concluído', sub: 'conferidas e fechadas' },
  ];

  const shown = items.filter((t) => t.status !== 'aguardando-validacao');
  const shownKeys = new Set(shown.map(taskKey));
  for (const k of [...ctx.state.listSel]) {
    if (!shownKeys.has(k)) ctx.state.listSel.delete(k);
  }

  const sort = ctx.state.listSort;
  const cmp = (a: TaskRecord, b: TaskRecord): number => {
    if (!sort) return quadOf(a) - quadOf(b);
    let av: string | number = 0;
    let bv: string | number = 0;
    if (sort.key === 'titulo') {
      av = a.title.toLowerCase();
      bv = b.title.toLowerCase();
    } else if (sort.key === 'dono') {
      av = a.owner;
      bv = b.owner;
    } else if (sort.key === 'quad') {
      av = quadOf(a);
      bv = quadOf(b);
    } else {
      av = Date.parse(a.updated || a.created) || 0;
      bv = Date.parse(b.updated || b.created) || 0;
    }
    const base = av > bv ? 1 : av < bv ? -1 : 0;
    return sort.dir === 'desc' ? -base : base;
  };

  const out: HTMLElement[] = [];
  const selectedTasks = shown.filter((t) => ctx.state.listSel.has(taskKey(t)));

  if (selectedTasks.length > 0) {
    const statusSel = h(
      'select',
      { class: 'select', 'data-bulk': 'status', 'aria-label': 'Mudar etapa' },
      h('option', { value: '' }, 'Mudar etapa…'),
      ...BOARD_COLS.map((c) => h('option', { value: c.id }, c.label)),
    ) as HTMLSelectElement;

    const ownerSel = h(
      'select',
      { class: 'select', 'data-bulk': 'owner', 'aria-label': 'Mudar dono' },
      h('option', { value: '' }, 'Mudar dono…'),
      h('option', { value: 'humano' }, 'Você'),
      h('option', { value: 'agente' }, 'Agente'),
    ) as HTMLSelectElement;

    const quadSel = h(
      'select',
      { class: 'select', 'data-bulk': 'quad', 'aria-label': 'Mudar quadrante' },
      h('option', { value: '' }, 'Mudar quadrante…'),
      ...[1, 2, 3, 4].map((q) => h('option', { value: String(q) }, `Q${q}`)),
    ) as HTMLSelectElement;

    const applyBulk = async (kind: 'status' | 'owner' | 'quad', val: string) => {
      if (!val) return;
      try {
        if (kind === 'quad') {
          const { urgency, importance } = quadToLevels(Number(val) as QuadrantNumber);
          await batchByProject(selectedTasks, (ids) => ({ ids, urgency, importance }));
          await ctx.onMutated();
          showToast(`${selectedTasks.length} atualizada${selectedTasks.length === 1 ? '' : 's'} para Q${val}`);
          return;
        }
        const allowed: TaskRecord[] = [];
        let skipped = 0;
        for (const t of selectedTasks) {
          const nextSt = kind === 'status' ? (val as TaskStatus) : t.status;
          const nextOw = kind === 'owner' ? (val as TaskOwner) : t.owner;
          const chk = moveCheck(t, nextSt, nextOw);
          if (!chk.ok || chk.start) {
            skipped++;
          } else {
            allowed.push(t);
          }
        }
        if (allowed.length) {
          await batchByProject(allowed, (ids) =>
            kind === 'status' ? { ids, status: val as TaskStatus } : { ids, owner: val as TaskOwner },
          );
          await ctx.onMutated();
        }
        showToast(
          `${allowed.length} atualizada${allowed.length === 1 ? '' : 's'}${
            skipped ? ` · ${skipped} pedem ação individual (conferência ou início de agente)` : ''
          }`,
        );
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível aplicar ação em lote');
        await ctx.onMutated();
      }
    };

    statusSel.addEventListener('change', () => void applyBulk('status', statusSel.value));
    ownerSel.addEventListener('change', () => void applyBulk('owner', ownerSel.value));
    quadSel.addEventListener('change', () => void applyBulk('quad', quadSel.value));

    const archiveBtn = h('button', { type: 'button', class: 'btn sec sm', 'data-bulk-archive': 'true' }, 'Arquivar');
    archiveBtn.addEventListener('click', async () => {
      try {
        await batchByProject(selectedTasks, (ids) => ({ ids, discard: true }));
        const count = selectedTasks.length;
        ctx.state.listSel.clear();
        await ctx.onMutated();
        showToast(`${count} arquivada${count === 1 ? '' : 's'}`);
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível arquivar seleção');
        await ctx.onMutated();
      }
    });

    const clearBtn = h('button', { type: 'button', class: 'link r', 'data-bulk-clear': 'true' }, 'Limpar seleção');
    clearBtn.addEventListener('click', () => {
      ctx.state.listSel.clear();
      ctx.onStateChange();
    });

    out.push(
      h(
        'div',
        { class: 'bulk' },
        h('b', {}, `${selectedTasks.length} selecionada${selectedTasks.length > 1 ? 's' : ''}`),
        statusSel,
        ownerSel,
        quadSel,
        archiveBtn,
        clearBtn,
      ),
    );
  }

  const selAll = h('input', {
    type: 'checkbox',
    'data-lsel-all': 'true',
    'aria-label': 'Selecionar todas',
    checked: shown.length > 0 && selectedTasks.length === shown.length,
  }) as HTMLInputElement;
  selAll.addEventListener('change', () => {
    if (selAll.checked) {
      shown.forEach((t) => ctx.state.listSel.add(taskKey(t)));
    } else {
      ctx.state.listSel.clear();
    }
    ctx.onStateChange();
  });

  const makeSortTh = (key: ListSortKey, label: string): HTMLElement => {
    const ariaSort =
      sort && sort.key === key ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none';
    const btn = h('button', { type: 'button', 'data-lsort': key, 'aria-sort': ariaSort }, label);
    btn.addEventListener('click', () => {
      const cur = ctx.state.listSort;
      ctx.state.listSort =
        cur && cur.key === key
          ? cur.dir === 'asc'
            ? { key, dir: 'desc' }
            : null
          : { key, dir: 'asc' };
      ctx.onStateChange();
    });
    return h('th', {}, btn);
  };

  const tbody = h('tbody');

  for (const grp of groups) {
    const list = shown.filter((t) => t.status === grp.status).sort(cmp);
    if (!list.length) continue;

    tbody.append(
      h(
        'tr',
        { class: 'g' },
        h(
          'td',
          { colspan: '6' },
          `${grp.label} `,
          h('span', { class: 'mono grp-count' }, String(list.length)),
          grp.sub ? h('small', {}, grp.sub) : null,
        ),
      ),
    );

    for (const t of list) {
      const key = taskKey(t);
      const q = quadOf(t);
      const checked = ctx.state.listSel.has(key);

      const cb = h('input', {
        type: 'checkbox',
        'data-lsel': t.id,
        'aria-label': `Selecionar ${t.title}`,
        checked,
      }) as HTMLInputElement;
      cb.addEventListener('change', () => {
        if (cb.checked) ctx.state.listSel.add(key);
        else ctx.state.listSel.delete(key);
        ctx.onStateChange();
      });

      const titleCell = h(
        'td',
        { class: 't', tabindex: '0', role: 'button', 'aria-label': `Abrir tarefa ${t.title}`, 'data-card': t.id, 'data-project': t.project },
        h('b', {}, t.title),
        h('small', {}, `${t.project}${t.plan ? ` · plano ${t.plan}` : ''}`),
      );
      titleCell.addEventListener('click', () => ctx.onOpenTask(t));
      titleCell.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ctx.onOpenTask(t); }
      });

      const ownerSel = renderOwnerSelect(t, ctx, 'list');

      const quadSel = h(
        'select',
        { class: 'inl', 'data-lquad': t.id, 'aria-label': `Quadrante de ${t.title}` },
        ...[1, 2, 3, 4].map((x) => h('option', { value: String(x), selected: x === q }, `Q${x}`)),
      ) as HTMLSelectElement;
      quadSel.addEventListener('change', () => {
        const nextQ = Number(quadSel.value) as QuadrantNumber;
        const { urgency, importance } = quadToLevels(nextQ);
        void updateTaskApi(t.project, t.id, { urgency, importance })
          .then(async () => {
            await ctx.onMutated();
            showToast(`Quadrante Q${nextQ} · .dev/tasks/${t.id}.md`);
          })
          .catch((err: Error) => {
            quadSel.value = String(q);
            showToast(err.message || 'Não foi possível alterar quadrante');
          });
      });

      const skillsCell = h('td');
      if (t.skills.length) {
        t.skills.slice(0, 2).forEach((s, i) => {
          if (i > 0) skillsCell.append(document.createTextNode(' '));
          skillsCell.append(h('span', { class: 'skill-chip' }, s.replace(/^builderdev:/, '')));
        });
      } else {
        skillsCell.append(h('span', { class: 'm' }, '—'));
      }

      tbody.append(
        h(
          'tr',
          { class: checked ? 'sel' : '', 'data-row': t.id, 'data-project': t.project },
          h('td', { class: 'ck' }, cb),
          titleCell,
          h('td', {}, ownerSel),
          h('td', {}, quadSel),
          skillsCell,
          h('td', { class: 'm' }, formatTaskWhen(t.updated || t.created, ctx.now)),
        ),
      );
    }
  }

  if (!shown.length) {
    tbody.append(
      h('tr', {}, h('td', { colspan: '6', class: 'm lt-empty' }, 'Nenhuma tarefa corresponde aos filtros atuais.')),
    );
  }

  const table = h(
    'table',
    { class: 'lt' },
    h(
      'thead',
      {},
      h(
        'tr',
        {},
        h('th', { class: 'ck' }, selAll),
        makeSortTh('titulo', 'Tarefa'),
        makeSortTh('dono', 'Dono'),
        makeSortTh('quad', 'Quad.'),
        h('th', {}, 'Skills'),
        makeSortTh('atualizada', 'Atualizada'),
      ),
    ),
    tbody,
  );

  const legend = h(
    'div',
    { class: 'legend-row' },
    h('span', {}, 'Edite dono e quadrante na própria linha · marque várias para editar em lote'),
    h('span', { class: 'r' }, 'Clique no cabeçalho para ordenar'),
  );

  out.push(h('div', { class: 'task-list-scroll', tabindex: 0, 'aria-label': 'Lista de tarefas' }, table), legend);
  return out;
}

/** Renderiza a view `#v-quadro` completa (Lado Tarefas + Lado Projetos). */
export function renderQuadroView(ctx: QuadroRenderContext): void {
  const { host, state } = ctx;
  const isProjectsSide = state.side === 'projetos';
  host.classList.toggle('side-proj', isProjectsSide);
  const breadcrumb = document.getElementById('crumb');
  if (breadcrumb && isProjectsSide) breadcrumb.replaceChildren(h('span', {}, 'Quadro'), h('span', { 'aria-hidden': 'true' }, '/'), h('b', { 'aria-current': 'page' }, 'Projetos'));
  else if (breadcrumb) breadcrumb.replaceChildren(h('b', { 'aria-current': 'page' }, 'Quadro'));

  const wipLimit = ctx.wipLimit ?? DEFAULT_WIP_LIMIT;
  const projectsCtx: ProjectsSideContext = {
    host,
    projMode: state.projMode,
    search: state.search,
    reviewedProjects: state.reviewedProjects,
    scan: ctx.scan,
    tasks: ctx.tasks,
    wipLimit,
    now: ctx.now,
    onSelectMode: (mode) => {
      state.projMode = mode;
      writeQuadroHash(state);
      ctx.onStateChange();
    },
    onOpenProjectTasks: (projectName) => {
      state.side = 'tarefas';
      state.project = projectName;
      state.search = '';
      writeQuadroHash(state);
      ctx.onStateChange();
    },
    onStateChange: ctx.onStateChange,
    onProjectsMutated: ctx.onProjectsMutated,
    onProjectMetasCommitted: ctx.onProjectMetasCommitted,
    onNavigate: ctx.onNavigate,
  };

  const sideTareasBtn = h(
    'button',
    { type: 'button', 'data-qside': 'tarefas', 'aria-pressed': String(!isProjectsSide) },
    'Tarefas',
  );
  sideTareasBtn.addEventListener('click', () => {
    state.side = 'tarefas';
    writeQuadroHash(state);
    ctx.onStateChange();
  });

  const sideProjBtn = h(
    'button',
    { type: 'button', 'data-qside': 'projetos', 'aria-pressed': String(isProjectsSide) },
    'Projetos',
  );
  sideProjBtn.addEventListener('click', () => {
    state.side = 'projetos';
    writeQuadroHash(state);
    ctx.onStateChange();
  });

  const modeSeg = h('div', { class: 'segmented', id: 'quadro-mode', role: 'group', 'aria-label': 'Visão' });
  if (isProjectsSide) {
    const nRev = countPendingReviews(ctx.scan, wipLimit, state.reviewedProjects, ctx.now);
    const pModes: ReadonlyArray<[ProjectViewMode, string]> = [
      ['port', 'Portfólio'],
      ['tempo', 'Linha do tempo'],
      ['rev', 'Revisão'],
    ];
    for (const [id, label] of pModes) {
      const btn = h(
        'button',
        { type: 'button', 'data-pmode': id, 'aria-pressed': String(state.projMode === id) },
        label,
        id === 'rev' && nRev > 0 ? h('span', { class: 'n hum' }, ` ${nRev}`) : null,
      );
      btn.addEventListener('click', () => {
        state.projMode = id;
        writeQuadroHash(state);
        ctx.onStateChange();
      });
      modeSeg.append(btn);
    }
  } else {
    const modes: ReadonlyArray<[QuadroMode, string]> = [
      ['raias', 'KanBan'],
      ['eis', 'Eisenhower'],
      ['lista', 'Lista'],
    ];
    for (const [id, label] of modes) {
      const btn = h(
        'button',
        { type: 'button', 'data-qmode': id, 'aria-pressed': String(state.mode === id) },
        label,
      );
      btn.addEventListener('click', () => {
        state.mode = id;
        writeQuadroHash(state);
        ctx.onStateChange();
        host.querySelector<HTMLElement>(`[data-qmode="${id}"]`)?.focus({ preventScroll: true });
      });
      modeSeg.append(btn);
    }
  }

  const newProjectBtn = h(
    'button',
    { type: 'button', class: 'btn pri only-p', 'data-new-project': 'true' },
    'Novo projeto',
  );
  newProjectBtn.addEventListener('click', () => {
    showToast('Novo projeto: rode builderdev init na pasta do repositório; ele entra em Próximo');
  });

  const baseTasks = filterBoardTasks(ctx.tasks, {
    project: state.project,
    owner: state.owner,
    quad: state.quad,
    search: state.search,
    ignoreQuad: true,
  });
  const subText = isProjectsSide ? renderProjectsSub(projectsCtx) : null;

  const pageHead = h(
    'div',
    { class: 'pagehead' },
    h(
      'div',
      {},
      h(
        'div',
        { class: 'qtitle' },
        h('h1', {}, isProjectsSide ? 'Projetos' : 'Tarefas'),
        isProjectsSide
          ? h('nav', { class: 'agent-tabs', 'aria-label': 'Visões de projetos' },
              h('a', { href: '#/carteira' }, 'Saúde'),
              h('a', { href: '#/quadro?side=projetos', 'aria-current': 'page' }, 'Planejamento'))
          : null,
        h('div', { class: 'segmented side', id: 'quadro-side', role: 'group', 'aria-label': 'Alternar área' }, sideTareasBtn, sideProjBtn),
      ),
      subText,
    ),
    h('div', { class: 'actions' }, modeSeg, newProjectBtn),
  );

  const wasSearchFocused = document.activeElement?.id === 'q-search';
  const searchSelStart = wasSearchFocused ? (document.activeElement as HTMLInputElement).selectionStart : null;
  const searchInput = h('input', {
    id: 'q-search',
    type: 'search',
    value: state.search,
    placeholder: isProjectsSide ? 'Filtrar projetos ou planos' : 'Filtrar tarefas ou skills',
    'aria-label': isProjectsSide ? 'Filtrar projetos' : 'Filtrar tarefas',
    autocomplete: 'off',
    spellcheck: false,
  }) as HTMLInputElement;
  searchInput.addEventListener('input', () => {
    state.search = searchInput.value;
    ctx.onStateChange();
  });

  if (isProjectsSide) {
    const toolbar = h(
      'div',
      { class: 'toolbar' },
      h('div', { class: 'right' }, h('label', { class: 'filter' }, createIcon('search'), searchInput, h('span', { class: 'kbd' }, '/'))),
    );
    const psum = renderProjectsSummary(projectsCtx);
    const stage = h('div', { id: 'quadro-stage' }, ...renderProjectsStage(projectsCtx));
    const card = h('section', { class: 'card quadro-card' }, toolbar, psum, stage);
    host.replaceChildren(pageHead, card);

    if (wasSearchFocused) {
      searchInput.focus();
      if (searchSelStart !== null) {
        searchInput.setSelectionRange(searchSelStart, searchSelStart);
      }
    }
    return;
  }

  // Toolbar (projeto + quadrante + busca)
  const bdProjects = (ctx.scan?.projects ?? []).filter((p) => p.kind === 'builderdev');
  const projNames = new Set<string>(bdProjects.map((p) => p.name));
  for (const t of ctx.tasks) projNames.add(t.project);

  const projSelect = h(
    'select',
    { class: 'select', id: 'q-proj', 'aria-label': 'Projeto' },
    h('option', { value: 'todos', selected: state.project === 'todos' }, 'Todos os projetos'),
    ...[...projNames].sort().map((name) =>
      h('option', { value: name, selected: state.project === name }, name),
    ),
  ) as HTMLSelectElement;
  if (state.project !== 'todos' && !projNames.has(state.project)) {
    state.project = 'todos';
    projSelect.value = 'todos';
    writeQuadroHash(state);
  }
  projSelect.addEventListener('change', () => {
    state.project = projSelect.value;
    writeQuadroHash(state);
    ctx.onStateChange();
  });

  const ownerSelect = h('select', { class: 'select', id: 'q-owner', 'aria-label': 'Filtrar por responsável' },
    h('option', { value: 'todos', selected: state.owner === 'todos' }, 'Todos os responsáveis'),
    h('option', { value: 'humano', selected: state.owner === 'humano' }, 'Você'),
    h('option', { value: 'agente', selected: state.owner === 'agente' }, 'Agente'),
  ) as HTMLSelectElement;
  ownerSelect.addEventListener('change', () => {
    state.owner = ownerSelect.value as QuadroState['owner'];
    writeQuadroHash(state);
    ctx.onStateChange();
    host.querySelector<HTMLElement>('#q-owner')?.focus();
  });

  const openBase = baseTasks.filter((t) => t.status !== 'concluida');
  const quadSeg = h('div', { class: 'segmented', id: 'q-quad', role: 'group', 'aria-label': 'Quadrante' });
  const allQuadBtn = h(
    'button',
    { type: 'button', 'data-qquad': 'todos', 'aria-pressed': String(state.quad === 'todos') },
    'Todos',
  );
  const selectQuadrant = (value: QuadFilter) => {
    state.quad = value;
    writeQuadroHash(state);
    ctx.onStateChange();
    host.querySelector<HTMLButtonElement>(`[data-qquad="${value}"]`)?.focus({ preventScroll: true });
  };
  allQuadBtn.addEventListener('click', () => selectQuadrant('todos'));
  quadSeg.append(allQuadBtn);

  for (const { q, name } of QUADRANTS) {
    const value: QuadFilter = `${q}`;
    const count = openBase.filter((task) => quadOf(task) === q).length;
    const btn = h(
      'button',
      {
        type: 'button',
        'data-qquad': value,
        'aria-pressed': String(state.quad === value),
        'aria-label': `Q${q} · ${name} · ${count} ${count === 1 ? 'tarefa' : 'tarefas'}`,
      },
      h('span', {}, `Q${q}`),
      h('span', { class: 'quadrant-filter-label', 'aria-hidden': 'true' }, name),
      h('span', { class: 'n' }, String(count)),
    );
    btn.addEventListener('click', () => selectQuadrant(value));
    quadSeg.append(btn);
  }

  const hasFilters = state.project !== 'todos' || state.owner !== 'todos' || state.quad !== 'todos' || Boolean(state.search.trim());
  const clear = hasFilters ? h('button', { type: 'button', class: 'link' }, 'Limpar filtros') : null;
  clear?.addEventListener('click', () => {
    Object.assign(state, { project: 'todos', owner: 'todos', quad: 'todos', search: '' });
    writeQuadroHash(state);
    ctx.onStateChange();
    host.querySelector<HTMLElement>('#q-proj')?.focus();
  });
  const toolbar = h(
    'div',
    { class: 'toolbar' },
    projSelect,
    ownerSelect,
    h('div', { class: 'quadrant-filter-slot' }, quadSeg),
    clear,
    h('div', { class: 'right' }, h('label', { class: 'filter' }, createIcon('search'), searchInput, h('span', { class: 'kbd' }, '/'))),
  );

  const visible = filterBoardTasks(ctx.tasks, {
    project: state.project,
    owner: state.owner,
    quad: state.quad,
    search: state.search,
  });

  const band = renderWaitingBand(visible, ctx);
  const stage = h('div', { id: 'quadro-stage' });
  const stageChildren =
    state.mode === 'eis'
      ? renderEisenhowerView(visible, ctx)
      : state.mode === 'lista'
        ? renderListaView(visible, ctx)
        : renderKanbanView(visible, ctx);
  stage.replaceChildren(...stageChildren);

  const card = h('section', { class: 'card quadro-card' }, toolbar, band, stage);
  host.replaceChildren(pageHead, card);

  if (wasSearchFocused) {
    searchInput.focus();
    if (searchSelStart !== null) {
      searchInput.setSelectionRange(searchSelStart, searchSelStart);
    }
  }
}
