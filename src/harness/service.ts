// Serviço de aplicação do host. Recebe um ator que o host já resolveu e devolve só o que os contratos permitem: ids
// opacos, nunca caminhos. As entradas (API v1, e no futuro MCP e remoto) chamam estas funções; as regras ficam aqui.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { findPhase, findPlan, listPlans, ProjectError } from '../plan/find';
import { planStatusSafe, readPlanLog } from '../plan/status';
import { readState } from '../state';
import { clip, cleanText } from '../client/schema';
import { findTask, listTasks } from '../tasks/store';
import { resolveConfigDir } from '../user-config';
import {
  CAPABILITIES, DEFAULT_PAGE_SIZE, ERROR_STATUS, PROTOCOL, RETRYABLE_ERRORS,
  type Action, type AttemptPreview, type AttemptState, type AttemptSummary, type ErrorCode, type ErrorResponse,
  type Meta, type ProjectSummary, type StartAttemptCommand, type WorkDetail, type WorkRef,
  type WorkSummary,
} from './contracts';
import { createIdentityRegistry, type ProjectIdentity } from './identity';
import { type Actor, allowedActions, authorize, redactPaths } from './policy';
import { createPilot } from './pilot';
import { T3_VERSION } from './runners/t3';

/** Falha de negócio com código do contrato. O transporte a converte em resposta; o serviço nunca fala HTTP. */
export class ServiceError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: ErrorResponse['error']['details'],
    readonly replayed = false,
  ) {
    super(message);
    this.name = 'ServiceError';
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }

  get retryable(): boolean {
    return RETRYABLE_ERRORS.has(this.code);
  }
}

export type PilotRunnerFactory = NonNullable<NonNullable<Parameters<typeof createPilot>[1]>['runner']>;

export interface ProjectEntry {
  name: string;
  path: string;
  kind: 'sem-git' | 'git' | 'builderdev';
  lastActivity: string | null;
}

export interface ServiceDeps {
  /** Pasta cujas subpastas são os projetos. */
  root: () => string;
  /** Projetos da raiz (a varredura em cache do painel). */
  projects: () => Promise<ProjectEntry[]>;
  configDir?: string;
  env: NodeJS.ProcessEnv;
  version: string;
  now?: () => Date;
  /** Fábrica do executor. Só o código que embute o host a escolhe; clientes nunca. */
  runner?: PilotRunnerFactory;
  /** Segredo que amarra a confirmação ao que a pessoa viu. Padrão: aleatório por processo. */
  secret?: Buffer;
}

export type PageQuery = { limit?: number; cursor?: string };
export type Page<T> = { items: T[]; nextCursor: string | null };

export interface Outcome<T> {
  status: number;
  body: T;
  replayed: boolean;
}

