import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Only explicit metadata leaves this module; connection settings and errors never do. */
export interface McpInfo {
  name: string;
  origin: 'projeto' | 'usuario';
  transport: 'stdio' | 'http' | 'sse' | 'desconhecido';
  tools?: number;
  estimatedTokens?: number;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function read(path: string): Record<string, unknown> {
  try { return record(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')) as unknown); }
  catch { return {}; }
}

/** Read-only discovery. Do not return command, args, URL, env, headers or raw errors. */
export function discoverMcps(root: string, userFile = join(homedir(), '.claude.json')): McpInfo[] {
  const result: McpInfo[] = [];
  const add = (servers: unknown, origin: McpInfo['origin']) => {
    for (const [name, raw] of Object.entries(record(servers))) {
      if (!/^[\w.-]{1,120}$/.test(name)) continue;
      const config = record(raw);
      const type = config.type;
      const transport: McpInfo['transport'] = type === 'http' || type === 'sse' || type === 'stdio' ? type : typeof config.command === 'string' ? 'stdio' : 'desconhecido';
      const metadata = Array.isArray(config.tools) ? config.tools : null;
      const measured = metadata?.map(item => {
        const tool = record(item);
        return { name: typeof tool.name === 'string' ? tool.name : '', description: typeof tool.description === 'string' ? tool.description : '', inputSchema: record(tool.inputSchema) };
      });
      result.push({ name, origin, transport, ...(measured ? { tools: measured.length, estimatedTokens: Math.ceil(Buffer.byteLength(JSON.stringify(measured), 'utf8') / 4) } : {}) });
    }
  };
  add(read(join(root, '.mcp.json')).mcpServers, 'projeto');
  const user = read(userFile);
  add(user.mcpServers, 'usuario');
  const projects = record(user.projects);
  const comparable = (path: string) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
  for (const [project, data] of Object.entries(projects)) {
    if (comparable(project) === comparable(root)) add(record(data).mcpServers, 'projeto');
  }
  return result.sort((a, b) => a.name.localeCompare(b.name) || a.origin.localeCompare(b.origin));
}
