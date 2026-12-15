// Rotas de escrita do painel. O painel escreve só o que é decisão do humano, tarefas em `.dev/tasks/`, metadados de
// portfólio em `.dev/builderdev.json` ou intenção do plano. A proteção (Host, Origin e token) fica em server.ts.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { git, GitError, hasCommits } from '../git/log';
import type { Action } from '../harness/contracts';
import { type Actor, actorFromEnv, authorize } from '../harness/policy';
import { approvePhases, rejectPhase } from '../plan/approve';
import { type MetaPatch, setPlanMeta } from '../plan/edit';
import { stringify } from 'yaml';
import { ProjectError, PLANS_DIR, findPhase, findPlan } from '../plan/find';
import { lintPlanSource } from '../plan/lint';
import { notePath } from '../plan/notes';
import {
  PROJECT_PRIORITIES,
  ProjectMetaError,
  type ProjectMetaPatch,
  type ProjectPriority,
  writeProjectMeta,
} from '../project-meta';
import {
  TASK_LEVELS,
  TASK_OWNERS,
  TASK_STATUSES,
  SLUG_RE,
  TaskConflictError,
  TaskParseError,
  TaskValidationError,
  type TaskLevel,
  type TaskOwner,
  type TaskStatus,
} from '../tasks/schema';
import {
  type CreateTaskInput,
  type UpdateTaskPatch,
  batchUpdateTasks,
  createTask,
  moveTasksInBoard,
  promoteTask,
  reviewTask,
  updateTask,
} from '../tasks/store';
import {
  EDITORS,
  TERMINALS,
  THEME_MODES,
  type EditorKind,
  type TerminalKind,
  type ThemeMode,
  type UserConfig,
  type UserConfigPatch,
  type WipLimit,
  defaultRootDir,
  updateUserConfig,
} from '../user-config';
import { findProject, listBuilderdevProjects } from './scan';
import { disabledSkillsDocument, keyedSkills, skillKey, META_FILE, SKILLS_FILE, SKILL_TYPES, type SkillType } from '../skills/catalog';

export interface WriteReply {
  status: number;
  readOnly?: boolean;
  body: unknown;
}

export interface WriteContext {
  /** Raiz da varredura: o projeto só é aceito se for uma pasta dela. */
  root: string;
  /** Ambiente de quem subiu o servidor; dentro de uma sessão de agente, aprovar, rejeitar e concluir são recusados. */
  env: NodeJS.ProcessEnv;
  /**
   * Quem escreve, resolvido pelo host. Sem ele vale o ator do `env`. Um ator com concessões por projeto não alcança
   * estas rotas, que não sabem o projeto antes de abrir o corpo: a política o recusa.
   */
  actor?: Actor;
  now?: () => Date;
  configDir?: string;
  setRoot?: (newRoot: string) => void;
  onConfigChange?: (config: UserConfig) => void;
  onWrite?: (event: { pathname: string }) => void;
}

// /api/projects/<p>/plans/<id>/phases/<f>/(approve|reject) e /api/projects/<p>/plans/<id>/meta[/commit].
const PLAN_WRITE_ROUTE =
  /^\/api\/projects\/([^/]+)\/plans\/([^/]+)\/(?:phases\/([^/]+)\/(approve|reject)|(meta)(\/commit)?)\/?$/;
const PLANS_COLLECTION_ROUTE = /^\/api\/projects\/([^/]+)\/plans\/?$/;
const PROJECT_META_ROUTE = /^\/api\/projects\/([^/]+)\/meta\/?$/;
const TASKS_COLLECTION_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/?$/;
const TASKS_BATCH_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/batch\/?$/;
export const TASKS_ORDER_ROUTE = /^\/api\/tasks\/order\/?$/;
const TASK_ITEM_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/([^/]+)(?:\/(review|promote))?\/?$/;
const CONFIG_PREVIEW_ROUTE = /^\/api\/config\/preview\/?$/;
const CONFIG_ROUTE = /^\/api\/config\/?$/;
const PRICING_ROUTE = /^\/api\/config\/pricing\/?$/;
const SKILL_ROUTE = /^\/api\/capabilities\/skills\/(type|active|resolve-type|resolve-active|promote|add)\/?$/;

/** `true` quando `pathname` é uma rota exclusivamente de escrita (para responder 405 a um GET nela). */
export const isWriteRoute = (pathname: string) =>
  PLAN_WRITE_ROUTE.test(pathname) ||
  PLANS_COLLECTION_ROUTE.test(pathname) ||
  PRICING_ROUTE.test(pathname) ||
  CONFIG_PREVIEW_ROUTE.test(pathname) ||
  SKILL_ROUTE.test(pathname) ||
  PROJECT_META_ROUTE.test(pathname) ||
  TASKS_ORDER_ROUTE.test(pathname) ||
  TASKS_BATCH_ROUTE.test(pathname) ||
  TASK_ITEM_ROUTE.test(pathname);

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Compara segmentos reais, não prefixos; `relative` respeita drives e caixa do Windows. */
function inside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return !isAbsolute(rel) && rel !== '..' && !rel.startsWith(`..${sep}`);
}

/** Confere cada ancestral existente, inclusive links quebrados, antes de criar ou sobrescrever. */
function assertContained(base: string, target: string): void {
  let realBase: string;
  try { realBase = realpathSync.native(base); } catch { throw new HttpError(403, 'raiz de escrita inacessível'); }
  const rel = relative(resolve(base), resolve(target));
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) throw new HttpError(403, 'destino fora do limite permitido');
  let cursor = resolve(base);
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    try {
      lstatSync(cursor);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw new HttpError(403, 'destino de escrita inacessível');
    }
    try {
      if (!inside(realBase, realpathSync.native(cursor))) throw new HttpError(403, 'destino fora do limite permitido');
    } catch (err) {
      if (err instanceof HttpError) throw err;
      throw new HttpError(403, 'link de destino inválido');
    }
  }
}

