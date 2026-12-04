import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';
import { git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();
it('atualiza a memória ao voltar à visão depois de uma alteração externa', { timeout: 60_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd-memory-refresh-'));
  const root = join(base, 'root');
  const project = join(root, 'project');
  const config = join(base, 'config');
  mkdirSync(project, { recursive: true });
  mkdirSync(config, { recursive: true });
  git(project, 'init', '-q', '-b', 'main');
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }]));
  mkdirSync(join(project, '.dev', 'memory'), { recursive: true });
  const file = join(project, '.dev', 'memory', 'index.md');
  writeFileSync(file, '# Antes');
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  env.BUILDERDEV_CONFIG_DIR = config;
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist', 'desktop', 'main.cjs')], env });
  try {
    const page = await app.firstWindow();
    await page.waitForSelector('.app');
    const baseUrl = page.url().split('?')[0];
    await page.goto(`${baseUrl}?view=memoria&study=0`);
    await page.getByText('Antes', { exact: true }).waitFor();
    await page.getByText('project', { exact: true }).first().waitFor();
    expect(await page.locator('.memory-item').first().getAttribute('aria-pressed')).toBe('true');
    await page.route('**/api/memory', route => route.fulfill({ status: 503, body: 'offline' }), { times: 1 });
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await page.getByRole('alert').getByText('Erro 503 ao ler memória').waitFor();
    await page.getByRole('button', { name: 'Atualizar', exact: true }).click();
    await page.getByText('Antes', { exact: true }).waitFor();
    writeFileSync(file, '# Depois');
    await page.getByRole('button', { name: 'Agora', exact: true }).first().click();
    await page.getByRole('button', { name: 'Memória e erros', exact: true }).first().click();
    await expect.poll(() => page.getByText('Depois', { exact: true }).count(), { timeout: 5000 }).toBe(1);
  } finally {
    await app.close();
    rmSync(base, { recursive: true, force: true });
  }
});


