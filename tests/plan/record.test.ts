import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lostTrailers } from '../../src/git/log';
import { AGENT_ENV } from '../../src/plan/approve';
import { findPlan } from '../../src/plan/find';
import { formatLostTrailer, recordPhase } from '../../src/plan/record';
import { planStatus, readPlanLog } from '../../src/plan/status';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let root: string;

beforeEach(() => {
  root = makeRepo('builderdev-record-');
  mkdirSync(join(root, '.dev'), { recursive: true });
  writeFileSync(join(root, '.dev/builderdev.json'), JSON.stringify({ version: '0.2.0', synced: '2000-01-01', approval_since: '2000-01-01', managed: {} }));
  writePlan(root, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }]));
  git(root, 'add', '-A');
  commit(root, 'chore: base');
});

afterEach(() => {
  removeRepo(root);
});

const statuses = () => planStatus(findPlan(root, 'demo'), readPlanLog(root), null).phases.map((p) => p.status);

/** Branch com a f1 entregue e aprovada e a f2 entregue, juntada na main por squash sem o hook. */
function squashWithoutHook(): string {
  git(root, 'switch', '-q', '-c', 'feat/demo');
  commit(root, 'feat: f1', 'demo/f1');
  git(root, 'commit', '-q', '--allow-empty', '-m', 'chore: aprova demo/f1', '--trailer', 'Plan-Approve: demo/f1');
  commit(root, 'feat: f2', 'demo/f2');
  git(root, 'switch', '-q', 'main');
  git(root, 'merge', '-q', '--squash', 'feat/demo');
  git(root, 'commit', '-q', '--allow-empty', '--no-edit');
  return git(root, 'rev-parse', '--short', 'HEAD').trim();
}

describe('trailers perdidos e builderdev record', { timeout: 120_000 }, () => {
  it('depois de um squash sem o hook, lostTrailers aponta o commit; record repõe e o status volta', () => {
    const short = squashWithoutHook();
    expect(statuses()).toEqual(['pendente', 'bloqueada']);
    const lost = lostTrailers(root);
    expect(lost.map((l) => [l.short, l.key, l.ref])).toEqual([
      [short, 'Plan-Step', 'demo/f2'],
      [short, 'Plan-Approve', 'demo/f1'],
      [short, 'Plan-Step', 'demo/f1'],
    ]);
    expect(formatLostTrailer(lost[1]!)).toBe(`trailer perdido em ${short} (Plan-Approve: demo/f1): builderdev record demo/f1 --approve`);

    recordPhase(root, 'demo/f1');
    recordPhase(root, 'demo/f1', { approve: true, env: {} });
    recordPhase(root, 'demo/f2');

    expect(statuses()).toEqual(['concluida', 'entregue']);
    expect(lostTrailers(root)).toEqual([]);
    expect(git(root, 'log', '-1', '--format=%s').trim()).toBe('chore: registra entrega de demo/f2');
  });

  it('record --approve recusa rodar numa sessão de agente', () => {
    for (const key of AGENT_ENV) {
      expect(() => recordPhase(root, 'demo/f1', { approve: true, env: { [key]: '1' } }), key).toThrow(`sessão de agente (${key} definido)`);
    }
  });

  it('rebase preserva os trailers e não gera falso alerta', () => {
    git(root, 'switch', '-q', '-c', 'feat/demo');
    commit(root, 'feat: f1', 'demo/f1');
    git(root, 'switch', '-q', 'main');
    commit(root, 'chore: outra coisa na main');
    git(root, 'switch', '-q', 'feat/demo');
    git(root, 'rebase', '-q', 'main');

    expect(lostTrailers(root)).toEqual([]);
    expect(statuses()[0]).toBe('entregue');
  });

  it('com o trailer certo no mesmo commit, as linhas indentadas não contam como perdidas', () => {
    git(root, 'commit', '-q', '--allow-empty', '-m', 'feat: squash', '-m', '    Plan-Step: demo/f1', '-m', 'Plan-Step: demo/f1');
    expect(lostTrailers(root)).toEqual([]);
  });
});
