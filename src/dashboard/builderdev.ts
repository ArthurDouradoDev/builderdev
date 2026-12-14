import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveConfigDir } from '../user-config';
import { lostTrailers, type LostTrailer } from '../git/log';
import { METRICS_FILE, textList } from '../hooks/common';
import { listEntryFiles, readEntry, TRACK_DIRS } from '../memory/schema';
import { humanChecks } from '../plan/checklist';
import { listPlans, planPhases, type PlanEntry } from '../plan/find';
import { missingGateAudits, type Gate } from '../plan/gates';
import { lintPlanFile, type Priority } from '../plan/lint';
import { nextPhases, nextPlans, type NextPhase } from '../plan/next';
import { noteHeadline, notesFor, readResumeNote, type Confidence, type PhaseNotes } from '../plan/notes';
import { outlook, type DeadlineStatus } from '../plan/pace';
import { changedFiles, outOfScope } from '../plan/scope';
import { isDelivered, pacePlan, planStatusSafe, readPace, readPlanLog, type PhaseStatus, type PlanLog } from '../plan/status';
import { readState } from '../state';
import { currentPlugin, readApprovalSince, readSyncRecord } from '../sync';
import { readProjectMeta, type ProjectMeta } from '../project-meta';
import { loadTasks, type TaskSummary } from '../tasks/schema';
import {
  deriveProjectAppetite,
  deriveProjectHealth,
  type ProjectAppetite,
  type ProjectHealth,
} from './portfolio';

/** Quanto do fim do `metrics.jsonl` é lido para achar o último `verify`. */
export const METRICS_TAIL_BYTES = 64 * 1024;
/** Quantas fases do próximo passo cada projeto traz (`BuilderdevInfo.next`). */
export const NEXT_PER_PROJECT = 3;

export interface PhaseSummary {
  id: string;
  title: string;
  status: PhaseStatus;
  blockedBy: string[];
}

/** Fase entregue pela IA esperando a validação humana. */
export interface AwaitingPhase {
  plan: string;
  phase: string;
  title: string;
  /** Data (ISO) do commit de entrega mais recente; vazio quando desconhecida. */
  deliveredAt: string;
  deliveryCommit?: string;
  /** Itens `(humano)` (ou sem marcador) da Validação visual da fase: o que falta o humano conferir. */
  humanChecks: number;
}

export interface PlanSummary {
  id: string;
  title: string;
  /** `created` do frontmatter (AAAA-MM-DD), ou `null` quando ausente. */
  created: string | null;
  /** Do frontmatter; ausente ou inválida vira `null`. */
  priority: Priority | null;
  /** Meta de entrega (AAAA-MM-DD); `null` quando ausente ou inválida. */
  target: string | null;
  /** Quando o plano termina no ritmo do projeto (ISO); `null` sem ritmo ou sem fase por fazer. */
  forecast: string | null;
  deadline: DeadlineStatus;
  /** Data (ISO) do commit mais recente com `Plan-Step` deste plano; `null` sem nenhum. */
  lastStep: string | null;
  phases: PhaseSummary[];
  done: number;
  total: number;
  counts: Record<PhaseStatus, number>;
  /** Problemas de severidade `erro` no `builderdev lint` deste plano. */
  lintErrors: number;
  /** Mensagem quando o plano não pôde ser lido; `phases` fica vazio. */
  error: string | null;
}

export interface ActivePhase {
  plan: string;
  phase: string;
  /** Vazio quando o plano ou a fase não existem mais. */
  title: string;
  startedAt: string;
  /**
   * Status calculado pelo `planStatus`; `null` quando o estado aponta para plano ou fase que não existe.
   * `concluida` ou `entregue` quer dizer estado desatualizado: a fase já tem commit de entrega.
   */
  status: PhaseStatus | null;
  /** Dependências pendentes; não vazio só quando a fase foi ativada com `start --force`. */
  blockedBy: string[];
}

export type VerifyResult = 'aprovado' | 'falhou' | 'sem-mudanca';

export interface VerifyRecord {
  /** `sem-mudanca`: os arquivos não mudaram desde a última aprovação, então ela continua valendo. */
  result: VerifyResult;
  at: string;
  /** Comando que falhou. */
  command: string | null;
  durationMs: number | null;
  /** Log relativo à raiz do projeto. */
  log: string | null;
}

