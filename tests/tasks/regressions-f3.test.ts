import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type DashboardServer, startServer } from '../../src/dashboard/server';
import { guardHook } from '../../src/hooks/guard';
import { init } from '../../src/init';
import { AGENT_ENV } from '../../src/plan/approve';
import { readProjectMeta, writeProjectMeta } from '../../src/project-meta';
import { SYNC_FILE } from '../../src/sync';
import {
  TASKS_DIR,
  TaskValidationError,
  applyTaskPatch,
} from '../../src/tasks/schema';
import {
  batchUpdateTasks,
  createTask,
  findTask,
  moveTask,
  promoteTask,
  reviewTask,
  updateTask,
} from '../../src/tasks/store';
import { buildCli, type BuiltCli } from '../helpers/cli';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');

const HUMAN = {} as NodeJS.ProcessEnv;
const NOW = new Date('2026-12-03T18:00:00.000Z');

function cleanEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !(AGENT_ENV as readonly string[]).includes(k)) env[k] = v;
  }
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...extra };
}

function sendHttp(
  port: number,
  token: string,
  path: string,
  {
    method = 'GET',
    body,
  }: { method?: string; body?: unknown } = {},
): Promise<{ status: number; body: string }> {
  const headers: Record<string, string> = { host: `127.0.0.1:${port}` };
  if (method === 'POST') {
    headers['content-type'] = 'application/json';
    headers.origin = `http://127.0.0.1:${port}`;
    headers['x-builderdev-token'] = token;
  }
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode!, body: data }));
    });
    r.on('error', reject);
    r.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

describe('f3 regressões · schema/store (.dev/tasks/)', () => {
  let root: string;

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('bloqueia slugs inválidos e path traversal em todas as operações do store', () => {
    root = mkdtempSync(join(tmpdir(), 'builderdev-f3-slug-'));
    init(root);
    createTask(root, { title: 'Valida' }, { env: HUMAN, now: NOW });

    for (const bad of ['..', '../evil', 'a/b', 'a\\b', 'index', 'batch', 'Maiuscula', 'com espaco']) {
      expect(() => createTask(root, { id: bad, title: 'Teste' }, { env: HUMAN }), `create:${bad}`).toThrow(TaskValidationError);
      expect(() => findTask(root, bad), `find:${bad}`).toThrow(TaskValidationError);
      expect(() => updateTask(root, bad, { title: 'x' }, { env: HUMAN }), `update:${bad}`).toThrow(TaskValidationError);
      expect(() => moveTask(root, bad, { status: 'pronto' }, { env: HUMAN }), `move:${bad}`).toThrow(TaskValidationError);
      expect(() => reviewTask(root, bad, { action: 'approve' }, { env: HUMAN }), `review:${bad}`).toThrow(TaskValidationError);
      expect(() => promoteTask(root, bad), `promote:${bad}`).toThrow(TaskValidationError);
      expect(() => batchUpdateTasks(root, ['valida', bad], { status: 'pronto' }, { env: HUMAN }), `batch:${bad}`).toThrow(
        TaskValidationError,
      );
    }
    expect(findTask(root, 'valida').status).toBe('ideia');
  });

  it('preserva BOM, CRLF, comentários YAML e rejeita sair de aguardando-validacao sob AGENT_ENV', () => {
    root = mkdtempSync(join(tmpdir(), 'builderdev-f3-bom-'));
    init(root);
    const file = join(root, TASKS_DIR, 'bom-crlf.md');
    const raw = [
      '\uFEFF---',
      '# cabeçalho',
      'id: bom-crlf',
      'title: Com BOM',
      'status: aguardando-validacao # entrega pronta',
      'owner: agente',
      'urgency: alta',
      'importance: alta',
      'plan: null',
      'created: 2026-12-01',
      '---',
      '',
      'Corpo em CRLF.',
      '',
    ].join('\r\n');
    writeFileSync(file, raw, 'utf8');

    for (const key of AGENT_ENV) {
      expect(() =>
        moveTask(root, 'bom-crlf', { status: 'em-andamento', motivo: 'x' }, { env: { [key]: '1' } as NodeJS.ProcessEnv }),
      ).toThrow(/decisão do humano/);
      expect(() =>
        moveTask(root, 'bom-crlf', { status: 'pronto' }, { env: { [key]: '1' } as NodeJS.ProcessEnv }),
      ).toThrow(/decisão do humano/);
    }

    const patched = applyTaskPatch(raw, { status: 'em-andamento', rejectionReason: 'Faltou teste' });
    expect(patched.startsWith('\uFEFF---\r\n')).toBe(true);
    expect(patched).toContain('# cabeçalho\r\n');
    expect(patched).toContain('# entrega pronta\r\n');
    expect(patched).toContain('Corpo em CRLF.\r\n');
  });

  it('rejeita plan inválido em createTask e updateTask antes de gravar arquivo quebrado no disco', () => {
    root = mkdtempSync(join(tmpdir(), 'builderdev-f3-plan-val-'));
    init(root);

    expect(() => createTask(root, { id: 'com-plan-ruim', title: 'Teste', plan: '../evil' }, { env: HUMAN, now: NOW })).toThrow(
      TaskValidationError,
    );
    expect(existsSync(join(root, TASKS_DIR, 'com-plan-ruim.md'))).toBe(false);

    const ok = createTask(root, { id: 'ok-task', title: 'Ok' }, { env: HUMAN, now: NOW });
    expect(() => updateTask(root, ok.id, { plan: 'sub/dir' }, { env: HUMAN, now: NOW })).toThrow(TaskValidationError);
    expect(findTask(root, ok.id).plan).toBeNull();
  });

  it('rejeita opções vazias em promoteTask com TaskValidationError (não Error genérico)', () => {
    root = mkdtempSync(join(tmpdir(), 'builderdev-f3-promote-val-'));
    init(root);
    const t = createTask(root, { title: 'Promover com erro', module: 'core' }, { env: HUMAN, now: NOW });

    expect(() => promoteTask(root, t.id, { files: ['   '], now: NOW })).toThrow(TaskValidationError);
    expect(() => promoteTask(root, t.id, { verify: [''], now: NOW })).toThrow(TaskValidationError);
    expect(() => promoteTask(root, t.id, { phaseTitle: '   ', now: NOW })).toThrow(TaskValidationError);
  });
});

