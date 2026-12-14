import type { ProjectMeta, ProjectMetaPatch, ProjectPriority } from '../../project-meta';
import type { TaskLevel, TaskOwner, TaskStatus } from '../../tasks/schema';
import type { EditorKind, TerminalKind, ThemeMode, UserConfig, UserConfigPatch, WipLimit } from '../../user-config';
import type { PlanView } from '../plan-view';
import type { Scan } from '../scan';
import type { ProjectPage } from '../server';
import type { TaskRecord } from './shell-model';

export type { Alert } from '../alerts';
export type { ActiveNote, BuilderdevInfo, PlanSummary, VerifyRecord } from '../builderdev';
export type { CommitRef, LaterItem, OrphanPhase, PhaseView, PlanView } from '../plan-view';
export type { Confidence, PhaseNotes } from '../../plan/notes';
export type { Priority } from '../../plan/lint';
export type { DeadlineStatus } from '../../plan/pace';
export type { PhaseStatus } from '../../plan/status';
export type { AwaitingItem, NextItem, Project, Scan } from '../scan';
export type { NextPhase } from '../../plan/next';
export type { ProjectPage } from '../server';
export type { EditorKind, ProjectMeta, ProjectMetaPatch, ProjectPriority, TaskLevel, TaskOwner, TaskRecord, TaskStatus, TerminalKind, ThemeMode, UserConfig, UserConfigPatch, WipLimit };

export interface CreateTaskPayload {
  title: string;
  id?: string;
  status?: TaskStatus;
  owner?: TaskOwner;
  urgency?: TaskLevel;
  importance?: TaskLevel;
  module?: string | null;
  tags?: string[];
  skills?: string[];
  plan?: string | null;
  order?: number;
  body?: string;
}

export interface UpdateTaskPayload {
  title?: string;
  status?: TaskStatus;
  owner?: TaskOwner;
  urgency?: TaskLevel;
  importance?: TaskLevel;
  module?: string | null;
  tags?: string[];
  skills?: string[];
  order?: number | null;
  body?: string;
  motivo?: string;
}

export interface PromoteTaskPayload {
  plan?: string;
  phaseTitle?: string;
  files?: string[];
  verify?: string[];
  commit_msg?: string;
}

export interface BatchTasksPayload {
  ids: string[];
  status?: TaskStatus;
  owner?: TaskOwner;
  urgency?: TaskLevel;
  importance?: TaskLevel;
  archive?: boolean;
  discard?: boolean;
  action?: 'archive' | 'discard';
  motivo?: string;
}

/** Resposta normalizada de `GET/POST /api/config`. */
export interface ConfigResponse {
  config: UserConfig;
  defaultRootDir: string;
}

export interface DesktopAppInfo {
  name: string;
  version: string;
  electron: string;
  platform: string;
  isPackaged: boolean;
  configDir: string;
}

export interface DesktopActionResult {
  ok: boolean;
  error?: string;
}

/** Ponte exposta pelo preload no app desktop Electron. */
export interface DesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  pickFolder: () => Promise<string | null>;
  showInExplorer: (targetPath: string) => Promise<DesktopActionResult>;
  openInEditor: (targetPath: string, editor?: EditorKind) => Promise<DesktopActionResult>;
  openInTerminal: (targetPath: string, terminal?: TerminalKind) => Promise<DesktopActionResult>;
  getAppInfo: () => Promise<DesktopAppInfo>;
  setAutoLaunch: (enabled: boolean) => Promise<{ openAtLogin: boolean }>;
}

/** Retorna a ponte Electron se rodando no app desktop, ou `null` no navegador. */
export function desktopBridge(): DesktopBridge | null {
  const win = typeof window !== 'undefined' ? (window as unknown as { builderdevDesktop?: unknown }) : null;
  const candidate = win?.builderdevDesktop;
  if (!candidate || typeof candidate !== 'object') return null;
  const bridge = candidate as Partial<DesktopBridge>;
  return bridge.isDesktop === true ? (bridge as DesktopBridge) : null;
}

/** O servidor não respondeu ou respondeu com erro. `status` é 0 quando não houve resposta. */
export class ApiError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

