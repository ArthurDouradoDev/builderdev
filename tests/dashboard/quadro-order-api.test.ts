import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { startServer } from '../../src/dashboard/server';
import { createTask, findTask } from '../../src/tasks/store';

it('salva movimento e ordem entre projetos e recusa uma revisão desatualizada', async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev-ordem-'));
  const root = join(base, 'projects');
  const alpha = join(root, 'alpha');
  const beta = join(root, 'beta');
  for (const path of [alpha, beta]) {
    mkdirSync(join(path, '.git'), { recursive: true });
    mkdirSync(join(path, '.dev', 'plans'), { recursive: true });
  }
  const moving = createTask(alpha, { title: 'Mover', status: 'pronto', owner: 'humano' });
  const neighbor = createTask(beta, { title: 'Vizinha', status: 'em-andamento', owner: 'agente', order: 1 });
  const server = await startServer({ root, port: 0, uiDir: base, configDir: join(base, 'config'), env: {} });
  const url = server.url + '/api/tasks/order';
  const payload = {
    task: { project: 'alpha', id: moving.id, updated: moving.updated ?? null, status: 'em-andamento', owner: 'humano' },
    order: [
      { project: 'alpha', id: moving.id, updated: moving.updated ?? null, order: 1 },
      { project: 'beta', id: neighbor.id, updated: neighbor.updated ?? null, order: 2 },
    ],
  };
  const post = (body: unknown, token = server.token) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: server.url, 'x-builderdev-token': token },
    body: JSON.stringify(body),
  });

  try {
    expect((await post(payload, 'inválido')).status).toBe(403);
    expect((await post({ ...payload, order: [payload.order[0], { ...payload.order[1], updated: 'desatualizada' }] })).status).toBe(409);
    expect(findTask(alpha, moving.id)).toMatchObject({ status: 'pronto' });
    expect(findTask(beta, neighbor.id).order).toBe(1);

    const response = await post(payload);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ tasks: [
      { project: 'alpha', id: moving.id, status: 'em-andamento', order: 1 },
      { project: 'beta', id: neighbor.id, status: 'em-andamento', order: 2 },
    ] });
    expect(findTask(alpha, moving.id)).toMatchObject({ status: 'em-andamento', order: 1 });
    expect(findTask(beta, neighbor.id)).toMatchObject({ order: 2, owner: 'agente' });
    expect(readFileSync(join(alpha, '.dev', 'tasks', 'index.md'), 'utf8')).toContain('em-andamento');
  } finally {
    await server.close();
    rmSync(base, { recursive: true, force: true });
  }
});
