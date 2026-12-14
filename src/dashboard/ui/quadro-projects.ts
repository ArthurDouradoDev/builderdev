import type { PhaseStatus } from '../../plan/status';
import type { ProjectMeta, ProjectMetaPatch, ProjectPriority } from '../../project-meta';
import type { WipLimit } from '../../user-config';
import { type Project, type Scan, type TaskRecord, createPlanApi, saveProjectMeta } from './api';
import { h } from './dom';
import { createIcon } from './icons';
import { type ContextMenuItem, closeOverlays, openContextMenu, rememberFocus, showAsk, showToast } from './overlays';
import {
  DEFAULT_WIP_LIMIT,
  PORTFOLIO_COLUMNS,
  PROJECT_COL_INFO,
  type PortfolioColumn,
  type ProjectViewMode,
  type ReviewActionKind,
  appetiteOfProject,
  archivedBuilderdevCount,
  buildTimelineModel,
  checkWipMove,
  formatIdleLabel,
  formatShortDate,
  formatWeeks,
  groupPortfolioColumns,
  healthOfProject,
  liveBuilderdevProjects,
  localYmd,
  matchesProjectSearch,
  pickCurrentPlan,
  priorityOf,
  projectOpenStats,
  reviewItems,
} from './projects-model';
import type { Route } from './router';
import { projectDotState } from './shell-model';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag: string, attrs: Record<string, string | number> = {}, ...children: Array<Node | string | null>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  for (const child of children) {
    if (child === null) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

export interface ProjectsSideContext {
  host: HTMLElement;
  projMode: ProjectViewMode;
  search: string;
  reviewedProjects: Set<string>;
  scan: Scan | null;
  tasks: TaskRecord[];
  wipLimit: WipLimit;
  now: number;
  onSelectMode: (mode: ProjectViewMode) => void;
  onOpenProjectTasks: (projectName: string) => void;
  onStateChange: () => void;
  onProjectsMutated: () => Promise<void>;
  onProjectMetasCommitted: (projects: Array<{ name: string; meta: ProjectMeta }>) => void;
  onNavigate: (route: Route) => void;
}

let draggedProject: Project | null = null;
let projectDropTarget: HTMLElement | null = null;
let savingPriority = false;

function setProjectDropTarget(target: HTMLElement | null): void {
  if (projectDropTarget === target) return;
  projectDropTarget?.classList.remove('over');
  projectDropTarget = target;
  projectDropTarget?.classList.add('over');
}

function phaseCode(status: PhaseStatus): 'c' | 'e' | 'a' | 'b' | 'p' {
  switch (status) {
    case 'concluida':
      return 'c';
    case 'entregue':
      return 'e';
    case 'ativa':
      return 'a';
    case 'bloqueada':
      return 'b';
    default:
      return 'p';
  }
}

function projectLedClass(p: Project): string {
  const dot = projectDotState(p);
  if (dot) return `led ${dot}`;
  if (p.health?.tone === 'r') return 'led r';
  if (p.health?.tone === 'w') return 'led w';
  if (p.health?.tone === 'ok') return 'led ok';
  return 'led';
}

function renderPhaseTrack(p: Project): HTMLElement {
  const plan = pickCurrentPlan(p);
  const phases = plan?.phases ?? [];
  const segs = phases.length
    ? phases.map((ph) => h('i', { class: phaseCode(ph.status) }))
    : [h('i', { class: 'p' })];
  return h('span', { class: 'track', 'aria-hidden': 'true' }, ...segs);
}

function renderAppetiteBarSvg(pct: number): SVGElement {
  const clamped = Math.max(0, Math.min(100, Number(pct.toFixed(1))));
  return svgEl(
    'svg',
    { class: 'ap-svg', viewBox: '0 0 100 4', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    svgEl('rect', { class: 'ap-bg', x: 0, y: 0, width: 100, height: 4, rx: 2 }),
    svgEl('rect', { class: 'ap-fill', x: 0, y: 0, width: clamped, height: 4, rx: 2 }),
  );
}

async function applyPriorityChange(
  ctx: ProjectsSideContext,
  project: Project,
  target: ProjectPriority,
  quiet = false,
): Promise<void> {
  if (savingPriority) return;
  const from = priorityOf(project);
  const patch: ProjectMetaPatch = { projectPriority: target };
  if ((target === 'foco' || target === 'ativo') && !project.meta?.startedAt) {
    patch.startedAt = localYmd(ctx.now);
  }
  savingPriority = true;
  try {
    const meta = await saveProjectMeta(project.name, patch);
    ctx.onProjectMetasCommitted([{ name: project.name, meta }]);
    if (!quiet) {
      showToast(`${project.name}: ${PROJECT_COL_INFO[from].label} → ${PROJECT_COL_INFO[target].label} · .dev/builderdev.json`);
    }
  } finally {
    savingPriority = false;
  }
}

function moveProjectWithWipCheck(
  ctx: ProjectsSideContext,
  project: Project,
  target: PortfolioColumn,
  anchor: HTMLElement,
): void {
  if (savingPriority || priorityOf(project) === target) return;
  const live = liveBuilderdevProjects(ctx.scan);
  const chk = checkWipMove(live, project.name, target, ctx.wipLimit);

  if (chk.needsSwap && chk.limit !== null) {
    const items: ContextMenuItem[] = [
      {
        type: 'label',
        text: `${PROJECT_COL_INFO[target].label} está cheio (${chk.occupants.length} de ${chk.limit}). Quem sai para ${project.name} entrar?`,
      },
      ...chk.occupants.map<ContextMenuItem>((occ) => ({
        type: 'item',
        label: occ.name,
        hint: `→ ${PROJECT_COL_INFO[chk.fallbackTarget].label}`,
        attrs: { 'data-pswap': `${project.name}|${occ.name}|${target}|${chk.fallbackTarget}` },
        onSelect: () => {
          void (async () => {
            if (savingPriority) return;
            savingPriority = true;
            const committed: Array<{ name: string; meta: ProjectMeta }> = [];
            try {
              const outgoing = await saveProjectMeta(occ.name, { projectPriority: chk.fallbackTarget });
              committed.push({ name: occ.name, meta: outgoing });
              const enterPatch: ProjectMetaPatch = { projectPriority: target };
              if (!project.meta?.startedAt) enterPatch.startedAt = localYmd(ctx.now);
              const incoming = await saveProjectMeta(project.name, enterPatch);
              committed.push({ name: project.name, meta: incoming });
              showToast(
                `${project.name} entrou em ${PROJECT_COL_INFO[target].label}; ${occ.name} foi para ${PROJECT_COL_INFO[chk.fallbackTarget].label}`,
              );
            } catch (err) {
              const message = (err as Error).message || 'Não foi possível trocar projetos';
              showToast(committed.length ? `${occ.name} saiu da coluna. ${project.name} não entrou. ${message}` : message);
            } finally {
              savingPriority = false;
              if (committed.length) ctx.onProjectMetasCommitted(committed);
            }
          })();
        },
      })),
      { type: 'sep' },
      {
        type: 'item',
        label: 'Entrar mesmo assim',
        hint: `${chk.occupants.length + 1} de ${chk.limit}`,
        danger: true,
        attrs: { 'data-pswap-force': `${project.name}|${target}` },
        onSelect: () => {
          void applyPriorityChange(ctx, project, target, true)
            .then(() => {
              showToast(
                `${project.name} entrou em ${PROJECT_COL_INFO[target].label} acima do limite (${chk.occupants.length + 1} de ${chk.limit})`,
              );
            })
            .catch((err: Error) => showToast(err.message || 'Não foi possível mover o projeto'));
        },
      },
    ];
    openContextMenu(anchor, items);
    return;
  }

  void applyPriorityChange(ctx, project, target).catch((err: Error) =>
    showToast(err.message || 'Não foi possível atualizar a prioridade'),
  );
}

function openEditGoalAsk(ctx: ProjectsSideContext, project: Project, markReviewed = false): void {
  showAsk({
    title: `Próximo marco de ${project.name}`,
    body: 'Uma linha dizendo o que é "pronto". Fica salvo como goal em .dev/builderdev.json.',
    okLabel: 'Definir marco',
    input: true,
    requireInput: true,
    emptyInputMessage: 'Digite o marco do projeto',
    placeholder: 'Ex.: lembretes por e-mail funcionando para 10 usuários',
    onConfirm: async (val) => {
      try {
        const meta = await saveProjectMeta(project.name, { goal: val });
        if (markReviewed) ctx.reviewedProjects.add(project.name);
        ctx.onProjectMetasCommitted([{ name: project.name, meta }]);
        showToast(`Marco salvo em ${project.name}/.dev/builderdev.json`);
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível salvar o marco');
      }
    },
  });
}

function openArchiveAsk(ctx: ProjectsSideContext, project: Project): void {
  showAsk({
    title: `Arquivar ${project.name}?`,
    body: 'Sai do portfólio ativo. Os arquivos e o histórico no Git continuam intactos e você pode reativar quando quiser.',
    okLabel: 'Arquivar',
    onConfirm: async () => {
      try {
        const meta = await saveProjectMeta(project.name, { projectPriority: 'arquivado' });
        ctx.onProjectMetasCommitted([{ name: project.name, meta }]);
        showToast(`${project.name} arquivado · .dev/builderdev.json`);
      } catch (err) {
        showToast((err as Error).message || 'Não foi possível arquivar o projeto');
      }
    },
  });
}

export function openProjectPlanDrawer(ctx: ProjectsSideContext, project: Project): void {
  const app = document.getElementById('app');
  const dTop = document.getElementById('d-top');
  const dTitle = document.getElementById('d-title');
  const dMeta = document.getElementById('d-meta');
  const dBody = document.getElementById('d-body');
  const dFoot = document.getElementById('d-foot');
  if (!app || !dTop || !dTitle || !dMeta || !dBody || !dFoot) return;

  const prio = priorityOf(project);
  const plan = pickCurrentPlan(project);

  const closeBtn = h('button', { type: 'button', class: 'icon-btn x', 'data-close': 'true', 'aria-label': 'Fechar' }, createIcon('close'));
  closeBtn.addEventListener('click', () => closeOverlays());
  dTop.replaceChildren(
    h('span', { class: `prio-pill ${prio}` }, PROJECT_COL_INFO[prio].label),
    plan ? h('span', { class: 'readout' }, plan.id) : h('span', { class: 'readout' }, 'sem plano'),
    closeBtn,
  );
  dTitle.textContent = `Planejar · ${project.name}`;
  dMeta.textContent = '.dev/builderdev.json';

  const prioSelect = h(
    'select',
    { id: 'dp-prio', 'aria-label': 'Prioridade no portfólio' },
    ...(['foco', 'ativo', 'proximo', 'pausado', 'arquivado'] as const).map((p) =>
      h('option', { value: p, selected: prio === p }, PROJECT_COL_INFO[p].label),
    ),
  ) as HTMLSelectElement;

  const goalInput = h('input', {
    id: 'dp-goal',
    type: 'text',
    value: project.meta?.goal ?? '',
    placeholder: 'Ex.: entregar versão 1.0 para 10 usuários',
    'aria-label': 'Marco atual (goal)',
  }) as HTMLInputElement;

  const apetiteInput = h('input', {
    id: 'dp-apetite',
    type: 'number',
    min: 1,
    max: 52,
    step: 1,
    value: project.meta?.apetite != null ? String(project.meta.apetite) : '',
    placeholder: 'Ex.: 2',
    'aria-label': 'Apetite em semanas',
  }) as HTMLInputElement;

  const startedInput = h('input', {
    id: 'dp-started',
    type: 'date',
    value: project.meta?.startedAt ?? '',
    'aria-label': 'Início do ciclo',
  }) as HTMLInputElement;

  const planSection = plan
    ? h(
        'div',
        { class: 'agent-note' },
        h('b', {}, 'Plano atual: '),
        h('span', { class: 'mono' }, `${plan.id} (${plan.done}/${plan.total} fases)`),
        ' · ',
        (() => {
          const btn = h('button', { type: 'button', class: 'link' }, 'Abrir plano →');
          btn.addEventListener('click', () => {
            closeOverlays();
            ctx.onNavigate({ view: 'plan', name: project.name, plan: plan.id, phase: null });
          });
          return btn;
        })(),
      )
    : h(
        'div',
        { class: 'agent-note' },
        h('b', {}, 'Sem plano em fases. '),
        (() => {
          const btn = h('button', { type: 'button', class: 'link' }, '+ Criar plano agora');
          btn.addEventListener('click', () => {
            const title = goalInput.value.trim() || `Plano de ${project.name}`;
            void createPlanApi(project.name, { title })
              .then(async (res) => {
                await ctx.onProjectsMutated();
                closeOverlays();
                showToast(`Plano criado em ${res.planPath}`);
                ctx.onNavigate({ view: 'plan', name: project.name, plan: res.planId, phase: null });
              })
              .catch((err: Error) => showToast(err.message || 'Não foi possível criar o plano'));
          });
          return btn;
        })(),
      );

  dBody.replaceChildren(
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'dp-goal' }, 'Marco atual (goal)'),
      goalInput,
    ),
    h(
      'div',
      { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', { for: 'dp-prio' }, 'Prioridade no portfólio'), prioSelect),
      h('div', { class: 'field' }, h('label', { for: 'dp-apetite' }, 'Apetite (semanas)'), apetiteInput),
      h('div', { class: 'field' }, h('label', { for: 'dp-started' }, 'Início do ciclo'), startedInput),
    ),
    planSection,
  );

  const saveBtn = h('button', { type: 'button', class: 'btn pri sm' }, 'Salvar planejamento') as HTMLButtonElement;
  saveBtn.addEventListener('click', async () => {
    const nextPrio = prioSelect.value as ProjectPriority;
    const rawApetite = apetiteInput.value.trim();
    let apetite: number | null = null;
    if (rawApetite !== '') {
      const parsed = Number(rawApetite);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 52) {
        showToast('Apetite deve ser um inteiro entre 1 e 52 semanas.');
        return;
      }
      apetite = parsed;
    }
    const startedAt = startedInput.value.trim() || ((nextPrio === 'foco' || nextPrio === 'ativo') ? (project.meta?.startedAt ?? localYmd(ctx.now)) : null);
    const patch: ProjectMetaPatch = {
      projectPriority: nextPrio,
      goal: goalInput.value.trim() || null,
      apetite,
      startedAt,
    };
    saveBtn.disabled = true;
    try {
      const meta = await saveProjectMeta(project.name, patch);
      closeOverlays();
      ctx.onProjectMetasCommitted([{ name: project.name, meta }]);
      showToast(`Planejamento salvo em ${project.name}/.dev/builderdev.json`);
    } catch (err) {
      showToast((err as Error).message || 'Não foi possível salvar o planejamento');
    } finally {
      saveBtn.disabled = false;
    }
  });

  const tasksLink = h('button', { type: 'button', class: 'btn sec sm' }, 'Ver tarefas');
  tasksLink.addEventListener('click', () => {
    closeOverlays();
    ctx.onOpenProjectTasks(project.name);
  });

  dFoot.replaceChildren(saveBtn, tasksLink);
  closeOverlays();
  rememberFocus();
  app.classList.add('drawer-open');
  setTimeout(() => goalInput.focus(), 20);
}

