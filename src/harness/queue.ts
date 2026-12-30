// Fila de execução segura do host. Serializa alterações da mesma referência, limita simultaneidade por host,
// projeto e provedor (separada do WIP de projetos), bloqueia duplicatas e dependências inelegíveis, e preserva diff e
// recuperação para processos órfãos ou interrompidos.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { listWorktreePaths } from '../git/worktree';
import { findPhase, findPlan, listPlans, ProjectError } from '../plan/find';
import { checkPhaseEligibility } from '../plan/next';
import { planStatus, readPlanLog } from '../plan/status';
import { findActivePhaseInClones, readState } from '../state';
import { findTask } from '../tasks/store';
import { type ExecutionLimits, readUserConfig, resolveConfigDir } from '../user-config';
import type { WorkRef } from './contracts';
import type { Actor } from './policy';
import { type WorkspaceInspection, type WorkspaceManager, type WorkspaceRecord, createWorkspaceManager } from './workspaces';

export type QueueJobState =
  | 'fila'
  | 'iniciando'
  | 'executando'
  | 'cancelamento-solicitado'
  | 'encerrada'
  | 'falha'
  | 'cancelada'
  | 'interrompida';

export type QueueErrorCode =
  | 'duplicate_work'
  | 'blocked_by_dependencies'
  | 'ineligible_work'
  | 'branch_advanced'
  | 'idempotency_mismatch'
  | 'not_found'
  | 'invalid_transition'
  | 'invalid_request';

export class QueueError extends ProjectError {
  constructor(
    readonly code: QueueErrorCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
    this.name = 'QueueError';
  }
}

export interface QueueJobProcess {
  pid: number | null;
  hostPid: number;
  startedAt: string;
}

export interface QueueJobRecovery {
  workspaceId: string;
  worktreePath: string;
  branch: string;
  baseSha: string;
  hasChanges: boolean;
  commitsAhead: number;
  hint: string;
}

export interface QueueJob {
  id: string;
  projectId: string;
  canonicalRoot: string;
  work: WorkRef;
  workKey: string;
  provider: string;
  adapter: string;
  exclusiveRef: string | null;
  baseBranch: string | null;
  baseSha: string;
  selectedDevFiles: string[];
  stageSelectedDevFiles: boolean;
  status: QueueJobState;
  workspaceId: string | null;
  worktreePath: string | null;
  branch: string | null;
  process: QueueJobProcess | null;
  orphan: boolean;
  error: string | null;
  recovery: QueueJobRecovery | null;
  idempotencyKey: string | null;
  payloadDigest: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EnqueueInput {
  repoDir: string;
  work: WorkRef;
  provider: string;
  adapter?: string;
  exclusiveRef?: string;
  expectedBaseSha?: string;
  selectedDevFiles?: readonly string[];
  stageSelectedDevFiles?: boolean;
  idempotencyKey?: string;
}

export interface EnqueueResult {
  job: QueueJob;
  replayed: boolean;
}

export interface QueueRunContext {
  job: QueueJob;
  workspace: WorkspaceRecord;
  signal: AbortSignal;
  reportPid: (pid: number) => void;
}

export interface QueueRunResult {
  outcome: 'encerrada' | 'falha' | 'cancelada' | 'interrompida';
  error?: string;
}

export interface QueueExecutor {
  run(ctx: QueueRunContext): Promise<QueueRunResult>;
}

export interface QueueOptions {
  configDir?: string;
  env?: NodeJS.ProcessEnv;
  worktreeRoot?: string;
  workspaces?: WorkspaceManager;
  executor?: QueueExecutor;
  limits?: Partial<ExecutionLimits>;
  now?: () => Date;
  autoPump?: boolean;
  isPidAlive?: (pid: number) => boolean;
  killPid?: (pid: number, signal?: NodeJS.Signals) => void;
}

export interface RecoverReport {
  deadOrphans: QueueJob[];
  aliveOrphans: QueueJob[];
  terminatedOrphans: QueueJob[];
}

interface QueueFile {
  version: 1;
  jobs: Record<string, QueueJob>;
  order: string[];
}

const ACTIVE_QUEUE_STATES = new Set<QueueJobState>(['fila', 'iniciando', 'executando', 'cancelamento-solicitado']);
const RUNNING_QUEUE_STATES = new Set<QueueJobState>(['iniciando', 'executando', 'cancelamento-solicitado']);
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export const queueWorkKey = (work: WorkRef): string =>
  work.kind === 'task' ? `task:${work.taskId}` : `phase:${work.planId}/${work.phaseId}`;

function defaultIsPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function defaultKillPid(pid: number, signal: NodeJS.Signals = 'SIGTERM'): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  try {
    process.kill(pid, signal);
  } catch { /* processo já encerrou */ }
}