interface Project {
  id: string;
  name: string;
  path: string;
  kind: 'git' | 'builderdev';
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const TASK_ACTIONS: readonly Action[] = ['work.read', 'attempt.preview', 'attempt.read', 'attempt.start', 'task.write', 'task.decide'];
const PHASE_ACTIONS: readonly Action[] = ['work.read', 'plan.decide'];
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const IDEMPOTENCY_MAX = 512;
const TASK_STATES_THAT_DELEGATE = ['pronto', 'em-andamento'];

export function createHarnessService(deps: ServiceDeps) {
  const now = () => (deps.now ?? (() => new Date()))();
  const identities = createIdentityRegistry({ configDir: deps.configDir, env: deps.env });
  const secret = deps.secret ?? randomBytes(32);
  const stored = new Map<string, { digest: string; at: number; outcome: StoredOutcome }>();
  const tails = new Map<string, Promise<unknown>>();

  type StoredOutcome =
    | { kind: 'ok'; status: number; body: unknown }
    | { kind: 'error'; code: ErrorCode; message: string; details?: ErrorResponse['error']['details'] };

  // --- apoio ------------------------------------------------------------------------------------------------------

  function knownRoots(extra: string[] = []): string[] {
    const roots = [deps.root(), homedir(), ...extra];
    try { roots.push(resolveConfigDir(deps.configDir, deps.env)); } catch { /* sem perfil */ }
    return roots;
  }

  /** Texto do host que pode ter vindo de erro, arquivo ou agente: sem caminho, sem controle, com limite. */
  function safeText(text: string, max: number, extraRoots: string[] = []): string {
    return clip(cleanText(redactPaths(text, knownRoots(extraRoots))), max).text;
  }

  function instant(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const time = Date.parse(value);
    return Number.isFinite(time) ? new Date(time).toISOString() : null;
  }

  function deny(actor: Actor, action: Action, projectId?: string): never {
    const decision = authorize(actor, action, { projectId });
    throw new ServiceError('action_not_allowed', safeText(decision.allowed ? 'ação recusada' : decision.message, 600), {
      action,
      reason: decision.allowed ? 'unknown_action' : decision.reason,
    });
  }

  function need(actor: Actor, action: Action, projectId?: string): void {
    if (!authorize(actor, action, { projectId }).allowed) deny(actor, action, projectId);
  }

  const notFound = (what: string) => new ServiceError('not_found', `${what} não encontrado.`);

  function encodeCursor(key: string, tag: string): string {
    return Buffer.from(JSON.stringify({ v: 1, f: tag, k: key }), 'utf8').toString('base64url');
  }

  function decodeCursor(cursor: string, tag: string): string {
    try {
      const data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { v?: unknown; f?: unknown; k?: unknown };
      if (data.v === 1 && data.f === tag && typeof data.k === 'string') return data.k;
    } catch { /* cai no erro abaixo */ }
    throw new ServiceError('invalid_request', 'O cursor não vale para esta lista.', {
      issues: [{ path: 'cursor', message: 'cursor inválido ou de outra consulta' }],
    });
  }

  /** Paginação por chave: estável quando a lista muda entre uma página e outra. */
  function paginate<T>(items: T[], keyOf: (item: T) => string, query: PageQuery, tag: string): Page<T> {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const after = query.cursor === undefined ? null : decodeCursor(query.cursor, tag);
    const ordered = items.map((item) => ({ item, key: keyOf(item) })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const rest = after === null ? ordered : ordered.filter((entry) => entry.key > after);
    const slice = rest.slice(0, limit);
    const more = rest.length > slice.length;
    return { items: slice.map((entry) => entry.item), nextCursor: more ? encodeCursor(slice[slice.length - 1]!.key, tag) : null };
  }

  async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = tails.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => undefined);
    tails.set(key, tail);
    try {
      return await run;
    } finally {
      if (tails.get(key) === tail) tails.delete(key);
    }
  }

  // --- projetos ---------------------------------------------------------------------------------------------------

  /** Projeto pelo id estável. Quem não tem concessão não descobre que ele existe. */
  function project(actor: Actor, id: string): Project {
    const found = identities.locate(id, deps.root());
    // Sem `project.read` (concessão ausente, dispositivo sem concessões) o projeto responde como se não existisse.
    if (!found || !authorize(actor, 'project.read', { projectId: id }).allowed) throw notFound('Projeto');
    return toProject(found);
  }

  function toProject(identity: ProjectIdentity): Project {
    const name = identity.path.split(/[\\/]/).pop() ?? identity.id;
    return { id: identity.id, name, path: identity.path, kind: existsSync(join(identity.path, '.dev', 'plans')) ? 'builderdev' : 'git' };
  }

  function summaryOf(actor: Actor, entry: ProjectEntry, identity: ProjectIdentity): ProjectSummary {
    return {
      id: identity.id,
      name: safeText(entry.name, 200) || 'projeto',
      kind: entry.kind === 'builderdev' ? 'builderdev' : 'git',
      lastActivity: instant(entry.lastActivity),
      allowedActions: allowedActions(actor, identity.id),
    };
  }

  // --- trabalho ---------------------------------------------------------------------------------------------------

  function taskRevision(task: ReturnType<typeof findTask>): string {
    return sha256(JSON.stringify(task)).slice(0, 32);
  }

  function taskSummary(task: ReturnType<typeof findTask>): WorkSummary {
    return {
      ref: { kind: 'task', taskId: task.id },
      title: safeText(task.title, 300) || task.id,
      status: task.status,
      owner: task.owner,
      revision: taskRevision(task),
      updatedAt: instant(task.updated),
    };
  }

  /** Fases de todos os planos do projeto, com a mesma ordem do plano. */
  function phaseEntries(path: string) {
    const entries = listPlans(path).filter((entry) => entry.plan);
    if (!entries.length) return [];
    const log = readPlanLog(path);
    const active = readState(path);
    return entries.flatMap((entry) => {
      const planDigest = sha256(readFileSync(join(path, entry.path), 'utf8'));
      return planStatusSafe(entry, log, active).phases.map((phase, index) => ({ plan: entry.id, index, phase, planDigest }));
    });
  }

  function phaseRevision(item: ReturnType<typeof phaseEntries>[number]): string {
    const { phase, planDigest } = item;
    return sha256(JSON.stringify([planDigest, phase.id, phase.status, phase.commits, phase.approvals, phase.blockedBy])).slice(0, 32);
  }