export function openProjectCardMenu(anchor: HTMLElement, project: Project, ctx: ProjectsSideContext): void {
  const current = priorityOf(project);
  const plan = pickCurrentPlan(project);
  const items: ContextMenuItem[] = [
    {
      type: 'item',
      label: 'Planejar projeto (marco, apetite, início)…',
      attrs: { 'data-pplan': project.name },
      onSelect: () => openProjectPlanDrawer(ctx, project),
    },
    { type: 'sep' },
    { type: 'label', text: 'Prioridade' },
    ...PORTFOLIO_COLUMNS.filter((c) => c !== current).map<ContextMenuItem>((col) => ({
      type: 'item',
      label: `Mover para ${PROJECT_COL_INFO[col].label}`,
      attrs: { 'data-pmove': `${project.name}|${col}` },
      onSelect: () => moveProjectWithWipCheck(ctx, project, col, anchor),
    })),
    { type: 'sep' },
    {
      type: 'item',
      label: 'Definir marco (goal)',
      attrs: { 'data-pgoal': project.name },
      onSelect: () => openEditGoalAsk(ctx, project),
    },
    {
      type: 'item',
      label: 'Abrir tarefas do projeto',
      onSelect: () => ctx.onOpenProjectTasks(project.name),
    },
    ...(plan
      ? [
          {
            type: 'item' as const,
            label: 'Abrir plano atual',
            hint: plan.id,
            onSelect: () => ctx.onNavigate({ view: 'plan', name: project.name, plan: plan.id, phase: null }),
          },
        ]
      : []),
    { type: 'sep' },
    {
      type: 'item',
      label: 'Arquivar projeto',
      danger: true,
      attrs: { 'data-parchive': project.name },
      onSelect: () => openArchiveAsk(ctx, project),
    },
  ];
  openContextMenu(anchor, items);
}

