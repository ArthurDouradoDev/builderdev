// Diário durável do host. Guarda, em um banco por usuário e host, as tentativas de execução, os comandos que as pediram
// e os eventos que contam a história. Regras que valem para todo o arquivo:
//
// - A intenção é gravada antes do efeito externo, na mesma transação do comando e do evento. Nenhuma função daqui chama
//   um executor: o diário não tem como reenviar um trabalho, só registrar o que aconteceu e o que ficou incerto.
// - Estado e evento mudam juntos ou não mudam. A sequência (`seq`) é do host e cresce sem lacunas.
// - O diário não promete execução exatamente uma vez no provedor. Promete que um comando ambíguo nunca é repetido por
//   conta própria e que a pessoa sempre vê a tentativa incerta até reconciliá-la.
// - Só entram escalares curtos e fingerprints. Resultado do agente, caminho, comando e credencial ficam de fora.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { type JournalRetention, DEFAULT_JOURNAL_RETENTION } from '../../user-config';
import type { AttemptRecord, EventEnvelope, WorkRef } from '../contracts';
import {
  type EventData, type JournalState, type TerminalState,
  ACTIVE_STATES, canTransition, isJournalState, isTerminal, reduceData, replay,
} from '../events';
import { type Migration, type MigrationReport, migrate, preflight } from './migrations';
import { type Db, JournalError, isConstraint, openDb } from './sqlite';

export type Work = WorkRef;
export interface Session {
  threadId: string;
  runId: string;
}

