import { describe, expect, it } from 'vitest';
import { isValidTaskUpdated } from '../../src/tasks/schema';
import { validateTargetPath } from '../../src/desktop/launch';

describe('regressões de validação f8', () => {
  it('recusa datas impossíveis mesmo em timestamps com fuso', () => {
    expect(isValidTaskUpdated('2026-02-30T12:00:00Z')).toBe(false);
    expect(isValidTaskUpdated('2024-02-29T12:00:00-03:00')).toBe(true);
    expect(isValidTaskUpdated('2026-04-31T12:00:00Z')).toBe(false);
  });
  it.skipIf(process.platform !== 'win32')('recusa caminhos sem drive absoluto no Windows', () => {
    expect(() => validateTargetPath('\\\\localhost\\compartilhamento')).toThrow(/absoluto/);
    expect(() => validateTargetPath('\\Windows')).toThrow(/absoluto/);
  });
});
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePlan } from '../../src/plan/parse';
import { createTask, promoteTask } from '../../src/tasks/store';

it('rejeita módulo de traversal e preserva # final no plano promovido', () => {
  const root = mkdtempSync(join(tmpdir(), 'builderdev-f8-promote-'));
  try {
    mkdirSync(join(root, '.dev', 'plans'), { recursive: true });
    const bad = createTask(root, { title: 'Módulo inválido', module: '..' });
    expect(() => promoteTask(root, bad.id)).toThrow(/módulo inválido/);
    const task = createTask(root, { title: 'Ajustar #', module: 'core' });
    const result = promoteTask(root, task.id);
    const plan = parsePlan(readFileSync(join(root, result.planPath), 'utf8'));
    expect(plan.headings.find((heading) => heading.level === 1)?.text).toBe('Ajustar #');
    expect(plan.bodyPhases[0]?.title).toBe('Ajustar #');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
