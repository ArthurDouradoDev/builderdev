import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Scan } from '../../src/dashboard/scan';
import { type DashboardServer, startServer } from '../../src/dashboard/server';
import { buildExplorerSpec, buildTerminalSpec, validateTargetPath } from '../../src/desktop/launch';
import { createUpdater } from '../../src/desktop/updater';
import { defaultRootDir, type UserConfig } from '../../src/user-config';

let base: string;
let uiDir: string;
let configDir: string;
let rootA: string;
let rootB: string;
let server: DashboardServer;
let lastNotifiedConfig: UserConfig | null = null;

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-cfgapi-'));
  uiDir = join(base, 'ui');
  configDir = join(base, 'config');
  rootA = join(base, 'raiz A');
  rootB = join(base, 'raiz B');
  mkdirSync(uiDir, { recursive: true });
  mkdirSync(join(rootA, 'proj-a'), { recursive: true });
  mkdirSync(join(rootB, 'proj-b'), { recursive: true });
  writeFileSync(join(uiDir, 'index.html'), '<!doctype html><title>BuilderDev</title>');

  server = await startServer({
    root: rootA,
    port: 0,
    uiDir,
    env: {},
    configDir,
    onConfigChange: (cfg) => {
      lastNotifiedConfig = cfg;
    },
  });
});

afterAll(async () => {
  await server?.close();
  rmSync(base, { recursive: true, force: true });
});

interface Reply {
  status: number;
  body: string;
}

function sendReq(
  path: string,
  {
    method = 'GET',
    host,
    origin,
    token,
    body,
  }: { method?: string; host?: string; origin?: string | null; token?: string | null; body?: unknown } = {},
): Promise<Reply> {
  const effectiveHost = host ?? `127.0.0.1:${server.port}`;
  const headers: Record<string, string> = { host: effectiveHost };
  if (method === 'POST') {
    headers['content-type'] = 'application/json';
    const o = origin === undefined ? `http://${effectiveHost}` : origin;
    const t = token === undefined ? server.token : token;
    if (o !== null) headers.origin = o;
    if (t !== null) headers['x-builderdev-token'] = t;
  }
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path, method, headers }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (data += chunk));
      res.on('end', () => resolve({ status: res.statusCode!, body: data }));
    });
    req.on('error', reject);
    req.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });
}

