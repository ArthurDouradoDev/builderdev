import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { METRICS_FILE } from '../hooks/common';
import { resolveConfigDir } from '../user-config';

/** Ferramentas que contam como a primeira edição da sessão. `MultiEdit` existiu em versões antigas do Claude Code. */
export const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
/** Queda de contexto entre turnos seguidos acima desta fração conta como compactação estimada. */
export const COMPACT_DROP = 0.5;

export interface SessionStats {
  /** Nome do arquivo sem `.jsonl`; é o `sessionId` do Claude Code. */
  id: string;
  file: string;
  /** Primeiro e último `timestamp` (ISO) dos registros da sessão principal. */
  start: string;
  end: string;
  durationMs: number;
  /** `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` da primeira resposta. */
  openingTokens: number;
  /** `tool_use` antes da primeira edição; `null` quando a sessão não editou nada. */
  toolCallsBeforeEdit: number | null;
  toolCalls: number;
  compactions: number;
  /** Verdadeiro quando a contagem veio da queda de contexto, não do hook `PostCompact`. */
  compactionsEstimated: boolean;
  /** Totais por modelo, com uma contagem por mensagem da API. */
  usageByModel: Record<string, TokenUsage>;
  usageGapsByModel: Record<string, Array<keyof TokenUsage>>;
  cacheOneHourByModel: Record<string, number>;
  recentEvents: Array<{ timestamp: string; kind: 'user' | 'assistant' | 'tool'; text: string }>;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
}

interface TranscriptRecord {
  type?: string;
  isSidechain?: boolean;
  isApiErrorMessage?: boolean;
  timestamp?: string;
  cwd?: string;
  uuid?: string;
  requestId?: string;
  message?: {
    id?: string;
    model?: string;
    content?: unknown;
    usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; cache_creation?: { ephemeral_1h_input_tokens?: number } };
  };
}

/** Pasta onde o Claude Code grava os históricos: `~/.claude/projects`, ou `$CLAUDE_CONFIG_DIR/projects`. */
export function defaultProjectsDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects');
}

/**
 * Nome da pasta de históricos de um projeto: o caminho absoluto com `:`, `\` e `/` trocados por `-`
 * (`C:\Users\x\MDT` → `C--Users-x-MDT`). O Claude Code troca também os demais caracteres fora de `[A-Za-z0-9]`.
 */
export function projectSlug(projectPath: string): string {
  return projectPath.replace(/[^A-Za-z0-9]/g, '-');
}

/**
 * Pastas de históricos do projeto. Primeiro pelo slug, sem diferenciar caixa: a letra do drive aparece
 * como `C--` ou `c--` conforme a sessão foi aberta. Sem nenhuma, procura pastas cujos registros têm `cwd` igual ao projeto.
 */
export function findTranscriptDirs(projectPath: string, projectsDir = defaultProjectsDir()): string[] {
  if (!existsSync(projectsDir)) return [];
  const dirs = readdirSync(projectsDir)
    .filter((name) => statSync(join(projectsDir, name)).isDirectory())
    .sort();
  const slug = projectSlug(resolve(projectPath)).toLowerCase();
  const bySlug = dirs.filter((name) => name.toLowerCase() === slug);
  if (bySlug.length) return bySlug.map((name) => join(projectsDir, name));

  const target = samePath(resolve(projectPath));
  return dirs
    .map((name) => join(projectsDir, name))
    .filter((dir) => sessionFiles(dir).some((file) => {
      const cwd = firstCwd(file);
      return cwd !== null && samePath(cwd) === target;
    }));
}

/** Arquivos `.jsonl` de sessão da pasta, em ordem de nome. Subpastas (resultados de ferramentas, subagentes) ficam de fora. */
export function sessionFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .sort()
    .map((f) => join(dir, f));
}

/** O que sai do `.jsonl` sozinho; as compactações medidas vêm do `metrics.jsonl` do projeto. */
export type SessionReading = Omit<SessionStats, 'compactions' | 'compactionsEstimated'> & { estimatedCompactions: number };

const sessionCache = new Map<string, { signature: string; value: SessionReading | null }>();
const cwdCache = new Map<string, { signature: string; value: string | null }>();
let diskCacheLoaded = false;
let diskCachePath = '';
let diskCacheDirty = false;
let diskSaveTimer: NodeJS.Timeout | null = null;

function resolveTranscriptCachePath(): string | null {
  try {
    return join(resolveConfigDir(), 'transcripts-cache-v1.json');
  } catch {
    return null;
  }
}

