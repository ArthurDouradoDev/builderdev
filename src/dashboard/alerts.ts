import { deadlineText } from '../plan/pace';
import type { BuilderdevInfo } from './builderdev';
import type { Project } from './scan';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Mudança sem commit mais antiga que isto vira alerta. */
export const STALE_CHANGES_MS = 2 * DAY_MS;
/** Projeto sem atividade há mais que isto conta como parado. */
export const IDLE_MS = 30 * DAY_MS;
/** Fase ativa há mais que isto, com o projeto sem atividade desde antes disso, conta como parada. */
export const STALLED_PHASE_MS = 3 * DAY_MS;
/** Plano com fase pendente, sem fase ativa e sem commit de fase há mais que isto, conta como parado. */
export const IDLE_PLAN_MS = 14 * DAY_MS;
/** Fase entregue esperando validação há mais que isto: o alerta passa de informação a atenção. */
export const AWAITING_MS = 3 * DAY_MS;

export type AlertCode =
  | 'mudancas-paradas'
  | 'atras-do-remoto'
  | 'sem-push'
  | 'parado'
  | 'sem-git'
  | 'verify-falhou'
  | 'fase-bloqueada'
  | 'fase-ativa-concluida'
  | 'plano-invalido'
  | 'erro-repetido'
  | 'plano-atrasado'
  | 'plano-em-risco'
  | 'fase-parada'
  | 'plano-parado'
  | 'fora-do-escopo'
  | 'builderdev-desatualizado'
  | 'aguardando-validacao'
  | 'portao-sem-auditoria'
  | 'trailer-perdido';

export interface Alert {
  code: AlertCode;
  plan?: string;
  severity: 'atencao' | 'info';
  message: string;
}

export type AlertInput = Pick<Project, 'kind' | 'git' | 'lastActivity'> & { builderdev?: BuilderdevInfo | null };

/** Alertas de `project` no instante `now`, os de atenção primeiro. */
export function alertsFor(project: AlertInput, now: Date): Alert[] {
  const alerts: Alert[] = [];
  const age = (iso: string | null) => (iso === null ? null : now.getTime() - Date.parse(iso));
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  if (project.kind === 'sem-git') {
    alerts.push({ code: 'sem-git', severity: 'info', message: 'pasta sem git' });
  }

  const git = project.git;
  if (git) {
    const oldest = age(git.changes.oldestMtime);
    if (oldest !== null && oldest > STALE_CHANGES_MS) {
      alerts.push({ code: 'mudancas-paradas', severity: 'atencao', message: `mudanças sem commit há ${formatAge(oldest)}` });
    }
    if (git.behind !== null && git.behind > 0) {
      alerts.push({ code: 'atras-do-remoto', severity: 'atencao', message: `${plural(git.behind, 'commit', 'commits')} atrás do remoto` });
    }
    if (git.ahead !== null && git.ahead > 0) {
      alerts.push({ code: 'sem-push', severity: 'info', message: `${plural(git.ahead, 'commit', 'commits')} sem push` });
    }
  }

  if (project.builderdev) alerts.push(...builderdevAlerts(project.builderdev, project.lastActivity, now));

  const idle = age(project.lastActivity);
  if (idle !== null && idle > IDLE_MS) {
    alerts.push({ code: 'parado', severity: 'info', message: `sem atividade há ${formatAge(idle)}` });
  }

  return alerts.sort((a, b) => Number(b.severity === 'atencao') - Number(a.severity === 'atencao'));
}

/**
 * Há quanto tempo o projeto está sem atividade (ms) quando a fase ativa, iniciada em `startedAt`, conta como parada:
 * ativa há mais de `STALLED_PHASE_MS` e sem atividade (commit ou mudança) há mais que isso também. `null` caso contrário,
 * inclusive com data ausente ou ilegível.
 */
export function stalledFor(startedAt: string, lastActivity: string | null, now: Date): number | null {
  const started = Date.parse(startedAt);
  const last = lastActivity === null ? Number.NaN : Date.parse(lastActivity);
  if (!Number.isFinite(started) || !Number.isFinite(last)) return null;
  const idle = now.getTime() - last;
  return now.getTime() - started > STALLED_PHASE_MS && idle > STALLED_PHASE_MS ? idle : null;
}

