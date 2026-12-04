import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlanView } from '../../src/dashboard/plan-view';
import type { Scan } from '../../src/dashboard/scan';
import { type DashboardServer, type ProjectPage, startServer } from '../../src/dashboard/server';
import { AGENT_ENV } from '../../src/plan/approve';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let base: string;
let dashboard: DashboardServer;

// base/
//   package.json   ← não pode vazar pela UI
//   ui/            ← uiDir
//   projetos/      ← raiz varrida
beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-server-'));
  writeFileSync(join(base, 'package.json'), '{"segredo": true}');
  const ui = join(base, 'ui');
  mkdirSync(join(ui, 'sub'), { recursive: true });
  writeFileSync(join(ui, 'index.html'), '<!doctype html><p>painel</p>');
  writeFileSync(join(ui, 'app.js'), 'console.log("app");');
  writeFileSync(join(ui, 'styles.css'), 'body{}');
  writeFileSync(join(ui, 'sub', 'x.svg'), '<svg/>');

  const root = join(base, 'projetos');
  mkdirSync(join(root, 'comum'), { recursive: true });
  mkdirSync(join(root, 'repo'));
  git(join(root, 'repo'), 'init', '-q', '-b', 'main');
  git(join(root, 'repo'), 'commit', '-q', '--allow-empty', '-m', 'feat: início');

  // Projeto com BuilderDev e espaço no nome: dois planos, a f1 do mais novo concluída.
  const bd = join(root, 'com bd');
  mkdirSync(bd);
  git(bd, 'init', '-q', '-b', 'main');
  writePlan(bd, 'antigo', planSource('antigo', [{ id: 'f1' }]).replace('title: Plano antigo', 'title: Plano antigo\ncreated: 2026-01-01'));
  writePlan(bd, 'novo', planSource('novo', [{ id: 'f1' }, { id: 'f2' }]).replace('title: Plano novo', 'title: Plano novo\ncreated: 2026-09-01'));
  mkdirSync(join(bd, '.dev', 'memory'), { recursive: true });
  mkdirSync(join(bd, '.dev', 'errors'), { recursive: true });
  mkdirSync(join(bd, '.dev', 'refs'), { recursive: true });
  writeFileSync(join(bd, '.dev', 'memory', 'index.md'), '# índice\r\n');
  writeFileSync(join(bd, '.dev', 'errors', 'erro.md'), '---\ntitle: teste\n---\n<script>alert(1)</script>');
  writeFileSync(join(bd, '.dev', 'refs', 'ref.md'), '# Referência\n');
  git(bd, 'add', '.');
  git(bd, 'commit', '-q', '-m', 'docs: planos');
  commit(bd, 'feat: entrega da f1', 'novo/f1');

  // Ambiente do humano: os testes rodam às vezes dentro de uma sessão de agente (CLAUDECODE/ANTIGRAVITY_AGENT).
  dashboard = await startServer({ root, port: 0, uiDir: ui, env: {}, configDir: join(base, 'config') });
  // Os git init e commits acima levam vários segundos com a máquina carregada: o limite padrão de 10 s do hook estourava.
}, 60_000);

afterAll(async () => {
  await dashboard?.close();
  rmSync(base, { recursive: true, force: true });
});

interface Reply {
  status: number;
  type: string;
  body: string;
  headers: Record<string, string | string[] | undefined>;
}