  function phaseSummary(item: ReturnType<typeof phaseEntries>[number]): WorkSummary {
    return {
      ref: { kind: 'phase', planId: item.plan, phaseId: item.phase.id },
      title: safeText(item.phase.title, 300) || item.phase.id,
      status: item.phase.status,
      revision: phaseRevision(item),
      updatedAt: instant(item.phase.deliveredAt),
    };
  }

  function pilotFor(path: string, taskId: string) {
    return createPilot(taskId, { cwd: path, configDir: deps.configDir, runner: deps.runner });
  }

  function delegationOf(actor: Actor, proj: Project, task: ReturnType<typeof findTask>): Pick<WorkDetail, 'delegation' | 'attempt'> {
    const blocked = (blockedBy: string, attempt: WorkDetail['attempt'] = null) => ({ delegation: { eligible: false, blockedBy }, attempt });
    if (task.plan || task.owner !== 'agente' || !TASK_STATES_THAT_DELEGATE.includes(task.status)) return blocked('not_eligible');
    let pilot: ReturnType<typeof pilotFor>;
    try {
      pilot = pilotFor(proj.path, task.id);
    } catch {
      return blocked('harness_disabled');
    }
    let attempt: WorkDetail['attempt'] = null;
    try {
      attempt = pilot.inspect();
    } catch {
      return blocked('attempt_unreadable');
    }
    if (attempt) return blocked('attempt_exists', attempt);
    if (!authorize(actor, 'attempt.start', { projectId: proj.id }).allowed) return blocked('actor_not_allowed');
    return { delegation: { eligible: true }, attempt: null };
  }

  function loadTask(proj: Project, id: string) {
    try {
      return findTask(proj.path, id);
    } catch (error) {
      if (error instanceof ProjectError) throw notFound('Tarefa');
      throw error;
    }
  }

  // --- tentativas -------------------------------------------------------------------------------------------------

  function mapPilotError(error: unknown, roots: string[] = [], reason?: string): ServiceError {
    if (error instanceof ServiceError) return error;
    if (error instanceof ProjectError) {
      return new ServiceError('precondition_failed', safeText(error.message, 600, roots) || 'A operação não pôde continuar.', reason ? { reason } : undefined);
    }
    return new ServiceError('internal', 'Erro interno ao falar com o executor.');
  }

  function sessionRefOf(thread: string, run: string): string {
    return `ses_${sha256(`${thread}\u0000${run}`).slice(0, 32)}`;
  }

  function confirmationFor(proj: Project, taskId: string, revision: string, preview: ReturnType<ReturnType<typeof pilotFor>['preview']>): string {
    return createHmac('sha256', secret)
      .update(JSON.stringify([proj.id, taskId, revision, preview.head, preview.context, preview.profile.provider, preview.profile.model, sha256(JSON.stringify(preview.profile))]))
      .digest('hex');
  }

  function previewOf(proj: Project, task: ReturnType<typeof findTask>) {
    let pilot: ReturnType<typeof pilotFor>;
    try {
      pilot = pilotFor(proj.path, task.id);
    } catch (error) {
      throw mapPilotError(error, [proj.path], 'harness_disabled');
    }
    let preview: ReturnType<typeof pilot.preview>;
    try {
      preview = pilot.preview();
    } catch (error) {
      throw mapPilotError(error, [proj.path]);
    }
    if (cleanText(preview.context) !== preview.context) {
      throw new ServiceError('precondition_failed', 'O contexto tem caracteres de controle e não pode ser mostrado para conferência.', { reason: 'context_not_displayable' });
    }
    const revision = taskRevision(task);
    return { pilot, preview, revision, confirmation: confirmationFor(proj, task.id, revision, preview) };
  }

  function lookupStored(key: string, digest: string): Outcome<unknown> | null {
    const entry = stored.get(key);
    if (!entry) return null;
    if (now().getTime() - entry.at > IDEMPOTENCY_TTL_MS) {
      stored.delete(key);
      return null;
    }
    if (entry.digest !== digest) {
      throw new ServiceError('idempotency_mismatch', 'A chave idempotente já foi usada com outro conteúdo.');
    }
    const { outcome } = entry;
    if (outcome.kind === 'error') throw new ServiceError(outcome.code, outcome.message, outcome.details, true);
    return { status: outcome.status, body: outcome.body, replayed: true };
  }

  function remember(key: string, digest: string, outcome: StoredOutcome): void {
    if (stored.size >= IDEMPOTENCY_MAX) stored.delete(stored.keys().next().value!);
    stored.set(key, { digest, at: now().getTime(), outcome });
  }

