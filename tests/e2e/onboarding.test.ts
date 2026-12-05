/// <reference lib="dom" />
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';

it('onboarding obrigatório contém foco e entrega o foco à Torre ao concluir', { timeout: 60_000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev-onboarding-e2e-'));
  const config = join(base, 'config'), root = join(base, 'projetos'); mkdirSync(config); mkdirSync(root);
  writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: false }));
  const env: Record<string, string> = {}; for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  delete env.ELECTRON_RUN_AS_NODE; env.BUILDERDEV_CONFIG_DIR = config;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => document.activeElement?.id === 'onb-root');
    expect(await page.locator('.main').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i % 2 ? 'Tab' : 'Shift+Tab');
      expect(await page.evaluate(() => Boolean(document.activeElement?.closest('#onb')))).toBe(true);
    }
    await page.keyboard.press('Escape');
    expect(await page.locator('#app').evaluate((el) => el.classList.contains('onb-open'))).toBe(true);
    await page.locator('#onb-done').click();
    await page.waitForFunction(() => !document.getElementById('app')?.classList.contains('onb-open'));
    await page.waitForFunction(() => document.activeElement?.id === 'pal-btn');
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