function ensureDiskCacheLoaded(): void {
  const path = resolveTranscriptCachePath();
  if (!path) return;
  if (diskCacheLoaded && diskCachePath === path) return;
  diskCacheLoaded = true;
  diskCachePath = path;
  try {
    if (!existsSync(path)) return;
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, { signature?: unknown; value?: unknown }>;
    if (!raw || typeof raw !== 'object') return;
    for (const [file, entry] of Object.entries(raw)) {
      if (entry && typeof entry.signature === 'string' && !sessionCache.has(file)) {
        sessionCache.set(file, { signature: entry.signature, value: (entry.value ?? null) as SessionReading | null });
      }
    }
  } catch {
    // Cache em disco ausente ou corrompido: segue normalmente com cache em memória.
  }
}

function scheduleDiskCacheSave(): void {
  const path = resolveTranscriptCachePath();
  if (!path) return;
  diskCacheDirty = true;
  if (diskSaveTimer) return;
  diskSaveTimer = setTimeout(() => {
    diskSaveTimer = null;
    if (!diskCacheDirty) return;
    diskCacheDirty = false;
    try {
      mkdirSync(dirname(path), { recursive: true });
      const obj: Record<string, { signature: string; value: SessionReading | null }> = {};
      for (const [file, entry] of sessionCache.entries()) obj[file] = entry;
      writeFileSync(path, JSON.stringify(obj), 'utf8');
    } catch {
      // Falha ao gravar cache opcional não afeta a leitura.
    }
  }, 500);
  diskSaveTimer.unref();
}

