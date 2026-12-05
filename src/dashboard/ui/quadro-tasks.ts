import {
  type BatchTasksPayload,
  type Scan,
  type TaskOwner,
  type TaskRecord,
  type TaskStatus,
  type WipLimit,
  batchTasksApi,
  createTaskApi,
  promoteTaskApi,
  reviewTaskApi,
  updateTaskApi,
} from './api';
import { h } from './dom';
import { createIcon } from './icons';
import { openContextMenu, showAsk, showToast } from './overlays';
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
  meterStepClass,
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

export interface QuadroState {
  side: QuadroSide;
  mode: QuadroMode;
  projMode: ProjectViewMode;
  project: string;
  quad: QuadFilter;
  search: string;
  listSort: ListSort;
  listSel: Set<string>;
  reviewedProjects: Set<string>;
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
  onProjectsMutated: () => Promise<void>;
  onOpenTask: (task: TaskRecord) => void;
  onOpenReviewSequence: () => void;
  onOpenCapture: (defaultProject?: string) => void;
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
    quad: quad === '1' || quad === '2' || quad === '3' || quad === '4' ? quad : 'todos',
    search: '',
    listSort: null,
    listSel: new Set<string>(),
    reviewedProjects: new Set<string>(),
  };
}

/** Lê parâmetros `qmode`, `pmode`, `side`, `proj`, `quad` do hash (`#/quadro?...`). */
export function readQuadroHash(st: QuadroState, hash: string): void {
  const query = hash.split('?')[1];
  if (!query) return;
  const params = new URLSearchParams(query);
  const qmode = params.get('qmode');
  if (qmode === 'raias' || qmode === 'eis' || qmode === 'lista') st.mode = qmode;
  const pmode = params.get('pmode');
  if (pmode === 'port' || pmode === 'tempo' || pmode === 'rev') st.projMode = pmode;
  const side = params.get('side');
  if (side === 'tarefas' || side === 'projetos') st.side = side;
  const proj = params.get('proj');
  if (proj) st.project = proj;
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
    if (st.quad !== 'todos') params.set('quad', st.quad);
  }
  const q = params.toString();
  const next = `#/quadro${q ? `?${q}` : ''}`;
  if (location.hash !== next) history.replaceState(null, '', next);
}

let draggedTask: TaskRecord | null = null;

