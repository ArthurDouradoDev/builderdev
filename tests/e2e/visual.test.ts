/// <reference lib="dom" />
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { _electron as electron, chromium } from 'playwright';
import { expect, it } from 'vitest';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

it('registra vistas da Torre e referência no mesmo viewport e nos dois temas', { timeout: 240_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev-f8-visual-'));
  const root = join(base, 'projetos'), project = join(root, 'demo'), config = join(base, 'config');
  mkdirSync(project, { recursive: true }); mkdirSync(config);
  git(project, 'init', '-q', '-b', 'main'); writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }]));
  git(project, 'add', '.'); commit(project, 'feat: fixture visual');
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true }));
  const prototypeDir = resolve('prototype');
  const server = createServer((req, res) => {
    const file = resolve(prototypeDir, `.${(req.url ?? '/').split('?')[0]}`);
    if (!file.startsWith(`${prototypeDir}\\`) && !file.startsWith(`${prototypeDir}/`)) { res.writeHead(403).end(); return; }
    try { const mime: Record<string, string> = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' }; res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('servidor de referência indisponível');
  const env: Record<string, string> = {}; for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  delete env.ELECTRON_RUN_AS_NODE; env.BUILDERDEV_CONFIG_DIR = config;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await app.firstWindow(); const appOrigin = new URL(page.url()).origin;
    await page.setViewportSize({ width: 1440, height: 900 });
    const proto = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const cases: Array<[string, string, string]> = [
      ['agora', 'view=agora', 'agora'], ['quadro-raias', 'view=quadro&qmode=raias', 'quadro'],
      ['quadro-eis', 'view=quadro&qmode=eis', 'quadro'], ['quadro-lista', 'view=quadro&qmode=lista', 'quadro'],
      ['projetos-port', 'view=quadro&side=projetos&pmode=port', 'quadro'], ['projetos-tempo', 'view=quadro&side=projetos&pmode=tempo', 'quadro'],
      ['projetos-rev', 'view=quadro&side=projetos&pmode=rev', 'quadro'], ['carteira', 'view=carteira', 'carteira'],
      ['plano', 'view=plano', 'plano'], ['memoria', 'view=memoria', 'memoria'], ['agentes', 'view=agentes', 'agentes'],
      ['custos', 'view=agentes&ag=costs', 'agentes'], ['capacidades', 'view=capacidades', 'capacidades'],
      ['mcps', 'view=capacidades&cap=mcps', 'capacidades'], ['por-projeto', 'view=capacidades&cap=projeto', 'capacidades'],
      ['config', 'view=config', 'config'], ['rail', 'rail=1', 'agora'],
    ];
    const evidence = process.env.BUILDERDEV_F8_EVIDENCE;
    if (evidence) mkdirSync(evidence, { recursive: true });
    for (const theme of ['light', 'dark']) for (const [name, query, view] of cases) {
      const params = `${query}&study=0${theme === 'dark' ? '&theme=dark' : ''}`;
      await page.goto(`${appOrigin}/?${params}`, { waitUntil: 'domcontentloaded' });
      await page.locator(`#v-${view}.on`).waitFor({ state: 'visible' });
      await proto.goto(`http://127.0.0.1:${address.port}/torre/index.html?${params}`, { waitUntil: 'domcontentloaded' });
      await proto.locator(`#v-${view}`).waitFor({ state: 'attached' });
      await page.waitForLoadState('networkidle');
      await proto.waitForLoadState('networkidle');
      expect(await page.locator('#app').count()).toBe(1); expect(await proto.locator('#app').count()).toBe(1);
      if (evidence) { await page.screenshot({ path: join(evidence, `${name}-${theme}-app.png`) }); await proto.screenshot({ path: join(evidence, `${name}-${theme}-prototype.png`) }); }
    }
    process.stdout.write(`Referência: http://127.0.0.1:${address.port}/torre/index.html (servidor temporário)\n`);
  } finally { await browser.close(); await app.close(); await new Promise<void>((done) => server.close(() => done())); rmSync(base, { recursive: true, force: true }); }
});