function builderdevAlerts(bd: BuilderdevInfo, lastActivity: string | null, now: Date): Alert[] {
  const alerts: Alert[] = [];
  const { active, lastVerify } = bd;

  if (active && lastVerify?.result === 'falhou') {
    // Quando falhou, a linha "verify:" do card já diz.
    const command = lastVerify.command ? `: ${lastVerify.command}` : '';
    alerts.push({ code: 'verify-falhou', severity: 'atencao', message: `verificação da ${active.phase} falhou${command}` });
  }
  if (active && active.blockedBy.length) {
    alerts.push({ code: 'fase-bloqueada', severity: 'atencao', message: `fase ativa ${active.phase} bloqueada: aguarda ${active.blockedBy.join(', ')}` });
  }
  if (active?.status === 'concluida' || active?.status === 'entregue') {
    const state = active.status === 'concluida' ? 'já está concluída' : 'já foi entregue';
    alerts.push({ code: 'fase-ativa-concluida', severity: 'info', message: `a fase ativa ${active.phase} ${state}` });
  }

  if (bd.awaiting.length) {
    const n = bd.awaiting.length;
    // A mais antiga decide a severidade: é ela que está esperando há mais tempo.
    const oldest = bd.awaiting[0]!;
    const waited = oldest.deliveredAt ? now.getTime() - Date.parse(oldest.deliveredAt) : Number.NaN;
    const late = Number.isFinite(waited) && waited > AWAITING_MS;
    const which = bd.awaiting.map((a) => `${a.plan}/${a.phase}`).join(', ');
    const since = Number.isFinite(waited) ? ` (a mais antiga há ${formatAge(waited)})` : '';
    alerts.push({
      code: 'aguardando-validacao',
      severity: late ? 'atencao' : 'info',
      message: `${n} ${n === 1 ? 'fase aguardando' : 'fases aguardando'} validação: ${which}${since}`,
    });
  }

  for (const lost of bd.lostTrailers) {
    const command = `builderdev record ${lost.ref}${lost.key === 'Plan-Approve' ? ' --approve' : ''}`;
    alerts.push({ code: 'trailer-perdido', severity: 'atencao', message: `trailer ${lost.key}: ${lost.ref} perdido em ${lost.short}: ${command}` });
  }
  for (const { ref, gates } of bd.auditGaps) {
    alerts.push({ code: 'portao-sem-auditoria', severity: 'atencao', message: `${ref} sem resultado de auditoria para ${gates.join(', ')} no commit de entrega` });
  }
  const stalled = active?.status === 'ativa' ? stalledFor(active.startedAt, lastActivity, now) : null;
  if (active && stalled !== null) {
    alerts.push({ code: 'fase-parada', severity: 'atencao', message: `fase ativa ${active.phase} parada: projeto sem atividade há ${formatAge(stalled)}` });
  }
  if (active?.status === 'ativa' && bd.outOfScope.length) {
    const [first] = bd.outOfScope;
    const n = bd.outOfScope.length;
    const files = `${n} ${n === 1 ? 'arquivo alterado' : 'arquivos alterados'}`;
    alerts.push({ code: 'fora-do-escopo', severity: 'info', message: `${files} fora do escopo da fase ${active.phase} (primeiro: ${first})` });
  }

  const invalid = bd.plans.filter((p) => p.lintErrors > 0);
  if (invalid.length) {
    const errors = invalid.reduce((sum, p) => sum + p.lintErrors, 0);
    const which = invalid.length === 1 ? `plano ${invalid[0]!.id}` : `planos ${invalid.map((p) => p.id).join(', ')}`;
    alerts.push({ code: 'plano-invalido', severity: 'atencao', message: `${which} com ${errors} ${errors === 1 ? 'erro' : 'erros'} no lint` });
  }

  for (const plan of bd.plans) {
    if (plan.deadline !== 'atrasado' && plan.deadline !== 'em-risco') continue;
    const code = plan.deadline === 'atrasado' ? 'plano-atrasado' : 'plano-em-risco';
    alerts.push({ code, severity: 'atencao', plan: plan.id, message: `plano ${plan.id} ${deadlineText(plan, now)}` });
  }

  for (const plan of bd.plans) {
    // Plano com tudo entregue espera o humano, não a IA: quem avisa é o `aguardando-validacao`.
    if (plan.error || plan.done + plan.counts.entregue >= plan.total || plan.counts.ativa > 0) continue;
    // Sem nenhum commit de fase, conta desde a criação do plano.
    const since = plan.lastStep ?? (plan.created ? `${plan.created}T00:00:00Z` : null);
    const idle = since === null ? Number.NaN : now.getTime() - Date.parse(since);
    if (idle > IDLE_PLAN_MS) {
      alerts.push({ code: 'plano-parado', severity: 'info', plan: plan.id, message: `plano ${plan.id} parado: sem commit de fase há ${formatAge(idle)}` });
    }
  }

  if (bd.memory.repeated > 0) {
    const n = bd.memory.repeated;
    alerts.push({ code: 'erro-repetido', severity: 'info', message: `${n} ${n === 1 ? 'erro registrado voltou' : 'erros registrados voltaram'} a acontecer` });
  }

  const { project, plugin, recorded } = bd.sync;
  if (project !== plugin) {
    const which = !recorded ? 'sem versão registrada' : project ? `builderdev ${project}` : 'sincronização pendente';
    alerts.push({ code: 'builderdev-desatualizado', severity: 'info', message: `${which} · plugin ${plugin} · /builderdev:sync` });
  }
  return alerts;
}

/** Duração em texto curto: "5 min", "3 h", "2 dias", "4 meses". */
export function formatAge(ms: number): string {
  if (ms < 60 * MINUTE_MS) return `${Math.max(1, Math.floor(ms / MINUTE_MS))} min`;
  if (ms < DAY_MS) return `${Math.floor(ms / (60 * MINUTE_MS))} h`;
  const days = Math.floor(ms / DAY_MS);
  if (days < 60) return `${days} ${days === 1 ? 'dia' : 'dias'}`;
  const months = Math.floor(days / 30);
  if (months < 24) return `${months} meses`;
  return `${Math.floor(days / 365)} anos`;
}
