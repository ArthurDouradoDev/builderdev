import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { TRAILER_KEY, git } from './git/log';
import { findProjectRoot } from './plan/find';
import { clearState, readState, type ActiveState } from './state';

export interface PostCommitResult {
  action: 'encerrada' | 'ignorado';
  reason?: string;
  /** A fase ativa que o commit entregou. */
  state?: ActiveState;
}

/** Estados em que o git reaproveita commits existentes: o commit não é uma entrega nova. */
const REPLAY_STATE = ['rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];

/**
 * `builderdev post-commit`, chamado pelo git hook `post-commit`: o commit recém-criado com o `Plan-Step` da fase ativa
 * é a entrega dela, e a fase deixa de estar ativa. Commit sem o trailer ou de outra fase, merge e reaplicação de
 * commits (rebase, cherry-pick) não mexem no estado.
 */
export function postCommit(cwd = process.cwd()): PostCommitResult {
  const root = findProjectRoot(cwd);
  const state = readState(root);
  if (!state) return { action: 'ignorado', reason: 'nenhuma fase ativa' };

  const gitDir = git(['rev-parse', '--absolute-git-dir'], cwd).trim();
  const replay = REPLAY_STATE.find((name) => existsSync(join(gitDir, name)));
  if (replay) return { action: 'ignorado', reason: replay };

  const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD'], cwd).trim().split(/\s+/).length - 1;
  if (parents > 1) return { action: 'ignorado', reason: 'merge' };

  const refs = git(['log', '-1', `--format=%(trailers:key=${TRAILER_KEY},valueonly)`, 'HEAD'], cwd)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!refs.includes(`${state.plan}/${state.phase}`)) return { action: 'ignorado', reason: 'commit sem o trailer da fase ativa' };

  clearState(root);
  return { action: 'encerrada', state };
}
