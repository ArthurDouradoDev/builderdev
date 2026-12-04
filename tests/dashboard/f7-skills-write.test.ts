import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { writeRoute } from '../../src/dashboard/write';
import { readCatalog } from '../../src/skills/catalog';
import { readRoles } from '../../src/skills/roles';

it('grava tipo e desativação sem mudar skill nem mapa antigo de papéis', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'builderdev-f7-skill-'));
  const project = join(dir, 'p'), config = join(dir, 'claude'), skill = join(project, '.claude/skills/review/SKILL.md');
  mkdirSync(join(project, '.claude/skills/review'), { recursive: true }); mkdirSync(join(project, '.dev'));
  const content = '---\nname: review\ndescription: Revisão de design\n---\n';
  writeFileSync(skill, content); writeFileSync(join(project, '.dev/skills.yml'), 'design:\n  skill: review\n  why: Revisão visual\n');
  mkdirSync(join(dir, 'q'));
  const ctx = { root: dir, env: { CLAUDE_CONFIG_DIR: config } };
  try {
    expect((await writeRoute('/api/capabilities/skills/type', { project: 'p', key: 'projeto:review', type: 'portao' }, ctx))?.status).toBe(200);
    expect((await writeRoute('/api/capabilities/skills/active', { project: 'p', key: 'projeto:review', active: false }, ctx))?.status).toBe(200);
    expect(readCatalog(project, config)[0]).toMatchObject({ type: 'portao', active: false, role: 'design' });
    expect(readRoles(project).problems).toEqual([]);
    expect(readFileSync(skill, 'utf8')).toBe(content);
    expect((await writeRoute('/api/capabilities/skills/type', { project: 'p', key: 'projeto:outro', type: 'fluxo' }, ctx))?.status).toBe(404);
    expect((await writeRoute('/api/capabilities/skills/promote', { project: 'p', key: 'projeto:review', confirmed: false }, ctx))?.status).toBe(422);
    expect((await writeRoute('/api/capabilities/skills/promote', { project: 'p', key: 'projeto:review', confirmed: true }, ctx))?.status).toBe(200);
    expect(readFileSync(join(config, 'skills/review/SKILL.md'), 'utf8')).toBe(content);
    expect((await writeRoute('/api/capabilities/skills/promote', { project: 'p', key: 'projeto:review', confirmed: true }, ctx))?.status).toBe(409);
    expect((await writeRoute('/api/capabilities/skills/add', { project: 'q', sourceProject: 'p', key: 'projeto:review' }, ctx))?.status).toBe(200);
    expect(readFileSync(join(dir, 'q/.claude/skills/review/SKILL.md'), 'utf8')).toBe(content);
    expect((await writeRoute('/api/capabilities/skills/add', { project: 'q', sourceProject: 'p', key: 'projeto:review' }, ctx))?.status).toBe(409);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('recusa escrita por junction fora do projeto', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'builderdev-f7-junction-'));
  const project = join(dir, 'p'), outside = join(dir, 'outside');
  mkdirSync(join(project, '.claude/skills/review'), { recursive: true }); mkdirSync(join(project, '.dev')); mkdirSync(outside);
  writeFileSync(join(project, '.claude/skills/review/SKILL.md'), '---\nname: review\ndescription: Revisão\n---\n');
  symlinkSync(outside, join(project, '.dev/.local'), 'junction');
  try {
    const result = await writeRoute('/api/capabilities/skills/type', { project: 'p', key: 'projeto:review', type: 'fluxo' }, { root: dir, env: { CLAUDE_CONFIG_DIR: join(dir, 'claude') } });
    expect(result?.status).toBe(403);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
