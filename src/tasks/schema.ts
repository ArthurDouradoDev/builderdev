import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { LineCounter, isMap, isScalar, parseDocument, stringify } from 'yaml';
import { assertHuman } from '../plan/approve';
import { ProjectError } from '../plan/find';
import { planDate, type Problem } from '../plan/lint';

export const TASKS_DIR = '.dev/tasks';
export const TASK_INDEX_FILE = 'index.md';

export const TASK_STATUSES = [
  'ideia',
  'pronto',
  'em-andamento',
  'aguardando-validacao',
  'concluida',
  'descartada',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_OWNERS = ['humano', 'agente'] as const;
export type TaskOwner = (typeof TASK_OWNERS)[number];

export const TASK_LEVELS = ['alta', 'baixa'] as const;
export type TaskLevel = (typeof TASK_LEVELS)[number];

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const RESERVED_SLUGS = new Set(['index', 'batch']);

const KNOWN_FIELDS = new Set([
  'id',
  'title',
  'status',
  'owner',
  'urgency',
  'importance',
  'module',
  'tags',
  'skills',
  'plan',
  'created',
  'updated',
  'order',
  'rejectionReason',
]);

export interface TaskFrontmatter {
  id: string;
  title: string;
  status: TaskStatus;
  owner: TaskOwner;
  urgency: TaskLevel;
  importance: TaskLevel;
  module?: string | null;
  tags?: string[];
  skills?: string[];
  plan?: string | null;
  created: string;
  updated?: string;
  order?: number;
  rejectionReason?: string | null;
}

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  owner: TaskOwner;
  urgency: TaskLevel;
  importance: TaskLevel;
  module: string | null;
  tags: string[];
  skills: string[];
  plan: string | null;
  created: string;
  updated?: string;
  order?: number;
  rejectionReason?: string | null;
  body: string;
  path: string;
}

export type TaskSummary = Task;

export interface ParsedTask {
  path: string;
  slug: string;
  bom: string;
  eol: '\n' | '\r\n';
  yamlText: string;
  frontmatter: Record<string, unknown>;
  fieldLines: Record<string, number>;
  bodyStartLine: number;
  body: string;
  lines: string[];
}

export interface TaskMoveOptions {
  fromBoard?: boolean;
  fromReview?: boolean;
  motivo?: string;
  env?: NodeJS.ProcessEnv;
}

export class TaskParseError extends Error {
  constructor(message: string, readonly line: number) {
    super(message);
    this.name = 'TaskParseError';
  }
}

export class TaskConflictError extends ProjectError {
  constructor(message: string) {
    super(message);
    this.name = 'TaskConflictError';
  }
}

export class TaskValidationError extends ProjectError {
  constructor(message: string) {
    super(message);
    this.name = 'TaskValidationError';
  }
}

/** Caminho de tarefa (`.md` dentro de `tasks/`, exceto `index.md`). */
export function isTaskPath(filePath: string): boolean {
  const resolved = resolve(filePath);
  return filePath.endsWith('.md') && basename(resolved) !== TASK_INDEX_FILE && basename(dirname(resolved)) === 'tasks' && basename(dirname(dirname(resolved))) === '.dev';
}

/** Caminho do índice gerado `.dev/tasks/index.md`. */
export function isTaskIndexPath(filePath: string): boolean {
  const resolved = resolve(filePath);
  return basename(resolved) === TASK_INDEX_FILE && basename(dirname(resolved)) === 'tasks' && basename(dirname(dirname(resolved))) === '.dev';
}

/** Gera slug seguro a partir de um título livre. */
export function slugifyTitle(title: string): string {
  const clean = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  const base = clean || 'tarefa';
  return RESERVED_SLUGS.has(base) ? `${base}-tarefa` : base;
}

/** Valida o valor de `plan` quando não nulo: id sem barras, traversal ou espaços. */
export function isValidPlanRef(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed !== '' &&
    trimmed !== '.' &&
    trimmed !== '..' &&
    !/[/\\\0\s]/.test(trimmed) &&
    !trimmed.includes('..')
  );
}

