import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { lintPlanSource } from '../../src/plan/lint';
import { readRoles, ROLES_FILE } from '../../src/skills/roles';
import { planSource } from '../helpers/repo';

it('valida o mapa por papel e só avisa quando a skill não está instalada', () => {
  const root = mkdtempSync(join(tmpdir(), 'builderdev-roles-'));
  const installed = new Set(['dev:review']);
  try {
    mkdirSync(join(root, '.dev'));
    expect(readRoles(root, installed).problems).toEqual([]);
    const file = join(root, ROLES_FILE);
    for (const empty of ['# Sem vínculos\r\n', '{}\n']) {
      writeFileSync(file, empty);
      expect(readRoles(root, installed)).toEqual({ roles: new Map(), problems: [] });
    }
    writeFileSync(file, 'design:\r\n  skill: dev:review\r\n  why: usa os tokens do projeto\r\nseguranca: { skill: audit, why: API pública }\r\noutro: { skill: audit, why: exemplo }\r\n');
    const { roles, problems } = readRoles(root, installed);
    expect(roles.get('design')).toEqual({ skill: 'dev:review', why: 'usa os tokens do projeto' });
    expect(problems).toMatchObject([
      { code: 'role-skill-missing', severity: 'aviso', line: 4 },
      { code: 'role-invalid', severity: 'erro', line: 5 },
    ]);
    writeFileSync(file, 'design: { skill: dev:review }\n');
    expect(readRoles(root, installed).problems).toMatchObject([{ code: 'role-assignment-invalid', severity: 'erro' }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('aceita papéis conhecidos nas fases e rejeita valores fora do enum', () => {
  expect(lintPlanSource(planSource('demo', [{ id: 'f1', skills: ['design', 'testes'] }]))).toEqual([]);
  expect(lintPlanSource(planSource('demo', [{ id: 'f1', skills: ['design', 'review'] }]))).toMatchObject([
    { code: 'role-invalid', severity: 'erro' },
  ]);
});
