// Aprovar e rejeitar fases entregues: a única autoridade que fica com o humano. Os dois recusam rodar dentro de uma
// sessão de agente; o hook `PreToolUse` (src/hooks/guard.ts) nega antes, e esta recusa cobre o que escapar dele.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { APPROVE_KEY, git, hasCommits } from '../git/log';
import { clearState, readState, writeState, type ActiveState } from '../state';
import { ProjectError, findPhase, findPlan, parsePhaseRef } from './find';
import { notePath } from './notes';
import { STATUS_LABEL, planStatus, readPlanLog, type PhaseState } from './status';

/**
 * Variáveis que o host do agente define no shell das ferramentas. No Claude Code (`CLAUDECODE=1`) e no Antigravity
 * (`ANTIGRAVITY_AGENT=1`), o ambiente carrega a variável; o terminal do humano não tem nenhuma delas.
 */
export const AGENT_ENV = ['CLAUDECODE', 'ANTIGRAVITY_AGENT', 'CODEX_THREAD_ID'] as const;

/** Lança quando `env` é o de uma sessão de agente: aprovar e rejeitar são decisões do humano. */
export function assertHuman(action: string, env: NodeJS.ProcessEnv = process.env): void {
  const name = AGENT_ENV.find((key) => env[key]);
  if (name) {
    throw new ProjectError(`${action} é decisão do humano e foi recusado dentro de uma sessão de agente (${name} definido): rode no seu terminal, fora da sessão, ou use o painel`);
  }
}

/**
 * Commit vazio sobre `HEAD`, feito por `commit-tree` com a árvore de `HEAD` e `update-ref`: não leva o que estiver no
 * index, não dispara os hooks de commit (o `prepare-commit-msg` poria o trailer da fase ativa) e não mexe na working
 * tree. Devolve o hash.
 */
export function emptyCommit(root: string, message: string, reflog: string): string {
  if (!hasCommits(root)) throw new ProjectError('repositório sem commits: nada a registrar');
  const head = git(['rev-parse', 'HEAD'], root).trim();
  const tree = git(['rev-parse', 'HEAD^{tree}'], root).trim();
  // Mensagem por arquivo: um argumento com quebras de linha é frágil no Windows.
  const file = join(git(['rev-parse', '--absolute-git-dir'], root).trim(), 'BUILDERDEV_MSG');
  writeFileSync(file, message);
  try {
    const hash = git(['commit-tree', tree, '-p', head, '-F', file], root).trim();
    git(['update-ref', '-m', reflog, 'HEAD', hash, head], root);
    return hash;
  } finally {
    rmSync(file, { force: true });
  }
}

export interface ApproveResult {
  /** `plano/fase` aprovadas. */
  refs: string[];
  hash: string;
  /** A fase ativa deste clone era uma das aprovadas e foi encerrada. */
  clearedActive: ActiveState | null;
}

/** Fase do plano no status atual, ou erro de projeto quando ela não existe. */
function phaseStatus(root: string, ref: string): { plan: string; phase: PhaseState; approvalSince: string | null } {
  const { plan: planId, phase: phaseId } = parsePhaseRef(ref);
  const entry = findPlan(root, planId);
  findPhase(entry, phaseId);
  const log = readPlanLog(root);
  const phase = planStatus(entry, log, readState(root)).phases.find((p) => p.id === phaseId)!;
  return { plan: entry.id, phase, approvalSince: log.approvalSince };
}

/** Por que uma fase que não está `entregue` não pode ser aprovada nem rejeitada. */
function notDelivered(ref: string, phase: PhaseState, approvalSince: string | null): string {
  if (phase.status === 'concluida' && approvalSince === null) {
    return `${ref} já conta como concluída: o projeto não exige aprovação (sem approval_since em .dev/builderdev.json; builderdev sync grava)`;
  }
  if (phase.status === 'concluida') return `${ref} já está concluída`;
  if (phase.status === 'ativa' && phase.commits.length) return `${ref} foi reaberta e está ativa: só a próxima entrega pode ser aprovada`;
  return `${ref} está ${STATUS_LABEL[phase.status]}: só fase entregue espera validação`;
}