interface Options {
  method?: string;
  host?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** Pedido cru: o caminho vai como está, sem a normalização que o fetch faria. */
function get(path: string, { method = 'GET', host, headers = {}, body }: Options = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: dashboard.port, path, method, headers: { host: host ?? `127.0.0.1:${dashboard.port}`, ...headers } },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type']), body, headers: res.headers }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}

/** `POST` com Origin, token e corpo JSON; cada um pode ser trocado ou tirado (`null`). */
function post(path: string, { origin, token, host, body = {} }: { origin?: string | null; token?: string | null; host?: string; body?: unknown } = {}): Promise<Reply> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const o = origin === undefined ? `http://${host ?? `127.0.0.1:${dashboard.port}`}` : origin;
  const t = token === undefined ? dashboard.token : token;
  if (o !== null) headers.origin = o;
  if (t !== null) headers['x-builderdev-token'] = t;
  return get(path, { method: 'POST', host, headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
}

describe('servidor do painel', { timeout: 30_000 }, () => {
  it('protege memória com token e Origin e agrega apenas Markdown das pastas esperadas', async () => {
    expect((await get('/api/memory')).status).toBe(403);
    expect((await get('/api/memory', { headers: { 'x-builderdev-token': dashboard.token, origin: 'http://evil.example' } })).status).toBe(403);
    const response = await get('/api/memory', { headers: { 'x-builderdev-token': dashboard.token } });
    expect(response.status).toBe(200);
    const entries = JSON.parse(response.body).entries as Array<{ project: string; kind: string; name: string; content: string; size: number }>;
    expect(entries.map(e => e.kind).sort()).toEqual(['errors', 'memory', 'refs']);
    expect(entries.find(e => e.name === 'index.md')).toMatchObject({ project: 'com bd', size: Buffer.byteLength('# índice\r\n') });
    expect(entries.find(e => e.kind === 'errors')?.content).toContain('<script>');
  });
  it('escuta só em 127.0.0.1, na porta escolhida pelo sistema', () => {
    expect(dashboard.port).toBeGreaterThan(0);
    expect(dashboard.url).toBe(`http://127.0.0.1:${dashboard.port}`);
  });

  it('GET /api/projects devolve a varredura em JSON', async () => {
    const res = await get('/api/projects');
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^application\/json/);
    const scan = JSON.parse(res.body) as Scan;
    expect(scan.root).toBe(join(base, 'projetos'));
    expect(scan.projects.map((p) => [p.name, p.kind]).sort()).toEqual([
      ['com bd', 'builderdev'],
      ['comum', 'sem-git'],
      ['repo', 'git'],
    ]);
    expect(scan.projects.find((p) => p.name === 'repo')!.git!.lastCommit!.subject).toBe('feat: início');
  });

  it('aceita localhost:<porta> no Host e recusa outros com 403', async () => {
    expect((await get('/api/projects', { host: `localhost:${dashboard.port}` })).status).toBe(200);
    expect((await get('/api/projects', { host: 'evil.com' })).status).toBe(403);
    expect((await get('/', { host: `evil.com:${dashboard.port}` })).status).toBe(403);
    expect((await get('/', { host: '127.0.0.1:1' })).status).toBe(403);
  });

  it('só aceita GET e POST; rota de escrita só aceita POST', async () => {
    const res = await get('/', { method: 'DELETE' });
    expect(res.status).toBe(405);
    expect(res.headers.allow).toBe('GET, POST');
    expect((await get('/api/projects', { method: 'PUT' })).status).toBe(405);
    const write = await get('/api/projects/com%20bd/plans/novo/phases/f2/approve');
    expect(write.status).toBe(405);
    expect(write.headers.allow).toBe('POST');
  });

  it('a página traz o token desta execução; arquivos que não são a página, não', async () => {
    expect((await get('/')).body).toContain(`<meta name="builderdev-token" content="${dashboard.token}" />`);
    expect((await get('/qualquer/coisa')).body).toContain(dashboard.token);
    expect((await get('/app.js')).body).not.toContain(dashboard.token);
    expect(dashboard.token.length).toBeGreaterThanOrEqual(32);
  });

  it('POST sem token, com token errado, Origin de outro site ou Host diferente dá 403 sem detalhe', async () => {
    const path = '/api/projects/com%20bd/plans/antigo/meta';
    const body = { priority: 'alta' };
    const port = dashboard.port;
    for (const [what, res] of [
      ['sem token', await post(path, { token: null, body })],
      // Troca o último caractere por outro, sempre diferente (com "x" fixo, 1 em 64 tokens terminaria igual).
      ['token errado', await post(path, { token: `${dashboard.token.slice(0, -1)}${dashboard.token.endsWith('x') ? 'y' : 'x'}`, body })],
      ['token de outro tamanho', await post(path, { token: 'abc', body })],
      ['sem Origin', await post(path, { origin: null, body })],
      ['Origin de outro site', await post(path, { origin: 'http://evil.com', body })],
      ['Origin com a porta errada', await post(path, { origin: 'http://127.0.0.1:1', body })],
      ['Origin https', await post(path, { origin: `https://127.0.0.1:${port}`, body })],
      ['Origin de outro host local', await post(path, { origin: `http://localhost:${port}`, body })],
      ['Host diferente', await post(path, { host: `evil.com:${port}`, origin: `http://evil.com:${port}`, body })],
    ] as const) {
      expect(res.status, what).toBe(403);
      expect(res.body, what).not.toMatch(/token|origin/i);
    }
    expect(readFileSync(join(base, 'projetos', 'com bd', '.dev/plans/antigo.md'), 'utf8')).not.toContain('priority:');
  });

  it('POST com Host, Origin e token certos executa', async () => {
    // Fase pendente: chega à rota, que recusa com 409.
    const pending = await post('/api/projects/com%20bd/plans/novo/phases/f2/approve');
    expect(pending.status).toBe(409);
    expect(JSON.parse(pending.body).error).toMatch(/pendente/);
    // Corpo que não é JSON: 400.
    expect((await post('/api/projects/com%20bd/plans/antigo/meta', { body: '{x' })).status).toBe(400);
    // localhost também vale, com o Origin correspondente.
    const res = await post('/api/projects/com%20bd/plans/antigo/meta', { host: `localhost:${dashboard.port}`, body: { priority: 'alta' } });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ changed: true, priority: 'alta' });
    expect(readFileSync(join(base, 'projetos', 'com bd', '.dev/plans/antigo.md'), 'utf8')).toContain('priority: alta');
    expect((await post('/api/nada')).status).toBe(404);
  });

