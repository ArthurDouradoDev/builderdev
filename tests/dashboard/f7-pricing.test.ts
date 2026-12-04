import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { writeRoute } from '../../src/dashboard/write';
import { readUserConfig } from '../../src/user-config';

it('valida preços e os preserva em outras atualizações de configuração', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'builderdev-price-'));
  const ctx = { root: dir, env: { BUILDERDEV_CONFIG_DIR: join(dir, 'config') } };
  const price = { input: 0, output: 5, cacheRead: 0.1, cacheCreation: 1.25 };
  try {
    expect((await writeRoute('/api/config/pricing', { pricing: { modelo: price } }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/config', { theme: 'dark' }, ctx))?.status).toBe(200);
    expect(readUserConfig(undefined, ctx.env).pricing).toEqual({ modelo: price });
    expect((await writeRoute('/api/config/pricing', { pricing: { modelo: { ...price, input: -1 } } }, ctx))?.status).toBe(422);
    expect(readUserConfig(undefined, ctx.env).pricing).toEqual({ modelo: price });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