/** Verifica se o valor é `AAAA-MM-DD` real ou timestamp ISO 8601 válido. */
export function isValidTaskUpdated(value: unknown): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (planDate(trimmed) !== null) return true;
  return ISO_TS_RE.test(trimmed) && planDate(trimmed.slice(0, 10)) !== null && !Number.isNaN(Date.parse(trimmed));
}

function normalizeUpdated(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

/** Faz o parse do arquivo `.dev/tasks/<slug>.md`, preservando EOL e BOM para edições posteriores. */
export function parseTaskSource(source: string, path = ''): ParsedTask {
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = source.slice(bom.length);
  const eol: '\n' | '\r\n' = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  if (lines[0]?.trim() !== '---') {
    throw new TaskParseError("frontmatter ausente: a tarefa deve começar com uma linha '---' seguida do YAML", 1);
  }
  const closeIndex = lines.findIndex((l, i) => i > 0 && (l.trim() === '---' || l.trim() === '...'));
  if (closeIndex < 0) {
    throw new TaskParseError("frontmatter sem fechamento: falta a linha '---' que encerra o YAML", 1);
  }

  const yamlText = lines.slice(1, closeIndex).join('\n');
  const lineCounter = new LineCounter();
  const doc = parseDocument(yamlText, { lineCounter });
  const fileLine = (offset: number) => lineCounter.linePos(offset).line + 1;
  const firstError = doc.errors[0];
  if (firstError) {
    const reason = (firstError.message.split('\n')[0] ?? '').replace(/ at line \d+, column \d+:?$/, '');
    throw new TaskParseError(`frontmatter inválido: ${reason}`, fileLine(firstError.pos[0]));
  }
  if (!isMap(doc.contents)) {
    throw new TaskParseError('frontmatter inválido: o YAML deve ser um mapeamento (chave: valor)', 2);
  }

  const fieldLines: Record<string, number> = {};
  for (const { key } of doc.contents.items) {
    if (isScalar(key) && key.range) fieldLines[String(key.value)] = fileLine(key.range[0]);
  }

  const rawBody = lines.slice(closeIndex + 1);
  if (rawBody.length > 0 && rawBody[0] === '') rawBody.shift();
  while (rawBody.length > 0 && rawBody[rawBody.length - 1] === '') rawBody.pop();

  const slug = path ? basename(path).replace(/\.md$/, '') : '';
  return {
    path,
    slug,
    bom,
    eol,
    yamlText,
    frontmatter: (doc.toJS() ?? {}) as Record<string, unknown>,
    fieldLines,
    bodyStartLine: closeIndex + 2,
    body: rawBody.join('\n'),
    lines,
  };
}

/** Valida o frontmatter da tarefa contra o schema de `.dev/tasks/`. */
export function validateTask(parsed: ParsedTask): Problem[] {
  const problems: Problem[] = [];
  const fm = parsed.frontmatter;
  const at = (field: string) => parsed.fieldLines[field] ?? 1;
  const error = (field: string, code: string, message: string) =>
    problems.push({ line: at(field), severity: 'erro', code, message });
  const warn = (field: string, code: string, message: string) =>
    problems.push({ line: at(field), severity: 'aviso', code, message });

  if (typeof fm.id !== 'string' || !fm.id.trim()) {
    error('id', 'task-field-missing', 'campo "id" ausente ou vazio');
  } else if (!SLUG_RE.test(fm.id) || RESERVED_SLUGS.has(fm.id)) {
    error('id', 'task-id-invalid', `"id" inválido ("${fm.id}"): use slug minúsculo com hífens`);
  } else if (parsed.slug && parsed.slug !== fm.id) {
    error('id', 'task-id-mismatch', `campo "id" ("${fm.id}") difere do nome do arquivo "${parsed.slug}.md"`);
  }

  if (typeof fm.title !== 'string' || !fm.title.trim()) {
    error('title', 'task-field-missing', 'campo "title" ausente ou vazio');
  }

  checkEnum('status', TASK_STATUSES, 'task-status-invalid');
  checkEnum('owner', TASK_OWNERS, 'task-owner-invalid');
  checkEnum('urgency', TASK_LEVELS, 'task-urgency-invalid');
  checkEnum('importance', TASK_LEVELS, 'task-importance-invalid');

  if (fm.module !== undefined && fm.module !== null) {
    if (typeof fm.module !== 'string' || !fm.module.trim()) {
      error('module', 'task-field-invalid', '"module" deve ser texto não vazio ou null');
    }
  }

  for (const field of ['tags', 'skills'] as const) {
    const val = fm[field];
    if (val !== undefined && val !== null) {
      if (!Array.isArray(val) || !val.every((item) => typeof item === 'string' && item.trim() !== '')) {
        error(field, 'task-field-invalid', `"${field}" deve ser uma lista de textos não vazios`);
      }
    }
  }

  if (fm.plan !== undefined && fm.plan !== null) {
    if (typeof fm.plan !== 'string' || !isValidPlanRef(fm.plan)) {
      error('plan', 'task-field-invalid', '"plan" deve ser o id de um plano válido ou null');
    }
  }

  if (fm.created === undefined || fm.created === null || fm.created === '') {
    error('created', 'task-field-missing', 'campo "created" ausente: use a data AAAA-MM-DD');
  } else if (planDate(fm.created) === null) {
    error('created', 'task-date-invalid', `"created" deve ser uma data AAAA-MM-DD, não "${String(fm.created)}"`);
  }

  if (fm.updated !== undefined && fm.updated !== null && !isValidTaskUpdated(fm.updated)) {
    error('updated', 'task-date-invalid', `"updated" deve ser data AAAA-MM-DD ou timestamp ISO, não "${String(fm.updated)}"`);
  }

  if (fm.order !== undefined && fm.order !== null) {
    if (typeof fm.order !== 'number' || !Number.isInteger(fm.order)) {
      error('order', 'task-order-invalid', '"order" deve ser um número inteiro');
    }
  }

  if (fm.rejectionReason !== undefined && fm.rejectionReason !== null && typeof fm.rejectionReason !== 'string') {
    error('rejectionReason', 'task-field-invalid', '"rejectionReason" deve ser texto ou null');
  }

  for (const key of Object.keys(fm)) {
    if (!KNOWN_FIELDS.has(key)) {
      warn(key, 'task-field-unknown', `campo "${key}" não faz parte do schema de tarefa e é ignorado`);
    }
  }

  return problems.sort((a, b) => a.line - b.line);

  function checkEnum(field: string, allowed: readonly string[], code: string) {
    const val = fm[field];
    if (val === undefined || val === null || val === '') {
      error(field, 'task-field-missing', `campo "${field}" ausente: use ${allowed.join(' | ')}`);
    } else if (typeof val !== 'string' || !allowed.includes(val)) {
      error(field, code, `"${field}" inválido ("${String(val)}"): use ${allowed.join(' | ')}`);
    }
  }
}

/** Faz lint de um texto de tarefa (sem ler do disco). */
export function lintTaskSource(source: string, path = ''): Problem[] {
  try {
    return validateTask(parseTaskSource(source, path));
  } catch (err) {
    if (err instanceof TaskParseError) {
      return [{ line: err.line, severity: 'erro', code: 'frontmatter-invalid', message: err.message }];
    }
    throw err;
  }
}

/** Converte `ParsedTask` validada em `Task`; lança `TaskParseError` se houver erro de schema. */
export function taskFromParsed(parsed: ParsedTask, displayPath = parsed.path): Task {
  const firstError = validateTask(parsed).find((p) => p.severity === 'erro');
  if (firstError) throw new TaskParseError(firstError.message, firstError.line);
  const fm = parsed.frontmatter;
  const list = (v: unknown): string[] =>
    Array.isArray(v) ? v.map((item) => String(item).trim()).filter(Boolean) : [];
  const updated = normalizeUpdated(fm.updated);
  const order = typeof fm.order === 'number' && Number.isInteger(fm.order) ? fm.order : undefined;
  const rejectionReason =
    typeof fm.rejectionReason === 'string' && fm.rejectionReason.trim() ? fm.rejectionReason.trim() : undefined;

  return {
    id: String(fm.id).trim(),
    title: String(fm.title).trim(),
    status: fm.status as TaskStatus,
    owner: fm.owner as TaskOwner,
    urgency: fm.urgency as TaskLevel,
    importance: fm.importance as TaskLevel,
    module: typeof fm.module === 'string' && fm.module.trim() ? fm.module.trim() : null,
    tags: list(fm.tags),
    skills: list(fm.skills),
    plan: typeof fm.plan === 'string' && fm.plan.trim() ? fm.plan.trim() : null,
    created: planDate(fm.created)!,
    ...(updated !== undefined ? { updated } : {}),
    ...(order !== undefined ? { order } : {}),
    ...(rejectionReason !== undefined ? { rejectionReason } : {}),
    body: parsed.body,
    path: displayPath,
  };
}

/** Serializa uma tarefa nova em Markdown com frontmatter YAML. */
export function serializeTask(fm: TaskFrontmatter, body = '', eol: '\n' | '\r\n' = '\n'): string {
  const obj: Record<string, unknown> = {
    id: fm.id,
    title: fm.title,
    status: fm.status,
    owner: fm.owner,
    urgency: fm.urgency,
    importance: fm.importance,
  };
  if (fm.module !== undefined && fm.module !== null) obj.module = fm.module;
  obj.tags = fm.tags ?? [];
  obj.skills = fm.skills ?? [];
  obj.plan = fm.plan ?? null;
  obj.created = fm.created;
  if (fm.updated !== undefined) obj.updated = fm.updated;
  if (fm.order !== undefined) obj.order = fm.order;
  if (fm.rejectionReason !== undefined && fm.rejectionReason !== null) obj.rejectionReason = fm.rejectionReason;

  const yamlBlock = stringify(obj, { lineWidth: 0 }).replace(/\r?\n+$/, '');
  const cleanBody = body.replace(/^\r?\n+|\r?\n+$/g, '');
  const bodyBlock = cleanBody ? `${eol}${eol}${cleanBody.replace(/\r?\n/g, eol)}${eol}` : eol;
  return `---${eol}${yamlBlock.replace(/\r?\n/g, eol)}${eol}---${bodyBlock}`;
}

const PATCH_KEY_ORDER: ReadonlyArray<keyof TaskFrontmatter> = [
  'id',
  'title',
  'status',
  'owner',
  'urgency',
  'importance',
  'module',
  'tags',
  'skills',
  'plan',
  'created',
  'updated',
  'order',
  'rejectionReason',
];

/** Atualiza apenas os campos fornecidos em `source`, preservando CRLF/LF, BOM e comentários do YAML. */
export function applyTaskPatch(
  source: string,
  patch: Partial<Omit<TaskFrontmatter, 'order'>> & { order?: number | null; body?: string },
): string {
  const parsed = parseTaskSource(source, '');
  const doc = parseDocument(parsed.yamlText);

  for (const key of PATCH_KEY_ORDER) {
    if (!(key in patch) || patch[key] === undefined) continue;
    const value = patch[key];
    if ((key === 'order' || key === 'updated' || key === 'rejectionReason') && value === null) {
      doc.delete(key);
    } else {
      doc.set(key, value);
    }
  }

  const yamlBlock = doc.toString({ lineWidth: 0 }).replace(/\r?\n+$/, '');
  const nextBody = (patch.body !== undefined ? patch.body : parsed.body).replace(/^\r?\n+|\r?\n+$/g, '');
  const { bom, eol } = parsed;
  const bodyBlock = nextBody ? `${eol}${eol}${nextBody.replace(/\r?\n/g, eol)}${eol}` : eol;
  return `${bom}---${eol}${yamlBlock.replace(/\r?\n/g, eol)}${eol}---${bodyBlock}`;
}

export interface SkippedTask {
  path: string;
  line: number;
  message: string;
}

const STATUS_RANK: Record<TaskStatus, number> = {
  'aguardando-validacao': 0,
  'em-andamento': 1,
  pronto: 2,
  ideia: 3,
  concluida: 4,
  descartada: 5,
};

/** Ordenação determinística (status, `order`, `id` por código de caractere). */
export function sortTasks<T extends Pick<Task, 'status' | 'order' | 'id'>>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => {
    const rankDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;
    const orderA = a.order ?? Number.POSITIVE_INFINITY;
    const orderB = b.order ?? Number.POSITIVE_INFINITY;
    if (orderA !== orderB) return orderA - orderB;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Lista arquivos `.md` em `.dev/tasks/` (sem `index.md`), ordenados pelo nome. */
export function listTaskFiles(root: string): string[] {
  const dir = join(root, TASKS_DIR);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== TASK_INDEX_FILE)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((f) => join(dir, f));
}

/** Faz lint de um arquivo `.dev/tasks/<slug>.md`. */
export function lintTaskFile(filePath: string): Problem[] {
  return lintTaskSource(readFileSync(filePath, 'utf8'), filePath);
}

/** Lê e valida uma tarefa a partir do disco. */
export function readTaskFile(filePath: string, displayPath = filePath): Task {
  const parsed = parseTaskSource(readFileSync(filePath, 'utf8'), filePath);
  return taskFromParsed(parsed, displayPath);
}

/** Carrega todas as tarefas legíveis de `.dev/tasks/`, separando arquivos quebrados em `skipped`. */
export function loadTasks(root: string): { tasks: Task[]; skipped: SkippedTask[] } {
  const tasks: Task[] = [];
  const skipped: SkippedTask[] = [];
  for (const file of listTaskFiles(root)) {
    const rel = `${TASKS_DIR}/${basename(file)}`;
    try {
      tasks.push(readTaskFile(file, rel));
    } catch (err) {
      if (!(err instanceof TaskParseError)) throw err;
      skipped.push({ path: file, line: err.line, message: err.message });
    }
  }
  return { tasks: sortTasks(tasks), skipped };
}

/**
 * Valida transições de status e dono conforme regras de negócio:
 * - `concluida` e `descartada` exigem sessão humana (`assertHuman`);
 * - tarefa `owner === 'agente'` em `em-andamento` não pula direto para `concluida`;
 * - no painel (`fromBoard`), `aguardando-validacao` não aceita entrada manual nem saída fora de `review`;
 * - rejeitar (`aguardando-validacao` -> `em-andamento`) exige `motivo` não vazio.
 */
export function validateTaskMove(
  current: Pick<Task, 'status' | 'owner'>,
  next: { status?: TaskStatus; owner?: TaskOwner },
  opts: TaskMoveOptions = {},
): void {
  const targetStatus = next.status ?? current.status;
  const statusChanged = targetStatus !== current.status;

  if (opts.fromReview) {
    assertHuman('validar tarefa', opts.env);
    if (current.status !== 'aguardando-validacao') {
      throw new TaskConflictError(`tarefa está em "${current.status}": só tarefas em aguardando-validacao podem ser validadas`);
    }
    if (targetStatus !== 'concluida' && targetStatus !== 'em-andamento') {
      throw new TaskConflictError(`revisão só move para concluida ou em-andamento, não "${targetStatus}"`);
    }
    if (targetStatus === 'em-andamento' && !opts.motivo?.trim()) {
      throw new TaskValidationError('diga o motivo da rejeição para devolver a tarefa');
    }
    return;
  }

  if (opts.fromBoard && next.owner !== undefined && next.owner !== current.owner &&
      ['em-andamento', 'aguardando-validacao', 'concluida'].includes(current.status)) {
    throw new TaskConflictError('a atribuição pode ser alterada em Ideias ou A fazer');
  }

  if (!statusChanged) return;

  if (targetStatus === 'concluida' || targetStatus === 'descartada') {
    assertHuman('concluir/descartar tarefa', opts.env);
  }

  if (opts.fromBoard) {
    if (targetStatus === 'aguardando-validacao') {
      throw new TaskConflictError('não é permitido mover manualmente para aguardando-validacao pelo painel');
    }
    if (current.status === 'aguardando-validacao') {
      throw new TaskConflictError('tarefa em aguardando-validacao só sai por Conferir (aprovar) ou Rejeitar');
    }
  }

  if (current.owner === 'agente' && current.status === 'em-andamento' && targetStatus === 'concluida') {
    throw new TaskConflictError('tarefa de agente em andamento não pode ir direto para concluida: precisa passar por aguardando-validacao');
  }

  if (current.status === 'aguardando-validacao') {
    assertHuman('validar ou devolver tarefa em aguardando-validacao', opts.env);
    if (targetStatus === 'em-andamento' && !opts.motivo?.trim()) {
      throw new TaskValidationError('diga o motivo da rejeição para devolver a tarefa');
    }
  }
}