  it('serve os arquivos da UI com o tipo pela extensão', async () => {
    const js = await get('/app.js');
    expect(js.status).toBe(200);
    expect(js.type).toMatch(/^text\/javascript/);
    expect(js.body).toContain('console.log');
    expect((await get('/styles.css')).type).toMatch(/^text\/css/);
    expect((await get('/sub/x.svg')).type).toBe('image/svg+xml');
    expect((await get('/')).body).toContain('painel');
  });

  it('não sai de uiDir', async () => {
    for (const path of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/sub/..%2f..%2fpackage.json', '/..%5cpackage.json']) {
      const res = await get(path);
      expect(res.body, path).not.toContain('segredo');
      expect(res.body, path).toContain('painel');
    }
  });

  it('caminho desconhecido devolve o index.html', async () => {
    const res = await get('/qualquer/coisa');
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^text\/html/);
    expect(res.body).toContain('painel');
  });

  it('rota de API desconhecida recebe 404', async () => {
    expect((await get('/api/nada')).status).toBe(404);
  });

  it('GET /api/projects/<nome> devolve o card e os planos, do mais recente ao mais antigo', async () => {
    const res = await get('/api/projects/com%20bd');
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/^application\/json/);
    const page = JSON.parse(res.body) as ProjectPage;
    expect(page.project).toMatchObject({ name: 'com bd', kind: 'builderdev', error: null });
    expect(page.project.git!.lastCommit!.subject).toBe('feat: entrega da f1');
    expect(page.plans.map((p) => [p.id, p.created, `${p.done}/${p.total}`])).toEqual([
      ['novo', '2026-09-01', '1/2'],
      ['antigo', '2026-01-01', '0/1'],
    ]);

    // Projeto sem BuilderDev também tem página, sem planos.
    const repo = JSON.parse((await get('/api/projects/repo')).body) as ProjectPage;
    expect(repo).toMatchObject({ project: { name: 'repo', kind: 'git' }, plans: [] });
  });

  it('GET /api/projects/<nome>/plans/<id> devolve o planView', async () => {
    const res = await get('/api/projects/com%20bd/plans/novo');
    expect(res.status).toBe(200);
    const view = JSON.parse(res.body) as PlanView;
    expect(view).toMatchObject({ id: 'novo', title: 'Plano novo', done: 1, total: 2 });
    expect(view.phases.map((p) => [p.id, p.status, p.commits.map((c) => c.subject)])).toEqual([
      ['f1', 'concluida', ['feat: entrega da f1']],
      ['f2', 'pendente', []],
    ]);
    expect(view.phases[0]!.sections.objective).toBe('Texto exclusivo da f1.');
  });

  it('projeto ou plano desconhecido recebe 404 com a mensagem em JSON', async () => {
    for (const path of ['/api/projects/nada', '/api/projects/nada/plans/novo', '/api/projects/com%20bd/plans/nada', '/api/projects/repo/plans/x', '/api/projects/comum/plans/x']) {
      const res = await get(path);
      expect(res.status, path).toBe(404);
      expect(res.type, path).toMatch(/^application\/json/);
      expect(JSON.parse(res.body).error, path).toBeTruthy();
    }
    expect(JSON.parse((await get('/api/projects/com%20bd/plans/nada')).body).error).toMatch(/existentes: antigo, novo/);
  });

  it('o nome nunca vira caminho: .., %2e%2e, barras codificadas e codificação inválida recebem 404', async () => {
    for (const path of [
      '/api/projects/%2e%2e',
      '/api/projects/%2E%2E/plans/novo',
      '/api/projects/..',
      '/api/projects/.',
      '/api/projects/%2e%2e%2fprojetos',
      '/api/projects/..%5cpackage.json',
      '/api/projects/com%20bd%2f..%2f..',
      '/api/projects/%E0%A4%A',
      '/api/projects/com%20bd/plans/..%2f..%2fpackage',
      '/api/projects/com%20bd/plans/..%5cpackage',
      '/api/projects/com%20bd/extra',
    ]) {
      const res = await get(path);
      expect(res.status, path).toBe(404);
      expect(res.body, path).not.toContain('segredo');
    }
  });

  it('POST .../approve e .../reject dão 403 dentro de sessão de agente (CLAUDECODE e ANTIGRAVITY_AGENT)', async () => {
    const bd = join(base, 'projetos', 'com bd');
    commit(bd, 'feat: entrega f2 para trava', 'novo/f2');
    for (const key of AGENT_ENV) {
      const srv = await startServer({ root: join(base, 'projetos'), port: 0, uiDir: join(base, 'ui'), env: { [key]: '1' }, configDir: join(base, 'config') });
      try {
        const headers = {
          host: `127.0.0.1:${srv.port}`,
          origin: `http://127.0.0.1:${srv.port}`,
          'x-builderdev-token': srv.token,
          'content-type': 'application/json',
        };
        const reqPost = (p: string, b: unknown) =>
          new Promise<Reply>((resolve, reject) => {
            const req = request({ host: '127.0.0.1', port: srv.port, path: p, method: 'POST', headers }, (res) => {
              let out = '';
              res.setEncoding('utf8');
              res.on('data', (c: string) => (out += c));
              res.on('end', () => resolve({ status: res.statusCode!, type: String(res.headers['content-type']), body: out, headers: res.headers }));
            });
            req.on('error', reject);
            req.end(JSON.stringify(b));
          });
        expect((await reqPost('/api/projects/com%20bd/plans/novo/phases/f2/approve', {})).status, key).toBe(403);
        expect((await reqPost('/api/projects/com%20bd/plans/novo/phases/f2/reject', { motivo: 'x' })).status, key).toBe(403);
      } finally {
        await srv.close();
      }
    }
  });

  it('a porta ocupada rejeita com EADDRINUSE', async () => {
    await expect(startServer({ root: base, port: dashboard.port, uiDir: base })).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });
});
