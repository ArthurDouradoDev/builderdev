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

export const APPROVE_KEY = 'Plan-Approve';

/** Valores de um trailer separados por GS (o RS já separa os registros). */
const trailerField = (key: string) => `%(trailers:key=${key},valueonly,separator=%x1d)`;

// Um registro por commit: hash, US, data, US, valores de Plan-Step, US, valores de Plan-Approve, RS.
const LOG_FORMAT = `--format=%H%x1f%cI%x1f${trailerField(TRAILER_KEY)}%x1f${trailerField(APPROVE_KEY)}%x1e`;

export interface PlanStepLog {
  /** Commits de entrega por `plano/fase`, do mais recente ao mais antigo. */
  steps: Map<string, string[]>;
  /** Commits de aprovação (`Plan-Approve`) por `plano/fase`, do mais recente ao mais antigo. */
  approvals: Map<string, string[]>;
  /** Data (ISO) de cada commit achado, vinda da mesma chamada ao git (sem um processo a mais para o ritmo). */
  dates: Map<string, string>;
  /**
   * Posição de cada commit no `git log --date-order` (0 = o mais recente). Pai nunca vem antes do filho, então "mais
   * recente" aqui não depende do relógio: é o que decide se uma aprovação veio depois da última entrega.
   */
  order: Map<string, number>;
}

