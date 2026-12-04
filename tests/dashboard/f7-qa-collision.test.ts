import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';
import { readCatalog } from '../../src/skills/catalog';

it('mantém distintas skills homônimas de projetos e edita o projeto selecionado', { timeout: 30000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-collision-'));
  const root = join(base, 'projects'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config); mkdirSync(claude);
  for (const project of ['alpha', 'beta']) {
    const dir = join(root, project, '.claude', 'skills', 'review'); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: Skill de ${project}\n---\n`);
    writeFileSync(join(root, project, '.mcp.json'), JSON.stringify({ mcpServers: { sharedname: { type: project === 'alpha' ? 'http' : 'stdio' } } }));
  }
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), BUILDERDEV_CONFIG_DIR: config, CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow();
    await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades'; });
    const view = page.locator('#v-capacidades.on');
    await view.getByText('Skill de beta', { exact: false }).first().waitFor();
    await view.getByRole('button', { name: /Skill de beta/ }).click();
    expect(await view.getByText('Projeto: beta', { exact: false }).count()).toBeGreaterThan(0);
    await page.reload();
    await view.getByText('Projeto: beta', { exact: false }).waitFor();
    await view.getByLabel('Tipo da skill').selectOption('portao');
    await page.waitForTimeout(500);
    expect(existsSync(join(root, 'alpha', '.dev/.local/skills-meta.json'))).toBe(false);
    expect(existsSync(join(root, 'beta', '.dev/.local/skills-meta.json'))).toBe(true);
    expect(await view.getByText('Skill de alpha', { exact: false }).count()).toBeGreaterThan(0);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});

it('conta MCPs homônimos de projetos distintos separadamente', { timeout: 30000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-mcp-'));
  const root = join(base, 'projects'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config); mkdirSync(claude);
  for (const project of ['alpha', 'beta']) {
    const dir = join(root, project); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { sharedname: { type: project === 'alpha' ? 'http' : 'stdio' } } }));
  }
  writeFileSync(join(base, '.claude.json'), JSON.stringify({ mcpServers: { globalserver: { type: 'http' } } }));
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), BUILDERDEV_CONFIG_DIR: config, CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades?cap=mcps'; });
    const view = page.locator('#v-capacidades.on'); await view.getByText('sharedname').first().waitFor();
    expect(await view.getByText('sharedname', { exact: true }).count()).toBe(2);
    expect(await view.getByText('globalserver', { exact: true }).count()).toBe(1);
    expect(await view.getByText('3', { exact: true }).count()).toBeGreaterThan(0);
    expect(await view.getByText('projeto · http').count()).toBe(1);
    expect(await view.getByText('projeto · stdio').count()).toBe(1);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});

it('oferece uma aba por projeto na visão Por projeto', { timeout: 30000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-tabs-'));
  const root = join(base, 'projects'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config); mkdirSync(claude);
  for (const project of ['alpha', 'beta']) mkdirSync(join(root, project), { recursive: true });
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), BUILDERDEV_CONFIG_DIR: config, CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades?cap=projeto'; });
    const view = page.locator('#v-capacidades.on'); await view.getByLabel('Projeto').waitFor();
    expect(await view.getByRole('button', { name: 'alpha', exact: true }).count()).toBe(1);
    expect(await view.getByRole('button', { name: 'beta', exact: true }).count()).toBe(1);
    await view.getByRole('button', { name: 'beta', exact: true }).click();
    await view.getByRole('heading', { name: 'beta', exact: true }).waitFor();
    await page.reload();
    await view.getByRole('heading', { name: 'beta', exact: true }).waitFor();
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});


it('distingue instalações homônimas dentro do mesmo projeto', () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-installations-'));
  try {
    const root = join(base, 'project'), config = join(base, 'config');
    for (const folder of ['one', 'two']) {
      const dir = join(root, '.claude', 'skills', folder); mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${folder}\n---\n`);
    }
    const skills = readCatalog(root, config);
    expect(skills).toHaveLength(2);
    expect(new Set(skills.map(skill => skill.key)).size).toBe(2);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