const TIMEOUT_MS = 30_000;
const SCAN_TIMEOUT_MS = 180_000;

function scanSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(SCAN_TIMEOUT_MS);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { cache: 'no-store', signal: signal ?? AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new ApiError(`sem resposta do servidor: ${(err as Error).message}`);
  }
  if (!res.ok) {
    const text = await res.text();
    let message = text.slice(0, 200);
    try {
      message = (JSON.parse(text) as { error?: string }).error ?? message;
    } catch {
      // resposta sem JSON: fica o texto
    }
    throw new ApiError(message || `o servidor respondeu ${res.status}`, res.status);
  }
  return (await res.json()) as T;
}

type RawConfigPayload = UserConfig & { defaultRootDir: string };

function toConfigResponse(raw: RawConfigPayload): ConfigResponse {
  const { defaultRootDir, ...config } = raw;
  return { config, defaultRootDir };
}

/** Configuração global atual do usuário e caminho padrão de projetos. */
export async function fetchConfig(): Promise<ConfigResponse> {
  const raw = await getJson<RawConfigPayload>('/api/config');
  return toConfigResponse(raw);
}

/** Grava alterações parciais em `/api/config` protegidas pelo token da página. */
export async function saveConfig(patch: UserConfigPatch): Promise<ConfigResponse> {
  const raw = await postJson<RawConfigPayload>('/api/config', patch);
  return toConfigResponse(raw);
}

export function previewRootProjects(rootDir: string): Promise<{ projects: string[] }> {
  return postJson('/api/config/preview', { rootDir });
}

export async function savePricing(pricing: UserConfig['pricing']): Promise<ConfigResponse> {
  return toConfigResponse(await postJson<RawConfigPayload>('/api/config/pricing', { pricing }));
}

/** Varredura atual da raiz; `fresh` ignora o cache SWR do servidor. */
export function fetchProjects(signal?: AbortSignal, fresh = false): Promise<Scan> {
  return getJson<Scan>(fresh ? '/api/projects?fresh=1' : '/api/projects', scanSignal(signal));
}

/** Card do projeto e os planos dele, do mais recente ao mais antigo. */
export function fetchProject(name: string): Promise<ProjectPage> {
  return getJson<ProjectPage>(`/api/projects/${encodeURIComponent(name)}`);
}

export function fetchPlan(name: string, plan: string): Promise<PlanView> {
  return getJson<PlanView>(planPath(name, plan));
}

const planPath = (name: string, plan: string) => `/api/projects/${encodeURIComponent(name)}/plans/${encodeURIComponent(plan)}`;

/** Token de escrita desta execução do servidor, posto por ele na `<meta>` da página; vazio sem servidor. */
export function writeToken(): string {
  return document.querySelector<HTMLMetaElement>('meta[name="builderdev-token"]')?.content ?? '';
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const token = writeToken();
  if (!token) throw new ApiError('a página não tem o token de escrita: abra o painel pelo builderdev dashboard');
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Builderdev-Token': token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new ApiError(`sem resposta do servidor: ${(err as Error).message}`);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // resposta sem JSON (403 da proteção, 500): fica o texto
  }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error ?? (res.status === 403 ? 'o servidor recusou a escrita: recarregue a página' : text.slice(0, 200));
    throw new ApiError(message || `o servidor respondeu ${res.status}`, res.status);
  }
  return data as T;
}

/** Aprova a fase entregue: commit vazio com o trailer `Plan-Approve`, feito pelo servidor. */
export function approvePhase(name: string, plan: string, phase: string, commit?: string): Promise<{ refs: string[]; hash: string }> {
  return postJson(`${planPath(name, plan)}/phases/${encodeURIComponent(phase)}/approve`, { commit });
}

/** Rejeita a fase entregue: o motivo vai para o topo da nota de retomada e a fase volta a ficar ativa. */
export function rejectPhase(name: string, plan: string, phase: string, motivo: string, commit?: string): Promise<{ ref: string; note: string }> {
  return postJson(`${planPath(name, plan)}/phases/${encodeURIComponent(phase)}/reject`, { motivo, commit });
}