function renderProjectCard(p: Project, ctx: ProjectsSideContext): HTMLElement {
  const prio = priorityOf(p);
  const health = healthOfProject(p, ctx.now);
  const ap = appetiteOfProject(p, ctx.now);
  const plan = pickCurrentPlan(p);
  const stats = projectOpenStats(p, ctx.tasks);
  const curPhase =
    plan?.phases.find((f) => f.status === 'entregue' || f.status === 'ativa') ??
    plan?.phases.find((f) => f.status === 'pendente' || f.status === 'bloqueada');

  const moreBtn = h(
    'button',
    {
      type: 'button',
      class: 'more',
      'data-cmenu': p.name,
      'aria-label': `Mais ações de ${p.name}`,
    },
    createIcon('more'),
  );
  moreBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openProjectCardMenu(moreBtn, p, ctx);
  });

  const planBtn = h(
    'button',
    { type: 'button', class: 'link', 'data-pplan-btn': p.name },
    'Planejar',
  );
  planBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openProjectPlanDrawer(ctx, p);
  });

  const tasksBtn = h(
    'button',
    { type: 'button', class: 'link r', 'data-ptasks': p.name },
    'Tarefas →',
  );
  tasksBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    ctx.onOpenProjectTasks(p.name);
  });

  const goalText = p.meta?.goal || plan?.title || 'Sem marco definido';
  const planLabel = plan ? `${plan.id}${curPhase ? ` · ${curPhase.id}` : ''}` : 'sem plano';

  const apNode = ap
    ? h(
        'div',
        {
          class: `ap${ap.over ? ' over' : ''}`,
          title: 'Apetite: quanto tempo este marco merece',
        },
        h('div', { class: 'bar' }, renderAppetiteBarSvg((ap.usedWeeks / ap.totalWeeks) * 100)),
        h('span', { class: 'mono' }, `${formatWeeks(ap.usedWeeks)} de ${ap.totalWeeks} sem`),
      )
    : null;

  const card = h(
    'article',
    {
      class: `pc ${prio}`,
      draggable: 'true',
      'data-pcard': p.name,
      tabindex: '0',
    },
    h(
      'div',
      { class: 'top' },
      h('i', { class: projectLedClass(p), 'aria-hidden': 'true' }),
      h('b', {}, p.name),
      h('span', { class: `tag${health.tone ? ` ${health.tone}` : ''}` }, health.label),
      moreBtn,
    ),
    h('p', { class: 'goal', title: 'Marco atual (goal em .dev/builderdev.json)' }, goalText),
    h('div', { class: 'pl' }, renderPhaseTrack(p), h('span', { class: 'mono' }, planLabel)),
    apNode,
    h(
      'div',
      { class: 'ft' },
      h('span', { class: 'mono' }, `${stats.open} ${stats.open === 1 ? 'tarefa' : 'tarefas'}`),
      stats.q1 ? h('span', { class: 'mono q' }, `${stats.q1} Q1`) : null,
      stats.waiting ? h('span', { class: 'mono w' }, `${stats.waiting} aguardando você`) : null,
      planBtn,
      tasksBtn,
    ),
  );

  card.addEventListener('click', (ev) => {
    if ((ev.target as HTMLElement | null)?.closest('button')) return;
    ctx.onOpenProjectTasks(p.name);
  });

  card.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target === card) {
      ctx.onOpenProjectTasks(p.name);
    }
  });

  card.addEventListener('dragstart', (ev) => {
    draggedProject = p;
    card.classList.add('dragging');
    if (ev.dataTransfer) {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', p.name);
    }
  });

  card.addEventListener('dragend', () => {
    card.classList.remove('dragging');
    setProjectDropTarget(null);
    draggedProject = null;
  });

  return card;
}

