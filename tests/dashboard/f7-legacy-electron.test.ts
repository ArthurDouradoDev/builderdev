import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';

it('pede confirmação antes de associar desativação legada no Electron', { timeout: 90000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-resolve-electron-'));
  const root = join(base, 'projects'), project = join(root, 'alpha'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config, { recursive: true }); mkdirSync(claude); mkdirSync(join(project, '.dev'), { recursive: true });
  for (const name of ['one', 'two']) { const dir = join(project, '.claude', 'skills', name); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${name}\n---\n`); }
  const yaml = join(project, '.dev', 'skills.yml'), original = 'disabled:\n  - projeto:review\n'; writeFileSync(yaml, original);
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  delete env.ELECTRON_RUN_AS_NODE; env.BUILDERDEV_CONFIG_DIR = config; env.CLAUDE_CONFIG_DIR = claude; env.HOME = base; env.USERPROFILE = base;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); await page.waitForSelector('.app', { state: 'attached' }); await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades?cap=projeto'; });
    const buttons = page.getByRole('button', { name: 'Associar desativação' }); await buttons.first().waitFor();
    expect(await buttons.count()).toBe(2);
    await buttons.first().click(); await page.locator('#ask-cancel').click();
    expect(readFileSync(yaml, 'utf8')).toBe(original);
    await buttons.first().click(); await page.locator('#ask-ok').click();
    await expect.poll(() => readFileSync(yaml, 'utf8')).not.toBe(original);
    await expect.poll(() => buttons.count()).toBe(0);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
import { readCatalog } from '../../src/skills/catalog';

it('orienta sobre tipo legado sem oferecer associação para instalação já classificada', { timeout: 90000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f8-legacy-type-'));
  const root = join(base, 'projects'), project = join(root, 'alpha'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config, { recursive: true }); mkdirSync(claude); mkdirSync(join(project, '.dev', '.local'), { recursive: true });
  for (const name of ['one', 'two']) { const dir = join(project, '.claude', 'skills', name); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${name}\n---\n`); }
  const skill = readCatalog(project, claude).find((item) => item.description === 'one')!;
  writeFileSync(join(project, '.dev', '.local', 'skills-meta.json'), JSON.stringify({ 'projeto:review': 'fluxo', [skill.key]: 'sem' }));
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  delete env.ELECTRON_RUN_AS_NODE; env.BUILDERDEV_CONFIG_DIR = config; env.CLAUDE_CONFIG_DIR = claude; env.HOME = base; env.USERPROFILE = base;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); await page.waitForSelector('.app', { state: 'attached' }); await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades'; });
    const card = page.locator('.memory-item').filter({ hasText: 'one' }); await card.click();
    await page.getByText('esta já possui classificação própria', { exact: false }).waitFor();
    expect(await page.getByRole('button', { name: 'Associar tipo legado' }).count()).toBe(0);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
