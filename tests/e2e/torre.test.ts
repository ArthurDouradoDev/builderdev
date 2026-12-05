/// <reference lib="dom" />
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { describe, expect, it } from 'vitest';
import { createTask } from '../../src/tasks/store';

const executablePath = createRequire(import.meta.url)('electron') as string;

describe('Torre empacotada em desenvolvimento', { timeout: 120_000 }, () => {
  it('percorre as vistas em ambos os temas e limita Tab à paleta', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f8-e2e-'));
    const config = join(base, 'config');
    const root = join(base, 'projetos');
    mkdirSync(config); mkdirSync(root); cpSync(join(process.cwd(), 'tests/fixtures/dashboard/projeto'), join(root, 'demo'), { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main', join(root, 'demo')]); execFileSync('git', ['-C', join(root, 'demo'), 'add', '.dev/plans']); execFileSync('git', ['-C', join(root, 'demo'), '-c', 'user.name=QA', '-c', 'user.email=qa@example.invalid', 'commit', '-qm', 'fixture']); createTask(join(root, 'demo'), { title: 'Tarefa QA contraste' });
    writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true }));
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
    env.BUILDERDEV_CONFIG_DIR = config;
    delete env.ELECTRON_RUN_AS_NODE;
    const app = await electron.launch({ executablePath, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
    try {
      const page = await app.firstWindow();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForFunction(() => document.body.textContent?.includes('demo'), { timeout: 30000 });
      await page.evaluate(() => { location.hash = '#/quadro?side=tarefas&qmode=raias'; });
      const qaCard = page.locator('[data-card="tarefa-qa-contraste"]');
      await qaCard.first().waitFor({ state: 'visible' });
      expect(await qaCard.first().isVisible()).toBe(true);
      expect(await page.locator('#activity').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
      const contrastIssues: string[] = [];
      for (const theme of ['light', 'dark']) {
        await page.evaluate((mode) => { document.documentElement.setAttribute('data-theme', mode); document.getElementById('app')?.setAttribute('data-theme', mode); }, theme);
        for (const view of ['agora', 'quadro', 'carteira', 'plano', 'memoria', 'agentes', 'capacidades', 'config']) {
          await page.evaluate((name) => { location.hash = `#/${name}`; }, view);
          await page.locator(`#v-${view}.on`).waitFor({ state: 'visible' });
          const issues = await page.evaluate(({ name, mode }) => {
            const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
            const blend = (front: number[], back: number[]) => { const a = front[3] ?? 1; return [0, 1, 2].map(i => front[i]! * a + back[i]! * (1 - a)); };
            const background = (el: Element): number[] => {
              let out = [255, 255, 255]; const chain: Element[] = [];
              for (let current: Element | null = el; current; current = current.parentElement) chain.unshift(current);
              for (const item of chain) { const color = parse(getComputedStyle(item).backgroundColor); if (color.length >= 3) out = blend(color, out); }
              return out;
            };
            const lum = (rgb: number[]) => { const values = rgb.map(n => { const v = n / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * values[0]! + .7152 * values[1]! + .0722 * values[2]!; };
            const failures: string[] = [];
            for (const el of document.querySelectorAll<HTMLElement>(`#v-${name}.on button, #v-${name}.on input, #v-${name}.on select, #v-${name}.on textarea`)) {
              if (!el.getClientRects().length || el.matches(':disabled') || getComputedStyle(el).visibility !== 'visible') continue;
              const style = getComputedStyle(el), text = el.textContent?.trim() || el.getAttribute('placeholder') || el.getAttribute('aria-label');
              if (!text || Number(style.opacity) < 1) continue;
              const bg = background(el), fg = blend(parse(style.color), bg), a = lum(fg), b = lum(bg);
              if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5) failures.push(`${mode}/${name}: ${text.slice(0, 50)} ${style.color} ${style.backgroundColor}`);
            }
            return failures;
          }, { name: view, mode: theme });
          contrastIssues.push(...issues);
        }
        if (theme === 'light') {
          let configPosts = 0;
          const onRequest = (request: import('playwright').Request) => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/config') configPosts++; };
          page.on('request', onRequest);
          await page.locator('#cfg-wip-foco').fill('4');
          await page.locator('#cfg-wip-ativo').fill('6');
          const applied = page.waitForResponse((response) => response.url().endsWith('/api/config') && response.request().method() === 'POST');
          await page.locator('#cfg-wip-save').click();
          expect((await applied).status()).toBe(200);
          await page.waitForTimeout(300);
          expect(configPosts).toBe(1);
          page.off('request', onRequest);
          const invalid = join(base, 'pasta-inexistente');
          await page.locator('#cfg-root').fill(invalid);
          const rejected = page.waitForResponse((response) => response.url().endsWith('/api/config') && response.request().method() === 'POST');
          await page.locator('#cfg-root-save').click();
          expect((await rejected).status()).toBe(422);
          expect(await page.locator('#cfg-root').inputValue()).toBe(invalid);
        }
        for (const [hash, selector] of [
          ['#/quadro?side=tarefas&qmode=raias', '#v-quadro [data-qmode=raias][aria-pressed=true]'], ['#/quadro?side=tarefas&qmode=eis', '#v-quadro [data-qmode=eis][aria-pressed=true]'],
          ['#/quadro?side=tarefas&qmode=lista', '#v-quadro [data-qmode=lista][aria-pressed=true]'], ['#/quadro?side=projetos&pmode=port', '#v-quadro [data-pmode=port][aria-pressed=true]'],
          ['#/quadro?side=projetos&pmode=tempo', '#v-quadro [data-pmode=tempo][aria-pressed=true]'], ['#/quadro?side=projetos&pmode=rev', '#v-quadro [data-pmode=rev][aria-pressed=true]'],
          ['#/agentes?ag=costs', '#v-agentes'], ['#/capacidades?cap=mcps', '#v-capacidades'],
          ['#/capacidades?cap=projeto', '#v-capacidades'],
        ]) {
          await page.evaluate((url) => { location.hash = url; }, hash!);
          await page.locator(selector!).waitFor({ state: 'visible' });
        }
        await page.locator('#pal-btn').focus();
        const contrast = await page.locator('#pal-btn').evaluate((el) => {
          const style = getComputedStyle(el);
          const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
          const luminance = (value: string) => {
            const [r, g, b] = rgb(value).map((n) => { const v = n / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const ratio = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
          return { text: ratio(style.color, style.backgroundColor), focus: ratio(style.outlineColor, style.backgroundColor) };
        });
        process.stdout.write(`Contraste #pal-btn ${theme}: texto=${contrast.text.toFixed(2)} foco=${contrast.focus.toFixed(2)}\n`);
        expect(contrast.text).toBeGreaterThanOrEqual(4.5);
        expect(contrast.focus).toBeGreaterThanOrEqual(3);
        await page.keyboard.press('Control+k');
        await page.locator('#pal-q').waitFor({ state: 'visible' });
        expect(await page.evaluate(() => document.querySelector<HTMLElement>('.main')?.inert)).toBe(true);
        await page.keyboard.press('Shift+Tab');
        expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#palette')))).toBe(true);
        for (let i = 0; i < 20; i++) {
          await page.keyboard.press('Tab');
          expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#palette')))).toBe(true);
        }
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => !document.getElementById('app')?.classList.contains('pal-open'));
        await page.waitForFunction(() => document.activeElement?.id === 'pal-btn');
        expect(await page.evaluate(() => document.querySelector<HTMLElement>('.main')?.inert)).toBe(false);
        await page.keyboard.press('[');
        const railItem = page.locator('#rail [data-go="agora"]');
        await railItem.hover();
        await page.locator('#rail-tip[data-positioned]').waitFor({ state: 'visible' });
        const positions = await page.evaluate(() => {
          const tip = document.getElementById('rail-tip')!;
          const rail = document.getElementById('rail')!;
          return { tip: tip.getBoundingClientRect().left, rail: rail.getBoundingClientRect().right, inline: tip.hasAttribute('style') };
        });
        expect(positions.tip).toBeGreaterThanOrEqual(positions.rail);
        expect(positions.inline).toBe(false);
        await page.keyboard.press('[');
      }
      if (contrastIssues.length) process.stdout.write(`CONTROLES COM BAIXO CONTRASTE:\n${contrastIssues.join('\n')}\n`);
      expect(contrastIssues).toEqual([]);
      await page.evaluate(() => { location.hash = '#/quadro?side=tarefas&qmode=raias'; });
      await page.locator('[data-card="tarefa-qa-contraste"]').first().waitFor({ state: 'visible' });
      expect(await page.getByRole('button', { name: 'Abrir tarefa Tarefa QA contraste' }).count()).toBe(1);
    } finally {
      await app.close();
      rmSync(base, { recursive: true, force: true });
    }
  });
});