function renderPortfolioView(ctx: ProjectsSideContext): HTMLElement[] {
  const live = liveBuilderdevProjects(ctx.scan);
  const cols = groupPortfolioColumns(live, ctx.wipLimit, ctx.search);
  const archCount = archivedBuilderdevCount(ctx.scan);
  const nowCount = live.filter((p) => priorityOf(p) === 'foco' || priorityOf(p) === 'ativo').length;

  const board = h(
    'div',
    { class: 'pboard' },
    h(
      'div',
      { class: 'pgrp agora' },
      h('b', {}, 'Agora'),
      h('span', {}, `${nowCount} ${nowCount === 1 ? 'projeto' : 'projetos'} disputando sua atenção`),
    ),
    h(
      'div',
      { class: 'pgrp depois' },
      h('b', {}, 'Depois'),
      h('span', {}, 'fora da cabeça até abrir vaga'),
    ),
  );

  for (const col of cols) {
    const slotsNode =
      col.limit !== null
        ? h(
            'div',
            { class: 'slots' },
            ...Array.from({ length: Math.max(col.limit, col.all.length) }, (_, i) =>
              h('i', { class: i < col.all.length ? (i >= col.limit! ? 'x' : 'on') : '' }),
            ),
          )
        : h('div', { class: 'slots ghost', 'aria-hidden': 'true' }, h('i'));

    const colHead = h(
      'div',
      { class: 'pch' },
      h('b', {}, col.label),
      col.limit !== null
        ? h(
            'span',
            { class: `lim${col.over ? ' over' : col.full ? ' full' : ''}` },
            `${col.all.length} de ${col.limit}`,
          )
        : h('span', { class: 'n' }, String(col.all.length)),
      h('span', { class: 'sub' }, col.sub),
      slotsNode,
    );

    const cardsWrap = h(
      'div',
      { class: 'pcards' },
      ...(col.shown.length
        ? col.shown.map((p) => renderProjectCard(p, ctx))
        : [
            h(
              'div',
              { class: 'pempty' },
              col.key === 'proximo' ? 'Fila vazia · arraste um pausado para cá' : 'Nada aqui',
            ),
          ]),
    );

    const colEl = h('div', { class: `pcol ${col.key}`, 'data-pdrop': col.key }, colHead, cardsWrap);

    colEl.addEventListener('dragover', (ev) => {
      if (!draggedProject) return;
      ev.preventDefault();
      setProjectDropTarget(colEl);
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
    });

    colEl.addEventListener('dragleave', (ev) => {
      if (!colEl.contains(ev.relatedTarget as Node | null)) {
        if (projectDropTarget === colEl) setProjectDropTarget(null);
      }
    });

    colEl.addEventListener('drop', (ev) => {
      if (!draggedProject) return;
      ev.preventDefault();
      const moving = draggedProject;
      draggedProject = null;
      setProjectDropTarget(null);
      moveProjectWithWipCheck(ctx, moving, col.key, colHead);
    });

    board.append(colEl);
  }

  const legend = h(
    'div',
    { class: 'legend-row' },
    h(
      'span',
      { class: 'row' },
      h('span', { class: 'lim' }, `${ctx.wipLimit.foco} de ${ctx.wipLimit.foco}`),
      ' limite de WIP: projeto a mais em foco divide sua atenção',
    ),
    h(
      'span',
      { class: 'row' },
      h('span', { class: 'ap mini' }, h('span', { class: 'bar' }, renderAppetiteBarSvg(70))),
      ' apetite consumido',
    ),
    archCount ? h('span', { class: 'row' }, `${archCount} arquivado${archCount > 1 ? 's' : ''}`) : null,
    h('span', { class: 'r' }, 'Arraste para mudar a prioridade · coluna cheia pede quem sai'),
  );

  return [board, legend];
}

