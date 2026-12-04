import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { readCatalog } from '../skills/catalog';
import { discoverMcps } from '../skills/mcps';
import { defaultProjectsDir, projectSessions } from '../stats/transcripts';

export async function capabilitiesView(root: string, env: NodeJS.ProcessEnv) {
  const projects = (await readdir(root, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith('.') && x.name !== 'node_modules');
  const config = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const userFile = join(env.USERPROFILE || env.HOME || homedir(), '.claude.json');
  return { projects: projects.map(({ name }) => {
    const dir = join(root, name);
    const sessions = projectSessions(dir, defaultProjectsDir(env)).sessions;
    return { name, openingTokens: sessions.at(-1)?.openingTokens ?? null, skills: readCatalog(dir, config), mcps: discoverMcps(dir, userFile) };
  }) };
}
