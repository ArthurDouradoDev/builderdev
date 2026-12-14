import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { UserConfig } from '../../src/user-config';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');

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

interface BrowserRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}
interface BrowserEl {
  textContent: string | null;
  getBoundingClientRect: () => BrowserRect;
  querySelector: (sel: string) => BrowserEl | null;
}
interface BrowserDoc {
  getElementById: (id: string) => BrowserEl | null;
  querySelector: (sel: string) => BrowserEl | null;
}
interface BrowserWin {
  document: BrowserDoc;
  getComputedStyle: (el: BrowserEl) => { overflowX: string; overflowY: string };
}

describe('regressões QA da Torre de Controle (f2)', { timeout: 60_000 }, () => {
  it('caminhos negativos: onboarding/config inválidos não corrompem estado, ?onboarding=1 é removido e atalhos não disparam em input/textarea/select', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-neg-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootOk = join(base, 'raiz-ok');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootOk, 'repo-demo'), { recursive: true });
    git(join(rootOk, 'repo-demo'), 'init', '-q', '-b', 'main');
    mkdirSync(join(rootOk, 'repo-demo', '.dev'), { recursive: true });
    writeFileSync(
      join(rootOk, 'repo-demo', '.dev', 'builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2026-12-01', approval_since: '2026-12-01', managed: {} }),
    );
    writePlan(rootOk + '/repo-demo', 'v1', planSource('v1', [{ id: 'f1' }]));
    git(join(rootOk, 'repo-demo'), 'add', '-A');
    commit(join(rootOk, 'repo-demo'), 'chore: init');

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir: rootOk, onboardingDone: false, theme: 'light', railCollapsed: false }),
      'utf8',
    );

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.app.onb-open #onb-root');

      // Onboarding com pasta inexistente mostra erro e mantém onboardingDone=false
      await page.fill('#onb-root', join(base, 'pasta-inexistente-onb'));
      await page.click('#onb-done');
      await page.waitForSelector('#onb-error:not([hidden])');
      expect(await page.locator('.app.onb-open').count()).toBe(1);
      const afterBadOnb = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
      expect(afterBadOnb.onboardingDone).toBe(false);

      // Onboarding válido conclui e grava onboardingDone=true
      await page.fill('#onb-root', rootOk);
      await page.click('#onb-done');
      await page.waitForSelector('.app:not(.onb-open)');
      await page.waitForSelector('#repos button[data-open-proj="repo-demo"]');

      // ?onboarding=1 reabre onboarding mesmo com onboardingDone=true e remove a query ao concluir
      const origin = new URL(page.url()).origin;
      await page.goto(`${origin}/?onboarding=1`);
      await page.waitForSelector('.app.onb-open #onb-root');
      await page.click('#onb-done');
      await page.waitForSelector('.app:not(.onb-open)');
      expect(page.url()).not.toContain('onboarding=1');
      await page.waitForTimeout(500);
      await page.waitForSelector('#repos button[data-open-proj="repo-demo"]');

      // Config: rootDir e wipLimit inválidos mostram erro sem corromper config.json
      await page.goto(`${origin}/#/config`);
      await page.waitForSelector('#v-config.on #cfg-root');

      await page.fill('#cfg-root', join(base, 'pasta-inexistente-cfg'));
      await page.click('#cfg-root-save');
      await page.waitForSelector('#cfg-root-err:not([hidden])');

      await page.fill('#cfg-wip-foco', '0');
      await page.click('#cfg-wip-save');
      await page.waitForSelector('#cfg-wip-err:not([hidden])');

      await page.fill('#cfg-wip-foco', '1.5');
      await page.click('#cfg-wip-save');
      await page.waitForSelector('#cfg-wip-err:not([hidden])');

      const afterBadCfg = JSON.parse(readFileSync(join(configDir, 'config.json'), 'utf8')) as UserConfig;
      expect(afterBadCfg.rootDir).toBe(rootOk);
      expect(afterBadCfg.wipLimit).toEqual({ foco: 2, ativo: 3 });

      // Atalhos globais NÃO disparam dentro de <input>, <select> e <textarea>
      await page.focus('#cfg-root');
      await page.keyboard.press('n');
      await page.keyboard.press('[');
      await page.keyboard.press('g');
      await page.keyboard.press('q');
      await page.keyboard.press('/');
      expect(await page.locator('.app.cap-open').count()).toBe(0);
      expect(await page.locator('.app.rail').count()).toBe(0);
      expect(await page.locator('.app.pal-open').count()).toBe(0);
      expect(await page.locator('#v-config.on').count()).toBe(1);

      await page.focus('#cfg-editor');
      await page.keyboard.press('n');
      await page.keyboard.press('[');
      await page.keyboard.press('g');
      await page.keyboard.press('a');
      expect(await page.locator('.app.cap-open').count()).toBe(0);
      expect(await page.locator('.app.rail').count()).toBe(0);
      expect(await page.locator('#v-config.on').count()).toBe(1);

      await page.click('#crumb');
      await page.keyboard.press('n');
      await page.click('.app.cap-open #cap-details summary');
      await page.waitForSelector('.app.cap-open #cap-desc');
      await page.focus('#cap-desc');
      await page.keyboard.type('[gq/');
      expect(await page.inputValue('#cap-desc')).toBe('[gq/');
      expect(await page.locator('.app.rail').count()).toBe(0);
      await page.keyboard.press('Escape');

      // POST /api/config sem token ou com token inválido retorna 403
      const sec = await page.evaluate(async () => {
        const g = globalThis as unknown as {
          fetch: (url: string, init: Record<string, unknown>) => Promise<{ status: number }>;
        };
        const noTok = await g.fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ theme: 'dark' }),
        });
        const badTok = await g.fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-builderdev-token': 'invalido' },
          body: JSON.stringify({ theme: 'dark' }),
        });
        return { noTok: noTok.status, badTok: badTok.status };
      });
      expect(sec).toEqual({ noTok: 403, badTok: 403 });
    } finally {
      await app.close();
    }
  });

  it('regressão: #/p/<nome> fica visível ao clicar em projeto na barra lateral ou navegar pela URL', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-proj-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    const proj = join(rootDir, 'projeto-visivel');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(proj, { recursive: true });
    git(proj, 'init', '-q', '-b', 'main');
    mkdirSync(join(proj, '.dev'), { recursive: true });
    writeFileSync(
      join(proj, '.dev', 'builderdev.json'),
      JSON.stringify({ version: '0.2.0', synced: '2026-12-01', approval_since: '2026-12-01', managed: {} }),
    );
    writePlan(proj, 'v1', planSource('v1', [{ id: 'f1' }]));
    git(proj, 'add', '-A');
    commit(proj, 'chore: init');

    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir, onboardingDone: true, theme: 'light' }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('#repos button[data-open-proj="projeto-visivel"]');
      await page.click('#repos button[data-open-proj="projeto-visivel"]');
      await page.waitForFunction(() => (globalThis as unknown as { location: { hash: string } }).location.hash === '#/p/projeto-visivel');
      await page.waitForSelector('#v-plano .page__title', { state: 'attached' });
      expect(await page.locator('#v-plano .page__title').isVisible()).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('regressão: dica do trilho recolhido (64 px) não é cortada por overflow: hidden', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-rail-tip-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootDir, 'demo'), { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir, onboardingDone: true, railCollapsed: true }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.app.rail #rail button[data-go="quadro"]');
      const overflow = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const rail = w.document.getElementById('rail')!;
        const cs = w.getComputedStyle(rail);
        return { x: cs.overflowX, y: cs.overflowY };
      });
      expect(overflow.x).toBe('visible');
    } finally {
      await app.close();
    }
  });

  it('regressão: trocar rootDir no onboarding durante varredura inicial lenta ainda carrega o novo rootDir', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-race-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootA = join(base, 'raiz-a');
    const rootB = join(base, 'raiz-b');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootA, 'projeto-antigo'), { recursive: true });
    mkdirSync(join(rootB, 'projeto-novo'), { recursive: true });
    git(join(rootA, 'projeto-antigo'), 'init', '-q', '-b', 'main');
    git(join(rootA, 'projeto-antigo'), 'commit', '-q', '--allow-empty', '-m', 'chore: a');
    git(join(rootB, 'projeto-novo'), 'init', '-q', '-b', 'main');
    git(join(rootB, 'projeto-novo'), 'commit', '-q', '--allow-empty', '-m', 'chore: b');
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir: rootA, onboardingDone: false }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.app.onb-open #onb-root');
      const origin = new URL(page.url()).origin;

      // Recarrega com ?onboarding=1 e segura a resposta da varredura inicial (rootA) enquanto usuário conclui onboarding com rootB.
      let callIndex = 0;
      await page.route('**/api/projects', async (route) => {
        callIndex++;
        if (callIndex === 1) {
          const resp = await route.fetch();
          const body = await resp.body();
          await new Promise((r) => setTimeout(r, 900));
          await route.fulfill({ response: resp, body });
          return;
        }
        await route.continue();
      });

      await page.goto(`${origin}/?onboarding=1`);
      await page.waitForSelector('.app.onb-open #onb-root');
      await page.fill('#onb-root', rootB);
      await page.click('#onb-done');
      // O modal fecha logo após salvar; a varredura do novo rootDir carrega em segundo plano.
      await page.waitForSelector('.app:not(.onb-open)');
      await page.waitForSelector('#repos button[data-open-proj="projeto-novo"]', { timeout: 30_000 });
      // Dá tempo para a resposta atrasada da raiz antiga chegar e confirma que ela não sobrescreve a nova.
      await page.waitForTimeout(1200);

      expect(await page.locator('#repos button[data-open-proj="projeto-novo"]').count()).toBe(1);
      expect(await page.locator('#repos button[data-open-proj="projeto-antigo"]').count()).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('regressão: atalhos globais ficam bloqueados com onboarding aberto', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-guards-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootDir, 'demo'), { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir, onboardingDone: false, theme: 'light' }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.app.onb-open #onb-done');

      // Enquanto onboarding está aberto, Ctrl+K / N / [ não abrem overlays atrás
      await page.focus('#onb-done');
      await page.keyboard.press('Control+k');
      expect(await page.locator('.app.pal-open').count()).toBe(0);
      await page.keyboard.press('n');
      expect(await page.locator('.app.cap-open').count()).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('regressão: Configurações em 960 px (minWidth da janela) não esmaga rótulo nem sobrepõe erro #cfg-root-err', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f2-cfg960-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(rootDir, 'demo'), { recursive: true });
    writeFileSync(join(configDir, 'config.json'), JSON.stringify({ rootDir, onboardingDone: true, theme: 'light' }));

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 960, height: 620 });
      await page.goto(`${new URL(page.url()).origin}/#/config`);
      await page.waitForSelector('#v-config.on #cfg-root');
      await page.fill('#cfg-root', join(base, 'caminho-inexistente-960'));
      await page.click('#cfg-root-save');
      await page.waitForSelector('#cfg-root-err:not([hidden])');

      const layout = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const setting = w.document.querySelector('#v-config [data-sec="geral"] .setting')!;
        const labelCol = setting.querySelector('div')!;
        const err = w.document.getElementById('cfg-root-err')!;
        const lr = labelCol.getBoundingClientRect();
        const er = err.getBoundingClientRect();
        const overlap = !(er.right <= lr.left || er.left >= lr.right || er.bottom <= lr.top || er.top >= lr.bottom);
        return { labelWidth: Math.round(lr.width), overlap };
      });
      expect(layout.labelWidth).toBeGreaterThanOrEqual(140);
      expect(layout.overlap).toBe(false);
    } finally {
      await app.close();
    }
  });
});