function clearDropIndicators(root: ParentNode, keep?: Element | null): void {
  for (const node of root.querySelectorAll('.over, .deny')) {
    if (node !== keep) node.classList.remove('over', 'deny');
  }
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
  for (const [project, ids] of byProject) {
    await batchTasksApi(project, payloadForProject(ids));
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
  const runMove = async (startedAgent: boolean) => {
    try {
      if (sameCell && cellTasksForReorder) {
        const updates = computeReorderUpdates(cellTasksForReorder, task, beforeKey ?? null);
        if (!updates.length) return;
        const previousOrders = updates.map((u) => u.task.order);
        updates.forEach((u) => {
          u.task.order = u.order;
        });
        ctx.onStateChange();
        try {
          const results = await Promise.all(
            updates.map((u) => updateTaskApi(u.task.project, u.task.id, { order: u.order })),
          );
          results.forEach((res, idx) => {
            Object.assign(updates[idx]!.task, res.task);
          });
          ctx.onStateChange();
          showToast(`Prioridade ajustada em ${TASK_STATUS_LABELS[nextStatus]}`);
        } catch (err) {
          updates.forEach((u, idx) => {
            u.task.order = previousOrders[idx];
          });
          ctx.onStateChange();
          throw err;
        }
        return;
      }

      const patch: { status?: TaskStatus; owner?: TaskOwner; order?: number } = {};
      if (task.status !== nextStatus) patch.status = nextStatus;
      if (task.owner !== nextOwner) patch.owner = nextOwner;

      await updateTaskApi(task.project, task.id, patch);

      if (cellTasksForReorder && beforeKey) {
        const movedCopy: TaskRecord = { ...task, status: nextStatus, owner: nextOwner };
        const updates = computeReorderUpdates([...cellTasksForReorder, movedCopy], movedCopy, beforeKey);
        for (const u of updates) {
          await updateTaskApi(u.task.project, u.task.id, { order: u.order });
        }
      }

      await ctx.onMutated();
      if (startedAgent) {
        showToast(
          `Tarefa marcada em andamento para o agente em .dev/tasks/${task.id}.md · execução automática via ACP chega na Fase 2`,
        );
      } else if (task.status !== nextStatus) {
        showToast(`Movida para ${TASK_STATUS_LABELS[nextStatus]} · .dev/tasks/${task.id}.md`);
      } else if (task.owner !== nextOwner) {
        showToast(`Dono agora: ${nextOwner === 'agente' ? 'agente' : 'você'}`);
      }
    } catch (err) {
      onAbort?.();
      showToast((err as Error).message || 'Não foi possível mover a tarefa');
    }
  };

  if (chk.start) {
    showAsk({
      title: 'Iniciar o agente nesta tarefa?',
      body: `"${task.title}" vai para Em andamento para o agente em .dev/tasks/${task.id}.md. A execução automática via ACP chega na Fase 2.`,
      okLabel: 'Iniciar agente',
      onConfirm: () => runMove(true),
      onCancel: () => onAbort?.(),
    });
    return;
  }

  await runMove(false);
}

function openTaskCardMenu(anchor: HTMLElement, task: TaskRecord, ctx: QuadroRenderContext): void {
  const currentQ = quadOf(task);
  openContextMenu(anchor, [
    { type: 'label', text: 'Dono' },
    {
      type: 'item',
      label: task.owner === 'agente' ? 'Passar para você' : 'Passar para o agente',
      hint: task.owner === 'agente' ? 'agente → você' : 'você → agente',
      onSelect: () => {
        void applyTaskMove(ctx, task, task.status, task.owner === 'agente' ? 'humano' : 'agente');
      },
    },
    { type: 'label', text: 'Quadrante' },
    {
      type: 'quadRow',
      current: currentQ,
      onSelect: (q) => {
        if (q === currentQ) return;
        const { urgency, importance } = quadToLevels(q);
        void updateTaskApi(task.project, task.id, { urgency, importance })
          .then(async () => {
            await ctx.onMutated();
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

function renderWaitingBand(baseTasks: TaskRecord[], ctx: QuadroRenderContext): HTMLElement {
  const waiting = baseTasks.filter((t) => t.status === 'aguardando-validacao');
  const totalReviews =
    ctx.tasks.filter((t) => t.status === 'aguardando-validacao').length + (ctx.scan?.awaiting.length ?? 0);

  const band = h('div', { class: waiting.length ? 'band' : 'band empty', id: 'q-band' });

  // Regra §4.3: soltar qualquer card na faixa "Aguardando você" é bloqueado com toast explicativo.
  band.addEventListener('dragover', (ev) => {
    if (!draggedTask) return;
    ev.preventDefault();
    clearDropIndicators(ctx.host, band);
    band.classList.add('deny');
  });
  band.addEventListener('dragleave', (ev) => {
    if (!band.contains(ev.relatedTarget as Node | null)) {
      band.classList.remove('deny');
    }
  });
  band.addEventListener('drop', (ev) => {
    if (!draggedTask) return;
    ev.preventDefault();
    band.classList.remove('deny');
    draggedTask = null;
    showToast('Só um agente põe uma tarefa em Aguardando você, quando entrega.');
  });

  if (!waiting.length) {
    band.append(document.createTextNode('Nada aguardando sua conferência.'));
    if (totalReviews > 0) {
      const seqBtn = h(
        'button',
        { type: 'button', class: 'link r', 'data-review-seq': 'true' },
        'Conferir em sequência ',
        h('span', { class: 'kbd' }, 'R'),
      );
      seqBtn.addEventListener('click', () => ctx.onOpenReviewSequence());
      band.append(seqBtn);
    }
    return band;
  }

  const head = h(
    'div',
    { class: 'band-h' },
    h('i', { class: 'led e', 'aria-hidden': 'true' }),
    'Aguardando você ',
    h('span', { class: 'n' }, String(waiting.length)),
    h('span', { class: 'sub' }, 'agentes entregaram · só você conclui'),
  );

  if (totalReviews > 0) {
    const seqBtn = h(
      'button',
      { type: 'button', class: 'link r', 'data-review-seq': 'true' },
      'Conferir em sequência ',
      h('span', { class: 'kbd' }, 'R'),
    );
    seqBtn.addEventListener('click', () => ctx.onOpenReviewSequence());
    head.append(seqBtn);
  }

  const row = h(
    'div',
    { class: 'band-row' },
    ...waiting.map((t) => {
      const q = quadOf(t);
      const rejectBtn = h(
        'button',
        { type: 'button', class: 'btn sec sm', 'data-reject': t.id },
        'Rejeitar',
      );
      rejectBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        showAsk({
          title: 'Rejeitar e devolver ao agente?',
          body: `"${t.title}" volta para Em andamento com o motivo abaixo.`,
          okLabel: 'Devolver',
          input: true,
          requireInput: true,
          emptyInputMessage: 'Digite o motivo da rejeição',
          onConfirm: async (motivo) => {
            try {
              await reviewTaskApi(t.project, t.id, 'reject', motivo);
              await ctx.onMutated();
              showToast(`Devolvida ao agente com motivo · ${t.id}`);
            } catch (err) {
              showToast((err as Error).message || 'Não foi possível rejeitar');
            }
          },
        });
      });

      const conferBtn = h(
        'button',
        { type: 'button', class: 'btn go sm', 'data-confer': t.id },
        'Conferir',
      ) as HTMLButtonElement;
      conferBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        conferBtn.disabled = true;
        try {
          await reviewTaskApi(t.project, t.id, 'approve');
          await ctx.onMutated();
          showToast(`Tarefa concluída · ${t.id}`);
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível concluir');
          conferBtn.disabled = false;
        }
      });

      const card = h(
        'article',
        {
          class: 'tc waitc',
          'data-card': t.id,
          'data-project': t.project,
        },
        h(
          'div',
          { class: 'body' },
          h(
            'div',
            { class: 'top' },
            h('i', { class: 'pdot e', 'aria-hidden': 'true' }),
            `${t.project} · ${t.plan ? `plano ${t.plan}` : 'tarefa leve'}`,
            h('span', { class: `qb${q === 1 ? ' q1' : ''}` }, `Q${q}`),
          ),
          h('h4', {}, t.title),
          h('div', { class: 'note' }, taskSummaryLine(t)),
        ),
        h('div', { class: 'act' }, rejectBtn, conferBtn),
      );
      card.addEventListener('click', (ev) => {
        if ((ev.target as HTMLElement | null)?.closest('button')) return;
        ctx.onOpenTask(t);
      });
      return card;
    }),
  );

  band.append(head, row);
  return band;
}

function renderTaskCard(t: TaskRecord, ctx: QuadroRenderContext): HTMLElement {
  const q = quadOf(t);
  const paused = projectPriorityOf(ctx.scan, t.project) === 'pausado';

  if (t.status === 'concluida') {
    const mini = h(
      'article',
      {
        class: `tc mini${paused ? ' dim' : ''}`,
        draggable: 'true',
        'data-card': t.id,
        'data-project': t.project,
      },
      h('div', { class: 'top' }, h('i', { class: 'pdot', 'aria-hidden': 'true' }), t.project),
      h('h4', {}, t.title),
    );
    attachCardInteractions(mini, t, ctx);
    return mini;
  }

  const moreBtn = h(
    'button',
    { type: 'button', class: 'more', 'data-cmenu': t.id, 'aria-label': 'Mais ações' },
    createIcon('more'),
  );
  moreBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openTaskCardMenu(moreBtn, t, ctx);
  });

  const skillsNodes = t.skills.slice(0, 2).map((s) =>
    h('span', { class: 'skill-chip' }, s.replace(/^builderdev:/, '')),
  );
  const planNode = t.plan
    ? h('span', { class: 'plan' }, createIcon('plan'), t.plan)
    : null;
  const when = formatTaskWhen(t.updated || t.created, ctx.now);

  const foot =
    skillsNodes.length || planNode || when
      ? h('div', { class: 'ft' }, planNode, ...skillsNodes, when ? h('span', { class: 'when' }, when) : null)
      : null;

  const quickButtons: HTMLElement[] = [];
  if (t.status === 'pronto') {
    const startBtn = h('button', { type: 'button', class: 'btn sec sm', 'data-q-start': t.id }, 'Iniciar');
    startBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      void applyTaskMove(ctx, t, 'em-andamento', t.owner);
    });
    quickButtons.push(startBtn);
  }
  if (t.owner === 'humano' && t.status !== 'em-andamento') {
    const delBtn = h('button', { type: 'button', class: 'btn ghost sm', 'data-q-delegate': t.id }, 'Delegar');
    delBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (t.status === 'pronto') {
        void applyTaskMove(ctx, t, 'em-andamento', 'agente');
      } else {
        void applyTaskMove(ctx, t, t.status, 'agente');
      }
    });
    quickButtons.push(delBtn);
  }

  const openButton = h('button', { type: 'button', class: 'task-open', 'aria-label': `Abrir tarefa ${t.title}` }, t.title);
  openButton.addEventListener('click', () => ctx.onOpenTask(t));
  const card = h(
    'article',
    {
      class: `tc${paused ? ' dim' : ''}`,
      draggable: 'true',
      'data-card': t.id,
      'data-project': t.project,
    },
    moreBtn,
    h(
      'div',
      { class: 'top' },
      h('i', { class: 'pdot', 'aria-hidden': 'true' }),
      t.project,
      h('span', { class: `qb${q === 1 ? ' q1' : ''}` }, `Q${q}`),
    ),
    h('h4', {}, openButton),
    foot,
    quickButtons.length ? h('div', { class: 'quick' }, ...quickButtons) : null,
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
    clearDropIndicators(ctx.host);
    draggedTask = null;
  });
}

