import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type NextPhase, compareNext } from '../plan/next';
import type { ProjectMeta } from '../project-meta';
import { type Alert, alertsFor } from './alerts';
import { type AwaitingPhase, type BuilderdevInfo, builderdevInfo } from './builderdev';
import { type GitInfo, gitChangedPathsOf, gitHeadOf, gitInfo, latest, mtimeOf } from './git-info';
import { deriveProjectHealth, type ProjectAppetite, type ProjectHealth } from './portfolio';

/** Projetos lidos ao mesmo tempo: cada um dispara 1 processo git (status v2) quando o HEAD não mudou. */
export const SCAN_CONCURRENCY = 8;
/** Quantas fases a faixa "Agora" da tela geral mostra, somando todos os projetos. */
export const NEXT_IN_SCAN = 8;

export type ProjectKind = 'sem-git' | 'git' | 'builderdev';

export interface Project {
  /** Nome da pasta, que identifica o projeto na raiz. */
  name: string;
  path: string;
  kind: ProjectKind;
  /** `null` em pasta sem git ou quando a leitura falhou. */
  git: GitInfo | null;
  /** Planos, fase ativa, verificação e memória; só em projetos `builderdev` lidos sem erro. */
  builderdev: BuilderdevInfo | null;
  lastActivity: string | null;
  alerts: Alert[];
  /** Mensagem da falha ao ler o projeto; o card mostra isto no lugar dos dados. */
  error: string | null;
  /** Metadados de portfólio em `.dev/builderdev.json` (projetos BuilderDev). */
  meta?: ProjectMeta;
  /** Saúde derivada do projeto (projetos BuilderDev). */
  health?: ProjectHealth;
  /** Consumo de apetite derivado (projetos BuilderDev). */
  appetite?: ProjectAppetite | null;
}

/** Uma fase do próximo passo, com o projeto a que pertence. */
export type NextItem = NextPhase & { project: string };

export interface Scan {
  root: string;
  scannedAt: string;
  durationMs: number;
  /** Os com alerta de atenção primeiro; dentro de cada grupo, da atividade mais recente à mais antiga. */
  projects: Project[];
  /** Próximo passo de todos os projetos BuilderDev, na ordem do `nextPhases`, no máximo `NEXT_IN_SCAN`. */
  next: NextItem[];
  /** Fases entregues de todos os projetos esperando validação, da entrega mais antiga para a mais nova. */
  awaiting: AwaitingItem[];
}

/** Uma fase esperando validação, com o projeto a que pertence. */
export type AwaitingItem = AwaitingPhase & { project: string };

/** As fases entregues dos projetos juntas, da mais antiga para a mais nova; data desconhecida vai para o fim. */
export function awaitingAcross(projects: Array<Pick<Project, 'name' | 'builderdev'>>): AwaitingItem[] {
  const time = (item: AwaitingItem) => Date.parse(item.deliveredAt) || Number.POSITIVE_INFINITY;
  return projects
    .flatMap((p) => (p.builderdev?.awaiting ?? []).map((item): AwaitingItem => ({ ...item, project: p.name })))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => time(a.item) - time(b.item) || a.index - b.index)
    .map((x) => x.item);
}

/** Lê as pastas de primeiro nível de `root`, sem as ocultas e sem `node_modules`. */
export async function scanRoot(root: string, now: () => Date = () => new Date()): Promise<Scan> {
  const started = performance.now();
  const abs = resolve(root);
  const dirs = await projectNames(abs);

  const at = now();
  const projects = (await mapLimit(dirs, SCAN_CONCURRENCY, (name) => readProject(join(abs, name), name, at))).sort(byAttention);
  return {
    root: abs,
    scannedAt: at.toISOString(),
    durationMs: Math.round(performance.now() - started),
    projects,
    next: nextAcross(projects),
    awaiting: awaitingAcross(projects),
  };
}

/** As listas de próximo passo dos projetos juntas, na mesma ordem de cada uma; empate fica na ordem dos projetos. */
export function nextAcross(projects: Array<Pick<Project, 'name' | 'builderdev'>>): NextItem[] {
  return projects
    .flatMap((p) => (p.builderdev?.next ?? []).map((item): NextItem => ({ ...item, project: p.name })))
    .sort(compareNext)
    .slice(0, NEXT_IN_SCAN);
}

