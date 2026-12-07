import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gitAsync } from '../git/log';

/** Caminhos de `git status` cujo `mtime` é lido; o resto só entra na contagem. */
export const MAX_STAT_PATHS = 200;

export interface LastCommit {
  hash: string;
  subject: string;
  /** ISO 8601, data do commit (não do autor). */
  date: string;
  author: string;
}

export interface GitChanges {
  /** Rastreados com qualquer mudança: modificados, removidos, renomeados, no índice ou não. */
  modified: number;
  /** Não rastreados (`??`); uma pasta nova conta como um. */
  untracked: number;
  /** Menor e maior `mtime` (ISO) entre os caminhos que ainda existem; `null` sem mudanças. */
  oldestMtime: string | null;
  newestMtime: string | null;
}

export interface GitInfo {
  /** Nome da branch, ou o hash curto quando `detached`. */
  branch: string;
  detached: boolean;
  /** `null` em repositório sem commits. */
  lastCommit: LastCommit | null;
  changes: GitChanges;
  /** Commits do upstream que faltam aqui e daqui que faltam no upstream, pelo último fetch; `null` sem upstream. */
  behind: number | null;
  ahead: number | null;
  /** Commits alcançáveis de HEAD nos últimos 7 dias. */
  commitsLast7Days: number;
  /** O mais recente entre o último commit e a mudança sem commit mais nova. */
  lastActivity: string | null;
}

const headHashes = new WeakMap<GitInfo, string | null>();
export function gitHeadOf(info: GitInfo): string | null { return headHashes.get(info) ?? null; }

/** Dados do git de `dir`, que precisa ser a raiz do repositório. Lança `GitError` se `dir` não for um. */
export async function gitInfo(dir: string): Promise<GitInfo> {
  // O teto impede o git de subir para um repositório acima quando o .git de `dir` está quebrado.
  const run = (args: string[]) => gitAsync(args, dir, { GIT_CEILING_DIRECTORIES: dirname(dir) });

  // Três processos numa rodada só (cada um custa ~0,1 s para nascer no Windows). O `status --branch` traz junto o hash
  // de HEAD, a branch e o à frente/atrás do upstream; quando nem repositório é, lança com a mensagem do git.
  // O `log` e o `rev-list` falham em repositório sem commits: o erro só vale quando o `status` diz que há HEAD.
  const settle = <T>(p: Promise<T>) => p.then((value) => ({ value }), (error: unknown) => ({ error }));
  // Espera os três antes de lançar: processo ainda vivo prende a pasta no Windows.
  const [status, last, recentOut] = await Promise.all([
    settle(run(['status', '--porcelain=v2', '--branch', '-z'])),
    settle(run(['log', '-1', '--format=%h%x1f%s%x1f%cI%x1f%an'])),
    settle(run(['rev-list', '--count', '--since=7.days', 'HEAD'])),
  ]);
  if ('error' in status) throw status.error;
  const parsed = parseStatusV2(status.value);
  const head = parsed.oid;
  if (head && 'error' in last) throw last.error;
  if (head && 'error' in recentOut) throw recentOut.error;
  const lastCommit = head && 'value' in last ? parseLastCommit(last.value) : null;
  const recent = head && 'value' in recentOut ? Number(recentOut.value.trim()) || 0 : 0;
  const changes = await statChanges(dir, parsed);

  const detached = parsed.branch === null;
  const result: GitInfo = {
    branch: detached ? (head ?? '').slice(0, 7) : parsed.branch!,
    detached,
    lastCommit,
    changes,
    behind: parsed.upstream?.behind ?? null,
    ahead: parsed.upstream?.ahead ?? null,
    commitsLast7Days: recent,
    lastActivity: latest([lastCommit?.date ?? null, changes.newestMtime]),
  };
  headHashes.set(result, head);
  return result;
}

interface StatusV2 {
  /** Hash de HEAD; `null` em repositório sem commits. */
  oid: string | null;
  /** `null` com HEAD destacado. */
  branch: string | null;
  /** `null` sem upstream ou com o upstream sumido. */
  upstream: { behind: number; ahead: number } | null;
  modified: number;
  untracked: number;
  paths: string[];
}

/**
 * Lê `git status --porcelain=v2 --branch -z`: cabeçalhos `# branch.*` e uma entrada por caminho. Conta como o v1 fazia:
 * `?` é não rastreado; `1` (mudança), `2` (renomeado ou copiado, com a origem no token seguinte) e `u` (conflito) são
 * modificados; `!` (ignorado) fica de fora.
 */
function parseStatusV2(out: string): StatusV2 {
  const result: StatusV2 = { oid: null, branch: null, upstream: null, modified: 0, untracked: 0, paths: [] };
  const tokens = out.split('\0');
  // Campos antes do caminho em cada tipo de entrada.
  const fieldsBeforePath: Record<string, number> = { '1': 8, '2': 9, u: 10 };
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i]!;
    if (entry.startsWith('# ')) {
      const [key, ...rest] = entry.slice(2).split(' ');
      const value = rest.join(' ');
      if (key === 'branch.oid') result.oid = value === '(initial)' ? null : value;
      else if (key === 'branch.head') result.branch = value === '(detached)' ? null : value;
      else if (key === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(value);
        if (m) result.upstream = { ahead: Number(m[1]), behind: Number(m[2]) };
      }
      continue;
    }
    const type = entry[0];
    if (type === '?') {
      result.untracked++;
      result.paths.push(entry.slice(2));
      continue;
    }
    const skip = type ? fieldsBeforePath[type] : undefined;
    if (skip === undefined) continue; // `!` e linha vazia
    result.modified++;
    result.paths.push(entry.split(' ').slice(skip).join(' '));
    if (type === '2') i++; // a origem do renomeado vem no token seguinte
  }
  return result;
}

function parseLastCommit(out: string): LastCommit | null {
  const [hash, subject, date, author] = out.trim().split('\x1f');
  if (!hash || date === undefined) return null;
  return { hash, subject: (subject ?? '').trim(), date: new Date(date).toISOString(), author: author ?? '' };
}

/** Data (pelo `mtime`) as mudanças já contadas pelo `status`. */
async function statChanges(dir: string, { modified, untracked, paths }: Pick<StatusV2, 'modified' | 'untracked' | 'paths'>): Promise<GitChanges> {
  const times = await Promise.all(paths.slice(0, MAX_STAT_PATHS).map((p) => mtimeOf(join(dir, p))));
  const valid = times.filter((t): t is number => t !== null);
  const iso = (t: number | undefined) => (t === undefined ? null : new Date(t).toISOString());
  return {
    modified,
    untracked,
    oldestMtime: iso(valid.length ? Math.min(...valid) : undefined),
    newestMtime: iso(valid.length ? Math.max(...valid) : undefined),
  };
}

/** `mtime` em ms, ou `null` quando o caminho não existe mais (arquivo removido). */
export async function mtimeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).mtimeMs;
  } catch {
    return null;
  }
}

/** A mais recente das datas ISO, ignorando as nulas. */
export function latest(dates: Array<string | null>): string | null {
  const times = dates.filter((d): d is string => d !== null).map((d) => Date.parse(d));
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}
