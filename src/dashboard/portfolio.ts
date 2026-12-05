import { planDate } from '../plan/lint';
import { localDay } from '../plan/pace';
import type { ProjectPriority } from '../project-meta';
import type { PlanSummary } from './builderdev';

const DAY_MS = 24 * 60 * 60 * 1000;
const PARADO_DIAS = 5;

export type ProjectHealthKind =
  | 'entregue'
  | 'pausado'
  | 'fila'
  | 'arquivado'
  | 'atrasado'
  | 'parado'
  | 'limite'
  | 'prazo'
  | 'semmeta'
  | 'semhistorico';

export type ProjectHealthTone = 'ok' | 'r' | 'w' | '';

export interface ProjectHealth {
  kind: ProjectHealthKind;
  label: string;
  tone: ProjectHealthTone;
  days: number | null;
}

export interface ProjectAppetite {
  usedWeeks: number;
  totalWeeks: number;
  over: boolean;
}

export type HealthPlanInput = Pick<
  PlanSummary,
  'id' | 'target' | 'forecast' | 'deadline' | 'phases' | 'done' | 'total' | 'error'
>;

export interface DeriveProjectHealthInput {
  projectPriority: ProjectPriority;
  plans: ReadonlyArray<HealthPlanInput>;
  currentPlan: string | null;
  lastActivity: string | null;
  now?: Date;
}

export interface DeriveProjectAppetiteInput {
  projectPriority: ProjectPriority;
  startedAt: string | null;
  apetite: number | null;
  now?: Date;
}

function daysBetweenCalendar(fromDay: string, toDay: string): number | null {
  const a = Date.parse(`${fromDay}T00:00:00Z`);
  const b = Date.parse(`${toDay}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / DAY_MS);
}

function idleDaysOf(lastActivity: string | null, now: Date): number {
  if (!lastActivity) return 0;
  const last = Date.parse(lastActivity);
  if (!Number.isFinite(last)) return 0;
  return Math.max(0, Math.floor((now.getTime() - last) / DAY_MS));
}

function pickPlan(plans: ReadonlyArray<HealthPlanInput>, currentPlan: string | null): HealthPlanInput | null {
  if (currentPlan) {
    const found = plans.find((p) => p.id === currentPlan);
    if (found) return found;
  }
  return plans.find((p) => !p.error && p.total > 0) ?? plans[0] ?? null;
}

function forecastDeltaDays(plan: HealthPlanInput | null, now: Date): number | null {
  if (!plan || plan.error || !plan.target) return null;
  const target = planDate(plan.target);
  if (!target) return null;

  if (plan.forecast) {
    const forecastMs = Date.parse(plan.forecast);
    if (Number.isFinite(forecastMs)) {
      return daysBetweenCalendar(target, localDay(new Date(forecastMs)));
    }
  }
  const today = localDay(now);
  if (plan.deadline === 'atrasado' || today > target) {
    return daysBetweenCalendar(target, today);
  }
  return null;
}

/** Calcula a saúde derivada do projeto a partir de prioridade, plano atual, ritmo e atividade. */
export function deriveProjectHealth({
  projectPriority,
  plans,
  currentPlan,
  lastActivity,
  now = new Date(),
}: DeriveProjectHealthInput): ProjectHealth {
  if (projectPriority === 'arquivado') {
    return { kind: 'arquivado', label: 'Arquivado', tone: '', days: null };
  }

  const plan = pickPlan(plans, currentPlan);
  const allConcluded =
    plan !== null &&
    !plan.error &&
    ((plan.phases.length > 0 && plan.phases.every((p) => p.status === 'concluida')) ||
      (plan.total > 0 && plan.done === plan.total));
  if (allConcluded) {
    return { kind: 'entregue', label: 'Marco entregue', tone: 'ok', days: null };
  }

  const idleDays = idleDaysOf(lastActivity, now);
  if (projectPriority === 'pausado') {
    return { kind: 'pausado', label: `Pausado há ${idleDays} d`, tone: '', days: idleDays };
  }
  if (projectPriority === 'proximo') {
    return { kind: 'fila', label: 'Na fila', tone: '', days: null };
  }

  const delta = forecastDeltaDays(plan, now);
  if (delta !== null && delta > 0) {
    return { kind: 'atrasado', label: `Atrasado +${delta} d`, tone: 'r', days: delta };
  }
  if (idleDays >= PARADO_DIAS) {
    return { kind: 'parado', label: `Parado há ${idleDays} d`, tone: 'w', days: idleDays };
  }
  if (delta === 0) {
    return { kind: 'limite', label: 'No limite', tone: 'w', days: 0 };
  }
  if (delta !== null && delta < 0) {
    return { kind: 'prazo', label: 'No prazo', tone: 'ok', days: delta };
  }
  if (plan && !plan.error && plan.target && planDate(plan.target)) {
    return { kind: 'semhistorico', label: 'Meta definida · sem histórico', tone: '', days: null };
  }
  return { kind: 'semmeta', label: 'Sem meta', tone: '', days: null };
}

/** Calcula o consumo de apetite (Shape Up) em semanas; `null` quando pausado/arquivado ou sem marco/apetite. */
export function deriveProjectAppetite({
  projectPriority,
  startedAt,
  apetite,
  now = new Date(),
}: DeriveProjectAppetiteInput): ProjectAppetite | null {
  if (projectPriority === 'pausado' || projectPriority === 'arquivado') return null;
  if (!startedAt || apetite === null || apetite === undefined || apetite <= 0) return null;

  const validStart = planDate(startedAt);
  if (!validStart) return null;
  const days = daysBetweenCalendar(validStart, localDay(now));
  if (days === null) return null;

  const usedWeeks = Math.max(0, days / 7);
  return {
    usedWeeks,
    totalWeeks: apetite,
    over: usedWeeks > apetite,
  };
}