describe('f3 regressões · CLI em caminho com espaço no Windows, sync e guard', { timeout: 60_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;
  let workDir: string;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-f3-cli-'));
    cli = buildCli(cliDir);
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  afterEach(() => {
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  it('CLI task add/list/move/promote/reindex/lint e sync preservando metadados funcionam em pasta com espaço', () => {
    workDir = join(mkdtempSync(join(tmpdir(), 'builderdev-f3-space-')), 'meu projeto com espaco');
    mkdirSync(workDir, { recursive: true });
    const env = cleanEnv();

    const run = (...args: string[]) =>
      spawnSync(process.execPath, [cli.script, ...args], { cwd: workDir, encoding: 'utf8', env });

    expect(run('init').status).toBe(0);

    writeProjectMeta(workDir, {
      projectPriority: 'proximo',
      goal: 'Validar f3',
      apetite: 4,
      startedAt: '2026-12-01',
    });
    expect(run('init').status).toBe(0);
    expect(run('sync').status).toBe(0);
    expect(readProjectMeta(workDir)).toEqual({
      projectPriority: 'proximo',
      goal: 'Validar f3',
      apetite: 4,
      startedAt: '2026-12-01',
    });
    const rawJson = JSON.parse(readFileSync(join(workDir, SYNC_FILE), 'utf8')) as Record<string, unknown>;
    expect(rawJson).not.toHaveProperty('health');
    expect(rawJson).not.toHaveProperty('appetite');

    expect(run('task', 'add', 'Card Espaço', '--status', 'pronto', '--owner', 'agente', '--module', 'ui').status).toBe(0);
    expect(run('task', 'list').stdout).toContain('card-espaco');
    expect(run('task', 'move', 'card-espaco', '--status', 'em-andamento').status).toBe(0);
    expect(run('task', 'promote', 'card-espaco').status).toBe(0);
    expect(run('lint').stdout).toBe('0 erros, 0 avisos\n');
    expect(run('reindex').status).toBe(0);
    expect(readFileSync(join(workDir, '.dev/tasks/index.md'), 'utf8')).toContain('plano:card-espaco');
  });

  it('guardHook cobre variações de CLI e tentativas de concluir/descartar tarefas via HTTP no shell', () => {
    for (const cmd of [
      'builderdev.exe task move t1 --status=concluida',
      'node dist/cli.js task add "X" --status=descartada',
      'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/t1/review -d "{}"',
    ]) {
      expect(guardHook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: cmd } }).denied, cmd).toBeTruthy();
    }

    // Bypass: curl contra /tasks/batch (archive/discard/concluida) ou /tasks/<id> (concluida/descartada)
    for (const bypassCmd of [
      'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/batch -d \'{"ids":["t1"],"action":"archive"}\'',
      'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/t1 -d \'{"status":"concluida"}\'',
    ]) {
      expect(
        guardHook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: bypassCmd } }).denied,
        bypassCmd,
      ).toBeTruthy();
    }
  });
});

