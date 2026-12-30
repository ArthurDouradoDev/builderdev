import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { ModelPrice } from './stats/costs';

export const THEME_MODES = ['light', 'dark', 'auto'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const EDITORS = ['code', 'cursor', 'zed'] as const;
export type EditorKind = (typeof EDITORS)[number];

export const TERMINALS = ['wt', 'powershell'] as const;
export type TerminalKind = (typeof TERMINALS)[number];

export interface WipLimit {
  foco: number;
  ativo: number;
}

/** Quanto do histórico de eventos o diário do harness mantém. Vale o que vencer primeiro. */
export interface JournalRetention {
  maxEvents: number;
  maxDays: number;
}

/** Limites de simultaneidade da fila de execução do harness (distinto do WIP de projetos da Torre). */
export interface ExecutionLimits {
  host: number;
  project: number;
  provider: number;
}

export const DEFAULT_EXECUTION_LIMITS: Readonly<ExecutionLimits> = { host: 4, project: 2, provider: 2 };

export const DEFAULT_JOURNAL_RETENTION: Readonly<JournalRetention> = { maxEvents: 10_000, maxDays: 90 };

export interface UserConfig {
  rootDir: string;
  onboardingDone: boolean;
  theme: ThemeMode;
  railCollapsed: boolean;
  wipLimit: WipLimit;
  editor: EditorKind;
  terminal: TerminalKind;
  openAtLogin: boolean;
  pricing: Record<string, ModelPrice>;
  journalRetention: JournalRetention;
  executionLimits: ExecutionLimits;
  worktreeRoot: string | null;
}

export type UserConfigPatch = Partial<Omit<UserConfig, 'wipLimit' | 'journalRetention' | 'executionLimits'>> & {
  wipLimit?: Partial<WipLimit>;
  journalRetention?: Partial<JournalRetention>;
  executionLimits?: Partial<ExecutionLimits>;
};

export const DEFAULT_WIP_LIMIT: Readonly<WipLimit> = { foco: 2, ativo: 3 };

/** Pasta padrão onde ficam os projetos do usuário. */
export function defaultRootDir(): string {
  return join(homedir(), 'Desktop', 'Projetos');
}

/** Valores padrão da configuração global do usuário. */
export function defaultUserConfig(): UserConfig {
  return {
    rootDir: defaultRootDir(),
    onboardingDone: false,
    theme: 'auto',
    railCollapsed: false,
    wipLimit: { ...DEFAULT_WIP_LIMIT },
    editor: 'code',
    terminal: 'wt',
    openAtLogin: false,
    pricing: {},
    journalRetention: { ...DEFAULT_JOURNAL_RETENTION },
    executionLimits: { ...DEFAULT_EXECUTION_LIMITS },
    worktreeRoot: null,
  };
}

/** Raiz autorizada pelo host para criação de worktrees gerenciadas. */
export function resolveWorktreeRoot(
  config?: Pick<UserConfig, 'worktreeRoot'>,
  configDir?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const custom = config?.worktreeRoot?.trim();
  if (custom) return resolve(custom);
  return join(resolveConfigDir(configDir, env), 'worktrees');
}

/**
 * Pasta onde fica `config.json`: `BUILDERDEV_CONFIG_DIR` se definido, senão `configDir` da aplicação
 * (no Electron, `app.getPath('userData')`), senão `~/.builderdev`.
 */
export function resolveConfigDir(configDir?: string, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.BUILDERDEV_CONFIG_DIR?.trim();
  if (override) return resolve(override);
  const explicit = configDir?.trim();
  if (explicit) return resolve(explicit);
  return join(homedir(), '.builderdev');
}

/** Caminho completo do `config.json` do usuário. */
export function userConfigPath(configDir?: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(resolveConfigDir(configDir, env), 'config.json');
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

function isValidWipValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

function isBoundedInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/** Normaliza um objeto arbitrário para `UserConfig`, aplicando fallback seguro por campo. */
export function normalizeUserConfig(raw: unknown): UserConfig {
  const config = defaultUserConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return config;
  const data = raw as Record<string, unknown>;

  if (typeof data.rootDir === 'string' && data.rootDir.trim()) config.rootDir = data.rootDir.trim();
  if (typeof data.onboardingDone === 'boolean') config.onboardingDone = data.onboardingDone;
  if (isOneOf(data.theme, THEME_MODES)) config.theme = data.theme;
  if (typeof data.railCollapsed === 'boolean') config.railCollapsed = data.railCollapsed;
  if (isOneOf(data.editor, EDITORS)) config.editor = data.editor;
  if (isOneOf(data.terminal, TERMINALS)) config.terminal = data.terminal;
  if (typeof data.openAtLogin === 'boolean') config.openAtLogin = data.openAtLogin;
  if (data.pricing && typeof data.pricing === 'object' && !Array.isArray(data.pricing)) {
    for (const [model, value] of Object.entries(data.pricing)) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
      const price = value as Record<string, unknown>;
      if (['input', 'output', 'cacheRead', 'cacheCreation'].every((key) => typeof price[key] === 'number' && Number.isFinite(price[key]) && (price[key] as number) >= 0)) {
        config.pricing[model] = { input: price.input as number, output: price.output as number, cacheRead: price.cacheRead as number, cacheCreation: price.cacheCreation as number };
      }
    }
  }

  if (data.journalRetention && typeof data.journalRetention === 'object' && !Array.isArray(data.journalRetention)) {
    const retention = data.journalRetention as Record<string, unknown>;
    if (isBoundedInteger(retention.maxEvents, 500, 1_000_000)) config.journalRetention.maxEvents = retention.maxEvents;
    if (isBoundedInteger(retention.maxDays, 1, 3650)) config.journalRetention.maxDays = retention.maxDays;
  }

  if (data.wipLimit && typeof data.wipLimit === 'object' && !Array.isArray(data.wipLimit)) {
    const wip = data.wipLimit as Record<string, unknown>;
    if (isValidWipValue(wip.foco)) config.wipLimit.foco = wip.foco;
    if (isValidWipValue(wip.ativo)) config.wipLimit.ativo = wip.ativo;
  }
  if (data.executionLimits && typeof data.executionLimits === 'object' && !Array.isArray(data.executionLimits)) {
    const limits = data.executionLimits as Record<string, unknown>;
    if (isBoundedInteger(limits.host, 1, 32)) config.executionLimits.host = limits.host;
    if (isBoundedInteger(limits.project, 1, 16)) config.executionLimits.project = limits.project;
    if (isBoundedInteger(limits.provider, 1, 16)) config.executionLimits.provider = limits.provider;
  }
  if (typeof data.worktreeRoot === 'string') {
    const trimmed = data.worktreeRoot.trim();
    if (trimmed && !trimmed.includes('\0')) config.worktreeRoot = trimmed;
  }
  return config;
}

/** Lê `config.json` com validação por campo; arquivo ausente ou quebrado cai nos padrões. */
export function readUserConfig(configDir?: string, env: NodeJS.ProcessEnv = process.env): UserConfig {
  const file = userConfigPath(configDir, env);
  if (!existsSync(file)) return defaultUserConfig();
  try {
    const raw = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return normalizeUserConfig(JSON.parse(raw) as unknown);
  } catch {
    return defaultUserConfig();
  }
}

/** Grava `config.json` atomicamente (arquivo temporário na mesma pasta + rename). */
export function writeUserConfig(config: UserConfig, configDir?: string, env: NodeJS.ProcessEnv = process.env): UserConfig {
  const normalized = normalizeUserConfig(config);
  const dir = resolveConfigDir(configDir, env);
  const file = join(dir, 'config.json');
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.config-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return normalized;
}

/** Aplica alterações parciais sobre a configuração atual e grava atomicamente. */
export function updateUserConfig(patch: UserConfigPatch, configDir?: string, env: NodeJS.ProcessEnv = process.env): UserConfig {
  const current = readUserConfig(configDir, env);
  const merged: UserConfig = {
    ...current,
    ...patch,
    wipLimit: {
      ...current.wipLimit,
      ...(patch.wipLimit ?? {}),
    },
    journalRetention: {
      ...current.journalRetention,
      ...(patch.journalRetention ?? {}),
    },
    executionLimits: {
      ...current.executionLimits,
      ...(patch.executionLimits ?? {}),
    },
  };
  return writeUserConfig(merged, configDir, env);
}
