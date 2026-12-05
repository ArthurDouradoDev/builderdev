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
  return skills.map(skill => ({ ...skill, key: `${skillKey(skill.origin, skill.id)}#${createHash('sha256').update(skill.path).digest('hex')}` }));
}

export function readCatalog(root: string, configDir: string) {
  let meta: Record<string, unknown> = {};
  try { const parsed: unknown = JSON.parse(readFileSync(join(root, META_FILE), 'utf8')); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed as Record<string, unknown>; } catch { /* índice ausente ou ilegível */ }
  let disabled: string[] = [];
  try { const doc = parseDocument(readFileSync(join(root, SKILLS_FILE), 'utf8')); const raw: unknown = (doc.toJS() as Record<string, unknown> | null)?.disabled; if (!doc.errors.length && Array.isArray(raw)) disabled = raw.filter((x): x is string => typeof x === 'string'); } catch { /* arquivo ausente */ }
  const roles = readRoles(root).roles;
  const indexed = keyedSkills(root, configDir);
  return indexed.map(({ path, ...skill }) => {
    const key = skill.key;
    const legacy = skillKey(skill.origin, skill.id);
    const unique = indexed.filter(item => skillKey(item.origin, item.id) === legacy).length === 1;
    const saved = meta[key] ?? (unique ? meta[legacy] : undefined);
    const type: SkillType = typeof saved === 'string' && SKILL_TYPES.includes(saved as SkillType) ? saved as SkillType : 'sem';
    const role = [...roles].find(([, assignment]) => assignment.skill === skill.id)?.[0] ?? null;
    const suggestion: SkillType = role ? 'portao' : /plan|workflow|fluxo/i.test(`${skill.name} ${skill.description}`) ? 'fluxo' : 'especialidade';
    let bytes = 0; try { bytes = statSync(path).size; } catch { /* arquivo removido */ }
    const legacyType = !unique && typeof meta[legacy] === 'string' && SKILL_TYPES.includes(meta[legacy] as SkillType) ? meta[legacy] as SkillType : null;
    const legacyDisabled = !unique && disabled.includes(legacy);
    return { ...skill, key, type, suggestion, role, bytes, legacyType, typeExplicit: Object.hasOwn(meta, key), legacyDisabled, active: !disabled.includes(key) && !disabled.includes(legacy) };
  });
}

/** Preserves legacy role maps and comments. Callers must validate destination containment before writing. */
export function disabledSkillsDocument(root: string, key: string, active: boolean, legacy?: string): string {
  const file = join(root, SKILLS_FILE);
  const doc = parseDocument(existsSync(file) ? readFileSync(file, 'utf8') : '{}\n');
  if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error('skills.yml inválido');
  const current: unknown = (doc.toJS() as Record<string, unknown> | null)?.disabled;
  if (current !== undefined && (!Array.isArray(current) || current.some(x => typeof x !== 'string'))) throw new Error('lista disabled inválida');
  const next = new Set(current as string[] | undefined);
  if (legacy) next.delete(legacy);
  if (active) next.delete(key); else next.add(key);
  doc.set('disabled', [...next].sort());
  return doc.toString();
}