describe('f3 regressões · rotas HTTP e proteção de payload', { timeout: 30_000 }, () => {
  let base: string;
  let root: string;
  let proj: string;
  let server: DashboardServer;

  beforeAll(async () => {
    base = mkdtempSync(join(tmpdir(), 'builderdev-f3-http-'));
    const uiDir = join(base, 'ui');
    root = join(base, 'projetos');
    mkdirSync(uiDir, { recursive: true });
    writeFileSync(join(uiDir, 'index.html'), '<!doctype html><title>Torre</title>');

    proj = join(root, 'proj f3');
    mkdirSync(join(proj, '.dev'), { recursive: true });
    git(proj, 'init', '-q', '-b', 'main');
    writeFileSync(
      join(proj, '.dev/builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2026-12-01', approval_since: '2026-12-01', managed: {} }),
    );
    writePlan(proj, 'p1', planSource('p1', [{ id: 'f1' }]));
    git(proj, 'add', '-A');
    commit(proj, 'chore: init');

    server = await startServer({ root, port: 0, uiDir, env: {}, configDir: join(base, 'cfg') });
  }, 60_000);

  afterAll(async () => {
    await server?.close();
    rmSync(base, { recursive: true, force: true });
  });

  it('bloqueia traversal e slugs reservados em GET/POST de tarefas', async () => {
    expect((await sendHttp(server.port, server.token, '/api/tasks?project=..')).status).toBe(404);
    expect((await sendHttp(server.port, server.token, '/api/projects/..%2f/tasks')).status).toBe(404);
    expect((await sendHttp(server.port, server.token, '/api/projects/..%5c/tasks')).status).toBe(404);
    expect((await sendHttp(server.port, server.token, '/api/projects/%2e%2e%2fprojetos/tasks')).status).toBe(404);

    expect(
      (await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/..', {
        method: 'POST',
        body: { title: 'x' },
      })).status,
    ).toBe(404);

    expect(
      (await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/batch', {
        method: 'POST',
        body: { title: 'x' },
      })).status,
    ).toBe(400);

    for (const badId of ['index', 'batch']) {
      if (badId !== 'batch') {
        expect(
          (await sendHttp(server.port, server.token, `/api/projects/proj%20f3/tasks/${badId}`, {
            method: 'POST',
            body: { title: 'x' },
          })).status,
          `update ${badId}`,
        ).toBe(422);
      }
      expect(
        (await sendHttp(server.port, server.token, `/api/projects/proj%20f3/tasks/${badId}/review`, {
          method: 'POST',
          body: { action: 'approve' },
        })).status,
        `review ${badId}`,
      ).toBe(422);
    }
    expect(
      (await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/a%2fb', {
        method: 'POST',
        body: { title: 'x' },
      })).status,
    ).toBe(404);
    expect(
      (await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks', {
        method: 'POST',
        body: { id: 'index', title: 'Reservado' },
      })).status,
    ).toBe(422);
  });

  it('POST /tasks com plan inválido devolve 422 sem deixar arquivo corrompido no disco', async () => {
    const res = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks', {
      method: 'POST',
      body: { id: 'plan-ruim', title: 'Plan ruim', plan: '../evil' },
    });
    expect(res.status).toBe(422);
    expect(existsSync(join(proj, TASKS_DIR, 'plan-ruim.md'))).toBe(false);
  });

  it('POST /tasks/<id>/promote com files/verify/phaseTitle vazios devolve 422 (não 500)', async () => {
    const created = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks', {
      method: 'POST',
      body: { title: 'Para promover' },
    });
    expect(created.status).toBe(201);

    const badFiles = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/para-promover/promote', {
      method: 'POST',
      body: { files: ['   '] },
    });
    expect(badFiles.status).toBe(422);

    const badVerify = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/para-promover/promote', {
      method: 'POST',
      body: { verify: [''] },
    });
    expect(badVerify.status).toBe(422);

    const badPhaseTitle = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/para-promover/promote', {
      method: 'POST',
      body: { phaseTitle: '   ' },
    });
    expect(badPhaseTitle.status).toBe(422);
  });

  it('POST /tasks/<id> em arquivo .dev/tasks/*.md corrompido devolve 422 (não 500)', async () => {
    writeFileSync(join(proj, TASKS_DIR, 'quebrada.md'), '---\nid: quebrada\nstatus: invalido\n---\n', 'utf8');
    const res = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/quebrada', {
      method: 'POST',
      body: { title: 'Consertar' },
    });
    expect(res.status).toBe(422);
  });

  it('meta não grava health/appetite no JSON e batch respeita atomicidade + 409 agente->concluida', async () => {
    const meta = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/meta', {
      method: 'POST',
      body: { projectPriority: 'foco', goal: 'Meta', apetite: 2, startedAt: '2026-12-01' },
    });
    expect(meta.status).toBe(200);
    const disk = JSON.parse(readFileSync(join(proj, '.dev/builderdev.json'), 'utf8')) as Record<string, unknown>;
    expect(disk).not.toHaveProperty('health');
    expect(disk).not.toHaveProperty('appetite');

    const c = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks', {
      method: 'POST',
      body: { title: 'Agente em curso', status: 'em-andamento', owner: 'agente' },
    });
    expect(c.status).toBe(201);

    const illegalBatch = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/batch', {
      method: 'POST',
      body: { ids: ['agente-em-curso'], status: 'concluida' },
    });
    expect(illegalBatch.status).toBe(409);

    const badBatchId = await sendHttp(server.port, server.token, '/api/projects/proj%20f3/tasks/batch', {
      method: 'POST',
      body: { ids: ['agente-em-curso', '../evil'], status: 'pronto' },
    });
    expect(badBatchId.status).toBe(422);
    expect(findTask(proj, 'agente-em-curso').status).toBe('em-andamento');
  });
});