/** Índice e arquivos que a atualização em lote pode sobrescrever são validados antes de qualquer alteração. */
function assertTaskTargets(project: string): void {
  const dir = join(project, '.dev', 'tasks');
  assertContained(project, dir);
  assertContained(project, join(dir, 'index.md'));
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) if (name.endsWith('.md')) assertContained(project, join(dir, name));
}

/** Verifica links dentro das árvores Git onde commit-tree/update-ref podem gravar. */
function assertGitTargets(root: string, project: string): void {
  let realRoot: string;
  try { realRoot = realpathSync.native(root); } catch { throw new HttpError(403, 'raiz de escrita inacessível'); }
  const gitDir = realpathSync.native(resolve(project, git(['rev-parse', '--absolute-git-dir'], project).trim()));
  const common = realpathSync.native(resolve(project, git(['rev-parse', '--git-common-dir'], project).trim()));
  for (const dir of [gitDir, common]) assertContained(realRoot, dir);
  const seen = new Set<string>();
  const visit = (path: string): void => {
    assertContained(realRoot, path);
    if (!existsSync(path)) return;
    const real = realpathSync.native(path);
    if (seen.has(real)) return;
    seen.add(real);
    if (statSync(path).isDirectory()) {
      // Arquivos regulares herdaram a contenção do diretório; só diretórios e links precisam de nova checagem.
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (entry.isDirectory() || entry.isSymbolicLink()) visit(join(path, entry.name));
      }
    }
  };
  for (const path of [join(gitDir, 'HEAD'), join(gitDir, 'HEAD.lock'), join(gitDir, 'index'), join(gitDir, 'index.lock'), join(gitDir, 'BUILDERDEV_MSG'), join(gitDir, 'BUILDERDEV_INDEX'), join(gitDir, 'BUILDERDEV_INDEX.lock'), join(gitDir, 'logs'), join(gitDir, 'refs'), join(gitDir, 'objects'), join(common, 'objects'), join(common, 'refs'), join(common, 'logs'), join(common, 'packed-refs'), join(common, 'packed-refs.lock')]) visit(path);
}

/** O que a rota altera, para a política decidir antes de abrir o corpo. Decisões do humano são conferidas dentro da rota. */
function actionFor(pathname: string): Action | undefined {
  if (CONFIG_ROUTE.test(pathname) || CONFIG_PREVIEW_ROUTE.test(pathname) || PRICING_ROUTE.test(pathname)) return 'config.write';
  if (SKILL_ROUTE.test(pathname) || PROJECT_META_ROUTE.test(pathname) || PLANS_COLLECTION_ROUTE.test(pathname) || PLAN_WRITE_ROUTE.test(pathname)) {
    return 'project.write';
  }
  if (TASKS_ORDER_ROUTE.test(pathname) || TASKS_BATCH_ROUTE.test(pathname) || TASKS_COLLECTION_ROUTE.test(pathname) || TASK_ITEM_ROUTE.test(pathname)) {
    return 'task.write';
  }
  return undefined;
}

/**
 * Atende um `POST` já autorizado. Devolve `null` quando `pathname` não é rota de escrita. Projeto fora da varredura,
 * plano, fase ou tarefa inexistente: 404. Transição ilegal ou estado inválido: 409. Sessão de agente: 403.
 * Corpo inválido: 400. Meta, tarefa ou config inválida: 422.
 */
