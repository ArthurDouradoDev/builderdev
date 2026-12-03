import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlanSummary } from '../../src/dashboard/builderdev';
import { deriveProjectAppetite, deriveProjectHealth } from '../../src/dashboard/portfolio';
import type { Scan } from '../../src/dashboard/scan';
import { type DashboardServer, type ProjectPage, startServer } from '../../src/dashboard/server';
import { AGENT_ENV } from '../../src/plan/approve';
import { lintPlanFile } from '../../src/plan/lint';
import type { Task } from '../../src/tasks/schema';
import { moveTask } from '../../src/tasks/store';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let base: string;
let root: string;
let uiDir: string;
let projAlpha: string;
let projBeta: string;
let server: DashboardServer;
const writeEvents: string[] = [];

function req(
  path: string,
  {
    method = 'GET',
    host,
    origin,
    token,
    body,
    port = server.port,
    serverToken = server.token,
  }: {
    method?: string;
    host?: string;
    origin?: string | null;
    token?: string | null;
    body?: unknown;
    port?: number;
    serverToken?: string;
  } = {},
): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  const effectiveHost = host ?? `127.0.0.1:${port}`;
  const headers: Record<string, string> = { host: effectiveHost };
  if (method === 'POST') {
    headers['content-type'] = 'application/json';
    const o = origin === undefined ? `http://${effectiveHost}` : origin;
    const t = token === undefined ? serverToken : token;
    if (o !== null) headers.origin = o;
    if (t !== null) headers['x-builderdev-token'] = t;
  }
  return new Promise((resolve, reject) => {
    const r = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode!, body: data, headers: res.headers }));
    });
    r.on('error', reject);
    r.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-tasks-http-'));
  uiDir = join(base, 'ui');
  root = join(base, 'projetos');
  mkdirSync(uiDir, { recursive: true });
  writeFileSync(join(uiDir, 'index.html'), '<!doctype html><title>Torre</title>');

  mkdirSync(join(root, 'sem bd'), { recursive: true });

  projAlpha = join(root, 'alpha space');
  mkdirSync(join(projAlpha, '.dev'), { recursive: true });
  git(projAlpha, 'init', '-q', '-b', 'main');
  writeFileSync(
    join(projAlpha, '.dev/builderdev.json'),
    JSON.stringify({ version: '0.2.0', synced: '2026-11-01', approval_since: '2026-11-01', managed: {} }),
  );
  writePlan(projAlpha, 'p1', planSource('p1', [{ id: 'f1' }, { id: 'f2' }]));
  git(projAlpha, 'add', '-A');
  commit(projAlpha, 'chore: alpha');

  projBeta = join(root, 'beta');
  mkdirSync(join(projBeta, '.dev'), { recursive: true });
  git(projBeta, 'init', '-q', '-b', 'main');
  writeFileSync(
    join(projBeta, '.dev/builderdev.json'),
    JSON.stringify({
      version: '0.2.0',
      synced: '2026-11-01',
      approval_since: '2026-11-01',
      projectPriority: 'pausado',
      goal: 'Esperando',
      managed: {},
    }),
  );
  writePlan(projBeta, 'p2', planSource('p2', [{ id: 'f1' }]));
  git(projBeta, 'add', '-A');
  commit(projBeta, 'chore: beta');

  server = await startServer({
    root,
    port: 0,
    uiDir,
    env: {},
    configDir: join(base, 'cfg'),
    onWrite: ({ pathname }) => writeEvents.push(pathname),
  });
}, 60_000);

