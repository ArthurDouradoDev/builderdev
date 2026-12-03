import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { Scan } from '../../src/dashboard/scan';
import type { UserConfig } from '../../src/user-config';

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');

let tempBase: string;

afterAll(() => {
  if (tempBase) rmSync(tempBase, { recursive: true, force: true });
});

describe('casca desktop Electron (_electron)', { timeout: 60_000 }, () => {
  it('sobe o servidor em 127.0.0.1:<porta>, isola o renderer, expõe builderdevDesktop e troca rootDir via /api/config', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    tempBase = mkdtempSync(join(tmpdir(), 'builderdev-e2e-desktop-'));
    const configDir = join(tempBase, 'config');
    const rootA = join(tempBase, 'projetos A');
    const rootB = join(tempBase, 'projetos B');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootA, 'alpha'), { recursive: true });
    mkdirSync(join(rootB, 'beta com espaco'), { recursive: true });

    // Começa com onboardingDone: false e rootA configurado.
    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir: rootA, onboardingDone: false }, null, 2),
      'utf8',
    );

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) env[k] = v;
    }
    delete env.ELECTRON_RUN_AS_NODE;
    env.BUILDERDEV_CONFIG_DIR = configDir;

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env,
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');

      // URL do servidor local (porta != 0) e query de onboarding.
      const url = page.url();
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?onboarding=1$/);
      const port = Number(new URL(url).port);
      expect(port).toBeGreaterThan(0);

      // Título da janela Electron e propriedades de segurança da BrowserWindow.
      const windowMeta = await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]!;
        const wc = win.webContents as unknown as {
          getLastWebPreferences: () => {
            contextIsolation?: boolean;
            sandbox?: boolean;
            nodeIntegration?: boolean;
            webSecurity?: boolean;
          };
        };
        const prefs = wc.getLastWebPreferences();
        return {
          title: win.getTitle(),
          contextIsolation: prefs.contextIsolation,
          sandbox: prefs.sandbox,
          nodeIntegration: prefs.nodeIntegration,
          webSecurity: prefs.webSecurity,
        };
      });
      expect(windowMeta).toEqual({
        title: 'BuilderDev',
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      });

      // Isolamento do renderer e presença apenas da ponte mínima `window.builderdevDesktop`.
      const bridgeState = await page.evaluate(() => {
        const g = globalThis as unknown as Record<string, unknown>;
        const bridge = g.builderdevDesktop as Record<string, unknown> | undefined;
        return {
          hasRequire: typeof g.require !== 'undefined',
          hasProcess: typeof g.process !== 'undefined',
          hasBuffer: typeof g.Buffer !== 'undefined',
          isDesktop: bridge?.isDesktop,
          platform: bridge?.platform,
          keys: bridge ? Object.keys(bridge).sort() : [],
        };
      });
      expect(bridgeState.hasRequire).toBe(false);
      expect(bridgeState.hasProcess).toBe(false);
      expect(bridgeState.hasBuffer).toBe(false);
      expect(bridgeState.isDesktop).toBe(true);
      expect(bridgeState.platform).toBe(process.platform);
      expect(bridgeState.keys).toEqual([
        'getAppInfo',
        'isDesktop',
        'openInEditor',
        'openInTerminal',
        'pickFolder',
        'platform',
        'setAutoLaunch',
        'showInExplorer',
      ]);

      // Chamada IPC getAppInfo.
      const appInfo = await page.evaluate(async () => {
        const g = globalThis as unknown as {
          builderdevDesktop: { getAppInfo: () => Promise<{ name: string; configDir: string }> };
        };
        return g.builderdevDesktop.getAppInfo();
      });
      expect(appInfo.name).toBe('BuilderDev');
      expect(appInfo.configDir).toBe(configDir);

      // Troca de rootDir + conclusão do onboarding via /api/config usando o token da página.
      const swapResult = await page.evaluate(
        async ({ nextRoot, invalidRoot }: { nextRoot: string; invalidRoot: string }) => {
          const doc = (globalThis as unknown as {
            document: { querySelector: (s: string) => { content?: string } | null };
          }).document;
          const token = doc.querySelector('meta[name="builderdev-token"]')?.content ?? '';
          const beforeScan = (await (await fetch('/api/projects')).json()) as Scan;

          const badRes = await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
            body: JSON.stringify({ rootDir: invalidRoot }),
          });

          const postRes = await fetch('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
            body: JSON.stringify({ rootDir: nextRoot, onboardingDone: true }),
          });
          const postJson = (await postRes.json()) as UserConfig;
          const afterScan = (await (await fetch('/api/projects')).json()) as Scan;
          return {
            tokenPresent: token.length >= 32,
            beforeScan,
            badStatus: badRes.status,
            postStatus: postRes.status,
            postJson,
            afterScan,
          };
        },
        { nextRoot: rootB, invalidRoot: join(tempBase, 'nao-existe') },
      );

      expect(swapResult.tokenPresent).toBe(true);
      expect(swapResult.beforeScan.root).toBe(rootA);
      expect(swapResult.beforeScan.projects.map((p) => p.name)).toEqual(['alpha']);
      expect(swapResult.badStatus).toBe(422);
      expect(swapResult.postStatus).toBe(200);
      expect(swapResult.postJson.rootDir).toBe(rootB);
      expect(swapResult.postJson.onboardingDone).toBe(true);
      expect(swapResult.afterScan.root).toBe(rootB);
      expect(swapResult.afterScan.projects.map((p) => p.name)).toEqual(['beta com espaco']);

      const saved = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
      expect(saved.rootDir).toBe(rootB);
      expect(saved.onboardingDone).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('sobe sem travar quando rootDir configurado ainda não existe e aceita configuração depois', async () => {
    const base2 = mkdtempSync(join(tmpdir(), 'builderdev-e2e-missing-'));
    const configDir = join(base2, 'config');
    const missingRoot = join(base2, 'ainda-nao-existe');
    const validRoot = join(base2, 'projetos reais');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(validRoot, 'demo'), { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir: missingRoot, onboardingDone: false }), 'utf8');

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (v !== undefined) env[k] = v;
    }
    delete env.ELECTRON_RUN_AS_NODE;
    env.BUILDERDEV_CONFIG_DIR = configDir;

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env,
    });

    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');
      expect(page.url()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?onboarding=1$/);

      const res = await page.evaluate(async (target: string) => {
        const doc = (globalThis as unknown as {
          document: { querySelector: (s: string) => { content?: string } | null };
        }).document;
        const token = doc.querySelector('meta[name="builderdev-token"]')?.content ?? '';
        const before = (await (await fetch('/api/projects')).json()) as Scan;
        const post = await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-builderdev-token': token },
          body: JSON.stringify({ rootDir: target, onboardingDone: true }),
        });
        const after = (await (await fetch('/api/projects')).json()) as Scan;
        return { beforeProjects: before.projects, postStatus: post.status, after };
      }, validRoot);

      expect(res.beforeProjects).toEqual([]);
      expect(res.postStatus).toBe(200);
      expect(res.after.root).toBe(validRoot);
      expect(res.after.projects.map((p) => p.name)).toEqual(['demo']);
    } finally {
      await app.close();
      rmSync(base2, { recursive: true, force: true });
    }
  });
});
