import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SKILLS_DIR = fileURLToPath(new URL('../../skills', import.meta.url));
/** Soma das descrições das skills que a IA pode disparar: elas entram no contexto de toda sessão. */
const DESCRIPTIONS_MAX = 1500;

const skills = readdirSync(SKILLS_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => {
    const text = readFileSync(join(SKILLS_DIR, d.name, 'SKILL.md'), 'utf8');
    const frontmatter = parse(text.split(/^---\r?$/m)[1]!) as Record<string, unknown>;
    return { name: d.name, frontmatter };
  });

describe('skills disparáveis pela IA', () => {
  it('só o setup é exclusivo do usuário', () => {
    const userOnly = skills.filter((s) => s.frontmatter['disable-model-invocation'] === true).map((s) => s.name);
    expect(userOnly).toEqual(['setup']);
  });

  it('as do dia a dia podem ser disparadas, cada uma com a condição de disparo na descrição', () => {
    const invocable = new Map(skills.filter((s) => s.frontmatter['disable-model-invocation'] !== true).map((s) => [s.name, String(s.frontmatter.description)]));
    for (const name of ['plan', 'panorama', 'sync', 'wrap', 'recall']) {
      expect(invocable.get(name), name).toMatch(/\bUse (quando|antes)\b/);
    }
  });

  it(`a soma das descrições das skills disparáveis fica em até ${DESCRIPTIONS_MAX} caracteres`, () => {
    const total = skills
      .filter((s) => s.frontmatter['disable-model-invocation'] !== true)
      .reduce((sum, s) => sum + String(s.frontmatter.description ?? '').length, 0);
    expect(total).toBeLessThanOrEqual(DESCRIPTIONS_MAX);
  });
});
