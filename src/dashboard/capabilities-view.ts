import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { readCatalog } from '../skills/catalog';
import { discoverMcps } from '../skills/mcps';
import { defaultProjectsDir, latestOpeningTokens } from '../stats/transcripts';

export async function capabilitiesView(root: string, env: NodeJS.ProcessEnv) {
  const projects = (await readdir(root, { withFileTypes: true })).filter((x) => x.isDirectory() && !x.name.startsWith('.') && x.name !== 'node_modules');
  const config = env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  const userFile = join(env.USERPROFILE || env.HOME || homedir(), '.claude.json');
  const projectsDir = defaultProjectsDir(env);
  const result = [];
  for (const { name } of projects) {
    await new Promise<void>((r) => setImmediate(r));
    const dir = join(root, name);
    result.push({
      name,
      openingTokens: latestOpeningTokens(dir, projectsDir),
      skills: readCatalog(dir, config),
      mcps: discoverMcps(dir, userFile),
    });
  }
  return { projects: result };
}
