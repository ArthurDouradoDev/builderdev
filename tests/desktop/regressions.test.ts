import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type DashboardServer, startServer } from '../../src/dashboard/server';
import { buildEditorSpec, spawnDetached, validateTargetPath } from '../../src/desktop/launch';
import { trayTooltip } from '../../src/desktop/tray';
import type { UserConfig } from '../../src/user-config';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');

let base: string;
let configDir: string;
let rootA: string;
let server: DashboardServer;

function cleanDesktopEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...extra };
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
): Promise<{ status: number; body: string }> {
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

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-qa-reg-'));
  const uiDir = join(base, 'ui');
  configDir = join(base, 'cfg');
  rootA = join(base, 'raiz');
  mkdirSync(uiDir, { recursive: true });
  mkdirSync(rootA, { recursive: true });
  writeFileSync(join(uiDir, 'index.html'), '<!doctype html><title>BuilderDev</title>');

  server = await startServer({ root: rootA, port: 0, uiDir, env: {}, configDir });
});

afterAll(async () => {
  await server?.close();
  rmSync(base, { recursive: true, force: true });
});

describe('regressões de config API, launch e trayTooltip', () => {
  it('trayTooltip formata singular e plural corretamente', () => {
    expect(trayTooltip(0)).toBe('BuilderDev · 0 aguardando você');
    expect(trayTooltip(1)).toBe('BuilderDev · 1 aguardando você');
    expect(trayTooltip(3)).toBe('BuilderDev · 3 aguardando você');
  });

  it('GET /api/config recusa Host inválido (403) e POST aceita localhost:<porta> com Origin correspondente', async () => {
    expect((await sendReq('/api/config', { host: `evil.com:${server.port}` })).status).toBe(403);
    const ok = await sendReq('/api/config', {
      method: 'POST',
      host: `localhost:${server.port}`,
      body: { theme: 'light' },
    });
    expect(ok.status).toBe(200);
    expect((JSON.parse(ok.body) as UserConfig).theme).toBe('light');
  });

  it('POST /api/config recusa wipLimit negativo, mantém atomicidade em patch misto e trata rootDir com null byte sem 500', async () => {
    const valid = await sendReq('/api/config', { method: 'POST', body: { wipLimit: { foco: 3, ativo: 4 } } });
    expect(valid.status).toBe(200);

    expect((await sendReq('/api/config', { method: 'POST', body: { wipLimit: { foco: -1 } } })).status).toBe(422);
    expect((await sendReq('/api/config', { method: 'POST', body: { wipLimit: { foco: 5, ativo: 0 } } })).status).toBe(422);

    const saved = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
    expect(saved.wipLimit).toEqual({ foco: 3, ativo: 4 });

    const nullRoot = await sendReq('/api/config', { method: 'POST', body: { rootDir: `${rootA}\0evil` } });
    expect(nullRoot.status).toBe(422);
  });

  it('launch.ts rejeita entradas inválidas e spawnDetached trata executável inexistente sem lançar', async () => {
    expect(() => validateTargetPath('')).toThrow(/inválido/);
    expect(() => validateTargetPath(42)).toThrow(/esperado texto/);
    expect(() => buildEditorSpec(rootA, 'zed', { PATH: '' }, 'win32')).toThrow(/não encontrado/);
    const outcome = await spawnDetached({ command: join(base, 'bin-inexistente-xyz.exe'), args: [] });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBeTruthy();
  });
});

