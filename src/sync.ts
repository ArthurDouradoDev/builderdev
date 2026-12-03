import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { HOOK_NAMES, hookStatus, installHook, type HookName } from './git/hooks-install';
import { ensureIgnored, missingIgnoreRules, pluginTemplatesDir } from './init';
import { ProjectError } from './plan/find';
import type { ProjectPriority } from './project-meta';

/** Versão do plugin e hashes do que ele entregou ao projeto. Versionado: as cópias também são. */
export const SYNC_FILE = '.dev/builderdev.json';
export const TEMPLATE_FILE = '.dev/templates/plan.md';
export const CLAUDE_FILE = '.dev/CLAUDE.md';
/** Seções do `.dev/CLAUDE.md` que vêm do template do plugin; `Comandos` e `Contexto do projeto` são do projeto. */
export const MANAGED_SECTIONS = ['Como trabalhar', 'Memória do projeto', 'Fluxo de fases', 'Ao compactar'];

export interface SyncRecord {
  /** Versão do plugin da última sincronização completa; `null` enquanto houver conflito por resolver. */
  version: string | null;
  synced: string;
  /**
   * Desde quando (AAAA-MM-DD) as fases precisam de aprovação humana para ficar concluídas. Fase entregue antes dessa data
   * conta como concluída; sem o campo, toda fase entregue conta como concluída, como antes de a aprovação existir.
   */
  approval_since?: string;
  /** Metadados de portfólio do projeto preservados pelo sync. */
  projectPriority?: ProjectPriority;
  goal?: string | null;
  apetite?: number | null;
  startedAt?: string | null;
  /** Hash do que o plugin entregou para cada item, não do que está no disco. */
  managed: Record<string, string>;
  /** Campos extras do JSON preservados ao reescrever `.dev/builderdev.json`. */
  [key: string]: unknown;
}

const SYNC_CORE_KEYS = new Set(['version', 'synced', 'approval_since', 'managed']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function extraRecordFields(data: Record<string, unknown>): Record<string, unknown> {
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (SYNC_CORE_KEYS.has(key) || FORBIDDEN_KEYS.has(key) || value === undefined) continue;
    extra[key] = value;
  }
  return extra;
}

export interface Plugin {
  templatesDir: string;
  version: string;
}

/** Plugin instalado: a pasta `templates/` e o `version` do `.claude-plugin/plugin.json` ao lado dela. */
export function currentPlugin(templatesDir = pluginTemplatesDir()): Plugin {
  return { templatesDir, version: pluginVersion(templatesDir) };
}

/** Sem `plugin.json` legível (rodando de um checkout sem o manifesto), vale a versão do `package.json` embutido. */
function pluginVersion(templatesDir: string): string {
  try {
    const manifest = JSON.parse(readFileSync(join(templatesDir, '..', '.claude-plugin', 'plugin.json'), 'utf8')) as { version?: unknown };
    if (typeof manifest.version === 'string' && manifest.version.trim()) return manifest.version.trim();
  } catch {
    // manifesto ausente ou inválido
  }
  return pkg.version;
}

/** Registro do projeto, ou `null` sem o arquivo ou com JSON inválido. */
export function readSyncRecord(root: string): SyncRecord | null {
  const file = join(root, SYNC_FILE);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const data = raw as Partial<SyncRecord>;
    const managed: Record<string, string> = {};
    if (data.managed && typeof data.managed === 'object' && !Array.isArray(data.managed)) {
      for (const [key, hash] of Object.entries(data.managed)) if (typeof hash === 'string') managed[key] = hash;
    }
    const since = typeof data.approval_since === 'string' && ISO_DAY.test(data.approval_since) ? data.approval_since : undefined;
    const extra = extraRecordFields(raw as Record<string, unknown>);
    return {
      version: typeof data.version === 'string' ? data.version : null,
      synced: typeof data.synced === 'string' ? data.synced : '',
      ...(since ? { approval_since: since } : {}),
      ...extra,
      managed,
    };
  } catch {
    return null;
  }
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `approval_since` do projeto (AAAA-MM-DD), ou `null` sem o campo: aí nenhuma fase espera aprovação. */
export function readApprovalSince(root: string): string | null {
  return readSyncRecord(root)?.approval_since ?? null;
}

