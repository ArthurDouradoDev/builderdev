// Reparo de trailers: o squash feito fora do hook, o cherry-pick (que recusa o commit vazio de aprovação) e as
// reescritas de histórico podem apagar `Plan-Step` e `Plan-Approve`. O `record` repõe o registro num commit vazio.
import { APPROVE_KEY, TRAILER_KEY, type LostTrailer } from '../git/log';
import { assertHuman, emptyCommit } from './approve';
import { findPhase, findPlan, parsePhaseRef } from './find';

export interface RecordResult {
  ref: string;
  key: typeof TRAILER_KEY | typeof APPROVE_KEY;
  hash: string;
}

/**
 * `builderdev record <plano>/<fase> [--approve]`: commit vazio de registro com o trailer da entrega ou, com `approve`,
 * da aprovação. Com `approve`, recusa rodar numa sessão de agente, como o `approve`.
 */
export function recordPhase(root: string, target: string, { approve = false, env = process.env }: { approve?: boolean; env?: NodeJS.ProcessEnv } = {}): RecordResult {
  if (approve) assertHuman('registrar aprovação', env);
  const { plan: planId, phase: phaseId } = parsePhaseRef(target);
  const entry = findPlan(root, planId);
  const phase = findPhase(entry, phaseId);
  const ref = `${entry.id}/${phase.id}`;
  const key = approve ? APPROVE_KEY : TRAILER_KEY;
  const subject = approve ? `chore: registra aprovação de ${ref}` : `chore: registra entrega de ${ref}`;
  const hash = emptyCommit(root, `${subject}\n\n${key}: ${ref}\n`, `builderdev record: ${key} ${ref}`);
  return { ref, key, hash };
}

/** O comando que repõe um trailer perdido, pronto para copiar. */
export function recordCommand(lost: Pick<LostTrailer, 'key' | 'ref'>): string {
  return `builderdev record ${lost.ref}${lost.key === APPROVE_KEY ? ' --approve' : ''}`;
}

/** "trailer perdido em 1a2b3c4 (Plan-Step: p/f1): builderdev record p/f1". */
export function formatLostTrailer(lost: LostTrailer): string {
  return `trailer perdido em ${lost.short} (${lost.key}: ${lost.ref}): ${recordCommand(lost)}`;
}