function renderKanbanView(items: TaskRecord[], ctx: QuadroRenderContext): HTMLElement[] {
  const board = h('div', { class: 'board' });
  board.append(h('div', { class: 'colh corner' }));

  for (const col of BOARD_COLS) {
    const count = items.filter((t) => t.status === col.id).length;
    board.append(
      h(
        'div',
        { class: 'colh' },
        col.label,
        col.id === 'em-andamento' ? h('span', { class: 'wip' }, 'lim. 3') : null,
        h('span', { class: 'n' }, String(count)),
        col.sub ? h('span', { class: 'sub' }, col.sub) : null,
      ),
    );
  }

  const lanes: ReadonlyArray<{ owner: TaskOwner; label: string; icon: 'user' | 'bot' }> = [
    { owner: 'humano', label: 'Você', icon: 'user' },
    { owner: 'agente', label: 'Agentes', icon: 'bot' },
  ];

  const bdProjects = (ctx.scan?.projects ?? []).filter((p) => p.kind === 'builderdev');

  lanes.forEach((lane, laneIdx) => {
    if (laneIdx > 0) board.append(h('div', { class: 'lane-sep' }));
    const mine = items.filter(
      (t) => t.owner === lane.owner && t.status !== 'concluida' && t.status !== 'aguardando-validacao',
    );
    const doing = mine.filter((t) => t.status === 'em-andamento').length;

    const laneHeader = h(
      'div',
      { class: `lane-h${lane.owner === 'agente' ? ' ag' : ''}` },
      h('div', { class: 'who' }, h('span', { class: 'av' }, createIcon(lane.icon)), lane.label),
      h(
        'small',
        {},
        `${mine.length} aberta${mine.length === 1 ? '' : 's'}`,
        h('br'),
        `${doing} em andamento`,
      ),
      h(
        'div',
        { class: 'meter', title: `${doing} em andamento / limite 3` },
        h('i', { class: `${lane.owner === 'agente' ? 'a ' : ''}${meterStepClass(doing, 3)}` }),
      ),
    );
    board.append(laneHeader);

    for (const col of BOARD_COLS) {
      const cellItems = sortKanbanCell(
        items.filter((t) => t.status === col.id && t.owner === lane.owner),
        ctx.scan,
      );
      const cell = h('div', {
        class: `cell${col.id === 'concluida' ? ' done' : ''}`,
        'data-drop': `${col.id}|${lane.owner}`,
      });

      if (col.id === 'ideia' && lane.owner === 'humano') {
        const quickInput = h('input', {
          id: 'k-quick-in',
          type: 'text',
          placeholder: 'Ideia rápida… ↵',
          'aria-label': 'Adicionar ideia rápida',
          autocomplete: 'off',
        }) as HTMLInputElement;
        const quickForm = h('form', { class: 'capture', id: 'k-quick-form' }, createIcon('plus'), quickInput);
        quickForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const title = quickInput.value.trim();
          if (!title) return;
          const targetProject =
            ctx.state.project !== 'todos' ? ctx.state.project : bdProjects[0]?.name ?? '';
          if (!targetProject) {
            showToast('Nenhum projeto BuilderDev encontrado na pasta raiz');
            return;
          }
          quickInput.disabled = true;
          try {
            const res = await createTaskApi(targetProject, {
              title,
              status: 'ideia',
              owner: 'humano',
              urgency: 'baixa',
              importance: 'baixa',
            });
            quickInput.value = '';
            await ctx.onMutated();
            showToast(`Ideia salva em ${targetProject} · .dev/tasks/${res.task.id}.md`);
          } catch (err) {
            showToast((err as Error).message || 'Não foi possível criar a ideia');
          } finally {
            quickInput.disabled = false;
          }
        });
        cell.append(quickForm);
      }

      for (const t of cellItems) {
        cell.append(renderTaskCard(t, ctx));
      }

      if (!cellItems.length && col.id === 'concluida') {
        cell.append(h('div', { class: 'lane-done' }, 'Chega aqui depois da sua conferência ↑'));
      }

      cell.addEventListener('dragover', (ev) => {
        if (!draggedTask) return;
        ev.preventDefault();
        clearDropIndicators(ctx.host, cell);
        const chk = moveCheck(draggedTask, col.id, lane.owner);
        cell.classList.toggle('deny', !chk.ok);
        cell.classList.toggle('over', chk.ok);
      });

      cell.addEventListener('drop', (ev) => {
        if (!draggedTask) return;
        ev.preventDefault();
        const moving = draggedTask;
        draggedTask = null;
        clearDropIndicators(ctx.host);

        const targetCard = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-card]');
        const overKey =
          targetCard?.dataset.project && targetCard.dataset.card
            ? `${targetCard.dataset.project}\0${targetCard.dataset.card}`
            : null;
        const movingKey = taskKey(moving);
        const beforeKey = overKey && overKey !== movingKey ? overKey : null;

        if (col.id === moving.status && lane.owner === moving.owner) {
          if (overKey === movingKey) return;
          if (!beforeKey) {
            const lastItem = cellItems[cellItems.length - 1];
            if (!lastItem || taskKey(lastItem) === movingKey) return;
          }
        }
        void applyTaskMove(ctx, moving, col.id, lane.owner, cellItems, beforeKey);
      });

      board.append(cell);
    }
  });

  const legend = h(
    'div',
    { class: 'legend-row' },
    h('span', { class: 'row' }, h('span', { class: 'qb q1' }, 'Q1'), ' quadrante Eisenhower'),
    h(
      'span',
      { class: 'r' },
      'Arraste para mudar etapa, dono ou prioridade · tarefa de agente só conclui pela conferência',
    ),
  );

  return [board, legend];
}

