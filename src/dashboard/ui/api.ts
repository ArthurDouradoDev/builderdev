import type { EditorKind, TerminalKind, ThemeMode, UserConfig, UserConfigPatch, WipLimit } from '../../user-config';
import type { PlanView } from '../plan-view';
import type { Scan } from '../scan';
import type { ProjectPage } from '../server';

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
export type { EditorKind, TerminalKind, ThemeMode, UserConfig, UserConfigPatch, WipLimit };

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

async function getJson<T>(path: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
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

/** Varredura atual da raiz, feita pelo servidor no momento do pedido. */
export function fetchProjects(): Promise<Scan> {
  return getJson<Scan>('/api/projects');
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
export function approvePhase(name: string, plan: string, phase: string): Promise<{ refs: string[]; hash: string }> {
  return postJson(`${planPath(name, plan)}/phases/${encodeURIComponent(phase)}/approve`, {});
}

/** Rejeita a fase entregue: o motivo vai para o topo da nota de retomada e a fase volta a ficar ativa. */
export function rejectPhase(name: string, plan: string, phase: string, motivo: string): Promise<{ ref: string; note: string }> {
  return postJson(`${planPath(name, plan)}/phases/${encodeURIComponent(phase)}/reject`, { motivo });
}

/** Grava meta e prioridade no frontmatter; `null` remove o campo. Não commita. */
export function saveMeta(name: string, plan: string, meta: { priority: string | null; target: string | null }): Promise<{ changed: boolean }> {
  return postJson(`${planPath(name, plan)}/meta`, meta);
}

/** Commita só o arquivo do plano, com `docs: meta do plano <id>`. */
export function commitMeta(name: string, plan: string): Promise<{ hash: string }> {
  return postJson(`${planPath(name, plan)}/meta/commit`, {});
}