function fileSignature(file: string): string {
  const stat = statSync(file);
  return `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
}

/**
 * Métricas de uma sessão a partir do seu `.jsonl`, ignorando registros de subagente (`isSidechain`)
 * e as respostas sintéticas de erro da API. `null` quando a sessão não tem nenhuma resposta do modelo.
 */
export function readSession(file: string): SessionReading | null {
  ensureDiskCacheLoaded();
  const signature = fileSignature(file);
  const cached = sessionCache.get(file);
  if (cached?.signature === signature) return structuredClone(cached.value);
  const value = parseSession(file);
  if (sessionCache.size >= 2048) sessionCache.delete(sessionCache.keys().next().value!);
  sessionCache.set(file, { signature, value });
  scheduleDiskCacheSave();
  return structuredClone(value);
}

/**
 * `openingTokens` da sessão mais recente do projeto, sem ler nem parsear todo o histórico.
 * Usa cache se a sessão já foi lida; caso contrário lê apenas o início do `.jsonl` mais recente.
 */
export function latestOpeningTokens(projectRoot: string, projectsDir = defaultProjectsDir()): number | null {
  ensureDiskCacheLoaded();
  const dirs = findTranscriptDirs(projectRoot, projectsDir);
  const files = dirs.flatMap(sessionFiles);
  if (!files.length) return null;
  const withMtime = files
    .map((file) => {
      try { return { file, mtimeMs: statSync(file).mtimeMs }; }
      catch { return null; }
    })
    .filter((x): x is { file: string; mtimeMs: number } => x !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const { file } of withMtime) {
    try {
      const signature = fileSignature(file);
      const cached = sessionCache.get(file);
      if (cached?.signature === signature) {
        if (cached.value) return cached.value.openingTokens;
        continue;
      }
      const tokens = readFirstOpeningTokens(file);
      if (tokens !== null) return tokens;
    } catch {
      // Arquivo removido ou ilegível durante a leitura.
    }
  }
  return null;
}

function readFirstOpeningTokens(file: string): number | null {
  const fd = openSync(file, 'r');
  try {
    const chunk = Buffer.alloc(64 * 1024);
    let offset = 0;
    let carry = '';
    // Lê em blocos de 64 KB até encontrar a primeira resposta válida do modelo (até 512 KB).
    while (offset < 512 * 1024) {
      const bytes = readSync(fd, chunk, 0, chunk.length, offset);
      if (bytes <= 0) break;
      offset += bytes;
      const text = carry + chunk.toString('utf8', 0, bytes);
      const lines = text.split(/\r?\n/);
      carry = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const r = JSON.parse(line) as TranscriptRecord;
          if (!r || typeof r !== 'object' || r.isSidechain || r.type !== 'assistant' || r.isApiErrorMessage || !r.message || r.message.model === '<synthetic>') continue;
          const ctx = contextTokens(r.message.usage);
          if (ctx > 0) return ctx;
        } catch {
          // linha incompleta
        }
      }
    }
    if (carry.trim()) {
      try {
        const r = JSON.parse(carry) as TranscriptRecord;
        if (r && typeof r === 'object' && !r.isSidechain && r.type === 'assistant' && !r.isApiErrorMessage && r.message && r.message.model !== '<synthetic>') {
          const ctx = contextTokens(r.message.usage);
          if (ctx > 0) return ctx;
        }
      } catch {
        // linha incompleta
      }
    }
    return null;
  } finally {
    closeSync(fd);
  }
}

function parseSession(file: string): SessionReading | null {
  const records = parseJsonl(readFileSync(file, 'utf8')).filter((r) => !r.isSidechain);

  let start: string | null = null;
  let end: string | null = null;
  for (const r of records) {
    if (typeof r.timestamp !== 'string' || Number.isNaN(Date.parse(r.timestamp))) continue;
    if (start === null || r.timestamp < start) start = r.timestamp;
    if (end === null || r.timestamp > end) end = r.timestamp;
  }

  // Uma resposta da API vira vários registros (um por bloco de conteúdo), com o mesmo `message.id` e o `usage` repetido.
  const contexts: number[] = [];
  const seenMessages = new Set<string>();
  const seenTools = new Set<string>();
  const seenUsage = new Map<string, { model: string; usage: TokenUsage; fields: Set<keyof TokenUsage>; cacheOneHour: number }>();
  const usageByModel: Record<string, TokenUsage> = Object.create(null) as Record<string, TokenUsage>;
  const cacheOneHourByModel: Record<string, number> = Object.create(null) as Record<string, number>;
  const recentEvents: SessionStats['recentEvents'] = [];
  let toolCalls = 0;
  let toolCallsBeforeEdit: number | null = null;
  let recordIndex = 0;
  for (const r of records) {
    recordIndex++;
    if (!r.isApiErrorMessage && r.message?.model !== '<synthetic>' && typeof r.timestamp === 'string' && (r.type === 'user' || r.type === 'assistant')) {
      const content = r.message?.content;
      const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
      for (const block of blocks) {
        if (!block || typeof block !== 'object') continue;
        const item = block as { type?: unknown; text?: unknown; name?: unknown };
        const text = item.type === 'text' && typeof item.text === 'string' ? item.text : item.type === 'tool_use' && typeof item.name === 'string' ? item.name : '';
        if (text.trim()) recentEvents.push({ timestamp: r.timestamp, kind: item.type === 'tool_use' ? 'tool' : r.type, text: text.trim().slice(0, 2000) });
      }
    }
    if (r.type !== 'assistant' || r.isApiErrorMessage || !r.message || r.message.model === '<synthetic>') continue;
    const messageId = r.message.id ?? r.requestId ?? r.uuid ?? `#${contexts.length}`;
    if (r.message.usage) {
      const usageId = r.message.id ?? r.requestId ?? r.uuid ?? `record-${recordIndex}`;
      const previous = seenUsage.get(usageId);
      const model = previous?.model ?? r.message.model ?? 'desconhecido';
      const total = usageByModel[model] ??= { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
      const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
      const usage = previous?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 };
      const fields = previous?.fields ?? new Set<keyof TokenUsage>();
      for (const [field, value] of [['input', r.message.usage.input_tokens], ['output', r.message.usage.output_tokens], ['cacheRead', r.message.usage.cache_read_input_tokens], ['cacheCreation', r.message.usage.cache_creation_input_tokens]] as const) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) fields.add(field);
        const next = Math.max(usage[field], count(value));
        total[field] += next - usage[field]; usage[field] = next;
      }
      const cacheOneHour = Math.max(previous?.cacheOneHour ?? 0, count(r.message.usage.cache_creation?.ephemeral_1h_input_tokens));
      cacheOneHourByModel[model] = (cacheOneHourByModel[model] ?? 0) + cacheOneHour - (previous?.cacheOneHour ?? 0);
      seenUsage.set(usageId, { model, usage, fields, cacheOneHour });
    }
    if (!seenMessages.has(messageId)) {
      const context = contextTokens(r.message.usage);
      if (context > 0) {
        seenMessages.add(messageId);
        contexts.push(context);
      }
    }
    for (const block of Array.isArray(r.message.content) ? r.message.content : []) {
      const tool = block as { type?: string; id?: string; name?: string };
      if (tool?.type !== 'tool_use') continue;
      const key = tool.id ?? `${messageId}#${toolCalls}`;
      if (seenTools.has(key)) continue;
      seenTools.add(key);
      if (toolCallsBeforeEdit === null && EDIT_TOOLS.has(tool.name ?? '')) toolCallsBeforeEdit = toolCalls;
      toolCalls++;
    }
  }

  const openingTokens = contexts[0];
  if (openingTokens === undefined || start === null || end === null) return null;
  const usageGapsByModel: SessionStats['usageGapsByModel'] = Object.create(null) as SessionStats['usageGapsByModel'];
  for (const { model, fields } of seenUsage.values()) {
    const gaps = usageGapsByModel[model] ??= [];
    for (const field of ['input', 'output', 'cacheRead', 'cacheCreation'] as const) if (!fields.has(field) && !gaps.includes(field)) gaps.push(field);
  }
  return {
    id: basename(file, '.jsonl'),
    file,
    start,
    end,
    durationMs: Date.parse(end) - Date.parse(start),
    openingTokens,
    toolCallsBeforeEdit,
    toolCalls,
    estimatedCompactions: estimateCompactions(contexts),
    usageByModel,
    usageGapsByModel,
    cacheOneHourByModel,
    recentEvents: recentEvents.slice(-20),
  };
}