export interface MemoryCounts {
  /** Entradas em `.dev/memory`. */
  knowledge: number;
  /** Entradas em `.dev/errors`. */
  bugs: number;
  /** Entradas de bug com `occurrences > 1`. */
  repeated: number;
}

export interface BuilderdevInfo {
  /** Em ordem de nome de arquivo, como o `builderdev status`. */
  plans: PlanSummary[];
  /** `id` do plano em andamento (ver `pickCurrentPlan`); `null` sem plano com fases. */
  currentPlan: string | null;
  active: ActivePhase | null;
  /**
   * Fases que podem começar, as `NEXT_PER_PROJECT` primeiras na ordem do `nextPhases`: a fase ativa (sempre primeiro) e
   * a primeira fase liberada de cada plano. Vazio quando não há fase liberada.
   */
  next: NextPhase[];
  /** Com fase ativa: arquivos com mudança sem commit fora dos `files` dela (ver `outOfScope`). */
  outOfScope: string[];
  /** Última nota de retomada da fase ativa (`/wrap`); `null` sem fase ativa ou sem nota. */
  note: ActiveNote | null;
  /** Último `verify` da fase ativa; `null` sem fase ativa ou sem registro. */
  lastVerify: VerifyRecord | null;
  memory: MemoryCounts;
  sync: SyncVersions;
  /** Dias por fase: mediana das últimas fases entregues do projeto; `null` com menos de `PACE_MIN`. */
  pace: number | null;
  /** Fases entregues esperando validação, de todos os planos, da entrega mais antiga para a mais nova. */
  awaiting: AwaitingPhase[];
  /** Portões sem resultado no commit de entrega mais recente, por fase entregue. */
  auditGaps: Array<{ ref: string; gates: Gate[] }>;
  /** Trailers `Plan-Step`/`Plan-Approve` que um squash ou uma reescrita tirou do lugar (ver `lostTrailers`). */
  lostTrailers: LostTrailer[];
  /** Metadados de portfólio em `.dev/builderdev.json`. */
  meta?: ProjectMeta;
  /** Saúde derivada do projeto (nunca salva em arquivo). */
  health?: ProjectHealth;
  /** Consumo de apetite derivado (semanas), ou `null` sem marco/apetite ou pausado. */
  appetite?: ProjectAppetite | null;
  /** Tarefas legíveis em `.dev/tasks/*.md`. */
  tasks?: TaskSummary[];
}

/** O que o card mostra da nota de retomada: a linha que diz onde parou e a confiança. */
export interface ActiveNote {
  headline: string;
  confidence: Confidence | null;
}

export interface SyncVersions {
  /** Do `.dev/builderdev.json`; `null` sem o arquivo ou com sincronização pendente. */
  project: string | null;
  /** Versão do plugin que roda o painel. */
  plugin: string;
  /** O projeto tem `.dev/builderdev.json`. */
  recorded: boolean;
}

/**
 * Dados do BuilderDev de `dir` (raiz do projeto, com `.dev/plans`), lidos dos arquivos e do git no momento.
 * Plano ilegível vira um item com `error`; lança só quando o próprio git falha (o card já mostra o erro dele).
 * `now` é o instante da previsão de entrega.
 */