describe('GET/POST /api/config e helpers desktop', () => {
  it('GET /api/config devolve a config atual mais defaultRootDir', async () => {
    const res = await sendReq('/api/config');
    expect(res.status).toBe(200);
    const json = JSON.parse(res.body) as UserConfig & { defaultRootDir: string };
    expect(json.defaultRootDir).toBe(defaultRootDir());
    expect(json.onboardingDone).toBe(false);
    expect(json.wipLimit).toEqual({ foco: 2, ativo: 3 });
  });

  it('POST /api/config recusa sem token, token errado, Origin ou Host inválido (403)', async () => {
    const body = { theme: 'dark' };
    expect((await sendReq('/api/config', { method: 'POST', token: null, body })).status).toBe(403);
    expect((await sendReq('/api/config', { method: 'POST', token: 'errado', body })).status).toBe(403);
    expect((await sendReq('/api/config', { method: 'POST', origin: null, body })).status).toBe(403);
    expect((await sendReq('/api/config', { method: 'POST', origin: 'http://evil.com', body })).status).toBe(403);
    expect(
      (await sendReq('/api/config', { method: 'POST', host: `evil.com:${server.port}`, origin: `http://evil.com:${server.port}`, body }))
        .status,
    ).toBe(403);
  });

  it('POST /api/config valida tipos, pasta inexistente/arquivo e wipLimit (400/422)', async () => {
    const fileAsRoot = join(base, 'arquivo.txt');
    writeFileSync(fileAsRoot, 'x');

    for (const [label, body, expected] of [
      ['corpo vazio', {}, 400],
      ['array', [], 400],
      ['rootDir numérico', { rootDir: 123 }, 400],
      ['rootDir vazio', { rootDir: '   ' }, 422],
      ['pasta inexistente', { rootDir: join(base, 'nao-existe') }, 422],
      ['arquivo em vez de pasta', { rootDir: fileAsRoot }, 422],
      ['theme inválido', { theme: 'azul' }, 422],
      ['editor inválido', { editor: 'notepad' }, 422],
      ['terminal inválido', { terminal: 'cmd' }, 422],
      ['wipLimit não objeto', { wipLimit: 2 }, 400],
      ['wipLimit vazio', { wipLimit: {} }, 400],
      ['wipLimit foco 0', { wipLimit: { foco: 0 } }, 422],
      ['wipLimit ativo decimal', { wipLimit: { ativo: 1.5 } }, 422],
    ] as const) {
      const res = await sendReq('/api/config', { method: 'POST', body });
      expect(res.status, label).toBe(expected);
    }
  });

  it('POST /api/config persiste alterações, aciona setRoot quando rootDir muda e GET /api/projects reflete', async () => {
    const before = JSON.parse((await sendReq('/api/projects')).body) as Scan;
    expect(before.root).toBe(rootA);
    expect(before.projects.map((p) => p.name)).toEqual(['proj-a']);

    const postRes = await sendReq('/api/config', {
      method: 'POST',
      body: {
        rootDir: rootB,
        onboardingDone: true,
        theme: 'dark',
        railCollapsed: true,
        wipLimit: { foco: 1, ativo: 4 },
        editor: 'cursor',
        terminal: 'powershell',
        openAtLogin: true,
      },
    });
    expect(postRes.status).toBe(200);
    const updated = JSON.parse(postRes.body) as UserConfig & { defaultRootDir: string };
    expect(updated).toMatchObject({
      rootDir: rootB,
      onboardingDone: true,
      theme: 'dark',
      railCollapsed: true,
      wipLimit: { foco: 1, ativo: 4 },
      editor: 'cursor',
      terminal: 'powershell',
      openAtLogin: true,
      defaultRootDir: defaultRootDir(),
    });
    expect(lastNotifiedConfig).toMatchObject({ rootDir: rootB, onboardingDone: true });

    const persisted = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
    expect(persisted.rootDir).toBe(rootB);
    expect(persisted.onboardingDone).toBe(true);

    const after = JSON.parse((await sendReq('/api/projects')).body) as Scan;
    expect(after.root).toBe(rootB);
    expect(after.projects.map((p) => p.name)).toEqual(['proj-b']);

    // setRoot direto também troca a raiz e invalida cache pendente.
    server.setRoot(rootA);
    const back = JSON.parse((await sendReq('/api/projects')).body) as Scan;
    expect(back.root).toBe(rootA);
    expect(back.projects.map((p) => p.name)).toEqual(['proj-a']);
  });

  it('launch.ts valida caminhos absolutos existentes (incluindo espaços) e updater fica desligado', async () => {
    expect(() => validateTargetPath('relativo')).toThrow(/absoluto/);
    expect(() => validateTargetPath(join(base, 'inexistente'))).toThrow(/não encontrado/);
    expect(() => validateTargetPath(`${rootA}\0`)).toThrow(/inválido/);
    expect(validateTargetPath(rootA)).toBe(rootA);

    if (process.platform === 'win32') {
      expect(buildExplorerSpec(rootA, 'win32')).toMatchObject({ args: [rootA] });
      expect(buildTerminalSpec(rootA, 'powershell', process.env, 'win32')).toMatchObject({
        args: ['-NoExit'],
        cwd: rootA,
      });
    }

    const updater = createUpdater({ enabled: true });
    expect(updater.getState().enabled).toBe(false);
    expect((await updater.checkForUpdates()).status).toBe('disabled');
    updater.dispose();
  });
});