/**
 * Um projeto só, lido como na varredura. `name` só vira caminho depois de conferido contra as pastas da raiz;
 * nome desconhecido devolve `null`.
 */
export async function scanProject(root: string, name: string, now: () => Date = () => new Date()): Promise<Project | null> {
  const found = await findProject(root, name);
  return found && readProject(found.path, name, now());
}

/** Pasta e tipo do projeto `name` da raiz, sem ler git nem planos; `null` para nome desconhecido. */
export async function findProject(root: string, name: string): Promise<{ name: string; path: string; kind: ProjectKind } | null> {
  const abs = resolve(root);
  if (!(await projectNames(abs)).includes(name)) return null;
  const path = join(abs, name);
  return { name, path, kind: classify(path) };
}

/** Pastas da raiz classificadas como `builderdev`, sem disparar git. */
export async function listBuilderdevProjects(root: string): Promise<Array<{ name: string; path: string }>> {
  const abs = resolve(root);
  const names = await projectNames(abs);
  return names
    .map((name) => ({ name, path: join(abs, name) }))
    .filter((p) => classify(p.path) === 'builderdev');
}

/** Pastas de primeiro nível de `root`, sem as ocultas e sem `node_modules`, em ordem alfabética. */
async function projectNames(root: string): Promise<string[]> {
  return (await readdir(root, { withFileTypes: true }))
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b));
}

export function classify(dir: string): ProjectKind {
  if (!existsSync(join(dir, '.git'))) return 'sem-git';
  return existsSync(join(dir, '.dev', 'plans')) ? 'builderdev' : 'git';
}

async function readProject(path: string, name: string, now: Date): Promise<Project> {
  const kind = classify(path);
  const base = { name, path, kind };
  try {
    const git = kind === 'sem-git' ? null : await gitInfo(path);
    const builderdev = kind === 'builderdev'
      ? builderdevInfo(path, now, git ? gitHeadOf(git) : null, git ? gitChangedPathsOf(git) : null)
      : null;
    const lastActivity = git ? git.lastActivity : await newestEntry(path);
    const enrichedBd =
      builderdev && builderdev.meta
        ? {
            ...builderdev,
            health: deriveProjectHealth({
              projectPriority: builderdev.meta.projectPriority,
              plans: builderdev.plans,
              currentPlan: builderdev.currentPlan,
              lastActivity,
              now,
            }),
          }
        : builderdev;
    return {
      ...base,
      git,
      builderdev: enrichedBd,
      lastActivity,
      alerts: alertsFor({ kind, git, builderdev: enrichedBd, lastActivity }, now),
      error: null,
      ...(enrichedBd?.meta ? { meta: enrichedBd.meta } : {}),
      ...(enrichedBd?.health ? { health: enrichedBd.health } : {}),
      ...(enrichedBd && 'appetite' in enrichedBd ? { appetite: enrichedBd.appetite } : {}),
    };
  } catch (err) {
    return { ...base, git: null, builderdev: null, lastActivity: null, alerts: [], error: (err as Error).message };
  }
}

/** `mtime` mais recente entre as entradas de primeiro nível de `dir` (o da própria pasta, se vazia). */
async function newestEntry(dir: string): Promise<string | null> {
  const names = await readdir(dir);
  const times = await Promise.all([dir, ...names.map((n) => join(dir, n))].map(mtimeOf));
  return latest(times.map((t) => (t === null ? null : new Date(t).toISOString())));
}

function byAttention(a: Project, b: Project): number {
  const attention = (p: Project) => Number(p.alerts.some((x) => x.severity === 'atencao'));
  const time = (p: Project) => (p.lastActivity ? Date.parse(p.lastActivity) : 0);
  return attention(b) - attention(a) || time(b) - time(a) || a.name.localeCompare(b.name);
}

/** `fn` em cada item, com no máximo `limit` ao mesmo tempo; a saída segue a ordem de `items`. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
