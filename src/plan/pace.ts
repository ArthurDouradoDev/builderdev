// Ritmo e previsão derivados do git. Funções puras, com `now` injetado, e sem nenhum import em tempo de execução:
// o painel (navegador) usa também os formatadores deste arquivo. A leitura do git fica em `readPace` (status.ts).
import type { ActiveState } from '../state';
import type { PlanStatus } from './status';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Quantas das últimas fases concluídas do projeto entram na mediana do ritmo. */
export const PACE_SAMPLE = 10;
/** Menos fases que isto com duração conhecida: sem ritmo, e portanto sem previsão. */
export const PACE_MIN = 3;

/** Valores estáveis, sem acento, para o JSON; `DEADLINE_LABEL` tem a forma exibida. */
export type DeadlineStatus = 'concluido' | 'sem-meta' | 'no-prazo' | 'em-risco' | 'atrasado' | 'sem-historico';

export const DEADLINE_LABEL: Record<DeadlineStatus, string> = {
  concluido: 'concluído',
  'sem-meta': 'sem meta',
  'no-prazo': 'no prazo',
  'em-risco': 'em risco',
  atrasado: 'atrasado',
  'sem-historico': 'sem histórico',
};

/** O que o ritmo precisa de um plano: o status mais o `created` do frontmatter (AAAA-MM-DD). */
export type PacePlan = Pick<PlanStatus, 'id' | 'target' | 'phases'> & { created: string | null };

export interface PhaseDuration {
  plan: string;
  phase: string;
  /** Quando a fase terminou (ISO): data do commit mais antigo com o trailer dela. */
  end: string;
  /** Dias corridos, com fração, desde o fim das dependências (ou o `created` do plano) até `end`. */
  days: number;
}

export interface Outlook {
  /** Quando o plano termina no ritmo atual (ISO); `null` sem ritmo ou sem fase por fazer. */
  forecast: string | null;
  deadline: DeadlineStatus;
}

/** A IA terminou a fase: concluída ou entregue esperando validação. A espera pela validação não é trabalho. */
const delivered = (phase: { status: string }) => phase.status === 'concluida' || phase.status === 'entregue';

/** `AAAA-MM-DD` à meia-noite UTC, ou `NaN` quando ausente. */
function dayStart(day: string | null): number {
  return day === null ? Number.NaN : Date.parse(`${day}T00:00:00Z`);
}

/**
 * Duração de cada fase entregue (concluída ou esperando validação) cujo início se conhece. O fim é a data do commit mais antigo com o trailer da fase
 * (`dates`: hash para data ISO). O início é o maior fim entre as dependências; sem dependência, o `created` do plano.
 * Fica de fora a fase sem fim, com dependência de fim desconhecido, sem `created`, ou que terminou antes de começar.
 */
export function phaseDurations(plans: PacePlan[], dates: Map<string, string>): PhaseDuration[] {
  const out: PhaseDuration[] = [];
  for (const plan of plans) {
    const ends = new Map<string, number>();
    for (const phase of plan.phases) {
      if (!delivered(phase)) continue;
      const times = phase.commits.map((hash) => Date.parse(dates.get(hash) ?? '')).filter(Number.isFinite);
      if (times.length) ends.set(phase.id, Math.min(...times));
    }

    for (const phase of plan.phases) {
      const end = ends.get(phase.id);
      if (end === undefined) continue;
      const starts = phase.dependsOn.length ? phase.dependsOn.map((dep) => ends.get(dep) ?? Number.NaN) : [dayStart(plan.created)];
      const start = Math.max(...starts);
      if (!Number.isFinite(start) || start > end) continue;
      out.push({ plan: plan.id, phase: phase.id, end: new Date(end).toISOString(), days: (end - start) / DAY_MS });
    }
  }
  return out;
}

/**
 * Dias por fase: a mediana das `PACE_SAMPLE` fases concluídas mais recentes do projeto, de todos os planos.
 * `null` com menos de `PACE_MIN` fases.
 */
export function projectPace(durations: PhaseDuration[]): number | null {
  const recent = [...durations].sort((a, b) => Date.parse(b.end) - Date.parse(a.end)).slice(0, PACE_SAMPLE);
  if (recent.length < PACE_MIN) return null;
  const days = recent.map((d) => d.days).sort((a, b) => a - b);
  const middle = days.length >> 1;
  return days.length % 2 ? days[middle]! : (days[middle - 1]! + days[middle]!) / 2;
}

/**
 * Quando o plano termina: `now` mais um `pace` por fase não entregue, e `max(0, pace - dias desde startedAt)` para a
 * ativa. Um dev, fases em sequência: o paralelismo de `needs` não encurta a previsão.
 * `null` sem ritmo ou com o plano todo entregue.
 */
