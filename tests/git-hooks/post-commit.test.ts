import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installHooks } from '../../src/git/hooks-install';
import { init } from '../../src/init';
import { postCommit } from '../../src/post-commit';
import { STATE_FILE, readState, startPhase } from '../../src/state';
import { buildCli, gitWithCli, type BuiltCli } from '../helpers/cli';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let root: string;
const stateFile = () => join(root, STATE_FILE);

beforeEach(() => {
  root = makeRepo('builderdev-post-commit-');
  init(root);
  writePlan(root, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }]));
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'chore: inicial');
  startPhase(root, 'demo/f1');
});

afterEach(() => {
  removeRepo(root);
});

describe('builderdev post-commit', { timeout: 30_000 }, () => {
  it('commit com o trailer da fase ativa encerra a fase', () => {
    commit(root, 'feat: entrega da f1', 'demo/f1');

    expect(postCommit(root)).toEqual({ action: 'encerrada', state: expect.objectContaining({ plan: 'demo', phase: 'f1' }) });
    expect(existsSync(stateFile())).toBe(false);
  });

  it('commit com vários trailers, um deles da fase ativa, também encerra', () => {
    commit(root, 'feat: f1 e outro', 'outro/f9', 'demo/f1');

    expect(postCommit(root).action).toBe('encerrada');
  });

  it('commit sem trailer ou de outra fase não mexe no estado', () => {
    commit(root, 'chore: sem trailer');
    expect(postCommit(root)).toEqual({ action: 'ignorado', reason: 'commit sem o trailer da fase ativa' });

    commit(root, 'feat: outra fase', 'demo/f2');
    expect(postCommit(root).action).toBe('ignorado');
    expect(readState(root)).toMatchObject({ plan: 'demo', phase: 'f1' });
  });

  it('o trailer só no corpo, fora do bloco de trailers, não conta', () => {
    git(root, 'commit', '-q', '--allow-empty', '-m', 'feat: x', '-m', 'Plan-Step: demo/f1\n\nmais texto depois');

    expect(postCommit(root).action).toBe('ignorado');
  });

  it('merge é ignorado, mesmo com o trailer da fase ativa', () => {
    git(root, 'checkout', '-q', '-b', 'lado');
    commit(root, 'feat: no lado');
    git(root, 'checkout', '-q', 'main');
    commit(root, 'feat: na main');
    git(root, 'merge', '-q', '--no-ff', '--no-commit', 'lado');
    git(root, 'commit', '-q', '-m', 'merge lado', '-m', 'Plan-Step: demo/f1');

    expect(postCommit(root)).toEqual({ action: 'ignorado', reason: 'merge' });
    expect(existsSync(stateFile())).toBe(true);
  });

  it('sem fase ativa, nada a fazer', () => {
    rmSync(stateFile());
    commit(root, 'feat: x', 'demo/f1');

    expect(postCommit(root)).toEqual({ action: 'ignorado', reason: 'nenhuma fase ativa' });
  });
});

describe('git hook post-commit de ponta a ponta', { timeout: 60_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  it('o commit da fase recebe o trailer e, logo depois, a fase deixa de estar ativa', () => {
    installHooks(root);
    writeFileSync(join(root, 'f1.txt'), 'entrega\n');
    git(root, 'add', 'f1.txt');

    const r = gitWithCli(cli, root, 'commit', '-q', '-m', 'feat: entrega da f1');

    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain('builderdev: demo/f1 entregue');
    expect(git(root, 'log', '-1', '--format=%(trailers:key=Plan-Step,valueonly)').trim()).toBe('demo/f1');
    expect(existsSync(stateFile())).toBe(false);

    // O próximo commit, já sem fase ativa, sai sem trailer.
    expect(gitWithCli(cli, root, 'commit', '-q', '--allow-empty', '-m', 'chore: depois').status).toBe(0);
    expect(git(root, 'log', '-1', '--format=%B')).not.toContain('Plan-Step');
  });
});