export function builderdevInfo(
  dir: string,
  now: Date = new Date(),
  head?: string | null,
  gitChanged?: { paths: string[]; hasUntrackedDir: boolean } | null,
): BuilderdevInfo {
  const cachedHistory = head ? historyFor(dir, head) : null;
  const log = cachedHistory ? { ...cachedHistory.log, approvalSince: readApprovalSince(dir) } : readPlanLog(dir);
  const { steps, dates } = log;
  const state = readState(dir);

  const entries = cachedPlans(dir);
  const statuses = entries.map((entry) => planStatusSafe(entry, log, state));
  const pacePlans = entries.map((entry, i) => pacePlan(entry, statuses[i]!));
  const { pace } = readPace(dir, pacePlans, dates);

  const plans = entries.map((entry, i): PlanSummary => {
    const lintErrors = countLintErrors(join(dir, entry.path));
    const created = createdOf(entry.plan?.frontmatter.created);
    const status = statuses[i]!;
    const { forecast, deadline } = outlook(pacePlans[i]!, pace, state, now);
    const phases = status.phases.map((p) => ({ id: p.id, title: p.title, status: p.status, blockedBy: p.blockedBy }));
    const stepDates = [...steps]
      .filter(([ref]) => ref.startsWith(`${entry.id}/`))
      .flatMap(([, hashes]) => hashes.map((hash) => Date.parse(dates.get(hash) ?? '')))
      .filter(Number.isFinite);
    const counts: Record<PhaseStatus, number> = { concluida: 0, ativa: 0, entregue: 0, bloqueada: 0, pendente: 0 };
    for (const p of phases) counts[p.status]++;
    return {
      id: entry.id,
      title: status.title,
      created,
      priority: status.priority,
      target: status.target,
      forecast,
      deadline,
      lastStep: stepDates.length ? new Date(Math.max(...stepDates)).toISOString() : null,
      phases,
      done: counts.concluida,
      total: phases.length,
      counts,
      lintErrors,
      error: status.error ?? null,
    };
  });

  const active = state ? activePhase(state, plans) : null;
  const currentPlan = pickCurrentPlan(plans, active);
  const next = nextPhases(nextPlans(pacePlans, statuses), pace, state, now).slice(0, NEXT_PER_PROJECT);
  const awaiting = statuses
    .flatMap((s, i) => {
      const plan = entries[i]!.plan;
      return s.phases
        .filter((p) => p.status === 'entregue')
        .map((p): AwaitingPhase => ({ plan: s.id, phase: p.id, title: p.title, deliveredAt: p.deliveredAt ?? '', deliveryCommit: p.commits[0], humanChecks: plan ? humanChecks(plan, p.id) : 0 }));
    })
    .sort((a, b) => (Date.parse(a.deliveredAt) || 0) - (Date.parse(b.deliveredAt) || 0));

  const audited = statuses.flatMap((s) => s.phases
    .filter((p) => isDelivered(p) && p.gates.length)
    .map((p) => ({ ref: `${s.id}/${p.id}`, gates: p.gates, commit: p.commits[0]! })));
  const notes = cachedNotesFor(dir, audited.map(({ commit }) => commit), cachedHistory);
  const auditGaps = audited.flatMap(({ ref, gates, commit }) => {
    const missing = missingGateAudits(gates, notes.get(commit)?.audit);
    return missing.length ? [{ ref, gates: missing }] : [];
  });

  const meta = readProjectMeta(dir);
  const { tasks } = loadTasks(dir);
  const planActivity = plans
    .map((p) => p.lastStep)
    .filter((d): d is string => Boolean(d))
    .sort()
    .at(-1) ?? null;
  const health = deriveProjectHealth({
    projectPriority: meta.projectPriority,
    plans,
    currentPlan,
    lastActivity: planActivity,
    now,
  });
  const appetite = deriveProjectAppetite({
    projectPriority: meta.projectPriority,
    startedAt: meta.startedAt,
    apetite: meta.apetite,
    now,
  });

  return {
    plans,
    currentPlan,
    active,
    next,
    outOfScope: active?.status === 'ativa' ? changesOutsideScope(dir, entries, active, gitChanged) : [],
    note: active?.status === 'ativa' ? activeNote(dir, active) : null,
    lastVerify: active ? lastVerify(dir, `${active.plan}/${active.phase}`) : null,
    memory: memoryCounts(dir),
    sync: syncVersions(dir),
    pace,
    awaiting,
    auditGaps,
    lostTrailers: cachedHistory ? cachedHistory.lost : lostTrailers(dir, log),
    meta,
    health,
    appetite,
    tasks,
  };
}

/** Mudanças sem commit fora dos `files` da fase ativa; vazio quando a fase não declara `files`. */
function changesOutsideScope(
  dir: string,
  entries: PlanEntry[],
  active: Pick<ActivePhase, 'plan' | 'phase'>,
  gitChanged?: { paths: string[]; hasUntrackedDir: boolean } | null,
): string[] {
  const entry = entries.find((e) => e.id === active.plan);
  const phase = entry?.plan && planPhases(entry.plan).find((p) => p.id === active.phase);
  const files = phase ? textList(phase.yaml.data.files) : [];
  if (!files.length) return [];
  const changed = gitChanged && !gitChanged.hasUntrackedDir ? gitChanged.paths : changedFiles(dir);
  return outOfScope(files, changed);
}

