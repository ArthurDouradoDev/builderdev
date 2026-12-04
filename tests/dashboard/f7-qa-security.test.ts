import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
import { expect, it } from 'vitest';
import { startServer } from '../../src/dashboard/server';

it('protege GET e POST e omite segredos das duas configurações MCP', async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-sec-')), root = join(base, 'root'), project = join(root, 'p'), claude = join(base, 'claude');
  mkdirSync(project, { recursive: true }); mkdirSync(claude);
  const secret = 'falso-segredo-f7-7193', projectFile = join(project, '.mcp.json'), userFile = join(base, '.claude.json');
  const config = { command: secret, args: [secret], env: { TOKEN: secret }, headers: { Authorization: secret }, url: `https://user:${secret}@example.test` };
  writeFileSync(projectFile, JSON.stringify({ mcpServers: { projeto: config } }));
  writeFileSync(userFile, JSON.stringify({ mcpServers: { usuario: config } }));
  const before = [readFileSync(projectFile), readFileSync(userFile)];
  const server = await startServer({ root, port: 0, uiDir: join(base, 'ui'), env: { CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base, BUILDERDEV_CONFIG_DIR: join(base, 'config') } });
  try {
    const token = server.token, url = server.url;
    const badHost = (path: string, method: string) => new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: server.port, path, method, headers: { host: 'evil.test', origin: url, 'x-builderdev-token': token } }, res => { res.resume(); res.on('end', () => resolve(res.statusCode!)); });
      req.on('error', reject); req.end();
    });
    for (const path of ['/api/agents', '/api/capabilities']) {
      const get = (headers: Record<string, string>) => fetch(url + path, { headers });
      expect((await get({ 'x-builderdev-token': token })).status).toBe(200);
      expect((await get({ 'x-builderdev-token': 'wrong' })).status).toBe(403);
      expect((await get({ 'x-builderdev-token': token, origin: 'http://evil.test' })).status).toBe(403);
      expect(await badHost(path, 'GET')).toBe(403);
    }
    const response = await fetch(url + '/api/capabilities', { headers: { 'x-builderdev-token': token } });
    const body = await response.text(); expect(body).toContain('projeto'); expect(body).toContain('usuario'); expect(body).not.toContain(secret);
    for (const path of ['/api/config/pricing', '/api/capabilities/skills/type']) {
      const post = (headers: Record<string, string>) => fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
      expect((await post({ origin: url, 'x-builderdev-token': 'wrong' })).status).toBe(403);
      expect((await post({ origin: 'http://evil.test', 'x-builderdev-token': token })).status).toBe(403);
      expect(await badHost(path, 'POST')).toBe(403);
    }
    expect([readFileSync(projectFile), readFileSync(userFile)]).toEqual(before);
  } finally { await server.close(); rmSync(base, { recursive: true, force: true }); }
});

it('não expõe segredos de projeto e usuário no Electron', { timeout: 30000 }, async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-secret-ui-')), root = join(base, 'root'), project = join(root, 'p'), claude = join(base, 'claude'), config = join(base, 'config');
  mkdirSync(project, { recursive: true }); mkdirSync(claude); mkdirSync(config);
  const secret = 'falso-ui-mcp-9832', files = [join(project, '.mcp.json'), join(base, '.claude.json')];
  const settings = { command: secret, args: [secret], env: { TOKEN: secret }, headers: { Authorization: secret }, url: `https://a:${secret}@example.test` };
  writeFileSync(files[0]!, JSON.stringify({ mcpServers: { projeto: settings } })); writeFileSync(files[1]!, JSON.stringify({ mcpServers: { usuario: settings } }));
  const before = files.map(file => readFileSync(file)); writeFileSync(join(config, 'config.json'), JSON.stringify({ rootDir: root, onboardingDone: true }));
  const env: Record<string, string> = { ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), BUILDERDEV_CONFIG_DIR: config, CLAUDE_CONFIG_DIR: claude, HOME: base, USERPROFILE: base }; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({ executablePath: createRequire(import.meta.url)('electron') as string, args: [join(process.cwd(), 'dist/desktop/main.cjs')], env });
  try {
    const logs: string[] = []; app.process().stdout?.on('data', c => logs.push(String(c))); app.process().stderr?.on('data', c => logs.push(String(c)));
    const page = await app.firstWindow(); page.on('console', m => logs.push(m.text())); page.on('pageerror', e => logs.push(e.message));
    await page.evaluate(() => { (globalThis as unknown as { location: { hash: string } }).location.hash = '#/capacidades?cap=mcps'; });
    const view = page.locator('#v-capacidades.on'); await view.getByText('projeto', { exact: true }).waitFor(); await view.getByText('usuario', { exact: true }).waitFor();
    expect(await page.content()).not.toContain(secret); expect(logs.join('\n')).not.toContain(secret); expect(files.map(file => readFileSync(file))).toEqual(before);
  } finally { await app.close(); rmSync(base, { recursive: true, force: true }); }
});
