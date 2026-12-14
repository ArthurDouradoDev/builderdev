import {
  type AwaitingItem,
  type Scan,
  type TaskLevel,
  type TaskOwner,
  type TaskRecord,
  type TaskStatus,
  approvePhase,
  promoteTaskApi,
  rejectPhase,
  reviewTaskApi,
  updateTaskApi,
} from './api';
import { h } from './dom';
import { closeDrawer, openDrawer, showAsk, showToast } from './overlays';
import {
  TASK_STATUS_LABELS,
  formatTaskWhen,
  moveCheck,
  quadOf,
  taskSummaryLine,
} from './quadro-model';
import type { Route } from './router';

export interface TaskDrawerContext {
  scan: Scan | null;
  onMutated: () => Promise<void>;
  onNavigate: (route: Route) => void;
}

export interface ReviewSequenceContext extends TaskDrawerContext {
  getTasks: () => TaskRecord[];
  getScan: () => Scan | null;
}

type ReviewEntry =
  | { kind: 'task'; task: TaskRecord }
  | { kind: 'phase'; phase: AwaitingItem };

const EDITABLE_STATUSES: readonly TaskStatus[] = [
  'ideia',
  'pronto',
  'em-andamento',
  'aguardando-validacao',
  'concluida',
];

function parseSkillsText(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const clean = part.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/** Abre a gaveta de detalhe editável de uma tarefa em `.dev/tasks/<slug>.md`. */
export function openTaskDrawer(task: TaskRecord, ctx: TaskDrawerContext): void {
  const titleInput = h('input', {
    id: 'dt-title',
    type: 'text',
    value: task.title,
    'aria-label': 'Título da tarefa',
  }) as HTMLInputElement;

  const statusSelect = h(
    'select',
    { id: 'dt-status', 'aria-label': 'Status' },
    ...EDITABLE_STATUSES.map((st) =>
      h('option', { value: st, selected: st === task.status }, TASK_STATUS_LABELS[st]),
    ),
  ) as HTMLSelectElement;

  const ownerSelect = h(
    'select',
    { id: 'dt-owner', 'aria-label': task.status === 'ideia' ? 'Triagem' : 'Responsável',
      disabled: !moveCheck(task, task.status, task.owner === 'agente' ? 'humano' : 'agente').ok },
    h('option', { value: 'humano', selected: task.owner === 'humano' }, 'Você'),
    h('option', { value: 'agente', selected: task.owner === 'agente' }, 'Agente'),
  ) as HTMLSelectElement;

  const urgSelect = h(
    'select',
    { id: 'dt-urg', 'aria-label': 'Urgência' },
    h('option', { value: 'alta', selected: task.urgency === 'alta' }, 'Alta'),
    h('option', { value: 'baixa', selected: task.urgency === 'baixa' }, 'Baixa'),
  ) as HTMLSelectElement;

  const impSelect = h(
    'select',
    { id: 'dt-imp', 'aria-label': 'Importância' },
    h('option', { value: 'alta', selected: task.importance === 'alta' }, 'Alta'),
    h('option', { value: 'baixa', selected: task.importance === 'baixa' }, 'Baixa'),
  ) as HTMLSelectElement;

  const descInput = h('textarea', {
    id: 'dt-desc',
    'aria-label': 'Contexto',
    placeholder: 'Contexto e critérios da tarefa…',
  }) as HTMLTextAreaElement;
  descInput.value = task.body ?? '';

  const skillsInput = h('input', {
    id: 'dt-skills',
    type: 'text',
    value: task.skills.join(', '),
    placeholder: 'Ex.: builderdev:build, design',
    'aria-label': 'Skills vinculadas',
  }) as HTMLInputElement;

  const chipsWrap = h('div', { class: 'chips-row', id: 'dt-skill-chips' });
  const renderSkillChips = () => {
    const current = parseSkillsText(skillsInput.value);
    chipsWrap.replaceChildren(
      ...current.map((skill) => {
        const chip = h(
          'button',
          { type: 'button', class: 'chip', 'aria-pressed': 'true', title: `Remover ${skill}` },
          `${skill} ×`,
        );
        chip.addEventListener('click', () => {
          const next = parseSkillsText(skillsInput.value).filter((s) => s !== skill);
          skillsInput.value = next.join(', ');
          renderSkillChips();
        });
        return chip;
      }),
    );
  };
  skillsInput.addEventListener('input', renderSkillChips);
  renderSkillChips();

  const bodyNodes: HTMLElement[] = [
    h('div', { class: 'field' }, h('label', { for: 'dt-title' }, 'Título'), titleInput),
    h(
      'div',
      { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', { for: 'dt-status' }, 'Status'), statusSelect),
      h('div', { class: 'field' }, h('label', { for: 'dt-owner' }, task.status === 'ideia' ? 'Triagem' : 'Responsável'), ownerSelect),
      h('div', { class: 'field' }, h('label', { for: 'dt-urg' }, 'Urgência'), urgSelect),
      h('div', { class: 'field' }, h('label', { for: 'dt-imp' }, 'Importância'), impSelect),
    ),
    h('div', { class: 'field' }, h('label', { for: 'dt-desc' }, 'Contexto'), descInput),
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'dt-skills' }, 'Skills vinculadas (separadas por vírgula)'),
      skillsInput,
      chipsWrap,
    ),
  ];

  if (task.rejectionReason) {
    bodyNodes.push(
      h(
        'div',
        { class: 'agent-note' },
        h('b', {}, 'Motivo da última rejeição: '),
        task.rejectionReason,
      ),
    );
  }

  if (task.plan) {
    const openPlanBtn = h('button', { type: 'button', class: 'link' }, 'Abrir plano →');
    openPlanBtn.addEventListener('click', () => {
      closeDrawer();
      ctx.onNavigate({ view: 'plan', name: task.project, plan: task.plan!, phase: null });
    });
    bodyNodes.push(
      h(
        'div',
        { class: 'agent-note' },
        h('b', {}, 'Plano vinculado: '),
        h('span', { class: 'mono' }, task.plan),
        ' · ',
        openPlanBtn,
      ),
    );
  }

  const saveBtn = h(
    'button',
    { type: 'button', class: 'btn pri sm', 'data-save-task': task.id },
    'Salvar',
  ) as HTMLButtonElement;

  const commitUpdate = async (
    nextStatus: TaskStatus,
    nextOwner: TaskOwner,
    startedAgent: boolean,
  ): Promise<void> => {
    const nextTitle = titleInput.value.trim();
    if (!nextTitle) {
      showToast('Digite um título para a tarefa');
      titleInput.focus();
      return;
    }
    saveBtn.disabled = true;
    try {
      await updateTaskApi(task.project, task.id, {
        title: nextTitle,
        status: nextStatus,
        owner: nextOwner,
        urgency: urgSelect.value as TaskLevel,
        importance: impSelect.value as TaskLevel,
        skills: parseSkillsText(skillsInput.value),
        body: descInput.value,
      });
      closeDrawer();
      await ctx.onMutated();
      showToast(
        startedAgent
          ? `Tarefa marcada em andamento para o agente em .dev/tasks/${task.id}.md`
          : `Atualizado .dev/tasks/${task.id}.md`,
      );
    } catch (err) {
      showToast((err as Error).message || 'Não foi possível salvar a tarefa');
    } finally {
      saveBtn.disabled = false;
    }
  };

  saveBtn.addEventListener('click', () => {
    const nextStatus = statusSelect.value as TaskStatus;
    const nextOwner = ownerSelect.value as TaskOwner;
    const changedState = nextStatus !== task.status || nextOwner !== task.owner;
    if (changedState) {
      const chk = moveCheck(task, nextStatus, nextOwner);
      if (!chk.ok) {
        showToast(chk.msg ?? 'Movimento não permitido');
        return;
      }
      if (chk.start) {
        showAsk({
          title: 'Marcar como em andamento?',
          body: `"${titleInput.value.trim() || task.title}" será marcada como Em andamento para o agente em .dev/tasks/${task.id}.md. A etapa será atualizada no quadro.`,
          okLabel: 'Marcar em andamento',
          onConfirm: () => commitUpdate(nextStatus, nextOwner, true),
        });
        return;
      }
    }
    void commitUpdate(nextStatus, nextOwner, false);
  });

  const footerNodes: HTMLElement[] = [saveBtn];

  if (!task.plan) {
    const promoteBtn = h(
      'button',
      { type: 'button', class: 'btn sec sm', 'data-promote-task': task.id },
      'Promover para plano',
    ) as HTMLButtonElement;
    promoteBtn.addEventListener('click', async () => {
      promoteBtn.disabled = true;
      try {
        const res = await promoteTaskApi(task.project, task.id);
        closeDrawer();
        await ctx.onMutated();
        showToast(`Tarefa promovida para .dev/plans/${res.planId}.md`);
        ctx.onNavigate({ view: 'plan', name: task.project, plan: res.planId, phase: null });
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível promover a tarefa');
        promoteBtn.disabled = false;
      }
    });
    footerNodes.push(promoteBtn);
  }

  const archiveBtn = h(
    'button',
    { type: 'button', class: 'btn ghost sm danger-btn', 'data-archive-task': task.id },
    'Arquivar',
  ) as HTMLButtonElement;
  archiveBtn.addEventListener('click', async () => {
    archiveBtn.disabled = true;
    try {
      await updateTaskApi(task.project, task.id, { status: 'descartada' });
      closeDrawer();
      await ctx.onMutated();
      showToast(`Arquivada · ${task.id}`);
    } catch (err) {
      showToast((err as Error).message || 'Não foi possível arquivar');
      archiveBtn.disabled = false;
    }
  });
  footerNodes.push(archiveBtn);

  if (task.status === 'aguardando-validacao') {
    const rejectBtn = h(
      'button',
      { type: 'button', class: 'btn sec sm', 'data-drawer-reject': task.id },
      'Rejeitar',
    );
    rejectBtn.addEventListener('click', () => {
      showAsk({
        title: 'Rejeitar e devolver ao agente?',
        body: `"${task.title}" volta para Em andamento com o motivo abaixo.`,
        okLabel: 'Devolver',
        input: true,
        requireInput: true,
        emptyInputMessage: 'Digite o motivo da rejeição',
        onConfirm: async (motivo) => {
          try {
            await reviewTaskApi(task, 'reject', motivo);
            await ctx.onMutated();
            showToast(`Devolvida com motivo · ${task.id}`);
          } catch (err) {
            showToast((err as Error).message || 'Não foi possível rejeitar');
          }
        },
      });
    });

    const conferBtn = h(
      'button',
      { type: 'button', class: 'btn go sm drawer-right-act', 'data-drawer-confer': task.id },
      'Aprovar entrega',
    ) as HTMLButtonElement;
    conferBtn.addEventListener('click', async () => {
      conferBtn.disabled = true;
      try {
        await reviewTaskApi(task, 'approve');
        closeDrawer();
        await ctx.onMutated();
        showToast(`Tarefa concluída · ${task.id}`);
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível concluir');
        conferBtn.disabled = false;
      }
    });
    footerNodes.push(rejectBtn, conferBtn);
  }

  const tone = task.status === 'aguardando-validacao' ? 'e' : task.owner === 'agente' ? 'a' : '';
  openDrawer({
    tag: `${task.project} · ${TASK_STATUS_LABELS[task.status]}`,
    tagTone: tone,
    metaRight: formatTaskWhen(task.updated || task.created),
    title: task.title,
    subtitle: `.dev/tasks/${task.id}.md`,
    body: bodyNodes,
    footer: footerNodes,
  });
}