  // --- interface --------------------------------------------------------------------------------------------------

  return {
    meta(actor: Actor): Meta {
      return {
        protocol: { ...PROTOCOL },
        host: { id: identities.hostId() },
        server: { name: 'builderdev', version: safeText(deps.version, 40) || '0' },
        capabilities: [...CAPABILITIES],
        actor: { kind: actor.kind, id: safeText(actor.id, 128) },
      };
    },

    async listProjects(actor: Actor, query: PageQuery): Promise<Page<ProjectSummary>> {
      const entries = (await deps.projects()).filter((entry) => entry.kind !== 'sem-git');
      const identified = identities.resolveAll(entries.map((entry) => entry.path));
      const items: ProjectSummary[] = [];
      entries.forEach((entry, index) => {
        const identity = identified[index];
        if (identity && authorize(actor, 'project.read', { projectId: identity.id }).allowed) items.push(summaryOf(actor, entry, identity));
      });
      return paginate(items, (item) => `${item.name.toLowerCase()}\u0000${item.id}`, query, 'projects');
    },

    async listWork(actor: Actor, projectId: string, query: PageQuery & { kind?: 'task' | 'phase' }): Promise<Page<WorkSummary>> {
      const proj = project(actor, projectId);
      need(actor, 'work.read', proj.id);
      type Keyed = { key: string; summary: WorkSummary };
      const keyed: Keyed[] = [];
      if (proj.kind === 'builderdev') {
        if (query.kind !== 'phase') {
          for (const task of listTasks(proj.path)) keyed.push({ key: `t\u0000${task.id}`, summary: taskSummary(task) });
        }
        if (query.kind !== 'task') {
          for (const item of phaseEntries(proj.path)) {
            keyed.push({ key: `p\u0000${item.plan}\u0000${String(item.index).padStart(4, '0')}\u0000${item.phase.id}`, summary: phaseSummary(item) });
          }
        }
      }
      const result = paginate(keyed, (entry) => entry.key, query, `work:${query.kind ?? 'all'}`);
      return { items: result.items.map((entry) => entry.summary), nextCursor: result.nextCursor };
    },

    async getWork(actor: Actor, projectId: string, ref: WorkRef): Promise<WorkDetail> {
      const proj = project(actor, projectId);
      need(actor, 'work.read', proj.id);
      if (proj.kind !== 'builderdev') throw notFound('Trabalho');
      const allowed = allowedActions(actor, proj.id);
      if (ref.kind === 'task') {
        const task = loadTask(proj, ref.taskId);
        const body = clip(cleanText(task.body), 65_536);
        return {
          ...taskSummary(task),
          body: body.text,
          bodyTruncated: body.truncated,
          plan: task.plan,
          tags: task.tags.map((tag) => safeText(tag, 60)).slice(0, 50),
          allowedActions: allowed.filter((action) => TASK_ACTIONS.includes(action)),
          ...delegationOf(actor, proj, task),
        };
      }
      let found: ReturnType<typeof phaseEntries>[number] | undefined;
      try {
        findPhase(findPlan(proj.path, ref.planId), ref.phaseId);
        found = phaseEntries(proj.path).find((item) => item.plan === ref.planId && item.phase.id === ref.phaseId);
      } catch (error) {
        if (!(error instanceof ProjectError)) throw error;
      }
      if (!found) throw notFound('Trabalho');
      return {
        ...phaseSummary(found),
        body: '',
        bodyTruncated: false,
        tags: [],
        needs: found.phase.dependsOn.map((need) => safeText(need, 80)).slice(0, 50),
        gates: found.phase.gates.map((gate) => safeText(String(gate), 40)).slice(0, 20),
        allowedActions: allowed.filter((action) => PHASE_ACTIONS.includes(action)),
        delegation: { eligible: false, blockedBy: 'unsupported_work' },
        attempt: null,
      };
    },

    async previewAttempt(actor: Actor, projectId: string, taskId: string): Promise<AttemptPreview> {
      const proj = project(actor, projectId);
      need(actor, 'attempt.preview', proj.id);
      const task = loadTask(proj, taskId);
      const { preview, revision, confirmation } = previewOf(proj, task);
      return {
        work: { kind: 'task', taskId: task.id },
        revision,
        baseCommit: preview.head,
        executor: { name: 't3-code', version: T3_VERSION },
        target: { provider: preview.profile.provider, model: preview.profile.model },
        context: { text: preview.context, bytes: Buffer.byteLength(preview.context) },
        confirmation,
      };
    },

    async startAttempt(actor: Actor, projectId: string, taskId: string, command: StartAttemptCommand): Promise<Outcome<{ attempt: AttemptSummary }>> {
      const proj = project(actor, projectId);
      need(actor, 'attempt.start', proj.id);
      loadTask(proj, taskId);
      const key = [actor.id, proj.id, 'attempt.start', command.meta.idempotencyKey].join('\u0000');
      const digest = sha256(JSON.stringify([proj.id, taskId, command.meta.expectedRevision ?? null, command.confirmation]));
      const replay = lookupStored(key, digest);
      if (replay) return replay as Outcome<{ attempt: AttemptSummary }>;

      return withLock(`${proj.id}\u0000${taskId}`, async () => {
        const concurrent = lookupStored(key, digest);
        if (concurrent) return concurrent as Outcome<{ attempt: AttemptSummary }>;
        const task = loadTask(proj, taskId);
        const current = taskRevision(task);
        if (command.meta.expectedRevision !== undefined && command.meta.expectedRevision !== current) {
          throw new ServiceError('stale_revision', 'A tarefa mudou depois que você a viu. Confira a versão atual.', {
            expectedRevision: command.meta.expectedRevision,
            currentRevision: current,
          });
        }
        const { pilot, preview, confirmation } = previewOf(proj, task);
        const received = Buffer.from(command.confirmation);
        const expected = Buffer.from(confirmation);
        if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
          throw new ServiceError('conflict', 'O destino ou o contexto mudou depois da prévia. Confira a nova prévia.', { reason: 'preview_changed' });
        }
        try {
          const started = await pilot.start(preview);
          const body = {
            attempt: {
              id: started.id,
              work: { kind: 'task' as const, taskId: task.id },
              state: 'iniciando' as const,
              session: { ref: sessionRefOf(started.session.threadId, started.session.runId) },
              observedAt: now().toISOString(),
            },
          };
          remember(key, digest, { kind: 'ok', status: 201, body });
          return { status: 201, body, replayed: false };
        } catch (error) {
          let linked: { id: string; linked: boolean } | null = null;
          try { linked = pilot.inspect(); } catch { /* sem registro legível */ }
          if (linked && !linked.linked) {
            const failure = new ServiceError(
              'attempt_indeterminate',
              'O envio terminou sem confirmação do executor. Reconcilie a tentativa antes de qualquer reenvio.',
              { attemptId: linked.id },
            );
            remember(key, digest, { kind: 'error', code: failure.code, message: failure.message, details: failure.details });
            throw failure;
          }
          throw mapPilotError(error, [proj.path]);
        }
      });
    },