/** Prefixo no `managed` de um item que o projeto retirou de propósito (`--keep` com o item ausente). */
const REMOVED = 'removido:';

export type SyncState ='atual' | 'desatualizado' | 'editado' | 'conflito' | 'ausente';

export interface SyncItem {
  /** `.dev/templates/plan.md`, `.dev/CLAUDE.md#<seção>`, `.gitignore` ou o nome de um git hook. */
  key: string;
  kind: 'arquivo' | 'secao' | 'gitignore' | 'hook';
  state: SyncState;
  /** Só para arquivo e seção. `recorded` é `null` sem registro anterior; `disk`, quando o item não existe. */
  hashes?: { plugin: string; recorded: string | null; disk: string | null };
  /** `.gitignore`: as regras que faltam. */
  missing?: string[];
}

export interface SyncCheck {
  pluginVersion: string;
  /** `null` sem registro ou com conflito pendente da última sincronização. */
  projectVersion: string | null;
  hasRecord: boolean;
  synced: string | null;
  /** Sem `.dev/CLAUDE.md`, as seções não entram: quem monta o arquivo é o `/setup`. */
  claudeMd: boolean;
  items: SyncItem[];
}

/** Item que o `builderdev sync` não resolve sozinho: conflito ou seção que falta no `.dev/CLAUDE.md`. */
export function isPending(item: SyncItem): boolean {
  return item.state === 'conflito' || (item.kind === 'secao' && item.state === 'ausente');
}

/**
 * Compara o projeto com o plugin, sem escrever nada. Fora de um repositório git, o hook fica de fora.
 * `managed` substitui o registro gravado, para avaliar um registro antes de gravá-lo.
 */
export function checkSync(root: string, plugin = currentPlugin(), managed?: Record<string, string>): SyncCheck {
  const record = readSyncRecord(root);
  const recorded = managed ?? record?.managed ?? {};
  const items: SyncItem[] = managedSources(root, plugin).map(({ key, kind, pluginText, diskText }) => {
    const hashes = { plugin: hashText(pluginText), recorded: recorded[key] ?? null, disk: diskText === null ? null : hashText(diskText) };
    return { key, kind, state: stateOf(hashes), hashes };
  });

  const missing = missingIgnoreRules(root);
  items.push({ key: '.gitignore', kind: 'gitignore', state: missing.length ? 'ausente' : 'atual', ...(missing.length ? { missing } : {}) });
  try {
    for (const name of HOOK_NAMES) items.push({ key: name, kind: 'hook', state: hookStatus(root, name) });
  } catch {
    // sem git: não há hook a conferir
  }

  return {
    pluginVersion: plugin.version,
    projectVersion: record?.version ?? null,
    hasRecord: record !== null,
    synced: record?.synced || null,
    claudeMd: existsSync(join(root, CLAUDE_FILE)),
    items,
  };
}

/**
 * Três hashes decidem: igual ao plugin está atual; igual ao registrado (e o plugin mudou) está desatualizado;
 * só o projeto mudou, editado; os dois mudaram, conflito. Sem registro, qualquer diferença é conflito.
 */
function stateOf({ plugin, recorded, disk }: { plugin: string; recorded: string | null; disk: string | null }): SyncState {
  // Ausente com a marca do `--keep`: o projeto tirou o item de propósito, nesta versão do plugin.
  if (disk === null) return recorded === `${REMOVED}${plugin}` ? 'editado' : 'ausente';
  if (disk === plugin) return 'atual';
  if (recorded === null) return 'conflito';
  if (disk === recorded) return 'desatualizado';
  if (plugin === recorded) return 'editado';
  return 'conflito';
}

