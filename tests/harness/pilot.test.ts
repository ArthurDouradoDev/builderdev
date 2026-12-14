import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { git } from '../../src/git/log';
import { createPilot } from '../../src/harness/pilot';
import { createT3Runner, T3_VERSION } from '../../src/harness/runners/t3';
import { AGENT_ENV } from '../../src/plan/approve';
import { createTask, findTask, reviewTask } from '../../src/tasks/store';

const slug = 'piloto';
const threadId = 'mcp:thread-1';
const runId = 'run:thread:mcp%3Athread-1:ordinal:1';
const sandboxes: string[] = [];
const fixtureProgram = String.raw`
const fs = require('node:fs');
const [journal, mode, ...args] = process.argv.slice(2);
const titleOf = (args) => args[args.indexOf('--title') + 1];
const say = (value) => console.log(JSON.stringify(value));
const launch = { threadId: '${threadId}', projectId: 'project-1', runId: '${runId}' };
if (args[0] === '--version') return console.log('t3 v${T3_VERSION}');
if (args[0] !== 'thread' || !args.includes('--json') || !args.includes('--base-dir')) process.exit(1);
if (args[1] === 'start') {
  if (args[2] !== launch.projectId || args[3] !== '-' || args.includes('--wait') ||
      args[args.indexOf('--provider') + 1] !== 'codex' || args[args.indexOf('--model') + 1] !== 'modelo-teste' ||
      process.env.BUILDERDEV_FIXTURE_SECRET) process.exit(1);
  const context = fs.readFileSync(0, 'utf8');
  fs.appendFileSync(journal, JSON.stringify({ context, title: titleOf(args) }) + '\n');
  if (mode === 'timeout') return setTimeout(() => say(launch), 60_000);
  if (mode === 'invalid') return console.log('{malformed');
  return say(launch);
}
const accepted = fs.existsSync(journal)
  ? fs.readFileSync(journal, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
  : [];
if (args[1] === 'list') return say(accepted.map(({ title }) => ({ ...launch, title })));
if (args[1] === 'show' && accepted.length === 1 && args[2] === launch.threadId) {
  const { title, context } = accepted[0];
  const status = mode === 'question' ? 'running' : mode === 'failure' ? 'failed' : 'completed';
  return say({
    thread: {
      ...launch, title, status, latestRunId: launch.runId, runCount: 1,
      pendingRequestCount: mode === 'question' ? 1 : 0,
      worktreePath: null, providerInstanceId: 'codex', model: 'modelo-teste',
    },
    messages: [
      { role: 'user', runId: launch.runId, text: context },
      { role: 'assistant', runId: launch.runId, text: 'Arquivo criado e conferido.' },
    ],
    error: mode === 'failure' ? 'Falha do provedor' : null,
  });
}
process.exit(1);
`;

function fixture(mode = 'success', options: { absent?: boolean; idea?: boolean; spacedExe?: boolean } = {}) {
  for (const name of AGENT_ENV) vi.stubEnv(name, undefined);
  vi.stubEnv('BUILDERDEV_FIXTURE_SECRET', 'never forward this');
  const sandbox = mkdtempSync(join(tmpdir(), 'builderdev piloto '));
  sandboxes.push(sandbox);
  const source = join(sandbox, 'origem');
  const clone = join(sandbox, 'clone teste');
  const configDir = join(sandbox, 'perfil builder');
  const baseDir = join(sandbox, 'perfil t3');
  const runtimeDir = join(baseDir, 'userdata');
  mkdirSync(source);
  mkdirSync(join(source, '.dev'));
  mkdirSync(configDir);
  mkdirSync(runtimeDir, { recursive: true });
  git(['init', '-q'], source);
  createTask(source, {
    id: slug, title: 'Criar “olá”', owner: 'agente', status: options.idea ? 'ideia' : 'pronto',
    body: 'Crie um arquivo ola.txt. O literal $(echo erro) faz parte do enunciado.',
  });
  git(['add', '.'], source);
  git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=.git/hooks',
    'commit', '-qm', 'Tarefa de teste'], source);
  // Cópia independente dos objetos e arquivos, sem chamar upload-pack ou usar hardlinks.
  git(['config', '--local', 'remote.origin.url', source], source);
  cpSync(source, clone, { recursive: true });
  const runtime = join(runtimeDir, 'server-runtime.json');
  const sessionLog = join(baseDir, 'fixture.jsonl');
  const program = join(baseDir, 'fake T3 CLI.cjs');
  writeFileSync(program, fixtureProgram);
  let executable = process.execPath;
  if (options.absent) executable = join(sandbox, 'ausente.exe');
  if (options.spacedExe) {
    executable = join(sandbox, process.platform === 'win32' ? 't3 piloto.exe' : 't3 piloto');
    copyFileSync(process.execPath, executable);
  }
  const runtimeState = {
    version: 1, serverVersion: T3_VERSION, host: '127.0.0.1', origin: 'http://127.0.0.1:39870', port: 39870,
  };
  writeFileSync(runtime, JSON.stringify(runtimeState));
  writeFileSync(join(configDir, 'harness-pilot.json'), JSON.stringify({
    enabled: true, project: clone, executable, t3BaseDir: baseDir, projectId: 'project-1',
    provider: 'codex', model: 'modelo-teste',
  }));
  const open = () => createPilot(slug, {
    cwd: clone, configDir,
    runner: (profile) => createT3Runner({ ...profile, timeoutMs: mode === 'timeout' ? 3_000 : 10_000 },
      ((file: string, args: string[], spawnOptions: Parameters<typeof spawn>[2]) =>
        spawn(file, [program, sessionLog, mode, ...args], spawnOptions)) as typeof spawn),
  });
  const count = () => existsSync(sessionLog) ? readFileSync(sessionLog, 'utf8').trim().split('\n').length : 0;
  const current = () => findTask(clone, slug);
  return { open, count, current, clone, configDir, runtime, runtimeState };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  // O Windows pode manter o executável recém-encerrado ocupado por alguns segundos.
  await Promise.all(sandboxes.splice(0).map((path) =>
    rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })));
}, 30_000);