    async getAttempt(actor: Actor, projectId: string, taskId: string, attemptId: string): Promise<{ attempt: AttemptSummary }> {
      const proj = project(actor, projectId);
      need(actor, 'attempt.read', proj.id);
      const task = loadTask(proj, taskId);
      let pilot: ReturnType<typeof pilotFor>;
      try {
        pilot = pilotFor(proj.path, task.id);
      } catch (error) {
        throw mapPilotError(error, [proj.path]);
      }
      let status: Awaited<ReturnType<typeof pilot.status>>;
      try {
        if (!pilot.inspect()) throw notFound('Tentativa');
        status = await pilot.status();
      } catch (error) {
        if (error instanceof ServiceError) throw error;
        throw mapPilotError(error, [proj.path]);
      }
      if (status.id !== attemptId) throw notFound('Tentativa');
      const state: AttemptState = status.state;
      const attempt: AttemptSummary = {
        id: status.id,
        work: { kind: 'task', taskId: task.id },
        state,
        session: 'session' in status && status.session ? { ref: sessionRefOf(status.session.threadId, status.session.runId) } : null,
        observedAt: now().toISOString(),
      };
      const text = 'result' in status && typeof status.result === 'string' ? status.result : undefined;
      if (status.state === 'consulta-indisponivel') {
        attempt.notice = safeText(text ?? 'A consulta ao executor não respondeu.', 500, [proj.path]);
      } else if (status.state === 'indeterminada') {
        attempt.notice = 'O envio terminou sem confirmação do executor. Reconcilie a tentativa antes de qualquer reenvio.';
      } else if (text) {
        const clipped = clip(cleanText(redactPaths(text, knownRoots([proj.path]))), 8000);
        attempt.result = { text: clipped.text, truncated: clipped.truncated };
      }
      return { attempt };
    },
  };
}

export type HarnessService = ReturnType<typeof createHarnessService>;
