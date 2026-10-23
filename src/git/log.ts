import { execFile, execFileSync } from 'node:child_process';

export const TRAILER_KEY = 'Plan-Step';

/** Falha de um comando git; a mensagem é a primeira linha do stderr. */
export class GitError extends Error {
  constructor(message: string, readonly args: string[]) {
    super(message);
    this.name = 'GitError';
  }
}

/** Roda `git <args>` em `cwd` e devolve o stdout. */
export function git(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (err) {
    throw new GitError(`git ${args[0]}: ${gitReason(err)}`, args);
  }
}

const GIT_ASYNC_TIMEOUT_MS = 10_000;

/**
 * Como `git()`, sem bloquear: para ler vários repositórios em paralelo. Desiste depois de 10 s.
 * `env` acrescenta variáveis ao ambiente herdado.
 */
export function gitAsync(args: string[], cwd: string, env?: Record<string, string>): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      {
        cwd,
        encoding: 'utf8',
        timeout: GIT_ASYNC_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        env: env && { ...process.env, ...env },
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout);
        const reason = err.killed ? `tempo esgotado (${GIT_ASYNC_TIMEOUT_MS / 1000} s)` : gitReason({ stderr, message: err.message });
        reject(new GitError(`git ${args[0]}: ${reason}`, args));
      },
    );
  });
}

/** Primeira linha do stderr, sem o `fatal: `; a mensagem do erro quando o stderr vem vazio. */
function gitReason(err: unknown): string {
  const stderr = String((err as { stderr?: unknown }).stderr ?? '').trim();
  return stderr.split(/\r?\n/)[0]?.replace(/^fatal: /, '') || (err as Error).message;
}

/** Verdadeiro quando `HEAD` aponta para um commit (falso em repositório recém-criado). */
export function hasCommits(cwd: string): boolean {
  try {
    git(['rev-parse', '--verify', '--quiet', 'HEAD'], cwd);
    return true;
  } catch {
    return false;
  }
}

/** Hashes por chamada do `git log --no-walk`, para não estourar o limite da linha de comando do Windows. */
const HASHES_PER_CALL = 200;

export interface CommitInfo {
  hash: string;
  short: string;
  subject: string;
  /** Data do commit (ISO, `%cI`). */
  date: string;
}

/**
 * Registros de `format` (campos separados por US, terminado em RS) dos commits `hashes`, com um
 * `git log --no-walk` por lote. Se algum hash do lote sumiu (rebase, gc), o lote é refeito um a um
 * para salvar os que existem; o que sumiu fica de fora, sem erro.
 */
function noWalkRecords(cwd: string, hashes: string[], format: string): string[][] {
  const unique = [...new Set(hashes)];
  const records: string[][] = [];
  for (let i = 0; i < unique.length; i += HASHES_PER_CALL) {
    const batch = unique.slice(i, i + HASHES_PER_CALL);
    let text: string;
    try {
      text = git(['log', '--no-walk=unsorted', `--format=${format}`, ...batch, '--'], cwd);
    } catch {
      text = batch
        .map((hash) => {
          try {
            return git(['log', '-1', `--format=${format}`, hash, '--'], cwd);
          } catch {
            return '';
          }
        })
        .join('');
    }
    for (const record of text.split('\x1e')) {
      const fields = record.trim().split('\x1f');
      if (fields[0]) records.push(fields);
    }
  }
  return records;
}

/** Hash curto, assunto e data de cada commit. Hash que não está mais no repositório fica de fora. */
export function commitInfo(cwd: string, hashes: string[]): Map<string, CommitInfo> {
  const out = new Map<string, CommitInfo>();
  for (const [hash, short, subject, date] of noWalkRecords(cwd, hashes, '%H%x1f%h%x1f%s%x1f%cI%x1e')) {
    if (hash && short) out.set(hash, { hash, short, subject: subject ?? '', date: date ?? '' });
  }
  return out;
}

/** Data (ISO, `%cI`) de cada commit. Hash que não está mais no repositório fica de fora. */
export function commitDates(cwd: string, hashes: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [hash, date] of noWalkRecords(cwd, hashes, '%H%x1f%cI%x1e')) {
    if (hash && date) out.set(hash, date);
  }
  return out;
}

// Um registro por commit: hash, US, data, US, valores do trailer separados por RS, RS.
const LOG_FORMAT = `--format=%H%x1f%cI%x1f%(trailers:key=${TRAILER_KEY},valueonly,separator=%x1e)%x1e`;

export interface PlanStepLog {
  /** Commits por `plano/fase`, do mais recente ao mais antigo. */
  steps: Map<string, string[]>;
  /** Data (ISO) de cada commit achado, vinda da mesma chamada ao git (sem um processo a mais para o ritmo). */
  dates: Map<string, string>;
}

/**
 * Commits com o trailer `Plan-Step`, agrupados pelo valor (`plano/fase`), do mais recente ao mais antigo.
 * Padrão: histórico de `HEAD`; `all` inclui todas as refs.
 */
export function readPlanSteps(cwd: string, options: { all?: boolean } = {}): Map<string, string[]> {
  return readPlanStepLog(cwd, options).steps;
}

/** Como `readPlanSteps`, com a data de cada commit lida na mesma chamada ao git. */
export function readPlanStepLog(cwd: string, { all = false } = {}): PlanStepLog {
  const steps = new Map<string, string[]>();
  const dates = new Map<string, string>();
  if (!all && !hasCommits(cwd)) return { steps, dates };

  // O --grep só poupa trabalho; quem decide é o parser de trailers do próprio git.
  const args = ['log', LOG_FORMAT, '--regexp-ignore-case', `--grep=${TRAILER_KEY}`];
  if (all) args.push('--all');
  for (const record of git(args, cwd).split('\x1e\n')) {
    const first = record.indexOf('\x1f');
    const second = record.indexOf('\x1f', first + 1);
    if (first < 0 || second < 0) continue;
    const hash = record.slice(0, first).trim();
    dates.set(hash, record.slice(first + 1, second).trim());
    for (const value of record.slice(second + 1).split('\x1e')) {
      // Valores dobrados em várias linhas voltam com a quebra; normaliza para uma linha.
      const ref = value.replace(/\s+/g, ' ').trim();
      if (!ref) continue;
      const commits = steps.get(ref) ?? [];
      if (!commits.includes(hash)) commits.push(hash);
      steps.set(ref, commits);
    }
  }
  return { steps, dates };
}