afterAll(async () => {
  await server?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('portfolio: health e appetite derivados', () => {
  const basePlan = (over: Partial<PlanSummary> = {}): PlanSummary => ({
    id: 'p1',
    title: 'Plano',
    created: '2026-11-01',
    priority: 'alta',
    target: null,
    forecast: null,
    deadline: 'sem-meta',
    lastStep: '2026-12-01T12:00:00.000Z',
    phases: [
      { id: 'f1', title: 'Um', status: 'concluida', blockedBy: [] },
      { id: 'f2', title: 'Dois', status: 'ativa', blockedBy: [] },
    ],
    done: 1,
    total: 2,
    counts: { concluida: 1, ativa: 1, entregue: 0, bloqueada: 0, pendente: 0 },
    lintErrors: 0,
    error: null,
    ...over,
  });

  it('deriva todos os estados de deriveProjectHealth conforme DECISOES-FASE1 e protótipo', () => {
    const now = new Date('2026-12-10T12:00:00Z');
    const recent = '2026-12-09T12:00:00Z';
    const old = '2026-12-01T12:00:00Z';

    expect(
      deriveProjectHealth({ projectPriority: 'arquivado', plans: [basePlan({ done: 2, total: 2, phases: [{ id: 'f1', title: 'Um', status: 'concluida', blockedBy: [] }] })], currentPlan: 'p1', lastActivity: recent, now }),
    ).toEqual({ kind: 'arquivado', label: 'Arquivado', tone: '', days: null });

    expect(
      deriveProjectHealth({
        projectPriority: 'foco',
        plans: [basePlan({ done: 2, total: 2, phases: [{ id: 'f1', title: 'Um', status: 'concluida', blockedBy: [] }] })],
        currentPlan: 'p1',
        lastActivity: recent,
        now,
      }),
    ).toEqual({ kind: 'entregue', label: 'Marco entregue', tone: 'ok', days: null });

    expect(
      deriveProjectHealth({ projectPriority: 'pausado', plans: [basePlan()], currentPlan: 'p1', lastActivity: old, now }),
    ).toEqual({ kind: 'pausado', label: 'Pausado há 9 d', tone: '', days: 9 });

    expect(
      deriveProjectHealth({ projectPriority: 'proximo', plans: [basePlan()], currentPlan: 'p1', lastActivity: recent, now }),
    ).toEqual({ kind: 'fila', label: 'Na fila', tone: '', days: null });

    expect(
      deriveProjectHealth({
        projectPriority: 'foco',
        plans: [basePlan({ target: '2026-12-12', forecast: '2026-12-15T12:00:00Z', deadline: 'em-risco' })],
        currentPlan: 'p1',
        lastActivity: recent,
        now,
      }),
    ).toEqual({ kind: 'atrasado', label: 'Atrasado +3 d', tone: 'r', days: 3 });

    expect(
      deriveProjectHealth({ projectPriority: 'ativo', plans: [basePlan()], currentPlan: 'p1', lastActivity: old, now }),
    ).toEqual({ kind: 'parado', label: 'Parado há 9 d', tone: 'w', days: 9 });

    expect(
      deriveProjectHealth({
        projectPriority: 'foco',
        plans: [basePlan({ target: '2026-12-15', forecast: '2026-12-15T12:00:00Z', deadline: 'no-prazo' })],
        currentPlan: 'p1',
        lastActivity: recent,
        now,
      }),
    ).toEqual({ kind: 'limite', label: 'No limite', tone: 'w', days: 0 });

    expect(
      deriveProjectHealth({
        projectPriority: 'foco',
        plans: [basePlan({ target: '2026-12-20', forecast: '2026-12-15T12:00:00Z', deadline: 'no-prazo' })],
        currentPlan: 'p1',
        lastActivity: recent,
        now,
      }),
    ).toEqual({ kind: 'prazo', label: 'No prazo', tone: 'ok', days: -5 });

    expect(
      deriveProjectHealth({ projectPriority: 'ativo', plans: [basePlan()], currentPlan: 'p1', lastActivity: recent, now }),
    ).toEqual({ kind: 'semmeta', label: 'Sem meta', tone: '', days: null });
  });

  it('deriva deriveProjectAppetite corretamente e retorna null para pausado/arquivado/sem dados', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect(deriveProjectAppetite({ projectPriority: 'foco', startedAt: '2026-12-01', apetite: 3, now })).toEqual({
      usedWeeks: 3,
      totalWeeks: 3,
      over: false,
    });
    expect(deriveProjectAppetite({ projectPriority: 'foco', startedAt: '2026-12-01', apetite: 2, now })).toEqual({
      usedWeeks: 3,
      totalWeeks: 2,
      over: true,
    });
    expect(deriveProjectAppetite({ projectPriority: 'pausado', startedAt: '2026-12-01', apetite: 3, now })).toBeNull();
    expect(deriveProjectAppetite({ projectPriority: 'arquivado', startedAt: '2026-12-01', apetite: 3, now })).toBeNull();
    expect(deriveProjectAppetite({ projectPriority: 'foco', startedAt: null, apetite: 3, now })).toBeNull();
    expect(deriveProjectAppetite({ projectPriority: 'foco', startedAt: '2026-12-01', apetite: null, now })).toBeNull();
  });
});

describe('rotas HTTP de tarefas e meta de projeto', { timeout: 30_000 }, () => {
  it('protege todos os novos POST contra ausência de token, Origin e Host inválidos e GET em rota só-POST', async () => {
    for (const path of [
      '/api/projects/alpha%20space/tasks',
      '/api/projects/alpha%20space/tasks/t1',
      '/api/projects/alpha%20space/tasks/t1/review',
      '/api/projects/alpha%20space/tasks/t1/promote',
      '/api/projects/alpha%20space/tasks/batch',
      '/api/projects/alpha%20space/meta',
    ]) {
      expect((await req(path, { method: 'POST', token: null, body: {} })).status, `${path} sem token`).toBe(403);
      expect((await req(path, { method: 'POST', origin: 'http://evil.com', body: {} })).status, `${path} origin`).toBe(403);
      expect(
        (await req(path, { method: 'POST', host: `evil.com:${server.port}`, origin: `http://evil.com:${server.port}`, body: {} }))
          .status,
        `${path} host`,
      ).toBe(403);
    }

    for (const writeOnly of [
      '/api/projects/alpha%20space/tasks/t1',
      '/api/projects/alpha%20space/tasks/t1/review',
      '/api/projects/alpha%20space/tasks/t1/promote',
      '/api/projects/alpha%20space/tasks/batch',
      '/api/projects/alpha%20space/meta',
    ]) {
      const res = await req(writeOnly, { method: 'GET' });
      expect(res.status, writeOnly).toBe(405);
      expect(res.headers.allow).toBe('POST');
    }
  });

  it('executa ciclo completo de tarefas, lote, revisão, promoção e metadados sobre HTTP', async () => {
    // Cria tarefa em alpha space e outra em beta
    const c1 = await req('/api/projects/alpha%20space/tasks', {
      method: 'POST',
      body: { title: 'Card Alpha', status: 'em-andamento', owner: 'agente', urgency: 'alta', importance: 'alta', module: 'core' },
    });
    expect(c1.status).toBe(201);
    const t1 = (JSON.parse(c1.body) as { task: Task }).task;
    expect(t1.id).toBe('card-alpha');

    const c2 = await req('/api/projects/beta/tasks', {
      method: 'POST',
      body: { title: 'Card Beta', status: 'ideia', owner: 'humano' },
    });
    expect(c2.status).toBe(201);

    // GET /api/tasks e filtro ?project= e GET /api/projects/<p>/tasks
    const allTasks = JSON.parse((await req('/api/tasks')).body) as { tasks: Array<Task & { project: string }> };
    expect(allTasks.tasks.map((t) => [t.project, t.id]).sort()).toEqual([
      ['alpha space', 'card-alpha'],
      ['beta', 'card-beta'],
    ]);

    const filtered = JSON.parse((await req('/api/tasks?project=alpha%20space')).body) as { tasks: Task[] };
    expect(filtered.tasks.map((t) => t.id)).toEqual(['card-alpha']);
    expect((await req('/api/tasks?project=inexistente')).status).toBe(404);
    expect((await req('/api/projects/sem%20bd/tasks')).status).toBe(404);
    expect(JSON.parse((await req('/api/projects/beta/tasks')).body)).toMatchObject({
      tasks: [expect.objectContaining({ id: 'card-beta' })],
    });

    // Atualiza ordem/tags via POST /tasks/<id> e recusa entrada manual em aguardando-validacao (409)
    const upd = await req(`/api/projects/alpha%20space/tasks/${t1.id}`, {
      method: 'POST',
      body: { order: 1, tags: ['f3', 'ui'], body: 'Detalhes atualizados.' },
    });
    expect(upd.status).toBe(200);
    expect((JSON.parse(upd.body) as { task: Task }).task).toMatchObject({ order: 1, tags: ['f3', 'ui'] });
    expect(
      (await req(`/api/projects/alpha%20space/tasks/${t1.id}`, { method: 'POST', body: { status: 'aguardando-validacao' } }))
        .status,
    ).toBe(409);

    // Lote: cria segunda tarefa em alpha e muda quadrante + dono em lote
    await req('/api/projects/alpha%20space/tasks', {
      method: 'POST',
      body: { title: 'Card Alpha 2', status: 'ideia' },
    });
    const batch = await req('/api/projects/alpha%20space/tasks/batch', {
      method: 'POST',
      body: { ids: ['card-alpha-2'], owner: 'agente', status: 'pronto', urgency: 'alta', importance: 'baixa' },
    });
    expect(batch.status).toBe(200);
    expect((JSON.parse(batch.body) as { tasks: Task[] }).tasks[0]).toMatchObject({
      id: 'card-alpha-2',
      owner: 'agente',
      status: 'pronto',
      urgency: 'alta',
    });

    // Agente entrega card-alpha via CLI/store, depois humano revisa pelo painel (reject -> entrega -> approve)
    moveTask(projAlpha, t1.id, { status: 'aguardando-validacao' }, { env: { CLAUDECODE: '1' } as NodeJS.ProcessEnv });
    const rejected = await req(`/api/projects/alpha%20space/tasks/${t1.id}/review`, {
      method: 'POST',
      body: { action: 'reject', motivo: 'Ajustar layout' },
    });
    expect(rejected.status).toBe(200);
    expect((JSON.parse(rejected.body) as { task: Task }).task).toMatchObject({
      status: 'em-andamento',
      rejectionReason: 'Ajustar layout',
    });

    moveTask(projAlpha, t1.id, { status: 'aguardando-validacao' }, { env: { ANTIGRAVITY_AGENT: '1' } as NodeJS.ProcessEnv });
    const approved = await req(`/api/projects/alpha%20space/tasks/${t1.id}/review`, {
      method: 'POST',
      body: { action: 'approve' },
    });
    expect(approved.status).toBe(200);
    expect((JSON.parse(approved.body) as { task: Task }).task.status).toBe('concluida');

    // Promover card-alpha-2 gera plano válido
    const prom = await req('/api/projects/alpha%20space/tasks/card-alpha-2/promote', { method: 'POST', body: {} });
    expect(prom.status).toBe(200);
    const promBody = JSON.parse(prom.body) as { planId: string; planPath: string; task: Task };
    expect(promBody.task.plan).toBe(promBody.planId);
    expect(lintPlanFile(join(projAlpha, promBody.planPath)).filter((p) => p.severity === 'erro')).toEqual([]);
    expect((await req('/api/projects/alpha%20space/tasks/card-alpha-2/promote', { method: 'POST', body: {} })).status).toBe(409);

    // Meta do projeto aparece em GET /api/projects e GET /api/projects/<p> junto com health, appetite e tasks
    const metaRes = await req('/api/projects/alpha%20space/meta', {
      method: 'POST',
      body: { projectPriority: 'foco', goal: 'Entrega f3', apetite: 3, startedAt: '2026-12-01' },
    });
    expect(metaRes.status).toBe(200);

    const scan = JSON.parse((await req('/api/projects')).body) as Scan;
    const alpha = scan.projects.find((p) => p.name === 'alpha space')!;
    expect(alpha.meta).toEqual({
      projectPriority: 'foco',
      goal: 'Entrega f3',
      apetite: 3,
      startedAt: '2026-12-01',
    });
    expect(alpha.health?.kind).toBeDefined();
    expect(alpha.appetite?.totalWeeks).toBe(3);
    expect(alpha.builderdev?.tasks?.map((t) => t.id)).toContain('card-alpha-2');

    const page = JSON.parse((await req('/api/projects/alpha%20space')).body) as ProjectPage;
    expect(page.project.meta?.projectPriority).toBe('foco');
    expect(writeEvents.length).toBeGreaterThan(0);
    expect(readFileSync(join(projAlpha, '.dev/tasks/index.md'), 'utf8')).toContain('card-alpha-2');
  });

  it('servidor iniciado dentro de sessão de agente recusa review e conclusão por HTTP com 403', async () => {
    for (const key of AGENT_ENV) {
      const agentServer = await startServer({
        root,
        port: 0,
        uiDir,
        env: { [key]: '1' },
        configDir: join(base, `cfg-${key}`),
      });
      try {
        const res = await req('/api/projects/beta/tasks/card-beta/review', {
          method: 'POST',
          port: agentServer.port,
          serverToken: agentServer.token,
          body: { action: 'approve' },
        });
        expect(res.status, key).toBe(403);

        const batch = await req('/api/projects/beta/tasks/batch', {
          method: 'POST',
          port: agentServer.port,
          serverToken: agentServer.token,
          body: { ids: ['card-beta'], action: 'discard' },
        });
        expect(batch.status, key).toBe(403);
      } finally {
        await agentServer.close();
      }
    }
  });
});