export async function writeRoute(pathname: string, body: unknown, ctx: WriteContext): Promise<WriteReply | null> {
  const needed = actionFor(pathname);
  if (needed) {
    const decision = authorize(actorOf(ctx), needed);
    if (!decision.allowed) return { status: 403, body: { error: decision.message } };
  }
  const skillAction = SKILL_ROUTE.exec(pathname);
  if (skillAction) {
    try {
      const raw = requireObject(body);
      if (typeof raw.project !== 'string' || typeof raw.key !== 'string') throw new HttpError(400, 'projeto e skill obrigatórios');
      const project = await findProject(ctx.root, raw.project);
      if (!project) throw new HttpError(404, 'projeto não encontrado');
      assertContained(ctx.root, project.path);
      const config = ctx.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
      const resolveSkill = (dir: string, key: string) => {
        const skills = keyedSkills(dir, config);
        const exact = skills.find(skill => skill.key === key);
        if (exact) return exact;
        const aliases = skills.filter(skill => skillKey(skill.origin, skill.id) === key);
        return aliases.length === 1 ? aliases[0] : undefined;
      };
      const chosen = skillAction[1] === 'add' ? undefined : resolveSkill(project.path, raw.key);
      if (skillAction[1] !== 'add' && !chosen) throw new HttpError(404, 'skill não encontrada');
      if (skillAction[1] === 'type' || skillAction[1] === 'resolve-type') {
        const resolving = skillAction[1] === 'resolve-type';
        if (resolving && raw.confirmed !== true) throw new HttpError(422, 'confirmação necessária');
        if (!resolving && (typeof raw.type !== 'string' || !SKILL_TYPES.includes(raw.type as SkillType))) throw new HttpError(422, 'tipo inválido');
        const target = join(project.path, META_FILE);
        assertContained(project.path, target);
        let meta: Record<string, unknown> = {};
        if (existsSync(target)) {
          try { meta = requireObject(JSON.parse(readFileSync(target, 'utf8')) as unknown); } catch { throw new HttpError(422, 'índice de skills inválido'); }
        }
        if (resolving) {
          const legacy = skillKey(chosen!.origin, chosen!.id);
          if (keyedSkills(project.path, config).filter(s => skillKey(s.origin, s.id) === legacy).length < 2 || typeof meta[legacy] !== 'string' || !SKILL_TYPES.includes(meta[legacy] as SkillType)) throw new HttpError(409, 'classificação legada não está ambígua');
          if (Object.hasOwn(meta, chosen!.key)) throw new HttpError(409, 'a instalação já possui classificação própria');
          meta[chosen!.key] = meta[legacy];
          delete meta[legacy];
        } else meta[chosen!.key] = raw.type;
        mkdirSync(join(project.path, '.dev', '.local'), { recursive: true });
        writeFileSync(target, `${JSON.stringify(meta, null, 2)}\n`);
      } else if (skillAction[1] === 'active' || skillAction[1] === 'resolve-active') {
        const resolving = skillAction[1] === 'resolve-active';
        if (resolving && raw.confirmed !== true) throw new HttpError(422, 'confirmação necessária');
        if (!resolving && typeof raw.active !== 'boolean') throw new HttpError(422, 'active deve ser booleano');
        const target = join(project.path, SKILLS_FILE);
        assertContained(project.path, target);
        let content: string;
        const legacy = skillKey(chosen!.origin, chosen!.id);
        if (resolving) {
          const catalog = (await import('../skills/catalog')).readCatalog(project.path, config);
          if (!catalog.find(s => s.key === chosen!.key)?.legacyDisabled) throw new HttpError(409, 'desativação legada não está ambígua');
        } else if ((await import('../skills/catalog')).readCatalog(project.path, config).find(s => s.key === chosen!.key)?.legacyDisabled) throw new HttpError(409, 'resolva a desativação legada primeiro');
        try { content = disabledSkillsDocument(project.path, chosen!.key, resolving ? false : raw.active as boolean, resolving || resolveSkill(project.path, legacy) ? legacy : undefined); } catch { throw new HttpError(422, 'skills.yml inválido'); }
        mkdirSync(join(project.path, '.dev'), { recursive: true });
        writeFileSync(target, content);
      } else {
        const adding = skillAction[1] === 'add';
        if (!adding && raw.confirmed !== true) throw new HttpError(422, 'confirmação necessária');
        if (adding && typeof raw.sourceProject !== 'string') throw new HttpError(400, 'projeto de origem obrigatório');
        const origin = adding ? await findProject(ctx.root, raw.sourceProject as string) : project;
        if (!origin) throw new HttpError(404, 'projeto de origem não encontrado');
        assertContained(ctx.root, origin.path);
        const skill = resolveSkill(origin.path, raw.key);
        if (!skill || skill.origin !== 'projeto' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(skill.name) || skill.name === '.' || skill.name === '..') throw new HttpError(422, 'somente skills locais do projeto podem ser promovidas');
        const source = dirname(skill.path);
        assertContained(origin.path, source);
        const visit = (path: string): void => {
          const entry = lstatSync(path);
          if (entry.isSymbolicLink()) throw new HttpError(403, 'links não são permitidos na skill');
          if (entry.isDirectory()) for (const name of readdirSync(path)) visit(join(path, name));
          else if (!entry.isFile()) throw new HttpError(403, 'arquivo de skill inválido');
        };
        visit(source);
        if (!adding) mkdirSync(config, { recursive: true });
        const targetBase = adding ? project.path : config;
        const target = adding ? join(targetBase, '.claude', 'skills', skill.name) : join(targetBase, 'skills', skill.name);
        assertContained(targetBase, target);
        if (existsSync(target)) throw new HttpError(409, 'skill de destino já existe');
        mkdirSync(dirname(target), { recursive: true });
        try { mkdirSync(target); } catch (err) {
          if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new HttpError(409, 'skill de destino já existe');
          throw err;
        }
        try { for (const name of readdirSync(source)) cpSync(join(source, name), join(target, name), { recursive: true, force: false, errorOnExist: true }); }
        catch (err) { rmSync(target, { recursive: true, force: true }); throw err; }
      }
      return { status: 200, body: { ok: true } };
    } catch (err) { if (err instanceof HttpError) return { status: err.status, body: { error: err.message } }; throw err; }
  }
  if (PRICING_ROUTE.test(pathname)) {
    try {
      const raw = requireObject(body);
      const prices = requireObject(raw.pricing);
      const pricing: UserConfig['pricing'] = {};
      for (const [model, value] of Object.entries(prices)) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(model)) throw new HttpError(422, 'modelo inválido');
        const price = requireObject(value);
        for (const key of ['input', 'output', 'cacheRead', 'cacheCreation'] as const) {
          if (typeof price[key] !== 'number' || !Number.isFinite(price[key]) || (price[key] as number) < 0) throw new HttpError(422, 'preço inválido');
        }
        pricing[model] = { input: price.input as number, output: price.output as number, cacheRead: price.cacheRead as number, cacheCreation: price.cacheCreation as number };
      }
      const updated = updateUserConfig({ pricing }, ctx.configDir, ctx.env);
      ctx.onConfigChange?.(updated);
      return { status: 200, body: { ...updated, defaultRootDir: defaultRootDir() } };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  }
  if (CONFIG_PREVIEW_ROUTE.test(pathname)) {
    try {
      const root = resolveConfigRoot(requireObject(body).rootDir);
      const projects = await listBuilderdevProjects(root);
      return { status: 200, body: { projects: projects.map((project) => project.name) }, readOnly: true };
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      return { status: 422, body: { error: 'Não foi possível listar os projetos desta pasta.' } };
    }
  }
  if (CONFIG_ROUTE.test(pathname)) {
    try {
      return writeConfigRoute(body, ctx);
    } catch (err) {
      if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
      throw err;
    }
  }

  try {
    let reply: WriteReply | null = null;
    const projectMetaMatch = PROJECT_META_ROUTE.exec(pathname);
    if (projectMetaMatch) {
      reply = await writeProjectMetaRoute(projectMetaMatch[1]!, body, ctx);
    } else if (TASKS_ORDER_ROUTE.test(pathname)) {
      reply = await writeTasksOrderRoute(body, ctx);
    } else if (TASKS_BATCH_ROUTE.test(pathname)) {
      const m = TASKS_BATCH_ROUTE.exec(pathname)!;
      reply = await writeTasksBatchRoute(m[1]!, body, ctx);
    } else if (TASKS_COLLECTION_ROUTE.test(pathname)) {
      const m = TASKS_COLLECTION_ROUTE.exec(pathname)!;
      reply = await writeTaskCreateRoute(m[1]!, body, ctx);
    } else if (TASK_ITEM_ROUTE.test(pathname)) {
      const m = TASK_ITEM_ROUTE.exec(pathname)!;
      reply = await writeTaskItemRoute(m[1]!, m[2]!, m[3] as 'review' | 'promote' | undefined, body, ctx);
    } else if (PLANS_COLLECTION_ROUTE.test(pathname)) {
      const m = PLANS_COLLECTION_ROUTE.exec(pathname)!;
      reply = await writePlanCreateRoute(m[1]!, body, ctx);
    } else {
      const m = PLAN_WRITE_ROUTE.exec(pathname);
      if (!m) return null;
      reply = await writePlanRoute(m, body, ctx);
    }

    if (reply.status >= 200 && reply.status < 300 && ctx.onWrite) {
      const notify = ctx.onWrite;
      setImmediate(() => notify({ pathname }));
    }
    return reply;
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
    throw err;
  }
}

