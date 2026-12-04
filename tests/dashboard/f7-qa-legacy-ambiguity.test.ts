import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readCatalog } from '../../src/skills/catalog';

it('preserva desativação legada quando é adicionada instalação homônima', () => {
  const base = mkdtempSync(join(tmpdir(), 'f7-legacy-ambiguity-'));
  const project = join(base, 'project'), claude = join(base, 'claude');
  const create = (name: string) => { const dir = join(project, '.claude', 'skills', name); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, 'SKILL.md'), `---\nname: review\ndescription: ${name}\n---\n`); };
  try {
    create('one'); mkdirSync(join(project, '.dev'));
    writeFileSync(join(project, '.dev', 'skills.yml'), 'disabled:\n  - projeto:review\n');
    expect(readCatalog(project, claude)[0]).toMatchObject({ description: 'one', active: false });
    create('two');
    expect(readCatalog(project, claude).find(skill => skill.description === 'one')).toMatchObject({ active: false });
  } finally { rmSync(base, { recursive: true, force: true }); }
});
