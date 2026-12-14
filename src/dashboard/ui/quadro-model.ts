import type { ProjectPriority } from '../../project-meta';
import type { TaskLevel, TaskOwner, TaskStatus } from '../../tasks/schema';
import type { Scan } from '../scan';
import { type TaskRecord, foldText } from './shell-model';

export type { TaskRecord };

export type QuadroSide = 'tarefas' | 'projetos';
export type QuadroMode = 'raias' | 'eis' | 'lista';
export type QuadFilter = 'todos' | '1' | '2' | '3' | '4';
export type QuadrantNumber = 1 | 2 | 3 | 4;
export type ListSortKey = 'titulo' | 'dono' | 'quad' | 'atualizada';
export type ListSort = { key: ListSortKey; dir: 'asc' | 'desc' } | null;

export interface BoardColumnSpec {
  id: TaskStatus;
  label: string;
  sub: string;
}

export const BOARD_COLS: readonly BoardColumnSpec[] = [
  { id: 'ideia', label: 'Ideias', sub: '' },
  { id: 'pronto', label: 'A fazer', sub: 'refinada · pode começar' },
  { id: 'em-andamento', label: 'Em andamento', sub: '' },
  { id: 'concluida', label: 'Concluídas', sub: '' },
];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  ideia: 'Ideia',
  pronto: 'A fazer',
  'em-andamento': 'Em andamento',
  'aguardando-validacao': 'Aguardando você',
  concluida: 'Concluído',
  descartada: 'Arquivada',
};

export const TASK_STATUS_SHORT: Record<TaskStatus, string> = {
  ideia: 'ideia',
  pronto: 'a fazer',
  'em-andamento': 'em andamento',
  'aguardando-validacao': 'aguardando você',
  concluida: 'concluído',
  descartada: 'arquivada',
};

export const PRIORITY_WEIGHT: Record<ProjectPriority, number> = {
  foco: 0,
  ativo: 1,
  proximo: 2,
  pausado: 3,
  arquivado: 4,
};

export interface MoveCheckResult {
  ok: boolean;
  msg?: string;
  start?: boolean;
}

/** Chave única de uma tarefa entre múltiplos projetos (mesmo slug em projetos diferentes). */
export function taskKey(t: Pick<TaskRecord, 'project' | 'id'>): string {
  return `${t.project}\0${t.id}`;
}

/** Quadrante Eisenhower (1..4) derivado de urgência e importância. */
export function quadOf(t: Pick<TaskRecord, 'urgency' | 'importance'>): QuadrantNumber {
  if (t.urgency === 'alta' && t.importance === 'alta') return 1;
  if (t.urgency === 'baixa' && t.importance === 'alta') return 2;
  if (t.urgency === 'alta' && t.importance === 'baixa') return 3;
  return 4;
}

/** Converte número de quadrante (1..4) nos pares `urgency` + `importance`. */
export function quadToLevels(q: QuadrantNumber): { urgency: TaskLevel; importance: TaskLevel } {
  switch (q) {
    case 1:
      return { urgency: 'alta', importance: 'alta' };
    case 2:
      return { urgency: 'baixa', importance: 'alta' };
    case 3:
      return { urgency: 'alta', importance: 'baixa' };
    case 4:
      return { urgency: 'baixa', importance: 'baixa' };
  }
}

/** Prioridade de portfólio do projeto (`foco | ativo | proximo | pausado | arquivado`). */
export function projectPriorityOf(scan: Scan | null, projectName: string): ProjectPriority {
  const proj = scan?.projects.find((p) => p.name === projectName);
  return proj?.meta?.projectPriority ?? 'ativo';
}

/**
 * Regras de movimento do Quadro (§4.3 de DECISOES-FASE1.md):
 * - Nada entra em `aguardando-validacao` pelo quadro;
 * - Nada sai de `aguardando-validacao` pelo quadro (só Conferir/Rejeitar);
 * - Tarefa de `agente` em `em-andamento` não vai direto para `concluida`;
 * - Mover/colocar tarefa de `agente` em `em-andamento` pede confirmação (`start: true`).
 */
export function moveCheck(
  t: Pick<TaskRecord, 'status' | 'owner'>,
  status: TaskStatus,
  owner: TaskOwner,
): MoveCheckResult {
  if (status === 'aguardando-validacao' && t.status !== 'aguardando-validacao') {
    return { ok: false, msg: 'Só um agente põe uma tarefa em Aguardando você, quando entrega.' };
  }
  if (t.status === 'aguardando-validacao' && status !== t.status) {
    return { ok: false, msg: 'Saia de Aguardando você por Conferir ou Rejeitar.' };
  }
  if (status === 'concluida' && t.owner === 'agente' && t.status === 'em-andamento') {
    return {
      ok: false,
      msg: 'Tarefa de agente em andamento passa pela sua conferência antes de Concluído.',
    };
  }
  if (t.owner !== owner && ['em-andamento', 'aguardando-validacao', 'concluida'].includes(t.status)) {
    return { ok: false, msg: 'A atribuição pode ser alterada em Ideias ou A fazer.' };
  }
  const start = owner === 'agente' && status === 'em-andamento' && !(t.owner === 'agente' && t.status === 'em-andamento');
  return { ok: true, start };
}