export interface SyncResult {
  /** Uma linha por mudança feita. */
  actions: string[];
  /** Estado depois de aplicar. */
  check: SyncCheck;
}

export interface SyncOptions {
  /**
   * Itens pendentes cuja versão do projeto fica como está, ou `'all'` para todos. Passam a contar como `editado`:
   * o hash do plugin é registrado, e o item só volta a pedir atenção quando o plugin mudar de novo.
   */
  keep?: string[] | 'all';
  now?: Date;
}

/**
 * Aplica o que é seguro: substitui o desatualizado, cria o arquivo ausente e reinstala `.gitignore` e hook.
 * Editado e conflito ficam como estão, a menos que estejam em `keep`. A versão só é registrada quando não sobra nada pendente.
 */
export function applySync(root: string, plugin = currentPlugin(), { keep = [], now = new Date() }: SyncOptions = {}): SyncResult {
  const before = checkSync(root, plugin);
  const record = readSyncRecord(root);
  const managed: Record<string, string> = { ...record?.managed };
  const actions: string[] = [];
  const sources = new Map(managedSources(root, plugin).map((s) => [s.key, s]));

  if (keep !== 'all') {
    const unknown = keep.filter((key) => !before.items.some((i) => i.key === key && isPending(i)));
    if (unknown.length) {
      const pending = before.items.filter(isPending).map((i) => i.key);
      throw new ProjectError(`--keep só vale para itens pendentes: ${unknown.join(', ')} (pendentes: ${pending.join(', ') || 'nenhum'})`);
    }
  }

  for (const item of before.items) {
    if (isPending(item) && (keep === 'all' || keep.includes(item.key))) {
      const { plugin: hash, disk } = item.hashes!;
      managed[item.key] = disk === null ? `${REMOVED}${hash}` : hash;
      actions.push(`${column('mantido')}${item.key} (${disk === null ? 'fora do projeto' : 'versão do projeto'})`);
      continue;
    }
    if (item.kind === 'gitignore') {
      const action = item.state === 'atual' ? null : ensureIgnored(root);
      if (action) actions.push(action);
      continue;
    }
    if (item.kind === 'hook') {
      if (item.state !== 'atual') actions.push(`${column(installHook(root, item.key as HookName).action)}git hook ${item.key}`);
      continue;
    }

    const source = sources.get(item.key)!;
    const pluginHash = item.hashes!.plugin;
    if (item.state === 'desatualizado' || (item.state === 'ausente' && item.kind === 'arquivo')) {
      writeManaged(root, source);
      actions.push(`${column(item.state === 'ausente' ? 'criado' : 'substituído')}${item.key}`);
      managed[item.key] = pluginHash;
    } else if (item.state === 'atual') {
      managed[item.key] = pluginHash;
    }
    // Editado já tem o registro certo; conflito e seção ausente mantêm o anterior.
  }

  // Pendência medida com o registro novo, antes de gravá-lo.
  const after = checkSync(root, plugin, managed);
  const version = after.items.some(isPending) ? (record?.version ?? null) : plugin.version;
  const sorted = sortKeys(managed);
  // Projeto que ainda não exige aprovação passa a exigir a partir de hoje: o que já foi entregue continua concluído.
  const approvalSince = record?.approval_since ?? localDate(now);
  // `synced` só muda quando algo muda: rodar de novo sem novidade não toca no arquivo versionado.
  const changed = !record || record.version !== version || JSON.stringify(sortKeys(record.managed)) !== JSON.stringify(sorted);
  if (changed || !record.approval_since) {
    const preserved = record ? extraRecordFields(record) : {};
    writeRecord(root, {
      ...preserved,
      version,
      synced: changed ? localDate(now) : record.synced,
      approval_since: approvalSince,
      managed: sorted,
    });
    if (changed) actions.push(`${column(record ? 'atualizado' : 'criado')}${SYNC_FILE} (${version ?? 'versão pendente'})`);
    if (!record?.approval_since) {
      const day = approvalSince.split('-').reverse().join('/');
      actions.push(`${column('aprovação')}fases entregues a partir de ${day} só ficam concluídas com builderdev approve (approval_since)`);
    }
  }

  return { actions, check: checkSync(root, plugin) };
}

