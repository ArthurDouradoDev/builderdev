import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gitAsync } from '../git/log';
import { resolveConfigDir } from '../user-config';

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

const changedPathsMap = new WeakMap<GitInfo, { paths: string[]; hasUntrackedDir: boolean }>();
export function gitChangedPathsOf(info: GitInfo): { paths: string[]; hasUntrackedDir: boolean } | null {
  return changedPathsMap.get(info) ?? null;
}

interface HeadCommitCacheEntry {
  head: string;
  bucket: number;
  lastCommit: LastCommit | null;
  commitsLast7Days: number;
}
const HEAD_CACHE_MAX = 512;
const RECENT_BUCKET_MS = 10 * 60_000;
const headCommitCache = new Map<string, HeadCommitCacheEntry>();
let headDiskLoaded = false;
let headDiskPath = '';
let headDiskTimer: NodeJS.Timeout | null = null;

function headCacheFile(): string | null {
  try { return join(resolveConfigDir(), 'git-head-cache-v1.json'); }
  catch { return null; }
}

function ensureHeadDiskLoaded(): void {
  const file = headCacheFile();
  if (!file || (headDiskLoaded && headDiskPath === file)) return;
  headDiskLoaded = true;
  headDiskPath = file;
  try {
    if (!existsSync(file)) return;
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, HeadCommitCacheEntry>;
    if (!raw || typeof raw !== 'object') return;
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v.head === 'string' && typeof v.bucket === 'number' && !headCommitCache.has(k)) {
        headCommitCache.set(k, v);
      }
    }
  } catch { /* cache opcional */ }
}

function scheduleHeadDiskSave(): void {
  const file = headCacheFile();
  if (!file || headDiskTimer) return;
  headDiskTimer = setTimeout(() => {
    headDiskTimer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const obj: Record<string, HeadCommitCacheEntry> = {};
      for (const [k, v] of headCommitCache.entries()) obj[k] = v;
      writeFileSync(file, JSON.stringify(obj), 'utf8');
    } catch { /* cache opcional */ }
  }, 400);
  headDiskTimer.unref();
}

/** Dados do git de `dir`, que precisa ser a raiz do repositório. Lança `GitError` se `dir` não for um. */
export async function gitInfo(dir: string): Promise<GitInfo> {
  // O teto impede o git de subir para um repositório acima quando o .git de `dir` está quebrado.
  const run = (args: string[]) => gitAsync(args, dir, { GIT_CEILING_DIRECTORIES: dirname(dir) });

  // Um único processo `git status --porcelain=v2 --branch -z` devolve HEAD, branch, ahead/behind e mudanças.
  const statusOut = await run(['status', '--porcelain=v2', '--branch', '-z']).catch(async (err) => {
    await run(['rev-parse', '--git-dir']); // quando nem repositório é, lança com `git rev-parse: ...`
    throw err;
  });
  const parsed = parsePorcelainV2(statusOut);
  const head = parsed.head;

  let lastCommit: LastCommit | null = null;
  let commitsLast7Days = 0;
  if (head) {
    ensureHeadDiskLoaded();
    const bucket = Math.floor(Date.now() / RECENT_BUCKET_MS);
    const cached = headCommitCache.get(dir);
    if (cached && cached.head === head && cached.bucket === bucket) {
      lastCommit = cached.lastCommit;
      commitsLast7Days = cached.commitsLast7Days;
    } else {
      const [lc, recent] = await Promise.all([
        cached && cached.head === head
          ? Promise.resolve(cached.lastCommit)
          : run(['log', '-1', '--format=%h%x1f%s%x1f%cI%x1f%an']).then(parseLastCommit),
        run(['rev-list', '--count', '--since=7.days', 'HEAD']).then((out) => Number(out.trim()) || 0),
      ]);
      lastCommit = lc;
      commitsLast7Days = recent;
      if (headCommitCache.size >= HEAD_CACHE_MAX) headCommitCache.delete(headCommitCache.keys().next().value!);
      headCommitCache.set(dir, { head, bucket, lastCommit, commitsLast7Days });
      scheduleHeadDiskSave();
    }
  } else {
    headCommitCache.delete(dir);
  }

  const changes = await statChanges(dir, parsed);
  const detached = parsed.branch === '(detached)';
  const result: GitInfo = {
    branch: detached && head ? head.slice(0, 7) : parsed.branch,
    detached,
    lastCommit,
    changes,
    behind: parsed.behind,
    ahead: parsed.ahead,
    commitsLast7Days,
    lastActivity: latest([lastCommit?.date ?? null, changes.newestMtime]),
  };
  headHashes.set(result, head);
  changedPathsMap.set(result, { paths: parsed.paths, hasUntrackedDir: parsed.hasUntrackedDir });
  return result;
}

