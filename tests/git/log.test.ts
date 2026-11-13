import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitDates, commitInfo, readPlanStepLog, readPlanSteps } from '../../src/git/log';
import { commit, git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

// 250 commits vazios criados de uma vez com o fast-import (um `git commit` por vez levaria minutos no Windows):
// o commit `i` tem data `BASE + i` horas, em UTC.
const BASE = Date.UTC(2026, 0, 1) / 1000;
const COUNT = 250;
const HOUR = 3600;

let root: string;
/** Do mais antigo (commit 0) ao mais recente. */
let hashes: string[];

beforeAll(() => {
  root = makeRepo('builderdev-log-');
  let stream = '';
  for (let i = 0; i < COUNT; i++) {
    const message = `feat: commit ${i}`;
    stream += `commit refs/heads/main\ncommitter Teste <teste@example.com> ${BASE + i * HOUR} +0000\ndata ${message.length}\n${message}\n\n`;
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input: stream });
  hashes = git(root, 'rev-list', '--reverse', 'main').trim().split('\n');
}, 60_000);

afterAll(() => {
  removeRepo(root);
});

describe('commitDates', { timeout: 30_000 }, () => {
  it('lê a data de cada commit, também com 250 hashes (dois lotes)', () => {
    expect(hashes).toHaveLength(COUNT);
    const dates = commitDates(root, hashes);

    expect(dates.size).toBe(COUNT);
    for (const i of [0, 1, 199, 200, 249]) {
      expect(Date.parse(dates.get(hashes[i]!)!)).toBe((BASE + i * HOUR) * 1000);
    }
  });

  it('hash inexistente fica fora do mapa, sem erro e sem derrubar os demais', () => {
    const missing = '0123456789abcdef0123456789abcdef01234567';
    const dates = commitDates(root, [hashes[3]!, missing, hashes[4]!]);

    expect([...dates.keys()].sort()).toEqual([hashes[3]!, hashes[4]!].sort());
    expect(commitDates(root, [missing]).size).toBe(0);
  });

  it('hash repetido conta uma vez; lista vazia não chama o git', () => {
    expect(commitDates(root, [hashes[0]!, hashes[0]!]).size).toBe(1);
    expect(commitDates('/pasta/que/nao/existe', []).size).toBe(0);
  });
});

describe('commitInfo', { timeout: 30_000 }, () => {
  it('traz hash curto, assunto e data', () => {
    const info = commitInfo(root, [hashes[7]!]).get(hashes[7]!)!;
    expect(info).toEqual({ hash: hashes[7], short: expect.stringMatching(/^[0-9a-f]{7,}$/), subject: 'feat: commit 7', date: expect.any(String) });
    expect(hashes[7]!.startsWith(info.short)).toBe(true);
    expect(Date.parse(info.date)).toBe((BASE + 7 * HOUR) * 1000);
  });

  it('hash inexistente fica de fora', () => {
    expect(commitInfo(root, ['0123456789abcdef0123456789abcdef01234567', hashes[1]!]).size).toBe(1);
  });
});

describe('readPlanStepLog', { timeout: 30_000 }, () => {
  it('traz a data de cada commit com Plan-Step na mesma leitura dos passos', () => {
    const repo = makeRepo('builderdev-steplog-');
    try {
      const at = (date: string, subject: string, ...refs: string[]) => {
        process.env.GIT_COMMITTER_DATE = date;
        try {
          return commit(repo, subject, ...refs);
        } finally {
          delete process.env.GIT_COMMITTER_DATE;
        }
      };
      const sem = at('2026-10-01T10:00:00Z', 'chore: sem trailer');
      const a = at('2026-10-02T10:00:00Z', 'feat: f1', 'p/f1');
      const b = at('2026-10-05T10:00:00Z', 'feat: f2 e f3', 'p/f2', 'p/f3');

      const { steps, dates } = readPlanStepLog(repo);

      expect(steps.get('p/f1')).toEqual([a]);
      expect(steps.get('p/f3')).toEqual([b]);
      expect(Date.parse(dates.get(a)!)).toBe(Date.parse('2026-10-02T10:00:00Z'));
      expect(Date.parse(dates.get(b)!)).toBe(Date.parse('2026-10-05T10:00:00Z'));
      expect(dates.has(sem)).toBe(false);
      // readPlanSteps devolve os mesmos passos.
      expect(readPlanSteps(repo)).toEqual(steps);
    } finally {
      removeRepo(repo);
    }
  });

  it('repositório sem commits: vazio, sem erro', () => {
    const repo = makeRepo('builderdev-steplog-vazio-');
    try {
      expect(readPlanStepLog(repo)).toEqual({ steps: new Map(), approvals: new Map(), dates: new Map(), order: new Map() });
    } finally {
      removeRepo(repo);
    }
  });
});