/** Valores de um campo de trailers, normalizados para uma linha cada. */
function trailerValues(field: string | undefined): string[] {
  return (field ?? '')
    .split('\x1d')
    .map((value) => value.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function pushUnique(map: Map<string, string[]>, ref: string, hash: string): void {
  const commits = map.get(ref) ?? [];
  if (!commits.includes(hash)) commits.push(hash);
  map.set(ref, commits);
}

/**
 * Commits com o trailer `Plan-Step`, agrupados pelo valor (`plano/fase`), do mais recente ao mais antigo.
 * Padrão: histórico de `HEAD`; `all` inclui todas as refs.
 */
export function readPlanSteps(cwd: string, options: { all?: boolean } = {}): Map<string, string[]> {
  return readPlanStepLog(cwd, options).steps;
}

/** Entregas e aprovações numa chamada só ao git, com a data e a ordem de cada commit. */
export function readPlanStepLog(cwd: string, { all = false } = {}): PlanStepLog {
  if (!all && !hasCommits(cwd)) return emptyPlanStepLog();
  return parsePlanStepLog(git(planStepLogArgs(all), cwd));
}

/**
 * Como `readPlanStepLog` de `HEAD`, sem bloquear. `hasCommits` diz se `HEAD` aponta para um commit; quem já sabe (o
 * painel lê o hash antes) poupa o processo da conferência.
 */
export async function readPlanStepLogAsync(cwd: string, { hasCommits: known }: { hasCommits?: boolean } = {}): Promise<PlanStepLog> {
  const head = known ?? (await gitAsync(['rev-parse', '--verify', '--quiet', 'HEAD'], cwd).then(() => true, () => false));
  if (!head) return emptyPlanStepLog();
  return parsePlanStepLog(await gitAsync(planStepLogArgs(false), cwd));
}

function emptyPlanStepLog(): PlanStepLog {
  return { steps: new Map(), approvals: new Map(), dates: new Map(), order: new Map() };
}

function planStepLogArgs(all: boolean): string[] {
  // O --grep só poupa trabalho; quem decide é o parser de trailers do próprio git.
  const args = ['log', '--date-order', LOG_FORMAT, '--regexp-ignore-case', `--grep=${TRAILER_KEY}`, `--grep=${APPROVE_KEY}`];
  if (all) args.push('--all');
  return args;
}

function parsePlanStepLog(text: string): PlanStepLog {
  const log = emptyPlanStepLog();
  for (const record of text.split('\x1e\n')) {
    const [rawHash, date, steps, approvals] = record.split('\x1f');
    const hash = rawHash?.trim();
    if (!hash || date === undefined) continue;
    const stepRefs = trailerValues(steps);
    const approveRefs = trailerValues(approvals);
    if (!stepRefs.length && !approveRefs.length) continue;
    log.dates.set(hash, date.trim());
    log.order.set(hash, log.order.size);
    for (const ref of stepRefs) pushUnique(log.steps, ref, hash);
    for (const ref of approveRefs) pushUnique(log.approvals, ref, hash);
  }
  return log;
}

/**
 * Fases entregues só fora de `HEAD`: `plano/fase` para o nome da branch (ou ref) do commit de entrega mais recente
 * delas. Uma chamada ao git com todas as refs (`--source` diz por qual ref cada commit foi alcançado), sem `fetch`.
 * Só entram as fases sem nenhum commit de entrega em `head`.
 */
export function readStepsElsewhere(cwd: string, head: Pick<PlanStepLog, 'steps'>): Map<string, string> {
  const out = new Map<string, string>();
  let text: string;
  try {
    const format = `--format=%H%x1f%S%x1f${trailerField(TRAILER_KEY)}%x1e`;
    text = git(['log', '--all', '--source', '--date-order', format, '--regexp-ignore-case', `--grep=${TRAILER_KEY}`], cwd);
  } catch {
    return out; // repositório sem nenhuma ref
  }
  for (const record of text.split('\x1e\n')) {
    const [, source, steps] = record.split('\x1f');
    if (!source?.trim()) continue;
    for (const ref of trailerValues(steps)) {
      if (head.steps.has(ref) || out.has(ref)) continue;
      out.set(ref, refName(source.trim()));
    }
  }
  return out;
}

/** `refs/heads/feat/x` como `feat/x`; `refs/remotes/origin/x` como `origin/x`. */
function refName(ref: string): string {
  return ref.replace(/^refs\/(heads|remotes|tags)\//, '');
}

export interface LostTrailer {
  hash: string;
  short: string;
  subject: string;
  key: typeof TRAILER_KEY | typeof APPROVE_KEY;
  /** `plano/fase`. */
  ref: string;
}

const LOST_LINE = /^\s*(plan-step|plan-approve)\s*:\s*(\S+\/\S+)\s*$/i;

/**
 * Linhas `Plan-Step:` e `Plan-Approve:` no corpo de commits de `HEAD` que o git não reconhece como trailer: o squash sem
 * o hook indenta as mensagens originais no corpo, e uma reescrita pode tirá-las do último parágrafo. Uma linha deixa de
 * contar quando algum commit igual ou mais recente tem o trailer de verdade, como o que o `builderdev record` cria.
 * `log` é o `readPlanStepLog` de `HEAD`; sem ele, é lido aqui.
 */
export function lostTrailers(cwd: string, log?: PlanStepLog): LostTrailer[] {
  if (!hasCommits(cwd)) return [];
  const known = log ?? readPlanStepLog(cwd);
  return parseLostTrailers(git(LOST_ARGS, cwd), known);
}

/**
 * Como `lostTrailers`, sem bloquear e sem a conferência de `HEAD`: quem chama já sabe que há commits. `log` pode ser
 * uma promessa, para o `git log` daqui correr junto com o que lê as entregas.
 */
export async function lostTrailersAsync(cwd: string, log: PlanStepLog | Promise<PlanStepLog>): Promise<LostTrailer[]> {
  const [text, known] = await settledAll([gitAsync(LOST_ARGS, cwd), log] as const);
  return parseLostTrailers(text, known);
}

/**
 * Como Promise.all, mas só rejeita depois que todas terminam: um processo git ainda vivo prende a pasta no Windows.
 */
export async function settledAll<T extends readonly unknown[]>(promises: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const results = await Promise.allSettled(promises);
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
  return results.map((r) => (r as PromiseFulfilledResult<unknown>).value) as { -readonly [K in keyof T]: Awaited<T[K]> };
}

const LOST_ARGS = [
  'log',
  '--date-order',
  `--format=%H%x1f%h%x1f%s%x1f${trailerField(TRAILER_KEY)}%x1f${trailerField(APPROVE_KEY)}%x1f%B%x1e`,
  '--regexp-ignore-case',
  '--extended-regexp',
  `--grep=^[[:space:]]*(${TRAILER_KEY}|${APPROVE_KEY})[[:space:]]*:`,
];

function parseLostTrailers(text: string, known: PlanStepLog): LostTrailer[] {
  const records = text.split('\x1e\n').map((record) => record.split('\x1f'));

  // Posição de cada commit na mesma escala (os de `known` podem não estar aqui: o --grep deste log é outro).
  const position = new Map<string, number>();
  records.forEach((fields, i) => position.set(fields[0]!.trim(), i));
  const newestFixed = (key: LostTrailer['key'], ref: string): number => {
    const hashes = (key === TRAILER_KEY ? known.steps : known.approvals).get(ref) ?? [];
    const found = hashes.map((h) => position.get(h)).filter((n): n is number => n !== undefined);
    return found.length ? Math.min(...found) : Number.POSITIVE_INFINITY;
  };

  const out: LostTrailer[] = [];
  records.forEach(([rawHash, short, subject, steps, approvals, ...body], i) => {
    const hash = rawHash?.trim();
    if (!hash || short === undefined) return;
    const recognized = { [TRAILER_KEY]: new Set(trailerValues(steps)), [APPROVE_KEY]: new Set(trailerValues(approvals)) };
    const seen = new Set<string>();
    for (const line of body.join('\x1f').split(/\r?\n/)) {
      const m = LOST_LINE.exec(line);
      if (!m) continue;
      const key = m[1]!.toLowerCase() === 'plan-step' ? TRAILER_KEY : APPROVE_KEY;
      const ref = m[2]!;
      if (seen.has(`${key} ${ref}`) || recognized[key].has(ref)) continue;
      seen.add(`${key} ${ref}`);
      if (newestFixed(key, ref) <= i) continue;
      out.push({ hash, short: short.trim(), subject: subject ?? '', key, ref });
    }
  });
  return out;
}
