import { commitDates, readPlanStepLog, readStepsElsewhere, type PlanStepLog } from '../git/log';
import type { ActiveState } from '../state';
import { readApprovalSince } from '../sync';
import { planPhases, type PlanEntry } from './find';
import { phaseGates, type Gate } from './gates';
import { planApproval, planDate, planPriority, type ApprovalMode, type Priority } from './lint';
import { phaseDurations, projectPace, type PacePlan, type PhaseDuration } from './pace';
import { planType, type PlanType } from './types';

/** Valores estáveis, sem acento, para o JSON; `STATUS_LABEL` tem a forma exibida. */
export type PhaseStatus = 'concluida' | 'ativa' | 'entregue' | 'bloqueada' | 'pendente';

export const STATUS_LABEL: Record<PhaseStatus, string> = {
  concluida: 'concluída',
  ativa: 'ativa',
  entregue: 'entregue',
  bloqueada: 'bloqueada',
  pendente: 'pendente',
};

export const PRIORITY_LABEL: Record<Priority, string> = {
  alta: 'alta',
  media: 'média',
  baixa: 'baixa',
};

/** `AAAA-MM-DD` como `DD/MM/AAAA`. */
export function formatDate(iso: string): string {
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

export interface PhaseState {
  id: string;
  title: string;
  status: PhaseStatus;
  /** `needs` como declarado no YAML; `null` quando ausente. */
  needs: string[] | null;
  /** Dependências efetivas: `needs`, ou a fase anterior quando `needs` está ausente. */
  dependsOn: string[];
  /** Dependências que ainda não liberam a fase: sem entrega (modo `otimista`) ou sem aprovação (modo `estrita`). */
  blockedBy: string[];
  gates: Gate[];
  /** Commits de entrega (trailer `Plan-Step`), do mais recente ao mais antigo. */
  commits: string[];
  /** Aprovações que valem para a última entrega, da mais recente à mais antiga. Vazio também quando a fase é anterior ao `approval_since`. */
  approvals: string[];
  /** Data (ISO) do commit de entrega mais recente; `null` sem entrega ou sem a data. */
  deliveredAt: string | null;
  /** Fase sem entrega em `HEAD` cujo trailer está em outra branch: o nome dela. Só preenchido quando pedido (`elsewhere`). */
  elsewhere: string | null;
}

export interface PlanStatus {
  id: string;
  title: string;
  path: string;
  /** Do frontmatter; ausente vale feature e inválido vira null. */
  type: PlanType | null;
  /** Do frontmatter; valor ausente ou inválido vira `null` (quem acusa é o lint). */
  priority: Priority | null;
  /** Meta de entrega do frontmatter, sempre `AAAA-MM-DD`; `null` quando ausente ou inválida. */
  target: string | null;
  /** Modo de aprovação do frontmatter; ausente ou inválido vale `otimista`. */
  approval: ApprovalMode;
  phases: PhaseState[];
  /** Presente quando o plano não pôde ser lido; `phases` fica vazio. */
  error?: string;
}

/**
 * Tudo que o status lê de fora do plano: entregas e aprovações do git, o `approval_since` do projeto e, quando pedido,
 * as fases entregues só em outra branch.
 */
export interface PlanLog extends PlanStepLog {
  /** AAAA-MM-DD; `null`: o projeto não exige aprovação e toda fase entregue conta como concluída. */
  approvalSince: string | null;
  elsewhere: Map<string, string>;
}

/**
 * Lê o que o status precisa do projeto: uma chamada ao git para entregas e aprovações, mais uma com todas as refs
 * quando `elsewhere` (para dizer "na branch <nome>"). `all` junta todas as refs na leitura principal.
 */
export function readPlanLog(root: string, { all = false, elsewhere = false } = {}): PlanLog {
  const log = readPlanStepLog(root, { all });
  return {
    ...log,
    approvalSince: readApprovalSince(root),
    elsewhere: elsewhere && !all ? readStepsElsewhere(root, log) : new Map(),
  };
}

/** Só os passos (`readPlanSteps`): sem aprovações, sem datas e sem `approval_since`, toda entrega conta como concluída. */
function asLog(source: Map<string, string[]> | PlanLog): PlanLog {
  if (!(source instanceof Map)) return source;
  return { steps: source, approvals: new Map(), dates: new Map(), order: new Map(), approvalSince: null, elsewhere: new Map() };
}

interface Delivery {
  commits: string[];
  approvals: string[];
  delivered: boolean;
  /** Aprovada, ou dispensada da aprovação (projeto sem `approval_since` ou entrega anterior a ele). */
  approved: boolean;
  deliveredAt: string | null;
}

/** O que o git diz da fase `ref`: entregue, aprovada e quando. */
function deliveryOf(log: PlanLog, ref: string): Delivery {
  const commits = log.steps.get(ref) ?? [];
  const last = commits[0];
  if (last === undefined) return { commits, approvals: [], delivered: false, approved: false, deliveredAt: null };
  const deliveredAt = log.dates.get(last) ?? null;
  // Sem o `approval_since`, ou com a entrega antes dele, a fase entregue já conta como concluída.
  if (log.approvalSince === null || (deliveredAt !== null && deliveredAt.slice(0, 10) < log.approvalSince)) {
    return { commits, approvals: [], delivered: true, approved: true, deliveredAt };
  }
  // Vale a aprovação no mesmo commit da última entrega (squash) ou mais recente que ele.
  const lastAt = log.order.get(last) ?? Number.POSITIVE_INFINITY;
  const approvals = (log.approvals.get(ref) ?? []).filter((hash) => (log.order.get(hash) ?? Number.POSITIVE_INFINITY) <= lastAt);
  return { commits, approvals, delivered: true, approved: approvals.length > 0, deliveredAt };
}

/**
 * Status de cada fase. Precedência: concluída (entregue e aprovada) > ativa (estado local) > entregue (commit sem
 * aprovação) > bloqueada > pendente. A ativa só vence a entregue quando foi iniciada depois da última entrega, o caso da
 * fase rejeitada e reaberta; ativada antes, é o estado que ficou para trás depois do commit. A ativa vem antes da
 * bloqueada porque só chega lá com `start --force`; `blockedBy` continua preenchido.
 */
export function planStatus(entry: PlanEntry, source: Map<string, string[]> | PlanLog, active: ActiveState | null): PlanStatus {
  const log = asLog(source);
  const title = typeof entry.plan?.frontmatter.title === 'string' ? entry.plan.frontmatter.title.trim() : '';
  if (!entry.plan) return { id: entry.id, title, path: entry.path, type: null, priority: null, target: null, approval: 'otimista', phases: [], error: entry.error };

  const approval = planApproval(entry.plan.frontmatter.approval) ?? 'otimista';
  const phases = planPhases(entry.plan);
  const deliveries = new Map(phases.map((phase) => [phase.id, deliveryOf(log, `${entry.id}/${phase.id}`)]));
  const releases = (dep: string) => {
    const d = deliveries.get(dep) ?? deliveryOf(log, `${entry.id}/${dep}`);
    return approval === 'estrita' ? d.approved : d.delivered;
  };
  return {
    id: entry.id,
    title,
    path: entry.path,
    type: planType(entry.plan.frontmatter.type),
    priority: planPriority(entry.plan.frontmatter.priority),
    target: planDate(entry.plan.frontmatter.target),
    approval,
    phases: phases.map((phase, index): PhaseState => {
      const declared = phase.yaml.data.needs;
      const needs = Array.isArray(declared) ? declared.filter((n): n is string => typeof n === 'string') : null;
      const previous = phases[index - 1];
      const dependsOn = needs ?? (previous ? [previous.id] : []);
      const blockedBy = dependsOn.filter((dep) => !releases(dep));
      const d = deliveries.get(phase.id)!;
      const isActive = active?.plan === entry.id && active.phase === phase.id;
      const status: PhaseStatus = d.approved
        ? 'concluida'
        : isActive && (!d.delivered || startedAfter(active!, d.deliveredAt))
          ? 'ativa'
          : d.delivered
            ? 'entregue'
            : blockedBy.length
              ? 'bloqueada'
              : 'pendente';
      const elsewhere = d.delivered ? null : (log.elsewhere.get(`${entry.id}/${phase.id}`) ?? null);
      const gates = phaseGates(phase.yaml.data.gates);
      return { id: phase.id, title: phase.title, status, needs, dependsOn, blockedBy, gates, commits: d.commits, approvals: d.approvals, deliveredAt: d.deliveredAt, elsewhere };
    }),
  };
}

/**
 * A fase foi ativada depois da entrega (data desconhecida conta como depois; início ilegível, como antes). A data do
 * commit vem em segundos inteiros: o início é truncado também, senão um commit no mesmo segundo do `start` pareceria
 * anterior a ele.
 */
function startedAfter(active: ActiveState, deliveredAt: string | null): boolean {
  const started = Date.parse(active.startedAt);
  if (!Number.isFinite(started)) return false;
  const delivered = deliveredAt === null ? Number.NaN : Date.parse(deliveredAt);
  return !Number.isFinite(delivered) || Math.floor(started / 1000) * 1000 > delivered;
}

/** Como `planStatus`, mas um plano que quebra a leitura vira um status com `error`, sem derrubar os demais. */
export function planStatusSafe(entry: PlanEntry, source: Map<string, string[]> | PlanLog, active: ActiveState | null): PlanStatus {
  try {
    return planStatus(entry, source, active);
  } catch (err) {
    return { id: entry.id, title: '', path: entry.path, type: null, priority: null, target: null, approval: 'otimista', phases: [], error: (err as Error).message };
  }
}

/** Entregue pela IA, com ou sem aprovação: o trabalho da fase terminou. */
export function isDelivered(phase: Pick<PhaseState, 'status'>): boolean {
  return phase.status === 'concluida' || phase.status === 'entregue';
}

/** O plano com o que o ritmo e a previsão precisam além do status: o `created` do frontmatter. */
export function pacePlan(entry: PlanEntry, status: PlanStatus): PacePlan {
  const created = entry.plan ? planDate(entry.plan.frontmatter.created) : null;
  return { id: status.id, created, target: status.target, phases: status.phases };
}

/**
 * Ritmo do projeto, lido do git: a data de cada commit das fases entregues de `plans` (todos os planos do projeto, não
 * só o consultado) e a mediana das últimas fases. É o único ponto da previsão que chama o git. A espera pela validação
 * não é trabalho, então a duração termina na entrega. `known` são as datas que o `readPlanStepLog` já trouxe; só o que
 * falta nelas custa outra chamada ao git.
 */
export function readPace(
  cwd: string,
  plans: PacePlan[],
  known: Map<string, string> = new Map(),
): { pace: number | null; durations: PhaseDuration[] } {
  const hashes = plans.flatMap((plan) => plan.phases.filter(isDelivered).flatMap((p) => p.commits));
  const missing = hashes.filter((hash) => !known.has(hash));
  const dates = missing.length ? new Map([...known, ...commitDates(cwd, missing)]) : known;
  const durations = phaseDurations(plans, dates);
  return { pace: projectPace(durations), durations };
}

/**
 * Tabela de um plano, no formato do `builderdev status`. `outlook` é a linha de previsão (ver `formatOutlookLine`),
 * logo abaixo do cabeçalho; sem ela, a tabela é a de sempre.
 */
export function formatPlanStatus(status: PlanStatus, outlook: string | null = null): string {
  const header = [
    status.title ? `${status.id} · ${status.title}` : status.id,
    ...(status.type ? [status.type] : []),
    ...(status.priority ? [PRIORITY_LABEL[status.priority]] : []),
    ...(status.target ? [`meta ${formatDate(status.target)}`] : []),
    ...(status.approval === 'estrita' ? ['aprovação estrita'] : []),
  ].join(' · ');
  if (status.error) return `${header}\n  erro: ${status.error}`;
  if (!status.phases.length) return `${header}\n  (nenhuma fase no YAML)`;

  const idWidth = Math.max(...status.phases.map((p) => p.id.length));
  const statusWidth = Math.max(...status.phases.map((p) => STATUS_LABEL[p.status].length));
  const titleWidth = Math.max(...status.phases.map((p) => p.title.length));
  const rows = status.phases.map((p) => {
    const detail = phaseDetail(p);
    const cells = [p.id.padEnd(idWidth), STATUS_LABEL[p.status].padEnd(statusWidth), detail ? p.title.padEnd(titleWidth) : p.title];
    if (detail) cells.push(detail);
    return `  ${cells.join('  ')}`;
  });
  return [header, ...(outlook ? [`  ${outlook}`] : []), ...rows].join('\n');
}

function phaseDetail(p: PhaseState): string {
  if (p.commits.length) {
    const more = p.commits.length > 1 ? ` +${p.commits.length - 1}` : '';
    const hash = `${p.commits[0]!.slice(0, 7)}${more}`;
    if (p.status === 'entregue') return `${hash} · aguarda validação`;
    if (p.status === 'concluida' && p.approvals.length) return `${hash} · aprovada ${p.approvals[0]!.slice(0, 7)}`;
    return hash;
  }
  if (p.elsewhere) return `entregue na branch ${p.elsewhere}`;
  return p.blockedBy.length ? `aguarda ${p.blockedBy.join(', ')}` : '';
}

/** Fases entregues esperando validação, de todos os planos: `plano/fase`. */
export function awaitingRefs(statuses: PlanStatus[]): string[] {
  return statuses.flatMap((s) => s.phases.filter((p) => p.status === 'entregue').map((p) => `${s.id}/${p.id}`));
}
