// Próximo passo: quais fases podem começar agora e em que ordem. Função pura, com `now` injetado. Só importa tipos e
// o `pace.ts` (sem imports em tempo de execução), porque o painel (navegador) usa também os formatadores deste arquivo.
import type { ActiveState } from '../state';
import type { Priority } from './lint';
import { DEADLINE_LABEL, type DeadlineStatus, type PacePlan, localDay, outlook } from './pace';
import type { PhaseState, PlanStatus } from './status';

/** O plano com o que a ordem precisa além do ritmo: título e prioridade. */
export type NextPlan = PacePlan & Pick<PlanStatus, 'title' | 'priority'>;

export interface NextPhase {
  plan: string;
  phase: string;
  /** Título da fase. */
  title: string;
  priority: Priority | null;
  /** Meta do plano (AAAA-MM-DD). */
  target: string | null;
  deadline: DeadlineStatus;
  /** É a fase ativa deste clone. */
  active: boolean;
  /** `created` do plano (AAAA-MM-DD), para o desempate. */
  created: string | null;
  /**
   * Folga em dias corridos: meta menos a previsão de entrega (sem previsão, menos hoje). Negativa quando a previsão
   * passa da meta; `null` sem meta.
   */
  slackDays: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const PRIORITY_RANK: Record<Priority, number> = { alta: 0, media: 1, baixa: 2 };

const dayIndex = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/** Dias do calendário de `from` até `to` (AAAA-MM-DD). */
const daysBetween = (from: string, to: string) => Math.round(dayIndex(to) - dayIndex(from));

/** Junta o que o ritmo já sabe de cada plano com o título e a prioridade do status. */
export function nextPlans(plans: PacePlan[], statuses: Array<Pick<PlanStatus, 'title' | 'priority'>>): NextPlan[] {
  return plans.map((plan, i) => ({ ...plan, title: statuses[i]!.title, priority: statuses[i]!.priority }));
}

/**
 * A fase de cada plano que pode começar agora, em ordem: a ativa, ou a primeira `pendente` (sem `blockedBy`), e nada
 * mais do mesmo plano, para um plano grande não tomar a lista. Planos concluídos, sem fase liberada ou ilegíveis não
 * entram. Ordem (ver `compareNext`): ativa; atrasado e em risco; prioridade; folga; plano mais antigo.
 */
export function nextPhases(plans: NextPlan[], pace: number | null, active: ActiveState | null, now: Date): NextPhase[] {
  const today = localDay(now);
  const out: NextPhase[] = [];
  for (const plan of plans) {
    const phase = plan.phases.find((p) => p.status === 'ativa') ?? plan.phases.find((p) => p.status === 'pendente' && !p.blockedBy.length);
    if (!phase) continue;
    const { forecast, deadline } = outlook(plan, pace, active, now);
    out.push({
      plan: plan.id,
      phase: phase.id,
      title: phase.title,
      priority: plan.priority,
      target: plan.target,
      deadline,
      active: phase.status === 'ativa',
      created: plan.created,
      slackDays: plan.target === null ? null : daysBetween(forecast ? localDay(new Date(forecast)) : today, plan.target),
    });
  }
  return out.sort(compareNext);
}

const URGENCY: Partial<Record<DeadlineStatus, number>> = { atrasado: 0, 'em-risco': 1 };

/**
 * Ordem do próximo passo: 1. ativa; 2. `atrasado`, depois `em-risco`; 3. prioridade alta, média, baixa, sem
 * prioridade; 4. menor folga (sem meta, por último); 5. plano mais antigo (`created`). Empate total mantém a ordem
 * de entrada, porque `Array.prototype.sort` é estável.
 */
export function compareNext(a: NextPhase, b: NextPhase): number {
  const urgency = (n: NextPhase) => URGENCY[n.deadline] ?? 2;
  const priority = (n: NextPhase) => (n.priority ? PRIORITY_RANK[n.priority] : 3);
  const slack = (n: NextPhase) => n.slackDays ?? Number.POSITIVE_INFINITY;
  const created = (n: NextPhase) => n.created ?? '￿';
  return (
    Number(b.active) - Number(a.active) ||
    urgency(a) - urgency(b) ||
    priority(a) - priority(b) ||
    (slack(a) === slack(b) ? 0 : slack(a) < slack(b) ? -1 : 1) ||
    created(a).localeCompare(created(b))
  );
}

/** "meta em 4 dias", "meta amanhã", "meta hoje", "meta venceu há 2 dias". */
export function targetIn(target: string, now: Date): string {
  const days = daysBetween(localDay(now), target);
  if (days > 1) return `meta em ${days} dias`;
  if (days === 1) return 'meta amanhã';
  if (days === 0) return 'meta hoje';
  return days === -1 ? 'meta venceu ontem' : `meta venceu há ${-days} dias`;
}

export type IneligiblePhaseReason =
  | 'not_found'
  | 'already_completed'
  | 'already_delivered'
  | 'already_active'
  | 'blocked_by_dependencies';

export type PhaseEligibility =
  | { eligible: true; phase: PhaseState }
  | { eligible: false; reason: IneligiblePhaseReason; blockedBy: string[] };

/** Verifica se uma fase do plano pode ser delegada agora, considerando dependências e fases já ocupadas em clones. */
export function checkPhaseEligibility(
  plan: Pick<PlanStatus, 'id' | 'phases'>,
  phaseId: string,
  options: { occupiedRefs?: ReadonlySet<string> } = {},
): PhaseEligibility {
  const phase = plan.phases.find((p) => p.id === phaseId);
  if (!phase) return { eligible: false, reason: 'not_found', blockedBy: [] };
  const ref = `${plan.id}/${phase.id}`;
  if (phase.status === 'concluida') return { eligible: false, reason: 'already_completed', blockedBy: [] };
  if (phase.status === 'entregue') return { eligible: false, reason: 'already_delivered', blockedBy: [] };
  if (phase.status === 'ativa' || options.occupiedRefs?.has(ref)) {
    return { eligible: false, reason: 'already_active', blockedBy: [] };
  }
  if (phase.status === 'bloqueada' || phase.blockedBy.length > 0) {
    return { eligible: false, reason: 'blocked_by_dependencies', blockedBy: [...phase.blockedBy] };
  }
  return { eligible: true, phase };
}

/**
 * Todas as fases independentes elegíveis para início em paralelo, entre todos os planos (incluindo múltiplas fases
 * desbloqueadas no mesmo plano). Exclui fases já ocupadas em clones/fila (`occupiedRefs`).
 */
export function eligiblePhases(
  plans: NextPlan[],
  pace: number | null,
  active: ActiveState | null,
  now: Date,
  options: { occupiedRefs?: ReadonlySet<string> } = {},
): NextPhase[] {
  const today = localDay(now);
  const out: NextPhase[] = [];
  for (const plan of plans) {
    const { forecast, deadline } = outlook(plan, pace, active, now);
    const slackDays = plan.target === null ? null : daysBetween(forecast ? localDay(new Date(forecast)) : today, plan.target);
    for (const phase of plan.phases) {
      if (!checkPhaseEligibility(plan, phase.id, options).eligible) continue;
      out.push({
        plan: plan.id,
        phase: phase.id,
        title: phase.title,
        priority: plan.priority,
        target: plan.target,
        deadline,
        active: false,
        created: plan.created,
        slackDays,
      });
    }
  }
  return out.sort(compareNext);
}

/**
 * A situação da meta de um item do próximo passo, em poucas palavras: "atrasado" ou "em risco" quando é o caso,
 * senão quanto falta para a meta. `null` sem meta ou com o plano concluído.
 */
export function nextState(item: Pick<NextPhase, 'deadline' | 'target'>, now: Date): string | null {
  if (item.deadline === 'atrasado' || item.deadline === 'em-risco') return DEADLINE_LABEL[item.deadline];
  return item.target === null ? null : targetIn(item.target, now);
}
