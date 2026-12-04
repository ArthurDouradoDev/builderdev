import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { _electron as electron, chromium } from 'playwright';
import { expect, it } from 'vitest';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();
const executablePath = createRequire(import.meta.url)('electron') as string;

it('mostra as quatro vistas nos dois temas no Electron e compara estrutura com protótipo', { timeout: 120_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev f6 '));
  const root = join(base, 'projetos');
  const project = join(root, 'projeto teste');
  const config = join(base, 'config');
  mkdirSync(project, { recursive: true });
  mkdirSync(config, { recursive: true });
  git(project, 'init', '-q', '-b', 'main');
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }]));
  mkdirSync(join(project, '.dev', 'memory'), { recursive: true });
  writeFileSync(join(project, '.dev', 'memory', 'index.md'), '# Conhecimento\n\nTexto seguro.');
  writeFileSync(join(project, '.dev', 'builderdev.json'), JSON.stringify({ version: '0.2.0', synced: '2026-01-01', managed: {} }));
  git(project, 'add', '.');
  commit(project, 'chore: fixture');
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light', railCollapsed: false }));
  const env: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  env.BUILDERDEV_CONFIG_DIR = config;
  delete env.ELECTRON_RUN_AS_NODE;
  const prototypeDir = resolve('prototype');
  const server = createServer((req, res) => {
    const path = resolve(prototypeDir, `.${(req.url ?? '/').split('?')[0]}`);
    if (!path.startsWith(`${prototypeDir}\\`) && !path.startsWith(`${prototypeDir}/`)) { res.writeHead(403).end(); return; }
    try {
      const type: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
      res.writeHead(200, { 'Content-Type': type[extname(path)] ?? 'application/octet-stream' }).end(readFileSync(path));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('servidor de protótipo indisponível');
  const app = await electron.launch({ executablePath, args: [join(process.cwd(), 'dist', 'desktop', 'main.cjs')], env });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForSelector('.app');
    const proto = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    for (const theme of ['light', 'dark']) for (const view of ['agora', 'carteira', 'plano', 'memoria']) {
      await page.goto(`${page.url().split('?')[0]}?view=${view}&study=0&theme=${theme}`);
      await page.waitForSelector(`#v-${view}.on`);
      if (view === 'memoria') await page.getByText('Texto seguro.').waitFor();
      await proto.goto(`http://127.0.0.1:${address.port}/torre/index.html?view=${view}&study=0${theme === 'dark' ? '&theme=dark' : ''}`);
      await proto.waitForSelector(`#v-${view}`);
      expect(await page.locator(`#v-${view} h1`).count()).toBeGreaterThan(0);
      expect(await proto.locator(`#v-${view}`).count()).toBe(1);
      const evidence = join(tmpdir(), 'builderdev-f6-evidence');
      mkdirSync(evidence, { recursive: true });
      await page.screenshot({ path: join(evidence, `${view}-${theme}-app.png`) });
      await proto.screenshot({ path: join(evidence, `${view}-${theme}-prototype.png`) });
      if (view === 'plano') {
        await page.getByRole('link', { name: 'Plano demo' }).click();
        await page.locator('.graph__svg').waitFor();
        expect(await page.locator('.plan-phase-row').count()).toBe(2);
        expect(await page.locator('.phase__deps').first().textContent()).toContain('depend');
        await page.screenshot({ path: join(evidence, `plano-detalhe-${theme}-app.png`) });
      }
    }
    await page.goto(`${page.url().split('?')[0]}?view=carteira&study=0`);
    await page.getByRole('button', { name: 'ativo', exact: true }).click();
    await page.locator('[data-pmove="projeto teste|pausado"]').click();
    await expect.poll(() => JSON.parse(readFileSync(join(project, '.dev', 'builderdev.json'), 'utf8')).projectPriority).toBe('pausado');
    await page.goto(`${page.url().split('?')[0]}?view=memoria&study=0`);
    await page.getByText('Texto seguro.').waitFor();
    await page.locator('#memory-q').fill('inexistente');
    expect(await page.getByText('Nenhum documento encontrado.').count()).toBe(1);
  } finally {
    await browser.close();
    await app.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(base, { recursive: true, force: true });
  }
});