/**
 * Registro do `init`: hash dos itens que já estão iguais ao plugin (o template recém-copiado).
 * Não sobrescreve um registro existente. Devolve se criou o arquivo.
 */
export function recordInitial(root: string, plugin = currentPlugin(), now = new Date()): boolean {
  if (existsSync(join(root, SYNC_FILE))) return false;
  const check = checkSync(root, plugin);
  const managed: Record<string, string> = {};
  for (const item of check.items) if (item.hashes && item.state === 'atual') managed[item.key] = item.hashes.plugin;
  const version = check.items.some(isPending) ? null : plugin.version;
  writeRecord(root, { version, synced: localDate(now), approval_since: localDate(now), managed });
  return true;
}

/** AAAA-MM-DD no fuso da máquina: a data que quem sincronizou vê no calendário. */
function localDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Ação na coluna de 12 caracteres das saídas do CLI, com pelo menos um espaço depois ("acrescentado" ocupa os 12). */
function column(action: string): string {
  return action.length < 12 ? action.padEnd(12) : `${action} `;
}

function writeRecord(root: string, record: SyncRecord): void {
  const file = join(root, SYNC_FILE);
  mkdirSync(dirname(file), { recursive: true });
  // Ordem fixa das chaves, com `managed` no fim, para o diff do arquivo versionado ficar pequeno.
  const { version, synced, approval_since, managed } = record;
  const extra = extraRecordFields(record);
  writeFileSync(
    file,
    `${JSON.stringify({ version, synced, ...(approval_since ? { approval_since } : {}), ...extra, managed }, null, 2)}\n`,
  );
}

function sortKeys(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
}

interface ManagedSource {
  key: string;
  kind: 'arquivo' | 'secao';
  pluginText: string;
  /** `null` quando o arquivo ou a seção não existe no projeto. */
  diskText: string | null;
}

/** O template do plano inteiro e, se o projeto tem `.dev/CLAUDE.md`, as seções de `MANAGED_SECTIONS`. */
function managedSources(root: string, plugin: Plugin): ManagedSource[] {
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : null);
  const sources: ManagedSource[] = [
    { key: TEMPLATE_FILE, kind: 'arquivo', pluginText: readFileSync(join(plugin.templatesDir, 'plan.md'), 'utf8'), diskText: read(join(root, TEMPLATE_FILE)) },
  ];

  const claude = read(join(root, CLAUDE_FILE));
  if (claude === null) return sources;
  const pluginClaude = readFileSync(join(plugin.templatesDir, 'CLAUDE.md'), 'utf8');
  for (const title of MANAGED_SECTIONS) {
    const pluginText = sectionText(pluginClaude, title);
    if (pluginText === null) continue; // o template do plugin deixou de ter a seção
    sources.push({ key: `${CLAUDE_FILE}#${title}`, kind: 'secao', pluginText, diskText: sectionText(claude, title) });
  }
  return sources;
}

/** Grava a versão do plugin: o arquivo inteiro, ou só a seção, mantendo o fim de linha do `.dev/CLAUDE.md`. */
function writeManaged(root: string, source: ManagedSource): void {
  if (source.kind === 'arquivo') {
    const file = join(root, source.key);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, source.pluginText);
    return;
  }
  const file = join(root, CLAUDE_FILE);
  const text = readFileSync(file, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const range = findSections(lines).get(source.key.slice(CLAUDE_FILE.length + 1))!;
  lines.splice(range.start, range.end - range.start, ...source.pluginText.split('\n'));
  writeFileSync(file, lines.join(eol));
}