/**
 * `builderdev approve <plano>/<fase>`, ou `<plano> --all` para todas as fases entregues do plano: um commit vazio
 * `chore: aprova ...` com um trailer `Plan-Approve` por fase. Recusa fase que não está entregue e sessão de agente.
 */
export function approvePhases(root: string, target: string, { all = false, env = process.env, expectedCommit }: { all?: boolean; env?: NodeJS.ProcessEnv; expectedCommit?: string } = {}): ApproveResult {
  assertHuman('aprovar fase', env);
  let refs: string[];
  if (all) {
    const planId = target.includes('/') ? parsePhaseRef(target).plan : target.trim();
    const entry = findPlan(root, planId);
    refs = planStatus(entry, readPlanLog(root), readState(root))
      .phases.filter((p) => p.status === 'entregue')
      .map((p) => `${entry.id}/${p.id}`);
    if (!refs.length) throw new ProjectError(`nenhuma fase de ${entry.id} esperando validação`);
  } else {
    const { plan, phase, approvalSince } = phaseStatus(root, target);
    const ref = `${plan}/${phase.id}`;
    if (phase.status !== 'entregue') throw new ProjectError(notDelivered(ref, phase, approvalSince));
    if (expectedCommit && phase.commits[0] !== expectedCommit) {
      throw new ProjectError('A entrega mudou. Reabra a fase para conferir o commit atual.');
    }
    refs = [ref];
  }

  const plan = refs[0]!.split('/')[0]!;
  const subject = `chore: aprova ${plan}/${refs.map((r) => r.slice(plan.length + 1)).join(', ')}`;
  const message = `${subject}\n\n${refs.map((r) => `${APPROVE_KEY}: ${r}`).join('\n')}\n`;
  const hash = emptyCommit(root, message, `builderdev approve: ${refs.join(' ')}`);

  const state = readState(root);
  const clearedActive = state && refs.includes(`${state.plan}/${state.phase}`) ? clearState(root) : null;
  return { refs, hash, clearedActive };
}

export interface RejectResult {
  ref: string;
  /** Nota de retomada, relativa à raiz. */
  note: string;
  previous: ActiveState | null;
}

/**
 * `builderdev reject <plano>/<fase> "<motivo>"`: grava o motivo no topo da nota de retomada e reativa a fase. É local:
 * sem aprovação, a fase já não está concluída para ninguém.
 */
export function rejectPhase(root: string, target: string, reason: string, { env = process.env, now = new Date(), expectedCommit }: { env?: NodeJS.ProcessEnv; now?: Date; expectedCommit?: string } = {}): RejectResult {
  assertHuman('rejeitar fase', env);
  const motive = reason.replace(/\s+/g, ' ').trim();
  if (!motive) throw new ProjectError('diga o motivo da rejeição: builderdev reject <plano>/<fase> "<motivo>"');
  const { plan, phase, approvalSince } = phaseStatus(root, target);
  const ref = `${plan}/${phase.id}`;
  if (phase.status !== 'entregue') throw new ProjectError(notDelivered(ref, phase, approvalSince));
  if (expectedCommit && phase.commits[0] !== expectedCommit) {
    throw new ProjectError('A entrega mudou. Reabra a fase para conferir o commit atual.');
  }

  const note = notePath(plan, phase.id);
  const file = join(root, note);
  const previousNote = existsSync(file) ? readFileSync(file, 'utf8').replace(/^﻿/, '').trim() : '';
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `Rejeitada: ${motive}\n${previousNote ? `${previousNote}\n` : ''}`);

  const previous = readState(root);
  writeState(root, { plan, phase: phase.id, startedAt: now.toISOString() });
  return { ref, note, previous };
}
