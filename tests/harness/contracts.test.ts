import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { request } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Transport, ApiError, ClientError, createClient,
} from '../../src/client';
import { type Schema, clip, cleanText, parse } from '../../src/client/schema';
import { type DashboardServer, startServer } from '../../src/dashboard/server';
import { writeRoute } from '../../src/dashboard/write';
import {
  ACTIONS, PROTOCOL, REPLAYED_HEADER, attemptPreviewResponse, attemptResponse, attemptSummary, errorResponse,
  eventEnvelope, formatVersion, metaResponse, negotiate, parseVersion, projectPage, projectSummary,
  startAttemptCommand, workPage, workResponse, type Action,
} from '../../src/harness/contracts';
import { createIdentityRegistry } from '../../src/harness/identity';
import { PolicyError, type Actor, actorFromEnv, allowedActions, assertAllowed, authorize, redactPaths } from '../../src/harness/policy';
import { ProjectError } from '../../src/plan/find';
import { AGENT_ENV } from '../../src/plan/approve';
import type { PilotLaunch, PilotRunner } from '../../src/harness/contracts';
import type { PilotRunnerFactory } from '../../src/harness/service';
import { createTask } from '../../src/tasks/store';
import { buildCli } from '../helpers/cli';
import { git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const fixtureDir = fileURLToPath(new URL('../fixtures/harness/protocol-1.0/', import.meta.url));
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(fixtureDir, `${name}.json`), 'utf8'));
const BEL = String.fromCharCode(7);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const sandboxes: string[] = [];
const servers: DashboardServer[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(sandboxes.splice(0).map((path) =>
    rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })));
}, 60_000);

// ---------------------------------------------------------------------------------------------------------------
// Esquemas executáveis
// ---------------------------------------------------------------------------------------------------------------

const ID = {
  host: 'hst_3f9c2a7e5b1d4c8a9e6f0b2d7a4c1e58',
  project: 'prj_a1b2c3d4e5f60718293a4b5c6d7e8f90',
  revision: '0123456789abcdef0123456789abcdef',
  confirmation: '0123456789abcdef'.repeat(4),
  attempt: '3b9a1c2e-4d5f-4a6b-8c7d-9e0f1a2b3c4d',
};

const validCommand = () => ({
  meta: { requestId: 'req-0000000003', idempotencyKey: 'chave-idempotente-0001', expectedRevision: ID.revision },
  confirmation: ID.confirmation,
});