describe('piloto T3 com Git e executável simulados por perfil descartável', () => {
  it('mostra a prévia, usa um executável com espaços, cria uma sessão e exige entrega e aceite explícitos', async () => {
    const { open, count, current, clone } = fixture('success', { spacedExe: true });
    const pilot = open();
    const preview = pilot.preview();
    expect(preview.context).toContain('$(echo erro)');
    expect(count()).toBe(0);
    const started = await pilot.start(preview);
    expect(started.session).toEqual({ threadId, runId });
    expect(await open().status()).toMatchObject({ state: 'encerrada', result: 'Arquivo criado e conferido.' });
    expect(() => open().preview()).toThrow('Já há uma tentativa');
    expect(current().status).toBe('pronto');
    writeFileSync(join(clone, 'ola.txt'), 'Olá\n');
    const delivered = await open().deliver('Criou ola.txt', 'Get-Content ola.txt retornou Olá');
    expect(delivered).toMatchObject({ status: 'aguardando-validacao' });
    expect(delivered.body).toContain('Criou ola.txt');
    expect(delivered.body).toContain('Get-Content ola.txt retornou Olá');
    expect((await open().deliver('Criou ola.txt', 'Get-Content ola.txt retornou Olá')).body).toBe(delivered.body);
    expect(count()).toBe(1);
    expect(git(['log', '-1', '--format=%B'], clone)).not.toContain('Plan-Approve');
  }, 60_000);

  it('recusa binário ausente antes de reservar a tentativa', async () => {
    const { open, count } = fixture('success', { absent: true });
    const pilot = open();
    await expect(pilot.start(pilot.preview())).rejects.toThrow('Executável nativo do T3 ausente');
    await expect(open().status()).rejects.toThrow('Nenhuma tentativa');
    expect(count()).toBe(0);
  }, 20_000);

  it('bloqueia ideia, clone sujo e perfil que perdeu o opt-in', () => {
    expect(() => fixture('success', { idea: true }).open().preview()).toThrow('tarefa leve de agente');
    const { open, clone, configDir } = fixture();
    writeFileSync(join(clone, 'alterado.txt'), 'conteúdo fora da tarefa');
    expect(() => open().preview()).toThrow('clone limpo');
    writeFileSync(join(configDir, 'harness-pilot.json'), '{}');
    expect(() => open()).toThrow('Habilite');
  }, 30_000);

  it.each(['timeout', 'invalid'])('reconcilia uma única sessão quando o aceite fica ambíguo (%s)', async (mode) => {
    const { open, count, current } = fixture(mode);
    const pilot = open();
    await expect(pilot.start(pilot.preview())).rejects.toThrow('Envio indeterminado');
    expect(await open().status()).toMatchObject({ state: 'indeterminada' });
    expect(() => open().preview()).toThrow('Já há uma tentativa');
    expect((await open().reconcile()).session).toEqual({ threadId, runId });
    expect(await open().status()).toMatchObject({ state: 'encerrada' });
    expect(count()).toBe(1);
    expect(current().status).toBe('pronto');
  }, 30_000);

  it('reserva uma única tentativa para duas confirmações concorrentes', async () => {
    const { open, count } = fixture();
    const first = open();
    const second = open();
    const results = await Promise.allSettled([first.start(first.preview()), second.start(second.preview())]);
    expect(results.map((entry) => entry.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(count()).toBe(1);
  }, 30_000);

  it.each([['question', 'aguardando-entrada'], ['failure', 'falha']])(
    'mostra %s sem aceitar uma entrega',
    async (mode, state) => {
      const { open, current } = fixture(mode);
      const pilot = open();
      await pilot.start(pilot.preview());
      expect(await open().status()).toMatchObject({ state });
      await expect(open().deliver('Resumo', 'Evidência')).rejects.toThrow('sessão encerrada');
      expect(current().status).toBe('pronto');
    },
    30_000,
  );

  it('recusa registrar entrega e concluir tarefa em ambiente de agente', async () => {
    const { open, clone, current } = fixture();
    const pilot = open();
    await pilot.start(pilot.preview());
    vi.stubEnv('CODEX_THREAD_ID', 'agente-teste');
    await expect(open().deliver('Resumo', 'Evidência')).rejects.toThrow('decisão do humano');
    expect(current().status).toBe('pronto');
    vi.stubEnv('CODEX_THREAD_ID', undefined);
    await open().deliver('Resumo', 'Evidência');
    vi.stubEnv('CODEX_THREAD_ID', 'agente-teste');
    expect(() => reviewTask(clone, slug, { action: 'approve' })).toThrow('decisão do humano');
    expect(current().status).toBe('aguardando-validacao');
  }, 30_000);

  it('bloqueia servidor com escuta incompatível antes de lançar', async () => {
    const { open, count, runtime, runtimeState } = fixture();
    writeFileSync(runtime, JSON.stringify({ ...runtimeState, host: '0.0.0.0' }));
    const pilot = open();
    await expect(pilot.start(pilot.preview())).rejects.toThrow('host explícito');
    expect(count()).toBe(0);
  }, 20_000);
});