function renderTimelineView(ctx: ProjectsSideContext): HTMLElement[] {
  const filtered = liveBuilderdevProjects(ctx.scan).filter((p) => matchesProjectSearch(p, ctx.search));
  const model = buildTimelineModel(filtered, ctx.now);

  const headSvg = svgEl(
    'svg',
    { class: 'tl-head-svg', width: '100%', height: 30, 'aria-hidden': 'true' },
    ...model.weeks.map((w) =>
      svgEl('text', { class: 'tl-wk', x: `${w.pct}%`, y: 13, 'text-anchor': 'middle' }, w.label),
    ),
    svgEl('line', {
      class: 'tl-today',
      x1: `${model.todayPct}%`,
      y1: 22,
      x2: `${model.todayPct}%`,
      y2: 30,
    }),
    svgEl(
      'text',
      { class: 'tl-now', x: `${model.todayPct}%`, y: 26, 'text-anchor': 'middle' },
      `hoje ${model.todayLabel}`,
    ),
  );

  const tl = h(
    'div',
    { class: 'tl' },
    h('div', { class: 'tl-r head' }, h('div', { class: 'tl-n' }), h('div', { class: 'tl-t' }, headSvg)),
  );

  if (!model.rows.length) {
    tl.append(h('div', { class: 'rv-empty' }, 'Nenhum projeto encontrado para exibir na linha do tempo.'));
  }

  for (const row of model.rows) {
    const nameCell = h(
      'div',
      { class: 'tl-n', 'data-ptasks': row.project.name },
      h('i', { class: projectLedClass(row.project), 'aria-hidden': 'true' }),
      h(
        'div',
        {},
        h('b', {}, row.project.name),
        h(
          'small',
          {},
          h('span', { class: `prio-pill ${row.priority}` }, PROJECT_COL_INFO[row.priority].label.toLowerCase()),
          ' ',
          h('span', { class: `tag${row.health.tone ? ` ${row.health.tone}` : ''}` }, row.health.label),
        ),
      ),
    );
    nameCell.addEventListener('click', () => ctx.onOpenProjectTasks(row.project.name));

    const trackCell = h('div', { class: 'tl-t' });
    if (!row.hasTrack) {
      const emptySvg = svgEl(
        'svg',
        { class: 'tl-svg', width: '100%', height: 54, role: 'img', 'aria-label': `${row.project.name}: ${row.emptyLabel}` },
        svgEl('line', {
          class: 'tl-today',
          x1: `${model.todayPct}%`,
          y1: 0,
          x2: `${model.todayPct}%`,
          y2: 54,
        }),
      );
      trackCell.append(emptySvg, h('span', { class: 'none' }, row.emptyLabel));
    } else {
      const svgNodes: SVGElement[] = [
        svgEl('line', {
          class: 'tl-today',
          x1: `${model.todayPct}%`,
          y1: 0,
          x2: `${model.todayPct}%`,
          y2: 54,
        }),
      ];

      if (row.overrun) {
        const overRect = svgEl(
          'rect',
          {
            class: 'tl-overrun',
            x: `${row.overrun.startPct}%`,
            y: 15,
            width: `${row.overrun.widthPct}%`,
            height: 24,
            rx: 5,
            'data-tl-overrun': row.project.name,
          },
          svgEl('title', {}, `Previsão passou da meta em ${row.overrun.deltaDays} dias`),
        );
        svgNodes.push(overRect);
      }

      const barGroup = svgEl('g', { class: `tl-bar ${row.priority}`, 'data-tl-bar': row.project.name });
      for (const seg of row.segments) {
        barGroup.append(
          svgEl('rect', {
            class: `tl-seg ${phaseCode(seg.status)}`,
            x: `${seg.xPct}%`,
            y: 19,
            width: `${seg.widthPct}%`,
            height: 16,
            rx: 3,
          }),
        );
      }
      svgNodes.push(barGroup);

      if (row.appetitePct !== null) {
        svgNodes.push(
          svgEl(
            'line',
            {
              class: `tl-ape${row.appetiteOver ? ' over' : ''}`,
              x1: `${row.appetitePct}%`,
              y1: 10,
              x2: `${row.appetitePct}%`,
              y2: 44,
              'data-tl-ape': row.project.name,
            },
            svgEl('title', {}, `Fim do apetite: ${row.appetiteLabel ?? ''}`),
          ),
        );
      }

      if (row.metaPct !== null) {
        const metaPin = svgEl(
          'svg',
          { x: `${row.metaPct}%`, y: 27, width: 1, height: 1, overflow: 'visible', 'data-tl-meta': row.project.name },
          svgEl(
            'rect',
            {
              class: 'tl-meta',
              x: -5.5,
              y: -5.5,
              width: 11,
              height: 11,
              rx: 2,
              transform: 'rotate(45)',
            },
            svgEl('title', {}, `Meta ${row.metaLabel ?? ''}`),
          ),
        );
        svgNodes.push(metaPin);
      }

      if (row.labelText) {
        svgNodes.push(
          svgEl('text', { class: 'tl-lbl', x: `${row.labelPct}%`, dx: 10, y: 31 }, row.labelText),
        );
      }

      const svg = svgEl(
        'svg',
        { class: 'tl-svg', width: '100%', height: 54, role: 'img', 'aria-label': `Linha do tempo de ${row.project.name}` },
        ...svgNodes,
      );
      trackCell.append(svg);
    }

    tl.append(h('div', { class: `tl-r ${row.priority}`, 'data-tl-row': row.project.name }, nameCell, trackCell));
  }

  const legend = h(
    'div',
    { class: 'legend-row' },
    h('span', { class: 'row' }, h('span', { class: 'lg-bar' }), ' plano até a previsão do ritmo do Git'),
    h('span', { class: 'row' }, h('i', { class: 'lg-meta' }), ' meta'),
    h('span', { class: 'row' }, h('i', { class: 'lg-ape' }), ' fim do apetite'),
    h('span', { class: 'row' }, h('span', { class: 'lg-over' }), ' previsão além da meta'),
    h('span', { class: 'r' }, 'Previsão passou do apetite? A decisão fica na Revisão'),
  );

  return [tl, legend];
}

