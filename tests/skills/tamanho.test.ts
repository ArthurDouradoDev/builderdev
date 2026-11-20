import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PLAN_TYPES, readPlanProfile } from '../../src/plan/types';
import { ROLES } from '../../src/skills/roles';

// Corpo de skill até 8 KB (CONCEPCAO §4.4): o Codex corta em 8.000 bytes e o Claude Code
// reanexa só o começo de cada skill depois de compactar.
const SKILL_MAX_BYTES = 8000;

const skillsDir = fileURLToPath(new URL('../../skills/', import.meta.url));
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => [entry.name, join(skillsDir, entry.name, 'SKILL.md')] as const);

describe('tamanho das skills', () => {
  it('há skills para checar', () => {
    expect(skills.length).toBeGreaterThan(0);
  });

  it.each(skills)('%s/SKILL.md tem no máximo 8.000 bytes', (_, file) => {
    // CRLF conta como LF: o tamanho não pode depender do checkout no Windows.
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(SKILL_MAX_BYTES);
  });
});

describe('tamanho dos perfis e checklists', () => {
  it.each(PLAN_TYPES)('perfil %s tem até 40 linhas de corpo', (type) => {
    const { guidance } = readPlanProfile(type);
    expect(guidance.length).toBeGreaterThan(0);
    expect(guidance.split('\n').length).toBeLessThanOrEqual(40);
  });

  it.each(ROLES)('checklist %s tem até 25 itens', (gate) => {
    const text = readFileSync(new URL(`../../templates/gates/${gate}.md`, import.meta.url), 'utf8');
    const items = text.match(/^\s*(?:[-*+]|\d+[.)])[ \t]+\S/gm) ?? [];
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(25);
  });
});
