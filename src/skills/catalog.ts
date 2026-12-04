import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument, isMap } from 'yaml';
import { discoverSkills } from './index';
import { readRoles } from './roles';

export type SkillType = 'sem' | 'fluxo' | 'portao' | 'especialidade';
export const SKILL_TYPES: readonly SkillType[] = ['sem', 'fluxo', 'portao', 'especialidade'];
export const META_FILE = '.dev/.local/skills-meta.json';
export const SKILLS_FILE = '.dev/skills.yml';
export const skillKey = (origin: string, id: string) => `${origin}:${id}`;

export function keyedSkills(root: string, configDir: string) {
  const skills = discoverSkills(root, configDir);
  const counts = new Map<string, number>();
  for (const skill of skills) { const key = skillKey(skill.origin, skill.id); counts.set(key, (counts.get(key) ?? 0) + 1); }
  return skills.map(skill => {
    const base = skillKey(skill.origin, skill.id);
    const key = counts.get(base)! > 1 ? `${base}#${createHash('sha256').update(skill.path).digest('hex')}` : base;
    return { ...skill, key };
  });
}

export function readCatalog(root: string, configDir: string) {
  let meta: Record<string, unknown> = {};
  try { const parsed: unknown = JSON.parse(readFileSync(join(root, META_FILE), 'utf8')); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed as Record<string, unknown>; } catch { /* índice ausente ou ilegível */ }
  let disabled: string[] = [];
  try { const doc = parseDocument(readFileSync(join(root, SKILLS_FILE), 'utf8')); const raw: unknown = (doc.toJS() as Record<string, unknown> | null)?.disabled; if (!doc.errors.length && Array.isArray(raw)) disabled = raw.filter((x): x is string => typeof x === 'string'); } catch { /* arquivo ausente */ }
  const roles = readRoles(root).roles;
  return keyedSkills(root, configDir).map(({ path, ...skill }) => {
    const key = skill.key;
    const saved = meta[key];
    const type: SkillType = typeof saved === 'string' && SKILL_TYPES.includes(saved as SkillType) ? saved as SkillType : 'sem';
    const role = [...roles].find(([, assignment]) => assignment.skill === skill.id)?.[0] ?? null;
    const suggestion: SkillType = role ? 'portao' : /plan|workflow|fluxo/i.test(`${skill.name} ${skill.description}`) ? 'fluxo' : 'especialidade';
    let bytes = 0; try { bytes = statSync(path).size; } catch { /* arquivo removido */ }
    return { ...skill, key, type, suggestion, role, bytes, active: !disabled.includes(key) };
  });
}

/** Preserves legacy role maps and comments. Callers must validate destination containment before writing. */
export function disabledSkillsDocument(root: string, key: string, active: boolean): string {
  const file = join(root, SKILLS_FILE);
  const doc = parseDocument(existsSync(file) ? readFileSync(file, 'utf8') : '{}\n');
  if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error('skills.yml inválido');
  const current: unknown = (doc.toJS() as Record<string, unknown> | null)?.disabled;
  if (current !== undefined && (!Array.isArray(current) || current.some(x => typeof x !== 'string'))) throw new Error('lista disabled inválida');
  const next = new Set(current as string[] | undefined);
  if (active) next.delete(key); else next.add(key);
  doc.set('disabled', [...next].sort());
  return doc.toString();
}