/** A nota de retomada da fase ativa, em resumo; `null` sem nota ou sem nada que dizer nela. */
function activeNote(dir: string, active: Pick<ActivePhase, 'plan' | 'phase'>): ActiveNote | null {
  const note = readResumeNote(dir, active.plan, active.phase);
  const headline = note && noteHeadline(note);
  return note && headline ? { headline, confidence: note.confidence } : null;
}

function syncVersions(dir: string): SyncVersions {
  const record = readSyncRecord(dir);
  return { project: record?.version ?? null, plugin: currentPlugin().version, recorded: record !== null };
}

/**
 * Plano em andamento: o da fase ativa; sem ela, o mais recente (por `created`) com fase não concluída;
 * se todos estiverem concluídos, o mais recente deles. Planos ilegíveis ou sem fases ficam de fora.
 * No empate de `created`, vale o último na ordem de arquivo.
 */
export function pickCurrentPlan(plans: PlanSummary[], active: Pick<ActivePhase, 'plan' | 'status'> | null): string | null {
  if (active && active.status !== null) return active.plan;
  const usable = plans.filter((p) => !p.error && p.total > 0);
  const newest = (list: PlanSummary[]) =>
    list.reduce<PlanSummary | null>((best, p) => (best && (best.created ?? '') > (p.created ?? '') ? best : p), null);
  return (newest(usable.filter((p) => p.done < p.total)) ?? newest(usable))?.id ?? null;
}

function activePhase(state: { plan: string; phase: string; startedAt: string }, plans: PlanSummary[]): ActivePhase {
  const phase = plans.find((p) => p.id === state.plan)?.phases.find((p) => p.id === state.phase);
  return {
    plan: state.plan,
    phase: state.phase,
    title: phase?.title ?? '',
    startedAt: state.startedAt,
    status: phase?.status ?? null,
    blockedBy: phase && phase.status !== 'concluida' && phase.status !== 'entregue' ? phase.blockedBy : [],
  };
}

const cacheCounters = { plans: 0, lint: 0, history: 0 };
/** Métricas em memória para diagnóstico do cache de leitura. */
export function scanCacheStats(): Readonly<typeof cacheCounters> { return { ...cacheCounters }; }

interface CachedHistory { stamp: string; log: PlanLog; lost: LostTrailer[]; notes: Map<string, PhaseNotes | null> }
interface SerializedHistory {
  stamp: string;
  log: {
    steps: Array<[string, string[]]>;
    approvals: Array<[string, string[]]>;
    dates: Array<[string, string]>;
    order: Array<[string, number]>;
    elsewhere: Array<[string, string]>;
    approvalSince: string | null;
  };
  lost: LostTrailer[];
  notes: Array<[string, PhaseNotes | null]>;
}
const historyCache = new Map<string, CachedHistory>();
let historyDiskLoaded = false;
let historyDiskPath = '';
let historyDiskTimer: NodeJS.Timeout | null = null;

function historyCacheFile(): string | null {
  try { return join(resolveConfigDir(), 'git-history-cache-v1.json'); }
  catch { return null; }
}

function ensureHistoryDiskLoaded(): void {
  const file = historyCacheFile();
  if (!file || (historyDiskLoaded && historyDiskPath === file)) return;
  historyDiskLoaded = true;
  historyDiskPath = file;
  try {
    if (!existsSync(file)) return;
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, SerializedHistory>;
    if (!raw || typeof raw !== 'object') return;
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v.stamp !== 'string' || !v.log || historyCache.has(k)) continue;
      historyCache.set(k, {
        stamp: v.stamp,
        log: {
          steps: new Map(v.log.steps),
          approvals: new Map(v.log.approvals),
          dates: new Map(v.log.dates),
          order: new Map(v.log.order),
          elsewhere: new Map(v.log.elsewhere),
          approvalSince: v.log.approvalSince ?? null,
        },
        lost: Array.isArray(v.lost) ? v.lost : [],
        notes: new Map(Array.isArray(v.notes) ? v.notes : []),
      });
    }
  } catch { /* cache opcional */ }
}

