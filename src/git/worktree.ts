import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { ProjectError } from '../plan/find';
import { GitError, git } from './log';

export const GIT_REDIRECT_ENV =
  /^(GIT_DIR|GIT_WORK_TREE|GIT_COMMON_DIR|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE)$/i;
const SHA_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const canonical = realpathSync.native;

export interface RepoAnchor {
  repoRoot: string;
  baseBranch: string | null;
  baseSha: string;
}

export interface WorktreeEntry {
  path: string;
  head: string | null;
  branch: string | null;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  prunable: boolean;
}

export interface WorktreeInspect {
  headSha: string;
  clean: boolean;
  staged: string[];
  unstaged: string[];
  untracked: string[];
  commitsAhead: number;
  diff: string;
}

export interface UnversionedDevReport {
  untracked: string[];
  modified: string[];
  hasUnversioned: boolean;
}

/** Garante que não há variáveis de ambiente redirecionando o Git para outro repositório. */
export function assertNoGitRedirect(env: NodeJS.ProcessEnv = process.env): void {
  const active = Object.keys(env).find((key) => GIT_REDIRECT_ENV.test(key) && env[key]);
  if (active) {
    throw new ProjectError(`Remova a variável ${active} que redireciona o repositório Git antes de continuar.`);
  }
}

/** Verifica se o nome de branch é seguro e válido segundo as regras do Git. */
export function isValidBranchName(branch: string): boolean {
  if (!branch || branch.length > 200 || branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/')) {
    return false;
  }
  if (branch.includes('..') || branch.includes('@{') || branch.includes('//') || branch.endsWith('.lock') || branch.endsWith('.')) {
    return false;
  }
  return !/[\u0000-\u0020\u007f~^:?*[\]\\]/.test(branch) && !branch.split('/').some((seg) => !seg || seg.startsWith('.') || seg.endsWith('.lock'));
}

function exitStatus(args: string[], cwd: string): number {
  try {
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 10_000,
    });
    return 0;
  } catch (error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === 'number') return status;
    throw new GitError(`git ${args[0]}: ${(error as Error).message}`, args);
  }
}

/** Verifica se `dir` é um repositório Git independente (não worktree/submódulo) e fixa branch e SHA base. */
export function inspectRepository(dir: string, env: NodeJS.ProcessEnv = process.env): RepoAnchor {
  assertNoGitRedirect(env);
  let root: string;
  try {
    root = canonical(dir);
  } catch {
    throw new ProjectError('O caminho do repositório não existe ou não pode ser resolvido.');
  }
  try {
    const metadata = join(root, '.git');
    if (
      !lstatSync(metadata).isDirectory() ||
      relative(root, canonical(git(['rev-parse', '--show-toplevel'], root).trim())) ||
      relative(metadata, canonical(git(['rev-parse', '--absolute-git-dir'], root).trim())) ||
      existsSync(join(metadata, 'objects', 'info', 'alternates'))
    ) {
      throw new Error();
    }
  } catch {
    throw new ProjectError('A operação exige um clone Git independente com diretório .git próprio.');
  }

  let baseSha: string;
  try {
    baseSha = git(['rev-parse', '--verify', 'HEAD'], root).trim();
  } catch {
    throw new ProjectError('O repositório precisa de um commit inicial em HEAD.');
  }
  if (!SHA_RE.test(baseSha)) {
    throw new ProjectError('Não foi possível resolver o SHA base de HEAD.');
  }

  let baseBranch: string | null = null;
  if (exitStatus(['symbolic-ref', '--quiet', 'HEAD'], root) === 0) {
    baseBranch = git(['symbolic-ref', '--short', '-q', 'HEAD'], root).trim() || null;
  }
  return { repoRoot: root, baseBranch, baseSha };
}

/** Lista todas as worktrees conhecidas pelo repositório (principal primeiro). */
export function listWorktrees(repoRoot: string): WorktreeEntry[] {
  const raw = git(['worktree', 'list', '--porcelain', '-z'], repoRoot);
  const entries: WorktreeEntry[] = [];
  let current: WorktreeEntry | null = null;

  for (const token of raw.split('\0')) {
    if (token === '') {
      if (current) {
        entries.push(current);
        current = null;
      }
      continue;
    }
    if (token.startsWith('worktree ')) {
      const rawPath = token.slice('worktree '.length);
      let path = rawPath;
      try {
        path = canonical(rawPath);
      } catch { /* worktree pode ter sido removida manualmente do disco */ }
      current = { path, head: null, branch: null, detached: false, bare: false, locked: false, prunable: false };
      continue;
    }
    if (!current) continue;
    if (token.startsWith('HEAD ')) current.head = token.slice('HEAD '.length).trim();
    else if (token.startsWith('branch ')) current.branch = token.slice('branch '.length).replace(/^refs\/heads\//, '');
    else if (token === 'detached') current.detached = true;
    else if (token === 'bare') current.bare = true;
    else if (token === 'locked' || token.startsWith('locked ')) current.locked = true;
    else if (token === 'prunable' || token.startsWith('prunable ')) current.prunable = true;
  }
  if (current) entries.push(current);
  return entries;
}

/** Caminhos canônicos de todas as worktrees existentes do repositório; em erro, devolve `[repoRoot]`. */
export function listWorktreePaths(repoRoot: string): string[] {
  try {
    return listWorktrees(repoRoot)
      .filter((entry) => !entry.bare && existsSync(entry.path))
      .map((entry) => entry.path);
  } catch {
    return [repoRoot];
  }
}

export function branchExists(repoRoot: string, branch: string): boolean {
  if (!isValidBranchName(branch)) return false;
  return exitStatus(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], repoRoot) === 0;
}