export function forecast(plan: PacePlan, pace: number | null, active: ActiveState | null, now: Date): string | null {
  if (pace === null) return null;
  let days = 0;
  let pending = 0;
  for (const phase of plan.phases) {
    if (delivered(phase)) continue;
    pending++;
    if (phase.status === 'ativa' && active?.plan === plan.id && active.phase === phase.id) {
      const started = Date.parse(active.startedAt);
      const elapsed = Number.isFinite(started) ? Math.max(0, (now.getTime() - started) / DAY_MS) : 0;
      days += Math.max(0, pace - elapsed);
    } else {
      days += pace;
    }
  }
  return pending ? new Date(now.getTime() + days * DAY_MS).toISOString() : null;
}

/** Dia local de `date`, como `AAAA-MM-DD`. A meta é um dia do calendário do dev, então "hoje" também. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Situação do plano frente à meta. Concluído vem antes de tudo; depois, sem meta; `atrasado` (hoje depois da meta,
 * com fase por fazer) não depende do ritmo; `sem-historico` quando falta ritmo para prever. A meta é do dia inteiro:
 * previsão no mesmo dia da meta está no prazo.
 */
export function deadlineStatus(plan: Pick<PacePlan, 'target'> & { phases: ReadonlyArray<{ status: string }> }, forecastAt: string | null, now: Date): DeadlineStatus {
  if (plan.phases.length && plan.phases.every((p) => p.status === 'concluida')) return 'concluido';
  if (plan.target === null) return 'sem-meta';
  if (localDay(now) > plan.target) return 'atrasado';
  // Tudo entregue, esperando só a validação: não há trabalho por prever.
  if (plan.phases.length && plan.phases.every(delivered)) return 'no-prazo';
  if (forecastAt === null) return 'sem-historico';
  return localDay(new Date(forecastAt)) > plan.target ? 'em-risco' : 'no-prazo';
}

/** Previsão e situação do plano de uma vez. */
export function outlook(plan: PacePlan, pace: number | null, active: ActiveState | null, now: Date): Outlook {
  const at = forecast(plan, pace, active, now);
  return { forecast: at, deadline: deadlineStatus(plan, at, now) };
}

/** `AAAA-MM-DD` como `DD/MM`, com o ano (`DD/MM/AAAA`) quando não é o de `now`. */
export function shortDate(day: string, now: Date): string {
  const [year, month, date] = day.split('-');
  return year === String(now.getFullYear()) ? `${date}/${month}` : `${date}/${month}/${year}`;
}

/** "2,1 dias", "1 dia", "5 h": a duração em dias com fração, em horas quando menor que um dia. */
export function formatDuration(days: number): string {
  const hours = Math.round(days * 24);
  if (hours < 24) return hours < 1 ? 'menos de 1 h' : `${hours} h`;
  const rounded = Math.round(days * 10) / 10;
  return rounded === 1 ? '1 dia' : `${rounded.toFixed(1).replace('.', ',')} dias`;
}

/** "2,5 dias/fase". */
export const formatPace = (days: number) => `${formatDuration(days)}/fase`;

/**
 * Estado da meta em uma frase, para alerta e painel: "em risco: previsão 18/11, meta 15/11". `null` quando não há o que
 * dizer (concluído ou sem meta).
 */
export function deadlineText(plan: { deadline: DeadlineStatus; target: string | null; forecast: string | null }, now: Date): string | null {
  const { deadline, target, forecast: at } = plan;
  if (target === null || deadline === 'concluido' || deadline === 'sem-meta') return null;
  const goal = `meta ${shortDate(target, now)}`;
  if (deadline === 'sem-historico') return `${goal} · previsão depois de ${PACE_MIN} fases concluídas`;
  const parts = [...(at ? [`previsão ${shortDate(localDay(new Date(at)), now)}`] : []), goal];
  return `${DEADLINE_LABEL[deadline]}: ${parts.join(', ')}`;
}

/** Linha extra do `builderdev status`: "previsão 18/11 · em risco (meta 15/11) · ritmo 2,5 dias/fase". */
export function formatOutlookLine(plan: Pick<PacePlan, 'target'>, result: Outlook, pace: number | null, now: Date): string | null {
  const parts: string[] = [];
  if (result.forecast) parts.push(`previsão ${shortDate(localDay(new Date(result.forecast)), now)}`);
  if (plan.target !== null && result.deadline !== 'concluido' && result.deadline !== 'sem-meta') {
    const goal = `meta ${shortDate(plan.target, now)}`;
    parts.push(
      result.deadline === 'sem-historico'
        ? `previsão depois de ${PACE_MIN} fases concluídas (${goal})`
        : `${DEADLINE_LABEL[result.deadline]} (${goal})`,
    );
  }
  if (pace !== null) parts.push(`ritmo ${formatPace(pace)}`);
  return parts.length ? parts.join(' · ') : null;
}