describe('regressões de segurança, instância única, navegação externa e bandeja no Electron', { timeout: 60_000 }, () => {
  it('bloqueia links externos/file://, valida IPC negativo, bloqueia approve sob ANTIGRAVITY_AGENT=1, oculta janela com pendência e garante instância única', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const e2eBase = mkdtempSync(join(tmpdir(), 'builderdev-qa-elec-'));
    const cfg = join(e2eBase, 'cfg');
    const rootZero = join(e2eBase, 'root-zero');
    const rootOne = join(e2eBase, 'root-one');
    mkdirSync(cfg, { recursive: true });
    mkdirSync(join(rootZero, 'vazio'), { recursive: true });

    const repo = join(rootOne, 'com-entrega');
    mkdirSync(repo, { recursive: true });
    git(repo, 'init', '-q', '-b', 'main');
    mkdirSync(join(repo, '.dev'), { recursive: true });
    writeFileSync(
      join(repo, '.dev/builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2000-01-01', approval_since: '2000-01-01', managed: {} }),
    );
    writePlan(repo, 'demo', planSource('demo', [{ id: 'f1' }]));
    git(repo, 'add', '-A');
    commit(repo, 'chore: base');
    commit(repo, 'feat: entrega f1', 'demo/f1');

    writeFileSync(join(cfg, 'config.json'), JSON.stringify({ rootDir: rootZero, onboardingDone: true }));

    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: cfg, ANTIGRAVITY_AGENT: '1' });
    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env,
    });

    try {
      const page = await app.firstWindow();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.waitForLoadState('networkidle');
      const localUrl = page.url();
      expect(localUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);

      // Temas claro e escuro carregam sem erro de runtime.
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.emulateMedia({ colorScheme: 'light' });
      expect(pageErrors).toEqual([]);

      // Ícones empacotados são carregáveis pelo nativeImage e título é travado contra alteração pelo renderer.
      await page.evaluate(() => {
        (globalThis as unknown as { document: { title: string } }).document.title = 'Alterado';
      });
      const iconsAndTitle = await app.evaluate(({ BrowserWindow, nativeImage }) => {
        const win = BrowserWindow.getAllWindows()[0]!;
        const icons = ['assets/icons/icon.ico', 'assets/icons/icon.png', 'assets/icons/tray.png'].map((p) => ({
          p,
          empty: nativeImage.createFromPath(p).isEmpty(),
        }));
        return { title: win.getTitle(), icons };
      });
      expect(iconsAndTitle.title).toBe('BuilderDev');
      expect(iconsAndTitle.icons.every((i) => !i.empty)).toBe(true);

      // Interceptar shell.openExternal para validar navegação externa sem abrir o navegador real da máquina.
      await app.evaluate(({ shell }) => {
        const g = globalThis as unknown as { __qaOpened?: string[] };
        g.__qaOpened = [];
        shell.openExternal = async (u: string) => {
          g.__qaOpened!.push(u);
        };
      });

      const winOpen = await page.evaluate(() => {
        const w = globalThis as unknown as { open: (u: string) => unknown; location: { origin: string } };
        return {
          externalNull: w.open('https://example.com/popup') === null,
          sameOriginNull: w.open(`${w.location.origin}/#/`) === null,
        };
      });
      expect(winOpen).toEqual({ externalNull: true, sameOriginNull: true });

      await page.evaluate(() => {
        const doc = (globalThis as unknown as {
          document: {
            createElement: (tag: string) => { id: string; href: string; click: () => void };
            body: { appendChild: (el: unknown) => void };
          };
        }).document;
        const ext = doc.createElement('a');
        ext.id = 'qa-ext';
        ext.href = 'https://example.com/link';
        doc.body.appendChild(ext);
        ext.click();

        const localFile = doc.createElement('a');
        localFile.id = 'qa-file';
        localFile.href = 'file:///C:/Windows/win.ini';
        doc.body.appendChild(localFile);
        localFile.click();
      });
      await page.waitForTimeout(200);
      expect(page.url()).toBe(localUrl);

      const opened = await app.evaluate(() => (globalThis as unknown as { __qaOpened: string[] }).__qaOpened);
      expect(opened).toEqual(['https://example.com/popup', 'https://example.com/link']);

      // IPC negativos via preload.
      const ipcNeg = await page.evaluate(async (validDir: string) => {
        const g = globalThis as unknown as {
          builderdevDesktop: {
            showInExplorer: (p: unknown) => Promise<{ ok: boolean; error?: string }>;
            openInEditor: (p: unknown, e?: unknown) => Promise<{ ok: boolean; error?: string }>;
            openInTerminal: (p: unknown, t?: unknown) => Promise<{ ok: boolean; error?: string }>;
            setAutoLaunch: (v: unknown) => Promise<unknown>;
          };
        };
        const d = g.builderdevDesktop;
        let autoErr = '';
        try {
          await d.setAutoLaunch('nao');
        } catch (err) {
          autoErr = String(err);
        }
        return {
          relExplorer: await d.showInExplorer('relativo'),
          missingExplorer: await d.showInExplorer('C:\\nao-existe-qa-12345'),
          nullExplorer: await d.showInExplorer(`${validDir}\0bad`),
          badEditor: await d.openInEditor(validDir, 'vim'),
          badTerminal: await d.openInTerminal(validDir, 'bash'),
          autoErr,
        };
      }, rootZero);
      expect(ipcNeg.relExplorer.ok).toBe(false);
      expect(ipcNeg.missingExplorer.ok).toBe(false);
      expect(ipcNeg.nullExplorer.ok).toBe(false);
      expect(ipcNeg.badEditor.ok).toBe(false);
      expect(ipcNeg.badTerminal.ok).toBe(false);
      expect(ipcNeg.autoErr).toMatch(/booleano/);

      // Troca rootDir para rootOne (1 entrega aguardando validação) e tenta aprovar sob ANTIGRAVITY_AGENT=1 (403).
      const postStatuses = await page.evaluate(async (nextRoot: string) => {
        const doc = (globalThis as unknown as {
          document: { querySelector: (s: string) => { content?: string } | null };
        }).document;
        const token = doc.querySelector('meta[name="builderdev-token"]')?.content ?? '';
        const cfgRes = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
          body: JSON.stringify({ rootDir: nextRoot }),
        });
        const approveRes = await fetch('/api/projects/com-entrega/plans/demo/phases/f1/approve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
          body: JSON.stringify({}),
        });
        return { cfgStatus: cfgRes.status, approveStatus: approveRes.status };
      }, rootOne);
      expect(postStatuses).toEqual({ cfgStatus: 200, approveStatus: 403 });

      await page.waitForTimeout(800);

      // Com 1 pendência, fechar a janela oculta em vez de encerrar.
      const afterClose = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]!;
        win.close();
        return { count: BrowserWindow.getAllWindows().length, destroyed: win.isDestroyed(), visible: win.isVisible() };
      });
      expect(afterClose).toEqual({ count: 1, destroyed: false, visible: false });

      // Segunda instância com mesmo BUILDERDEV_CONFIG_DIR encerra e reabre a janela oculta.
      const second = spawnSync(electronExecutable, [mainEntry], { env, encoding: 'utf8', timeout: 15_000 });
      expect(second.status).toBe(0);
      await page.waitForTimeout(400);
      const afterSecond = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]!;
        return { count: BrowserWindow.getAllWindows().length, visible: win.isVisible() };
      });
      expect(afterSecond).toEqual({ count: 1, visible: true });
    } finally {
      await app.close();
      rmSync(e2eBase, { recursive: true, force: true });
    }
  });

  it('encerra o processo ao fechar a janela quando não há entregas aguardando', async () => {
    const e2eBase = mkdtempSync(join(tmpdir(), 'builderdev-qa-quit-'));
    const cfg = join(e2eBase, 'cfg');
    const rootZero = join(e2eBase, 'root-zero');
    mkdirSync(cfg, { recursive: true });
    mkdirSync(join(rootZero, 'vazio'), { recursive: true });
    writeFileSync(join(cfg, 'config.json'), JSON.stringify({ rootDir: rootZero, onboardingDone: true }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: cfg }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(400);

      const exitPromise = new Promise<number | null>((resolve) => {
        app.process().once('exit', (code) => resolve(code));
      });
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]!.close();
      });
      const exitCode = await Promise.race([
        exitPromise,
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout esperando app encerrar')), 10_000)),
      ]);
      expect(exitCode).toBe(0);
    } finally {
      await app.close().catch(() => {});
      rmSync(e2eBase, { recursive: true, force: true });
    }
  });
});
