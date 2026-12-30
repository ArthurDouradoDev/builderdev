import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { listWorktreePaths } from './git/worktree';
import { ProjectError, findPhase, findPlan, parsePhaseRef } from './plan/find';
import { readResumeNote } from './plan/notes';
import { planStatus, readPlanLog, type PlanLog } from './plan/status';

/** Fase ativa deste clone. Fica em `.dev/.local/`, fora do git: cada dev tem a sua. */
export interface ActiveState {
  plan: string;
  phase: string;
  startedAt: string;
}

export const STATE_FILE = '.dev/.local/state.json';

/** Estado gravado, ou `null` quando não há fase ativa ou o arquivo não é um estado válido. */
export function readState(root: string): ActiveState | null {
  const file = join(root, STATE_FILE);
  if (!existsSync(file)) return null;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as Partial<ActiveState>;
    if (typeof data.plan !== 'string' || typeof data.phase !== 'string') return null;
    return { plan: data.plan, phase: data.phase, startedAt: typeof data.startedAt === 'string' ? data.startedAt : '' };
  } catch {
    return null;
  }
}

export interface CloneActiveState {
  root: string;
  state: ActiveState;
}

const win32 = process.platform === 'win32';

function canonicalPath(dir: string): string {
  try {
    return realpathSync.native(dir);
  } catch {
    return resolve(dir);
  }
}

function sameClone(a: string, b: string): boolean {
  const ca = canonicalPath(a);
  const cb = canonicalPath(b);
  return win32 ? ca.toLowerCase() === cb.toLowerCase() : ca === cb;
}

export function writeState(root: string, state: ActiveState): void {
  const file = join(root, STATE_FILE);
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.state-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

/** Lê a fase ativa de cada clone/worktree conhecido, sem duplicar caminhos equivalentes. */
export function readCloneStates(roots: readonly string[]): CloneActiveState[] {
  const seen = new Set<string>();
  const out: CloneActiveState[] = [];
  for (const dir of roots) {
    const canon = canonicalPath(dir);
    const key = win32 ? canon.toLowerCase() : canon;
    if (seen.has(key)) continue;
    seen.add(key);
    const state = readState(canon);
    if (state) out.push({ root: canon, state });
  }
  return out;
}

/** Localiza outro clone/worktree onde `<plan>/<phase>` já está ativa, ou `null`. */
export function findActivePhaseInClones(
  roots: readonly string[],
  plan: string,
  phase: string,
  excludeRoot?: string,
): CloneActiveState | null {
  for (const entry of readCloneStates(roots)) {
    if (excludeRoot && sameClone(entry.root, excludeRoot)) continue;
    if (entry.state.plan === plan && entry.state.phase === phase) return entry;
  }
  return null;
}

/** Estados ativos de todas as worktrees do repositório que contém `root`. */
export function listActiveWorktreeStates(root: string): CloneActiveState[] {
  return readCloneStates(listWorktreePaths(root));
}

/** Apaga o estado. Devolve o que estava gravado. */
export function clearState(root: string): ActiveState | null {
  const previous = readState(root);
  rmSync(join(root, STATE_FILE), { force: true });
  return previous;
}

export interface StuckState {
  state: ActiveState;
  /** `entregue` ou `concluida`: a fase ativa já foi entregue depois de ter sido iniciada. */
  status: 'entregue' | 'concluida';
  /** Commit de entrega mais recente. */
  commit: string;
}

/**
 * Fase ativa que ficou para trás: o commit de entrega veio depois do `start` (o status dela é `entregue` ou
 * `concluida`, não `ativa`) e não há nota de rejeição. É o que o hook `post-commit` limparia; sem ele (clone sem o hook,
 * commit feito antes da instalação), o `SessionStart` limpa. `null` sem fase ativa, com a fase ainda ativa ou ilegível.
 */
export function stuckState(root: string, log: PlanLog = readPlanLog(root)): StuckState | null {
  const state = readState(root);
  if (!state) return null;
  try {
    const entry = findPlan(root, state.plan);
    findPhase(entry, state.phase);
    const phase = planStatus(entry, log, state).phases.find((p) => p.id === state.phase)!;
    if (phase.status !== 'entregue' && phase.status !== 'concluida') return null;
    if (readResumeNote(root, state.plan, state.phase)?.rejected) return null;
    return { state, status: phase.status, commit: phase.commits[0]! };
  } catch {
    return null;
  }
}

/** Limpa o estado preso (ver `stuckState`). Devolve o que foi limpo. */
export function releaseStuckState(root: string, log?: PlanLog): StuckState | null {
  const stuck = stuckState(root, log);
  if (stuck) clearState(root);
  return stuck;
}

export interface StartResult {
  state: ActiveState;
  title: string;
  previous: ActiveState | null;
  warnings: string[];
}

/**
 * `builderdev start <plano>/<fase>`: valida que a fase existe e grava o estado.
 * Fase bloqueada só é ativada com `force`; fase já concluída ou entregue é ativada com aviso.
 */
export function startPhase(
  root: string,
  ref: string,
  { force = false, now = new Date(), otherRoots }: { force?: boolean; now?: Date; otherRoots?: readonly string[] } = {},
): StartResult {
  const { plan: planId, phase: phaseId } = parsePhaseRef(ref);
  const entry = findPlan(root, planId);
  const phase = findPhase(entry, phaseId);

  const status = planStatus(entry, readPlanLog(root), null).phases.find((p) => p.id === phase.id)!;
  const warnings: string[] = [];
  const cloneRoots = otherRoots ?? listWorktreePaths(root);
  const activeElsewhere = findActivePhaseInClones(cloneRoots, entry.id, phase.id, root);
  if (status.status === 'concluida') {
    warnings.push(`${ref} já está concluída (${status.commits[0]!.slice(0, 7)}); os próximos commits também recebem o trailer`);
  } else if (status.status === 'entregue') {
    warnings.push(`${ref} já foi entregue (${status.commits[0]!.slice(0, 7)}); um novo commit da fase é uma correção, e ela volta a esperar validação`);
  } else {
    if (activeElsewhere) {
      const reason = `${ref} já está ativa em outro clone (${activeElsewhere.root})`;
      if (!force) throw new ProjectError(`${reason} (use --force para ativar mesmo assim)`);
      warnings.push(reason);
    }
    if (status.blockedBy.length) {
      const reason = `${ref} está bloqueada: aguarda ${status.blockedBy.join(', ')}`;
      if (!force) throw new ProjectError(`${reason} (use --force para ativar mesmo assim)`);
      warnings.push(reason);
    }
  }

  const previous = readState(root);
  const state: ActiveState = { plan: entry.id, phase: phase.id, startedAt: now.toISOString() };
  writeState(root, state);
  return { state, title: phase.title, previous, warnings };
}