async function requireBuilderdevProject(root: string, rawName: string): Promise<{ name: string; path: string }> {
  const name = decodeSegment(rawName);
  if (name === null) throw new HttpError(404, 'rota inválida');
  const project = await findProject(root, name);
  if (!project) throw new HttpError(404, `projeto "${name}" não encontrado na raiz`);
  if (project.kind !== 'builderdev') throw new HttpError(404, `"${name}" não usa o BuilderDev`);
  assertContained(root, project.path);
  assertContained(project.path, join(project.path, '.dev'));
  return project;
}

async function writePlanCreateRoute(rawName: string, body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  const raw = requireObject(body);
  const title = typeof raw.title === 'string' ? raw.title.replace(/\s+/g, ' ').trim() : '';
  if (!title) throw new HttpError(422, 'título do plano obrigatório');
  const contextText =
    typeof raw.context === 'string' && raw.context.trim()
      ? raw.context.trim()
      : `Plano criado pelo painel para entregar: ${title}.`;
  const priority =
    raw.priority === 'alta' || raw.priority === 'media' || raw.priority === 'baixa' ? raw.priority : undefined;
  const target =
    typeof raw.target === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.target.trim()) ? raw.target.trim() : undefined;

  const plansDir = join(project.path, PLANS_DIR);
  assertContained(project.path, plansDir);
  const baseSlug =
    title
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'novo-plano';
  let planId = baseSlug;
  let suffix = 2;
  while (existsSync(join(plansDir, `${planId}.md`))) {
    planId = `${baseSlug}-${suffix++}`;
  }
  const dest = join(plansDir, `${planId}.md`);
  assertContained(project.path, dest);

  const created = (ctx.now ? ctx.now() : new Date()).toISOString().slice(0, 10);
  const phaseTitle = `Entrega inicial de ${title}`.slice(0, 80);
  const frontmatterObj = {
    id: planId,
    title,
    created,
    type: 'feature',
    ...(priority ? { priority } : {}),
    ...(target ? { target } : {}),
    phases: [
      {
        id: 'f1',
        title: phaseTitle,
        files: ['src/'],
        verify: ['npm test'],
        commit_msg: `feat: ${title}`,
      },
    ],
  };
  const headingTitle = (s: string) =>
    s.replace(/(^|\s)(#+)$/, (_match, space: string, hashes: string) => `${space}${hashes.replace(/#/g, '\\#')}`);
  const yamlBlock = stringify(frontmatterObj, { lineWidth: 0 }).replace(/\r?\n+$/, '');
  const source = [
    '---',
    yamlBlock,
    '---',
    '',
    `# ${headingTitle(title)}`,
    '',
    '## Contexto',
    '',
    contextText,
    '',
    `## f1 · ${headingTitle(phaseTitle)}`,
    '',
    '### Objetivo',
    '',
    `Entregar ${title}.`,
    '',
    '### Escopo',
    '',
    '#### Código',
    '',
    `- Implementar ${title} nos arquivos declarados em \`files\`.`,
    '',
    '### Validação visual',
    '',
    '- (auto) Rodar `npm test` e confirmar passagem.',
    `- (humano) Conferir a entrega de "${title}".`,
    '',
  ].join('\n');

  const lintErrors = lintPlanSource(source).filter((p) => p.severity === 'erro');
  if (lintErrors.length) {
    throw new HttpError(422, `não foi possível gerar plano válido: ${lintErrors.map((p) => p.message).join('; ')}`);
  }

  mkdirSync(plansDir, { recursive: true });
  writeFileSync(dest, source, { encoding: 'utf8', flag: 'wx' });
  return { status: 201, body: { planId, planPath: `${PLANS_DIR}/${planId}.md` } };
}

async function writePlanRoute(m: RegExpExecArray, body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, m[1]!);
  const planId = decodeSegment(m[2]!);
  const phaseId = m[3] === undefined ? undefined : decodeSegment(m[3]);
  if (planId === null || phaseId === null) throw new HttpError(404, 'rota inválida');
  assertContained(project.path, join(project.path, '.dev', 'plans'));
  const entry = lookup(() => findPlan(project.path, planId));
  assertContained(project.path, join(project.path, entry.path));

  if (phaseId !== undefined) {
    lookup(() => findPhase(entry, phaseId));
    const ref = `${entry.id}/${phaseId}`;
    decide(ctx, 'plan.decide', m[4] === 'approve' ? 'aprovar fase' : 'rejeitar fase');
    assertContained(project.path, join(project.path, '.dev', '.local', 'state.json'));
    const expectedCommit = field(body, 'commit');
    if (expectedCommit !== undefined && (typeof expectedCommit !== 'string' || !/^[a-f0-9]{40,64}$/.test(expectedCommit))) {
      throw new HttpError(400, 'informe o hash do commit conferido');
    }
    if (m[4] === 'approve') {
      assertGitTargets(ctx.root, project.path);
      const result = conflict(() => approvePhases(project.path, ref, { env: ctx.env, expectedCommit }));
      return { status: 200, body: { refs: result.refs, hash: result.hash } };
    }
    const motivo = field(body, 'motivo');
    if (typeof motivo !== 'string' || !motivo.trim()) throw new HttpError(400, 'diga o motivo da rejeição');
    assertContained(project.path, join(project.path, notePath(entry.id, phaseId)));
    const result = conflict(() => rejectPhase(project.path, ref, motivo, { env: ctx.env, now: ctx.now?.(), expectedCommit }));
    return { status: 200, body: { ref: result.ref, note: result.note } };
  }

  if (m[6]) {
    assertGitTargets(ctx.root, project.path);
    const hash = commitPlanFile(project.path, entry.path, `docs: meta do plano ${entry.id}`);
    return { status: 200, body: { hash } };
  }

  const patch: MetaPatch = {};
  for (const key of ['priority', 'target'] as const) {
    const value = field(body, key);
    if (value !== undefined && value !== null && typeof value !== 'string') {
      throw new HttpError(400, `${key} deve ser texto ou null`);
    }
    if (value !== undefined) patch[key] = value;
  }
  if (!Object.keys(patch).length) throw new HttpError(400, 'nada a gravar: envie priority e/ou target');
  try {
    const result = setPlanMeta(join(project.path, entry.path), patch);
    return { status: 200, body: result };
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(422, err.message);
    throw err;
  }
}

