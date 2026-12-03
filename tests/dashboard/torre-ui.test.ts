import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { _electron as electron, chromium } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { UserConfig } from '../../src/user-config';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');
const prototypeDir = join(process.cwd(), 'prototype');

const cleanupPaths: string[] = [];

afterAll(() => {
  for (const dir of cleanupPaths) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function cleanDesktopEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  delete env.ELECTRON_RUN_AS_NODE;
  return { ...env, ...extra };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function startPrototypeServer(): Promise<{ server: Server; url: string }> {
  return new Promise((done, fail) => {
    const server = createServer((req, res) => {
      const rawPath = (req.url ?? '/').split('?')[0] ?? '/';
      const file = resolve(prototypeDir, `.${rawPath === '/' ? '/torre/index.html' : rawPath}`);
      if (!file.startsWith(prototypeDir) || !existsSync(file)) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') return fail(new Error('invalid address'));
      done({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

// Tipagem mínima para código executado no browser via `page.evaluate` (tsconfig raiz não inclui lib DOM).
interface BrowserDoc {
  documentElement: { dataset: Record<string, string> };
  getElementById: (id: string) => BrowserEl | null;
  querySelector: (sel: string) => BrowserEl | null;
  querySelectorAll: (sel: string) => ArrayLike<BrowserEl>;
}
interface BrowserEl {
  textContent: string | null;
  disabled?: boolean;
  title?: string;
  getBoundingClientRect: () => { width: number; height: number };
}
interface BrowserWin {
  document: BrowserDoc;
  localStorage: { getItem: (k: string) => string | null };
  getComputedStyle: (el: BrowserEl) => {
    backgroundColor: string;
    color: string;
    borderRadius: string;
    outlineColor: string;
    getPropertyValue: (prop: string) => string;
  };
  addEventListener: (ev: string, fn: (e: { violatedDirective: string; blockedURI: string }) => void) => void;
  __csp?: string[];
}

describe('Torre de Controle Superfície (UI f2)', { timeout: 60_000 }, () => {
  it('onboarding, casca retrátil, rodapé, atividade, paleta, atalhos, temas e Configurações sem erros de console/CSP', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-ui-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootA = join(base, 'raiz-a');
    const rootB = join(base, 'raiz-b');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootA, 'repo-simples'), { recursive: true });
    git(join(rootA, 'repo-simples'), 'init', '-q', '-b', 'main');
    git(join(rootA, 'repo-simples'), 'commit', '-q', '--allow-empty', '-m', 'chore: init');

    const projBd = join(rootB, 'projeto-alpha');
    mkdirSync(projBd, { recursive: true });
    git(projBd, 'init', '-q', '-b', 'main');
    mkdirSync(join(projBd, '.dev'), { recursive: true });
    writeFileSync(
      join(projBd, '.dev', 'builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2026-12-01', approval_since: '2026-12-01', managed: {} }),
    );
    writePlan(projBd, 'v1', planSource('v1', [{ id: 'f1' }, { id: 'f2' }]));
    git(projBd, 'add', '-A');
    commit(projBd, 'chore: plano inicial');
    commit(projBd, 'feat: entrega f1', 'v1/f1');

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir: rootA, onboardingDone: false, theme: 'light', railCollapsed: false }, null, 2),
      'utf8',
    );

    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir });
    const app = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    try {
      const page = await app.firstWindow();
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await page.addInitScript(() => {
        const w = globalThis as unknown as BrowserWin;
        w.addEventListener('securitypolicyviolation', (e) => {
          w.__csp ??= [];
          w.__csp.push(`${e.violatedDirective}:${e.blockedURI}`);
        });
      });

      await page.waitForSelector('.app.onb-open #onb-root');
      expect(await page.inputValue('#onb-root')).toBe(rootA);
      expect(await page.locator('#onb-pick').isVisible()).toBe(true);

      // Conclui onboarding escolhendo rootB
      await page.fill('#onb-root', rootB);
      await page.click('#onb-done');
      await page.waitForSelector('.app:not(.onb-open)');
      expect(page.url()).not.toContain('onboarding=1');

      // Projetos da rootB aparecem no menu lateral e contador de entregas aparece em Agora
      await page.waitForSelector('#repos button[data-open-proj="projeto-alpha"]');
      expect(await page.textContent('#nav-count')).toBe('1');
      expect(await page.locator('.nav button', { hasText: 'Para você' }).count()).toBe(0);

      // Geometria da casca expandida e rodapé de agentes
      const shellMetrics = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const appEl = w.document.getElementById('app')!;
        const sideEl = w.document.getElementById('side')!;
        const barEl = w.document.querySelector('.bar')!;
        const dockEl = w.document.getElementById('dock')!;
        const delegateBtn = w.document.getElementById('dock-delegate')!;
        return {
          sideWidth: Math.round(sideEl.getBoundingClientRect().width),
          barHeight: Math.round(barEl.getBoundingClientRect().height),
          dockHeight: Math.round(dockEl.getBoundingClientRect().height),
          dockWidth: Math.round(dockEl.getBoundingClientRect().width),
          appWidth: Math.round(appEl.getBoundingClientRect().width),
          dockText: dockEl.textContent ?? '',
          delegateDisabled: Boolean(delegateBtn.disabled),
          delegateTitle: delegateBtn.title ?? '',
        };
      });
      expect(shellMetrics.sideWidth).toBe(248);
      expect(shellMetrics.barHeight).toBe(54);
      expect(shellMetrics.dockHeight).toBe(46);
      expect(shellMetrics.dockWidth).toBe(shellMetrics.appWidth);
      expect(shellMetrics.dockText).toContain('Nenhum agente rodando');
      expect(shellMetrics.dockText).toContain('MCPs: Fase 2');
      expect(shellMetrics.delegateDisabled).toBe(true);
      expect(shellMetrics.delegateTitle).toBe('Delegação via ACP chega na Fase 2');

      // Clicar em + Delegar desabilitado mostra aviso explicativo
      await page.click('.dock-tip-wrap', { force: true });
      await page.waitForSelector('#toast.on');
      expect(await page.textContent('#toast-t')).toBe('Delegação via ACP chega na Fase 2');

      // Recolhe para trilho de 64 px com '[' e confirma persistência local + /api/config
      await page.keyboard.press('[');
      await page.waitForSelector('.app.rail');
      await page.waitForTimeout(220);
      const railMetrics = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return {
          railWidth: Math.round(w.document.getElementById('rail')!.getBoundingClientRect().width),
          dockWidth: Math.round(w.document.getElementById('dock')!.getBoundingClientRect().width),
          appWidth: Math.round(w.document.getElementById('app')!.getBoundingClientRect().width),
          storedRail: w.localStorage.getItem('bd.rail'),
          hasTips: w.document.querySelectorAll('#rail button[data-tip]').length,
          hasDuplicateTitle: w.document.querySelectorAll('#rail button[title]').length,
        };
      });
      expect(railMetrics.railWidth).toBe(64);
      expect(railMetrics.dockWidth).toBe(railMetrics.appWidth);
      expect(railMetrics.storedRail).toBe('1');
      expect(railMetrics.hasTips).toBeGreaterThanOrEqual(8);
      expect(railMetrics.hasDuplicateTitle).toBe(0);

      // Expande de volta clicando no logo do trilho
      await page.click('#rail .logo-btn');
      await page.waitForSelector('.app:not(.rail)');
      expect(await page.evaluate(() => (globalThis as unknown as BrowserWin).localStorage.getItem('bd.rail'))).toBe('0');

      // Sininho de Atividade lista entrega real e navega para o plano
      await page.waitForSelector('#act-dot:not([hidden])');
      await page.click('#act-btn');
      await page.waitForSelector('.app.act-open #act-list li');
      expect(await page.textContent('#act-list')).toContain('v1/f1');
      await page.click('#act-list li');
      await page.waitForSelector('.page--plan');
      expect(await page.textContent('#crumb')).toContain('projeto-alpha');
      expect(await page.textContent('#crumb')).toContain('v1');

      // Atalho G C -> Carteira, e '[' dentro de input NÃO recolhe menu
      await page.keyboard.press('g');
      await page.keyboard.press('c');
      await page.waitForSelector('#v-carteira.on');
      await page.keyboard.press('/');
      await page.keyboard.type('[');
      expect(await page.inputValue('#cart-q')).toBe('[');
      expect(await page.locator('.app.rail').count()).toBe(0);

      // Modal Captura rápida (N) e Esc fecha
      await page.click('#crumb');
      await page.keyboard.press('n');
      await page.waitForSelector('.app.cap-open #cap-title');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.app:not(.cap-open)');

      // Paleta Ctrl+K abre, pesquisa e navega para Configurações
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.app.pal-open #pal-q');
      await page.fill('#pal-q', 'configuracoes');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#v-config.on');

      // Alternar tema para Escuro e Sistema
      await page.click('#v-config [data-theme="dark"]');
      await page.waitForFunction(() => (globalThis as unknown as BrowserWin).document.documentElement.dataset.theme === 'dark');
      const darkBg = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return w.getComputedStyle(w.document.getElementById('app')!).backgroundColor;
      });
      expect(darkBg).toBe('rgb(18, 18, 17)');

      await page.emulateMedia({ colorScheme: 'light' });
      await page.click('#v-config [data-theme="auto"]');
      await page.waitForFunction(() => (globalThis as unknown as BrowserWin).document.documentElement.dataset.theme === 'light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => (globalThis as unknown as BrowserWin).document.documentElement.dataset.theme === 'dark');

      // WIP Limit, Editor, Terminal e volta tema para Claro
      await page.click('#v-config [data-theme="light"]');
      await page.fill('#cfg-wip-foco', '4');
      await page.fill('#cfg-wip-ativo', '6');
      await page.click('#cfg-wip-save');
      await page.selectOption('#cfg-editor', 'zed');
      await page.selectOption('#cfg-terminal', 'powershell');
      await page.waitForTimeout(250);

      // Troca rootDir para rootA pela página Configurações e recarrega projetos imediatamente
      await page.fill('#cfg-root', rootA);
      await page.click('#cfg-root-save');
      await page.waitForSelector('#repos button[data-open-proj="repo-simples"]');

      // Botão nativo Escolher pasta… via Electron pickFolder() funciona e recarrega Scan
      expect(await page.locator('#cfg-root-pick').isVisible()).toBe(true);
      await app.evaluate(({ dialog }, picked: string) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] });
      }, rootB);
      await page.click('#cfg-root-pick');
      await page.waitForSelector('#repos button[data-open-proj="projeto-alpha"]');
      expect(await page.inputValue('#cfg-root')).toBe(rootB);

      // Volta para rootA via input manual
      await page.fill('#cfg-root', rootA);
      await page.click('#cfg-root-save');
      await page.waitForSelector('#repos button[data-open-proj="repo-simples"]');

      // Confirma que foco visível no app não usa laranja (--human)
      await page.focus('#act-btn');
      const outlineColor = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return w.getComputedStyle(w.document.getElementById('act-btn')!).outlineColor;
      });
      expect(outlineColor).not.toBe('rgb(207, 67, 12)');

      // Confirma persistência em config.json
      const saved = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
      expect(saved).toMatchObject({
        rootDir: rootA,
        onboardingDone: true,
        theme: 'light',
        railCollapsed: false,
        wipLimit: { foco: 4, ativo: 6 },
        editor: 'zed',
        terminal: 'powershell',
      });

      const recordedCsp = await page.evaluate(() => (globalThis as unknown as BrowserWin).__csp ?? []);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(recordedCsp).toEqual([]);
    } finally {
      await app.close();
    }

    // Reabre Electron para confirmar persistência de railCollapsed e ausência de onboarding
    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir: rootA, onboardingDone: true, theme: 'dark', railCollapsed: true }, null, 2),
      'utf8',
    );
    const app2 = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });
    try {
      const page2 = await app2.firstWindow();
      await page2.waitForSelector('.app.rail');
      await page2.waitForFunction(() => (globalThis as unknown as BrowserWin).document.documentElement.dataset.theme === 'dark');
      expect(page2.url()).not.toContain('onboarding=1');
      expect(await page2.locator('.app.onb-open').count()).toBe(0);
    } finally {
      await app2.close();
    }
  });

  it('paridade de tokens e geometria da casca com prototype/torre/ nos temas claro e escuro', async () => {
    const { server, url } = await startPrototypeServer();
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-parity-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootDir, 'demo'), { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir, onboardingDone: true, theme: 'light' }), 'utf8');

    const browser = await chromium.launch();
    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const protoCtx = await browser.newContext({ viewport: { width: 1320, height: 860 } });
      const protoPage = await protoCtx.newPage();
      const elecPage = await app.firstWindow();
      await elecPage.waitForSelector('#app');

      for (const theme of ['light', 'dark'] as const) {
        const expectedBg = theme === 'dark' ? 'rgb(18, 18, 17)' : 'rgb(235, 234, 230)';
        await protoPage.goto(`${url}/torre/index.html?study=0&theme=${theme}`);
        await protoPage.waitForFunction(
          (bg: string) => {
            const w = globalThis as unknown as BrowserWin;
            const appEl = w.document.getElementById('app');
            return appEl ? w.getComputedStyle(appEl).backgroundColor === bg : false;
          },
          expectedBg,
        );

        await elecPage.goto(`${new URL(elecPage.url()).origin}/?theme=${theme}`);
        await elecPage.waitForFunction(
          (bg: string) => {
            const w = globalThis as unknown as BrowserWin;
            const appEl = w.document.getElementById('app');
            return appEl ? w.getComputedStyle(appEl).backgroundColor === bg : false;
          },
          expectedBg,
        );

        const readSnapshot = async (p: typeof protoPage) =>
          p.evaluate(() => {
            const w = globalThis as unknown as BrowserWin;
            const appEl = w.document.getElementById('app')!;
            const surfaceEl = w.document.querySelector('.surface')!;
            const sideEl = w.document.getElementById('side')!;
            const barEl = w.document.querySelector('.bar')!;
            const dockEl = w.document.getElementById('dock')!;
            const csApp = w.getComputedStyle(appEl);
            const csSurf = w.getComputedStyle(surfaceEl);
            return {
              bg: csApp.backgroundColor,
              ink: csApp.color,
              surfaceBg: csSurf.backgroundColor,
              surfaceRadius: csSurf.borderRadius,
              sideW: Math.round(sideEl.getBoundingClientRect().width),
              barH: Math.round(barEl.getBoundingClientRect().height),
              dockH: Math.round(dockEl.getBoundingClientRect().height),
              humanVar: csApp.getPropertyValue('--human').trim(),
              aiVar: csApp.getPropertyValue('--ai').trim(),
              riskVar: csApp.getPropertyValue('--risk').trim(),
            };
          });

        const protoSnap = await readSnapshot(protoPage);
        const realSnap = await readSnapshot(elecPage as unknown as typeof protoPage);

        expect(realSnap.bg, `${theme} --bg`).toBe(protoSnap.bg);
        expect(realSnap.ink, `${theme} --ink`).toBe(protoSnap.ink);
        expect(realSnap.surfaceBg, `${theme} --surface`).toBe(protoSnap.surfaceBg);
        expect(realSnap.surfaceRadius, `${theme} radius`).toBe(protoSnap.surfaceRadius);
        expect(realSnap.sideW, `${theme} sidebar width`).toBe(protoSnap.sideW);
        expect(realSnap.barH, `${theme} topbar height`).toBe(protoSnap.barH);
        expect(realSnap.dockH, `${theme} dock height`).toBe(protoSnap.dockH);
        expect(realSnap.humanVar, `${theme} --human`).toBe(protoSnap.humanVar);
        expect(realSnap.aiVar, `${theme} --ai`).toBe(protoSnap.aiVar);
        expect(realSnap.riskVar, `${theme} --risk`).toBe(protoSnap.riskVar);
      }

      // Compara modo trilho recolhido (64 px), tela Configurações e Paleta (Ctrl K)
      await protoPage.goto(`${url}/torre/index.html?study=0&rail=1&view=config`);
      await elecPage.goto(`${new URL(elecPage.url()).origin}/?rail=1&view=config`);
      await elecPage.waitForSelector('.app.rail #v-config.on');

      const waitRail64 = (p: typeof protoPage) =>
        p.waitForFunction(() => {
          const w = globalThis as unknown as BrowserWin;
          const r = w.document.getElementById('rail');
          return r ? Math.round(r.getBoundingClientRect().width) === 64 : false;
        });
      await waitRail64(protoPage);
      await waitRail64(elecPage as unknown as typeof protoPage);

      const protoRailW = Math.round((await protoPage.locator('#rail').boundingBox())!.width);
      const realRailW = Math.round((await elecPage.locator('#rail').boundingBox())!.width);
      expect(realRailW).toBe(protoRailW);
      expect(realRailW).toBe(64);

      const protoCfgW = Math.round((await protoPage.locator('#cfg-nav').boundingBox())!.width);
      const realCfgW = Math.round((await elecPage.locator('#cfg-nav').boundingBox())!.width);
      expect(realCfgW).toBe(protoCfgW);

      await protoPage.keyboard.press('Control+k');
      await elecPage.keyboard.press('Control+k');
      const waitPalOpen = (p: typeof protoPage) =>
        p.waitForFunction(() => {
          const w = globalThis as unknown as BrowserWin;
          const el = w.document.getElementById('palette');
          if (!el) return false;
          const cs = w.getComputedStyle(el) as unknown as { opacity: string; transform: string };
          return cs.opacity === '1' && Math.round(el.getBoundingClientRect().width) === 560;
        });
      await waitPalOpen(protoPage);
      await waitPalOpen(elecPage as unknown as typeof protoPage);
      const protoPalW = Math.round((await protoPage.locator('#palette').boundingBox())!.width);
      const realPalW = Math.round((await elecPage.locator('#palette').boundingBox())!.width);
      expect(realPalW).toBe(protoPalW);
      expect(realPalW).toBe(560);
    } finally {
      await browser.close();
      await app.close();
      server.close();
    }
  });
});