export function createExecutionQueue(options: QueueOptions = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const isPidAlive = options.isPidAlive ?? defaultIsPidAlive;
  const killPid = options.killPid ?? defaultKillPid;
  const workspaces = options.workspaces ?? createWorkspaceManager({
    configDir: options.configDir,
    env,
    worktreeRoot: options.worktreeRoot,
    now,
  });

  const refTails = new Map<string, Promise<unknown>>();
  const activeControllers = new Map<string, AbortController>();
  const activeRuns = new Map<string, Promise<void>>();
  let activePump: Promise<QueueJob[]> | null = null;

  function queueFile(): string {
    return join(resolveConfigDir(options.configDir, env), 'harness', 'queue.json');
  }

  function loadQueue(): QueueFile {
    const file = queueFile();
    if (!existsSync(file)) return { version: 1, jobs: {}, order: [] };
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, '')) as Partial<QueueFile>;
      if (parsed.version !== 1 || !parsed.jobs || typeof parsed.jobs !== 'object' || !Array.isArray(parsed.order)) {
        return { version: 1, jobs: {}, order: [] };
      }
      return {
        version: 1,
        jobs: { ...parsed.jobs },
        order: parsed.order.filter((id): id is string => typeof id === 'string' && id in parsed.jobs!),
      };
    } catch {
      return { version: 1, jobs: {}, order: [] };
    }
  }

  function saveQueue(state: QueueFile): void {
    const file = queueFile();
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(tmp, file);
      try { chmodSync(file, 0o600); } catch { /* ACL do Windows */ }
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  /** Serializa operações que tocam a mesma referência Git ou o mesmo recurso canônico. */
  async function serializeRef<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = refTails.get(key) ?? Promise.resolve();
    const run = prev.then(() => fn(), () => fn());
    const tail = run.catch(() => undefined);
    refTails.set(key, tail);
    try {
      return await run;
    } finally {
      if (refTails.get(key) === tail) refTails.delete(key);
    }
  }

  /** Limites de processo da fila (nunca lê `wipLimit` de projetos). */
  function limits(): ExecutionLimits {
    const cfg = readUserConfig(options.configDir, env).executionLimits;
    return {
      host: options.limits?.host ?? cfg.host,
      project: options.limits?.project ?? cfg.project,
      provider: options.limits?.provider ?? cfg.provider,
    };
  }

  function occupiedPhaseRefs(state: QueueFile, projectId: string): Set<string> {
    const refs = new Set<string>();
    for (const id of state.order) {
      const job = state.jobs[id];
      if (!job || job.projectId !== projectId || job.work.kind !== 'phase') continue;
      if (ACTIVE_QUEUE_STATES.has(job.status) || job.status === 'interrompida') {
        refs.add(`${job.work.planId}/${job.work.phaseId}`);
      }
    }
    return refs;
  }

  function validateWorkEligibility(canonicalRoot: string, projectId: string, work: WorkRef, state: QueueFile): void {
    if (work.kind === 'task') {
      const task = findTask(canonicalRoot, work.taskId);
      if (task.plan || task.owner !== 'agente' || !['pronto', 'em-andamento'].includes(task.status)) {
        throw new QueueError(
          'ineligible_work',
          `Tarefa ${work.taskId} não é elegível para execução (status=${task.status}, owner=${task.owner}).`,
        );
      }
      return;
    }

    const entry = findPlan(canonicalRoot, work.planId);
    findPhase(entry, work.phaseId);
    const cloneRoots = listWorktreePaths(canonicalRoot);
    const activeClone = findActivePhaseInClones(cloneRoots, entry.id, work.phaseId);
    if (activeClone) {
      throw new QueueError('duplicate_work', `A fase ${entry.id}/${work.phaseId} já está ativa em outro clone.`);
    }

    const log = readPlanLog(canonicalRoot);
    const status = planStatus(entry, log, readState(canonicalRoot));
    const eligibility = checkPhaseEligibility(status, work.phaseId, {
      occupiedRefs: occupiedPhaseRefs(state, projectId),
    });
    if (!eligibility.eligible) {
      if (eligibility.reason === 'blocked_by_dependencies') {
        throw new QueueError(
          'blocked_by_dependencies',
          `A fase ${entry.id}/${work.phaseId} está bloqueada por dependências: ${eligibility.blockedBy.join(', ')}.`,
          { blockedBy: eligibility.blockedBy },
        );
      }
      if (eligibility.reason === 'already_active') {
        throw new QueueError('duplicate_work', `A fase ${entry.id}/${work.phaseId} já está ativa ou na fila.`);
      }
      throw new QueueError(
        'ineligible_work',
        `A fase ${entry.id}/${work.phaseId} não é elegível (${eligibility.reason}).`,
        { reason: eligibility.reason },
      );
    }
  }

  function recoveryOf(wsId: string): QueueJobRecovery | null {
    try {
      const inspection = workspaces.inspectWorkspace(wsId);
      return {
        workspaceId: wsId,
        worktreePath: inspection.recovery.worktreePath,
        branch: inspection.recovery.branch,
        baseSha: inspection.recovery.baseSha,
        hasChanges: inspection.recovery.hasChanges,
        commitsAhead: inspection.recovery.commitsAhead,
        hint: inspection.recovery.hint,
      };
    } catch {
      return null;
    }
  }

  function isJobOccupyingWork(job: QueueJob): boolean {
    if (ACTIVE_QUEUE_STATES.has(job.status)) return true;
    if (job.status === 'interrompida' && job.workspaceId) {
      const ws = workspaces.getWorkspace(job.workspaceId);
      return ws !== null && (ws.state === 'active' || ws.state === 'interrupted');
    }
    return false;
  }

  async function runJob(jobId: string): Promise<void> {
    const initial = loadQueue().jobs[jobId];
    if (!initial || initial.status !== 'iniciando' || !initial.workspaceId) return;
    const ws = workspaces.getWorkspace(initial.workspaceId);
    if (!ws) return;

    const controller = new AbortController();
    activeControllers.set(jobId, controller);

    const reportPid = (pid: number): void => {
      const current = loadQueue();
      const target = current.jobs[jobId];
      if (!target || (target.status !== 'iniciando' && target.status !== 'executando')) return;
      current.jobs[jobId] = {
        ...target,
        status: target.status === 'iniciando' ? 'executando' : target.status,
        process: {
          pid,
          hostPid: process.pid,
          startedAt: target.process?.startedAt ?? now().toISOString(),
        },
        updatedAt: now().toISOString(),
      };
      saveQueue(current);
    };

    try {
      if (!options.executor) {
        throw new QueueError('invalid_request', 'Nenhum executor configurado na fila.');
      }
      const result = await options.executor.run({
        job: initial,
        workspace: ws,
        signal: controller.signal,
        reportPid,
      });

      const current = loadQueue();
      const target = current.jobs[jobId];
      if (!target || !RUNNING_QUEUE_STATES.has(target.status)) return;

      const stamp = now().toISOString();
      const cancelledWhileRunning = target.status === 'cancelamento-solicitado' || controller.signal.aborted;
      const finalState: QueueJobState = cancelledWhileRunning
        ? 'cancelada'
        : result.outcome;

      let recovery: QueueJobRecovery | null = null;
      if (finalState === 'falha' || finalState === 'interrompida' || finalState === 'cancelada') {
        workspaces.markInterrupted(ws.id, result.error ?? finalState);
        recovery = recoveryOf(ws.id);
      }

      current.jobs[jobId] = {
        ...target,
        status: finalState,
        error: result.error ?? null,
        recovery,
        updatedAt: stamp,
        finishedAt: stamp,
      };
      saveQueue(current);
    } catch (err) {
      const current = loadQueue();
      const target = current.jobs[jobId];
      if (target && RUNNING_QUEUE_STATES.has(target.status)) {
        const stamp = now().toISOString();
        const cancelled = target.status === 'cancelamento-solicitado' || controller.signal.aborted;
        const reason = err instanceof Error ? err.message : String(err);
        workspaces.markInterrupted(ws.id, cancelled ? 'cancelled' : reason);
        current.jobs[jobId] = {
          ...target,
          status: cancelled ? 'cancelada' : 'interrompida',
          error: reason,
          recovery: recoveryOf(ws.id),
          updatedAt: stamp,
          finishedAt: stamp,
        };
        saveQueue(current);
      }
    } finally {
      activeControllers.delete(jobId);
      activeRuns.delete(jobId);
      if (options.autoPump) {
        triggerPump();
      }
    }
  }

  function triggerPump(): Promise<QueueJob[]> {
    const p = pump().finally(() => {
      if (activePump === p) activePump = null;
    });
    activePump = p;
    return p;
  }

  async function pump(): Promise<QueueJob[]> {
    const started: QueueJob[] = [];
    const currentLimits = limits();

    await serializeRef('__queue_dispatch__', async () => {
      const state = loadQueue();
      const running = Object.values(state.jobs).filter((j) => RUNNING_QUEUE_STATES.has(j.status));
      let hostRunning = running.length;
      const projectRunning = new Map<string, number>();
      const providerRunning = new Map<string, number>();
      const heldRefs = new Set<string>();

      for (const j of running) {
        projectRunning.set(j.projectId, (projectRunning.get(j.projectId) ?? 0) + 1);
        providerRunning.set(j.provider, (providerRunning.get(j.provider) ?? 0) + 1);
        if (j.exclusiveRef) heldRefs.add(`${j.projectId}\0${j.exclusiveRef}`);
      }

      for (const id of state.order) {
        if (hostRunning >= currentLimits.host) break;
        const job = state.jobs[id];
        if (!job || job.status !== 'fila') continue;

        const pCount = projectRunning.get(job.projectId) ?? 0;
        const provCount = providerRunning.get(job.provider) ?? 0;
        const refKey = job.exclusiveRef ? `${job.projectId}\0${job.exclusiveRef}` : null;

        if (pCount >= currentLimits.project) continue;
        if (provCount >= currentLimits.provider) continue;
        if (refKey && heldRefs.has(refKey)) continue;

        try {
          let dispatched = false;
          await serializeRef(`${job.projectId}\0workspace`, () => {
            const fresh = loadQueue();
            const liveJob = fresh.jobs[id];
            if (!liveJob || liveJob.status !== 'fila') return;
            // Revalida elegibilidade no momento do despacho (dependência ou branch pode ter mudado na fila).
            validateWorkEligibility(liveJob.canonicalRoot, liveJob.projectId, liveJob.work, {
              ...fresh,
              jobs: Object.fromEntries(Object.entries(fresh.jobs).filter(([k]) => k !== liveJob.id)),
            });
            const ws = workspaces.createWorkspace({
              attemptId: liveJob.id,
              repoDir: liveJob.canonicalRoot,
              work: liveJob.work,
              adapter: liveJob.adapter,
              baseSha: liveJob.baseSha,
              selectedDevFiles: liveJob.selectedDevFiles,
              stageSelectedDevFiles: liveJob.stageSelectedDevFiles,
            });
            const stamp = now().toISOString();
            const updated: QueueJob = {
              ...liveJob,
              status: 'iniciando',
              workspaceId: ws.id,
              worktreePath: ws.worktreePath,
              branch: ws.branch,
              process: { pid: null, hostPid: process.pid, startedAt: stamp },
              startedAt: stamp,
              updatedAt: stamp,
            };
            fresh.jobs[liveJob.id] = updated;
            saveQueue(fresh);
            started.push(updated);
            dispatched = true;
          });

          if (dispatched) {
            hostRunning += 1;
            projectRunning.set(job.projectId, pCount + 1);
            providerRunning.set(job.provider, provCount + 1);
            if (refKey) heldRefs.add(refKey);
          }
        } catch (err) {
          const fresh = loadQueue();
          const liveJob = fresh.jobs[id];
          if (liveJob && liveJob.status === 'fila') {
            const stamp = now().toISOString();
            fresh.jobs[id] = {
              ...liveJob,
              status: 'falha',
              error: err instanceof Error ? err.message : String(err),
              updatedAt: stamp,
              finishedAt: stamp,
            };
            saveQueue(fresh);
          }
        }
      }
    });

    for (const job of started) {
      const promise = runJob(job.id);
      activeRuns.set(job.id, promise);
    }
    return started;
  }

  return {
    serializeRef,

    limits,

    async enqueue(input: EnqueueInput): Promise<EnqueueResult> {
      const provider = input.provider.trim();
      if (!provider || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,63}$/.test(provider)) {
        throw new QueueError('invalid_request', 'Provedor inválido para a fila.');
      }
      const adapter = input.adapter?.trim() || 'host';
      const anchor = workspaces.anchorRepository(input.repoDir);
      if (input.expectedBaseSha && input.expectedBaseSha !== anchor.baseSha) {
        throw new QueueError('branch_advanced', 'A branch original avançou após a prévia. Atualize antes de enfileirar.');
      }
      const workKey = queueWorkKey(input.work);
      const selectedDevFiles = [...(input.selectedDevFiles ?? [])];
      const stageSelectedDevFiles = input.stageSelectedDevFiles === true;
      const digest = sha256(JSON.stringify([
        anchor.projectId,
        workKey,
        provider,
        adapter,
        input.exclusiveRef ?? null,
        selectedDevFiles,
        stageSelectedDevFiles,
      ]));

      const result = await serializeRef(`${anchor.projectId}\0enqueue:${workKey}`, () => {
        const state = loadQueue();
        if (input.idempotencyKey) {
          const existing = Object.values(state.jobs).find((j) => j.idempotencyKey === input.idempotencyKey);
          if (existing) {
            if (existing.payloadDigest !== digest) {
              throw new QueueError('idempotency_mismatch', 'Chave idempotente já usada com outro conteúdo.');
            }
            return { job: existing, replayed: true };
          }
        }

        const duplicate = Object.values(state.jobs).find(
          (j) => j.projectId === anchor.projectId && j.workKey === workKey && isJobOccupyingWork(j),
        );
        if (duplicate) {
          throw new QueueError(
            'duplicate_work',
            `Já existe execução ativa, na fila ou interrompida aguardando recuperação para ${workKey}.`,
            { jobId: duplicate.id, status: duplicate.status },
          );
        }

        validateWorkEligibility(anchor.repoRoot, anchor.projectId, input.work, state);

        const stamp = now().toISOString();
        const job: QueueJob = {
          id: randomUUID(),
          projectId: anchor.projectId,
          canonicalRoot: anchor.repoRoot,
          work: input.work,
          workKey,
          provider,
          adapter,
          exclusiveRef: input.exclusiveRef ?? null,
          baseBranch: anchor.baseBranch,
          baseSha: anchor.baseSha,
          selectedDevFiles,
          stageSelectedDevFiles,
          status: 'fila',
          workspaceId: null,
          worktreePath: null,
          branch: null,
          process: null,
          orphan: false,
          error: null,
          recovery: null,
          idempotencyKey: input.idempotencyKey ?? null,
          payloadDigest: input.idempotencyKey ? digest : null,
          createdAt: stamp,
          updatedAt: stamp,
          startedAt: null,
          finishedAt: null,
        };
        state.jobs[job.id] = job;
        state.order.push(job.id);
        saveQueue(state);
        return { job, replayed: false };
      });

      if (!result.replayed && options.autoPump) {
        await triggerPump();
      }
      return result;
    },

    pump,

    async waitForIdle(): Promise<void> {
      while (activeRuns.size > 0 || activePump !== null) {
        if (activePump) await activePump.catch(() => undefined);
        if (activeRuns.size > 0) await Promise.allSettled([...activeRuns.values()]);
      }
    },

    async cancel(jobId: string, opts: { reason?: string } = {}): Promise<{ job: QueueJob; cancelledInQueue: boolean }> {
      const reason = opts.reason?.trim() || 'Cancelado pelo usuário.';
      const state = loadQueue();
      const job = state.jobs[jobId];
      if (!job) throw new QueueError('not_found', 'Trabalho na fila não encontrado.');

      if (job.status === 'fila') {
        const stamp = now().toISOString();
        const updated: QueueJob = {
          ...job,
          status: 'cancelada',
          error: reason,
          updatedAt: stamp,
          finishedAt: stamp,
        };
        state.jobs[jobId] = updated;
        saveQueue(state);
        return { job: updated, cancelledInQueue: true };
      }

      if (!RUNNING_QUEUE_STATES.has(job.status)) {
        throw new QueueError('invalid_transition', `Não é possível cancelar um trabalho em ${job.status}.`);
      }

      const stamp = now().toISOString();
      state.jobs[jobId] = {
        ...job,
        status: 'cancelamento-solicitado',
        error: reason,
        updatedAt: stamp,
      };
      saveQueue(state);

      activeControllers.get(jobId)?.abort();
      if (job.process?.pid && isPidAlive(job.process.pid)) {
        killPid(job.process.pid, 'SIGTERM');
      }

      const runningPromise = activeRuns.get(jobId);
      if (runningPromise) {
        await runningPromise;
      } else {
        // Caso de execução órfã (sem Promise neste processo): preserva diff e conclui o cancelamento.
        const fresh = loadQueue();
        const cur = fresh.jobs[jobId]!;
        if (cur.workspaceId) workspaces.markInterrupted(cur.workspaceId, reason);
        const endStamp = now().toISOString();
        fresh.jobs[jobId] = {
          ...cur,
          status: 'cancelada',
          error: reason,
          recovery: cur.workspaceId ? recoveryOf(cur.workspaceId) : null,
          updatedAt: endStamp,
          finishedAt: endStamp,
        };
        saveQueue(fresh);
      }

      return { job: loadQueue().jobs[jobId]!, cancelledInQueue: false };
    },

    /**
     * Reconcilia processos órfãos após reinício ou queda do host: detecta PIDs mortos (e opcionalmente encerra órfãos
     * ainda vivos), preserva diff/commits das worktrees e libera a fila para recuperar a execução.
     */
    recover(opts: { terminateAliveOrphans?: boolean } = {}): RecoverReport {
      const state = loadQueue();
      const deadOrphans: QueueJob[] = [];
      const aliveOrphans: QueueJob[] = [];
      const terminatedOrphans: QueueJob[] = [];
      let changed = false;

      for (const id of state.order) {
        const job = state.jobs[id];
        if (!job || !RUNNING_QUEUE_STATES.has(job.status)) continue;
        // Se há Promise ativa neste processo para esta tentativa, ela não é órfã.
        if (activeRuns.has(id)) continue;

        const pid = job.process?.pid ?? null;
        const alive = pid !== null && isPidAlive(pid);
        if (alive) {
          if (opts.terminateAliveOrphans) {
            killPid(pid!, 'SIGTERM');
            if (isPidAlive(pid!)) killPid(pid!, 'SIGKILL');
            if (job.workspaceId) workspaces.markInterrupted(job.workspaceId, 'orphan_terminated');
            const stamp = now().toISOString();
            const updated: QueueJob = {
              ...job,
              status: 'interrompida',
              orphan: true,
              error: 'Processo órfão encerrado na recuperação do host; diff preservado.',
              recovery: job.workspaceId ? recoveryOf(job.workspaceId) : null,
              updatedAt: stamp,
              finishedAt: stamp,
            };
            state.jobs[id] = updated;
            terminatedOrphans.push(updated);
            changed = true;
          } else {
            aliveOrphans.push(job);
          }
          continue;
        }

        if (job.workspaceId) workspaces.markInterrupted(job.workspaceId, 'orphan_process');
        const stamp = now().toISOString();
        const updated: QueueJob = {
          ...job,
          status: 'interrompida',
          orphan: true,
          error: 'Processo encerrado inesperadamente; trabalho interrompido com diff preservado.',
          recovery: job.workspaceId ? recoveryOf(job.workspaceId) : null,
          updatedAt: stamp,
          finishedAt: stamp,
        };
        state.jobs[id] = updated;
        deadOrphans.push(updated);
        changed = true;
      }

      if (changed) saveQueue(state);
      return { deadOrphans, aliveOrphans, terminatedOrphans };
    },

    /** Libera/descarta uma worktree interrompida após conferência ou descarte explícito do humano. */
    resolveInterrupted(jobId: string, opts: { mode: 'integrated' | 'discard'; actor?: Actor; confirmed?: boolean; reason?: string; targetBranch?: string }): QueueJob {
      const state = loadQueue();
      const job = state.jobs[jobId];
      if (!job) throw new QueueError('not_found', 'Trabalho não encontrado.');
      if (job.workspaceId) {
        workspaces.removeWorkspace(job.workspaceId, opts);
      }
      const updated: QueueJob = {
        ...job,
        updatedAt: now().toISOString(),
      };
      state.jobs[jobId] = updated;
      saveQueue(state);
      return updated;
    },

    inspectJob(jobId: string): { job: QueueJob; workspace: WorkspaceInspection | null } {
      const job = loadQueue().jobs[jobId];
      if (!job) throw new QueueError('not_found', 'Trabalho não encontrado.');
      return {
        job,
        workspace: job.workspaceId ? workspaces.inspectWorkspace(job.workspaceId) : null,
      };
    },

    getJob(jobId: string): QueueJob | null {
      return loadQueue().jobs[jobId] ?? null;
    },

    snapshot() {
      const state = loadQueue();
      const jobs = state.order.map((id) => state.jobs[id]!).filter(Boolean);
      const currentLimits = limits();
      const byProject: Record<string, { running: number; queued: number }> = {};
      const byProvider: Record<string, { running: number; queued: number }> = {};
      let runningCount = 0;
      let queuedCount = 0;
      let interruptedCount = 0;

      for (const job of jobs) {
        const projBucket = (byProject[job.projectId] ??= { running: 0, queued: 0 });
        const provBucket = (byProvider[job.provider] ??= { running: 0, queued: 0 });
        if (RUNNING_QUEUE_STATES.has(job.status)) {
          runningCount += 1;
          projBucket.running += 1;
          provBucket.running += 1;
        } else if (job.status === 'fila') {
          queuedCount += 1;
          projBucket.queued += 1;
          provBucket.queued += 1;
        } else if (job.status === 'interrompida') {
          interruptedCount += 1;
        }
      }

      return {
        limits: currentLimits,
        runningCount,
        queuedCount,
        interruptedCount,
        byProject,
        byProvider,
        jobs,
      };
    },
  };
}

export type ExecutionQueue = ReturnType<typeof createExecutionQueue>;