async function writeProjectMetaRoute(rawName: string, body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertContained(project.path, join(project.path, '.dev', 'builderdev.json'));
  const raw = requireObject(body);
  const patch: ProjectMetaPatch = {};
  let touched = false;

  if (raw.projectPriority !== undefined) {
    patch.projectPriority = enumField<ProjectPriority>(raw, 'projectPriority', PROJECT_PRIORITIES)!;
    touched = true;
  }
  if (raw.goal !== undefined) {
    if (raw.goal !== null && typeof raw.goal !== 'string') throw new HttpError(400, 'goal deve ser texto ou null');
    patch.goal = raw.goal;
    touched = true;
  }
  if (raw.apetite !== undefined) {
    if (raw.apetite !== null && (typeof raw.apetite !== 'number' || !Number.isFinite(raw.apetite))) {
      throw new HttpError(400, 'apetite deve ser número inteiro ou null');
    }
    patch.apetite = raw.apetite;
    touched = true;
  }
  if (raw.startedAt !== undefined) {
    if (raw.startedAt !== null && typeof raw.startedAt !== 'string') {
      throw new HttpError(400, 'startedAt deve ser texto AAAA-MM-DD ou null');
    }
    patch.startedAt = raw.startedAt;
    touched = true;
  }

  if (!touched) throw new HttpError(400, 'nada a gravar: envie projectPriority, goal, apetite ou startedAt');
  try {
    const meta = writeProjectMeta(project.path, patch);
    return { status: 200, body: meta };
  } catch (err) {
    if (err instanceof ProjectMetaError || err instanceof ProjectError) throw new HttpError(422, err.message);
    throw err;
  }
}

async function writeTaskCreateRoute(rawName: string, body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const raw = requireObject(body);

  if (raw.title === undefined) throw new HttpError(400, 'campo "title" obrigatório');
  if (typeof raw.title !== 'string') throw new HttpError(400, 'title deve ser texto');
  if (!raw.title.trim()) throw new HttpError(422, 'título da tarefa não pode estar vazio');

  const input: CreateTaskInput = {
    title: raw.title,
    ...(raw.id !== undefined ? { id: requireString(raw, 'id') } : {}),
    ...(raw.status !== undefined ? { status: enumField<TaskStatus>(raw, 'status', TASK_STATUSES) } : {}),
    ...(raw.owner !== undefined ? { owner: enumField<TaskOwner>(raw, 'owner', TASK_OWNERS) } : {}),
    ...(raw.urgency !== undefined ? { urgency: enumField<TaskLevel>(raw, 'urgency', TASK_LEVELS) } : {}),
    ...(raw.importance !== undefined ? { importance: enumField<TaskLevel>(raw, 'importance', TASK_LEVELS) } : {}),
    ...(raw.module !== undefined ? { module: optionalStringOrNull(raw, 'module') } : {}),
    ...(raw.tags !== undefined ? { tags: stringListField(raw, 'tags') } : {}),
    ...(raw.skills !== undefined ? { skills: stringListField(raw, 'skills') } : {}),
    ...(raw.plan !== undefined ? { plan: optionalStringOrNull(raw, 'plan') } : {}),
    ...(raw.order !== undefined ? { order: integerField(raw, 'order') } : {}),
    ...(raw.body !== undefined ? { body: requireString(raw, 'body') } : {}),
  };

  const task = runTaskOp(() => createTask(project.path, input, { env: ctx.env, now: ctx.now?.() }));
  return { status: 201, body: { task: { ...task, project: project.name } } };
}

