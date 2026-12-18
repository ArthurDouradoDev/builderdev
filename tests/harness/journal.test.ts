// Diário durável (f3): armazenamento transacional, recuperação de tentativas e leitura por snapshot e cursor.
// Os cenários de queda usam processos filhos que se matam (`SIGKILL`) no ponto exato em que o envio ficaria ambíguo.
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Transport, ApiError, createClient } from '../../src/client';
import { parse } from '../../src/client/schema';
import { type DashboardServer, startServer } from '../../src/dashboard/server';
import {
  PROTOCOL, REPLAYED_HEADER, eventEnvelope, eventsResponse, formatVersion, metaResponse, snapshotPage,
  type PilotLaunch, type PilotRunner,
} from '../../src/harness/contracts';
import {
  EVENT_DATA, createMirror, decodeEventCursor, encodeEventCursor, reduceData, replay,
} from '../../src/harness/events';
import { type PilotRunnerFactory } from '../../src/harness/service';
import {
  type Journal, type JournalOptions, JournalError, LATEST_VERSION, MIGRATIONS, openJournal, readLegacyPilot, sessionRefOf, toRecord,
} from '../../src/harness/store';
import { AGENT_ENV } from '../../src/plan/approve';
import { defaultUserConfig, normalizeUserConfig, updateUserConfig } from '../../src/user-config';
import { createTask } from '../../src/tasks/store';
import { git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fixtureDir = fileURLToPath(new URL('../fixtures/harness/protocol-1.1/', import.meta.url));
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), 'utf8'));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const hashFile = (file: string) => sha(readFileSync(file).toString('latin1'));

const HAS_SQLITE = typeof process.getBuiltinModule === 'function' && process.getBuiltinModule('node:sqlite') !== undefined;
const sqlite = (): typeof import('node:sqlite') => process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');

const HOST = `hst_${'a'.repeat(32)}`;
const PRJ_A = `prj_${'1'.repeat(32)}`;
const PRJ_B = `prj_${'2'.repeat(32)}`;
const OTHER_HOST = `hst_${'b'.repeat(32)}`;
const T0 = Date.parse('2026-12-01T10:00:00.000Z');
const THREAD = { threadId: 'mcp:thread-1', runId: 'run:thread:mcp%3Athread-1:ordinal:1' };
const SESSION = { threadId: 'mcp:thread-9', runId: 'run:thread:mcp%3Athread-9:ordinal:1' };

const sandboxes: string[] = [];
const servers: DashboardServer[] = [];
const opened: Journal[] = [];

function tmp(prefix = 'builderdev diario '): string {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  sandboxes.push(path);
  return path;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const journal of opened.splice(0)) journal.close();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(sandboxes.splice(0).map((path) =>
    rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })));
}, 60_000);

/** Relógio controlado: o diário nunca lê a hora sozinho nos testes. */
function clock(start = T0) {
  let at = start;
  return {
    now: () => new Date(at),
    advance(ms: number) { at += ms; },
    set(value: number) { at = value; },
  };
}

function setup(extra: Partial<JournalOptions> = {}) {
  const dir = tmp();
  const file = join(dir, 'harness', 'journal.sqlite');
  const time = clock();
  const open = (more: Partial<JournalOptions> = {}): Journal => {
    const journal = openJournal({ file, hostId: HOST, now: time.now, ...extra, ...more });
    opened.push(journal);
    return journal;
  };
  return { dir, file, time, open };
}

const WORK = { kind: 'task', taskId: 'tarefa-um' } as const;
const phaseWork = { kind: 'phase', planId: 'p1', phaseId: 'f1' } as const;
const input = (over: Record<string, unknown> = {}) => ({
  projectId: PRJ_A,
  work: WORK,
  baseCommit: 'a'.repeat(40),
  taskDigest: sha('tarefa'),
  contextDigest: sha('contexto'),
  profileDigest: sha('perfil'),
  ...over,
}) as Parameters<Journal['begin']>[0];
const command = (key: string, digest = sha('conteudo'), requestId = 'req-00000001') => ({ key: sha(key), digest, kind: 'attempt.start', requestId });
const taskOf = (n: number) => ({ kind: 'task' as const, taskId: `tarefa-${n}` });

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof JournalError) return error.code;
    throw error;
  }
  return 'nenhum';
}

// ---------------------------------------------------------------------------------------------------------------
// Pacote do diário para processos filhos e para o Electron
// ---------------------------------------------------------------------------------------------------------------

let bundleDir = '';
let storeBundle = '';
const CHILD = String.raw`
const store = require(process.env.STORE);
const fs = require('node:fs');
const job = JSON.parse(process.env.JOB);
const kill = () => process.kill(process.pid, 'SIGKILL');
const mark = (name, value) => fs.appendFileSync(job.log, name + ' ' + JSON.stringify(value ?? null) + '\n');
const input = () => ({
  projectId: job.project, work: { kind: 'task', taskId: job.task || 'tarefa-um' }, baseCommit: 'a'.repeat(40),
  taskDigest: 'b'.repeat(64), contextDigest: 'c'.repeat(64), profileDigest: 'd'.repeat(64), onePerWork: true,
  ...(job.command ? { command: job.command } : {}),
});
const options = { file: job.file, hostId: job.host, now: job.now ? () => new Date(job.now) : undefined, recover: false };

if (job.mode === 'migrate-crash') {
  const next = { version: store.LATEST_VERSION + 1, name: 'teste', up(db) {
    db.exec('ALTER TABLE meta ADD COLUMN extra TEXT');
    db.run("UPDATE meta SET value = 'alterado' WHERE key = 'host_id'");
    kill();
  } };
  store.openJournal({ ...options, migrations: [...store.MIGRATIONS, next] });
  process.exit(0);
}

const journal = store.openJournal(options);
try {
  if (job.mode === 'race') {
    try { const result = journal.begin(input()); mark('race', { ok: true, id: result.attempt.id }); }
    catch (error) { mark('race', { ok: false, code: error.code, name: error.name, message: error.message }); }
  } else if (job.mode === 'crash-after-intent') {
    const { attempt } = journal.begin(input());
    mark('intent', attempt.id);
    kill();
  } else if (job.mode === 'crash-after-spawn') {
    const { attempt } = journal.begin(input());
    mark('intent', attempt.id);
    mark('spawn', attempt.id); // o efeito externo aconteceu: a sessão existe no executor
    kill(); // e o processo cai antes de gravar o vínculo
  } else if (job.mode === 'crash-after-link') {
    const { attempt } = journal.begin(input());
    mark('spawn', attempt.id);
    journal.link(attempt.id, job.session);
    mark('linked', attempt.id);
    kill();
  } else if (job.mode === 'writer') {
    for (let n = 0; n < job.count; n += 1) {
      const result = journal.begin({ ...input(), work: { kind: 'task', taskId: job.task + '-' + n } });
      journal.link(result.attempt.id, { threadId: 'thread-' + job.task + '-' + n, runId: 'run-' + job.task + '-' + n });
    }
    mark('done', job.count);
  } else if (job.mode === 'electron') {
    const result = journal.begin(input());
    journal.link(result.attempt.id, job.session);
    const verify = journal.verify();
    fs.writeFileSync(job.out, JSON.stringify({ ok: verify.ok, problems: verify.problems, versions: process.versions.sqlite, node: process.versions.node, electron: process.versions.electron || null, head: journal.head() }));
  }
} finally {
  journal.close();
}
`;

beforeAll(async () => {
  if (!HAS_SQLITE) return;
  bundleDir = realpathSync.native(mkdtempSync(join(tmpdir(), 'builderdev store bundle ')));
  storeBundle = join(bundleDir, 'store.cjs');
  await build({
    entryPoints: [join(repoRoot, 'src/harness/store/index.ts')],
    outfile: storeBundle,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    logLevel: 'silent',
  });
  writeFileSync(join(bundleDir, 'child.cjs'), CHILD);
}, 60_000);

afterAll(async () => {
  if (bundleDir) await rm(bundleDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
});

interface ChildResult { code: number | null; signal: NodeJS.Signals | null; lines: string[] }

function runChild(job: Record<string, unknown>, env: NodeJS.ProcessEnv = {}, executable = process.execPath): Promise<ChildResult> {
  const log = join(bundleDir, `log-${Math.random().toString(16).slice(2)}.txt`);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [join(bundleDir, 'child.cjs')], {
      env: { ...process.env, ...env, STORE: storeBundle, JOB: JSON.stringify({ project: PRJ_A, ...job, log }) },
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
      if (code !== 0 && signal === null && !String(job.mode).includes('crash')) reject(new Error(`filho saiu com ${code}: ${stderr.slice(0, 2000)}`));
      else resolve({ code, signal, lines });
    });
  });
}

const marked = (result: ChildResult, name: string) => result.lines.filter((line) => line.startsWith(`${name} `))
  .map((line) => JSON.parse(line.slice(name.length + 1)) as unknown);

// ---------------------------------------------------------------------------------------------------------------
// Armazenamento e migrações
// ---------------------------------------------------------------------------------------------------------------