function handleReviewAction(
  ctx: ProjectsSideContext,
  action: ReviewActionKind,
  project: Project,
  anchor: HTMLElement,
): void {
  const plan = pickCurrentPlan(project);
  if (action === 'bet') {
    const currentApetite = project.meta?.apetite ?? 2;
    const nextApetite = Math.min(52, currentApetite + 1);
    showAsk({
      title: `Apostar mais 1 semana em ${project.name}?`,
      body: `O apetite em .dev/builderdev.json passa de ${currentApetite} para ${nextApetite} semanas. Se estourar de novo, a pergunta volta na Revisão.`,
      okLabel: 'Apostar',
      onConfirm: async () => {
        try {
          const patch: ProjectMetaPatch = { apetite: nextApetite };
          if (!project.meta?.startedAt) patch.startedAt = localYmd(ctx.now);
          const meta = await saveProjectMeta(project.name, patch);
          ctx.reviewedProjects.add(project.name);
          ctx.onProjectMetasCommitted([{ name: project.name, meta }]);
          showToast(`${project.name}: apetite ${nextApetite} sem · .dev/builderdev.json`);
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível atualizar o apetite');
        }
      },
    });
    return;
  }

  if (action === 'cut') {
    if (plan) {
      ctx.onNavigate({ view: 'plan', name: project.name, plan: plan.id, phase: null });
    } else {
      ctx.onNavigate({ view: 'project', name: project.name });
    }
    showToast('Escolha as fases que saem; mova para "Fora do escopo" no plano');
    return;
  }

  if (action === 'pause') {
    void applyPriorityChange(ctx, project, 'pausado').catch((err: Error) =>
      showToast(err.message || 'Não foi possível pausar'),
    );
    return;
  }

  if (action === 'queue') {
    void applyPriorityChange(ctx, project, 'proximo').catch((err: Error) =>
      showToast(err.message || 'Não foi possível mover para Próximo'),
    );
    return;
  }

  if (action === 'activate') {
    moveProjectWithWipCheck(ctx, project, 'ativo', anchor);
    return;
  }

  if (action === 'keep') {
    ctx.reviewedProjects.add(project.name);
    ctx.onStateChange();
    showToast(`${project.name} sai da Revisão desta semana`);
    return;
  }

  if (action === 'archive') {
    openArchiveAsk(ctx, project);
    return;
  }

  if (action === 'milestone') {
    openEditGoalAsk(ctx, project, true);
  }
}

