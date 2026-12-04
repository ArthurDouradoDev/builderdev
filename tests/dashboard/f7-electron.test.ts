import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';

it('abre sessões e abas de capacidades em ambos temas sem divulgar segredos MCP', { timeout: 90000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev-f7-e2e-'));
  const root = join(base, 'projects'), project = join(root, 'alpha'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(project, { recursive: true }); mkdirSync(config); mkdirSync(claude);
  mkdirSync(join(project, '.claude/skills/review'), { recursive: true });
  writeFileSync(join(project, '.claude/skills/review/SKILL.md'), '---\nname: review\ndescription: Revisão de interface\n---\n');
  const transcriptDir = join(claude, 'projects', project.replace(/[^A-Za-z0-9]/g, '-'));
  mkdirSync(transcriptDir, { recursive: true });
  writeFileSync(join(transcriptDir, 'sessao-falsa.jsonl'), `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T12:00:00Z', message: { id: 'm1', model: 'claude-sonnet-4-5', content: [{ type: 'text', text: 'Evento de teste' }], usage: { input_tokens: 2000, output_tokens: 100, cache_read_input_tokens: 500, cache_creation_input_tokens: 200 } } })}\n`);
  const mcp = join(project, '.mcp.json'), secret = 'falso-segredo-mcp-45761';
  writeFileSync(mcp, JSON.stringify({ mcpServers: { servidor: { type: 'http', url: `https://name:${secret}@example.test`, headers: { authorization: secret }, env: { TOKEN: secret } } } }));
  const original = readFileSync(mcp);
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  delete env.ELECTRON_RUN_AS_NODE; env.BUILDERDEV_CONFIG_DIR = config; env.CLAUDE_CONFIG_DIR = claude; env.HOME = base; env.USERPROFILE = base;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); const logs: string[] = [];
    app.process().stdout?.on('data', chunk => logs.push(String(chunk)));
    app.process().stderr?.on('data', chunk => logs.push(String(chunk)));
    page.on('console', message => logs.push(message.text())); page.on('pageerror', err => logs.push(err.message));
    const colors: string[] = [];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(async t => { const doc = (globalThis as unknown as { document: { querySelector: (selector: string) => { content: string } } }).document; const token = doc.querySelector('meta[name="builderdev-token"]').content; await fetch('/api/config', { method: 'POST', headers: { 'content-type': 'application/json', 'x-builderdev-token': token }, body: JSON.stringify({ theme: t }) }); }, theme);
      await page.reload();
      await page.waitForFunction(t => (globalThis as unknown as { document: { querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null } }).document.querySelector('#app')?.getAttribute('data-theme') === t, theme);
      await page.waitForTimeout(300);
      colors.push(await page.locator('#app').evaluate(el => (globalThis as unknown as { getComputedStyle: (element: unknown) => { backgroundColor: string } }).getComputedStyle(el).backgroundColor));
      for (const [hash, selector, label, prototype] of [['#/agentes', '#v-agentes', 'Agentes', 'view=agentes'], ['#/agentes?ag=costs', '#v-agentes', 'Tokens e custos', 'view=agentes&ag=costs'], ['#/capacidades', '#v-capacidades', 'Skills', 'view=capacidades'], ['#/capacidades?cap=mcps', '#v-capacidades', 'servidor', 'view=capacidades&cap=mcps'], ['#/capacidades?cap=projeto', '#v-capacidades', 'alpha', 'view=capacidades&cap=projeto']] as const) {
        await page.evaluate(h => { (globalThis as unknown as { location: { hash: string } }).location.hash = h; }, hash);
        const view = page.locator(`${selector}.on`);
        if (label === 'alpha') {
          await view.getByRole('heading', { name: label, exact: true }).waitFor();
          const selectColors = await view.getByLabel('Projeto').evaluate(el => { const style = (globalThis as unknown as { getComputedStyle: (element: unknown) => { color: string; backgroundColor: string } }).getComputedStyle(el); return [style.color, style.backgroundColor]; });
          expect(selectColors[0]).not.toEqual(selectColors[1]);
        }
        else await view.getByText(label, { exact: false }).first().waitFor();
        expect(await page.content()).not.toContain(secret);
        const screenshots = process.env.BUILDERDEV_F7_SCREENSHOTS;
        if (screenshots) {
          mkdirSync(screenshots, { recursive: true });
          const key = `${theme}-${prototype.replace(/[^a-z0-9]+/gi, '-')}`;
          const appUrl = page.url();
          await page.screenshot({ path: join(screenshots, `${key}-app.png`) });
          await page.goto(`${process.env.BUILDERDEV_F7_PROTOTYPE || 'http://localhost:4400'}/torre/index.html?${prototype}&study=0&theme=${theme}`, { waitUntil: 'networkidle' });
          await page.screenshot({ path: join(screenshots, `${key}-prototype.png`) });
          await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(t => (globalThis as unknown as { document: { querySelector: (selector: string) => { getAttribute: (name: string) => string | null } | null } }).document.querySelector('#app')?.getAttribute('data-theme') === t, theme);
          await page.waitForTimeout(300);
        }
      }
    }
    expect(colors[0]).not.toEqual(colors[1]);
    await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades?cap=projeto'; });
    const projectView = page.locator('#v-capacidades.on');
    await projectView.getByRole('button', { name: 'Desativar', exact: true }).click();
    await projectView.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await projectView.getByRole('button', { name: 'Promover para usuário' }).waitFor();
    page.once('dialog', dialog => void dialog.dismiss());
    await projectView.getByRole('button', { name: 'Promover para usuário' }).click();
    expect(existsSync(join(claude, 'skills/review/SKILL.md'))).toBe(false);
    page.once('dialog', dialog => void dialog.accept());
    await projectView.getByRole('button', { name: 'Promover para usuário' }).click();
    await page.waitForFunction(path => (globalThis as unknown as { fetch: typeof fetch }).fetch('/api/capabilities', { headers: { 'x-builderdev-token': (globalThis as unknown as { document: { querySelector: (selector: string) => { content: string } } }).document.querySelector('meta[name="builderdev-token"]').content } }).then(r => r.text()).then(body => body.includes(path)), 'usuario');
    expect(existsSync(join(claude, 'skills/review/SKILL.md'))).toBe(true);
    const api = await page.evaluate(async () => { const doc = (globalThis as unknown as { document: { querySelector: (selector: string) => { content: string } } }).document; const token = doc.querySelector('meta[name="builderdev-token"]').content; return (await fetch('/api/capabilities', { headers: { 'x-builderdev-token': token } })).text(); });
    expect(api).not.toContain(secret); expect(logs.join('\n')).not.toContain(secret); expect(readFileSync(mcp)).toEqual(original);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
