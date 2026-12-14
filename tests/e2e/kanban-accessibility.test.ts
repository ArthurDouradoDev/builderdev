/// <reference lib="dom" />
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { describe, expect, it } from 'vitest';
import { createTask } from '../../src/tasks/store';

const executablePath = createRequire(import.meta.url)('electron') as string;

describe('Acessibilidade do Kanban', { timeout: 120_000 }, () => {
  it('abre a tarefa por Enter e Espaço e devolve o foco ao fechar', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-kanban-a11y-'));
    const config = join(base, 'config'), root = join(base, 'projetos'), project = join(root, 'demo');
    mkdirSync(config); mkdirSync(root);
    cpSync(join(process.cwd(), 'tests/fixtures/dashboard/projeto'), project, { recursive: true });
    execFileSync('git', ['init', '-q', '-b', 'main', project]);
    execFileSync('git', ['-C', project, 'add', '.dev/plans']);
    execFileSync('git', ['-C', project, '-c', 'user.name=QA', '-c', 'user.email=qa@example.invalid', 'commit', '-qm', 'fixture']);
    createTask(project, { title: 'Tarefa de teclado' });
    createTask(project, { title: 'Uma tarefa com título comprido para verificar o truncamento em duas linhas sem recortar o anel de foco do botão' });
    writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true }));
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    env.BUILDERDEV_CONFIG_DIR = config;
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await electron.launch({ executablePath, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
    try {
      const page = await app.firstWindow();
      await page.waitForFunction(() => document.body.textContent?.includes('demo'), { timeout: 30000 });
      await page.evaluate(() => { location.hash = '#/quadro?side=tarefas&qmode=raias'; });
      const button = page.getByRole('button', { name: 'Abrir tarefa Tarefa de teclado' });
      await button.waitFor({ state: 'visible' });
      expect(await button.count()).toBe(1);
      for (const key of ['Enter', 'Space']) {
        await button.focus();
        await page.keyboard.press(key);
        await page.locator('#app.drawer-open').waitFor();
        expect(await page.locator('#drawer').innerText()).toContain('Tarefa de teclado');
        expect(await page.locator('#drawer').innerText()).toContain('.dev/tasks/tarefa-de-teclado.md');
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('app')?.classList.contains('drawer-open'));
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Abrir tarefa Tarefa de teclado');
      }
      const longButton = page.getByRole('button', { name: 'Abrir tarefa Uma tarefa com título comprido para verificar o truncamento em duas linhas sem recortar o anel de foco do botão' });
      for (const theme of ['light', 'dark']) {
        await page.evaluate((mode) => { document.documentElement.setAttribute('data-theme', mode); document.getElementById('app')?.setAttribute('data-theme', mode); }, theme);
        for (const target of [button, longButton]) {
          await target.focus();
          const geometry = await target.evaluate((el) => {
            const style = getComputedStyle(el), bounds = el.getBoundingClientRect();
            const width = parseFloat(style.outlineWidth), offset = parseFloat(style.outlineOffset);
            const out = Math.max(0, width + offset);
            const clipped: string[] = [];
            for (let parent = el.parentElement; parent; parent = parent.parentElement) {
              const s = getComputedStyle(parent), r = parent.getBoundingClientRect();
              if (['hidden', 'clip', 'scroll', 'auto'].includes(s.overflowX) && (bounds.left - out < r.left - 0.5 || bounds.right + out > r.right + 0.5)) clipped.push(`${parent.tagName}:x`);
              if (['hidden', 'clip', 'scroll', 'auto'].includes(s.overflowY) && (bounds.top - out < r.top - 0.5 || bounds.bottom + out > r.bottom + 0.5)) clipped.push(`${parent.tagName}:y`);
            }
            const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
            const lum = (color: string) => { const c = rgb(color).map((n) => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0]! + .7152 * c[1]! + .0722 * c[2]!; };
            const a = lum(style.outlineColor), b = lum(getComputedStyle(el.closest('article')!).backgroundColor);
            return { focused: el.matches(':focus-visible'), width, offset, padding: parseFloat(style.paddingLeft), clipped, contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), clamp: style.webkitLineClamp, truncated: el.scrollHeight > el.clientHeight };
          });
          expect(geometry.focused).toBe(true);
          // Chromium rounds the 2px outline to device pixels at Windows scaling factors.
          expect(geometry.width).toBeGreaterThanOrEqual(1.5);
          expect(geometry.padding).toBeGreaterThanOrEqual(geometry.width);
          expect(geometry.clipped).toEqual([]);
          expect(geometry.contrast).toBeGreaterThanOrEqual(3);
          expect(geometry.clamp).toBe('2');
          if (target === longButton) expect(geometry.truncated).toBe(true);
        }
      }
      const response = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/api/tasks/order'));
      await page.locator('[data-card="tarefa-de-teclado"]').first().dragTo(page.locator('[data-drop="pronto"]'), {
        sourcePosition: { x: 12, y: 9 }, targetPosition: { x: 16, y: 28 },
      });
      expect((await response).status()).toBe(200);
      await page.locator('[data-drop="pronto"] [data-card="tarefa-de-teclado"]').waitFor({ state: 'visible' });
    } finally {
      await app.close();
      rmSync(base, { recursive: true, force: true });
    }
  });
});
