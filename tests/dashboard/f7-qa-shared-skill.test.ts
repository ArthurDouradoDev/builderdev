import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';

it('conta uma instalação de usuário compartilhada uma vez', { timeout: 30000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-shared-skill-'));
  const root = join(base, 'projects'), config = join(base, 'config'), claude = join(base, 'claude');
  mkdirSync(config); for (const p of ['alpha', 'beta']) mkdirSync(join(root, p), { recursive: true });
  mkdirSync(join(claude, 'skills', 'review'), { recursive: true });
  writeFileSync(join(claude, 'skills', 'review', 'SKILL.md'), '---\nname: review\ndescription: Skill compartilhada\n---\n');
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true, theme: 'light' }));
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), BUILDERDEV_CONFIG_DIR: config, CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow(); await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades'; });
    const view = page.locator('#v-capacidades.on'); await view.getByText('Skill compartilhada').first().waitFor();
    const group = view.getByRole('group', { name: 'Agrupar skills' });
    await group.getByRole('button', { name: 'Origem' }).click();
    await expect.poll(() => group.getByRole('button', { name: 'Origem' }).getAttribute('aria-pressed')).toBe('true');
    await group.getByRole('button', { name: 'Tipo' }).click();
    await expect.poll(() => group.getByRole('button', { name: 'Tipo' }).getAttribute('aria-pressed')).toBe('true');
    const kpi = view.locator('.f7-kpi').filter({ hasText: 'Skills instaladas' });
    expect(await kpi.locator('strong').textContent()).toBe('1');
    const list = view.locator('.f7-skill-list');
    expect(await list.getByRole('button', { name: /Skill compartilhada/ }).count()).toBe(1);
    await view.getByLabel('Projeto da skill').selectOption('beta');
    await view.getByText('Projeto: beta', { exact: false }).waitFor();
    await view.getByLabel('Tipo da skill').selectOption('portao');
    await expect.poll(() => existsSync(join(root, 'beta', '.dev/.local/skills-meta.json'))).toBe(true);
    expect(existsSync(join(root, 'alpha', '.dev/.local/skills-meta.json'))).toBe(false);
    expect(readFileSync(join(root, 'beta', '.dev/.local/skills-meta.json'), 'utf8')).toContain('portao');
    await page.reload();
    await view.getByText('Projeto: beta', { exact: false }).waitFor();
    expect(await view.getByLabel('Tipo da skill').inputValue()).toBe('portao');
    await view.getByLabel('Projeto da skill').selectOption('alpha');
    await expect.poll(() => view.getByLabel('Tipo da skill').inputValue()).toBe('sem');
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