/** Compactações estimadas: quantas vezes o contexto caiu mais de `COMPACT_DROP` entre dois turnos seguidos. */
export function estimateCompactions(contexts: number[]): number {
  let count = 0;
  for (let i = 1; i < contexts.length; i++) {
    if (contexts[i]! < contexts[i - 1]! * (1 - COMPACT_DROP)) count++;
  }
  return count;
}

/**
 * Por sessão, as compactações registradas pelo hook `PostCompact`. Só entram as sessões que o hook
 * acompanhou (com algum registro em `metrics.jsonl`): nelas, zero compactações é uma medida, não uma ausência.
 */
export function readCompactionMetrics(projectRoot: string): Map<string, number> {
  const file = join(projectRoot, METRICS_FILE);
  const counts = new Map<string, number>();
  if (!existsSync(file)) return counts;
  for (const r of parseJsonl(readFileSync(file, 'utf8')) as Array<{ evento?: unknown; session_id?: unknown }>) {
    if (typeof r.session_id !== 'string' || !r.session_id) continue;
    counts.set(r.session_id, (counts.get(r.session_id) ?? 0) + (r.evento === 'compact' ? 1 : 0));
  }
  return counts;
}

export interface ProjectSessions {
  /** Pastas de históricos lidas. */
  dirs: string[];
  /** Sessões com pelo menos uma resposta do modelo, por início e depois por id. */
  sessions: SessionStats[];
  /** Arquivos de sessão sem nenhuma resposta do modelo (abertas e fechadas sem uso). */
  empty: number;
}

/** Todas as sessões do projeto, com as compactações do `metrics.jsonl` quando o hook acompanhou a sessão. */
export function projectSessions(projectRoot: string, projectsDir = defaultProjectsDir()): ProjectSessions {
  const dirs = findTranscriptDirs(projectRoot, projectsDir);
  const metrics = readCompactionMetrics(projectRoot);
  const byId = new Map<string, SessionStats>();
  let empty = 0;
  for (const file of dirs.flatMap(sessionFiles)) {
    const session = readSession(file);
    if (!session) {
      empty++;
      continue;
    }
    if (byId.has(session.id)) continue;
    const { estimatedCompactions, ...rest } = session;
    const measured = metrics.get(session.id);
    byId.set(session.id, {
      ...rest,
      compactions: measured ?? estimatedCompactions,
      compactionsEstimated: measured === undefined,
    });
  }
  const sessions = [...byId.values()].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.id < b.id ? -1 : 1));
  return { dirs, sessions, empty };
}

function contextTokens(usage: NonNullable<TranscriptRecord['message']>['usage']): number {
  if (!usage) return 0;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return n(usage.input_tokens) + n(usage.cache_read_input_tokens) + n(usage.cache_creation_input_tokens);
}

/** Registros de um JSONL; linhas vazias ou inválidas (arquivo cortado no meio de uma gravação) são puladas. */
function parseJsonl(text: string): TranscriptRecord[] {
  const out: TranscriptRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const data = JSON.parse(line) as unknown;
      if (data && typeof data === 'object' && !Array.isArray(data)) out.push(data as TranscriptRecord);
    } catch {
      // linha incompleta
    }
  }
  return out;
}

/** `cwd` do primeiro registro que o tem, lendo só o começo do arquivo. */
function firstCwd(file: string): string | null {
  const signature = fileSignature(file);
  const cached = cwdCache.get(file);
  if (cached?.signature === signature) return cached.value;
  const value = readFirstCwd(file);
  if (cwdCache.size >= 2048) cwdCache.delete(cwdCache.keys().next().value!);
  cwdCache.set(file, { signature, value });
  return value;
}

function readFirstCwd(file: string): string | null {
  const fd = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(64 * 1024);
    const bytes = readSync(fd, buffer, 0, buffer.length, 0);
    const record = parseJsonl(buffer.toString('utf8', 0, bytes)).find((r) => typeof r.cwd === 'string' && r.cwd);
    return record?.cwd ?? null;
  } finally {
    closeSync(fd);
  }
}

/** Caminho comparável: separador `/`, sem barra final e, no Windows, sem diferença de caixa. */
function samePath(path: string): string {
  const normal = path.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? normal.toLowerCase() : normal;
}