function renderRevisaoView(ctx: ProjectsSideContext): HTMLElement[] {
  const live = liveBuilderdevProjects(ctx.scan);
  const allItems = reviewItems(live, ctx.wipLimit, ctx.reviewedProjects, ctx.now);
  const items = allItems.filter((it) => matchesProjectSearch(it.project, ctx.search));
  const reviewNames = new Set(allItems.map((it) => it.project.name));
  const okList = live.filter((p) => !reviewNames.has(p.name));

  const out: HTMLElement[] = [];

  if (!items.length) {
    out.push(h('div', { class: 'rv-empty' }, 'Nenhum projeto pede decisão agora.'));
  } else {
    for (const item of items) {
      const p = item.project;
      const prio = priorityOf(p);
      const plan = pickCurrentPlan(p);
      const metaStr = plan?.target ? `meta ${formatShortDate(plan.target)}` : 'sem meta';
      const prevStr = plan?.forecast ? ` · previsão ${formatShortDate(plan.forecast)}` : '';
      const apStr = item.appetite
        ? ` · apetite ${formatWeeks(item.appetite.usedWeeks)}/${item.appetite.totalWeeks} sem`
        : '';
      const actStr = ` · última atividade ${formatIdleLabel(p.lastActivity, ctx.now)}`;

      const actionBtns = item.actions.map((act) => {
        const btn = h(
          'button',
          {
            type: 'button',
            class: `btn ${act.tone} sm`,
            'data-pact': `${act.kind}|${p.name}`,
          },
          act.label,
        );
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          handleReviewAction(ctx, act.kind, p, btn);
        });
        return btn;
      });

      out.push(
        h(
          'div',
          { class: 'rv', 'data-rv': p.name, 'data-rv-sev': String(item.severity) },
          h(
            'div',
            { class: 'rv-n' },
            h('i', { class: projectLedClass(p), 'aria-hidden': 'true' }),
            h(
              'div',
              {},
              h('b', {}, p.name),
              h(
                'small',
                {},
                h('span', { class: `prio-pill ${prio}` }, PROJECT_COL_INFO[prio].label.toLowerCase()),
                p.meta?.goal ? ` ${p.meta.goal}` : '',
              ),
            ),
          ),
          h(
            'div',
            { class: 'rv-w' },
            h('span', { class: `tag${item.health.tone ? ` ${item.health.tone}` : ''}` }, item.health.label),
            h('p', {}, item.why),
            h('div', { class: 'facts mono' }, `${metaStr}${prevStr}${apStr}${actStr}`),
          ),
          h('div', { class: 'rv-a' }, ...actionBtns),
        ),
      );
    }
  }

  if (okList.length) {
    out.push(
      h(
        'div',
        { class: 'rv-ok' },
        h('b', {}, 'Sem decisão pendente'),
        ...okList.map((p) => h('span', {}, h('i', { class: projectLedClass(p), 'aria-hidden': 'true' }), p.name)),
      ),
    );
  }

  out.push(
    h(
      'div',
      { class: 'legend-row' },
      h(
        'span',
        {},
        'Revisão semanal: atrasado ou apetite estourado primeiro, depois parado, entregue, pausado há muito e a fila',
      ),
      h('span', { class: 'r' }, 'Cada decisão grava em .dev/builderdev.json ou no plano'),
    ),
  );

  return out;
}