/** Cria uma branch exclusiva a partir de `baseSha` e a abre em `worktreePath`. */
export function createExclusiveWorktree(
  repoRoot: string,
  options: { worktreePath: string; branch: string; baseSha: string },
): void {
  const { worktreePath, branch, baseSha } = options;
  if (!isAbsolute(worktreePath) || worktreePath.startsWith('-')) {
    throw new ProjectError('Caminho inválido para criar worktree.');
  }
  if (!isValidBranchName(branch)) {
    throw new ProjectError(`Nome de branch inválido para worktree: ${branch}`);
  }
  if (!SHA_RE.test(baseSha) || exitStatus(['rev-parse', '--verify', '--quiet', `${baseSha}^{commit}`], repoRoot) !== 0) {
    throw new ProjectError('SHA base inválido ou inexistente no repositório.');
  }
  if (branchExists(repoRoot, branch)) {
    throw new ProjectError(`A branch exclusiva ${branch} já existe no repositório.`);
  }
  if (existsSync(worktreePath)) {
    throw new ProjectError('O destino da worktree já existe no disco.');
  }
  git(['worktree', 'add', '-q', '-b', branch, worktreePath, baseSha], repoRoot);
}

/** Inspeciona alterações pendentes, commits à frente da base e diff preservado na worktree. */
export function inspectWorktree(worktreePath: string, baseSha?: string): WorktreeInspect {
  const headSha = git(['rev-parse', '--verify', 'HEAD'], worktreePath).trim();
  const statusRaw = git(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all'], worktreePath);
  const staged: string[] = [];
  const unstaged: string[] = [];
  const untracked: string[] = [];

  const tokens = statusRaw.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry) continue;
    const x = entry[0]!;
    const y = entry[1]!;
    const path = entry.slice(3);
    if (x === '?' && y === '?') {
      untracked.push(path);
      continue;
    }
    if (x !== ' ') staged.push(path);
    if (y !== ' ') unstaged.push(path);
    if (x === 'R' || x === 'C') i += 1;
  }

  let commitsAhead = 0;
  if (baseSha && SHA_RE.test(baseSha)) {
    commitsAhead = Number(git(['rev-list', '--count', `${baseSha}..HEAD`], worktreePath).trim()) || 0;
  }
  const diffTarget = baseSha && SHA_RE.test(baseSha) ? baseSha : 'HEAD';
  const diff = git(['diff', diffTarget], worktreePath);
  const clean = staged.length === 0 && unstaged.length === 0 && untracked.length === 0;
  return { headSha, clean, staged, unstaged, untracked, commitsAhead, diff };
}

/** Verdadeiro quando `commitSha` já faz parte do histórico de `targetRef`. */
export function isCommitIntegrated(repoRoot: string, commitSha: string, targetRef: string): boolean {
  if (!SHA_RE.test(commitSha)) return false;
  if (exitStatus(['rev-parse', '--verify', '--quiet', `${targetRef}^{commit}`], repoRoot) !== 0) return false;
  return exitStatus(['merge-base', '--is-ancestor', commitSha, targetRef], repoRoot) === 0;
}

/** Remove uma worktree gerenciada e sua branch exclusiva. */
export function removeExclusiveWorktree(
  repoRoot: string,
  options: { worktreePath: string; branch: string; force?: boolean },
): void {
  const { worktreePath, branch, force = false } = options;
  if (existsSync(worktreePath)) {
    const args = ['worktree', 'remove'];
    if (force) args.push('--force');
    args.push(worktreePath);
    git(args, repoRoot);
  } else {
    git(['worktree', 'prune'], repoRoot);
  }
  if (branchExists(repoRoot, branch)) {
    git(['branch', force ? '-D' : '-d', '--', branch], repoRoot);
  }
}

/** Identifica arquivos não versionados ou modificados dentro de `.dev/`, ignorando `.dev/.local/`. */
export function listDevUnversioned(repoRoot: string): UnversionedDevReport {
  if (!existsSync(join(repoRoot, '.dev'))) {
    return { untracked: [], modified: [], hasUnversioned: false };
  }
  const raw = git(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.dev'], repoRoot);
  const untracked: string[] = [];
  const modified: string[] = [];

  const tokens = raw.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i];
    if (!entry) continue;
    const x = entry[0]!;
    const y = entry[1]!;
    const rel = entry.slice(3).replaceAll('\\', '/');
    if (x === 'R' || x === 'C') i += 1;
    if (rel === '.dev/.local' || rel.startsWith('.dev/.local/')) continue;
    if (x === '?' && y === '?') untracked.push(rel);
    else modified.push(rel);
  }

  return {
    untracked: untracked.sort(),
    modified: modified.sort(),
    hasUnversioned: untracked.length > 0 || modified.length > 0,
  };
}
