import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { writeRoute } from '../../src/dashboard/write';
import { readCatalog } from '../../src/skills/catalog';

it('preserva desativação e tipo quando outra instalação homônima aparece', async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-keys-')), root = join(base, 'projects'), p = join(root, 'p'), claude = join(base, 'claude');
  const create = (folder: string) => { const dir = join(p, '.claude', 'skills', folder); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${folder}\n---\n`); };
  create('one');
  try {
    const ctx = { root, env: { CLAUDE_CONFIG_DIR: claude } }, first = readCatalog(p, claude)[0]!;
    expect((await writeRoute('/api/capabilities/skills/type', { project: 'p', key: first.key, type: 'portao' }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/capabilities/skills/active', { project: 'p', key: first.key, active: false }, ctx))?.status).toBe(200);
    create('two');
    const original = readCatalog(p, claude).find(s => s.description === 'one');
    expect(original).toMatchObject({ key: first.key, active: false, type: 'portao' });
    rmSync(join(p, '.claude', 'skills', 'two'), { recursive: true });
    expect(readCatalog(p, claude)[0]).toMatchObject({ key: first.key, active: false, type: 'portao' });
  } finally { rmSync(base, { recursive: true, force: true }); }
});


it('lê aliases legados somente quando inequívocos e preserva campos locais', async () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-qa-legacy-')), root = join(base, 'projects'), p = join(root, 'p'), claude = join(base, 'claude');
  const create = (folder: string) => { const dir = join(p, '.claude', 'skills', folder); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${folder}\n---\n`); };
  try {
    create('one'); mkdirSync(join(p, '.dev', '.local'), { recursive: true });
    writeFileSync(join(p, '.dev', '.local', 'skills-meta.json'), JSON.stringify({ 'projeto:review': 'fluxo', custom: 'keep' }));
    writeFileSync(join(p, '.dev', 'skills.yml'), 'design:\n  skill: review\ndisabled:\n  - projeto:review\n');
    expect(readCatalog(p, claude)[0]).toMatchObject({ type: 'fluxo', active: false });
    const ctx = { root, env: { CLAUDE_CONFIG_DIR: claude } };
    expect((await writeRoute('/api/capabilities/skills/active', { project: 'p', key: 'projeto:review', active: true }, ctx))?.status).toBe(200);
    expect(readCatalog(p, claude)[0]).toMatchObject({ active: true });
    create('two');
    expect(readCatalog(p, claude).every(skill => skill.type === 'sem')).toBe(true);
    expect((await writeRoute('/api/capabilities/skills/type', { project: 'p', key: 'projeto:review', type: 'portao' }, ctx))?.status).toBe(404);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
