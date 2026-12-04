import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readCatalog } from '../../src/skills/catalog';
import { writeRoute } from '../../src/dashboard/write';

it('resolve registros legados separadamente, preserva escolhas e exige confirmação', async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-resolve-'));
  const root = join(base, 'projects'), project = join(root, 'p'), claude = join(base, 'claude');
  for (const name of ['one', 'two']) {
    const dir = join(project, '.claude', 'skills', name); mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${name}\n---\n`);
  }
  mkdirSync(join(project, '.dev', '.local'), { recursive: true });
  const yaml = join(project, '.dev', 'skills.yml'), meta = join(project, '.dev', '.local', 'skills-meta.json');
  writeFileSync(yaml, 'design:\n  skill: review\ndisabled:\n  - projeto:review\n');
  writeFileSync(meta, JSON.stringify({ 'projeto:review': 'portao' }));
  const ctx = { root, env: { CLAUDE_CONFIG_DIR: claude } };
  try {
    const [one, two] = readCatalog(project, claude);
    expect(one).toMatchObject({ active: false, legacyDisabled: true, legacyType: 'portao', type: 'sem' });
    expect(two).toMatchObject({ active: false, legacyDisabled: true, legacyType: 'portao' });
    const beforeYaml = readFileSync(yaml, 'utf8'), beforeMeta = readFileSync(meta, 'utf8');
    expect((await writeRoute('/api/capabilities/skills/resolve-active', { project: 'p', key: one!.key, confirmed: false }, ctx))?.status).toBe(422);
    expect((await writeRoute('/api/capabilities/skills/resolve-type', { project: 'p', key: one!.key }, ctx))?.status).toBe(422);
    expect(readFileSync(yaml, 'utf8')).toBe(beforeYaml); expect(readFileSync(meta, 'utf8')).toBe(beforeMeta);
    expect((await writeRoute('/api/capabilities/skills/active', { project: 'p', key: one!.key, active: true }, ctx))?.status).toBe(409);
    expect((await writeRoute('/api/capabilities/skills/type', { project: 'p', key: two!.key, type: 'fluxo' }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/capabilities/skills/resolve-type', { project: 'p', key: two!.key, confirmed: true }, ctx))?.status).toBe(409);
    expect((await writeRoute('/api/capabilities/skills/resolve-type', { project: 'p', key: one!.key, confirmed: true }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/capabilities/skills/resolve-active', { project: 'p', key: one!.key, confirmed: true }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/capabilities/skills/resolve-active', { project: 'p', key: one!.key, confirmed: true }, ctx))?.status).toBe(409);
    expect(readCatalog(project, claude)).toEqual(expect.arrayContaining([expect.objectContaining({ key: one!.key, active: false, type: 'portao', legacyType: null }), expect.objectContaining({ key: two!.key, active: true, type: 'fluxo' })]));
    expect(readFileSync(yaml, 'utf8')).toContain('skill: review');
    expect(readFileSync(yaml, 'utf8')).not.toContain('  - projeto:review\n');
    expect(JSON.parse(readFileSync(meta, 'utf8'))).not.toHaveProperty('projeto:review');
  } finally { rmSync(base, { recursive: true, force: true }); }
});