interface ParsedStatusV2 {
  head: string | null;
  branch: string;
  ahead: number | null;
  behind: number | null;
  modified: number;
  untracked: number;
  paths: string[];
  hasUntrackedDir: boolean;
}

/** Extrai o caminho após `spaces` espaços em entradas `1`, `2` ou `u` do porcelain v2. */
function fieldAfterSpaces(entry: string, spaces: number): string {
  let idx = -1;
  for (let s = 0; s < spaces; s++) {
    idx = entry.indexOf(' ', idx + 1);
    if (idx < 0) return '';
  }
  return entry.slice(idx + 1);
}

/** Interpreta a saída de `git status --porcelain=v2 --branch -z`. */
function parsePorcelainV2(out: string): ParsedStatusV2 {
  const tokens = out.split('\0');
  let head: string | null = null;
  let branch = '';
  let ahead: number | null = null;
  let behind: number | null = null;
  let modified = 0;
  let untracked = 0;
  const paths: string[] = [];
  let hasUntrackedDir = false;

  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i]!;
    if (!entry) continue;
    if (entry.startsWith('# ')) {
      if (entry.startsWith('# branch.oid ')) {
        const oid = entry.slice('# branch.oid '.length).trim();
        head = oid === '(initial)' ? null : oid;
      } else if (entry.startsWith('# branch.head ')) {
        branch = entry.slice('# branch.head '.length).trim();
      } else if (entry.startsWith('# branch.ab ')) {
        const parts = entry.slice('# branch.ab '.length).trim().split(/\s+/);
        const a = Number(parts[0]);
        const b = Number(parts[1]);
        if (!Number.isNaN(a) && !Number.isNaN(b)) {
          ahead = Math.abs(a);
          behind = Math.abs(b);
        }
      }
      continue;
    }
    const kind = entry[0];
    if (kind === '1') {
      modified++;
      const p = fieldAfterSpaces(entry, 8);
      if (p) paths.push(p);
    } else if (kind === '2') {
      modified++;
      const p = fieldAfterSpaces(entry, 9);
      if (p) paths.push(p);
      // Renomeado ou copiado: o caminho de origem vem no token seguinte.
      i++;
    } else if (kind === 'u') {
      modified++;
      const p = fieldAfterSpaces(entry, 10);
      if (p) paths.push(p);
    } else if (kind === '?') {
      untracked++;
      const p = entry.slice(2);
      if (p) {
        paths.push(p);
        if (p.endsWith('/')) hasUntrackedDir = true;
      }
    }
  }

  return { head, branch, ahead, behind, modified, untracked, paths, hasUntrackedDir };
}

function parseLastCommit(out: string): LastCommit | null {
  const [hash, subject, date, author] = out.trim().split('\x1f');
  if (!hash || date === undefined) return null;
  return { hash, subject: (subject ?? '').trim(), date: new Date(date).toISOString(), author: author ?? '' };
}

/** Calcula menor e maior `mtime` dos caminhos alterados (até `MAX_STAT_PATHS`). */
async function statChanges(dir: string, parsed: ParsedStatusV2): Promise<GitChanges> {
  if (!parsed.paths.length) {
    return { modified: parsed.modified, untracked: parsed.untracked, oldestMtime: null, newestMtime: null };
  }
  const times = await Promise.all(parsed.paths.slice(0, MAX_STAT_PATHS).map((p) => mtimeOf(join(dir, p))));
  const valid = times.filter((t): t is number => t !== null);
  const iso = (t: number | undefined) => (t === undefined ? null : new Date(t).toISOString());
  return {
    modified: parsed.modified,
    untracked: parsed.untracked,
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