function buildReviewQueue(ctx: ReviewSequenceContext): ReviewEntry[] {
  const tasks = ctx
    .getTasks()
    .filter((t) => t.status === 'aguardando-validacao')
    .sort((a, b) => (a.updated || a.created).localeCompare(b.updated || b.created))
    .map((task): ReviewEntry => ({ kind: 'task', task }));
  const phases = (ctx.getScan()?.awaiting ?? []).map((phase): ReviewEntry => ({ kind: 'phase', phase }));
  return [...tasks, ...phases];
}

/**
 * Abre a gaveta de conferência em sequência (`R`), percorrendo tarefas em `aguardando-validacao`
 * e fases entregues (`scan.awaiting`) uma a uma.
 */
export function openReviewSequenceDrawer(ctx: ReviewSequenceContext, index = 0): void {
  const queue = buildReviewQueue(ctx);
  if (!queue.length) {
    closeDrawer();
    showToast('Nenhuma entrega aguardando conferência');
    return;
  }

  const clamped = Math.max(0, Math.min(index, queue.length - 1));
  const current = queue[clamped]!;
  const counter = `Fila global · ${clamped + 1} de ${queue.length}`;

  const advanceAfterAction = async (message: string) => {
    await ctx.onMutated();
    showToast(message);
    const remaining = buildReviewQueue(ctx);
    if (remaining.length > 0) {
      openReviewSequenceDrawer(ctx, Math.min(clamped, remaining.length - 1));
    } else {
      closeDrawer();
    }
  };

  const navButtons: HTMLElement[] = [];
  if (queue.length > 1) {
    const prevBtn = h(
      'button',
      { type: 'button', class: 'btn ghost sm', disabled: clamped === 0 },
      '← Anterior',
    );
    prevBtn.addEventListener('click', () => openReviewSequenceDrawer(ctx, clamped - 1));
    const nextBtn = h(
      'button',
      { type: 'button', class: 'btn ghost sm', disabled: clamped === queue.length - 1 },
      'Próxima →',
    );
    nextBtn.addEventListener('click', () => openReviewSequenceDrawer(ctx, clamped + 1));
    navButtons.push(prevBtn, nextBtn);
  }

  if (current.kind === 'task') {
    const t = current.task;
    const q = quadOf(t);
    const bodyNodes: HTMLElement[] = [
      h('div', { class: 'agent-note' }, h('b', {}, 'Resumo da tarefa: '), taskSummaryLine(t)),
      h(
        'div',
        { class: 'rev-meta-row' },
        h('span', { class: `qb${q === 1 ? ' q1' : ''}` }, `Q${q}`),
        h('span', { class: 'readout' }, t.owner === 'agente' ? 'Agente' : 'Você'),
        t.plan ? h('span', { class: 'readout' }, `plano ${t.plan}`) : null,
      ),
    ];

    if (t.body && t.body.trim()) {
      bodyNodes.push(
        h('div', {}, h('h4', {}, 'Contexto'), h('div', { class: 'agent-note rev-body-pre' }, t.body.trim())),
      );
    }
    if (t.skills.length) {
      bodyNodes.push(
        h(
          'div',
          {},
          h('h4', {}, 'Skills'),
          h('div', { class: 'chips-row' }, ...t.skills.map((s) => h('span', { class: 'skill-chip' }, s))),
        ),
      );
    }

    const approveBtn = h(
      'button',
      { type: 'button', class: 'btn go sm', 'data-seq-approve': t.id },
      'Conferir e concluir',
    ) as HTMLButtonElement;
    approveBtn.addEventListener('click', async () => {
      approveBtn.disabled = true;
      try {
        await reviewTaskApi(t, 'approve');
        await advanceAfterAction(`Tarefa concluída · ${t.id}`);
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível concluir a tarefa');
        approveBtn.disabled = false;
      }
    });

    const rejectBtn = h(
      'button',
      { type: 'button', class: 'btn sec sm', 'data-seq-reject': t.id },
      'Rejeitar',
    );
    rejectBtn.addEventListener('click', () => {
      showAsk({
        title: 'Rejeitar e devolver ao agente?',
        body: `"${t.title}" volta para Em andamento com o motivo abaixo.`,
        okLabel: 'Devolver',
        input: true,
        requireInput: true,
        emptyInputMessage: 'Digite o motivo da rejeição',
        onConfirm: async (motivo) => {
          try {
            await reviewTaskApi(t, 'reject', motivo);
            await advanceAfterAction(`Devolvida com motivo · ${t.id}`);
          } catch (err) {
            showToast((err as Error).message || 'Não foi possível rejeitar a tarefa');
          }
        },
        onCancel: () => openReviewSequenceDrawer(ctx, clamped),
      });
    });

    openDrawer({
      tag: `Tarefa · ${t.project}`,
      tagTone: 'e',
      metaRight: counter,
      title: t.title,
      subtitle: `.dev/tasks/${t.id}.md`,
      body: bodyNodes,
      footer: [approveBtn, rejectBtn, ...navButtons],
    });
    return;
  }

  // Fase entregue
  const p = current.phase;
  const openPlanBtn = h('button', { type: 'button', class: 'link' }, 'Abrir fase no plano →');
  openPlanBtn.addEventListener('click', () => {
    closeDrawer();
    ctx.onNavigate({ view: 'plan', name: p.project, plan: p.plan, phase: p.phase });
  });

  const bodyNodes: HTMLElement[] = [
    h(
      'div',
      { class: 'agent-note' },
      h('b', {}, 'Fase entregue: '),
      `${p.plan} / ${p.phase}`,
      p.title ? ` — ${p.title}` : '',
    ),
    h('div', {}, openPlanBtn),
  ];

  const approveBtn = h(
    'button',
    { type: 'button', class: 'btn go sm', 'data-seq-approve-phase': `${p.plan}/${p.phase}` },
    'Aprovar fase',
  ) as HTMLButtonElement;
  approveBtn.addEventListener('click', async () => {
    approveBtn.disabled = true;
    try {
      await approvePhase(p.project, p.plan, p.phase, p.deliveryCommit);
      await advanceAfterAction(`Fase aprovada · ${p.plan}/${p.phase}`);
    } catch (err) {
      showToast((err as Error).message || 'Não foi possível aprovar a fase');
      approveBtn.disabled = false;
    }
  });

  const rejectBtn = h(
    'button',
    { type: 'button', class: 'btn sec sm', 'data-seq-reject-phase': `${p.plan}/${p.phase}` },
    'Devolver fase',
  );
  rejectBtn.addEventListener('click', () => {
    showAsk({
      title: 'Devolver fase ao agente?',
      body: `O motivo será gravado na nota de retomada de ${p.plan}/${p.phase}.`,
      okLabel: 'Devolver',
      input: true,
      requireInput: true,
      emptyInputMessage: 'Digite o motivo da devolução',
      onConfirm: async (motivo) => {
        try {
          await rejectPhase(p.project, p.plan, p.phase, motivo, p.deliveryCommit);
          await advanceAfterAction(`Fase devolvida · ${p.plan}/${p.phase}`);
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível devolver a fase');
        }
      },
      onCancel: () => openReviewSequenceDrawer(ctx, clamped),
    });
  });

  openDrawer({
    tag: `Fase · ${p.project}`,
    tagTone: 'e',
    metaRight: counter,
    title: p.title || `${p.plan} · ${p.phase}`,
    subtitle: `${p.project} · plano ${p.plan} · fase ${p.phase}`,
    body: bodyNodes,
    footer: [approveBtn, rejectBtn, ...navButtons],
  });
}
