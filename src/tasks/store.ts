import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { assertHuman } from '../plan/approve';
import { PLANS_DIR, ProjectError } from '../plan/find';
import { suggestGates } from '../plan/gates';
import { lintPlanSource } from '../plan/lint';
import { reindexTasks } from './index';
import {
  SLUG_RE,
  TASKS_DIR,
  TASK_INDEX_FILE,
  TASK_LEVELS,
  TASK_OWNERS,
  TASK_STATUSES,
  TaskConflictError,
  TaskValidationError,
  applyTaskPatch,
  isValidPlanRef,
  loadTasks,
  readTaskFile,
  serializeTask,
  slugifyTitle,
  validateTaskMove,
  type Task,
  type TaskFrontmatter,
  type TaskLevel,
  type TaskMoveOptions,
  type TaskOwner,
  type TaskStatus,
} from './schema';

export interface CreateTaskInput {
  id?: string;
  title: string;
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

export interface UpdateTaskPatch {
  title?: string;
  status?: TaskStatus;
  owner?: TaskOwner;
  urgency?: TaskLevel;
  importance?: TaskLevel;
  module?: string | null;
  tags?: string[];
  skills?: string[];
  plan?: string | null;
  order?: number | null;
  rejectionReason?: string | null;
  body?: string;
}

interface TaskTarget {
  root: string;
  id: string;
  updated: string | null;
}

/** Valida o movimento e a ordem da célula antes de gravar, com um índice por projeto. */
export function moveTasksInBoard(
  moving: TaskTarget & { status: TaskStatus; owner: TaskOwner },
  order: readonly (TaskTarget & { order: number })[],
  opts: TaskMoveOptions & { now?: Date },
): Array<Task & { root: string }> {
  const { status, owner } = moving;
  const current = findTask(moving.root, moving.id);
  const stale = () => new TaskConflictError('a ordem da célula mudou. Atualize o Quadro e tente novamente.');
  if ((current.updated ?? null) !== moving.updated) throw stale();
  validateTaskMove(current, { status, owner }, opts);

  const targets = new Map<string, TaskTarget & { patch: UpdateTaskPatch }>();
  const movingKey = `${moving.root}\0${moving.id}`;
  targets.set(movingKey, { ...moving, patch: { status, owner } });
  const seen = new Set<string>();
  for (const item of order) {
    const key = `${item.root}\0${item.id}`;
    if (seen.has(key)) throw new TaskValidationError('tarefa repetida na ordem da célula');
    seen.add(key);
    const existing = targets.get(key);
    const task = existing ? current : findTask(item.root, item.id);
    if ((task.updated ?? null) !== item.updated || (!existing && task.status !== status)) {
      throw stale();
    }
    targets.set(key, { ...item, patch: { ...existing?.patch, order: item.order } });
  }

  const updatedIso = (opts.now ?? new Date()).toISOString();
  const writes = [...targets.values()].map(({ root, id, patch }) => {
    validatePatchFields(patch);
    const file = taskFilePath(root, id);
    const original = readFileSync(file, 'utf8');
    return { root, id, file, original, next: applyTaskPatch(original, buildYamlPatch(patch, updatedIso)) };
  });
  const indexes = [...new Set(writes.map(({ root }) => root))].map((root) => {
    const file = join(root, TASKS_DIR, TASK_INDEX_FILE);
    return { root, file, original: existsSync(file) ? readFileSync(file, 'utf8') : null };
  });
  const attempted: Array<{ file: string; original: string | null }> = [];
  try {
    for (const write of writes) {
      attempted.push(write);
      writeFileSync(write.file, write.next, 'utf8');
    }
    for (const index of indexes) {
      attempted.push(index);
      reindexTasks(index.root);
    }
    return writes.map(({ root, id, file }) => ({ ...readTaskFile(file, `${TASKS_DIR}/${id}.md`), root }));
  } catch (err) {
    const failures = [];
    for (const { file, original } of attempted.reverse()) {
      try {
        if (original !== null) writeFileSync(file, original, 'utf8');
        else if (existsSync(file)) unlinkSync(file);
      } catch (restoreError) {
        failures.push(restoreError);
      }
    }
    if (failures.length) throw new AggregateError([err, ...failures], 'Falha ao restaurar a ordem das tarefas');
    throw err;
  }
}

export interface PromoteTaskOptions {
  planId?: string;
  phaseTitle?: string;
  files?: string[];
  verify?: string[];
  commitMsg?: string;
  now?: Date;
}

export interface PromoteTaskResult {
  task: Task;
  planId: string;
  planPath: string;
}

function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function ensureDevExists(root: string): void {
  if (!existsSync(join(root, '.dev'))) {
    throw new ProjectError('nenhuma pasta .dev/ encontrada: rode builderdev init antes');
  }
}

function assertValidEnum<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    throw new TaskValidationError(`${label} inválido ("${String(value)}"): use ${allowed.join(' | ')}`);
  }
  return value as T;
}