export interface AttemptEntry {
  id: string;
  projectId: string;
  work: Work;
  state: JournalState;
  version: number;
  baseCommit: string;
  taskDigest: string;
  contextDigest: string;
  profileDigest: string;
  /** Identificadores do executor. Ficam no host e nunca saem em respostas. */
  session: Session | null;
  /** Até quando uma tentativa em `iniciando` pode estar em voo. Depois disso ela é incerta. */
  leaseUntil: string | null;
  /** Resultado técnico do executor. Distinto da entrega. */
  outcome: { code: TerminalState; at: string; digest: string | null; bytes: number } | null;
  /** Entrega registrada pela pessoa. Distinta do resultado técnico. */
  delivery: { at: string; digest: string } | null;
  imported: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommandEntry {
  keyHash: string;
  kind: string;
  payloadDigest: string;
  requestId: string;
  projectId: string;
  attemptId: string;
  outcome: 'pending' | 'accepted' | 'indeterminate';
  outcomeAt: string | null;
  createdAt: string;
}

export type Retention = JournalRetention;
export const DEFAULT_RETENTION = DEFAULT_JOURNAL_RETENTION;
export const LAUNCH_LEASE_MS = 2 * 60 * 1000;
export const COMMAND_TTL_MS = 24 * 60 * 60 * 1000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** Chave de um comando: o mesmo ator, projeto, tipo e chave idempotente dão sempre o mesmo valor. */
export function commandKey(...parts: string[]): string {
  return sha256(parts.join('\u0000'));
}

/** Referência opaca da sessão, a única forma em que ela aparece para um cliente. */
export function sessionRefOf(session: Session): string {
  return `ses_${sha256(`${session.threadId}\u0000${session.runId}`).slice(0, 32)}`;
}

export const workKey = (work: Work): string => (work.kind === 'task' ? `task:${work.taskId}` : `phase:${work.planId}/${work.phaseId}`);

// ---------------------------------------------------------------------------------------------------------------
// Linhas
// ---------------------------------------------------------------------------------------------------------------

interface AttemptRow {
  id: string;
  project_id: string;
  work_kind: 'task' | 'phase';
  task_id: string | null;
  plan_id: string | null;
  phase_id: string | null;
  work_key: string;
  state: string;
  version: number;
  base_commit: string;
  task_digest: string;
  context_digest: string;
  profile_digest: string;
  session_thread: string | null;
  session_run: string | null;
  lease_until: string | null;
  outcome_code: string | null;
  outcome_at: string | null;
  outcome_digest: string | null;
  outcome_bytes: number | null;
  delivered_at: string | null;
  delivery_digest: string | null;
  imported: number;
  created_at: string;
  updated_at: string;
}

interface EventRow {
  seq: number;
  id: string;
  at: string;
  type: string;
  project_id: string;
  work_kind: 'task' | 'phase' | null;
  task_id: string | null;
  plan_id: string | null;
  phase_id: string | null;
  attempt_id: string | null;
  session_ref: string | null;
  interaction_id: string | null;
  version: number;
  correlation_id: string | null;
  data: string;
}

function toEntry(row: AttemptRow): AttemptEntry {
  const work: Work = row.work_kind === 'task'
    ? { kind: 'task', taskId: row.task_id! }
    : { kind: 'phase', planId: row.plan_id!, phaseId: row.phase_id! };
  const state: JournalState = isJournalState(row.state) ? row.state : 'indeterminada';
  return {
    id: row.id,
    projectId: row.project_id,
    work,
    state,
    version: row.version,
    baseCommit: row.base_commit,
    taskDigest: row.task_digest,
    contextDigest: row.context_digest,
    profileDigest: row.profile_digest,
    session: row.session_thread !== null && row.session_run !== null ? { threadId: row.session_thread, runId: row.session_run } : null,
    leaseUntil: row.lease_until,
    outcome: row.outcome_code !== null && isTerminal(row.outcome_code) && row.outcome_at !== null
      ? { code: row.outcome_code, at: row.outcome_at, digest: row.outcome_digest, bytes: row.outcome_bytes ?? 0 }
      : null,
    delivery: row.delivered_at !== null && row.delivery_digest !== null ? { at: row.delivered_at, digest: row.delivery_digest } : null,
    imported: row.imported === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** A tentativa na forma pública. Idêntica ao que a redução de eventos reconstrói. */
export function toRecord(entry: AttemptEntry): AttemptRecord {
  return {
    id: entry.id,
    projectId: entry.projectId,
    work: entry.work,
    state: entry.state,
    version: entry.version,
    session: entry.session ? { ref: sessionRefOf(entry.session) } : null,
    outcome: entry.outcome ? { code: entry.outcome.code, at: entry.outcome.at } : null,
    delivered: entry.delivery !== null,
    imported: entry.imported,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
}

function toCommand(row: Record<string, string | null>): CommandEntry {
  return {
    keyHash: row.key_hash!,
    kind: row.kind!,
    payloadDigest: row.payload_digest!,
    requestId: row.request_id!,
    projectId: row.project_id!,
    attemptId: row.attempt_id!,
    outcome: row.outcome as CommandEntry['outcome'],
    outcomeAt: row.outcome_at ?? null,
    createdAt: row.created_at!,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------------------------------------------

export interface BeginInput {
  id?: string;
  projectId: string;
  work: Work;
  baseCommit: string;
  taskDigest: string;
  contextDigest: string;
  profileDigest: string;
  /** `fila` guarda o pedido sem enviar nada; `iniciando` reserva o envio agora. */
  state?: 'fila' | 'iniciando';
  leaseMs?: number;
  /** Recusa também quando já houve uma tentativa terminal para o trabalho (a regra do piloto da f1). */
  onePerWork?: boolean;
  command?: { key: string; digest: string; kind: string; requestId: string };
  correlationId?: string;
}

export interface BeginResult {
  attempt: AttemptEntry;
  /** O comando já existia com o mesmo conteúdo: nada foi criado. */
  replayed: boolean;
  command: CommandEntry | null;
}

export interface LegacyAttempt {
  /** Identifica a origem para que a importação aconteça uma só vez. */
  legacyKey: string;
  id: string;
  projectId: string;
  work: Work;
  baseCommit: string;
  taskDigest: string;
  contextDigest: string;
  profileDigest: string;
  session: Session | null;
  delivery: { at: string; digest: string } | null;
}

export interface VerifyReport {
  ok: boolean;
  problems: string[];
  events: number;
  attempts: number;
}

export interface JournalOptions {
  file: string;
  hostId: string;
  now?: () => Date;
  retention?: Retention;
  /** Marca como incertas as tentativas cujo envio ficou em voo além do prazo. Padrão: ligado. */
  recover?: boolean;
  /** Para testes: lista de migrações e relógio. */
  migrations?: readonly Migration[];
  commandTtlMs?: number;
}

export function openJournal(options: JournalOptions) {
  const { file, hostId } = options;
  const now = options.now ?? (() => new Date());
  const retention = options.retention ?? DEFAULT_RETENTION;
  const commandTtlMs = options.commandTtlMs ?? COMMAND_TTL_MS;
  const stamp = () => now().toISOString();

  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  // Cria o arquivo já restrito ao usuário. O SQLite aceita um arquivo vazio como banco novo.
  writeFileSync(file, '', { flag: 'a', mode: 0o600 });
  try { chmodSync(file, 0o600); } catch { /* o Windows usa a ACL da pasta do perfil */ }

  const db: Db = openDb(file);
  let report: MigrationReport;
  try {
    preflight(db, options.migrations);
    db.configure();
    report = migrate(db, file, { migrations: options.migrations, now });
    bindHost(db, hostId, stamp());
  } catch (error) {
    db.close();
    throw error;
  }

  // --- leitura ---------------------------------------------------------------------------------------------------

  const attemptRow = (id: string) => db.get<AttemptRow>('SELECT * FROM attempts WHERE id = ?', id);

  function mustGet(id: string): AttemptEntry {
    const row = attemptRow(id);
    if (!row) throw new JournalError('not_found', 'Tentativa não encontrada no diário.');
    return toEntry(row);
  }

  const WORK = 'project_id = ? AND work_key = ?';

  // --- escrita ---------------------------------------------------------------------------------------------------

  function appendEvent(input: {
    at: string;
    type: string;
    entry: AttemptEntry;
    version: number;
    correlationId?: string | null;
    data: Record<string, unknown>;
  }): void {
    const { entry } = input;
    const data = reduceData(input.type, input.data);
    db.run(
      `INSERT INTO events (id, at, type, project_id, work_kind, task_id, plan_id, phase_id, attempt_id, session_ref, interaction_id, version, correlation_id, data)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      `evt_${randomBytes(16).toString('hex')}`,
      input.at,
      input.type,
      entry.projectId,
      entry.work.kind,
      entry.work.kind === 'task' ? entry.work.taskId : null,
      entry.work.kind === 'phase' ? entry.work.planId : null,
      entry.work.kind === 'phase' ? entry.work.phaseId : null,
      entry.id,
      entry.session ? sessionRefOf(entry.session) : null,
      input.version,
      input.correlationId ?? null,
      JSON.stringify(data),
    );
  }

  function activeFor(projectId: string, work: Work): AttemptEntry | null {
    const row = db.get<AttemptRow>(
      `SELECT * FROM attempts WHERE project_id = ? AND work_key = ? AND state IN (${ACTIVE_STATES.map(() => '?').join(', ')}) LIMIT 1`,
      projectId, workKey(work), ...ACTIVE_STATES,
    );
    return row ? toEntry(row) : null;
  }

  function latestFor(projectId: string, work: Work): AttemptEntry | null {
    const row = db.get<AttemptRow>(
      `SELECT * FROM attempts WHERE ${WORK} ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      projectId, workKey(work),
    );
    return row ? toEntry(row) : null;
  }

  function commandRow(keyHash: string): CommandEntry | null {
    const row = db.get<Record<string, string | null>>('SELECT * FROM commands WHERE key_hash = ?', keyHash);
    return row ? toCommand(row) : null;
  }

  const expired = (command: CommandEntry, at: string) => Date.parse(at) - Date.parse(command.createdAt) > commandTtlMs;

  /** Grava a mudança de estado e o evento juntos. `patch` traz só as colunas que mudam. */
  function change(
    entry: AttemptEntry,
    at: string,
    patch: Record<string, string | number | null>,
    event: { type: string; data: Record<string, unknown>; correlationId?: string | null },
  ): AttemptEntry {
    const version = entry.version + 1;
    const columns = Object.keys(patch);
    db.run(
      `UPDATE attempts SET ${columns.map((column) => `${column} = ?`).join(', ')}${columns.length ? ', ' : ''}version = ?, updated_at = ? WHERE id = ? AND version = ?`,
      ...columns.map((column) => patch[column]!), version, at, entry.id, entry.version,
    );
    const updated = mustGet(entry.id);
    appendEvent({ at, type: event.type, entry: updated, version, correlationId: event.correlationId, data: event.data });
    return updated;
  }

  function recoverExpired(at: string): AttemptEntry[] {
    const rows = db.all<AttemptRow>("SELECT * FROM attempts WHERE state = 'iniciando' AND lease_until IS NOT NULL AND lease_until < ?", at);
    const recovered: AttemptEntry[] = [];
    for (const row of rows) {
      const entry = toEntry(row);
      const updated = change(entry, at, { state: 'indeterminada', lease_until: null }, {
        type: 'attempt.indeterminate',
        data: { from: 'iniciando', reason: 'launch_lease_expired', linked: entry.session !== null },
      });
      db.run("UPDATE commands SET outcome = 'indeterminate', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, entry.id);
      recovered.push(updated);
    }
    return recovered;
  }

  function compact(at: string): number {
    const head = headSeq();
    const compacted = Number(db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
    let through = Math.max(compacted, head - retention.maxEvents);
    const cutoff = new Date(Date.parse(at) - retention.maxDays * 86_400_000).toISOString();
    // Só varre por data quando o evento mais antigo já venceu: o caso comum custa uma leitura pela chave.
    const oldest = db.get<{ at: string }>('SELECT at FROM events ORDER BY seq LIMIT 1');
    if (oldest && oldest.at < cutoff) {
      const aged = db.get<{ seq: number | null }>('SELECT max(seq) AS seq FROM events WHERE at < ?', cutoff)?.seq;
      if (aged) through = Math.max(through, aged);
    }
    if (through > compacted) {
      db.run('DELETE FROM events WHERE seq <= ?', through);
      db.run("UPDATE meta SET value = ? WHERE key = 'compacted_through'", String(through));
    }
    // Comandos vencidos só protegem repetição de envio; a tentativa e seus eventos seguem no diário.
    db.run('DELETE FROM commands WHERE created_at < ?', new Date(Date.parse(at) - commandTtlMs).toISOString());
    return through > compacted ? through - compacted : 0;
  }

  function headSeq(): number {
    return db.get<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'events'")?.seq ?? 0;
  }

  function envelope(row: EventRow): EventEnvelope {
    let data: EventData = {};
    try {
      const parsed: unknown = JSON.parse(row.data);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as EventData;
    } catch { /* evento sem conteúdo legível: o envelope sai com `data` vazio */ }
    const work: WorkRef | undefined = row.work_kind === 'task'
      ? { kind: 'task', taskId: row.task_id! }
      : row.work_kind === 'phase' ? { kind: 'phase', planId: row.plan_id!, phaseId: row.phase_id! } : undefined;
    return {
      id: row.id,
      seq: row.seq,
      at: row.at,
      type: row.type,
      scope: {
        hostId,
        projectId: row.project_id,
        ...(work ? { work } : {}),
        ...(row.attempt_id ? { attemptId: row.attempt_id } : {}),
        ...(row.session_ref ? { session: row.session_ref } : {}),
        ...(row.interaction_id ? { interactionId: row.interaction_id } : {}),
      },
      version: row.version,
      ...(row.correlation_id ? { correlationId: row.correlation_id } : {}),
      data,
    };
  }

  // Recuperação e retenção na abertura: quem abre o diário sempre o encontra sem tentativas presas em voo.
  if (options.recover !== false) {
    try {
      db.tx('IMMEDIATE', () => {
        const at = stamp();
        recoverExpired(at);
        compact(at);
      });
    } catch (error) {
      db.close();
      throw error;
    }
  }

  return {
    hostId,
    file,
    migration: report,

    close: () => db.close(),

    /** Reserva a tentativa: comando, estado e evento numa única transação, antes de qualquer efeito externo. */
    begin(input: BeginInput): BeginResult {
      const state = input.state ?? 'iniciando';
      try {
        return db.tx('IMMEDIATE', () => {
          const at = stamp();
          if (input.command) {
            const known = commandRow(input.command.key);
            if (known && !expired(known, at)) {
              if (known.payloadDigest !== input.command.digest) {
                throw new JournalError('idempotency_mismatch', 'A chave idempotente já foi usada com outro conteúdo.');
              }
              return { attempt: mustGet(known.attemptId), replayed: true, command: known };
            }
            if (known) db.run('DELETE FROM commands WHERE key_hash = ?', known.keyHash);
          }
          if (input.onePerWork) {
            const any = db.get<{ id: string }>(`SELECT id FROM attempts WHERE ${WORK} LIMIT 1`, input.projectId, workKey(input.work));
            if (any) throw new JournalError('work_locked', 'Já há uma tentativa para este trabalho.', { attemptId: any.id });
          }
          const id = input.id ?? randomUUID();
          if (attemptRow(id)) throw new JournalError('work_locked', 'Já há uma tentativa com este identificador.', { attemptId: id });
          const lease = state === 'iniciando' ? new Date(Date.parse(at) + (input.leaseMs ?? LAUNCH_LEASE_MS)).toISOString() : null;
          db.run(
            `INSERT INTO attempts (id, project_id, work_kind, task_id, plan_id, phase_id, work_key, state, version, base_commit, task_digest,
               context_digest, profile_digest, lease_until, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
            id, input.projectId, input.work.kind,
            input.work.kind === 'task' ? input.work.taskId : null,
            input.work.kind === 'phase' ? input.work.planId : null,
            input.work.kind === 'phase' ? input.work.phaseId : null,
            workKey(input.work), state, input.baseCommit, input.taskDigest, input.contextDigest, input.profileDigest, lease, at, at,
          );
          let command: CommandEntry | null = null;
          if (input.command) {
            db.run(
              `INSERT INTO commands (key_hash, kind, payload_digest, request_id, project_id, attempt_id, outcome, created_at)
               VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`,
              input.command.key, input.command.kind, input.command.digest, input.command.requestId, input.projectId, id, at,
            );
            command = commandRow(input.command.key);
          }
          const attempt = mustGet(id);
          appendEvent({
            at, type: 'attempt.requested', entry: attempt, version: 1, correlationId: input.correlationId ?? input.command?.requestId,
            data: { state, queued: state === 'fila' },
          });
          return { attempt, replayed: false, command };
        });
      } catch (error) {
        if (isConstraint(error)) {
          const holder = db.get<{ id: string }>(
            `SELECT id FROM attempts WHERE project_id = ? AND work_key = ? AND state IN (${ACTIVE_STATES.map(() => '?').join(', ')}) LIMIT 1`,
            input.projectId, workKey(input.work), ...ACTIVE_STATES,
          );
          throw new JournalError('work_locked', 'Já há uma tentativa em andamento para este trabalho.', holder ? { attemptId: holder.id } : {});
        }
        throw error;
      }
    },

    /** Vincula a sessão do executor. Do envio (`iniciando`) ou da reconciliação (`indeterminada`); nunca a outra sessão. */
    link(id: string, session: Session, options: { correlationId?: string } = {}): { attempt: AttemptEntry; changed: boolean } {
      try {
        return db.tx('IMMEDIATE', () => {
          const at = stamp();
          const entry = mustGet(id);
          if (entry.session) {
            if (entry.session.threadId === session.threadId && entry.session.runId === session.runId) return { attempt: entry, changed: false };
            throw new JournalError('divergent_session', 'A tentativa já está vinculada a outra sessão do executor.', { attemptId: id });
          }
          if (entry.state !== 'iniciando' && entry.state !== 'indeterminada') {
            throw new JournalError('invalid_transition', `Uma tentativa em ${entry.state} não aceita vínculo de sessão.`, { attemptId: id });
          }
          const launched = entry.state === 'iniciando';
          const updated = change(
            entry, at,
            { state: 'executando', session_thread: session.threadId, session_run: session.runId, lease_until: null },
            launched
              ? { type: 'attempt.accepted', data: { state: 'executando', linked: true }, correlationId: options.correlationId }
              : { type: 'attempt.reconciled', data: { state: 'executando', linked: true, via: 'reconcile' }, correlationId: options.correlationId },
          );
          if (launched) db.run("UPDATE commands SET outcome = 'accepted', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, id);
          return { attempt: updated, changed: true };
        });
      } catch (error) {
        if (isConstraint(error)) {
          throw new JournalError('divergent_session', 'Esta sessão do executor já pertence a outra tentativa.', { attemptId: id });
        }
        throw error;
      }
    },

    /** O envio terminou sem confirmação. Só vale para `iniciando`; qualquer outro estado fica como está. */
    markIndeterminate(id: string, reason: string, options: { correlationId?: string } = {}): AttemptEntry {
      return db.tx('IMMEDIATE', () => {
        const at = stamp();
        const entry = mustGet(id);
        if (entry.state !== 'iniciando') return entry;
        const updated = change(entry, at, { state: 'indeterminada', lease_until: null }, {
          type: 'attempt.indeterminate',
          data: { from: 'iniciando', reason, linked: entry.session !== null },
          correlationId: options.correlationId,
        });
        db.run("UPDATE commands SET outcome = 'indeterminate', outcome_at = ? WHERE attempt_id = ? AND outcome = 'pending'", at, id);
        return updated;
      });
    },

    /**
     * Registra o que o executor informou. Transição que o diário não permite (por exemplo sair de um estado terminal) é
     * ignorada sem erro: o executor pode oscilar, o diário não.
     */
    transition(
      id: string,
      to: JournalState,
      options: { resultDigest?: string; resultBytes?: number; leaseMs?: number; correlationId?: string; expectedVersion?: number } = {},
    ): { attempt: AttemptEntry; changed: boolean } {
      if (to === 'indeterminada') throw new TypeError('Use markIndeterminate para marcar uma tentativa como indeterminada.');
      return db.tx('IMMEDIATE', () => {
        const at = stamp();
        const entry = mustGet(id);
        if (options.expectedVersion !== undefined && options.expectedVersion !== entry.version) {
          throw new JournalError('invalid_transition', 'A tentativa mudou depois que foi lida.', { attemptId: id, version: entry.version });
        }
        if (entry.state === to || !canTransition(entry.state, to)) return { attempt: entry, changed: false };
        if (!entry.session && to !== 'cancelada' && to !== 'iniciando') {
          throw new JournalError('invalid_transition', 'Sem sessão vinculada, a tentativa não tem o que observar. Reconcilie antes.', { attemptId: id });
        }
        const patch: Record<string, string | number | null> = { state: to };
        if (to === 'iniciando') patch.lease_until = new Date(Date.parse(at) + (options.leaseMs ?? LAUNCH_LEASE_MS)).toISOString();
        else patch.lease_until = null;
        const bytes = options.resultBytes;
        if (isTerminal(to)) {
          patch.outcome_code = to;
          patch.outcome_at = at;
          patch.outcome_digest = options.resultDigest ?? null;
          patch.outcome_bytes = bytes ?? 0;
        }
        const updated = change(entry, at, patch, {
          type: 'attempt.state_changed',
          data: { from: entry.state, to, ...(bytes === undefined ? {} : { bytes }) },
          correlationId: options.correlationId,
        });
        return { attempt: updated, changed: true };
      });
    },

    /** Registra a entrega uma única vez. Repetir com o mesmo conteúdo devolve o registro; outro conteúdo é conflito. */
    recordDelivery(id: string, digest: string, at: string): { attempt: AttemptEntry; created: boolean } {
      return db.tx('IMMEDIATE', () => {
        const entry = mustGet(id);
        if (entry.delivery) {
          if (entry.delivery.digest !== digest) {
            throw new JournalError('delivery_conflict', 'Já há uma entrega registrada ou pendente com outro resumo ou evidência.', { attemptId: id });
          }
          return { attempt: entry, created: false };
        }
        if (entry.state !== 'encerrada') {
          throw new JournalError('invalid_transition', 'A entrega exige uma tentativa encerrada.', { attemptId: id });
        }
        const updated = change(entry, stamp(), { delivered_at: at, delivery_digest: digest }, {
          type: 'attempt.delivered',
          data: { delivered: true },
        });
        return { attempt: updated, created: true };
      });
    },

    /** Marca como incertas as tentativas em voo além do prazo. Idempotente. */
    recover(): AttemptEntry[] {
      return db.tx('IMMEDIATE', () => recoverExpired(stamp()));
    },

    /** Aplica a retenção. Devolve quantos eventos saíram. */
    compact(): number {
      return db.tx('IMMEDIATE', () => compact(stamp()));
    },

    // --- consulta ---------------------------------------------------------------------------------------------

    attempt: (id: string): AttemptEntry | null => {
      const row = attemptRow(id);
      return row ? toEntry(row) : null;
    },
    /** A tentativa ainda não terminal do trabalho. */
    activeAttempt: (projectId: string, work: Work): AttemptEntry | null => activeFor(projectId, work),
    /** A tentativa mais recente do trabalho, em qualquer estado. */
    latestAttempt: (projectId: string, work: Work): AttemptEntry | null => latestFor(projectId, work),

    command(keyHash: string): CommandEntry | null {
      return commandRow(keyHash);
    },

    /**
     * Procura um comando já gravado. Mesmo conteúdo: devolve o registro e a tentativa. Outro conteúdo com a mesma chave
     * é `idempotency_mismatch`. Comando vencido (além do prazo de repetição) é como se não existisse.
     */
    lookupCommand(keyHash: string, digest: string): { command: CommandEntry; attempt: AttemptEntry } | null {
      return db.tx('DEFERRED', () => {
        const command = commandRow(keyHash);
        if (!command || expired(command, stamp())) return null;
        if (command.payloadDigest !== digest) throw new JournalError('idempotency_mismatch', 'A chave idempotente já foi usada com outro conteúdo.');
        return { command, attempt: mustGet(command.attemptId) };
      });
    },

    /** Posição atual do diário (a sequência do último evento gravado). */
    head: (): number => headSeq(),

    /**
     * Eventos depois de `after`, em ordem. Leitura consistente: o fim do diário e a página saem da mesma transação.
     * `projects` limita aos projetos visíveis ao ator (`null` = todos). Cursor fora do que o diário retém é erro.
     */
    events(query: { after?: number; limit: number; projects?: readonly string[] | null }) {
      return db.tx('DEFERRED', () => {
        const head = headSeq();
        const compacted = Number(db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
        const after = query.after ?? compacted;
        if (after < compacted || after > head) {
          throw new JournalError(
            'cursor_expired',
            after > head
              ? 'O cursor está à frente do diário deste host. Recomece pelo snapshot.'
              : 'O cursor ficou fora do que o diário retém. Recomece pelo snapshot.',
            { compactedThrough: compacted, head },
          );
        }
        const empty = { items: [] as EventEnvelope[], cursor: after, hasMore: false, head };
        if (query.projects && query.projects.length === 0) return { ...empty, cursor: head };
        const filter = query.projects ? ` AND project_id IN (${query.projects.map(() => '?').join(', ')})` : '';
        const rows = db.all<EventRow>(
          `SELECT * FROM events WHERE seq > ?${filter} ORDER BY seq LIMIT ?`,
          after, ...(query.projects ?? []), query.limit + 1,
        );
        const page = rows.slice(0, query.limit);
        const hasMore = rows.length > page.length;
        const last = page[page.length - 1];
        return { items: page.map(envelope), cursor: last ? last.seq : head, hasMore, head };
      });
    },

    /** Uma página de tentativas e o cursor de eventos do mesmo instante. Ordem estável por identificador. */
    snapshot(query: { limit: number; after?: string; projects?: readonly string[] | null }) {
      return db.tx('DEFERRED', () => {
        const head = headSeq();
        if (query.projects && query.projects.length === 0) return { items: [] as AttemptEntry[], head, next: null as string | null };
        const filter = query.projects ? ` AND project_id IN (${query.projects.map(() => '?').join(', ')})` : '';
        const rows = db.all<AttemptRow>(
          `SELECT * FROM attempts WHERE id > ?${filter} ORDER BY id LIMIT ?`,
          query.after ?? '', ...(query.projects ?? []), query.limit + 1,
        );
        const page = rows.slice(0, query.limit);
        return {
          items: page.map(toEntry),
          head,
          next: rows.length > page.length ? page[page.length - 1]!.id : null,
        };
      });
    },

    /** Importa os registros do piloto da f1, cada um uma única vez, e devolve quantos entraram. */
    importLegacy(items: readonly LegacyAttempt[]): number {
      let imported = 0;
      for (const item of items) {
        try {
          imported += db.tx('IMMEDIATE', () => {
            if (db.get('SELECT 1 FROM attempts WHERE legacy_key = ? OR id = ?', item.legacyKey, item.id)) return 0;
            const at = stamp();
            const state: JournalState = item.session ? 'executando' : 'indeterminada';
            db.run(
              `INSERT INTO attempts (id, project_id, work_kind, task_id, plan_id, phase_id, work_key, state, version, base_commit, task_digest,
                 context_digest, profile_digest, session_thread, session_run, delivered_at, delivery_digest, imported, legacy_key, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
              item.id, item.projectId, item.work.kind,
              item.work.kind === 'task' ? item.work.taskId : null,
              item.work.kind === 'phase' ? item.work.planId : null,
              item.work.kind === 'phase' ? item.work.phaseId : null,
              workKey(item.work), state, item.baseCommit, item.taskDigest, item.contextDigest, item.profileDigest,
              item.session?.threadId ?? null, item.session?.runId ?? null,
              item.delivery?.at ?? null, item.delivery?.digest ?? null, item.legacyKey, at, at,
            );
            appendEvent({
              at, type: 'attempt.imported', entry: mustGet(item.id), version: 1,
              data: { state, linked: item.session !== null, delivered: item.delivery !== null },
            });
            return 1;
          });
        } catch (error) {
          if (isConstraint(error)) {
            throw new JournalError('work_locked', 'Um registro antigo do piloto conflita com uma tentativa já gravada. Nada foi importado dele.', { attemptId: item.id });
          }
          throw error;
        }
      }
      return imported;
    },

    /**
     * Confere o arquivo: integridade do SQLite, chaves, e se o diário inteiro, reproduzido, dá as mesmas tentativas que
     * o estado guardado. A segunda conferência só vale enquanto a retenção não removeu eventos.
     */
    verify(): VerifyReport {
      const problems: string[] = [];
      const check = db.all<Record<string, string>>('PRAGMA integrity_check').map((row) => Object.values(row)[0]!);
      if (check.length !== 1 || check[0] !== 'ok') problems.push(`integrity_check: ${check.slice(0, 5).join('; ')}`);
      const broken = db.all<Record<string, unknown>>('PRAGMA foreign_key_check');
      if (broken.length) problems.push(`foreign_key_check: ${broken.length} violação(ões)`);
      const compacted = Number(db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'compacted_through'")?.value ?? 0);
      const rows = db.all<AttemptRow>('SELECT * FROM attempts ORDER BY id');
      const events = db.all<EventRow>('SELECT * FROM events ORDER BY seq').map(envelope);
      if (compacted === 0) {
        const replayed = replay(events);
        const stored = rows.map((row) => toRecord(toEntry(row)));
        if (replayed.gaps) problems.push(`replay: ${replayed.gaps} evento(s) sem a base anterior`);
        if (JSON.stringify(replayed.attempts) !== JSON.stringify(stored.map(sortKeys))) {
          problems.push('replay: o diário reproduzido difere do estado guardado');
        }
      }
      return { ok: problems.length === 0, problems, events: events.length, attempts: rows.length };
    },
  };
}

export type Journal = ReturnType<typeof openJournal>;

/** Abre, usa e fecha. Sem identificador de arquivo preso: cabe em comandos curtos e em testes que apagam a pasta. */
export function withJournal<T>(options: JournalOptions, fn: (journal: Journal) => T): T {
  const journal = openJournal(options);
  try {
    return fn(journal);
  } finally {
    journal.close();
  }
}

/** Mesma ordem de chaves que `replay` produz, para comparar as duas formas por texto. */
function sortKeys(record: AttemptRecord): AttemptRecord {
  const { id, projectId, work, state, version, session, outcome, delivered, imported, createdAt, updatedAt } = record;
  return { id, projectId, work, state, version, session, outcome, delivered, imported, createdAt, updatedAt };
}

function bindHost(db: Db, hostId: string, at: string): void {
  db.tx('IMMEDIATE', () => {
    const found = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'host_id'")?.value;
    if (found === undefined) {
      db.run("INSERT INTO meta (key, value) VALUES ('host_id', ?), ('created_at', ?), ('compacted_through', '0')", hostId, at);
    } else if (found !== hostId) {
      throw new JournalError(
        'host_mismatch',
        'Este diário pertence a outro host. Ele não foi alterado. Se o perfil foi copiado de outro computador, comece com um perfil novo; ' +
          'se o arquivo identity.json foi recriado, restaure o original (veja docs/harness/diario.md).',
      );
    }
  });
}
