import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_ENV } from '../../src/plan/approve';
import { notePath } from '../../src/plan/notes';
import { buildCli, runCli, type BuiltCli } from '../helpers/cli';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let cliDir: string;
let cli: BuiltCli;
let root: string;

function withAgentEnv<T>(key: string, value: string, fn: () => T): T {
  const saved = new Map(AGENT_ENV.map((k) => [k, process.env[k]]));
  for (const k of AGENT_ENV) delete process.env[k];
  process.env[key] = value;
  try {
    return fn();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

beforeAll(() => {
  cliDir = mkdtempSync(join(tmpdir(), 'builderdev-ag-cli-'));
  cli = buildCli(cliDir);
});

afterAll(() => {
  rmSync(cliDir, { recursive: true, force: true });
});

beforeEach(() => {
  root = makeRepo('builderdev-ag-repo-');
  mkdirSync(join(root, '.dev'), { recursive: true });
  writeFileSync(
    join(root, '.dev/builderdev.json'),
    JSON.stringify({ version: '0.2.0', synced: '2000-01-01', approval_since: '2000-01-01', managed: {} }),
  );
  writePlan(root, 'demo', planSource('demo', [{ id: 'f1' }]));
  git(root, 'add', '-A');
  commit(root, 'chore: base');
  commit(root, 'feat: entrega f1', 'demo/f1');
});

afterEach(() => {
  removeRepo(root);
});

describe('trava de sessão de agente no CLI (approve, reject, record --approve)', { timeout: 60_000 }, () => {
  it('recusa approve, reject e record --approve via CLI quando CLAUDECODE ou ANTIGRAVITY_AGENT está definido', () => {
    const headBefore = git(root, 'rev-parse', 'HEAD').trim();

    for (const key of AGENT_ENV) {
      withAgentEnv(key, '1', () => {
        const appRes = runCli(cli, root, 'approve', 'demo/f1');
        expect(appRes.status, `${key} approve`).toBe(1);
        expect(appRes.stderr, `${key} approve`).toContain(`${key} definido`);

        const rejRes = runCli(cli, root, 'reject', 'demo/f1', 'motivo de teste');
        expect(rejRes.status, `${key} reject`).toBe(1);
        expect(rejRes.stderr, `${key} reject`).toContain(`${key} definido`);
        expect(existsSync(join(root, notePath('demo', 'f1'))), `${key} reject note`).toBe(false);

        const recRes = runCli(cli, root, 'record', 'demo/f1', '--approve');
        expect(recRes.status, `${key} record --approve`).toBe(1);
        expect(recRes.stderr, `${key} record --approve`).toContain(`${key} definido`);
      });
    }

    expect(git(root, 'rev-parse', 'HEAD').trim()).toBe(headBefore);
  });
});