async function writeTaskItemRoute(
  rawName: string,
  rawId: string,
  subAction: 'review' | 'promote' | undefined,
  body: unknown,
  ctx: WriteContext,
): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const id = decodeSegment(rawId);
  if (id === null) throw new HttpError(404, 'rota inválida');

  if (subAction === 'review') {
    decide(ctx, 'task.decide', 'validar tarefa');
    const raw = requireObject(body);
    const action = raw.action;
    if (action !== 'approve' && action !== 'reject') {
      throw new HttpError(400, 'action deve ser "approve" ou "reject"');
    }
    const motivo = raw.motivo;
    if (action === 'reject' && (typeof motivo !== 'string' || !motivo.trim())) {
      throw new HttpError(400, 'diga o motivo da rejeição');
    }
    if (motivo !== undefined && typeof motivo !== 'string') throw new HttpError(400, 'motivo deve ser texto');
    const expectedUpdated = raw.updated;
    if (expectedUpdated !== undefined && expectedUpdated !== null && typeof expectedUpdated !== 'string') {
      throw new HttpError(400, 'updated deve ser texto ou null');
    }
    const title = raw.title;
    const taskBody = raw.body;
    if ((title !== undefined && typeof title !== 'string') || (taskBody !== undefined && typeof taskBody !== 'string')) {
      throw new HttpError(400, 'title e body devem ser texto');
    }
    const expected = expectedUpdated === undefined ? undefined : { updated: expectedUpdated, title, body: taskBody };
    const task = runTaskOp(() =>
      reviewTask(project.path, id, { action, motivo, expected }, { env: ctx.env, now: ctx.now?.() }),
    );
    return { status: 200, body: { task: { ...task, project: project.name } } };
  }

  if (subAction === 'promote') {
    assertContained(project.path, join(project.path, '.dev', 'plans'));
    const raw = requireObject(body);
    const planId = raw.plan !== undefined ? requireString(raw, 'plan') : undefined;
    const phaseTitle = raw.phaseTitle !== undefined ? requireString(raw, 'phaseTitle') : undefined;
    const files = raw.files !== undefined ? stringListField(raw, 'files') : undefined;
    const verify = raw.verify !== undefined ? stringListField(raw, 'verify') : undefined;
    const commitMsg = raw.commit_msg !== undefined ? requireString(raw, 'commit_msg') : undefined;
    const result = runTaskOp(() =>
      promoteTask(project.path, id, {
        planId,
        phaseTitle,
        files,
        verify,
        commitMsg,
        now: ctx.now?.(),
      }),
    );
    return {
      status: 200,
      body: { task: { ...result.task, project: project.name }, planId: result.planId, planPath: result.planPath },
    };
  }

  const raw = requireObject(body);
  const patch: UpdateTaskPatch = {};
  let touched = false;

  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') throw new HttpError(400, 'title deve ser texto');
    if (!raw.title.trim()) throw new HttpError(422, 'título da tarefa não pode estar vazio');
    patch.title = raw.title;
    touched = true;
  }
  if (raw.status !== undefined) {
    patch.status = enumField<TaskStatus>(raw, 'status', TASK_STATUSES)!;
    touched = true;
  }
  if (raw.owner !== undefined) {
    patch.owner = enumField<TaskOwner>(raw, 'owner', TASK_OWNERS)!;
    touched = true;
  }
  if (raw.urgency !== undefined) {
    patch.urgency = enumField<TaskLevel>(raw, 'urgency', TASK_LEVELS)!;
    touched = true;
  }
  if (raw.importance !== undefined) {
    patch.importance = enumField<TaskLevel>(raw, 'importance', TASK_LEVELS)!;
    touched = true;
  }
  if (raw.module !== undefined) {
    patch.module = optionalStringOrNull(raw, 'module');
    touched = true;
  }
  if (raw.tags !== undefined) {
    patch.tags = stringListField(raw, 'tags');
    touched = true;
  }
  if (raw.skills !== undefined) {
    patch.skills = stringListField(raw, 'skills');
    touched = true;
  }
  if (raw.order !== undefined) {
    patch.order = raw.order === null ? null : integerField(raw, 'order');
    touched = true;
  }
  if (raw.body !== undefined) {
    patch.body = requireString(raw, 'body');
    touched = true;
  }

  if (!touched) throw new HttpError(400, 'nada a gravar');

  const motivo = raw.motivo;
  if (motivo !== undefined && typeof motivo !== 'string') throw new HttpError(400, 'motivo deve ser texto');

  const task = runTaskOp(() =>
    updateTask(project.path, id, patch, {
      fromBoard: true,
      motivo,
      env: ctx.env,
      now: ctx.now?.(),
    }),
  );
  return { status: 200, body: { task: { ...task, project: project.name } } };
}