function renderEisenhowerView(items: TaskRecord[], ctx: QuadroRenderContext): HTMLElement[] {
  const open = items.filter(
    (t) => t.status !== 'concluida' && t.status !== 'aguardando-validacao' && t.status !== 'descartada',
  );

  const quads: ReadonlyArray<{ q: QuadrantNumber; name: string; sub: string; cls: string }> = [
    { q: 1, name: 'Fazer agora', sub: 'urgente e importante', cls: 'q1 b-r b-b' },
    { q: 2, name: 'Agendar', sub: 'importante, sem pressa', cls: 'b-b' },
    { q: 3, name: 'Delegar', sub: 'urgente, pouco importante', cls: 'b-r' },
    { q: 4, name: 'Descartar ou adiar', sub: 'nem urgente nem importante', cls: '' },
  ];

  const makeQuadrant = (spec: (typeof quads)[number]): HTMLElement => {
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
          }
        });
        batchBtn = btn;
      }
    } else if (spec.q === 3) {
      const mine = list.filter((t) => t.owner === 'humano');
      if (mine.length) {
        const btn = h(
          'button',
          { type: 'button', class: 'btn sec sm', 'data-eis-delegate': 'true' },
          `Delegar ${mine.length} ao agente`,
        );
        btn.addEventListener('click', async () => {
          try {
            const inProgress = mine.filter((t) => t.status === 'em-andamento');
            const others = mine.filter((t) => t.status !== 'em-andamento');
            if (inProgress.length) {
              await batchByProject(inProgress, (ids) => ({ ids, owner: 'agente', status: 'pronto' }));
            }
            if (others.length) {
              await batchByProject(others, (ids) => ({ ids, owner: 'agente' }));
            }
            await ctx.onMutated();
            showToast(
              `${mine.length} tarefa${mine.length > 1 ? 's' : ''} de Q3 delegada${mine.length > 1 ? 's' : ''} ao agente`,
            );
          } catch (err) {
            showToast((err as Error).message || 'Não foi possível delegar Q3');
          }
        });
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
          h('span', { class: 't' }, t.title, h('small', {}, ...smallNodes)),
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
      clearDropIndicators(ctx.host, eq);
      eq.classList.add('over');
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    });

    eq.addEventListener('drop', (ev) => {
      if (!draggedTask) return;
      ev.preventDefault();
      const moving = draggedTask;
      draggedTask = null;
      clearDropIndicators(ctx.host);
      if (quadOf(moving) === spec.q) return;
      const { urgency, importance } = quadToLevels(spec.q);
      void updateTaskApi(moving.project, moving.id, { urgency, importance })
        .then(async () => {
          await ctx.onMutated();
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
    makeQuadrant(quads[0]!),
    makeQuadrant(quads[1]!),
    h('div', { class: 'ax v' }, 'Pouco importante'),
    makeQuadrant(quads[2]!),
    makeQuadrant(quads[3]!),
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

      const ownerSel = h(
        'select',
        { class: 'inl', 'data-lowner': t.id, 'aria-label': `Dono de ${t.title}` },
        h('option', { value: 'humano', selected: t.owner === 'humano' }, 'Você'),
        h('option', { value: 'agente', selected: t.owner === 'agente' }, 'Agente'),
      ) as HTMLSelectElement;
      ownerSel.addEventListener('change', () => {
        const nextOwner = ownerSel.value as TaskOwner;
        void applyTaskMove(ctx, t, t.status, nextOwner, undefined, undefined, () => {
          ownerSel.value = t.owner;
        });
      });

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

  out.push(table, legend);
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
      });
      modeSeg.append(btn);
    }
  }

  const newTaskBtn = h(
    'button',
    { type: 'button', class: 'btn pri only-t', 'data-capture': 'true' },
    'Nova tarefa ',
    h('span', { class: 'kbd' }, 'N'),
  );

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
    quad: state.quad,
    search: state.search,
    ignoreQuad: true,
  });
  const waitingCount = baseTasks.filter((t) => t.status === 'aguardando-validacao').length;
  const agentWorkCount = baseTasks.filter(
    (t) => t.owner === 'agente' && (t.status === 'pronto' || t.status === 'em-andamento'),
  ).length;

  const subText = isProjectsSide
    ? renderProjectsSub(projectsCtx)
    : h(
        'p',
        { id: 'q-sub' },
        `${baseTasks.length} ${baseTasks.length === 1 ? 'item' : 'itens'} em `,
        h('span', { class: 'mono' }, '.dev/tasks/'),
        ` · ${waitingCount} aguardando sua conferência · agentes com ${agentWorkCount} em execução ou fila`,
      );

  const pageHead = h(
    'div',
    { class: 'pagehead' },
    h(
      'div',
      {},
      h(
        'div',
        { class: 'qtitle' },
        h('h1', {}, 'Quadro'),
        h('div', { class: 'segmented side', id: 'quadro-side', role: 'group', 'aria-label': 'Planejar' }, sideTareasBtn, sideProjBtn),
      ),
      subText,
    ),
    h('div', { class: 'actions' }, modeSeg, newTaskBtn, newProjectBtn),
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
  }
  projSelect.addEventListener('change', () => {
    state.project = projSelect.value;
    writeQuadroHash(state);
    ctx.onStateChange();
  });

  const openBase = baseTasks.filter((t) => t.status !== 'concluida');
  const quadSeg = h('div', { class: 'segmented', id: 'q-quad', role: 'group', 'aria-label': 'Quadrante' });
  const allQuadBtn = h(
    'button',
    { type: 'button', 'data-qquad': 'todos', 'aria-pressed': String(state.quad === 'todos') },
    'Todos',
  );
  allQuadBtn.addEventListener('click', () => {
    state.quad = 'todos';
    writeQuadroHash(state);
    ctx.onStateChange();
  });
  quadSeg.append(allQuadBtn);

  for (const q of [1, 2, 3, 4] as const) {
    const cnt = openBase.filter((t) => quadOf(t) === q).length;
    const btn = h(
      'button',
      { type: 'button', 'data-qquad': String(q), 'aria-pressed': String(state.quad === String(q)) },
      `Q${q} `,
      h('span', { class: 'n' }, String(cnt)),
    );
    btn.addEventListener('click', () => {
      state.quad = String(q) as QuadFilter;
      writeQuadroHash(state);
      ctx.onStateChange();
    });
    quadSeg.append(btn);
  }

  const toolbar = h(
    'div',
    { class: 'toolbar' },
    projSelect,
    quadSeg,
    h('div', { class: 'right' }, h('label', { class: 'filter' }, createIcon('search'), searchInput, h('span', { class: 'kbd' }, '/'))),
  );

  const visible = filterBoardTasks(ctx.tasks, {
    project: state.project,
    quad: state.quad,
    search: state.search,
  });

  const band = renderWaitingBand(baseTasks, ctx);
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
