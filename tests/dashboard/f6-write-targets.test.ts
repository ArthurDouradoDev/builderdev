import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { startServer } from '../../src/dashboard/server';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

it('recusa destinos externos de tarefas, índice, plano e estado antes de qualquer escrita', { timeout: 30_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd write targets '));
  const root = join(base, 'root'); const project = join(root, 'projeto espaço'); const outside = join(base, 'root-externo');
  mkdirSync(join(project, '.git'), { recursive: true }); mkdirSync(outside, { recursive: true });
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }]));
  const server = await startServer({ root, port: 0, uiDir: base, env: {}, configDir: join(base, 'config') });
  const post = (path: string, body: unknown) => fetch(`${server.url}/api/projects/projeto%20espa%C3%A7o${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: server.url, 'x-builderdev-token': server.token }, body: JSON.stringify(body),
  });
  try {
    const tasks = join(project, '.dev', 'tasks');
    symlinkSync(outside, tasks, 'junction');
    expect((await post('/tasks', { title: 'Tarefa' })).status).toBe(403);
    expect(existsSync(join(outside, 'tarefa.md'))).toBe(false);
    rmSync(tasks);

    const local = join(project, '.dev', '.local');
    symlinkSync(outside, local, 'junction');
    expect((await post('/plans/demo/phases/f1/reject', { motivo: 'fixture' })).status).toBe(403);
    expect(existsSync(join(outside, 'state.json'))).toBe(false);
    rmSync(local);

    const plans = join(project, '.dev', 'plans');
    const moved = join(outside, 'plans'); renameSync(plans, moved); symlinkSync(moved, plans, 'junction');
    const plan = join(moved, 'demo.md'); const before = readFileSync(plan, 'utf8');
    expect((await post('/plans/demo/meta', { priority: 'alta' })).status).toBe(403);
    expect(readFileSync(plan, 'utf8')).toBe(before);
  } finally { await server.close(); rmSync(base, { recursive: true, force: true }); }
});

it('permite junction de tarefas que permanece no mesmo projeto', { timeout: 30_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd internal junction '));
  const root = join(base, 'root'); const project = join(root, 'p');
  mkdirSync(join(project, '.git'), { recursive: true }); writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }]));
  const localTasks = join(project, '.dev', 'tarefas-locais'); mkdirSync(localTasks); symlinkSync(localTasks, join(project, '.dev', 'tasks'), 'junction');
  const server = await startServer({ root, port: 0, uiDir: base, env: {}, configDir: join(base, 'config') });
  try {
    const res = await fetch(`${server.url}/api/projects/p/tasks`, { method: 'POST', headers: { 'content-type': 'application/json', origin: server.url, 'x-builderdev-token': server.token }, body: JSON.stringify({ title: 'Tarefa interna' }) });
    expect(res.status).toBe(201); expect(existsSync(join(localTasks, 'tarefa-interna.md'))).toBe(true);
  } finally { await server.close(); rmSync(base, { recursive: true, force: true }); }
});

it('permite worktree com Git dentro da raiz e recusa Git compartilhado fora dela', { timeout: 60_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd worktree boundary '));
  const root = join(base, 'root'); const source = join(root, 'source'); const shared = join(root, 'worktree');
  const external = join(base, 'outside'); const blocked = join(root, 'blocked');
  mkdirSync(source, { recursive: true }); mkdirSync(external, { recursive: true });
  for (const repo of [source, external]) {
    git(repo, 'init', '-q', '-b', 'main');
    writePlan(repo, 'demo', planSource('demo', [{ id: 'f1' }]));
    git(repo, 'add', '.'); commit(repo, 'chore: fixture');
  }
  git(source, 'worktree', 'add', '-q', '-b', 'local-test', shared);
  git(external, 'worktree', 'add', '-q', '-b', 'outside-test', blocked);
  const server = await startServer({ root, port: 0, uiDir: base, env: {}, configDir: join(base, 'config') });
  const post = (project: string, suffix: string, body: unknown) => fetch(`${server.url}/api/projects/${project}/plans/demo/${suffix}`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: server.url, 'x-builderdev-token': server.token }, body: JSON.stringify(body),
  });
  try {
    expect((await post('worktree', 'meta', { priority: 'alta' })).status).toBe(200);
    expect((await post('worktree', 'meta/commit', {})).status).toBe(200);
    expect((await post('blocked', 'meta', { priority: 'alta' })).status).toBe(200);
    const head = git(blocked, 'rev-parse', 'HEAD');
    expect((await post('blocked', 'meta/commit', {})).status).toBe(403);
    expect(git(blocked, 'rev-parse', 'HEAD')).toBe(head);
  } finally { await server.close(); rmSync(base, { recursive: true, force: true }); }
});

it('recusa junction externa na árvore de refs Git antes de criar commit de meta', { timeout: 30_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd git refs boundary '));
  const root = join(base, 'root'); const project = join(root, 'p'); const outside = join(base, 'outside');
  mkdirSync(project, { recursive: true }); mkdirSync(outside, { recursive: true });
  git(project, 'init', '-q', '-b', 'main');
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }])); git(project, 'add', '.'); commit(project, 'chore: fixture');
  const heads = join(project, '.git', 'refs', 'heads'); const moved = join(outside, 'heads');
  renameSync(heads, moved); symlinkSync(moved, heads, 'junction');
  const ref = join(moved, 'main'); const before = readFileSync(ref, 'utf8');
  const server = await startServer({ root, port: 0, uiDir: base, env: {}, configDir: join(base, 'config') });
  try {
    const res = await fetch(`${server.url}/api/projects/p/plans/demo/meta/commit`, { method: 'POST', headers: { 'content-type': 'application/json', origin: server.url, 'x-builderdev-token': server.token }, body: '{}' });
    expect(res.status).toBe(403); expect(readFileSync(ref, 'utf8')).toBe(before);
  } finally { await server.close(); rmSync(base, { recursive: true, force: true }); }
});

it('recusa arquivo de índice apontando para fora quando o sistema permite links de arquivo', { timeout: 30_000 }, async (context) => {
  const base = mkdtempSync(join(tmpdir(), 'bd file link '));
  const root = join(base, 'root'); const project = join(root, 'p'); const outside = join(base, 'index.md');
  mkdirSync(join(project, '.git'), { recursive: true });
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }]));
  mkdirSync(join(project, '.dev', 'tasks'), { recursive: true }); writeFileSync(outside, 'externo');
  try {
    try { symlinkSync(outside, join(project, '.dev', 'tasks', 'index.md'), 'file'); }
    catch (err) { if ((err as NodeJS.ErrnoException).code === 'EPERM') { context.skip(); return; } throw err; }
    const server = await startServer({ root, port: 0, uiDir: base, env: {}, configDir: join(base, 'config') });
    try {
      const res = await fetch(`${server.url}/api/projects/p/tasks`, { method: 'POST', headers: { 'content-type': 'application/json', origin: server.url, 'x-builderdev-token': server.token }, body: JSON.stringify({ title: 'Tarefa' }) });
      expect(res.status).toBe(403); expect(readFileSync(outside, 'utf8')).toBe('externo');
      expect(existsSync(join(project, '.dev', 'tasks', 'tarefa.md'))).toBe(false);
    } finally { await server.close(); }
  } finally { rmSync(base, { recursive: true, force: true }); }
});
