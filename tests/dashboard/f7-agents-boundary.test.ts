import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { startServer } from '../../src/dashboard/server';

it('protege as leituras de agentes e capacidades com token e Origin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'builderdev-f7-'));
  mkdirSync(join(dir, 'projects')); mkdirSync(join(dir, 'claude')); mkdirSync(join(dir, 'ui'));
  const server = await startServer({ root: join(dir, 'projects'), port: 0, uiDir: join(dir, 'ui'), env: { CLAUDE_CONFIG_DIR: join(dir, 'claude'), HOME: dir, USERPROFILE: dir, BUILDERDEV_CONFIG_DIR: join(dir, 'config') } });
  try {
    for (const path of ['/api/agents', '/api/capabilities']) {
      expect((await fetch(server.url + path)).status).toBe(403);
      expect((await fetch(server.url + path, { headers: { 'x-builderdev-token': server.token, origin: 'http://example.test' } })).status).toBe(403);
      expect((await fetch(server.url + path, { headers: { 'x-builderdev-token': server.token } })).status).toBe(200);
    }
  } finally { await server.close(); rmSync(dir, { recursive: true, force: true }); }
});
