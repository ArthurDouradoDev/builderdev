import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readEntry } from '../memory/schema';

export interface IndexedSkill {
  id: string;
  name: string;
  description: string;
  origin: 'projeto' | 'usuario' | 'plugin';
  plugin?: string;
  path: string;
}

export const SKILLS_INDEX = '.dev/.local/skills.md';

const skillFrontmatterCache = new Map<string, { sig: string; name: string; description: string } | null>();
const jsonCache = new Map<string, { sig: string; data: Record<string, unknown> }>();

function readJson(file: string): Record<string, unknown> {
  try {
    const st = statSync(file);
    const sig = `${st.mtimeMs}:${st.size}`;
    const cached = jsonCache.get(file);
    if (cached?.sig === sig) return cached.data;
    const data: unknown = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    const rec = asRecord(data);
    if (jsonCache.size >= 256) jsonCache.delete(jsonCache.keys().next().value!);
    jsonCache.set(file, { sig, data: rec });
    return rec;
  } catch {
    jsonCache.delete(file);
    return {};
  }
}

function readSkillMeta(path: string, fallbackName: string): { name: string; description: string } | null {
  try {
    const st = statSync(path);
    const sig = `${st.mtimeMs}:${st.size}`;
    const cached = skillFrontmatterCache.get(path);
    if (cached && cached.sig === sig) return { name: cached.name, description: cached.description };
    const { frontmatter } = readEntry(path);
    const name = oneLine(frontmatter.name ?? fallbackName);
    const description = oneLine(frontmatter.description);
    if (!name || !description || /\s/.test(name)) return null;
    if (skillFrontmatterCache.size >= 1024) skillFrontmatterCache.delete(skillFrontmatterCache.keys().next().value!);
    skillFrontmatterCache.set(path, { sig, name, description });
    return { name, description };
  } catch {
    skillFrontmatterCache.delete(path);
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function folders(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !entry.name.startsWith('.') && (entry.isDirectory() || entry.isSymbolicLink()))
      .map((entry) => join(dir, entry.name)).sort();
  } catch {
    return [];
  }
}

function sameProject(path: unknown, root: string): boolean {
  if (typeof path !== 'string') return false;
  const diff = relative(resolve(path), resolve(root));
  return diff === '' || (!isAbsolute(diff) && diff !== '..' && !diff.startsWith(`..${sep}`));
}

const oneLine = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

function localPlugin(plugin: string, marketplaces: Record<string, unknown>): string | undefined {
  const [name, marketplace] = plugin.split('@');
  if (!marketplace) return;
  const { source, installLocation } = asRecord(marketplaces[marketplace]);
  if (asRecord(source).source !== 'directory' || typeof installLocation !== 'string' || !isAbsolute(installLocation)) return;
  const { plugins } = readJson(join(installLocation, '.claude-plugin', 'marketplace.json'));
  if (!Array.isArray(plugins)) return;
  const entry = plugins.map(asRecord).find((item) => item.name === name);
  if (typeof entry?.source !== 'string') return;
  const directory = resolve(installLocation, entry.source);
  if (sameProject(installLocation, directory) && existsSync(join(directory, '.claude-plugin', 'plugin.json'))) return directory;
}

/** Inventário em disco. Usa os caminhos de instalação ativos do registro, sem varrer versões antigas do cache. */
export function discoverSkills(root: string, configDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')): IndexedSkill[] {
  const skills: IndexedSkill[] = [];
  const seen = new Set<string>();
  const add = (directory: string, origin: IndexedSkill['origin'], plugin?: string) => {
    const path = resolve(directory, 'SKILL.md');
    const meta = readSkillMeta(path, basename(directory));
    if (!meta) return;
    const { name, description } = meta;
    const id = plugin ? `${plugin.split('@')[0]}:${name}` : name;
    const key = JSON.stringify([origin, plugin, path]);
    if (seen.has(key)) return;
    seen.add(key);
    skills.push({ id, name, description, origin, ...(plugin ? { plugin } : {}), path });
  };

  const personal = join(configDir, 'skills');
  for (const directory of folders(join(root, '.claude', 'skills'))) add(directory, 'projeto');
  for (const directory of folders(personal)) {
    if (basename(directory) !== 'synced') add(directory, 'usuario');
  }

  const pluginDir = resolve(configDir, 'plugins');
  const plugins = asRecord(readJson(join(pluginDir, 'installed_plugins.json')).plugins);
  const marketplaces = readJson(join(pluginDir, 'known_marketplaces.json'));
  for (const plugin of Object.keys(plugins).sort()) {
    const installations = plugins[plugin];
    if (!Array.isArray(installations)) continue;
    for (const installation of installations) {
      const { scope, projectPath, installPath } = asRecord(installation);
      if ((scope === 'project' || scope === 'local') && !sameProject(projectPath, root)) continue;
      if (typeof installPath !== 'string' || !isAbsolute(installPath)) continue;
      const pluginRoot = localPlugin(plugin, marketplaces) ?? installPath;
      const manifest = readJson(join(pluginRoot, '.claude-plugin', 'plugin.json'));
      const paths = Array.isArray(manifest.skills) ? manifest.skills : [manifest.skills];
      for (const directory of folders(join(pluginRoot, 'skills'))) add(directory, 'plugin', plugin);
      for (const path of paths) {
        if (typeof path !== 'string') continue;
        const directory = resolve(pluginRoot, path);
        if (!sameProject(pluginRoot, directory)) continue;
        if (existsSync(join(directory, 'SKILL.md'))) add(directory, 'plugin', plugin);
        else for (const child of folders(directory)) add(child, 'plugin', plugin);
      }
    }
  }

  const key = (skill: IndexedSkill) => [skill.id, skill.origin, skill.plugin ?? '', skill.path].join('\0');
  return skills.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);
}

export function formatSkills(skills: IndexedSkill[]): string {
  const lines = skills.map(({ id, description, origin, plugin }) =>
    `- ${id} · ${plugin ? `plugin ${plugin}` : origin} · ${description}`);
  return ['<!-- GERADO por builderdev skills; não editar -->', '# Skills instaladas', '', ...lines, ''].join('\n');
}

export function indexSkills(root: string): IndexedSkill[] {
  const skills = discoverSkills(root);
  const file = join(root, SKILLS_INDEX);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, formatSkills(skills));
  return skills;
}