/** Quantidade de projetos que pedem decisão na Revisão semanal. */
export function countPendingReviews(
  scan: Scan | null,
  wipLimit: WipLimit,
  reviewedProjects: ReadonlySet<string>,
  nowMs: number,
): number {
  return reviewItems(liveBuilderdevProjects(scan), wipLimit, reviewedProjects, nowMs).length;
}

/** Subtítulo `#q-sub` do Quadro no lado Projetos. */
export function renderProjectsSub(ctx: ProjectsSideContext): HTMLElement {
  const live = liveBuilderdevProjects(ctx.scan);
  const foco = live.filter((p) => priorityOf(p) === 'foco').length;
  const ativo = live.filter((p) => priorityOf(p) === 'ativo').length;
  const nRev = reviewItems(live, ctx.wipLimit, ctx.reviewedProjects, ctx.now).length;

  const revNode = nRev
    ? (() => {
        const btn = h('button', { type: 'button', class: 'link', 'data-pmode': 'rev' }, `${nRev} pedem decisão`);
        btn.addEventListener('click', () => ctx.onSelectMode('rev'));
        return btn;
      })()
    : 'nada pede decisão';

  return h(
    'p',
    { id: 'q-sub' },
    `${live.length} ${live.length === 1 ? 'projeto' : 'projetos'} · ${foco} de ${ctx.wipLimit.foco} em foco · ${ativo} de ${ctx.wipLimit.ativo} ativos · `,
    revNode,
  );
}

/** Faixa de resumo `#p-sum` exibida no topo do card no lado Projetos. */
export function renderProjectsSummary(ctx: ProjectsSideContext): HTMLElement {
  const live = liveBuilderdevProjects(ctx.scan);
  const wip = ctx.wipLimit ?? DEFAULT_WIP_LIMIT;
  const foco = live.filter((p) => priorityOf(p) === 'foco').length;
  const ativo = live.filter((p) => priorityOf(p) === 'ativo').length;
  const proximo = live.filter((p) => priorityOf(p) === 'proximo').length;
  const pausado = live.filter((p) => priorityOf(p) === 'pausado').length;
  const andando = foco + ativo;

  const late = live.filter((p) => healthOfProject(p, ctx.now).kind === 'atrasado');
  const waitingTotal = live.reduce((acc, p) => acc + projectOpenStats(p, ctx.tasks).waiting, 0);
  const waitingNames = live.filter((p) => projectOpenStats(p, ctx.tasks).waiting > 0).map((p) => p.name);

  const focoStatus =
    foco > wip.foco
      ? h('em', { class: 'r' }, `foco acima do limite (${foco}/${wip.foco})`)
      : `${wip.foco - foco > 0 ? `${wip.foco - foco} ${wip.foco - foco === 1 ? 'vaga' : 'vagas'} em foco` : 'foco cheio'}`;

  const ativoStatus =
    ativo > wip.ativo
      ? h('em', { class: 'r' }, `ativo acima do limite (${ativo}/${wip.ativo})`)
      : `${wip.ativo - ativo > 0 ? `${wip.ativo - ativo} vaga${wip.ativo - ativo > 1 ? 's' : ''} em ativo` : 'ativo cheio'}`;

  return h(
    'div',
    { class: 'psum', id: 'p-sum' },
    h(
      'div',
      {},
      h('small', {}, 'Atenção'),
      h('b', {}, `${andando} ${andando === 1 ? 'projeto' : 'projetos'} andando`),
      h('span', {}, focoStatus, ' · ', ativoStatus),
    ),
    h(
      'div',
      {},
      h('small', {}, 'Metas'),
      h('b', {}, late.length ? `${late.length} atrasado${late.length > 1 ? 's' : ''}` : 'Todas no prazo'),
      h(
        'span',
        {},
        late.length
          ? late.map((p) => `${p.name} +${healthOfProject(p, ctx.now).days ?? 0} d`).join(' · ')
          : 'previsão pelo ritmo do Git',
      ),
    ),
    h(
      'div',
      {},
      h('small', {}, 'Esperando você'),
      h('b', {}, `${waitingTotal} ${waitingTotal === 1 ? 'entrega' : 'entregas'}`),
      h('span', {}, waitingNames.length ? `em ${waitingNames.join(', ')}` : 'nada aguardando'),
    ),
    h(
      'div',
      {},
      h('small', {}, 'Fila'),
      h('b', {}, `${proximo} em Próximo`),
      h('span', {}, `${pausado} pausado${pausado === 1 ? '' : 's'}`),
    ),
  );
}

/** Renderiza o palco `#quadro-stage` do lado Projetos (`port` | `tempo` | `rev`). */
export function renderProjectsStage(ctx: ProjectsSideContext): HTMLElement[] {
  if (ctx.projMode === 'tempo') return renderTimelineView(ctx);
  if (ctx.projMode === 'rev') return renderRevisaoView(ctx);
  return renderPortfolioView(ctx);
}