async function writeTasksBatchRoute(rawName: string, body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const project = await requireBuilderdevProject(ctx.root, rawName);
  assertTaskTargets(project.path);
  const raw = requireObject(body);

  if (!Array.isArray(raw.ids) || !raw.ids.length) {
    throw new HttpError(400, 'ids deve ser uma lista não vazia');
  }
  const ids: string[] = [];
  for (const item of raw.ids) {
    if (typeof item !== 'string' || !item.trim()) throw new HttpError(400, 'ids deve conter apenas textos não vazios');
    ids.push(item.trim());
  }

  const src = raw.patch !== undefined ? requireObject(raw.patch) : raw;
  const patch: UpdateTaskPatch = {};
  let touched = false;

  const action = raw.action ?? src.action;
  if (action !== undefined) {
    if (action !== 'archive' && action !== 'discard') {
      throw new HttpError(422, 'action inválida: use archive ou discard');
    }
    patch.status = 'descartada';
    touched = true;
  }
  if (raw.archive === true || raw.discard === true || src.archive === true || src.discard === true) {
    patch.status = 'descartada';
    touched = true;
  }
  if (src.status !== undefined) {
    patch.status = enumField<TaskStatus>(src, 'status', TASK_STATUSES)!;
    touched = true;
  }
  if (src.owner !== undefined) {
    patch.owner = enumField<TaskOwner>(src, 'owner', TASK_OWNERS)!;
    touched = true;
  }
  if (src.urgency !== undefined) {
    patch.urgency = enumField<TaskLevel>(src, 'urgency', TASK_LEVELS)!;
    touched = true;
  }
  if (src.importance !== undefined) {
    patch.importance = enumField<TaskLevel>(src, 'importance', TASK_LEVELS)!;
    touched = true;
  }

  if (!touched) throw new HttpError(400, 'nada a gravar no lote');

  const motivoRaw = raw.motivo ?? src.motivo;
  if (motivoRaw !== undefined && typeof motivoRaw !== 'string') throw new HttpError(400, 'motivo deve ser texto');

  if (patch.status === 'concluida' || patch.status === 'descartada') {
    decide(ctx, 'task.decide', 'concluir/descartar tarefa');
  }

  const updated = runTaskOp(() =>
    batchUpdateTasks(project.path, ids, patch, {
      fromBoard: true,
      motivo: motivoRaw,
      env: ctx.env,
      now: ctx.now?.(),
    }),
  );
  return { status: 200, body: { tasks: updated.map((t) => ({ ...t, project: project.name })) } };
}

/** Move um cartão e salva as posições alteradas na célula, inclusive entre projetos. */
async function writeTasksOrderRoute(body: unknown, ctx: WriteContext): Promise<WriteReply> {
  const raw = requireObject(body);
  const moving = requireObject(raw.task);
  const status = enumField<TaskStatus>(moving, 'status', TASK_STATUSES);
  const owner = enumField<TaskOwner>(moving, 'owner', TASK_OWNERS);
  if (!status || !owner || !Array.isArray(raw.order)) {
    throw new HttpError(400, 'informe status, responsável e a lista de posições');
  }
  // A ordem pode atravessar projetos: a decisão vale antes de qualquer arquivo ser lido ou gravado.
  if (status === 'concluida' || status === 'descartada') decide(ctx, 'task.decide', 'concluir/descartar tarefa');

  const paths = new Map<string, { name: string; path: string }>();
  async function target(item: Record<string, unknown>) {
    const name = requireString(item, 'project');
    const id = requireString(item, 'id');
    if (!SLUG_RE.test(id)) throw new HttpError(400, 'id de tarefa inválido');
    const updated = item.updated;
    if (updated !== null && typeof updated !== 'string') throw new HttpError(400, 'informe a revisão da tarefa em updated');
    let project = paths.get(name);
    if (!project) {
      project = await requireBuilderdevProject(ctx.root, encodeURIComponent(name));
      assertTaskTargets(project.path);
      paths.set(name, project);
    }
    return { root: project.path, id, updated };
  }
  const task = { ...await target(moving), status, owner };
  const order: Array<Awaited<ReturnType<typeof target>> & { order: number }> = [];
  for (const row of raw.order) {
    const item = requireObject(row);
    order.push({ ...await target(item), order: integerField(item, 'order') });
  }

  const names = new Map([...paths.values()].map(({ path, name }) => [path, name]));
  const tasks = runTaskOp(() => moveTasksInBoard(task, order, { fromBoard: true, env: ctx.env, now: ctx.now?.() }));
  return { status: 200, body: { tasks: tasks.map(({ root, ...updated }) => ({ ...updated, project: names.get(root)! })) } };
}

function runTaskOp<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof TaskConflictError) throw new HttpError(409, err.message);
    if (err instanceof TaskValidationError || err instanceof TaskParseError) throw new HttpError(422, err.message);
    if (err instanceof ProjectError) {
      if (err.message.includes('é decisão do humano')) throw new HttpError(403, err.message);
      throw new HttpError(404, err.message);
    }
    throw err;
  }
}

/** Plano ou fase inexistente vira 404. */
function lookup<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(404, err.message);
    throw err;
  }
}

const actorOf = (ctx: WriteContext): Actor => ctx.actor ?? actorFromEnv(ctx.env);

/** Decisão do humano: a política recusa qualquer outro ator e a recusa vira 403, com a explicação. */
function decide(ctx: WriteContext, action: Action, label: string): void {
  const decision = authorize(actorOf(ctx), action, { label });
  if (!decision.allowed) throw new HttpError(403, decision.message);
}

/** Fase fora do estado esperado (não entregue, já concluída) vira 409. */
function conflict<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(409, err.message);
    throw err;
  }
}

function requireObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'corpo deve ser um objeto JSON');
  }
  return value as Record<string, unknown>;
}

function requireString(raw: Record<string, unknown>, key: string): string {
  const val = raw[key];
  if (typeof val !== 'string') throw new HttpError(400, `${key} deve ser texto`);
  return val;
}

function optionalStringOrNull(raw: Record<string, unknown>, key: string): string | null {
  const val = raw[key];
  if (val === null) return null;
  if (typeof val !== 'string') throw new HttpError(400, `${key} deve ser texto ou null`);
  return val;
}

function stringListField(raw: Record<string, unknown>, key: string): string[] {
  const val = raw[key];
  if (!Array.isArray(val) || !val.every((item) => typeof item === 'string')) {
    throw new HttpError(400, `${key} deve ser uma lista de textos`);
  }
  return val;
}