describe.skipIf(!HAS_SQLITE)('armazenamento e migrações', () => {
  it('cria o banco na versão atual com os ajustes de durabilidade e permissões restritas', () => {
    const { file, open } = setup();
    const journal = open();
    expect(journal.migration).toEqual({ from: 0, to: LATEST_VERSION, backup: null });
    expect(journal.verify()).toMatchObject({ ok: true, events: 0, attempts: 0 });
    journal.close();

    const db = new (sqlite().DatabaseSync)(file, { readOnly: true });
    try {
      expect(db.prepare('PRAGMA journal_mode').get()).toMatchObject({ journal_mode: 'wal' });
      expect(db.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: LATEST_VERSION });
      const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map((row) => row.name);
      expect(tables).toEqual(expect.arrayContaining(['meta', 'attempts', 'commands', 'events']));
    } finally {
      db.close();
    }
    if (process.platform !== 'win32') {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(join(file, '..')).mode & 0o777).toBe(0o700);
    }
  });

  it('reabre sem alterar nada e mantém o mesmo host', () => {
    const { open } = setup();
    const first = open();
    const { attempt } = first.begin(input());
    first.close();
    const second = open();
    expect(second.migration).toMatchObject({ from: LATEST_VERSION, to: LATEST_VERSION, backup: null });
    expect(second.attempt(attempt.id)).toMatchObject({ id: attempt.id, state: 'iniciando', version: 1 });
    expect(second.head()).toBe(1);
  });

  it('copia o arquivo antes de migrar um banco com dados e aplica a migração nova', () => {
    const { file, open } = setup();
    const v1 = open();
    const { attempt } = v1.begin(input());
    v1.close();
    const next = { version: LATEST_VERSION + 1, name: 'coluna de teste', up: (db: Parameters<(typeof MIGRATIONS)[number]['up']>[0]) => db.exec('ALTER TABLE meta ADD COLUMN extra TEXT') };
    const v2 = open({ migrations: [...MIGRATIONS, next] });
    expect(v2.migration.from).toBe(LATEST_VERSION);
    expect(v2.migration.to).toBe(LATEST_VERSION + 1);
    expect(v2.migration.backup).toMatch(/journal\.sqlite\.backup-v1-/);
    expect(existsSync(v2.migration.backup!)).toBe(true);
    expect(v2.attempt(attempt.id)).toMatchObject({ id: attempt.id });
    v2.close();

    // A cópia é um diário íntegro na versão anterior e abre sozinha.
    const copy = new (sqlite().DatabaseSync)(v2.migration.backup!, { readOnly: true });
    try {
      expect(copy.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: LATEST_VERSION });
      expect(copy.prepare('SELECT count(*) AS n FROM attempts').get()).toMatchObject({ n: 1 });
    } finally {
      copy.close();
    }
    expect(readdirSync(join(file, '..')).filter((name) => name.includes('.backup-v'))).toHaveLength(1);
  });

  it('banco novo não gera cópia, e só as três cópias mais recentes ficam', () => {
    const { file, open } = setup();
    open().close();
    expect(readdirSync(join(file, '..')).filter((name) => name.includes('.backup-v'))).toHaveLength(0);
    for (let version = LATEST_VERSION + 1; version <= LATEST_VERSION + 5; version += 1) {
      const migrations = [
        ...MIGRATIONS,
        ...Array.from({ length: version - LATEST_VERSION }, (_, i) => ({
          version: LATEST_VERSION + 1 + i, name: `m${i}`, up: (db: { exec(sql: string): void }) => db.exec(`CREATE TABLE IF NOT EXISTS extra_${i} (x INTEGER)`),
        })),
      ];
      const time = clock(T0 + version * 60_000);
      openJournal({ file, hostId: HOST, now: time.now, migrations: migrations as never }).close();
    }
    expect(readdirSync(join(file, '..')).filter((name) => name.includes('.backup-v')).length).toBeLessThanOrEqual(3);
  });

  it('uma migração que falha é desfeita por inteiro e o banco continua utilizável', () => {
    const { file, open } = setup();
    const first = open();
    const { attempt } = first.begin(input());
    first.close();
    const broken = {
      version: LATEST_VERSION + 1,
      name: 'quebrada',
      up(db: { exec(sql: string): void }) {
        db.exec('ALTER TABLE meta ADD COLUMN extra TEXT');
        db.exec("UPDATE meta SET value = 'perdido' WHERE key = 'host_id'");
        throw new Error('falha no meio');
      },
    };
    let error: unknown;
    try { open({ migrations: [...MIGRATIONS, broken as never] }); } catch (caught) { error = caught; }
    expect(error).toMatchObject({ code: 'migration_failed', details: { version: LATEST_VERSION + 1 } });
    expect((error as Error).message).toContain('Cópia anterior');

    const raw = new (sqlite().DatabaseSync)(file, { readOnly: true });
    try {
      expect(raw.prepare('PRAGMA user_version').get()).toMatchObject({ user_version: LATEST_VERSION });
      expect(raw.prepare("SELECT value FROM meta WHERE key = 'host_id'").get()).toMatchObject({ value: HOST });
      expect((raw.prepare('PRAGMA table_info(meta)').all() as Array<{ name: string }>).map((c) => c.name)).not.toContain('extra');
    } finally {
      raw.close();
    }
    const again = open();
    expect(again.attempt(attempt.id)).not.toBeNull();
    expect(again.verify().ok).toBe(true);
  });

  it('um processo morto no meio da migração deixa o banco inteiro na versão anterior', async () => {
    const { file, open } = setup();
    const seed = open();
    const { attempt } = seed.begin(input());
    seed.close();
    const result = await runChild({ mode: 'migrate-crash', file, host: HOST });
    expect(result.signal === 'SIGKILL' || result.code !== 0).toBe(true);

    const again = open();
    expect(again.migration).toMatchObject({ from: LATEST_VERSION, to: LATEST_VERSION });
    expect(again.attempt(attempt.id)).toMatchObject({ id: attempt.id });
    expect(again.verify().ok).toBe(true);
    expect(again.head()).toBe(1);
  }, 30_000);

  it('recusa, sem tocar no arquivo, um banco mais novo, um banco de outro programa e um arquivo corrompido', () => {
    const dir = tmp();
    const newer = join(dir, 'novo.sqlite');
    const foreign = join(dir, 'outro.sqlite');
    const garbage = join(dir, 'lixo.sqlite');
    const { DatabaseSync } = sqlite();
    const a = new DatabaseSync(newer);
    a.exec('CREATE TABLE x (y); PRAGMA user_version = 99');
    a.close();
    const b = new DatabaseSync(foreign);
    b.exec('CREATE TABLE agenda (nome TEXT); INSERT INTO agenda VALUES (\'valioso\')');
    b.close();
    writeFileSync(garbage, 'isto não é um banco de dados SQLite, é só texto longo o bastante para falhar');

    const expected = { [newer]: 'newer_schema', [foreign]: 'foreign_database', [garbage]: 'corrupt' } as const;
    for (const file of [newer, foreign, garbage]) {
      const before = hashFile(file);
      const names = readdirSync(dir).sort();
      const code = codeOf(() => openJournal({ file, hostId: HOST }).close());
      expect(code).toBe(expected[file as keyof typeof expected]);
      expect(hashFile(file)).toBe(before);
      expect(readdirSync(dir).sort()).toEqual(names);
    }
  });

  it('recusa um diário de outro host sem alterá-lo e continua abrindo com o host certo', () => {
    const { file, open } = setup();
    const seed = open();
    const { attempt } = seed.begin(input());
    seed.close();
    const error = (() => { try { openJournal({ file, hostId: OTHER_HOST }); } catch (e) { return e; } return null; })();
    expect(error).toMatchObject({ code: 'host_mismatch' });
    const again = open();
    expect(again.attempt(attempt.id)).toMatchObject({ state: 'iniciando' });
    expect(again.head()).toBe(1);
    expect(again.verify().ok).toBe(true);
  });

  it('a pasta do diário não aparece em mensagens de erro de leitura', () => {
    const { file, open } = setup();
    open().close();
    const error = (() => { try { openJournal({ file, hostId: OTHER_HOST }); } catch (e) { return e as Error; } return null; })();
    expect(error?.message).not.toContain(file);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Tentativas, comandos e estados
// ---------------------------------------------------------------------------------------------------------------

describe.skipIf(!HAS_SQLITE)('tentativas, comandos e estados', () => {
  it('grava intenção, comando e evento juntos antes de qualquer efeito externo', () => {
    const { open } = setup();
    const journal = open();
    const cmd = command('chave-1');
    const result = journal.begin(input({ command: cmd }));
    expect(result).toMatchObject({ replayed: false, attempt: { state: 'iniciando', version: 1 }, command: { outcome: 'pending', requestId: 'req-00000001' } });
    expect(result.attempt.leaseUntil).toBe(new Date(T0 + 2 * 60_000).toISOString());
    const events = journal.events({ limit: 10 });
    expect(events.items).toHaveLength(1);
    expect(events.items[0]).toMatchObject({
      seq: 1, type: 'attempt.requested', version: 1, correlationId: 'req-00000001',
      scope: { hostId: HOST, projectId: PRJ_A, attemptId: result.attempt.id, work: WORK },
      data: { state: 'iniciando', queued: false },
    });
    expect(events.items[0]!.at).toBe(new Date(T0).toISOString());
  });

  it('recusa por inteiro o que viola uma regra: nada é gravado pela metade', () => {
    const { open } = setup();
    const journal = open();
    journal.begin(input({ onePerWork: true, command: command('a') }));
    const head = journal.head();
    expect(codeOf(() => journal.begin(input({ onePerWork: true, command: command('b') })))).toBe('work_locked');
    expect(codeOf(() => journal.begin(input({ command: command('c') })))).toBe('work_locked');
    expect(journal.head()).toBe(head);
    expect(journal.command(command('b').key)).toBeNull();
    expect(journal.command(command('c').key)).toBeNull();
    expect(journal.verify().ok).toBe(true);
  });

  it('repete o mesmo comando sem criar nada e recusa a mesma chave com outro conteúdo', () => {
    const { open } = setup();
    const journal = open();
    const first = journal.begin(input({ command: command('chave', sha('um')) }));
    const head = journal.head();
    const again = journal.begin(input({ command: command('chave', sha('um'), 'req-00000002') }));
    expect(again).toMatchObject({ replayed: true, attempt: { id: first.attempt.id } });
    expect(journal.head()).toBe(head);
    expect(codeOf(() => journal.begin(input({ command: command('chave', sha('dois')) })))).toBe('idempotency_mismatch');
    expect(codeOf(() => journal.lookupCommand(command('chave').key, sha('dois')))).toBe('idempotency_mismatch');
    expect(journal.lookupCommand(command('chave').key, sha('um'))?.attempt.id).toBe(first.attempt.id);
    expect(journal.lookupCommand(command('desconhecida').key, sha('um'))).toBeNull();
    expect(journal.head()).toBe(head);
  });

  it('o prazo de repetição vence o comando, não a tentativa', () => {
    const { open, time } = setup();
    const journal = open({ commandTtlMs: 60_000 });
    const first = journal.begin(input({ command: command('chave') }));
    journal.link(first.attempt.id, THREAD);
    journal.transition(first.attempt.id, 'encerrada');
    time.advance(61_000);
    expect(journal.lookupCommand(command('chave').key, sha('conteudo'))).toBeNull();
    const second = journal.begin(input({ command: command('chave') }));
    expect(second.replayed).toBe(false);
    expect(second.attempt.id).not.toBe(first.attempt.id);
    expect(journal.attempt(first.attempt.id)).toMatchObject({ state: 'encerrada' });
  });

  it('uma tentativa ativa por trabalho; terminal libera, exceto quando a regra é uma por trabalho', () => {
    const { open } = setup();
    const journal = open();
    const first = journal.begin(input());
    expect(codeOf(() => journal.begin(input()))).toBe('work_locked');
    journal.begin(input({ work: taskOf(2) }));
    journal.begin(input({ projectId: PRJ_B }));
    journal.begin(input({ work: phaseWork }));
    journal.link(first.attempt.id, THREAD);
    journal.transition(first.attempt.id, 'falha');
    expect(codeOf(() => journal.begin(input({ onePerWork: true })))).toBe('work_locked');
    const retry = journal.begin(input());
    expect(retry.attempt.id).not.toBe(first.attempt.id);
    expect(journal.activeAttempt(PRJ_A, WORK)?.id).toBe(retry.attempt.id);
    expect(journal.latestAttempt(PRJ_A, WORK)?.id).toBe(retry.attempt.id);
    expect(journal.activeAttempt(PRJ_A, taskOf(99))).toBeNull();
  });

  it('o estado fila guarda o pedido sem prazo de envio e não deixa um segundo pedido passar', () => {
    const { open, time } = setup();
    const journal = open();
    const queued = journal.begin(input({ state: 'fila' }));
    expect(queued.attempt).toMatchObject({ state: 'fila', leaseUntil: null });
    expect(journal.events({ limit: 5 }).items[0]!.data).toEqual({ state: 'fila', queued: true });
    expect(codeOf(() => journal.begin(input()))).toBe('work_locked');
    time.advance(60 * 60_000);
    expect(journal.recover()).toEqual([]);
    expect(journal.attempt(queued.attempt.id)!.state).toBe('fila');
    const started = journal.transition(queued.attempt.id, 'iniciando');
    expect(started.attempt.leaseUntil).not.toBeNull();
    // Sem sessão vinculada não há o que observar: só o vínculo leva a tentativa a executando.
    expect(codeOf(() => journal.transition(queued.attempt.id, 'executando'))).toBe('invalid_transition');
  });

  it('vincula a sessão do executor uma vez, de forma idempotente, e nunca troca por outra', () => {
    const { open } = setup();
    const journal = open();
    const first = journal.begin(input({ command: command('chave') }));
    const linked = journal.link(first.attempt.id, THREAD);
    expect(linked).toMatchObject({ changed: true, attempt: { state: 'executando', version: 2, session: THREAD, leaseUntil: null } });
    expect(journal.command(command('chave').key)).toMatchObject({ outcome: 'accepted' });
    expect(journal.link(first.attempt.id, THREAD)).toMatchObject({ changed: false, attempt: { version: 2 } });
    expect(codeOf(() => journal.link(first.attempt.id, SESSION))).toBe('divergent_session');
    const other = journal.begin(input({ work: taskOf(2) }));
    expect(codeOf(() => journal.link(other.attempt.id, THREAD))).toBe('divergent_session');
    expect(journal.attempt(other.attempt.id)).toMatchObject({ state: 'iniciando', session: null });
    expect(journal.verify().ok).toBe(true);
  });

  it('só aceita as transições do catálogo e trata o estado terminal como definitivo', () => {
    const { open } = setup();
    const journal = open();
    const { attempt } = journal.begin(input());
    expect(codeOf(() => journal.transition(attempt.id, 'executando'))).toBe('invalid_transition'); // sem sessão
    expect(() => journal.transition(attempt.id, 'indeterminada')).toThrow(TypeError);
    journal.link(attempt.id, THREAD);
    expect(journal.transition(attempt.id, 'aguardando-entrada')).toMatchObject({ changed: true });
    expect(journal.transition(attempt.id, 'aguardando-entrada')).toMatchObject({ changed: false });
    expect(journal.transition(attempt.id, 'cancelamento-solicitado')).toMatchObject({ changed: true });
    const done = journal.transition(attempt.id, 'encerrada', { resultDigest: sha('resultado'), resultBytes: 42 });
    expect(done.attempt).toMatchObject({ state: 'encerrada', outcome: { code: 'encerrada', digest: sha('resultado'), bytes: 42 } });
    const version = done.attempt.version;
    for (const state of ['executando', 'falha', 'cancelada', 'fila'] as const) {
      expect(journal.transition(attempt.id, state)).toMatchObject({ changed: false, attempt: { state: 'encerrada', version } });
    }
    expect(journal.events({ limit: 20 }).items.at(-1)).toMatchObject({ type: 'attempt.state_changed', data: { from: 'cancelamento-solicitado', to: 'encerrada', bytes: 42 } });
    expect(journal.verify().ok).toBe(true);
  });

  it('recusa escrever sobre uma leitura velha quando a versão esperada mudou', () => {
    const { open } = setup();
    const journal = open();
    const { attempt } = journal.begin(input());
    journal.link(attempt.id, THREAD);
    journal.transition(attempt.id, 'aguardando-entrada', { expectedVersion: 2 });
    expect(codeOf(() => journal.transition(attempt.id, 'executando', { expectedVersion: 2 }))).toBe('invalid_transition');
    expect(journal.attempt(attempt.id)!.state).toBe('aguardando-entrada');
  });

  it('resultado técnico e entrega são campos distintos: encerrar não entrega, entregar não muda o resultado', () => {
    const { open, time } = setup();
    const journal = open();
    const { attempt } = journal.begin(input());
    journal.link(attempt.id, THREAD);
    expect(codeOf(() => journal.recordDelivery(attempt.id, sha('entrega'), new Date(T0).toISOString()))).toBe('invalid_transition');
    const ended = journal.transition(attempt.id, 'encerrada', { resultDigest: sha('r'), resultBytes: 3 }).attempt;
    expect(ended.delivery).toBeNull();
    expect(toRecord(ended)).toMatchObject({ delivered: false, outcome: { code: 'encerrada' } });
    time.advance(5_000);
    const at = new Date(T0 + 4_000).toISOString();
    const delivered = journal.recordDelivery(attempt.id, sha('entrega'), at);
    expect(delivered.created).toBe(true);
    expect(delivered.attempt).toMatchObject({ state: 'encerrada', outcome: ended.outcome, delivery: { at, digest: sha('entrega') } });
    expect(toRecord(delivered.attempt)).toMatchObject({ delivered: true });
    expect(journal.recordDelivery(attempt.id, sha('entrega'), at)).toMatchObject({ created: false, attempt: { version: delivered.attempt.version } });
    expect(codeOf(() => journal.recordDelivery(attempt.id, sha('outra'), at))).toBe('delivery_conflict');
    expect(journal.verify().ok).toBe(true);
  });

  it('envio sem confirmação vira indeterminado e o diário nunca o reenvia sozinho', () => {
    const { open } = setup();
    const journal = open();
    const first = journal.begin(input({ command: command('chave') }));
    const marked = journal.markIndeterminate(first.attempt.id, 'launch_unconfirmed');
    expect(marked).toMatchObject({ state: 'indeterminada', leaseUntil: null, session: null });
    expect(journal.command(command('chave').key)).toMatchObject({ outcome: 'indeterminate' });
    // Repetir a mesma chave devolve a tentativa já incerta; outra chave não abre caminho para um segundo envio.
    expect(journal.begin(input({ command: command('chave') }))).toMatchObject({ replayed: true, attempt: { state: 'indeterminada' } });
    expect(codeOf(() => journal.begin(input({ command: command('outra') })))).toBe('work_locked');
    expect(journal.markIndeterminate(first.attempt.id, 'again')).toMatchObject({ version: marked.version });
    expect(journal.events({ limit: 10 }).items.at(-1)).toMatchObject({ type: 'attempt.indeterminate', data: { from: 'iniciando', reason: 'launch_unconfirmed', linked: false } });
  });

  it('o prazo de envio vencido torna a tentativa indeterminada na recuperação e na abertura seguinte', () => {
    const { open, time } = setup();
    const journal = open();
    const first = journal.begin(input({ command: command('chave') }));
    time.advance(60_000);
    expect(journal.recover()).toEqual([]);
    time.advance(61_000);
    const recovered = journal.recover();
    expect(recovered.map((entry) => entry.id)).toEqual([first.attempt.id]);
    expect(recovered[0]).toMatchObject({ state: 'indeterminada' });
    expect(journal.recover()).toEqual([]);
    journal.close();

    // Outro processo que abre depois do prazo encontra o mesmo resultado, sem duplicar o evento.
    const second = open();
    expect(second.attempt(first.attempt.id)).toMatchObject({ state: 'indeterminada' });
    expect(second.events({ limit: 10 }).items.filter((event) => event.type === 'attempt.indeterminate')).toHaveLength(1);
  });

  it('recupera na abertura quando o prazo venceu durante a queda', () => {
    const { open, time } = setup();
    const first = open();
    const { attempt } = first.begin(input());
    first.close();
    time.advance(3 * 60_000);
    const reopened = open();
    expect(reopened.attempt(attempt.id)).toMatchObject({ state: 'indeterminada' });
  });

  it('reconciliar vincula a sessão encontrada à tentativa incerta, uma única vez', () => {
    const { open, time } = setup();
    const journal = open();
    const first = journal.begin(input({ command: command('chave') }));
    time.advance(3 * 60_000);
    journal.recover();
    const reconciled = journal.link(first.attempt.id, THREAD, { correlationId: 'req-reconcilia' });
    expect(reconciled).toMatchObject({ changed: true, attempt: { state: 'executando', session: THREAD } });
    expect(journal.events({ limit: 10 }).items.at(-1)).toMatchObject({
      type: 'attempt.reconciled', correlationId: 'req-reconcilia', data: { state: 'executando', linked: true, via: 'reconcile' },
    });
    expect(journal.link(first.attempt.id, THREAD).changed).toBe(false);
    expect(codeOf(() => journal.link(first.attempt.id, SESSION))).toBe('divergent_session');
    expect(journal.verify().ok).toBe(true);
  });

  it('um vínculo tardio depois do prazo ainda é aceito, porque o executor existe', () => {
    const { open, time } = setup();
    const journal = open();
    const { attempt } = journal.begin(input());
    time.advance(10 * 60_000);
    expect(journal.link(attempt.id, THREAD).attempt.state).toBe('executando');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Eventos, snapshot e cursor
// ---------------------------------------------------------------------------------------------------------------

function populate(journal: Journal, time: ReturnType<typeof clock>, count = 5, project = PRJ_A) {
  const ids: string[] = [];
  for (let n = 0; n < count; n += 1) {
    const { attempt } = journal.begin(input({ projectId: project, work: taskOf(n), command: command(`${project}-${n}`, sha(`c${n}`), `req-${String(n).padStart(8, '0')}`) }));
    time.advance(1_000);
    journal.link(attempt.id, { threadId: `thread-${project}-${n}`, runId: `run-${project}-${n}` });
    if (n % 2 === 0) journal.transition(attempt.id, 'encerrada', { resultDigest: sha(`r${n}`), resultBytes: 10 + n });
    ids.push(attempt.id);
    time.advance(1_000);
  }
  return ids;
}

describe.skipIf(!HAS_SQLITE)('eventos, snapshot e cursor', () => {
  it('a sequência do host cresce sem lacunas e cada tentativa avança de versão em versão', () => {
    const { open, time } = setup();
    const journal = open();
    populate(journal, time, 4);
    const all = journal.events({ limit: 500 }).items;
    expect(all.map((event) => event.seq)).toEqual(Array.from({ length: all.length }, (_, i) => i + 1));
    expect(all.every((event) => event.at.endsWith('Z') && Number.isFinite(Date.parse(event.at)))).toBe(true);
    const byAttempt = new Map<string, number[]>();
    for (const event of all) byAttempt.set(event.scope.attemptId!, [...(byAttempt.get(event.scope.attemptId!) ?? []), event.version]);
    for (const versions of byAttempt.values()) expect(versions).toEqual(versions.map((_, i) => i + 1));
    expect(journal.head()).toBe(all.length);
    for (const event of all) {
      const parsed = parse(eventEnvelope, JSON.parse(JSON.stringify(event)));
      expect(parsed.ok ? [] : parsed.issues, JSON.stringify(event)).toEqual([]);
    }
  });

  it('o diário reproduzido dá exatamente o estado guardado, e o cursor mantém a ordem', () => {
    const { open, time } = setup();
    const journal = open();
    const ids = populate(journal, time, 6);
    journal.markIndeterminate(journal.begin(input({ work: taskOf(50) })).attempt.id, 'launch_unconfirmed');
    const replayed = replay(journal.events({ limit: 500 }).items);
    expect(replayed.gaps).toBe(0);
    const stored = journal.snapshot({ limit: 100 }).items.map(toRecord);
    expect(replayed.attempts).toEqual(stored);
    expect(replayed.attempts.map((a) => a.id).sort()).toEqual([...ids, journal.latestAttempt(PRJ_A, taskOf(50))!.id].sort());
    expect(journal.verify()).toMatchObject({ ok: true, problems: [] });
  });

  it('o evento só carrega o catálogo permitido: texto livre, caminho e identificadores do executor não entram', () => {
    expect(() => reduceData('attempt.requested', { state: 'iniciando', path: 'C:\\Users\\alguem\\segredo.txt' })).toThrow(TypeError);
    expect(() => reduceData('attempt.indeterminate', { from: 'iniciando', reason: 'C:\\Users\\alguem', linked: false })).toThrow(TypeError);
    expect(() => reduceData('attempt.indeterminate', { from: 'iniciando', reason: 'Texto livre com espaços', linked: false })).toThrow(TypeError);
    expect(() => reduceData('attempt.state_changed', { from: 'executando', to: 'qualquer-coisa' })).toThrow(TypeError);
    expect(() => reduceData('attempt.state_changed', { from: 'executando', to: 'encerrada', bytes: -1 })).toThrow(TypeError);
    expect(() => reduceData('attempt.state_changed', { from: 'executando', to: 'encerrada', bytes: 'muito' })).toThrow(TypeError);
    expect(() => reduceData('attempt.vazado', {})).toThrow(TypeError);
    expect(() => reduceData('__proto__', {})).toThrow(TypeError);
    expect(reduceData('attempt.delivered', { delivered: true, ignorado: undefined })).toEqual({ delivered: true });
    for (const fields of Object.values(EVENT_DATA)) {
      for (const kind of Object.values(fields)) expect(['state', 'bool', 'code', 'int']).toContain(kind);
    }
  });

  it('nada do conteúdo do executor chega aos eventos nem ao arquivo além dos identificadores da sessão', () => {
    const { file, open, time } = setup();
    const journal = open();
    const secret = 'SEGREDO-RESULTADO-DO-AGENTE';
    const { attempt } = journal.begin(input({ command: command('chave') }));
    journal.link(attempt.id, { threadId: 'thread-privada-123', runId: 'run-privada-456' });
    journal.transition(attempt.id, 'encerrada', { resultDigest: sha(secret), resultBytes: secret.length });
    time.advance(1);
    journal.close();
    const bytes = [file, `${file}-wal`].filter(existsSync).map((path) => readFileSync(path).toString('latin1')).join('');
    expect(bytes).not.toContain(secret);
    const reader = open();
    const text = JSON.stringify(reader.events({ limit: 50 }).items);
    expect(text).not.toContain('thread-privada-123');
    expect(text).not.toContain('run-privada-456');
    expect(text).toContain(sessionRefOf({ threadId: 'thread-privada-123', runId: 'run-privada-456' }));
    expect(JSON.stringify(reader.snapshot({ limit: 5 }).items.map(toRecord))).not.toContain('thread-privada-123');
  });

  it('pagina eventos por cursor: última página, hasMore e retomada sem repetir nem perder', () => {
    const { open, time } = setup();
    const journal = open();
    populate(journal, time, 5);
    const seen: number[] = [];
    let after: number | undefined;
    let pages = 0;
    for (;;) {
      const page = journal.events({ after, limit: 3 });
      seen.push(...page.items.map((event) => event.seq));
      pages += 1;
      after = page.cursor;
      if (!page.hasMore) break;
    }
    expect(seen).toEqual(Array.from({ length: journal.head() }, (_, i) => i + 1));
    expect(pages).toBe(Math.ceil(journal.head() / 3));
    const tail = journal.events({ after: journal.head(), limit: 3 });
    expect(tail).toMatchObject({ items: [], cursor: journal.head(), hasMore: false });
  });

  it('filtra por projeto visível: a sequência salta, e quem não vê nada recebe o fim do diário', () => {
    const { open, time } = setup();
    const journal = open();
    populate(journal, time, 2, PRJ_A);
    populate(journal, time, 2, PRJ_B);
    const all = journal.events({ limit: 500 }).items;
    const onlyB = journal.events({ limit: 500, projects: [PRJ_B] });
    expect(onlyB.items.every((event) => event.scope.projectId === PRJ_B)).toBe(true);
    expect(onlyB.items.length).toBeLessThan(all.length);
    const seqs = onlyB.items.map((event) => event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(seqs[0]).toBeGreaterThan(1);
    expect(journal.events({ limit: 500, projects: [] })).toMatchObject({ items: [], cursor: journal.head() });
    expect(journal.snapshot({ limit: 50, projects: [] }).items).toEqual([]);
    expect(journal.snapshot({ limit: 50, projects: [PRJ_A] }).items.every((a) => a.projectId === PRJ_A)).toBe(true);
  });

  it('o snapshot pagina por identificador e traz o cursor de eventos do mesmo instante', () => {
    const { open, time } = setup();
    const journal = open();
    populate(journal, time, 5);
    const first = journal.snapshot({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.next).toBe(first.items[1]!.id);
    expect(first.head).toBe(journal.head());
    const second = journal.snapshot({ limit: 2, after: first.next! });
    const third = journal.snapshot({ limit: 2, after: second.next! });
    expect(third.next).toBeNull();
    const ids = [...first.items, ...second.items, ...third.items].map((entry) => entry.id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(5);
  });

  it('cursor fora do que o diário retém, à frente do diário ou de outro host é cursor_expirado', () => {
    const { open, time } = setup();
    const journal = open({ retention: { maxEvents: 4, maxDays: 90 } });
    populate(journal, time, 5);
    expect(codeOf(() => journal.events({ after: journal.head() + 3, limit: 5 }))).toBe('cursor_expired');
    journal.close();
    const reopened = open({ retention: { maxEvents: 4, maxDays: 90 } });
    expect(reopened.events({ limit: 100 }).items.length).toBeLessThanOrEqual(4);
    expect(codeOf(() => reopened.events({ after: 0, limit: 5 }))).toBe('cursor_expired');
    expect(codeOf(() => reopened.events({ after: 1, limit: 5 }))).toBe('cursor_expired');
    expect(decodeEventCursor(encodeEventCursor(HOST, 7))).toEqual({ host: HOST, seq: 7 });
    expect(decodeEventCursor(`e1_${'a'.repeat(31)}_7`)).toBeNull();
    expect(decodeEventCursor('e1_nope')).toBeNull();
  });

  it('a retenção por idade remove os eventos antigos e preserva as tentativas e o estado', () => {
    const { open, time } = setup();
    const first = open({ retention: { maxEvents: 10_000, maxDays: 30 } });
    const ids = populate(first, time, 3);
    const before = first.snapshot({ limit: 50 }).items.map(toRecord);
    first.close();
    time.advance(31 * 86_400_000);
    const later = open({ retention: { maxEvents: 10_000, maxDays: 30 } });
    expect(later.events({ limit: 100 }).items).toEqual([]);
    expect(codeOf(() => later.events({ after: 0, limit: 5 }))).toBe('cursor_expired');
    expect(later.snapshot({ limit: 50 }).items.map(toRecord)).toEqual(before);
    expect(later.attempt(ids[0]!)).not.toBeNull();
    // Depois da retenção a verificação não compara com o diário (ele já não está inteiro), mas o banco segue íntegro.
    expect(later.verify()).toMatchObject({ ok: true });
    // Eventos novos continuam a sequência, sem reutilizar números.
    const { attempt } = later.begin(input({ work: taskOf(70) }));
    const tail = later.events({ after: later.head() - 1, limit: 5 });
    expect(tail.items[0]).toMatchObject({ type: 'attempt.requested', scope: { attemptId: attempt.id } });
    expect(tail.items[0]!.seq).toBeGreaterThan(before.length);
  });

  it('o espelho do cliente aceita duplicados, detecta lacunas e se refaz pelo snapshot', () => {
    const { open, time } = setup();
    const journal = open();
    populate(journal, time, 3);
    const events = journal.events({ limit: 500 }).items;
    const mirror = createMirror();
    mirror.reset([], encodeEventCursor(HOST, 0));
    expect(mirror.apply(events, encodeEventCursor(HOST, journal.head()))).toBeGreaterThan(0);
    expect(mirror.apply(events, encodeEventCursor(HOST, journal.head()))).toBe(0); // repetido: inofensivo
    expect(mirror.stale).toBe(false);
    expect([...mirror.attempts.values()].sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(journal.snapshot({ limit: 50 }).items.map(toRecord));

    const holey = createMirror();
    holey.reset([], encodeEventCursor(HOST, 0));
    const skipped = events.filter((event) => !(event.version === 2));
    holey.apply(skipped, encodeEventCursor(HOST, journal.head()));
    expect(holey.stale).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Quedas, corridas e concorrência
// ---------------------------------------------------------------------------------------------------------------

describe.skipIf(!HAS_SQLITE)('quedas, corridas e concorrência', () => {
  it('queda depois de gravar a intenção e antes de enviar: indeterminada, sem reenvio, mesma tentativa', async () => {
    const { file, open, time } = setup();
    const crashed = await runChild({ mode: 'crash-after-intent', file, host: HOST, now: time.now().toISOString(), command: command('chave') });
    expect(crashed.signal === 'SIGKILL' || crashed.code !== 0).toBe(true);
    const [attemptId] = marked(crashed, 'intent') as string[];
    expect(marked(crashed, 'spawn')).toHaveLength(0);

    time.advance(5 * 60_000);
    const journal = open();
    expect(journal.attempt(attemptId!)).toMatchObject({ state: 'indeterminada', session: null });
    expect(journal.command(command('chave').key)).toMatchObject({ outcome: 'indeterminate' });
    // O cliente que repete o comando vê a mesma tentativa incerta; nenhum caminho do diário reenvia.
    expect(journal.begin(input({ command: command('chave') }))).toMatchObject({ replayed: true, attempt: { id: attemptId } });
    expect(codeOf(() => journal.begin(input({ command: command('nova') })))).toBe('work_locked');
    expect(journal.verify().ok).toBe(true);
  }, 30_000);

  it('queda depois do envio e antes do vínculo: o identificador se perdeu, e reconciliar acha a sessão sem novo envio', async () => {
    const { file, open, time } = setup();
    const crashed = await runChild({ mode: 'crash-after-spawn', file, host: HOST, now: time.now().toISOString(), command: command('chave') });
    expect(marked(crashed, 'spawn')).toHaveLength(1);
    const [attemptId] = marked(crashed, 'intent') as string[];

    time.advance(5 * 60_000);
    const journal = open();
    expect(journal.attempt(attemptId!)).toMatchObject({ state: 'indeterminada', session: null });
    const reconciled = journal.link(attemptId!, THREAD);
    expect(reconciled.attempt).toMatchObject({ state: 'executando', session: THREAD });
    // Um único envio aconteceu em todo o cenário.
    expect(marked(crashed, 'spawn')).toHaveLength(1);
    expect(journal.events({ limit: 20 }).items.map((event) => event.type)).toEqual([
      'attempt.requested', 'attempt.indeterminate', 'attempt.reconciled',
    ]);
    expect(journal.verify().ok).toBe(true);
  }, 30_000);

  it('queda depois do vínculo preserva a sessão e o estado e não reabre a tentativa', async () => {
    const { file, open, time } = setup();
    const crashed = await runChild({ mode: 'crash-after-link', file, host: HOST, now: time.now().toISOString(), session: THREAD });
    expect(marked(crashed, 'linked')).toHaveLength(1);
    time.advance(60 * 60_000);
    const journal = open();
    const [attemptId] = marked(crashed, 'linked') as string[];
    expect(journal.attempt(attemptId!)).toMatchObject({ state: 'executando', session: THREAD, version: 2 });
    expect(codeOf(() => journal.begin(input()))).toBe('work_locked');
  }, 30_000);

  it('seis processos disputam o mesmo trabalho: um vence, os outros recebem trabalho ocupado e a sequência fica sem lacunas', async () => {
    const { file, open, time } = setup();
    open().close();
    const results = await Promise.all(Array.from({ length: 6 }, () =>
      runChild({ mode: 'race', file, host: HOST, now: time.now().toISOString() })));
    const outcomes = results.flatMap((result) => marked(result, 'race')) as Array<{ ok: boolean; code?: string; id?: string }>;
    expect(outcomes).toHaveLength(6);
    expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
    expect(outcomes.filter((outcome) => !outcome.ok).map((outcome) => outcome.code)).toEqual(Array(5).fill('work_locked'));
    const journal = open();
    expect(journal.head()).toBe(1);
    expect(journal.snapshot({ limit: 20 }).items).toHaveLength(1);
    expect(journal.verify().ok).toBe(true);
  }, 60_000);

  it('processos escrevendo ao mesmo tempo em tentativas diferentes não perdem nem repetem nenhum evento', async () => {
    const { file, open, time } = setup();
    open().close();
    await Promise.all(['a', 'b', 'c'].map((task) =>
      runChild({ mode: 'writer', file, host: HOST, now: time.now().toISOString(), task, count: 8 })));
    const journal = open();
    expect(journal.snapshot({ limit: 100 }).items).toHaveLength(24);
    const seqs = journal.events({ limit: 500 }).items.map((event) => event.seq);
    expect(seqs).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    expect(journal.verify()).toMatchObject({ ok: true, events: 48, attempts: 24 });
  }, 90_000);

  it('duas conexões no mesmo processo escrevem em sequência, e a versão esperada barra a leitura velha', () => {
    const { open } = setup();
    const left = open();
    const right = open();
    const a = left.begin(input({ work: taskOf(1) })).attempt;
    const b = right.begin(input({ work: taskOf(2) })).attempt;
    left.link(a.id, { threadId: 't1', runId: 'r1' });
    right.link(b.id, { threadId: 't2', runId: 'r2' });
    const seen = left.attempt(a.id)!.version;
    right.transition(a.id, 'aguardando-entrada');
    expect(codeOf(() => left.transition(a.id, 'encerrada', { expectedVersion: seen }))).toBe('invalid_transition');
    expect(left.events({ limit: 100 }).items.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(right.verify().ok).toBe(true);
  });

  it('reabrir depois de qualquer um desses cenários reproduz o mesmo snapshot', () => {
    const { open, time } = setup();
    const first = open();
    populate(first, time, 4);
    const before = first.snapshot({ limit: 50 }).items.map(toRecord);
    const head = first.head();
    first.close();
    const second = open();
    expect(second.snapshot({ limit: 50 }).items.map(toRecord)).toEqual(before);
    expect(second.head()).toBe(head);
    expect(replay(second.events({ limit: 500 }).items).attempts).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Importação dos registros do piloto da f1
// ---------------------------------------------------------------------------------------------------------------

describe.skipIf(!HAS_SQLITE)('importação dos registros do piloto da f1', () => {
  const ROOT = sha('raiz-do-clone');
  function legacy(configDir: string, task: string, files: { intent?: unknown; session?: unknown; delivery?: unknown }) {
    const dir = join(configDir, 'harness-pilot', ROOT, task);
    mkdirSync(dir, { recursive: true });
    for (const [name, value] of Object.entries(files)) {
      if (value !== undefined) writeFileSync(join(dir, `${name}.json`), typeof value === 'string' ? value : JSON.stringify(value));
    }
    return dir;
  }
  const intent = (id: string) => ({ id, head: 'e'.repeat(40), taskDigest: sha('t'), contextDigest: sha('c'), profileDigest: sha('p') });
  const ID_A = '3b9a1c2e-4d5f-4a6b-8c7d-9e0f1a2b3c4d';
  const ID_B = '4c0b2d3f-5e60-4b7c-9d8e-0f1a2b3c4d5e';

  it('importa cada registro uma única vez, sem apagar os arquivos antigos', () => {
    const { dir, open } = setup();
    const a = legacy(dir, 'tarefa-a', { intent: intent(ID_A), session: THREAD, delivery: { digest: sha('entrega'), date: '2026-11-20T10:00:00.000Z' } });
    legacy(dir, 'tarefa-b', { intent: intent(ID_B) });
    const found = readLegacyPilot({ configDir: dir, rootDigest: ROOT, projectId: PRJ_A });
    expect(found.map((item) => item.work)).toEqual([{ kind: 'task', taskId: 'tarefa-a' }, { kind: 'task', taskId: 'tarefa-b' }]);

    const journal = open();
    expect(journal.importLegacy(found)).toBe(2);
    expect(journal.importLegacy(found)).toBe(0);
    expect(journal.importLegacy(readLegacyPilot({ configDir: dir, rootDigest: ROOT, projectId: PRJ_A }))).toBe(0);
    expect(journal.attempt(ID_A)).toMatchObject({ state: 'executando', imported: true, session: THREAD, delivery: { digest: sha('entrega') } });
    // Sem sessão registrada o envio é incerto, nunca "livre": a tarefa continua bloqueada.
    expect(journal.attempt(ID_B)).toMatchObject({ state: 'indeterminada', imported: true, session: null });
    expect(codeOf(() => journal.begin(input({ work: { kind: 'task', taskId: 'tarefa-b' }, onePerWork: true })))).toBe('work_locked');
    expect(existsSync(join(a, 'intent.json'))).toBe(true);
    expect(journal.events({ limit: 10 }).items.map((event) => event.type)).toEqual(['attempt.imported', 'attempt.imported']);
    expect(toRecord(journal.attempt(ID_A)!)).toMatchObject({ imported: true, delivered: true });
    expect(journal.verify().ok).toBe(true);
  });

  it('registro ilegível interrompe a importação em vez de liberar a tarefa para um segundo envio', () => {
    const { dir } = setup();
    legacy(dir, 'tarefa-a', { intent: intent(ID_A), session: '{quebrado' });
    expect(codeOf(() => readLegacyPilot({ configDir: dir, rootDigest: ROOT, projectId: PRJ_A }))).toBe('legacy_unreadable');
    legacy(dir, 'tarefa-c', { intent: { id: 'curto', head: 'x' } });
    expect(codeOf(() => readLegacyPilot({ configDir: dir, rootDigest: ROOT, projectId: PRJ_A }))).toBe('legacy_unreadable');
    expect(readLegacyPilot({ configDir: dir, rootDigest: sha('outro'), projectId: PRJ_A })).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Configuração de retenção
// ---------------------------------------------------------------------------------------------------------------

describe('retenção configurável', () => {
  it('assume o padrão e ignora, campo a campo, o que está fora de limites seguros', () => {
    const defaults = defaultUserConfig().journalRetention;
    expect(defaults).toEqual({ maxEvents: 10_000, maxDays: 90 });
    expect(normalizeUserConfig({}).journalRetention).toEqual(defaults);
    expect(normalizeUserConfig({ journalRetention: { maxEvents: 2_000, maxDays: 30 } }).journalRetention).toEqual({ maxEvents: 2_000, maxDays: 30 });
    expect(normalizeUserConfig({ journalRetention: { maxEvents: 1, maxDays: 99_999 } }).journalRetention).toEqual(defaults);
    expect(normalizeUserConfig({ journalRetention: { maxEvents: 50_000_000, maxDays: 0 } }).journalRetention).toEqual(defaults);
    expect(normalizeUserConfig({ journalRetention: { maxEvents: 'muitos', maxDays: null } }).journalRetention).toEqual(defaults);
    expect(normalizeUserConfig({ journalRetention: { maxEvents: 700.5, maxDays: 10 } }).journalRetention).toEqual({ maxEvents: 10_000, maxDays: 10 });
    expect(normalizeUserConfig({ journalRetention: 'x' }).journalRetention).toEqual(defaults);
  });

  it('o ajuste parcial preserva o outro campo e os dados do usuário não vazam para o padrão', () => {
    const dir = tmp();
    const after = updateUserConfig({ journalRetention: { maxDays: 15 } }, dir, {});
    expect(after.journalRetention).toEqual({ maxEvents: 10_000, maxDays: 15 });
    expect(updateUserConfig({ journalRetention: { maxEvents: 800 } }, dir, {}).journalRetention).toEqual({ maxEvents: 800, maxDays: 15 });
    expect(defaultUserConfig().journalRetention).toEqual({ maxEvents: 10_000, maxDays: 90 });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// API v1 sobre o servidor real
// ---------------------------------------------------------------------------------------------------------------

function makeRunner() {
  const state = { launches: [] as PilotLaunch[], fail: false, delay: 0, result: 'Arquivo criado.' };
  // Cada envio cria uma sessão própria, como o executor real. A primeira é a THREAD usada nas verificações de vazamento.
  const sessionOf = (n: number) => (n === 1 ? THREAD : { threadId: `mcp:thread-${n}`, runId: `run:thread:mcp%3Athread-${n}:ordinal:1` });
  const factory: PilotRunnerFactory = (): PilotRunner => ({
    async check() { /* o executor simulado sempre existe */ },
    async launch(launch) {
      if (state.delay) await sleep(state.delay);
      if (state.fail) throw new Error('a rede caiu');
      state.launches.push(launch);
      return sessionOf(state.launches.length);
    },
    async observe() { return { state: 'encerrada', result: state.result }; },
    async reconcile() { return sessionOf(1); },
  });
  return { state, factory };
}

interface World { base: string; root: string; configDir: string; clone: string; runner: ReturnType<typeof makeRunner>; leaks: string[] }

function makeWorld(): World {
  for (const name of AGENT_ENV) vi.stubEnv(name, undefined);
  vi.stubEnv('BUILDERDEV_CONFIG_DIR', undefined);
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'builderdev diario api ')));
  sandboxes.push(base);
  const root = join(base, 'projetos');
  const configDir = join(base, 'perfil builder');
  const t3 = join(base, 'perfil t3');
  const clone = join(root, 'clone');
  mkdirSync(configDir, { recursive: true });
  mkdirSync(t3, { recursive: true });
  mkdirSync(clone, { recursive: true });
  git(clone, 'init', '-q', '-b', 'main');
  writePlan(clone, 'p1', planSource('p1', [{ id: 'f1' }, { id: 'f2', needs: ['f1'] }]));
  createTask(clone, { id: 'piloto', title: 'Criar “olá”', owner: 'agente', status: 'pronto', body: 'Crie ola.txt.' });
  createTask(clone, { id: 'outra', title: 'Outra', owner: 'agente', status: 'pronto', body: 'Outra tarefa.' });
  git(clone, 'config', '--local', 'remote.origin.url', 'https://example.invalid/projeto.git');
  git(clone, 'add', '.');
  git(clone, 'commit', '-qm', 'Projeto de teste');
  writeFileSync(join(configDir, 'harness-pilot.json'), JSON.stringify({
    enabled: true, project: clone, executable: join(base, 't3 ausente.exe'), t3BaseDir: t3,
    projectId: 'project-1', provider: 'codex', model: 'modelo-teste',
  }));
  return { base, root, configDir, clone, runner: makeRunner(), leaks: [base, homedir(), configDir, clone] };
}

interface Res { status: number; headers: Record<string, string | string[] | undefined>; text: string; json: any }

async function openApi(world: World, options: { credentials?: Array<{ token: string; actor: any }> } = {}) {
  const uiDir = join(world.base, 'ui');
  mkdirSync(uiDir, { recursive: true });
  const server = await startServer({
    root: world.root, port: 0, uiDir, configDir: world.configDir, env: process.env,
    harness: { runner: world.runner.factory }, credentials: options.credentials as never,
  });
  servers.push(server);
  const normalize = (text: string) => text.toLowerCase().replaceAll('\\\\', '/').replaceAll('\\', '/');
  const forbidden = world.leaks.map(normalize);
  function call(method: string, path: string, init: { body?: unknown; token?: string | null; headers?: Record<string, string> } = {}): Promise<Res> {
    const host = `127.0.0.1:${server.port}`;
    const headers: Record<string, string> = { host, ...(init.headers ?? {}) };
    const token = init.token === undefined ? server.token : init.token;
    if (token !== null) headers['x-builderdev-token'] = token;
    if (method === 'POST') { headers.origin = `http://${host}`; headers['content-type'] = 'application/json'; }
    const payload = init.body === undefined ? undefined : JSON.stringify(init.body);
    return new Promise((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port: server.port, path, method, headers }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => { text += chunk; });
        res.on('end', () => {
          let json: unknown;
          try { json = JSON.parse(text); } catch { /* sem corpo JSON */ }
          const seen = normalize(text);
          const leaked = forbidden.find((secret) => seen.includes(secret));
          if (leaked) reject(new Error(`resposta de ${method} ${path} expõe ${leaked}`));
          else resolve({ status: res.statusCode!, headers: res.headers, text, json });
        });
      });
      r.on('error', reject);
      r.end(payload);
    });
  }
  const get = (path: string, init: Parameters<typeof call>[2] = {}) => call('GET', path, init);
  const post = (path: string, body: unknown, init: Parameters<typeof call>[2] = {}) => call('POST', path, { ...init, body });
  const transport = (extra: { token?: string } = {}): Transport => ({
    async send(req) {
      const res = await call(req.method, req.path, { headers: req.headers, token: extra.token, body: req.body === undefined ? undefined : JSON.parse(req.body) });
      return { status: res.status, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])), body: res.text };
    },
  });
  const projectId = async () => ((await get('/api/v1/projects')).json.items as Array<{ id: string; name: string }>).find((p) => p.name === 'clone')!.id;
  return { server, get, post, call, transport, projectId };
}

const startBody = (confirmation: string, key: string, revision: string, requestId = 'req-00000001') => ({
  meta: { requestId, idempotencyKey: key, expectedRevision: revision }, confirmation,
});

type Api = Awaited<ReturnType<typeof openApi>>;
interface Preview { confirmation: string; revision: string }

/** A prévia que a pessoa confirma. Depois que a tentativa existe a prévia deixa de ser oferecida, então ela é guardada. */
async function preview(api: Api, project: string, task: string): Promise<Preview> {
  return (await api.get(`/api/v1/projects/${project}/work/tasks/${task}/attempt-preview`)).json.preview as Preview;
}

async function start(api: Api, project: string, task: string, key: string, requestId?: string, shown?: Preview) {
  const { confirmation, revision } = shown ?? await preview(api, project, task);
  return api.post(`/api/v1/projects/${project}/work/tasks/${task}/attempts`, startBody(confirmation, key, revision, requestId));
}

describe.skipIf(!HAS_SQLITE)('API v1: diário, snapshot e eventos', () => {
  it('anuncia o protocolo 1.1 com as novas capacidades e continua servindo um cliente 1.0', async () => {
    const api = await openApi(makeWorld());
    const meta = await api.get('/api/v1');
    expect(meta.status).toBe(200);
    expect(meta.json.protocol).toMatchObject({ major: 1, minor: PROTOCOL.minor });
    expect(meta.json.capabilities).toEqual(expect.arrayContaining(['attempts.start', 'attempts.snapshot', 'events.read']));
    expect(parse(metaResponse, meta.json).ok).toBe(true);
    expect(meta.headers['x-builderdev-protocol']).toBe(formatVersion(PROTOCOL));
    const old = createClient({ transport: api.transport(), protocol: { major: 1, minor: 0 } });
    await expect(old.meta()).resolves.toMatchObject({ host: { id: expect.stringMatching(/^hst_/) } });
    expect((await api.get('/api/v1/projects')).status).toBe(200);
  }, 60_000);

  it('o snapshot e os eventos mostram a tentativa sem identificadores do executor, caminhos nem resultado', async () => {
    const world = makeWorld();
    const api = await openApi(world);
    const project = await api.projectId();
    const started = await start(api, project, 'piloto', 'chave-diario-0001');
    expect(started.status).toBe(201);
    const attemptId = started.json.attempt.id as string;

    const snap = await api.get('/api/v1/snapshot');
    expect(snap.status).toBe(200);
    expect(snap.json.items).toHaveLength(1);
    expect(snap.json.items[0]).toMatchObject({ id: attemptId, state: 'executando', version: 2, delivered: false, imported: false });
    expect(snap.json.items[0].session.ref).toMatch(/^ses_[a-f0-9]{32}$/);
    expect(snap.json.nextCursor).toBeNull();
    expect(decodeEventCursor(snap.json.asOf)).toMatchObject({ seq: 2 });

    const feed = await api.get('/api/v1/events');
    expect(feed.status).toBe(200);
    expect(feed.json.items.map((event: { type: string }) => event.type)).toEqual(['attempt.requested', 'attempt.accepted']);
    expect(feed.json).toMatchObject({ hasMore: false, cursor: snap.json.asOf });
    for (const text of [snap.text, feed.text]) {
      expect(text).not.toContain(THREAD.threadId);
      expect(text).not.toContain(THREAD.runId);
      expect(text).not.toContain('Arquivo criado');
      expect(text).not.toContain('modelo-teste');
    }
    expect(parse(snapshotPage, snap.json).ok).toBe(true);
    expect(parse(eventsResponse, feed.json).ok).toBe(true);
    expect(replay(feed.json.items).attempts).toEqual(snap.json.items);
  }, 90_000);

  it('retoma por cursor: página a página, só o que é novo, e o fim do diário não repete nada', async () => {
    const world = makeWorld();
    const api = await openApi(world);
    const project = await api.projectId();
    await start(api, project, 'piloto', 'chave-diario-0002');
    const first = await api.get('/api/v1/events?limit=1');
    expect(first.json).toMatchObject({ hasMore: true });
    expect(first.json.items).toHaveLength(1);
    const second = await api.get(`/api/v1/events?limit=5&after=${first.json.cursor}`);
    expect(second.json.items.map((event: { seq: number }) => event.seq)).toEqual([2]);
    const end = await api.get(`/api/v1/events?after=${second.json.cursor}`);
    expect(end.json).toMatchObject({ items: [], hasMore: false, cursor: second.json.cursor });
    await start(api, project, 'outra', 'chave-diario-0003', 'req-00000002');
    const next = await api.get(`/api/v1/events?after=${end.json.cursor}`);
    expect(next.json.items.map((event: { seq: number }) => event.seq)).toEqual([3, 4]);
  }, 90_000);

  it('cursor malformado é 400; de outro host ou à frente do diário é 410 cursor_expired', async () => {
    const api = await openApi(makeWorld());
    const hostId = (await api.get('/api/v1')).json.host.id as string;
    expect((await api.get('/api/v1/events?after=nao-e-cursor')).status).toBe(400);
    expect((await api.get('/api/v1/snapshot?cursor=lixo')).status).toBe(400);
    const other = await api.get(`/api/v1/events?after=${encodeEventCursor(OTHER_HOST, 0)}`);
    expect([other.status, other.json.error.code, other.json.error.retryable]).toEqual([410, 'cursor_expired', false]);
    const ahead = await api.get(`/api/v1/events?after=${encodeEventCursor(hostId, 500)}`);
    expect([ahead.status, ahead.json.error.code]).toEqual([410, 'cursor_expired']);
    expect(ahead.json.error).toMatchObject({ message: expect.stringContaining('snapshot') });
    expect((await api.get('/api/v1/events', { token: 'invalido' })).status).toBe(401);
    expect((await api.get('/api/v1/snapshot', { token: null })).status).toBe(401);
  }, 60_000);

  it('o cliente se recupera de um cursor vencido recomeçando pelo snapshot, sem repetir um comando', async () => {
    const world = makeWorld();
    const api = await openApi(world);
    const project = await api.projectId();
    await start(api, project, 'piloto', 'chave-diario-0004');
    const client = createClient({ transport: api.transport() });
    const mirror = createMirror();
    const first = await client.sync(mirror);
    expect(first).toMatchObject({ resnapshot: true });
    expect(mirror.attempts.size).toBe(1);
    expect((await client.sync(mirror))).toMatchObject({ resnapshot: false, applied: 0 });

    await start(api, project, 'outra', 'chave-diario-0005', 'req-00000002');
    expect((await client.sync(mirror, { limit: 1 })).applied).toBeGreaterThan(0);
    expect(mirror.attempts.size).toBe(2);

    // Cursor de um host que não existe mais: o cliente recomeça sozinho e chega ao mesmo estado.
    const stale = createMirror();
    stale.reset([], encodeEventCursor(OTHER_HOST, 0));
    const recovered = await client.sync(stale);
    expect(recovered.resnapshot).toBe(true);
    expect([...stale.attempts.keys()].sort()).toEqual([...mirror.attempts.keys()].sort());
    expect(world.runner.state.launches).toHaveLength(2);
    await expect(client.events({ after: encodeEventCursor(OTHER_HOST, 0) })).rejects.toBeInstanceOf(ApiError);
  }, 120_000);

  it('a idempotência sobrevive à troca do servidor: repetir a chave devolve a mesma tentativa sem novo envio', async () => {
    const world = makeWorld();
    const first = await openApi(world);
    const project = await first.projectId();
    const shown = await preview(first, project, 'piloto');
    const original = await start(first, project, 'piloto', 'chave-reinicio-001', undefined, shown);
    expect(original.status).toBe(201);
    await first.server.close();
    servers.splice(servers.indexOf(first.server), 1);

    const second = await openApi(world);
    const again = await start(second, await second.projectId(), 'piloto', 'chave-reinicio-001', 'req-00000009', shown);
    expect(again.status).toBe(201);
    expect(again.headers[REPLAYED_HEADER]).toBe('true');
    expect(again.json.attempt.id).toBe(original.json.attempt.id);
    expect(world.runner.state.launches).toHaveLength(1);
    const other = await start(second, await second.projectId(), 'piloto', 'chave-reinicio-002', 'req-00000010', shown);
    expect(other.json.error.code).toBe('precondition_failed');
    expect(world.runner.state.launches).toHaveLength(1);
    const feed = await second.get('/api/v1/events');
    expect(feed.json.items.map((event: { seq: number }) => event.seq)).toEqual([1, 2]);
  }, 120_000);

  it('um envio perdido continua indeterminado depois de reiniciar o servidor e nunca é reenviado', async () => {
    const world = makeWorld();
    const first = await openApi(world);
    const project = await first.projectId();
    const shown = await preview(first, project, 'piloto');
    world.runner.state.fail = true;
    const lost = await start(first, project, 'piloto', 'chave-perdida-0001', undefined, shown);
    expect(lost.json.error).toMatchObject({ code: 'attempt_indeterminate' });
    await first.server.close();
    servers.splice(servers.indexOf(first.server), 1);
    world.runner.state.fail = false;

    const second = await openApi(world);
    const replayed = await start(second, await second.projectId(), 'piloto', 'chave-perdida-0001', 'req-00000008', shown);
    expect(replayed.json.error).toMatchObject({ code: 'attempt_indeterminate', details: lost.json.error.details });
    expect(replayed.headers[REPLAYED_HEADER]).toBe('true');
    const snap = await second.get('/api/v1/snapshot');
    expect(snap.json.items).toMatchObject([{ id: lost.json.error.details.attemptId, state: 'indeterminada', session: null }]);
    expect(world.runner.state.launches).toHaveLength(0);
  }, 120_000);

  it('respeita o escopo do ator: quem não tem acesso ao projeto não vê tentativa nem evento', async () => {
    const world = makeWorld();
    const plain = await openApi(world);
    const project = await plain.projectId();
    await start(plain, project, 'piloto', 'chave-escopo-0001');
    await plain.server.close();
    servers.splice(servers.indexOf(plain.server), 1);

    const api = await openApi(world, {
      credentials: [
        { token: 'tok-leitura', actor: { kind: 'device', id: 'device:leitura', grants: { [project]: 'read' } } },
        { token: 'tok-nada', actor: { kind: 'device', id: 'device:nada' } },
      ],
    });
    const reader = { token: 'tok-leitura' };
    const nothing = { token: 'tok-nada' };
    expect((await api.get('/api/v1/snapshot', reader)).json.items).toHaveLength(1);
    expect((await api.get('/api/v1/events', reader)).json.items).toHaveLength(2);
    const empty = await api.get('/api/v1/snapshot', nothing);
    expect(empty.json).toMatchObject({ items: [], nextCursor: null });
    const none = await api.get('/api/v1/events', nothing);
    expect(none.json.items).toEqual([]);
    expect(decodeEventCursor(none.json.cursor)).toMatchObject({ seq: 2 });
  }, 120_000);

  it('as respostas novas cabem nas fixtures 1.1 e aceitam campos extras de hosts mais novos', async () => {
    const api = await openApi(makeWorld());
    const project = await api.projectId();
    await start(api, project, 'piloto', 'chave-fixture-0001');
    const fieldsOf = (value: unknown, prefix = '', out = new Set<string>()): Set<string> => {
      if (Array.isArray(value)) for (const item of value) fieldsOf(item, `${prefix}[]`, out);
      else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) { out.add(`${prefix}.${key}`); fieldsOf(child, `${prefix}.${key}`, out); }
      }
      return out;
    };
    const within = (name: string, live: unknown) => {
      const allowed = fieldsOf(fixture(name));
      const extra = [...fieldsOf(live)].filter((path) => !allowed.has(path));
      expect(extra, `${name}: campos fora da fixture`).toEqual([]);
    };
    within('snapshot-page', (await api.get('/api/v1/snapshot')).json);
    within('events-page', (await api.get('/api/v1/events')).json);
    const hostId = (await api.get('/api/v1')).json.host.id as string;
    const expired = await api.get(`/api/v1/events?after=${encodeEventCursor(hostId, 900)}`);
    expect(expired.status).toBe(410);
    within('error-cursor-expired', expired.json);
    // Um host futuro pode acrescentar campos: o cliente 1.1 continua entendendo a mesma página.
    const extended = JSON.parse(JSON.stringify(fixture('events-page'))) as { items: Array<Record<string, unknown>> } & Record<string, unknown>;
    extended.novo = 'campo futuro';
    extended.items[0]!.outro = { campo: 1 };
    expect(parse(eventsResponse, extended).ok).toBe(true);
    expect(parse(snapshotPage, { ...(fixture('snapshot-page') as object), novo: true }).ok).toBe(true);
  }, 90_000);
});

// ---------------------------------------------------------------------------------------------------------------
// Desempenho
// ---------------------------------------------------------------------------------------------------------------

describe.skipIf(!HAS_SQLITE)('desempenho', () => {
  const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)]!;
  const timed = <T>(fn: () => T): [T, number] => { const start = performance.now(); const value = fn(); return [value, performance.now() - start]; };

  it('abrir, gravar com sincronização total, ler páginas e conferir ficam dentro do orçamento', () => {
    const dir = tmp();
    const file = join(dir, 'journal.sqlite');
    const seed = openJournal({ file, hostId: HOST });
    opened.push(seed);

    const commits: number[] = [];
    const ids: string[] = [];
    for (let n = 0; n < 300; n += 1) {
      const [{ attempt }, spent] = timed(() => seed.begin(input({ work: taskOf(n), command: command(`perf-${n}`, sha(`p${n}`)) })));
      commits.push(spent);
      seed.link(attempt.id, { threadId: `thread-${n}`, runId: `run-${n}` });
      ids.push(attempt.id);
    }
    const p95 = percentile(commits, 0.95);

    const opens: number[] = [];
    for (let n = 0; n < 15; n += 1) {
      const [journal, spent] = timed(() => openJournal({ file, hostId: HOST }));
      journal.close();
      opens.push(spent);
    }
    const [page, snapshotMs] = timed(() => seed.snapshot({ limit: 100 }));
    const [feed, eventsMs] = timed(() => seed.events({ after: 100, limit: 100 }));
    const [report, verifyMs] = timed(() => seed.verify());
    console.info(
      `[desempenho do diário] commit p95=${p95.toFixed(1)}ms · abrir mediana=${percentile(opens, 0.5).toFixed(1)}ms · ` +
      `snapshot(100)=${snapshotMs.toFixed(1)}ms · eventos(100)=${eventsMs.toFixed(1)}ms · verify(300)=${verifyMs.toFixed(1)}ms`,
    );

    expect(page.items).toHaveLength(100);
    expect(feed.items).toHaveLength(100);
    expect(report).toMatchObject({ ok: true, attempts: 300, events: 600 });
    // Orçamentos largos de propósito: o teste pega uma regressão de ordem de grandeza, não variação da máquina.
    expect(p95).toBeLessThan(400);
    expect(percentile(opens, 0.5)).toBeLessThan(300);
    expect(snapshotMs).toBeLessThan(250);
    expect(eventsMs).toBeLessThan(250);
    expect(verifyMs).toBeLessThan(5_000);
    expect(new Set(ids).size).toBe(300);
  }, 120_000);

  it('a retenção mantém o tamanho do diário limitado enquanto os eventos crescem', () => {
    const { open, time } = setup();
    const journal = open({ retention: { maxEvents: 500, maxDays: 90 } });
    for (let n = 0; n < 400; n += 1) {
      const { attempt } = journal.begin(input({ work: taskOf(n) }));
      journal.link(attempt.id, { threadId: `t${n}`, runId: `r${n}` });
      time.advance(10);
    }
    journal.compact();
    const retained = journal.events({ limit: 500 }).items.length;
    expect(retained).toBeLessThanOrEqual(500);
    expect(journal.head()).toBe(800);
    expect(journal.snapshot({ limit: 100 }).items).toHaveLength(100);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------------
// Empacotamento: o mesmo diário no Node e no Electron do BuilderDev
// ---------------------------------------------------------------------------------------------------------------

function electronBinary(): string | null {
  try {
    const path = createRequire(import.meta.url)('electron') as unknown;
    return typeof path === 'string' && existsSync(path) ? path : null;
  } catch {
    return null;
  }
}

describe.skipIf(!HAS_SQLITE)('empacotamento', () => {
  it('o pacote da CLI abre o diário em um processo separado do Node', async () => {
    const { file } = setup();
    const out = join(bundleDir, `node-${Date.now()}.json`);
    await runChild({ mode: 'electron', file, host: HOST, session: THREAD, out });
    expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ ok: true, head: 2, electron: null });
  }, 60_000);

  it.skipIf(electronBinary() === null)('o mesmo diário abre e passa na conferência dentro do Electron do aplicativo', async () => {
    const { file } = setup();
    const out = join(bundleDir, `electron-${Date.now()}.json`);
    const electron = electronBinary()!;
    const check = spawnSync(electron, ['-e', '0'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, timeout: 30_000 });
    if (check.status !== 0) return; // o Electron deste computador não roda como Node: nada a provar aqui
    await runChild({ mode: 'electron', file, host: HOST, session: THREAD, out }, { ELECTRON_RUN_AS_NODE: '1' }, electron);
    const result = JSON.parse(readFileSync(out, 'utf8')) as { ok: boolean; problems: string[]; node: string; versions: string; electron: string | null; head: number };
    expect(result).toMatchObject({ ok: true, problems: [], head: 2 });
    expect(result.electron).toEqual(expect.any(String));
    console.info(`[empacotamento] Electron ${result.electron} (Node ${result.node}, SQLite ${result.versions}) abriu o diário`);
  }, 90_000);

  it('o pacote não depende de módulo nativo: só o SQLite embutido', () => {
    const bundle = readFileSync(storeBundle, 'utf8');
    expect(bundle).toContain('node:sqlite');
    expect(bundle).not.toMatch(/better-sqlite3|require\([^)]*\.node['"]\)/);
  });
});