/** Texto da seção `## <title>`, do título até a última linha não vazia antes do próximo `#` ou `##`, com LF. */
export function sectionText(markdown: string, title: string): string | null {
  const lines = markdown.split(/\r?\n/);
  const range = findSections(lines).get(title);
  return range ? lines.slice(range.start, range.end).join('\n') : null;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,2})[ \t]+(.*?)[ \t]*$/;

/** Intervalo de linhas (fim exclusivo) de cada seção `##`, pelo título. Títulos em blocos de código não contam. */
function findSections(lines: string[]): Map<string, { start: number; end: number }> {
  const sections = new Map<string, { start: number; end: number }>();
  let open: { title: string; start: number } | null = null;
  let fence = false;
  const close = (at: number) => {
    if (!open) return;
    let end = at;
    while (end > open.start + 1 && (lines[end - 1] ?? '').trim() === '') end--;
    if (!sections.has(open.title)) sections.set(open.title, { start: open.start, end });
    open = null;
  };
  lines.forEach((line, i) => {
    if (FENCE.test(line)) fence = !fence;
    if (fence) return;
    const m = HEADING.exec(line);
    if (!m) return;
    close(i);
    if (m[1] === '##') open = { title: (m[2] ?? '').trim(), start: i };
  });
  close(lines.length);
  return sections;
}

/** Hash do texto sem diferença de CRLF/LF, de espaço no fim das linhas e de linhas vazias no fim. */
export function hashText(text: string): string {
  const normalized = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n+$/, '');
  return `sha256:${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`;
}

/** Tabela do `builderdev sync --check`, no formato do `builderdev status`. */
export function formatCheck(check: SyncCheck): string {
  const from = check.hasRecord ? (check.projectVersion ?? 'versão pendente') : 'sem registro';
  const header =
    check.projectVersion === check.pluginVersion
      ? `builderdev ${check.pluginVersion}`
      : `builderdev ${from} → ${check.pluginVersion}`;
  const synced = check.synced ? ` (sincronizado em ${check.synced.split('-').reverse().join('/')})` : '';

  const rows = check.items.map((item) => [labelOf(item), item.state, noteOf(item, check.hasRecord)]);
  if (!check.claudeMd) rows.push([CLAUDE_FILE, 'ausente', 'o /builderdev:setup monta']);
  const keyWidth = Math.max(...rows.map((r) => r[0]!.length));
  const stateWidth = Math.max(...rows.map((r) => r[1]!.length));
  const lines = rows.map(([key, state, note]) => `  ${key!.padEnd(keyWidth)}  ${note ? `${state!.padEnd(stateWidth)}  ${note}` : state}`);

  const automatic = check.items.filter((i) => i.state !== 'atual' && i.state !== 'editado' && !isPending(i)).length;
  const pending = check.items.filter(isPending).length;
  const summary = automatic || pending
    ? [automatic ? `${automatic} para o builderdev sync` : '', pending ? `${pending} para resolver no /builderdev:sync` : ''].filter(Boolean).join(', ')
    : 'tudo em dia';
  return [`${header}${synced}`, ...lines, summary].join('\n');
}

function labelOf(item: SyncItem): string {
  return item.kind === 'hook' ? `git hook ${item.key}` : item.key;
}

function noteOf(item: SyncItem, hasRecord: boolean): string {
  switch (item.state) {
    case 'atual':
      return '';
    case 'editado':
      return item.hashes?.disk === null ? 'retirado do projeto de propósito' : 'mantido: a edição é do projeto';
    case 'desatualizado':
      return item.kind === 'hook' ? 'o sync atualiza o bloco' : 'o sync substitui';
    case 'conflito':
      return hasRecord ? 'editado aqui e no plugin: /builderdev:sync' : 'difere do plugin, sem registro anterior: /builderdev:sync';
    case 'ausente':
      if (item.kind === 'gitignore') return `faltam ${item.missing!.join(', ')}`;
      if (item.kind === 'hook') return 'o sync instala';
      if (item.kind === 'secao') return 'falta no projeto: /builderdev:sync';
      return 'o sync cria';
  }
}