/** Grava meta e prioridade no frontmatter; `null` remove o campo. Não commita. */
export function saveMeta(name: string, plan: string, meta: { priority: string | null; target: string | null }): Promise<{ changed: boolean }> {
  return postJson(`${planPath(name, plan)}/meta`, meta);
}

/** Commita só o arquivo do plano, com `docs: meta do plano <id>`. */
export function commitMeta(name: string, plan: string): Promise<{ hash: string }> {
  return postJson(`${planPath(name, plan)}/meta/commit`, {});
}

const projectTasksPath = (project: string) => `/api/projects/${encodeURIComponent(project)}/tasks`;

/** Lista tarefas de todos os projetos BuilderDev ou de um projeto específico. */
export function fetchTasks(project?: string, signal?: AbortSignal): Promise<{ tasks: TaskRecord[] }> {
  const query = project ? `?project=${encodeURIComponent(project)}` : '';
  return getJson<{ tasks: TaskRecord[] }>(`/api/tasks${query}`, signal ? scanSignal(signal) : undefined);
}

/** Cria uma nova tarefa em `.dev/tasks/<slug>.md`. */
export function createTaskApi(project: string, payload: CreateTaskPayload): Promise<{ task: TaskRecord }> {
  return postJson<{ task: TaskRecord }>(projectTasksPath(project), payload);
}

/** Atualiza campos da tarefa aplicando as regras de movimento do Quadro. */
export function updateTaskApi(project: string, id: string, patch: UpdateTaskPayload): Promise<{ task: TaskRecord }> {
  return postJson<{ task: TaskRecord }>(`${projectTasksPath(project)}/${encodeURIComponent(id)}`, patch);
}

type TaskRevision = Pick<TaskRecord, 'project' | 'id'> & { updated: string | null };

export function moveTasksInBoardApi(
  task: TaskRevision & Pick<TaskRecord, 'status' | 'owner'>,
  order: Array<TaskRevision & { order: number }>,
): Promise<{ tasks: TaskRecord[] }> {
  return postJson('/api/tasks/order', { task, order });
}

/** Confere (aprova -> `concluida`) ou rejeita (com motivo -> `em-andamento`) tarefa aguardando validação. */
export function reviewTaskApi(
  task: TaskRecord,
  action: 'approve' | 'reject',
  motivo?: string,
): Promise<{ task: TaskRecord }> {
  return postJson(`${projectTasksPath(task.project)}/${encodeURIComponent(task.id)}/review`, {
    action, motivo, updated: task.updated ?? null, title: task.title, body: task.body,
  });
}

/** Promove a tarefa para um plano em `.dev/plans/<id>.md`. */
export function promoteTaskApi(
  project: string,
  id: string,
  opts: PromoteTaskPayload = {},
): Promise<{ task: TaskRecord; planId: string; planPath: string }> {
  return postJson<{ task: TaskRecord; planId: string; planPath: string }>(
    `${projectTasksPath(project)}/${encodeURIComponent(id)}/promote`,
    opts,
  );
}

/** Cria um novo plano válido em `.dev/plans/<id>.md`. */
export function createPlanApi(
  project: string,
  payload: { title: string; context?: string; target?: string; priority?: 'alta' | 'media' | 'baixa' },
): Promise<{ planId: string; planPath: string }> {
  return postJson<{ planId: string; planPath: string }>(
    `/api/projects/${encodeURIComponent(project)}/plans`,
    payload,
  );
}

/** Grava metadados de portfólio (`projectPriority`, `goal`, `apetite`, `startedAt`) em `.dev/builderdev.json`. */
export function saveProjectMeta(name: string, patch: ProjectMetaPatch): Promise<ProjectMeta> {
  return postJson<ProjectMeta>(`/api/projects/${encodeURIComponent(name)}/meta`, patch);
}

/** Aplica alterações em lote sobre uma lista de tarefas de um projeto. */
export function batchTasksApi(project: string, payload: BatchTasksPayload): Promise<{ tasks: TaskRecord[] }> {
  return postJson<{ tasks: TaskRecord[] }>(`${projectTasksPath(project)}/batch`, payload);
}