function normalizeStringList(list: readonly string[] | undefined, field: string): string[] {
  if (!list) return [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') throw new TaskValidationError(`"${field}" deve conter apenas textos`);
    const trimmed = item.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

function taskFilePath(root: string, id: string): string {
  return join(root, TASKS_DIR, `${id}.md`);
}

function assertValidTaskId(id: string): string {
  const trimmed = id.trim();
  if (!SLUG_RE.test(trimmed) || trimmed === 'index' || trimmed === 'batch') {
    throw new TaskValidationError(`id de tarefa inválido "${id}": use minúsculas, números e hífens`);
  }
  return trimmed;
}

/** Lista tarefas de `.dev/tasks/` ordenadas, opcionalmente filtradas por `status` e `owner`. */
export function listTasks(root: string, filter: { status?: TaskStatus; owner?: TaskOwner } = {}): Task[] {
  const { tasks } = loadTasks(root);
  return tasks.filter(
    (t) =>
      (filter.status === undefined || t.status === filter.status) &&
      (filter.owner === undefined || t.owner === filter.owner),
  );
}

/** Localiza uma tarefa pelo slug (`id`); lança `ProjectError` se não existir. */
export function findTask(root: string, id: string): Task {
  const cleanId = assertValidTaskId(id);
  const file = taskFilePath(root, cleanId);
  if (!existsSync(file)) {
    throw new ProjectError(`tarefa "${cleanId}" não encontrada em ${TASKS_DIR}/`);
  }
  return readTaskFile(file, `${TASKS_DIR}/${cleanId}.md`);
}

function normalizePlanField(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || !isValidPlanRef(value)) {
    throw new TaskValidationError('"plan" deve ser um id de plano válido (sem caminho ou espaços) ou null');
  }
  return value.trim();
}

/** Gera um slug único em `.dev/tasks/` a partir do título. */
export function uniqueTaskSlug(root: string, title: string): string {
  const base = slugifyTitle(title);
  if (!existsSync(taskFilePath(root, base))) return base;
  let n = 2;
  while (existsSync(taskFilePath(root, `${base}-${n}`))) n++;
  return `${base}-${n}`;
}

/** Cria um arquivo `.dev/tasks/<slug>.md` e regenera `.dev/tasks/index.md`. */
export function createTask(
  root: string,
  input: CreateTaskInput,
  opts: { env?: NodeJS.ProcessEnv; now?: Date } = {},
): Task {
  ensureDevExists(root);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new TaskValidationError('título da tarefa não pode estar vazio');

  const status = input.status !== undefined ? assertValidEnum(input.status, TASK_STATUSES, 'status') : 'ideia';
  const owner = input.owner !== undefined ? assertValidEnum(input.owner, TASK_OWNERS, 'owner') : 'humano';
  const urgency = input.urgency !== undefined ? assertValidEnum(input.urgency, TASK_LEVELS, 'urgency') : 'baixa';
  const importance =
    input.importance !== undefined ? assertValidEnum(input.importance, TASK_LEVELS, 'importance') : 'baixa';

  if (status === 'concluida' || status === 'descartada') {
    assertHuman('concluir/descartar tarefa', opts.env);
  }

  let mod: string | null | undefined;
  if (input.module !== undefined) {
    if (input.module === null) mod = null;
    else if (typeof input.module === 'string') mod = input.module.trim() || null;
    else throw new TaskValidationError('"module" deve ser texto ou null');
  }

  const tags = normalizeStringList(input.tags, 'tags');
  const skills = normalizeStringList(input.skills, 'skills');
  const plan = normalizePlanField(input.plan);

  if (input.order !== undefined && (!Number.isInteger(input.order))) {
    throw new TaskValidationError('"order" deve ser um número inteiro');
  }

  let id: string;
  if (input.id !== undefined) {
    id = assertValidTaskId(input.id);
    if (existsSync(taskFilePath(root, id))) {
      throw new TaskConflictError(`já existe tarefa "${id}" em ${TASKS_DIR}/`);
    }
  } else {
    id = uniqueTaskSlug(root, title);
  }

  const now = opts.now ?? new Date();
  const fm: TaskFrontmatter = {
    id,
    title,
    status,
    owner,
    urgency,
    importance,
    ...(mod !== undefined ? { module: mod } : {}),
    tags,
    skills,
    plan,
    created: localDay(now),
    ...(input.order !== undefined ? { order: input.order } : {}),
  };

  const dir = join(root, TASKS_DIR);
  mkdirSync(dir, { recursive: true });
  const file = taskFilePath(root, id);
  writeFileSync(file, serializeTask(fm, input.body ?? ''), { encoding: 'utf8', flag: 'wx' });
  reindexTasks(root);
  return readTaskFile(file, `${TASKS_DIR}/${id}.md`);
}

function validatePatchFields(patch: UpdateTaskPatch): void {
  if (patch.title !== undefined && (typeof patch.title !== 'string' || !patch.title.trim())) {
    throw new TaskValidationError('título da tarefa não pode estar vazio');
  }
  if (patch.status !== undefined) assertValidEnum(patch.status, TASK_STATUSES, 'status');
  if (patch.owner !== undefined) assertValidEnum(patch.owner, TASK_OWNERS, 'owner');
  if (patch.urgency !== undefined) assertValidEnum(patch.urgency, TASK_LEVELS, 'urgency');
  if (patch.importance !== undefined) assertValidEnum(patch.importance, TASK_LEVELS, 'importance');
  if (patch.module !== undefined && patch.module !== null && typeof patch.module !== 'string') {
    throw new TaskValidationError('"module" deve ser texto ou null');
  }
  if (patch.tags !== undefined) normalizeStringList(patch.tags, 'tags');
  if (patch.skills !== undefined) normalizeStringList(patch.skills, 'skills');
  if (patch.plan !== undefined) normalizePlanField(patch.plan);
  if (patch.order !== undefined && patch.order !== null && !Number.isInteger(patch.order)) {
    throw new TaskValidationError('"order" deve ser um número inteiro ou null');
  }
  if (patch.rejectionReason !== undefined && patch.rejectionReason !== null && typeof patch.rejectionReason !== 'string') {
    throw new TaskValidationError('"rejectionReason" deve ser texto ou null');
  }
  if (patch.body !== undefined && typeof patch.body !== 'string') {
    throw new TaskValidationError('"body" deve ser texto');
  }
}

function buildYamlPatch(
  patch: UpdateTaskPatch,
  updatedIso: string,
): Partial<Omit<TaskFrontmatter, 'order'>> & { order?: number | null; body?: string } {
  const out: Partial<Omit<TaskFrontmatter, 'order'>> & { order?: number | null; body?: string } = { updated: updatedIso };
  if (patch.title !== undefined) out.title = patch.title.trim();
  if (patch.status !== undefined) out.status = patch.status;
  if (patch.owner !== undefined) out.owner = patch.owner;
  if (patch.urgency !== undefined) out.urgency = patch.urgency;
  if (patch.importance !== undefined) out.importance = patch.importance;
  if (patch.module !== undefined) out.module = patch.module === null ? null : patch.module.trim() || null;
  if (patch.tags !== undefined) out.tags = normalizeStringList(patch.tags, 'tags');
  if (patch.skills !== undefined) out.skills = normalizeStringList(patch.skills, 'skills');
  if (patch.plan !== undefined) out.plan = normalizePlanField(patch.plan);
  if (patch.order !== undefined) out.order = patch.order;
  if (patch.rejectionReason !== undefined) {
    out.rejectionReason = patch.rejectionReason === null ? null : patch.rejectionReason.trim() || null;
  }
  if (patch.body !== undefined) out.body = patch.body;
  return out;
}

/** Atualiza uma tarefa existente preservando CRLF/LF e reindexando `.dev/tasks/index.md`. */
export function updateTask(
  root: string,
  id: string,
  patch: UpdateTaskPatch,
  opts: TaskMoveOptions & { now?: Date } = {},
): Task {
  validatePatchFields(patch);
  const current = findTask(root, id);
  validateTaskMove(current, { status: patch.status, owner: patch.owner }, opts);

  const file = taskFilePath(root, current.id);
  const original = readFileSync(file, 'utf8');
  const updatedIso = (opts.now ?? new Date()).toISOString();
  const yamlPatch = buildYamlPatch(patch, updatedIso);

  const nextContent = applyTaskPatch(original, yamlPatch);
  writeFileSync(file, nextContent, 'utf8');
  reindexTasks(root);
  return readTaskFile(file, `${TASKS_DIR}/${current.id}.md`);
}

/** O piloto pode solicitar conferência pelo fluxo normal do núcleo. */
export function submitPilotTaskDelivery(
  root: string,
  id: string,
  delivery: { attemptId: string; summary: string; evidence: string },
  opts: { taskUnchanged: (source: string) => boolean; env?: NodeJS.ProcessEnv; now: Date },
): Task {
  assertHuman('registrar entrega do piloto', opts.env);
  const { attemptId, summary, evidence } = delivery;
  if (!/^[a-f0-9-]{36}$/.test(attemptId) || !summary.trim() || !evidence.trim()) {
    throw new TaskValidationError('a entrega do piloto exige tentativa, resumo e evidência');
  }
  const block = `### Entrega do piloto ${attemptId}\n\n` +
    `Resumo\n\n    ${summary.split('\n').join('\n    ')}\n\n` +
    `Evidência\n\n    ${evidence.split('\n').join('\n    ')}`;
  const current = findTask(root, id);
  if (current.status === 'aguardando-validacao' && current.body.trimEnd().endsWith(block)) {
    reindexTasks(root);
    return current;
  }
  const source = readFileSync(taskFilePath(root, current.id), 'utf8');
  if (current.owner !== 'agente' || !['pronto', 'em-andamento'].includes(current.status) ||
      current.plan || !opts.taskUnchanged(source)) {
    throw new TaskConflictError('a tarefa mudou desde o envio. Confira o clone antes de registrar a entrega.');
  }
  const body = [current.body.trimEnd(), block].filter(Boolean).join('\n\n');
  return updateTask(root, current.id, { status: 'aguardando-validacao', body }, opts);
}

/** Move uma tarefa entre status/dono aplicando as regras de transição e motivo de rejeição. */
export function moveTask(
  root: string,
  id: string,
  move: { status?: TaskStatus; owner?: TaskOwner; motivo?: string },
  opts: { fromBoard?: boolean; env?: NodeJS.ProcessEnv; now?: Date } = {},
): Task {
  if (move.status === undefined && move.owner === undefined) {
    throw new TaskValidationError('informe --status e/ou --owner');
  }
  const current = findTask(root, id);
  const patch: UpdateTaskPatch = {};
  if (move.status !== undefined) patch.status = move.status;
  if (move.owner !== undefined) patch.owner = move.owner;
  if (current.status === 'aguardando-validacao' && move.status === 'em-andamento' && move.motivo?.trim()) {
    patch.rejectionReason = move.motivo.trim();
  } else if (move.status === 'concluida') {
    patch.rejectionReason = null;
  }
  return updateTask(root, id, patch, { fromBoard: opts.fromBoard, motivo: move.motivo, env: opts.env, now: opts.now });
}

/** Valida (`approve` ou `reject`) uma tarefa em `aguardando-validacao`. Exclusivo para humano. */
export function reviewTask(
  root: string,
  id: string,
  review: { action: 'approve' | 'reject'; motivo?: string; expected?: { updated: string | null; title?: string; body?: string } },
  opts: { env?: NodeJS.ProcessEnv; now?: Date } = {},
): Task {
  assertHuman('validar tarefa', opts.env);
  if (review.expected) {
    const { updated, title, body } = review.expected;
    const current = findTask(root, id);
    if ((current.updated ?? null) !== updated || (title !== undefined && current.title !== title) ||
        (body !== undefined && current.body !== body)) {
      throw new TaskConflictError('A entrega mudou. Reabra a tarefa para conferir a versão atual.');
    }
  }
  if (review.action !== 'approve' && review.action !== 'reject') {
    throw new TaskValidationError(`ação de revisão inválida ("${String(review.action)}"): use approve ou reject`);
  }
  const patch: UpdateTaskPatch =
    review.action === 'approve'
      ? { status: 'concluida', rejectionReason: null }
      : { status: 'em-andamento', rejectionReason: review.motivo?.trim() ?? '' };
  return updateTask(root, id, patch, {
    fromReview: true,
    motivo: review.motivo,
    env: opts.env,
    now: opts.now,
  });
}

/** Atualiza várias tarefas em lote; valida todas antes de gravar qualquer arquivo. */
export function batchUpdateTasks(
  root: string,
  ids: readonly string[],
  patch: UpdateTaskPatch,
  opts: { fromBoard?: boolean; motivo?: string; env?: NodeJS.ProcessEnv; now?: Date } = {},
): Task[] {
  if (!ids.length) throw new TaskValidationError('lista de ids não pode estar vazia');
  validatePatchFields(patch);
  if (patch.status === 'concluida' || patch.status === 'descartada') {
    assertHuman('concluir/descartar tarefa', opts.env);
  }

  const uniqueIds = [...new Set(ids)];
  const targets = uniqueIds.map((id) => {
    const task = findTask(root, id);
    validateTaskMove(task, { status: patch.status, owner: patch.owner }, opts);
    return task;
  });

  const updatedIso = (opts.now ?? new Date()).toISOString();
  const yamlPatch = buildYamlPatch(patch, updatedIso);

  const updated: Task[] = [];
  for (const task of targets) {
    const file = taskFilePath(root, task.id);
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, applyTaskPatch(original, yamlPatch), 'utf8');
    updated.push(readTaskFile(file, `${TASKS_DIR}/${task.id}.md`));
  }
  reindexTasks(root);
  return updated;
}