function integerField(raw: Record<string, unknown>, key: string): number {
  const val = raw[key];
  if (typeof val !== 'number' || !Number.isFinite(val)) throw new HttpError(400, `${key} deve ser número`);
  if (!Number.isInteger(val)) throw new HttpError(422, `${key} deve ser inteiro`);
  return val;
}

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>)[key] : undefined;
}

function expandHome(raw: string): string {
  if (raw === '~') return homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return join(homedir(), raw.slice(2));
  return raw;
}

function enumField<T extends string>(raw: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new HttpError(400, `${key} deve ser texto`);
  if (!(allowed as readonly string[]).includes(value)) {
    throw new HttpError(422, `${key} inválido: use ${allowed.join(', ')}`);
  }
  return value as T;
}

function resolveConfigRoot(rootDir: unknown): string {
  if (typeof rootDir !== 'string') throw new HttpError(400, 'rootDir deve ser texto');
  const trimmed = rootDir.trim();
  if (!trimmed) throw new HttpError(422, 'rootDir não pode estar vazio');
  const resolved = resolve(expandHome(trimmed));
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new HttpError(422, `pasta não encontrada: ${rootDir}`);
  }
  return resolved;
}

function writeConfigRoute(body: unknown, ctx: WriteContext): WriteReply {
  const raw = requireObject(body);
  const patch: UserConfigPatch = {};
  let touched = false;

  if (raw.rootDir !== undefined) {
    patch.rootDir = resolveConfigRoot(raw.rootDir);
    touched = true;
  }

  for (const key of ['onboardingDone', 'railCollapsed', 'openAtLogin'] as const) {
    if (raw[key] !== undefined) {
      if (typeof raw[key] !== 'boolean') throw new HttpError(400, `${key} deve ser booleano`);
      patch[key] = raw[key];
      touched = true;
    }
  }

  const theme = enumField<ThemeMode>(raw, 'theme', THEME_MODES);
  if (theme !== undefined) {
    patch.theme = theme;
    touched = true;
  }
  const editor = enumField<EditorKind>(raw, 'editor', EDITORS);
  if (editor !== undefined) {
    patch.editor = editor;
    touched = true;
  }
  const terminal = enumField<TerminalKind>(raw, 'terminal', TERMINALS);
  if (terminal !== undefined) {
    patch.terminal = terminal;
    touched = true;
  }

  if (raw.wipLimit !== undefined) {
    if (!raw.wipLimit || typeof raw.wipLimit !== 'object' || Array.isArray(raw.wipLimit)) {
      throw new HttpError(400, 'wipLimit deve ser um objeto');
    }
    const wip = raw.wipLimit as Record<string, unknown>;
    const wipPatch: Partial<WipLimit> = {};
    for (const key of ['foco', 'ativo'] as const) {
      const value = wip[key];
      if (value !== undefined) {
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new HttpError(400, `wipLimit.${key} deve ser número`);
        }
        if (!Number.isInteger(value) || value < 1) {
          throw new HttpError(422, `wipLimit.${key} deve ser inteiro maior ou igual a 1`);
        }
        wipPatch[key] = value;
      }
    }
    if (!Object.keys(wipPatch).length) throw new HttpError(400, 'wipLimit vazio: envie foco e/ou ativo');
    patch.wipLimit = wipPatch;
    touched = true;
  }

  if (!touched) throw new HttpError(400, 'nada a gravar');

  const updated = updateUserConfig(patch, ctx.configDir, ctx.env);
  if (patch.rootDir !== undefined && resolve(updated.rootDir) !== resolve(ctx.root)) {
    ctx.setRoot?.(updated.rootDir);
  }
  ctx.onConfigChange?.(updated);
  return { status: 200, body: { ...updated, defaultRootDir: defaultRootDir() } };
}

function decodeSegment(raw: string): string | null {
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return value && !/[/\\\0]/.test(value) ? value : null;
}

/**
 * Commita só o arquivo `path` (relativo à raiz, com `/`) sobre `HEAD`, montando a árvore num index temporário: o que
 * estiver no index do usuário não vai junto, e os hooks de commit não rodam (o `prepare-commit-msg` poria o trailer da
 * fase ativa num commit que não é entrega). O index real passa a ter o arquivo como commitado. Devolve o hash.
 */
export function commitPlanFile(root: string, path: string, message: string): string {
  if (!hasCommits(root)) throw new HttpError(409, 'repositório sem commits');
  if (!git(['status', '--porcelain', '--', path], root).trim()) throw new HttpError(409, 'o plano não tem alteração sem commit');

  const gitDir = git(['rev-parse', '--absolute-git-dir'], root).trim();
  const head = git(['rev-parse', 'HEAD'], root).trim();
  const blob = git(['hash-object', '-w', '--', path], root).trim();
  const mode = /^(\d{6}) /.exec(git(['ls-files', '-s', '--', path], root))?.[1] ?? '100644';
  const index = join(gitDir, 'BUILDERDEV_INDEX');
  const msgFile = join(gitDir, 'BUILDERDEV_MSG');
  try {
    const withIndex = (args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_INDEX_FILE: index } });
    withIndex(['read-tree', head]);
    withIndex(['update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`]);
    const tree = withIndex(['write-tree']).trim();
    writeFileSync(msgFile, `${message}\n`);
    const hash = git(['commit-tree', tree, '-p', head, '-F', msgFile], root).trim();
    git(['update-ref', '-m', `builderdev dashboard: ${message}`, 'HEAD', hash, head], root);
    git(['update-index', '--add', '--cacheinfo', `${mode},${blob},${path}`], root);
    return hash;
  } catch (err) {
    if (err instanceof GitError) throw err;
    throw new GitError(`git: ${(err as Error).message}`, []);
  } finally {
    rmSync(index, { force: true });
    rmSync(msgFile, { force: true });
  }
}