describe('f3 regressões · Electron onWrite e contagem de tarefas aguardando-validacao', { timeout: 60_000 }, () => {
  it('oculta ao fechar com tarefa em aguardando-validacao e encerra imediatamente após review via onWrite', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);
    const e2eBase = mkdtempSync(join(tmpdir(), 'builderdev-f3-electron-'));
    const cfg = join(e2eBase, 'cfg');
    const rootDir = join(e2eBase, 'raiz');
    const proj = join(rootDir, 'proj tarefa');
    mkdirSync(cfg, { recursive: true });
    mkdirSync(join(proj, '.dev'), { recursive: true });

    git(proj, 'init', '-q', '-b', 'main');
    writeFileSync(
      join(proj, '.dev/builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2026-12-01', approval_since: '2026-12-01', managed: {} }),
    );
    writePlan(proj, 'p1', planSource('p1', [{ id: 'f1' }]));
    const task = createTask(proj, { title: 'Entrega da IA', status: 'em-andamento', owner: 'agente' }, { env: HUMAN, now: NOW });
    moveTask(proj, task.id, { status: 'aguardando-validacao' }, { env: { ANTIGRAVITY_AGENT: '1' } as NodeJS.ProcessEnv, now: NOW });
    git(proj, 'add', '-A');
    commit(proj, 'chore: setup');

    writeFileSync(join(cfg, 'config.json'), JSON.stringify({ rootDir, onboardingDone: true }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanEnv({ BUILDERDEV_CONFIG_DIR: cfg }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(600);

      const hidden = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]!;
        win.close();
        return { destroyed: win.isDestroyed(), visible: win.isVisible() };
      });
      expect(hidden).toEqual({ destroyed: false, visible: false });

      const reviewRes = await page.evaluate(async (taskId: string) => {
        const doc = (globalThis as unknown as {
          document: { querySelector: (s: string) => { content?: string } | null };
        }).document;
        const token = doc.querySelector('meta[name="builderdev-token"]')?.content ?? '';
        const res = await fetch(`/api/projects/proj%20tarefa/tasks/${taskId}/review`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
          body: JSON.stringify({ action: 'approve' }),
        });
        return res.status;
      }, task.id);
      expect(reviewRes).toBe(200);

      await page.waitForTimeout(600);
      const exitPromise = new Promise<number | null>((resolve) => {
        app.process().once('exit', (code) => resolve(code));
      });
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]!.close();
      });
      const exitCode = await Promise.race([
        exitPromise,
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout: onWrite não atualizou awaitingCount a tempo')), 8_000)),
      ]);
      expect(exitCode).toBe(0);
    } finally {
      await app.close().catch(() => {});
      rmSync(e2eBase, { recursive: true, force: true });
    }
  });
});
