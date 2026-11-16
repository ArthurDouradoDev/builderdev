import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readPlanSteps } from '../../src/git/log';
import { findPlan } from '../../src/plan/find';
import { formatDate, formatPlanStatus, planStatus } from '../../src/plan/status';
import { readState } from '../../src/state';
import { makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let root: string;

beforeEach(() => {
  root = makeRepo('builderdev-plan-status-');
});

afterEach(() => {
  removeRepo(root);
});

/** Plano de uma fase com linhas extras no frontmatter, logo depois do `title`. */
function statusWith(...fields: string[]) {
  const source = planSource('p', [{ id: 'f1' }]).replace('title: Plano p\n', `title: Plano p\n${fields.map((f) => `${f}\n`).join('')}`);
  writePlan(root, 'p', source);
  return planStatus(findPlan(root, 'p'), readPlanSteps(root), readState(root));
}

describe('priority e target no status', { timeout: 30_000 }, () => {
  it('lê priority e target do frontmatter', () => {
    const status = statusWith('priority: media', 'target: 2026-11-15');

    expect(status.priority).toBe('media');
    expect(status.target).toBe('2026-11-15');
  });

  it('lê target com aspas', () => {
    expect(statusWith('target: "2026-11-15"').target).toBe('2026-11-15');
  });

  it('sem os campos, os dois são null', () => {
    const status = statusWith();

    expect(status.priority).toBeNull();
    expect(status.target).toBeNull();
  });

  it('valor inválido vira null, sem lançar erro', () => {
    for (const priority of ['média', 'urgente', '[alta]']) expect(statusWith(`priority: ${priority}`).priority).toBeNull();
    for (const target of ['2026-02-30', 'amanhã', '15/11/2026']) expect(statusWith(`target: ${target}`).target).toBeNull();
  });

  it('plano ilegível devolve os dois como null', () => {
    writePlan(root, 'quebrado', 'sem frontmatter\n');
    const entry = { id: 'quebrado', path: '.dev/plans/quebrado.md', error: 'frontmatter ausente' };

    const status = planStatus(entry, new Map(), null);

    expect([status.priority, status.target]).toEqual([null, null]);
  });
});

describe('cabeçalho do status', { timeout: 30_000 }, () => {
  it('mostra prioridade e meta depois do título, com a prioridade na forma exibida', () => {
    expect(formatPlanStatus(statusWith('priority: alta', 'target: 2026-11-15')).split('\n')[0]).toBe('p · Plano p · feature · alta · meta 15/11/2026');
    expect(formatPlanStatus(statusWith('priority: media')).split('\n')[0]).toBe('p · Plano p · feature · média');
    expect(formatPlanStatus(statusWith('target: 2026-11-15')).split('\n')[0]).toBe('p · Plano p · feature · meta 15/11/2026');
  });

  it('sem os campos, o cabeçalho mostra o tipo padrão', () => {
    expect(formatPlanStatus(statusWith())).toBe('p · Plano p · feature\n  f1  pendente  Fase f1');
  });

  it('valor inválido não aparece no cabeçalho', () => {
    expect(formatPlanStatus(statusWith('priority: média', 'target: amanhã')).split('\n')[0]).toBe('p · Plano p · feature');
  });
});

describe('formatDate', () => {
  it('troca AAAA-MM-DD por DD/MM/AAAA', () => {
    expect(formatDate('2026-11-05')).toBe('05/11/2026');
  });
});
