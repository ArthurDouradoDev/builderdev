import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { discoverMcps } from '../../src/skills/mcps';

it('descobre metadados sem divulgar conexões e não modifica os arquivos', () => {
  const root = mkdtempSync(join(tmpdir(), 'builderdev-mcp-'));
  try {
    const project = join(root, '.mcp.json');
    const user = join(root, 'user.json');
    const secret = 'segredo-falso-9812';
    writeFileSync(project, JSON.stringify({ mcpServers: { alpha: { command: secret, args: [secret], env: { TOKEN: secret }, headers: { Authorization: secret } } } }));
    writeFileSync(user, JSON.stringify({ mcpServers: { beta: { type: 'http', url: `https://user:${secret}@example.test` } } }));
    const before = [readFileSync(project), readFileSync(user)];
    const result = discoverMcps(root, user);
    expect(result).toEqual([{ name: 'alpha', origin: 'projeto', transport: 'stdio' }, { name: 'beta', origin: 'usuario', transport: 'http' }]);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect([readFileSync(project), readFileSync(user)]).toEqual(before);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

it('estima peso somente quando há metadados de ferramentas no arquivo', () => {
  const root = mkdtempSync(join(tmpdir(), 'builderdev-mcp-meta-'));
  try {
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { local: { tools: [{ name: 'consultar', description: 'Consulta dados', inputSchema: { type: 'object' } }] } } }));
    expect(discoverMcps(root, join(root, 'ausente'))[0]).toMatchObject({ name: 'local', tools: 1, estimatedTokens: expect.any(Number) });
  } finally { rmSync(root, { recursive: true, force: true }); }
});