describe('esquemas executáveis', () => {
  it('aceita o comando válido e recusa campos desconhecidos, inclusive um papel declarado no corpo', () => {
    expect(parse(startAttemptCommand, validCommand()).ok).toBe(true);
    for (const extra of [{ actor: { kind: 'user' } }, { role: 'admin' }]) {
      const result = parse(startAttemptCommand, JSON.parse(JSON.stringify({ ...validCommand(), ...extra })));
      expect(result.ok).toBe(false);
    }
    const viaJson = parse(startAttemptCommand, JSON.parse(`{"__proto__":{"kind":"user"},"confirmation":"${ID.confirmation}","meta":${JSON.stringify(validCommand().meta)}}`));
    expect(viaJson).toMatchObject({ ok: false, issues: [{ path: '__proto__' }] });
    const nested = parse(startAttemptCommand, { ...validCommand(), meta: { ...validCommand().meta, role: 'admin' } });
    expect(nested).toMatchObject({ ok: false, issues: [{ path: 'meta.role' }] });
  });

  it('valida limites, formato e caracteres de controle', () => {
    const bad = (patch: Record<string, unknown>) => parse(startAttemptCommand, { ...validCommand(), ...patch }).ok;
    expect(bad({ confirmation: 'xyz' })).toBe(false);
    expect(bad({ confirmation: ID.confirmation.toUpperCase() })).toBe(false);
    expect(bad({ meta: { ...validCommand().meta, idempotencyKey: 'curta' } })).toBe(false);
    expect(bad({ meta: { ...validCommand().meta, requestId: `req-0000${BEL}0001` } })).toBe(false);
    expect(bad({ meta: { ...validCommand().meta, expectedRevision: 'abc' } })).toBe(false);
    expect(bad({ meta: undefined })).toBe(false);
    for (const input of [null, [], 'texto', 7]) expect(parse(startAttemptCommand, input).ok).toBe(false);
    const withoutRevision = { meta: { requestId: 'req-0000000003', idempotencyKey: 'chave-idempotente-0001' }, confirmation: ID.confirmation };
    expect(parse(startAttemptCommand, withoutRevision).ok).toBe(true);
  });

  it('limita a lista de problemas e os tamanhos das respostas', () => {
    const many = parse(workPage, { items: Array.from({ length: 50 }, () => ({})), nextCursor: null });
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.issues.length).toBeLessThanOrEqual(20);
    const tooMany = parse(workPage, { items: Array.from({ length: 101 }, () => ({})), nextCursor: null });
    expect(tooMany.ok).toBe(false);
    const page = fixture('work-page') as { items: Array<{ title: string }> };
    page.items[0]!.title = 'x'.repeat(301);
    expect(parse(workPage, page).ok).toBe(false);
  });

  it('descarta campo novo e troca valor novo de enumeração por um valor seguro nas respostas', () => {
    const summary = { ...(fixture('attempt-status') as { attempt: object }).attempt, state: 'estado-futuro', interno: '/home/x' };
    const parsed = parse(attemptSummary, summary);
    expect(parsed.ok && parsed.value.state).toBe('desconhecido');
    expect(parsed.ok && 'interno' in parsed.value).toBe(false);
    const project = parse(projectSummary, { ...(fixture('projects-page') as { items: object[] }).items[0], kind: 'monorepo' });
    expect(project.ok && project.value.kind).toBe('git');
    expect(parse(errorResponse, { error: { ...(fixture('error-stale-revision') as { error: object }).error, code: 'limite_de_uso' } }).ok).toBe(true);
  });

  it('valida o envelope de evento e recusa conteúdo aninhado ou chaves livres', () => {
    expect(parse(eventEnvelope, fixture('event')).ok).toBe(true);
    const event = fixture('event') as { data: Record<string, unknown> };
    expect(parse(eventEnvelope, { ...event, data: { texto: { aninhado: true } } }).ok).toBe(false);
    expect(parse(eventEnvelope, { ...event, data: { 'Chave Livre': 'x' } }).ok).toBe(false);
    expect(parse(eventEnvelope, { ...event, data: Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${i}`, i])) }).ok).toBe(false);
    expect(parse(eventEnvelope, { ...event, seq: 0 }).ok).toBe(false);
  });

  it('cleanText remove controle e preserva quebra de linha e tabulação; clip não parte par substituto', () => {
    expect(cleanText(`a${BEL}b\n\tc`)).toBe('ab\n\tc');
    expect(cleanText(`a\nb`, { single: true })).toBe('ab');
    expect(clip('abc', 5)).toEqual({ text: 'abc', truncated: false });
    expect(clip('a😀', 2)).toEqual({ text: 'a', truncated: true });
    expect(clip('abcdef', 3)).toEqual({ text: 'abc', truncated: true });
  });
});

describe('versão e negociação', () => {
  it('formata e lê versões sem aceitar formatos ambíguos', () => {
    expect(formatVersion({ major: 1, minor: 4 })).toBe('1.4');
    expect(parseVersion('1.0')).toEqual({ major: 1, minor: 0 });
    expect(parseVersion(' 2.13 ')).toEqual({ major: 2, minor: 13 });
    for (const value of ['1', '1.2.3', '-1.0', '1.a', '', undefined, 10, '1.0 ; drop']) expect(parseVersion(value)).toBeNull();
  });

  it('negocia pelo major e pelo menor minor, e recusa cliente antigo demais', () => {
    const host = { major: 1, minor: 2, minClientMinor: 1 };
    expect(negotiate({ major: 1, minor: 2 }, host)).toEqual({ ok: true, minor: 2 });
    expect(negotiate({ major: 1, minor: 9 }, host)).toEqual({ ok: true, minor: 2 });
    expect(negotiate({ major: 1, minor: 1 }, host)).toEqual({ ok: true, minor: 1 });
    expect(negotiate({ major: 1, minor: 0 }, host)).toEqual({ ok: false, reason: 'client_too_old' });
    expect(negotiate({ major: 2, minor: 0 }, host)).toEqual({ ok: false, reason: 'major_mismatch' });
    expect(negotiate({ major: 0, minor: 9 }, host)).toEqual({ ok: false, reason: 'major_mismatch' });
    expect(negotiate({ major: 1, minor: 0 }, PROTOCOL)).toEqual({ ok: true, minor: 0 });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Política
// ---------------------------------------------------------------------------------------------------------------

describe('política de ações', () => {
  const P = ID.project;
  const OTHER = 'prj_ffffffffffffffffffffffffffffffff';
  const HUMAN_ONLY: Action[] = ['attempt.start', 'attempt.deliver', 'task.decide', 'plan.decide'];

  it('classifica o ator pelo ambiente do processo e nunca por argumento', () => {
    expect(actorFromEnv({})).toEqual({ kind: 'user', id: 'user:local' });
    for (const name of AGENT_ENV) expect(actorFromEnv({ [name]: '1' })).toMatchObject({ kind: 'agent', via: name });
    expect(actorFromEnv({ CLAUDECODE: '' })).toMatchObject({ kind: 'user' });
  });

  it('usuário local pode tudo; agente local lê e escreve tarefas, mas não decide', () => {
    for (const action of ACTIONS) expect(authorize({ kind: 'user', id: 'user:local' }, action).allowed).toBe(true);
    const agent = actorFromEnv({ CLAUDECODE: '1' });
    for (const action of ACTIONS.filter((a) => !HUMAN_ONLY.includes(a))) expect(authorize(agent, action).allowed).toBe(true);
    for (const action of HUMAN_ONLY) {
      const decision = authorize(agent, action);
      expect(decision).toMatchObject({ allowed: false, reason: 'human_only' });
      if (!decision.allowed) expect(decision.message).toContain('decisão do humano');
    }
    expect(allowedActions(agent)).not.toContain('attempt.start');
    expect(allowedActions({ kind: 'user', id: 'user:local' })).not.toContain('config.write');
  });

  it('dispositivo só alcança o que as concessões listam, e nunca decide', () => {
    const bare: Actor = { kind: 'device', id: 'device:a' };
    expect(authorize(bare, 'project.read', { projectId: P })).toMatchObject({ allowed: false, reason: 'no_grant' });
    const reader: Actor = { kind: 'device', id: 'device:b', grants: { [P]: 'read' } };
    expect(authorize(reader, 'work.read', { projectId: P }).allowed).toBe(true);
    expect(authorize(reader, 'work.read', { projectId: OTHER })).toMatchObject({ reason: 'no_grant' });
    expect(authorize(reader, 'task.write', { projectId: P })).toMatchObject({ reason: 'insufficient_level' });
    expect(authorize(reader, 'work.read')).toMatchObject({ reason: 'no_scope' });
    const approver: Actor = { kind: 'device', id: 'device:c', grants: { [P]: 'approve' } };
    for (const action of HUMAN_ONLY) expect(authorize(approver, action, { projectId: P })).toMatchObject({ reason: 'human_only' });
    expect(authorize(approver, 'config.write', { projectId: P })).toMatchObject({ reason: 'not_delegable' });
    expect(authorize(approver, 'task.write', { projectId: P }).allowed).toBe(true);
    expect(allowedActions(reader, P)).toEqual(['project.read', 'work.read', 'attempt.preview', 'attempt.read']);
  });

  it('usuário com concessões respeita o nível por projeto', () => {
    const user: Actor = { kind: 'user', id: 'user:remote', grants: { [P]: 'control' } };
    expect(authorize(user, 'task.write', { projectId: P }).allowed).toBe(true);
    expect(authorize(user, 'task.decide', { projectId: P })).toMatchObject({ reason: 'insufficient_level' });
    expect(authorize({ ...user, grants: { [P]: 'approve' } }, 'task.decide', { projectId: P }).allowed).toBe(true);
  });

  it('nega por padrão ação desconhecida e nomes herdados do protótipo', () => {
    const user: Actor = { kind: 'user', id: 'user:local' };
    expect(authorize(user, 'inventada' as Action)).toMatchObject({ allowed: false, reason: 'unknown_action' });
    expect(authorize(user, 'toString' as Action)).toMatchObject({ allowed: false, reason: 'unknown_action' });
    const device: Actor = { kind: 'device', id: 'device:x', grants: {} };
    for (const projectId of ['__proto__', 'constructor', 'toString']) {
      expect(authorize(device, 'project.read', { projectId })).toMatchObject({ allowed: false, reason: 'no_grant' });
    }
  });

  it('assertAllowed lança um erro de projeto que a CLI mostra e a política nomeia', () => {
    const agent = actorFromEnv({ CODEX_THREAD_ID: 'x' });
    let thrown: unknown;
    try { assertAllowed(agent, 'attempt.start', { label: 'iniciar piloto' }); } catch (error) { thrown = error; }
    expect(thrown).toBeInstanceOf(PolicyError);
    expect(thrown).toBeInstanceOf(ProjectError);
    expect((thrown as Error).message).toContain('iniciar piloto é decisão do humano');
    expect((thrown as Error).message).toContain('CODEX_THREAD_ID');
    expect(() => assertAllowed({ kind: 'user', id: 'user:local' }, 'attempt.start')).not.toThrow();
  });

  it('redactPaths troca caminhos conhecidos e por formato, e preserva o texto comum', () => {
    const known = ['C:\\Users\\fulano\\projetos'];
    expect(redactPaths('falhou em C:\\Users\\fulano\\projetos\\app\\a.ts e C:/Users/fulano/projetos/b.ts', known))
      .toBe('falhou em <local>\\app\\a.ts e <local>/b.ts');
    expect(redactPaths('veja D:\\outro\\lugar\\x.txt agora')).toBe('veja <caminho> agora');
    expect(redactPaths('veja \\\\servidor\\pasta\\x.txt agora')).toBe('veja <caminho> agora');
    expect(redactPaths('abra /home/fulano/projeto/x e (/Users/ana/y)')).toBe('abra <caminho> e (<caminho>)');
    expect(redactPaths('Arquivo criado e conferido. 3/4 testes')).toBe('Arquivo criado e conferido. 3/4 testes');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Identidade
// ---------------------------------------------------------------------------------------------------------------

describe('identidade de host e de projeto', () => {
  function sandbox(prefix = 'builderdev identidade ') {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
    sandboxes.push(dir);
    return dir;
  }
  const clone = (dir: string) => { mkdirSync(join(dir, '.git'), { recursive: true }); return dir; };
  const registry = (configDir: string) => createIdentityRegistry({ configDir, env: {} });

  it('dá ids distintos a clones com a mesma pasta e mantém o id entre chamadas', () => {
    const base = sandbox();
    const a = clone(join(base, 'a', 'app'));
    const b = clone(join(base, 'b', 'app'));
    const reg = registry(join(base, 'perfil'));
    const first = reg.resolve(a)!;
    const second = reg.resolve(b)!;
    expect(first.id).toMatch(/^prj_[a-f0-9]{32}$/);
    expect(second.id).not.toBe(first.id);
    expect(reg.resolve(a)!.id).toBe(first.id);
    expect(registry(join(base, 'perfil')).resolve(b)!.id).toBe(second.id);
    expect(reg.resolveAll([a, join(base, 'nao-existe'), b]).map((entry) => entry?.id ?? null)).toEqual([first.id, null, second.id]);
  });

  it('a pasta movida mantém o id e a cópia ganha outro', () => {
    const base = sandbox();
    const root = join(base, 'raiz');
    const original = clone(join(root, 'app'));
    const reg = registry(join(base, 'perfil'));
    const { id } = reg.resolve(original)!;
    renameSync(original, join(root, 'app-renomeado'));
    const moved = reg.resolve(join(root, 'app-renomeado'))!;
    expect(moved.id).toBe(id);
    expect(reg.locate(id, root)?.path).toBe(moved.path);
    cpSync(moved.path, join(root, 'copia'), { recursive: true });
    const copy = reg.resolve(join(root, 'copia'))!;
    expect(copy.id).not.toBe(id);
    expect(reg.resolve(moved.path)!.id).toBe(id);
    expect(reg.locate(copy.id, root)?.path).toBe(copy.path);
  });

  it('só dá id a clone com .git próprio e só localiza pasta direta da raiz', () => {
    const base = sandbox();
    const root = join(base, 'raiz');
    const reg = registry(join(base, 'perfil'));
    mkdirSync(join(root, 'sem-git'), { recursive: true });
    mkdirSync(join(root, 'worktree'), { recursive: true });
    writeFileSync(join(root, 'worktree', '.git'), 'gitdir: ../outro');
    expect(reg.resolve(join(root, 'sem-git'))).toBeNull();
    expect(reg.resolve(join(root, 'worktree'))).toBeNull();
    const aninhado = clone(join(root, 'grupo', 'interno'));
    const { id } = reg.resolve(aninhado)!;
    expect(reg.locate(id, root)).toBeNull();
    expect(reg.locate('nao-e-um-id', root)).toBeNull();
    expect(reg.locate('prj_00000000000000000000000000000000', root)).toBeNull();
    const direto = clone(join(root, 'direto'));
    const found = reg.resolve(direto)!;
    expect(reg.locate(found.id, join(base, 'outra-raiz'))).toBeNull();
    expect(reg.locate(found.id, root)?.path).toBe(direto);
  });

  it('o id do host persiste no perfil e muda entre perfis; registro corrompido é preservado sem perder ids', () => {
    const base = sandbox();
    const perfil = join(base, 'perfil');
    const app = clone(join(base, 'raiz', 'app'));
    const host = registry(perfil).hostId();
    expect(host).toMatch(/^hst_[a-f0-9]{32}$/);
    expect(registry(perfil).hostId()).toBe(host);
    expect(registry(join(base, 'outro-perfil')).hostId()).not.toBe(host);
    const { id } = registry(perfil).resolve(app)!;
    const file = join(perfil, 'harness', 'identity.json');
    writeFileSync(file, '{ não é json');
    expect(registry(perfil).resolve(app)!.id).toBe(id);
    expect(readdirSync(join(perfil, 'harness')).some((name) => name.startsWith('identity.json.ilegivel-'))).toBe(true);
    expect(existsSync(file)).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Fixtures de compatibilidade
// ---------------------------------------------------------------------------------------------------------------

const FIXTURES: Array<[string, Schema<unknown, boolean>]> = [
  ['meta', metaResponse],
  ['projects-page', projectPage],
  ['work-page', workPage],
  ['work-task', workResponse],
  ['work-phase', workResponse],
  ['attempt-preview', attemptPreviewResponse],
  ['attempt-start', attemptResponse],
  ['attempt-status', attemptResponse],
  ['error-stale-revision', errorResponse],
  ['error-action-not-allowed', errorResponse],
  ['command-start-attempt', startAttemptCommand],
  ['event', eventEnvelope],
];

function withExtraFields(value: unknown, key = ''): unknown {
  if (Array.isArray(value)) return value.map((item) => withExtraFields(item, key));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [name, item] of Object.entries(value)) out[name] = withExtraFields(item, name);
    // O conteúdo reduzido do evento é um dicionário fechado; os demais objetos toleram campos de um host mais novo.
    if (key !== 'data') out.campoDeUmHostMaisNovo = { qualquer: ['coisa'] };
    return out;
  }
  return value;
}

/** Todos os caminhos de um JSON, com `[]` no lugar de índices. */
function pathsOf(value: unknown, prefix = '', out = new Set<string>()): Set<string> {
  if (prefix) out.add(prefix);
  if (Array.isArray(value)) value.forEach((item) => pathsOf(item, `${prefix}[]`, out));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) pathsOf(item, prefix ? `${prefix}.${key}` : key, out);
  return out;
}

function expectWithinFixture(name: string, live: unknown): void {
  const allowed = pathsOf(fixture(name));
  const extra = [...pathsOf(live)].filter((path) => !allowed.has(path));
  expect(extra, `campos da resposta ${name} fora da fixture protocol-1.0`).toEqual([]);
}

describe('fixtures de compatibilidade do protocolo 1.0', () => {
  it.each(FIXTURES)('a versão anterior (%s) continua válida para o cliente atual', (name, schema) => {
    expect(parse(schema, fixture(name)).ok).toBe(true);
  });

  it.each(FIXTURES.filter(([name]) => name !== 'command-start-attempt'))(
    'um campo novo em %s é ignorado e não altera o que o cliente lê',
    (name, schema) => {
      const base = parse(schema, fixture(name));
      const extended = parse(schema, withExtraFields(fixture(name)));
      expect(extended).toEqual(base);
    },
  );

  it('um campo novo num comando é recusado, para que ninguém o use sem negociar', () => {
    expect(parse(startAttemptCommand, withExtraFields(fixture('command-start-attempt'))).ok).toBe(false);
  });

  it('nenhuma fixture traz caminho local', () => {
    for (const [name] of FIXTURES) {
      const text = JSON.stringify(fixture(name));
      expect(text).not.toMatch(/[A-Za-z]:\\|\/home\/|\/Users\//);
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Cliente com transporte injetado
// ---------------------------------------------------------------------------------------------------------------

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return { status, headers: { 'x-builderdev-protocol': '1.0', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) };
}

function fakeTransport(handler: (request: Parameters<Transport['send']>[0]) => ReturnType<typeof reply>) {
  const calls: Array<Parameters<Transport['send']>[0]> = [];
  const transport: Transport = { send: async (request) => { calls.push(request); return handler(request); } };
  let counter = 0;
  const newId = () => `id-${String(++counter).padStart(12, '0')}`;
  return { transport, calls, newId };
}

describe('cliente portátil', () => {
  it('lê a meta, confere capacidades e envia versão e id de pedido em todo pedido', async () => {
    const { transport, calls, newId } = fakeTransport(() => reply(200, fixture('meta')));
    const client = createClient({ transport, newId });
    const meta = await client.meta();
    expect(meta.protocol.major).toBe(1);
    await expect(client.requires('attempts.start')).resolves.toBeUndefined();
    await expect(client.requires('futuro.recurso')).rejects.toMatchObject({ name: 'ClientError', code: 'missing_capability' });
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/api/v1' });
    expect(calls[0]!.headers).toMatchObject({ 'x-builderdev-protocol': formatVersion(PROTOCOL), 'x-request-id': 'id-000000000001' });
  });

  it('recusa o host de outro major, e o host que exige um cliente mais novo', async () => {
    const meta = fixture('meta') as { protocol: object };
    const newer = fakeTransport(() => reply(200, { ...meta, protocol: { major: 2, minor: 0, minClientMinor: 0 } }));
    await expect(createClient({ transport: newer.transport, newId: newer.newId }).meta()).rejects.toMatchObject({ code: 'incompatible_host' });
    const strict = fakeTransport(() => reply(200, { ...meta, protocol: { major: 1, minor: 4, minClientMinor: 3 } }));
    await expect(createClient({ transport: strict.transport, newId: strict.newId }).meta()).rejects.toMatchObject({ code: 'incompatible_host' });
    const header = fakeTransport(() => reply(200, meta, { 'x-builderdev-protocol': '2.1' }));
    await expect(createClient({ transport: header.transport, newId: header.newId }).meta()).rejects.toMatchObject({ code: 'incompatible_host' });
  });

  it('um cliente mais novo conversa com o host 1.0 e um host mais novo deixa o cliente antigo funcionar', async () => {
    const { transport, newId } = fakeTransport(() => reply(200, fixture('meta')));
    await expect(createClient({ transport, newId, protocol: { major: 1, minor: 7 } }).meta()).resolves.toMatchObject({ protocol: { minor: 0 } });
    const meta = fixture('meta') as { protocol: object; capabilities: string[] };
    const future = fakeTransport(() => reply(200, { ...meta, protocol: { major: 1, minor: 6, minClientMinor: 0 }, capabilities: [...meta.capabilities, 'eventos.ao-vivo'] }));
    const client = createClient({ transport: future.transport, newId: future.newId });
    await expect(client.requires('eventos.ao-vivo')).resolves.toBeUndefined();
  });

  it('traduz erros do contrato em ApiError e respostas fora do contrato em ClientError', async () => {
    const stale = fakeTransport(() => reply(409, fixture('error-stale-revision')));
    const client = createClient({ transport: stale.transport, newId: stale.newId });
    const error = await client.getWork(ID.project, { kind: 'task', taskId: 'criar-ola' }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'stale_revision', status: 409, retryable: false, details: { currentRevision: 'fedcba9876543210fedcba9876543210' } });

    const broken = fakeTransport(() => reply(200, { work: { ref: { kind: 'task', taskId: 'x' } } }));
    const failure = await createClient({ transport: broken.transport, newId: broken.newId }).getWork(ID.project, { kind: 'task', taskId: 'x' }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(ClientError);
    expect(failure).toMatchObject({ code: 'invalid_response' });
    expect((failure as ClientError).issues.length).toBeGreaterThan(0);

    for (const body of ['<html>erro</html>', { error: { code: 'x' } }]) {
      const html = fakeTransport(() => reply(502, body));
      await expect(createClient({ transport: html.transport, newId: html.newId }).listProjects()).rejects.toMatchObject({ code: 'invalid_response' });
    }
    const junk = fakeTransport(() => reply(200, 'não é json'));
    await expect(createClient({ transport: junk.transport, newId: junk.newId }).listProjects()).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('inicia a tentativa com a chave informada, e diz quando o host repetiu a resposta', async () => {
    let replayed = false;
    const { transport, calls, newId } = fakeTransport(() => reply(201, fixture('attempt-start'), replayed ? { [REPLAYED_HEADER]: 'true' } : {}));
    const client = createClient({ transport, newId });
    const command = { confirmation: ID.confirmation, idempotencyKey: 'chave-idempotente-0001', expectedRevision: ID.revision };
    const first = await client.startAttempt(ID.project, 'criar-ola', command);
    replayed = true;
    const second = await client.startAttempt(ID.project, 'criar-ola', command);
    expect([first.replayed, second.replayed]).toEqual([false, true]);
    expect(second.attempt).toEqual(first.attempt);
    expect(calls[0]).toMatchObject({ method: 'POST', path: `/api/v1/projects/${ID.project}/work/tasks/criar-ola/attempts` });
    const body = JSON.parse(calls[0]!.body!) as { meta: Record<string, string>; confirmation: string };
    expect(body.meta).toMatchObject({ idempotencyKey: 'chave-idempotente-0001', expectedRevision: ID.revision });
    expect(parse(startAttemptCommand, body).ok).toBe(true);
    expect(calls[0]!.headers['content-type']).toBe('application/json');
  });

  it('codifica identificadores no caminho e percorre as páginas pelo cursor', async () => {
    const pages = [
      { items: [{ n: 1 }, { n: 2 }], nextCursor: 'c1' },
      { items: [{ n: 3 }], nextCursor: null },
    ];
    const client = createClient({ transport: fakeTransport(() => reply(200, {})).transport, newId: () => 'id-000000000001' });
    const seen: Array<string | undefined> = [];
    const collected: number[] = [];
    for await (const item of client.pages(async (cursor) => { seen.push(cursor); return pages[seen.length - 1]!; })) collected.push(item.n);
    expect(collected).toEqual([1, 2, 3]);
    expect(seen).toEqual([undefined, 'c1']);
    const { transport, calls, newId } = fakeTransport(() => reply(200, fixture('work-task')));
    await createClient({ transport, newId }).getWork('prj_a/b', { kind: 'task', taskId: 'x y' });
    expect(calls[0]!.path).toBe('/api/v1/projects/prj_a%2Fb/work/tasks/x%20y');
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Pureza do cliente
// ---------------------------------------------------------------------------------------------------------------

describe('cliente sem dependências nativas', () => {
  it('empacota para uma plataforma neutra usando só o cliente e o contrato', async () => {
    const result = await build({
      entryPoints: [join(repoRoot, 'src', 'client', 'index.ts')],
      bundle: true,
      platform: 'neutral',
      format: 'esm',
      write: false,
      metafile: true,
      logLevel: 'silent',
    });
    const inputs = Object.keys(result.metafile.inputs).map((path) => path.replaceAll('\\', '/'));
    expect(inputs.sort()).toEqual(['src/client/index.ts', 'src/client/schema.ts', 'src/harness/contracts.ts', 'src/harness/events.ts']);
    const code = result.outputFiles[0]!.text;
    expect(code).not.toMatch(/node:|require\(|process\.|__dirname|from ["']fs["']/);
  }, 30_000);

  it('compila sem tipos de Node nem do navegador', () => {
    const tsc = spawnSync(process.execPath, [join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'src/client/tsconfig.json', '--noEmit'], {
      cwd: repoRoot, encoding: 'utf8',
    });
    expect(`${tsc.stdout}${tsc.stderr}`.trim()).toBe('');
    expect(tsc.status).toBe(0);
  }, 90_000);
});

// ---------------------------------------------------------------------------------------------------------------
// API v1 sobre o servidor real
// ---------------------------------------------------------------------------------------------------------------

const THREAD = { threadId: 'mcp:thread-1', runId: 'run:thread:mcp%3Athread-1:ordinal:1' };

function makeRunner() {
  const state = { launches: [] as PilotLaunch[], fail: false, delay: 0, result: '' };
  const factory: PilotRunnerFactory = (): PilotRunner => ({
    async check() { /* o executor simulado sempre existe */ },
    async launch(input) {
      if (state.delay) await sleep(state.delay);
      if (state.fail) throw new Error(`a rede caiu em ${state.result}`);
      state.launches.push(input);
      return THREAD;
    },
    async observe() { return { state: 'encerrada', result: state.result }; },
    async reconcile() { return THREAD; },
  });
  return { state, factory };
}

interface World {
  base: string;
  root: string;
  configDir: string;
  clone: string;
  outro: string;
  runner: ReturnType<typeof makeRunner>;
  leaks: string[];
}

function makeProject(path: string, tasks: Array<Parameters<typeof createTask>[1]>, planId: string): void {
  mkdirSync(path, { recursive: true });
  git(path, 'init', '-q', '-b', 'main');
  writePlan(path, planId, planSource(planId, [{ id: 'f1' }, { id: 'f2', needs: ['f1'] }]));
  for (const task of tasks) createTask(path, task);
  git(path, 'config', '--local', 'remote.origin.url', 'https://example.invalid/projeto.git');
  git(path, 'add', '.');
  git(path, 'commit', '-qm', 'Projeto de teste');
}

function makeWorld(): World {
  for (const name of AGENT_ENV) vi.stubEnv(name, undefined);
  vi.stubEnv('BUILDERDEV_CONFIG_DIR', undefined);
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'builderdev contratos ')));
  sandboxes.push(base);
  const root = join(base, 'projetos');
  const configDir = join(base, 'perfil builder');
  const t3 = join(base, 'perfil t3');
  const clone = join(root, 'clone');
  const outro = join(root, 'outro');
  mkdirSync(configDir, { recursive: true });
  mkdirSync(t3, { recursive: true });
  mkdirSync(join(root, 'lixo'), { recursive: true });
  makeProject(clone, [
    { id: 'piloto', title: 'Criar “olá”', owner: 'agente', status: 'pronto', body: 'Crie ola.txt. O literal $(echo erro) faz parte do enunciado.' },
    { id: 'mesma-tarefa', title: 'Tarefa do clone', owner: 'humano', status: 'pronto', body: 'Corpo da tarefa do clone.' },
  ], 'p1');
  makeProject(outro, [
    { id: 'piloto', title: 'Outra tarefa de agente', owner: 'agente', status: 'pronto', body: 'Corpo do outro projeto.' },
    { id: 'mesma-tarefa', title: 'Tarefa do outro projeto', owner: 'humano', status: 'pronto', body: 'Corpo diferente no outro projeto.' },
  ], 'p2');
  writeFileSync(join(configDir, 'harness-pilot.json'), JSON.stringify({
    enabled: true, project: clone, executable: join(base, 't3 ausente.exe'), t3BaseDir: t3,
    projectId: 'project-1', provider: 'codex', model: 'modelo-teste',
  }));
  const runner = makeRunner();
  runner.state.result = `Criei ${join(clone, 'ola.txt')} e li ${join(homedir(), '.segredo')}${BEL}.`;
  return { base, root, configDir, clone, outro, runner, leaks: [base, homedir(), configDir, clone] };
}

interface Res { status: number; headers: Record<string, string | string[] | undefined>; text: string; json: any }

async function open(world: World, options: { env?: NodeJS.ProcessEnv; credentials?: Parameters<typeof startServer>[0]['credentials'] } = {}) {
  const uiDir = join(world.base, 'ui');
  mkdirSync(uiDir, { recursive: true });
  const server = await startServer({
    root: world.root, port: 0, uiDir, configDir: world.configDir, env: options.env ?? process.env,
    harness: { runner: world.runner.factory }, credentials: options.credentials,
  });
  servers.push(server);
  const normalize = (text: string) => text.toLowerCase().replaceAll('\\\\', '/').replaceAll('\\', '/');
  const forbidden = world.leaks.map(normalize);
  function call(method: string, path: string, init: {
    headers?: Record<string, string | undefined>; body?: unknown; token?: string | null; origin?: string | null; host?: string; raw?: string;
    /** As rotas anteriores do painel mostram a pasta raiz; só a API v1 promete não mostrar. */
    legacy?: boolean;
  } = {}): Promise<Res> {
    const host = init.host ?? `127.0.0.1:${server.port}`;
    const headers: Record<string, string> = { host };
    const token = init.token === undefined ? server.token : init.token;
    if (token !== null) headers['x-builderdev-token'] = token;
    const origin = init.origin === undefined ? (method === 'POST' ? `http://${host}` : null) : init.origin;
    if (origin !== null) headers.origin = origin;
    if (method === 'POST') headers['content-type'] = 'application/json';
    for (const [key, value] of Object.entries(init.headers ?? {})) {
      if (value === undefined) delete headers[key];
      else headers[key] = value;
    }
    const payload = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
    return new Promise((resolve, reject) => {
      const r = request({ host: '127.0.0.1', port: server.port, path, method, headers }, (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => { text += chunk; });
        res.on('end', () => {
          // Nenhuma resposta, de sucesso ou de erro, mostra pasta do computador, do perfil ou do usuário.
          const seen = normalize(text);
          let json: unknown;
          try { json = JSON.parse(text); } catch { /* resposta que não é JSON */ }
          const leaked = init.legacy ? undefined : forbidden.find((secret) => seen.includes(secret));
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
  const projects = async () => {
    const res = await get('/api/v1/projects');
    return Object.fromEntries((res.json.items as Array<{ id: string; name: string }>).map((item) => [item.name, item.id])) as Record<string, string>;
  };
  const httpTransport = (extra: { token?: string } = {}): Transport => ({
    async send(req) {
      const res = await call(req.method, req.path, { headers: req.headers, raw: req.body, token: extra.token });
      return { status: res.status, headers: Object.fromEntries(Object.entries(res.headers).map(([k, v]) => [k, String(v)])), body: res.text };
    },
  });
  return { server, call, get, post, projects, httpTransport };
}

const startBody = (confirmation: string, key = 'chave-idempotente-0001', revision?: string, requestId = 'req-00000001') => ({
  meta: { requestId, idempotencyKey: key, ...(revision ? { expectedRevision: revision } : {}) },
  confirmation,
});

const TASK_PATH = (project: string, task = 'piloto') => `/api/v1/projects/${project}/work/tasks/${task}`;

describe('API v1: acesso, versão e identidade do ator', () => {
  it('exige a credencial e a origem antes de dizer qualquer coisa sobre o host', async () => {
    const api = await open(makeWorld());
    for (const token of [null, 'token-errado']) {
      const res = await api.get('/api/v1', { token });
      expect(res.status).toBe(401);
      expect(res.json.error).toMatchObject({ code: 'unauthenticated', retryable: false });
      expect(res.text).not.toMatch(/builderdev|projeto|versão/i);
    }
    expect((await api.get('/api/v1/projects', { token: null })).status).toBe(401);
    expect((await api.get('/api/v1', { origin: 'http://evil.example' })).json.error.code).toBe('forbidden');
    expect((await api.get('/api/v1')).status).toBe(200);
    expect((await api.get('/api/v1', { origin: `http://127.0.0.1:${api.server.port}` })).status).toBe(200);
    // Escrever exige a origem do painel; sem ela ou com outra, nada é lido do corpo.
    const body = startBody(ID.confirmation);
    for (const origin of [null, 'http://evil.example', 'null']) {
      const res = await api.post(`${TASK_PATH(ID.project)}/attempts`, body, { origin });
      expect([res.status, res.json?.error?.code]).toEqual([403, 'forbidden']);
    }
    const host = await api.get('/api/v1', { host: 'evil.example' });
    expect(host.status).toBe(403);
  }, 60_000);

  it('negocia a versão: ausente, igual, mais nova no minor, major diferente e malformada', async () => {
    const api = await open(makeWorld());
    const res = await api.get('/api/v1', { headers: { 'x-builderdev-protocol': '1.0', 'x-request-id': 'pedido-de-teste-1' } });
    expect(res.status).toBe(200);
    expect(res.headers['x-builderdev-protocol']).toBe(formatVersion(PROTOCOL));
    expect(res.headers['x-request-id']).toBe('pedido-de-teste-1');
    expect(parse(metaResponse, res.json).ok).toBe(true);
    expectWithinFixture('meta', res.json);
    expect((await api.get('/api/v1')).status).toBe(200);
    expect((await api.get('/api/v1', { headers: { 'x-builderdev-protocol': '1.9' } })).status).toBe(200);
    for (const version of ['2.0', '0.5']) {
      const incompatible = await api.get('/api/v1/projects', { headers: { 'x-builderdev-protocol': version } });
      expect(incompatible.status).toBe(426);
      expect(incompatible.json.error).toMatchObject({ code: 'protocol_incompatible', details: { supported: { major: 1, minMinor: 0, maxMinor: PROTOCOL.minor } } });
    }
    for (const version of ['abc', '1', '1.0.0']) {
      expect((await api.get('/api/v1', { headers: { 'x-builderdev-protocol': version } })).json.error.code).toBe('invalid_request');
    }
    const generated = await api.get('/api/v1', { headers: { 'x-request-id': 'curto' } });
    expect(String(generated.headers['x-request-id'])).not.toBe('curto');
  }, 60_000);

  it('o corpo e os cabeçalhos nunca escolhem o papel: o host resolve o ator', async () => {
    const world = makeWorld();
    const human = await open(world);
    const ids = await human.projects();
    const confirmation = (await human.get(`${TASK_PATH(ids.clone!)}/attempt-preview`)).json.preview.confirmation as string;
    for (const extra of [{ actor: { kind: 'user' } }, { role: 'admin' }, { meta: { ...startBody(confirmation).meta, role: 'approve' } }]) {
      const res = await human.post(`${TASK_PATH(ids.clone!)}/attempts`, { ...startBody(confirmation), ...extra });
      expect(res.status).toBe(400);
      expect(res.json.error.code).toBe('invalid_request');
    }
    expect(world.runner.state.launches).toHaveLength(0);

    const agent = await open(world, { env: { ...process.env, CLAUDECODE: '1' } });
    const spoofed = await agent.get('/api/v1', { headers: { 'x-builderdev-actor': 'user:local', 'x-forwarded-user': 'user:local', 'x-builderdev-role': 'approve' } });
    expect(spoofed.json.actor).toEqual({ kind: 'agent', id: 'agent:local' });
    const refused = await agent.post(`${TASK_PATH(ids.clone!)}/attempts`, startBody(confirmation), { headers: { 'x-builderdev-actor': 'user:local' } });
    expect(refused.status).toBe(403);
    expect(refused.json.error).toMatchObject({ code: 'action_not_allowed', details: { action: 'attempt.start', reason: 'human_only' } });
    expect(refused.json.error.message).toContain('decisão do humano');
    expect(world.runner.state.launches).toHaveLength(0);
  }, 90_000);

  it('um dispositivo só vê o que lhe foi concedido, não descobre o resto e não decide', async () => {
    const world = makeWorld();
    const registry = createIdentityRegistry({ configDir: world.configDir, env: {} });
    const cloneId = registry.resolve(world.clone)!.id;
    const outroId = registry.resolve(world.outro)!.id;
    const actors = {
      'tok-controle': { kind: 'device', id: 'device:controle', grants: { [cloneId]: 'control' } },
      'tok-leitura': { kind: 'device', id: 'device:leitura', grants: { [cloneId]: 'read' } },
      'tok-nada': { kind: 'device', id: 'device:nada' },
    } satisfies Record<string, Actor>;
    const api = await open(world, { credentials: Object.entries(actors).map(([token, actor]) => ({ token, actor })) });
    const as = (token: string) => ({ token });

    const meta = await api.get('/api/v1', as('tok-controle'));
    expect(meta.json.actor).toEqual({ kind: 'device', id: 'device:controle' });

    const list = await api.get('/api/v1/projects', as('tok-controle'));
    expect(list.json.items.map((item: { id: string }) => item.id)).toEqual([cloneId]);
    expect(list.json.items[0].allowedActions).toEqual(['project.read', 'work.read', 'attempt.preview', 'attempt.read', 'task.write', 'project.write']);
    expect((await api.get('/api/v1/projects', as('tok-nada'))).json.items).toEqual([]);

    // Projeto sem concessão e projeto inexistente respondem igual.
    const hidden = await api.get(`/api/v1/projects/${outroId}/work`, as('tok-controle'));
    const absent = await api.get('/api/v1/projects/prj_00000000000000000000000000000000/work', as('tok-controle'));
    expect([hidden.status, absent.status]).toEqual([404, 404]);
    expect(hidden.json.error.message).toBe(absent.json.error.message);
    expect((await api.get(TASK_PATH(outroId), as('tok-controle'))).status).toBe(404);
    expect((await api.get(`${TASK_PATH(outroId)}/attempt-preview`, as('tok-controle'))).status).toBe(404);

    const detail = await api.get(TASK_PATH(cloneId), as('tok-controle'));
    expect(detail.json.work.delegation).toEqual({ eligible: false, blockedBy: 'actor_not_allowed' });
    expect(detail.json.work.allowedActions).not.toContain('attempt.start');

    const reader = await api.get(`${TASK_PATH(cloneId)}/attempt-preview`, as('tok-leitura'));
    expect(reader.status).toBe(200);
    const blocked = await api.post(`${TASK_PATH(cloneId)}/attempts`, startBody(reader.json.preview.confirmation), as('tok-controle'));
    expect(blocked.json.error).toMatchObject({ code: 'action_not_allowed', details: { reason: 'human_only', action: 'attempt.start' } });
    expect((await api.post(`${TASK_PATH(cloneId)}/attempts`, startBody(reader.json.preview.confirmation), as('tok-nada'))).json.error.code).toBe('not_found');
    expect(world.runner.state.launches).toHaveLength(0);

    // A credencial extra vale só na API v1: as rotas anteriores continuam exigindo o token da página.
    const legacy = await api.post('/api/config', {}, as('tok-controle'));
    expect(legacy.status).toBe(403);
    expect((await api.get('/api/projects', { ...as('tok-controle'), legacy: true })).status).toBe(200);
  }, 90_000);

  it('as rotas de escrita do painel recusam um ator com concessões por projeto', async () => {
    const world = makeWorld();
    const ctx = { root: world.root, env: {} as NodeJS.ProcessEnv, configDir: world.configDir };
    const grants = { prj_a1b2c3d4e5f60718293a4b5c6d7e8f90: 'approve' as const };
    const actors: Actor[] = [
      { kind: 'device', id: 'device:x' },
      { kind: 'device', id: 'device:y', grants },
      { kind: 'user', id: 'user:remoto', grants },
    ];
    for (const actor of actors) {
      for (const [path, body] of [
        ['/api/projects/outro/tasks/batch', { ids: ['piloto'], status: 'em-andamento' }],
        ['/api/config', {}],
      ] as const) {
        const res = await writeRoute(path, body, { ...ctx, actor });
        expect(res, `${actor.id} ${path}`).toMatchObject({ status: 403 });
      }
    }
    const agent = await writeRoute('/api/projects/outro/tasks/batch', { ids: ['piloto'], status: 'descartada' }, { ...ctx, env: { CLAUDECODE: '1' } });
    expect(agent).toMatchObject({ status: 403 });
    expect(JSON.stringify(agent?.body)).toContain('decisão do humano');
    expect(readFileSync(join(world.outro, '.dev', 'tasks', 'piloto.md'), 'utf8')).toContain('status: pronto');
  }, 60_000);
});

describe('API v1: leitura, paginação e projetos homônimos', () => {
  it('lista projetos e trabalho com cursor estável, e recusa cursor adulterado ou de outra lista', async () => {
    const api = await open(makeWorld());
    const first = await api.get('/api/v1/projects?limit=1');
    expect(first.status).toBe(200);
    expect(first.json.items).toHaveLength(1);
    expect(first.json.nextCursor).toEqual(expect.any(String));
    const second = await api.get(`/api/v1/projects?limit=1&cursor=${first.json.nextCursor}`);
    expect(second.json.items).toHaveLength(1);
    expect(second.json.nextCursor).toBeNull();
    const all = (await api.get('/api/v1/projects')).json.items as Array<{ id: string; name: string; kind: string }>;
    expect(all.map((item) => item.name)).toEqual(['clone', 'outro']);
    expect([first.json.items[0].id, second.json.items[0].id]).toEqual(all.map((item) => item.id));
    expect(new Set(all.map((item) => item.id)).size).toBe(2);
    expect(all.every((item) => item.kind === 'builderdev')).toBe(true);
    expect(all.some((item) => item.name === 'lixo')).toBe(false);

    const ids = await api.projects();
    const path = `/api/v1/projects/${ids.clone}/work`;
    const unpaged = (await api.get(path)).json.items as Array<{ ref: unknown }>;
    expect(unpaged).toHaveLength(4);
    const collected: unknown[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page: Res = await api.get(`${path}?limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      collected.push(...page.json.items.map((item: { ref: unknown }) => item.ref));
      cursor = page.json.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(2);
    expect(collected).toEqual(unpaged.map((item) => item.ref));
    expect((await api.get(`${path}?kind=task`)).json.items).toHaveLength(2);
    expect((await api.get(`${path}?kind=phase`)).json.items.map((item: { ref: { planId: string } }) => item.ref.planId)).toEqual(['p1', 'p1']);

    for (const query of ['limit=0', 'limit=101', 'limit=abc', 'limit=-1', 'cursor=!!', 'cursor=AAAA', `cursor=${first.json.nextCursor}`, 'kind=outra']) {
      const res = await api.get(`${path}?${query}`);
      expect([query, res.status, res.json.error.code]).toEqual([query, 400, 'invalid_request']);
    }
    expect((await api.get(`/api/v1/projects?cursor=${first.json.nextCursor}x`)).status).toBe(400);
  }, 60_000);

  it('separa tarefas de mesmo nome em projetos diferentes e trata o id do projeto como opaco', async () => {
    const api = await open(makeWorld());
    const ids = await api.projects();
    const a = (await api.get(TASK_PATH(ids.clone!, 'mesma-tarefa'))).json.work;
    const b = (await api.get(TASK_PATH(ids.outro!, 'mesma-tarefa'))).json.work;
    expect(a.body).toBe('Corpo da tarefa do clone.');
    expect(b.body).toBe('Corpo diferente no outro projeto.');
    expect(a.revision).not.toBe(b.revision);
    expect(a.ref).toEqual(b.ref);
    expect(ids.clone).not.toBe(ids.outro);
    for (const id of ['clone', 'outro', '..', '%2e%2e', 'prj_0', encodeURIComponent('prj_a/b'), 'prj_00000000000000000000000000000000']) {
      const res = await api.get(`/api/v1/projects/${id}/work`);
      expect([id, res.status, res.json.error.code]).toEqual([id, 404, 'not_found']);
    }
    expect((await api.get(TASK_PATH(ids.clone!, 'tarefa-que-nao-existe'))).json.error.code).toBe('not_found');
    expect((await api.get(TASK_PATH(ids.clone!, encodeURIComponent('Nome Inválido')))).json.error.code).toBe('not_found');
    expect((await api.get(TASK_PATH(ids.clone!, '..%2f..%2fetc'))).status).toBe(404);
    const phase = await api.get(`/api/v1/projects/${ids.clone}/work/phases/p1/f2`);
    expect(phase.json.work).toMatchObject({ ref: { kind: 'phase', planId: 'p1', phaseId: 'f2' }, needs: ['f1'], delegation: { eligible: false, blockedBy: 'unsupported_work' } });
    expect((await api.get(`/api/v1/projects/${ids.clone}/work/phases/p1/f9`)).status).toBe(404);
    expect((await api.get(`/api/v1/projects/${ids.clone}/work/phases/p9/f1`)).status).toBe(404);
  }, 60_000);

  it('um projeto movido ou copiado mantém o id certo e o nome nunca identifica', async () => {
    const world = makeWorld();
    const api = await open(world);
    const before = await api.projects();
    await api.server.close();
    servers.splice(servers.indexOf(api.server), 1);
    renameSync(world.outro, join(world.root, 'renomeado'));
    cpSync(join(world.root, 'clone'), join(world.root, 'copia'), { recursive: true });
    // O painel serve a última varredura enquanto revalida; o teste começa de uma varredura nova.
    rmSync(join(world.configDir, 'last-scan-v1.json'), { force: true });
    const next = await open(world);
    const after = await next.projects();
    expect(after.renomeado).toBe(before.outro);
    expect(after.clone).toBe(before.clone);
    expect(after.copia).toBeDefined();
    expect(after.copia).not.toBe(before.clone);
    expect(Object.keys(after).sort()).toEqual(['clone', 'copia', 'renomeado']);
    expect((await next.get(TASK_PATH(before.outro!, 'mesma-tarefa'))).json.work.body).toBe('Corpo diferente no outro projeto.');
  }, 90_000);

  it('mantém as rotas anteriores do painel e rejeita métodos e corpos fora do contrato', async () => {
    const api = await open(makeWorld());
    const ids = await api.projects();
    const legacy = await api.get('/api/projects', { legacy: true });
    expect(legacy.status).toBe(200);
    expect(JSON.stringify(legacy.json)).toContain('clone');
    expect((await api.call('DELETE', '/api/v1/projects')).status).toBe(405);
    expect((await api.call('DELETE', '/api/v1/projects')).headers.allow).toBe('GET');
    expect((await api.get('/api/v1/nada')).json.error.code).toBe('not_found');
    expect((await api.get('/api/v1/')).status).toBe(200);
    const attempts = `${TASK_PATH(ids.clone!)}/attempts`;
    expect((await api.call('GET', attempts)).status).toBe(405);
    expect((await api.post(attempts, startBody(ID.confirmation), { headers: { 'content-type': 'text/plain' } })).json.error.code).toBe('invalid_request');
    expect((await api.call('POST', attempts, { raw: '{ não é json' })).json.error.code).toBe('invalid_request');
    const big = await api.call('POST', attempts, { raw: JSON.stringify({ ...startBody(ID.confirmation), enchimento: 'x'.repeat(9000) }) });
    expect([big.status, big.json.error.code]).toEqual([413, 'payload_too_large']);
  }, 60_000);
});

describe('API v1: tentativas, revisão e idempotência', () => {
  it('mostra a prévia, recusa o que mudou e inicia uma única vez, repetindo a mesma resposta', async () => {
    const world = makeWorld();
    const api = await open(world);
    const ids = await api.projects();
    const base = TASK_PATH(ids.clone!);

    const detail = await api.get(base);
    expect(detail.json.work).toMatchObject({ delegation: { eligible: true }, attempt: null });
    expect(detail.json.work.allowedActions).toContain('attempt.start');
    const preview = await api.get(`${base}/attempt-preview`);
    expect(preview.status).toBe(200);
    const shown = preview.json.preview;
    expect(shown.context.text).toContain('$(echo erro)');
    expect(shown.context.bytes).toBe(Buffer.byteLength(shown.context.text));
    expect(shown.revision).toBe(detail.json.work.revision);
    expect(shown.baseCommit).toBe(git(world.clone, 'rev-parse', 'HEAD').trim());
    expect((await api.get(`${base}/attempt-preview`)).json.preview.confirmation).toBe(shown.confirmation);
    expect(world.runner.state.launches).toHaveLength(0);

    // Projeto sem perfil de piloto e tarefa de outro responsável não oferecem tentativa.
    const noProfile = await api.get(`${TASK_PATH(ids.outro!)}/attempt-preview`);
    expect(noProfile.json.error).toMatchObject({ code: 'precondition_failed', details: { reason: 'harness_disabled' } });
    expect((await api.get(TASK_PATH(ids.outro!))).json.work.delegation).toEqual({ eligible: false, blockedBy: 'harness_disabled' });
    expect((await api.get(`${TASK_PATH(ids.clone!, 'mesma-tarefa')}/attempt-preview`)).json.error.code).toBe('precondition_failed');

    const attempts = `${base}/attempts`;
    const wrong = await api.post(attempts, startBody('0'.repeat(64), 'chave-idempotente-0001', shown.revision));
    expect(wrong.json.error).toMatchObject({ code: 'conflict', details: { reason: 'preview_changed' } });
    const stale = await api.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0002', 'f'.repeat(32), 'req-00000002'));
    expect(stale.status).toBe(409);
    expect(stale.headers['x-request-id']).toBe('req-00000002');
    expect(stale.json.error).toMatchObject({
      code: 'stale_revision', retryable: false, requestId: 'req-00000002',
      details: { expectedRevision: 'f'.repeat(32), currentRevision: shown.revision },
    });
    expectWithinFixture('error-stale-revision', stale.json);
    expect(world.runner.state.launches).toHaveLength(0);

    const started = await api.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0003', shown.revision, 'req-00000003'));
    expect(started.status).toBe(201);
    expect(started.headers[REPLAYED_HEADER]).toBeUndefined();
    expect(started.json.attempt).toMatchObject({ state: 'iniciando', work: { kind: 'task', taskId: 'piloto' } });
    expect(started.json.attempt.session.ref).toMatch(/^ses_[a-f0-9]{32}$/);
    expect(world.runner.state.launches).toHaveLength(1);
    expect(world.runner.state.launches[0]!.context).toBe(shown.context.text);

    // A mesma intenção repetida devolve o mesmo resultado sem novo envio.
    const again = await api.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0003', shown.revision, 'req-00000099'));
    expect(again.status).toBe(201);
    expect(again.headers[REPLAYED_HEADER]).toBe('true');
    expect(again.json).toEqual(started.json);
    expect(world.runner.state.launches).toHaveLength(1);
    // A mesma chave com outro conteúdo é erro; outra chave depois de iniciada é recusada, não repete o envio.
    const mismatch = await api.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0003'));
    expect(mismatch.json.error.code).toBe('idempotency_mismatch');
    const other = await api.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0004', shown.revision));
    expect(other.json.error.code).toBe('precondition_failed');
    expect(world.runner.state.launches).toHaveLength(1);

    const attemptId = started.json.attempt.id as string;
    const status = await api.get(`${attempts}/${attemptId}`);
    expect(status.json.attempt).toMatchObject({ id: attemptId, state: 'encerrada', session: started.json.attempt.session });
    expect(status.json.attempt.result.text).toContain('<local>');
    expect(status.json.attempt.result.text).not.toContain(BEL);
    expect((await api.get(`${attempts}/3b9a1c2e-4d5f-4a6b-8c7d-9e0f1a2b3c4d`)).json.error.code).toBe('not_found');
    expect((await api.get(`${attempts}/nao-e-um-id`)).json.error.code).toBe('not_found');
    const after = await api.get(base);
    expect(after.json.work.attempt).toEqual({ id: attemptId, linked: true });
    expect(after.json.work.delegation).toEqual({ eligible: false, blockedBy: 'attempt_exists' });

    // Toda resposta está dentro do que a fixture 1.0 já descrevia: nenhum campo novo apareceu sem nova versão.
    expectWithinFixture('projects-page', (await api.get('/api/v1/projects')).json);
    expectWithinFixture('work-page', (await api.get(`/api/v1/projects/${ids.clone}/work`)).json);
    expectWithinFixture('work-task', after.json);
    expectWithinFixture('work-phase', (await api.get(`/api/v1/projects/${ids.clone}/work/phases/p1/f2`)).json);
    expectWithinFixture('attempt-preview', preview.json);
    expectWithinFixture('attempt-start', started.json);
    expectWithinFixture('attempt-status', status.json);
    const agent = await open(world, { env: { ...process.env, CLAUDECODE: '1' } });
    const refused = await agent.post(attempts, startBody(shown.confirmation, 'chave-idempotente-0005'));
    expectWithinFixture('error-action-not-allowed', refused.json);
  }, 120_000);

  it('duas confirmações com a mesma chave enviam uma vez; com chaves diferentes, só uma vence', async () => {
    const world = makeWorld();
    world.runner.state.delay = 120;
    const api = await open(world);
    const ids = await api.projects();
    const attempts = `${TASK_PATH(ids.clone!)}/attempts`;
    const { confirmation, revision } = (await api.get(`${TASK_PATH(ids.clone!)}/attempt-preview`)).json.preview;
    const same = await Promise.all([1, 2, 3].map((n) => api.post(attempts, startBody(confirmation, 'chave-concorrente-1', revision, `req-0000000${n}`))));
    expect(same.map((res) => res.status)).toEqual([201, 201, 201]);
    expect(same.filter((res) => res.headers[REPLAYED_HEADER] === 'true')).toHaveLength(2);
    expect(new Set(same.map((res) => res.json.attempt.id)).size).toBe(1);
    expect(world.runner.state.launches).toHaveLength(1);

    const second = makeWorld();
    second.runner.state.delay = 120;
    const other = await open(second);
    const secondIds = await other.projects();
    const secondAttempts = `${TASK_PATH(secondIds.clone!)}/attempts`;
    const preview = (await other.get(`${TASK_PATH(secondIds.clone!)}/attempt-preview`)).json.preview;
    const rivals = await Promise.all(['chave-rival-0000001', 'chave-rival-0000002'].map((key, n) =>
      other.post(secondAttempts, startBody(preview.confirmation, key, preview.revision, `req-1000000${n}`))));
    expect(rivals.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(second.runner.state.launches).toHaveLength(1);
  }, 120_000);

  it('um envio sem confirmação do executor vira tentativa indeterminada, que nunca é reenviada', async () => {
    const world = makeWorld();
    const api = await open(world);
    const ids = await api.projects();
    const base = TASK_PATH(ids.clone!);
    const { confirmation, revision } = (await api.get(`${base}/attempt-preview`)).json.preview;
    world.runner.state.fail = true;
    const lost = await api.post(`${base}/attempts`, startBody(confirmation, 'chave-indeterminada-1', revision));
    expect(lost.status).toBe(409);
    expect(lost.json.error).toMatchObject({ code: 'attempt_indeterminate', retryable: false, details: { attemptId: expect.stringMatching(/^[a-f0-9-]{36}$/) } });
    const attemptId = lost.json.error.details.attemptId as string;
    world.runner.state.fail = false;

    const replay = await api.post(`${base}/attempts`, startBody(confirmation, 'chave-indeterminada-1', revision));
    expect(replay.json.error).toMatchObject({ code: 'attempt_indeterminate', details: { attemptId } });
    expect(replay.headers[REPLAYED_HEADER]).toBe('true');
    const again = await api.post(`${base}/attempts`, startBody(confirmation, 'chave-indeterminada-2', revision));
    expect(again.json.error.code).toBe('precondition_failed');
    expect(world.runner.state.launches).toHaveLength(0);

    const status = await api.get(`${base}/attempts/${attemptId}`);
    expect(status.json.attempt).toMatchObject({ id: attemptId, state: 'indeterminada', session: null });
    expect(status.json.attempt.notice).toContain('Reconcilie');
    expect((await api.get(base)).json.work.attempt).toEqual({ id: attemptId, linked: false });
  }, 90_000);

  it('limpa caracteres de controle de arquivos antes de entregá-los ao cliente', async () => {
    const world = makeWorld();
    const api = await open(world);
    const ids = await api.projects();
    const file = join(world.clone, '.dev', 'tasks', 'mesma-tarefa.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('Tarefa do clone', `Tarefa${BEL} do clone`));
    const res = await api.get(TASK_PATH(ids.clone!, 'mesma-tarefa'));
    expect(res.status).toBe(200);
    expect(res.json.work.title).toBe('Tarefa do clone');
    expect(res.text).not.toContain(BEL);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------------
// Cliente sobre o servidor real
// ---------------------------------------------------------------------------------------------------------------

describe('cliente portátil sobre HTTP local', () => {
  it('lê projetos e trabalho, inicia uma tentativa e entende os erros do host', async () => {
    const world = makeWorld();
    const api = await open(world);
    const client = createClient({ transport: api.httpTransport() });
    const meta = await client.meta();
    expect(meta.host.id).toMatch(/^hst_/);
    await client.requires('attempts.start');

    const projects: Array<{ id: string; name: string }> = [];
    for await (const project of client.pages((cursor) => client.listProjects({ limit: 1, cursor }))) projects.push(project);
    expect(projects.map((project) => project.name)).toEqual(['clone', 'outro']);
    const clone = projects[0]!.id;

    const work = [];
    for await (const item of client.pages((cursor) => client.listWork(clone, { limit: 2, cursor }))) work.push(item);
    expect(work).toHaveLength(4);
    const task = await client.getWork(clone, { kind: 'task', taskId: 'piloto' });
    expect(task.delegation.eligible).toBe(true);
    const preview = await client.previewAttempt(clone, 'piloto');

    const key = client.newKey();
    const first = await client.startAttempt(clone, 'piloto', { confirmation: preview.confirmation, idempotencyKey: key, expectedRevision: preview.revision });
    const second = await client.startAttempt(clone, 'piloto', { confirmation: preview.confirmation, idempotencyKey: key, expectedRevision: preview.revision });
    expect([first.replayed, second.replayed]).toEqual([false, true]);
    expect(second.attempt).toEqual(first.attempt);
    expect(world.runner.state.launches).toHaveLength(1);
    const observed = await client.getAttempt(clone, 'piloto', first.attempt.id);
    expect(observed.state).toBe('encerrada');

    const missing = await client.getWork('prj_00000000000000000000000000000000', { kind: 'task', taskId: 'piloto' }).catch((e: unknown) => e);
    expect(missing).toMatchObject({ name: 'ApiError', code: 'not_found', status: 404 });
    const stale = await client.startAttempt(clone, 'piloto', { confirmation: preview.confirmation, idempotencyKey: client.newKey(), expectedRevision: 'f'.repeat(32) }).catch((e: unknown) => e);
    expect(stale).toMatchObject({ name: 'ApiError', code: 'stale_revision', details: { currentRevision: preview.revision } });
  }, 120_000);

  it('um cliente de outro major recebe a recusa do host, e uma credencial inválida não vaza nada', async () => {
    const api = await open(makeWorld());
    const old = createClient({ transport: api.httpTransport(), protocol: { major: 2, minor: 0 } });
    await expect(old.meta()).rejects.toMatchObject({ name: 'ClientError', code: 'incompatible_host' });
    const raw = await api.get('/api/v1', { headers: { 'x-builderdev-protocol': '2.0' } });
    expect([raw.status, raw.json.error.code]).toEqual([426, 'protocol_incompatible']);
    const denied = createClient({ transport: api.httpTransport({ token: 'invalido' }) });
    await expect(denied.listProjects()).rejects.toMatchObject({ name: 'ApiError', code: 'unauthenticated' });
    const tampered: Transport = {
      async send(req) {
        const res = await api.httpTransport().send(req);
        return { ...res, body: res.body.replace('"items"', '"itens"') };
      },
    };
    await expect(createClient({ transport: tampered }).listProjects()).rejects.toBeInstanceOf(ClientError);
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------------
// Mesma regra pela CLI e pelo HTTP local
// ---------------------------------------------------------------------------------------------------------------

describe('CLI e HTTP local aplicam a mesma política', () => {
  function runCli(script: string, cwd: string, configDir: string, args: string[], extra: NodeJS.ProcessEnv = {}) {
    const env: NodeJS.ProcessEnv = { ...process.env, BUILDERDEV_CONFIG_DIR: configDir };
    for (const name of AGENT_ENV) delete env[name];
    Object.assign(env, extra);
    const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env, timeout: 60_000 });
    return { status: result.status, out: `${result.stdout}${result.stderr}`, stdout: result.stdout };
  }

  const fingerprint = (res: Res) => `${res.json.work.title}|${res.json.work.body}|${res.json.work.revision}`;

  it('lista as mesmas tarefas em cada projeto, inclusive o de tarefas homônimas', async () => {
    const world = makeWorld();
    const cli = buildCli(join(world.base, 'cli'));
    const api = await open(world);
    const ids = await api.projects();
    type Row = { id: string; title: string; status: string; owner: string };
    const sorted = (rows: Row[]) => rows.map(({ id, title, status, owner }) => ({ id, title, status, owner })).sort((x, y) => x.id.localeCompare(y.id));
    for (const [name, cwd] of [['clone', world.clone], ['outro', world.outro]] as const) {
      const viaCli = JSON.parse(runCli(cli.script, cwd, world.configDir, ['task', 'list', '--json']).stdout) as Row[];
      const items = (await api.get(`/api/v1/projects/${ids[name]}/work?kind=task&limit=100`)).json.items as Array<{ ref: { taskId: string }; title: string; status: string; owner: string }>;
      const viaHttp = items.map((item) => ({ id: item.ref.taskId, title: item.title, status: item.status, owner: item.owner }));
      expect(sorted(viaHttp)).toEqual(sorted(viaCli));
    }
    expect(fingerprint(await api.get(TASK_PATH(ids.clone!, 'mesma-tarefa')))).not.toBe(fingerprint(await api.get(TASK_PATH(ids.outro!, 'mesma-tarefa'))));
  }, 120_000);

  it('a prévia da CLI mostra o mesmo contexto e o mesmo commit que a API envia', async () => {
    const world = makeWorld();
    const cli = buildCli(join(world.base, 'cli'));
    const api = await open(world);
    const ids = await api.projects();
    const { context, baseCommit } = (await api.get(`${TASK_PATH(ids.clone!)}/attempt-preview`)).json.preview;
    const human = runCli(cli.script, world.clone, world.configDir, ['pilot', 'start', 'piloto']);
    expect(human.status).toBe(0);
    expect(human.out).toContain(baseCommit);
    for (const line of (context.text as string).split('\n').filter(Boolean)) expect(human.out).toContain(line);
    // Consultar a prévia é leitura: o agente pode, e a API também.
    const agent = runCli(cli.script, world.clone, world.configDir, ['pilot', 'start', 'piloto'], { CLAUDECODE: '1' });
    expect(agent.status).toBe(0);
    const agentApi = await open(world, { env: { ...process.env, CLAUDECODE: '1' } });
    expect((await agentApi.get(`${TASK_PATH(ids.clone!)}/attempt-preview`)).status).toBe(200);
  }, 120_000);

  it('decisões são do humano: a sessão de agente é recusada na CLI, no painel e na API v1', async () => {
    const world = makeWorld();
    const cli = buildCli(join(world.base, 'cli'));
    const human = await open(world);
    const agent = await open(world, { env: { ...process.env, CLAUDECODE: '1' } });
    const ids = await human.projects();
    const { confirmation, revision } = (await human.get(`${TASK_PATH(ids.clone!)}/attempt-preview`)).json.preview;
    const taskFile = join(world.outro, '.dev', 'tasks', 'mesma-tarefa.md');
    const before = readFileSync(taskFile, 'utf8');

    // CLI
    const moved = runCli(cli.script, world.outro, world.configDir, ['task', 'move', 'mesma-tarefa', '--status', 'descartada'], { CLAUDECODE: '1' });
    expect(moved.status).toBe(1);
    expect(moved.out).toContain('decisão do humano');
    const started = runCli(cli.script, world.clone, world.configDir, ['pilot', 'start', 'piloto', '--confirm'], { CLAUDECODE: '1' });
    expect(started.status).toBe(1);
    expect(started.out).toContain('decisão do humano');
    // Sem terminal interativo nem a pessoa consegue enviar pela CLI: a confirmação é humana e presente.
    const noTty = runCli(cli.script, world.clone, world.configDir, ['pilot', 'start', 'piloto', '--confirm']);
    expect(noTty.status).not.toBe(0);
    expect(noTty.out).toContain('terminal interativo');

    // Painel (rota anterior) e API v1
    const batch = { ids: ['mesma-tarefa'], status: 'descartada' };
    const refusedPanel = await agent.post('/api/projects/outro/tasks/batch', batch, { legacy: true });
    expect(refusedPanel.status).toBe(403);
    expect(refusedPanel.text).toContain('decisão do humano');
    const refusedApi = await agent.post(`${TASK_PATH(ids.clone!)}/attempts`, startBody(confirmation, 'chave-paridade-00001', revision));
    expect(refusedApi.status).toBe(403);
    expect(refusedApi.json.error.message).toContain('decisão do humano');
    expect(world.runner.state.launches).toHaveLength(0);
    expect(readFileSync(taskFile, 'utf8')).toBe(before);

    // O mesmo pedido da pessoa passa em ambos os canais.
    expect((await human.post('/api/projects/outro/tasks/batch', { ids: ['piloto'], status: 'descartada' }, { legacy: true })).status).toBe(200);
    const done = runCli(cli.script, world.outro, world.configDir, ['task', 'move', 'mesma-tarefa', '--status', 'descartada']);
    expect(done.status).toBe(0);
    expect(readFileSync(taskFile, 'utf8')).not.toBe(before);
    const accepted = await human.post(`${TASK_PATH(ids.clone!)}/attempts`, startBody(confirmation, 'chave-paridade-00002', revision));
    expect(accepted.status).toBe(201);
    expect(world.runner.state.launches).toHaveLength(1);
  }, 180_000);
});
