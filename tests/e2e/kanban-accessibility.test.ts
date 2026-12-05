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
    } finally {
      await app.close();
      rmSync(base, { recursive: true, force: true });
    }
  });
});