function scheduleHistoryDiskSave(): void {
  const file = historyCacheFile();
  if (!file || historyDiskTimer) return;
  historyDiskTimer = setTimeout(() => {
    historyDiskTimer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const obj: Record<string, SerializedHistory> = {};
      for (const [k, v] of historyCache.entries()) {
        obj[k] = {
          stamp: v.stamp,
          log: {
            steps: [...v.log.steps.entries()],
            approvals: [...v.log.approvals.entries()],
            dates: [...v.log.dates.entries()],
            order: [...v.log.order.entries()],
            elsewhere: [...v.log.elsewhere.entries()],
            approvalSince: v.log.approvalSince,
          },
          lost: v.lost,
          notes: [...v.notes.entries()],
        };
      }
      writeFileSync(file, JSON.stringify(obj), 'utf8');
    } catch { /* cache opcional */ }
  }, 400);
  historyDiskTimer.unref();
}

function cachedNotesFor(dir: string, hashes: string[], cachedHistory: CachedHistory | null): Map<string, PhaseNotes> {
  if (!hashes.length) return new Map();
  if (!cachedHistory) return notesFor(dir, hashes);
  const missing = [...new Set(hashes)].filter((h) => !cachedHistory.notes.has(h));
  if (missing.length) {
    const fetched = notesFor(dir, missing);
    for (const h of missing) cachedHistory.notes.set(h, fetched.get(h) ?? null);
    scheduleHistoryDiskSave();
  }
  const out = new Map<string, PhaseNotes>();
  for (const h of hashes) {
    const note = cachedHistory.notes.get(h);
    if (note) out.set(h, note);
  }
  return out;
}
/** Recusa cache se não puder identificar as fontes Git de um checkout ou worktree. */
export function gitRepoStamp(root: string, includeIndex = false): string | null {
  if (['GIT_REPLACE_REF_BASE', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_OBJECT_DIRECTORY', 'GIT_GRAFT_FILE', 'GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_CONFIG'].some((key) => process.env[key])) return null;
  try {
    const dotgit = join(root, '.git');
    const gitdir = statSync(dotgit).isDirectory() ? dotgit : resolve(root, readFileSync(dotgit, 'utf8').trim().replace(/^gitdir:\s*/i, ''));
    const commonFile = join(gitdir, 'commondir');
    const common = existsSync(commonFile) ? resolve(gitdir, readFileSync(commonFile, 'utf8').trim()) : gitdir;
    const stamps: Array<[string, string]> = [];
    const add = (path: string): void => {
      if (!existsSync(path)) { stamps.push([path, 'missing']); return; }
      const st = statSync(path);
      stamps.push([path, `${st.mtimeMs}:${st.ctimeMs}:${st.size}`]);
      if (st.isDirectory()) for (const name of readdirSync(path).sort()) add(join(path, name));
    };
    const paths = [join(gitdir, 'HEAD'), join(gitdir, 'shallow'), join(common, 'shallow'), join(common, 'info', 'grafts'), join(common, 'packed-refs'), join(common, 'refs', 'heads'), join(common, 'refs', 'replace')];
    if (includeIndex) paths.push(join(gitdir, 'index'));
    for (const path of paths) add(path);
    return JSON.stringify([gitdir, common, stamps]);
  } catch { return null; }
}

function historyStamp(root: string, head: string): string | null {
  const base = gitRepoStamp(root, false);
  return base ? `${head}:${base}` : null;
}
function historyFor(root: string, head: string): CachedHistory | null {
  ensureHistoryDiskLoaded();
  const stamp = historyStamp(root, head);
  if (!stamp) return null;
  const cached = historyCache.get(root);
  if (cached?.stamp === stamp) { cacheCounters.history++; return cached; }
  const log = readPlanLog(root);
  const lost = lostTrailers(root, log);
  const value = { stamp, log, lost, notes: new Map<string, PhaseNotes | null>() };
  if (historyCache.size >= 256) historyCache.delete(historyCache.keys().next().value!);
  historyCache.set(root, value);
  scheduleHistoryDiskSave();
  return value;
}

// Apenas arquivos de planos são cacheados. Git, estado, tarefas e cálculos de relógio
// continuam sendo lidos/calculados em cada varredura.
const plansCache = new Map<string, { signature: string; entries: PlanEntry[] }>();
const lintCache = new Map<string, { signature: string; count: number }>();
function fileSignature(file: string): string {
  const st = statSync(file);
  return `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
}
function cachedPlans(root: string): PlanEntry[] {
  const directory = join(root, '.dev', 'plans');
  try {
    const signature = JSON.stringify(readdirSync(directory).filter((name) => name.endsWith('.md')).sort().map((name) => [name, fileSignature(join(directory, name))]));
    const cached = plansCache.get(root);
    if (cached?.signature === signature) { cacheCounters.plans++; return cached.entries; }
    const entries = listPlans(root);
    if (plansCache.size >= 256) plansCache.delete(plansCache.keys().next().value!);
    plansCache.set(root, { signature, entries });
    return entries;
  } catch {
    plansCache.delete(root);
    return listPlans(root);
  }
}
function countLintErrors(file: string): number {
  try {
    const signature = fileSignature(file);
    const cached = lintCache.get(file);
    if (cached?.signature === signature) { cacheCounters.lint++; return cached.count; }
    const count = lintPlanFile(file).filter((p) => p.severity === 'erro').length;
    if (lintCache.size >= 2048) lintCache.delete(lintCache.keys().next().value!);
    lintCache.set(file, { signature, count });
    return count;
  } catch {
    lintCache.delete(file);
    return 1;
  }
}

/** O `yaml` deixa datas como texto, mas aceita também `Date` e corta para AAAA-MM-DD. */
function createdOf(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === 'string' && value.trim()) return value.trim();
  return null;
}

/** Mapa com o último registro `evento: verify` por fase (`plano/fase`), lendo `metrics.jsonl` uma única vez. */
export function lastVerifyMap(dir: string): Map<string, VerifyRecord> {
  const out = new Map<string, VerifyRecord>();
  const lines = tailLines(join(dir, METRICS_FILE), METRICS_TAIL_BYTES);
  for (let i = lines.length - 1; i >= 0; i--) {
    let record: Record<string, unknown>;
    try {
      record = JSON.parse(lines[i]!) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (!record || typeof record !== 'object' || record.evento !== 'verify' || typeof record.fase !== 'string') continue;
    if (out.has(record.fase)) continue;
    const result = record.resultado;
    if (result !== 'aprovado' && result !== 'falhou' && result !== 'sem-mudanca') continue;
    out.set(record.fase, {
      result,
      at: typeof record.ts === 'string' ? record.ts : '',
      command: typeof record.comando === 'string' ? record.comando : null,
      durationMs: typeof record.duracao_ms === 'number' ? record.duracao_ms : null,
      log: typeof record.log === 'string' ? record.log : null,
    });
  }
  return out;
}

/** Último registro `evento: verify` de `ref` (`plano/fase`), lendo só o fim do arquivo. Linhas quebradas são ignoradas. */
export function lastVerify(dir: string, ref: string): VerifyRecord | null {
  return lastVerifyMap(dir).get(ref) ?? null;
}

/** Linhas não vazias dos últimos `bytes` de `file`; a primeira é descartada se o corte caiu no meio dela. */
function tailLines(file: string, bytes: number): string[] {
  if (!existsSync(file)) return [];
  let fd: number | undefined;
  try {
    fd = openSync(file, 'r');
    const size = fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const read = readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.subarray(0, read).toString('utf8').split(/\r?\n/);
    if (start > 0) lines.shift();
    return lines.filter((l) => l.trim() !== '');
  } catch {
    return [];
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function memoryCounts(dir: string): MemoryCounts {
  const bugFiles = listEntryFiles(join(dir, TRACK_DIRS.bug));
  let repeated = 0;
  for (const file of bugFiles) {
    try {
      const occurrences = readEntry(file).frontmatter.occurrences;
      if (typeof occurrences === 'number' && occurrences > 1) repeated++;
    } catch {
      // Entrada malformada é assunto do `builderdev memory lint`; aqui só não conta como repetida.
    }
  }
  return { knowledge: listEntryFiles(join(dir, TRACK_DIRS.conhecimento)).length, bugs: bugFiles.length, repeated };
}