export interface TaskFilterInput {
  project: string;
  owner?: TaskOwner | 'todos';
  quad: QuadFilter;
  search: string;
  ignoreQuad?: boolean;
}

/** Filtra tarefas ativas (exclui `descartada`) por projeto, quadrante e busca em título/projeto/skills. */
export function filterBoardTasks(tasks: readonly TaskRecord[], filter: TaskFilterInput): TaskRecord[] {
  const q = foldText(filter.search.trim());
  return tasks.filter((t) => {
    if (t.status === 'descartada') return false;
    if (filter.owner && filter.owner !== 'todos' && t.owner !== filter.owner) return false;
    if (filter.project !== 'todos' && t.project !== filter.project) return false;
    if (!filter.ignoreQuad && filter.quad !== 'todos' && String(quadOf(t)) !== filter.quad) return false;
    if (q) {
      const hay = foldText(`${t.title} ${t.project} ${t.skills.join(' ')} ${t.tags.join(' ')} ${t.module ?? ''}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function taskTimestamp(t: Pick<TaskRecord, 'updated' | 'created'>): number {
  const raw = t.updated || t.created;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Ordenação dentro de uma célula do KanBan:
 * - Agrupa pela prioridade do projeto (§4.7);
 * - Dentro do mesmo grupo, `order` numérico ascendente tem precedência;
 * - Empate resolvido por data mais recente e `id`.
 */
export function sortKanbanCell(tasks: readonly TaskRecord[], scan: Scan | null): TaskRecord[] {
  return [...tasks].sort((a, b) => {
    const weight = PRIORITY_WEIGHT[projectPriorityOf(scan, a.project)] - PRIORITY_WEIGHT[projectPriorityOf(scan, b.project)];
    if (weight) return weight;

    const ao = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;

    const td = taskTimestamp(b) - taskTimestamp(a);
    if (td !== 0) return td;
    return a.project.localeCompare(b.project) || a.id.localeCompare(b.id);
  });
}

/**
 * Ordenação dentro de um quadrante Eisenhower (§4.7):
 * - Projeto `foco` sobe, `ativo`/`proximo` no meio, `pausado` desce esmaecido;
 * - Desempate por `order` ascendente e data mais recente.
 */
export function sortEisenhowerQuadrant(tasks: readonly TaskRecord[], scan: Scan | null): TaskRecord[] {
  return [...tasks].sort((a, b) => {
    const aw = PRIORITY_WEIGHT[projectPriorityOf(scan, a.project)];
    const bw = PRIORITY_WEIGHT[projectPriorityOf(scan, b.project)];
    if (aw !== bw) return aw - bw;

    const ao = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER;
    const bo = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER;
    if (ao !== bo) return ao - bo;

    const td = taskTimestamp(b) - taskTimestamp(a);
    if (td !== 0) return td;
    return a.project.localeCompare(b.project) || a.id.localeCompare(b.id);
  });
}

/**
 * Calcula a nova ordem (`order`) para reordenar `moved` antes de `beforeKey` (ou no fim se `null`)
 * dentro de uma célula já ordenada. Retorna apenas os itens cujo `order` precisa ser gravado.
 */
export function computeReorderUpdates(
  cellTasks: readonly TaskRecord[],
  moved: TaskRecord,
  beforeKey: string | null,
): Array<{ task: TaskRecord; order: number }> {
  const movedKey = taskKey(moved);
  const rest = cellTasks.filter((t) => taskKey(t) !== movedKey);
  if (beforeKey && beforeKey !== movedKey) {
    const idx = rest.findIndex((t) => taskKey(t) === beforeKey);
    if (idx >= 0) {
      rest.splice(idx, 0, moved);
    } else {
      rest.push(moved);
    }
  } else {
    rest.push(moved);
  }

  const updates: Array<{ task: TaskRecord; order: number }> = [];
  rest.forEach((task, index) => {
    const nextOrder = index + 1;
    if (task.order !== nextOrder) {
      updates.push({ task, order: nextOrder });
    }
  });
  return updates;
}

/** Formata data/hora ISO de uma tarefa em rótulo curto para cards e tabela. */
export function formatTaskWhen(iso: string | undefined, nowMs = Date.now()): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const diffMin = Math.round((nowMs - ms) / 60_000);
  if (diffMin < 1) return 'agora';
  if (diffMin < 60) return `${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `${diffH} h`;
  const diffD = Math.round(diffH / 24);
  if (diffD === 1) return '1 dia';
  if (diffD < 30) return `${diffD} dias`;
  return iso.slice(0, 10);
}

/** Extrai a primeira linha útil do corpo da tarefa para resumo na faixa Aguardando você. */
export function taskSummaryLine(t: Pick<TaskRecord, 'body' | 'rejectionReason'>): string {
  const raw = (t.body || '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find((line) => line.length > 0);
  if (raw) return raw;
  return 'Entrega pronta para conferência.';
}

/** Classe de preenchimento do medidor `.meter` (0..3 -> 0/33/66/100) sem estilos inline. */
export function meterStepClass(count: number, limit = 3): string {
  if (count <= 0) return 'meter-0';
  const ratio = count / limit;
  if (ratio >= 1) return 'meter-100';
  if (ratio >= 0.6) return 'meter-66';
  return 'meter-33';
}
