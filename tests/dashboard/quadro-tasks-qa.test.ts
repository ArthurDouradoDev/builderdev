import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import { AGENT_ENV } from '../../src/plan/approve';
import { createTask, findTask as readTask } from '../../src/tasks/store';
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

function desktopEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  delete env.ELECTRON_RUN_AS_NODE;
  for (const key of AGENT_ENV) delete env[key];
  return { ...env, ...extra };
}

function createBdProject(root: string, name: string, priority: 'foco' | 'ativo' | 'pausado' = 'foco'): string {
  const dir = join(root, name);
  mkdirSync(join(dir, '.dev'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(
    join(dir, '.dev', 'builderdev.json'),
    JSON.stringify({
      version: '0.2.0',
      synced: '2026-12-01',
      approval_since: '2026-12-01',
      projectPriority: priority,
      managed: {},
    }),
    'utf8',
  );
  writePlan(dir, 'v1', planSource('v1', [{ id: 'f1' }]));
  git(dir, 'add', '-A');
  commit(dir, 'chore: init');
  return dir;
}

describe('QA regressões e caminhos negativos do Quadro Tarefas (f4)', { timeout: 90_000 }, () => {
  it('recusa Conferir e Rejeitar com 403 quando sessão de agente (ANTIGRAVITY_AGENT=1) tenta validar', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const base = mkdtempSync(join(tmpdir(), 'builderdev-qa-f4-agent-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    const dir = createBdProject(rootDir, 'demo', 'foco');
    createTask(dir, {
      id: 'wait-ag',
      title: 'Entrega aguardando humano',
      status: 'aguardando-validacao',
      owner: 'agente',
      urgency: 'alta',
      importance: 'alta',
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }),
      'utf8',
    );

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: desktopEnv({ BUILDERDEV_CONFIG_DIR: configDir, ANTIGRAVITY_AGENT: '1' }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.nav button[data-go="quadro"]');
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('[data-confer="wait-ag"]');

      const [approveRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/tasks/wait-ag/review')),
        page.click('[data-confer="wait-ag"]'),
      ]);
      expect(approveRes.status()).toBe(403);
      expect(readTask(dir, 'wait-ag').status).toBe('aguardando-validacao');

      await page.click('[data-reject="wait-ag"]');
      await page.waitForSelector('.app.ask-open #ask-in');
      await page.fill('#ask-in', 'Tentativa automatizada');
      const [rejectRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/tasks/wait-ag/review')),
        page.click('#ask-ok'),
      ]);
      expect(rejectRes.status()).toBe(403);
      expect(readTask(dir, 'wait-ag').status).toBe('aguardando-validacao');
    } finally {
      await app.close();
    }
  });

  it('bloqueia rejeição sem motivo na UI, permite reordenar card para o fim da mesma coluna e reverte select inline ao cancelar', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const base = mkdtempSync(join(tmpdir(), 'builderdev-qa-f4-reg-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    const dir = createBdProject(rootDir, 'demo', 'foco');
    createTask(dir, {
      id: 'wait-1',
      title: 'Entrega para validar',
      status: 'aguardando-validacao',
      owner: 'agente',
      urgency: 'alta',
      importance: 'alta',
    });
    createTask(dir, {
      id: 'item-a',
      title: 'Primeiro item',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
      order: 1,
    });
    createTask(dir, {
      id: 'item-b',
      title: 'Segundo item',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
      order: 2,
    });
    createTask(dir, {
      id: 'hum-doing',
      title: 'Em andamento humana',
      status: 'em-andamento',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
      order: 1,
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }),
      'utf8',
    );

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: desktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.waitForSelector('.nav button[data-go="quadro"]');
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('[data-reject="wait-1"]');

      // 1. Rejeitar sem motivo mantém o diálogo aberto e não altera o arquivo
      await page.click('[data-reject="wait-1"]');
      await page.waitForSelector('.app.ask-open #ask-ok');
      await page.click('#ask-ok');
      expect(await page.locator('.app.ask-open').count()).toBe(1);
      expect(await page.textContent('#toast-t')).toContain('motivo');
      expect(readTask(dir, 'wait-1').status).toBe('aguardando-validacao');
      await page.click('#ask-cancel');
      await page.waitForSelector('.app:not(.ask-open)');

      // 2. Regressão: arrastar primeiro card para a área vazia da mesma célula reordena para o fim
      await page.evaluate(() => {
        const w = globalThis as unknown as {
          document: { querySelector: (s: string) => { dispatchEvent: (ev: unknown) => boolean } | null };
          DataTransfer: new () => unknown;
          DragEvent: new (t: string, i?: { bubbles?: boolean; cancelable?: boolean; dataTransfer?: unknown }) => unknown;
        };
        const src = w.document.querySelector('[data-drop="pronto|humano"] [data-card="item-a"]');
        const dst = w.document.querySelector('[data-drop="pronto|humano"]');
        if (!src || !dst) return;
        const dt = new w.DataTransfer();
        src.dispatchEvent(new w.DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
        dst.dispatchEvent(new w.DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        dst.dispatchEvent(new w.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
        src.dispatchEvent(new w.DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
      });
      await page.waitForTimeout(300);
      const orderAfterDropEnd = await page
        .locator('[data-drop="pronto|humano"] [data-card]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
      expect(orderAfterDropEnd).toEqual(['item-b', 'item-a']);
      expect(readTask(dir, 'item-b').order).toBe(1);
      expect(readTask(dir, 'item-a').order).toBe(2);

      // 3. Regressão: na Lista, cancelar confirmação ao mudar dono inline reverte o <select>
      await page.click('[data-qmode="lista"]');
      await page.waitForSelector('select[data-lowner="hum-doing"]');
      await page.selectOption('select[data-lowner="hum-doing"]', 'agente');
      await page.waitForSelector('.app.ask-open #ask-cancel');
      await page.click('#ask-cancel');
      await page.waitForSelector('.app:not(.ask-open)');
      expect(await page.locator('select[data-lowner="hum-doing"]').inputValue()).toBe('humano');
      expect(readTask(dir, 'hum-doing').owner).toBe('humano');
    } finally {
      await app.close();
    }
  });
});