/** Promove uma tarefa de `.dev/tasks/<slug>.md` para um plano válido em `.dev/plans/<planId>.md`. */
export function promoteTask(root: string, id: string, opts: PromoteTaskOptions = {}): PromoteTaskResult {
  ensureDevExists(root);
  const task = findTask(root, id);
  const plansDir = join(root, PLANS_DIR);
  if (task.plan && existsSync(join(plansDir, `${task.plan}.md`))) {
    throw new TaskConflictError(`tarefa "${task.id}" já está vinculada ao plano "${task.plan}"`);
  }

  let planId: string;
  if (opts.planId !== undefined) {
    const trimmed = opts.planId.trim();
    if (!SLUG_RE.test(trimmed)) {
      throw new TaskValidationError(`id de plano inválido "${opts.planId}": use minúsculas, números e hífens`);
    }
    if (existsSync(join(plansDir, `${trimmed}.md`))) {
      throw new TaskConflictError(`já existe um plano "${trimmed}" em ${PLANS_DIR}/`);
    }
    planId = trimmed;
  } else {
    planId = task.id;
    let suffix = 2;
    while (existsSync(join(plansDir, `${planId}.md`))) {
      planId = `${task.id}-${suffix++}`;
    }
  }

  const now = opts.now ?? new Date();
  const created = localDay(now);
  if (opts.phaseTitle !== undefined && !opts.phaseTitle.trim()) {
    throw new TaskValidationError('phaseTitle não pode estar vazio');
  }
  const phaseTitle = (opts.phaseTitle ?? task.title).replace(/\s+/g, ' ').trim();
  if (task.module === '.' || task.module === '..') throw new TaskValidationError('módulo inválido para promoção');
  const modulePath = task.module && /^[a-z0-9_.-]+$/i.test(task.module) ? `src/${task.module}/` : 'src/';

  let files: string[];
  if (opts.files !== undefined) {
    if (!Array.isArray(opts.files) || opts.files.length === 0 || opts.files.some((f) => typeof f !== 'string' || !f.trim())) {
      throw new TaskValidationError('files deve conter uma lista não vazia de caminhos válidos');
    }
    files = opts.files.map((f) => f.trim());
  } else {
    files = [modulePath];
  }

  let verify: string[];
  if (opts.verify !== undefined) {
    if (!Array.isArray(opts.verify) || opts.verify.length === 0 || opts.verify.some((v) => typeof v !== 'string' || !v.trim())) {
      throw new TaskValidationError('verify deve conter uma lista não vazia de comandos válidos');
    }
    verify = opts.verify.map((v) => v.trim());
  } else {
    verify = ['npm test'];
  }

  const gates = suggestGates(files);
  const shortTitle = task.title.replace(/\s+/g, ' ').trim();
  if (opts.commitMsg !== undefined && !opts.commitMsg.trim()) {
    throw new TaskValidationError('commit_msg não pode estar vazio');
  }
  const commitMsg = (opts.commitMsg ?? `feat: ${shortTitle}`).replace(/\s+/g, ' ').trim();
  const safeCommitMsg = /^(feat|fix|refactor|test|docs|chore|perf|style|build|ci): \S/.test(commitMsg)
    ? commitMsg
    : `feat: ${shortTitle}`;

  const frontmatterObj = {
    id: planId,
    title: shortTitle,
    created,
    type: 'feature',
    from_task: task.id,
    phases: [
      {
        id: 'f1',
        title: phaseTitle,
        files,
        ...(gates.length ? { gates } : {}),
        verify,
        commit_msg: safeCommitMsg,
      },
    ],
  };

  const bodyLines = task.body
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => !/^#{1,4}\s/.test(l.trim()));
  const contextText = bodyLines.some((l) => l.trim() !== '')
    ? bodyLines.join('\n')
    : `Plano originado da tarefa \`${task.id}\` para entregar: ${shortTitle}.`;

  const scopeBullets = bodyLines.filter((l) => l.trim() !== '').slice(0, 5);
  const scopeText = scopeBullets.length
    ? scopeBullets.map((l) => (l.trim().startsWith('-') ? l.trim() : `- ${l.trim()}`)).join('\n')
    : `- Implementar ${shortTitle} nos arquivos declarados em \`files\`.`;

  const yamlBlock = stringify(frontmatterObj, { lineWidth: 0 }).replace(/\r?\n+$/, '');
  const headingTitle = (title: string) => title.replace(/(^|\s)(#+)$/, (_match, space: string, hashes: string) => `${space}${hashes.replace(/#/g, '\\#')}`);
  const planSourceText = [
    '---',
    yamlBlock,
    '---',
    '',
    `# ${headingTitle(shortTitle)}`,
    '',
    '## Contexto',
    '',
    contextText,
    '',
    `## f1 · ${headingTitle(phaseTitle)}`,
    '',
    '### Objetivo',
    '',
    `Entregar ${shortTitle}.`,
    '',
    '### Escopo',
    '',
    '#### Código',
    '',
    scopeText,
    '',
    '### Validação visual',
    '',
    `- (auto) Rodar \`${verify.join(' && ')}\` e confirmar passagem.`,
    `- (humano) Conferir a entrega da tarefa \`${task.id}\`.`,
    '',
  ].join('\n');

  const lintErrors = lintPlanSource(planSourceText).filter((p) => p.severity === 'erro');
  if (lintErrors.length) {
    throw new TaskValidationError(`não foi possível gerar plano válido: ${lintErrors.map((p) => p.message).join('; ')}`);
  }

  mkdirSync(plansDir, { recursive: true });
  writeFileSync(join(plansDir, `${planId}.md`), planSourceText, { encoding: 'utf8', flag: 'wx' });

  const updatedTask = updateTask(root, task.id, { plan: planId }, { now });
  return {
    task: updatedTask,
    planId,
    planPath: `${PLANS_DIR}/${planId}.md`,
  };
}
