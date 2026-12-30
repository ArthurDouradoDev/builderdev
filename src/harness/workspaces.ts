// Gerenciamento de worktrees isoladas do host. Cada trabalho ganha uma branch e uma worktree exclusivas dentro de uma
// raiz autorizada, sem tocar no índice nem nas alterações não commitadas do clone original do usuário.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  type RepoAnchor, type UnversionedDevReport, type WorktreeInspect,
  branchExists, createExclusiveWorktree, inspectRepository, inspectWorktree,
  isCommitIntegrated, isValidBranchName, listDevUnversioned, listWorktreePaths, removeExclusiveWorktree,
} from '../git/worktree';
import { findProjectRoot, listPlans, ProjectError } from '../plan/find';
import { readState, startPhase, writeState, type ActiveState } from '../state';
import type { Task } from '../tasks/schema';
import { submitPilotTaskDelivery, updateTask, type UpdateTaskPatch } from '../tasks/store';
import { readUserConfig, resolveConfigDir, resolveWorktreeRoot } from '../user-config';
import type { WorkRef } from './contracts';
import { createIdentityRegistry } from './identity';
import type { Actor } from './policy';

const canonical = realpathSync.native;
const win32 = process.platform === 'win32';
const SHA_RE = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

const ALLOWED_DEV_PREFIXES = ['.dev/tasks/', '.dev/plans/', '.dev/memory/', '.dev/errors/', '.dev/refs/'];
const ALLOWED_DEV_EXACT = new Set(['.dev/builderdev.json', '.dev/CLAUDE.md']);
const CREDENTIAL_PATH_RE =
  /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.aws|\.ssh|credentials?(?:\.[^/]+)?|secrets?(?:\.[^/]+)?|tokens?(?:\.[^/]+)?|[^/]+\.(?:pem|key|p12|pfx|kdbx))$/i;

export type WorkspaceErrorCode =
  | 'invalid_path'
  | 'invalid_repo'
  | 'duplicate_creator'
  | 'duplicate_workspace'
  | 'not_found'
  | 'unclean_workspace'
  | 'unintegrated_workspace'
  | 'unauthorized_discard'
  | 'branch_advanced'
  | 'active_in_other_clone'
  | 'unsafe_context_file';

export class WorkspaceError extends ProjectError {
  constructor(readonly code: WorkspaceErrorCode, message: string) {
    super(message);
    this.name = 'WorkspaceError';
  }
}

export type WorkspaceState = 'active' | 'interrupted' | 'removed' | 'discarded';

export interface WorkspaceRecord {
  id: string;
  attemptId: string;
  projectId: string;
  canonicalRoot: string;
  work: WorkRef;
  adapter: string;
  creatorOwner: 'host' | 'adapter';
  worktreePath: string;
  authorizedRoot: string;
  branch: string;
  baseBranch: string | null;
  baseSha: string;
  state: WorkspaceState;
  interruptReason: string | null;
  selectedContextFiles: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorktreeCreator {
  adapter: string;
  owner: 'host' | 'adapter';
  create(spec: { repoRoot: string; worktreePath: string; branch: string; baseSha: string }): void;
  remove(spec: { repoRoot: string; worktreePath: string; branch: string; force: boolean }): void;
}

export interface SelectedContext {
  unversionedDev: UnversionedDevReport;
  selectedFiles: Array<{ path: string; bytes: number; digest: string }>;
  filesContent: Array<{ path: string; content: string }>;
}

export interface WorkspaceInspection {
  workspace: WorkspaceRecord;
  exists: boolean;
  inspect: WorktreeInspect | null;
  integrated: boolean;
  activePhase: ActiveState | null;
  recovery: {
    preserved: boolean;
    hasChanges: boolean;
    commitsAhead: number;
    worktreePath: string;
    branch: string;
    baseSha: string;
    diff: string;
    untracked: string[];
    hint: string;
  };
}

export interface CreateWorkspaceInput {
  attemptId?: string;
  repoDir: string;
  work: WorkRef;
  adapter?: string;
  /** Fixa um SHA específico já resolvido; se omitido, usa o HEAD atual. */
  baseSha?: string;
  /** Se informado, recusa quando o HEAD atual da branch avançou além desse SHA. */
  expectedBaseSha?: string;
  /** Caminhos relativos dentro de `.dev/` selecionados explicitamente para o contexto. */
  selectedDevFiles?: readonly string[];
  /** Quando `true`, materializa apenas os `selectedDevFiles` na worktree sem copiar `.dev/.local/` nem credenciais. */
  stageSelectedDevFiles?: boolean;
}

export interface RemoveWorkspaceOptions {
  mode?: 'integrated' | 'discard';
  targetBranch?: string;
  actor?: Actor;
  confirmed?: boolean;
  reason?: string;
}

interface RegistryFile {
  version: 1;
  workspaces: Record<string, WorkspaceRecord>;
}

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

function within(parent: string, candidate: string): boolean {
  const rel = relative(parent, candidate);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function samePath(a: string, b: string): boolean {
  const na = win32 ? resolve(a).toLowerCase() : resolve(a);
  const nb = win32 ? resolve(b).toLowerCase() : resolve(b);
  return na === nb;
}

function sanitizeSegment(raw: string): string {
  const clean = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return (clean || 'trabalho').slice(0, 40);
}

function workSlug(work: WorkRef): string {
  return work.kind === 'task'
    ? sanitizeSegment(work.taskId)
    : sanitizeSegment(`${work.planId}-${work.phaseId}`);
}

/** Confere todos os segmentos abaixo de `base` até `target`, recusando links simbólicos e escapes. */
function assertContainedNoSymlinks(base: string, target: string): void {
  if (base.includes('\0') || target.includes('\0')) {
    throw new WorkspaceError('invalid_path', 'Caminho contém caractere nulo.');
  }
  let realBase: string;
  try {
    realBase = canonical(base);
  } catch {
    throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees não pôde ser resolvida.');
  }
  const resolvedBase = resolve(base);
  const resolvedTarget = resolve(target);
  const rel = relative(resolvedBase, resolvedTarget);
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) {
    throw new WorkspaceError('invalid_path', 'Destino fora da raiz autorizada pelo host.');
  }

  let cursor = resolvedBase;
  for (const part of rel.split(sep).filter(Boolean)) {
    cursor = join(cursor, part);
    let stat;
    try {
      stat = lstatSync(cursor);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw new WorkspaceError('invalid_path', 'Destino de worktree inacessível.');
    }
    if (stat.isSymbolicLink()) {
      throw new WorkspaceError('invalid_path', 'Link simbólico não permitido no caminho da worktree.');
    }
    try {
      if (!within(realBase, canonical(cursor))) {
        throw new WorkspaceError('invalid_path', 'Destino resolve para fora da raiz autorizada.');
      }
    } catch (err) {
      if (err instanceof WorkspaceError) throw err;
      throw new WorkspaceError('invalid_path', 'Link inválido no caminho da worktree.');
    }
  }
}

/** Valida e garante a raiz autorizada para worktrees, sempre isolada do repositório original. */
export function resolveAuthorizedWorktreeRoot(rawRoot: string, repoRoot: string): string {
  if (!rawRoot || rawRoot.includes('\0') || !isAbsolute(rawRoot)) {
    throw new WorkspaceError('invalid_path', 'A raiz de worktrees precisa ser um caminho absoluto válido.');
  }
  const resolvedRoot = resolve(rawRoot);
  const realRepo = canonical(repoRoot);

  // Antes de criar qualquer pasta, confere o ancestral existente mais próximo para nunca atravessar um link para fora/dentro do repo.
  let probe = resolvedRoot;
  while (!existsSync(probe)) {
    const parent = dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  if (existsSync(probe)) {
    const probeStat = lstatSync(probe);
    if (probeStat.isSymbolicLink() && samePath(probe, resolvedRoot)) {
      throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees deve ser uma pasta real, sem link simbólico.');
    }
    const realProbe = canonical(probe);
    if (samePath(realProbe, realRepo) || within(realRepo, realProbe)) {
      throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees não pode estar dentro do repositório.');
    }
  }

  if (existsSync(resolvedRoot)) {
    let st;
    try {
      st = lstatSync(resolvedRoot);
    } catch {
      throw new WorkspaceError('invalid_path', 'Raiz autorizada de worktrees inacessível.');
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees deve ser uma pasta real, sem link simbólico.');
    }
  } else {
    mkdirSync(resolvedRoot, { recursive: true, mode: 0o700 });
  }

  const realRoot = canonical(resolvedRoot);
  if (samePath(realRoot, realRepo) || within(realRepo, realRoot) || within(realRoot, realRepo)) {
    throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees não pode coincidir nem conter ou estar dentro do repositório.');
  }
  if (existsSync(join(realRoot, '.git'))) {
    throw new WorkspaceError('invalid_path', 'A raiz autorizada de worktrees não pode ser um repositório Git.');
  }
  return realRoot;
}

/** Valida que um caminho relativo pode ser incluído no contexto selecionado (apenas `.dev/`, sem `.dev/.local/` nem credenciais). */
export function assertSafeContextRelPath(repoRoot: string, rawRel: string): { rel: string; abs: string } {
  if (!rawRel || rawRel.includes('\0') || isAbsolute(rawRel) || rawRel.startsWith('-')) {
    throw new WorkspaceError('unsafe_context_file', `Caminho de contexto inválido: ${rawRel}`);
  }
  const rel = rawRel.replaceAll('\\', '/').replace(/^\.\//, '');
  if (rel.split('/').some((part) => part === '..' || part === '.' || !part)) {
    throw new WorkspaceError('unsafe_context_file', `Travessia não permitida no caminho de contexto: ${rawRel}`);
  }
  if (rel === '.dev/.local' || rel.startsWith('.dev/.local/') || rel.startsWith('.git/') || rel === '.git') {
    throw new WorkspaceError('unsafe_context_file', `Pasta local ou Git não pode ser copiada para a worktree: ${rel}`);
  }
  if (CREDENTIAL_PATH_RE.test(rel)) {
    throw new WorkspaceError('unsafe_context_file', `Arquivo sensível ou credencial recusado no contexto: ${rel}`);
  }
  const allowed = ALLOWED_DEV_EXACT.has(rel) || ALLOWED_DEV_PREFIXES.some((prefix) => rel.startsWith(prefix));
  if (!allowed) {
    throw new WorkspaceError('unsafe_context_file', `Apenas arquivos selecionados de .dev/ podem ser incluídos no contexto: ${rel}`);
  }

  const abs = resolve(repoRoot, rel);
  if (!within(repoRoot, abs)) {
    throw new WorkspaceError('unsafe_context_file', `Arquivo fora do repositório: ${rel}`);
  }

  let st;
  try {
    st = lstatSync(abs);
  } catch {
    throw new WorkspaceError('unsafe_context_file', `Arquivo de contexto não encontrado: ${rel}`);
  }
  if (st.isSymbolicLink() || !st.isFile() || st.nlink > 1) {
    throw new WorkspaceError('unsafe_context_file', `Arquivo de contexto deve ser arquivo comum, sem links: ${rel}`);
  }
  let realFile: string;
  try {
    realFile = canonical(abs);
  } catch {
    throw new WorkspaceError('unsafe_context_file', `Não foi possível resolver o caminho do arquivo de contexto: ${rel}`);
  }
  if (!within(repoRoot, realFile) || !samePath(abs, realFile)) {
    throw new WorkspaceError('unsafe_context_file', `Link detectado ao longo do caminho de contexto: ${rel}`);
  }
  return { rel, abs };
}

/** Identifica `.dev` não versionado e lê apenas os arquivos explicitamente selecionados e seguros. */
export function selectWorkspaceContext(
  repoRoot: string,
  selectedDevFiles: readonly string[] = [],
): SelectedContext {
  const realRepo = canonical(repoRoot);
  const unversionedDev = listDevUnversioned(realRepo);
  const seen = new Set<string>();
  const selectedFiles: SelectedContext['selectedFiles'] = [];
  const filesContent: SelectedContext['filesContent'] = [];

  for (const raw of selectedDevFiles) {
    const { rel, abs } = assertSafeContextRelPath(realRepo, raw);
    if (seen.has(rel)) continue;
    seen.add(rel);
    const buf = readFileSync(abs);
    selectedFiles.push({ path: rel, bytes: buf.byteLength, digest: sha256(buf) });
    filesContent.push({ path: rel, content: buf.toString('utf8') });
  }

  return { unversionedDev, selectedFiles, filesContent };
}

/** Criador padrão de worktree do host usando Git nativo. */
export function createGitWorktreeCreator(adapter: string): WorktreeCreator {
  return {
    adapter,
    owner: 'host',
    create: ({ repoRoot, worktreePath, branch, baseSha }) => createExclusiveWorktree(repoRoot, { worktreePath, branch, baseSha }),
    remove: ({ repoRoot, worktreePath, branch, force }) => removeExclusiveWorktree(repoRoot, { worktreePath, branch, force }),
  };
}

export interface WorkspaceManagerOptions {
  configDir?: string;
  env?: NodeJS.ProcessEnv;
  worktreeRoot?: string;
  now?: () => Date;
}

export function createWorkspaceManager(options: WorkspaceManagerOptions = {}) {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const identities = createIdentityRegistry({ configDir: options.configDir, env });
  const creators = new Map<string, WorktreeCreator>();

  for (const defaultAdapter of ['t3-code', 'acp', 'host']) {
    creators.set(defaultAdapter, createGitWorktreeCreator(defaultAdapter));
  }

  function registryFile(): string {
    return join(resolveConfigDir(options.configDir, env), 'harness', 'workspaces.json');
  }

  function loadRegistry(): RegistryFile {
    const file = registryFile();
    if (!existsSync(file)) return { version: 1, workspaces: {} };
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/u, '')) as Partial<RegistryFile>;
      if (parsed.version !== 1 || !parsed.workspaces || typeof parsed.workspaces !== 'object' || Array.isArray(parsed.workspaces)) {
        return { version: 1, workspaces: {} };
      }
      return { version: 1, workspaces: { ...parsed.workspaces } };
    } catch {
      return { version: 1, workspaces: {} };
    }
  }

  function saveRegistry(reg: RegistryFile): void {
    const file = registryFile();
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(tmp, `${JSON.stringify(reg, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(tmp, file);
      try { chmodSync(file, 0o600); } catch { /* ACL do Windows */ }
    } finally {
      rmSync(tmp, { force: true });
    }
  }

  function configuredWorktreeRoot(): string {
    if (options.worktreeRoot) return options.worktreeRoot;
    const cfg = readUserConfig(options.configDir, env);
    return resolveWorktreeRoot(cfg, options.configDir, env);
  }

  function requireWorkspace(id: string): { reg: RegistryFile; ws: WorkspaceRecord } {
    const reg = loadRegistry();
    const ws = reg.workspaces[id];
    if (!ws) throw new WorkspaceError('not_found', 'Área de trabalho gerenciada não encontrada.');
    return { reg, ws };
  }

  function canonicalProjectFor(ws: WorkspaceRecord): string {
    const rootDir = dirname(ws.canonicalRoot);
    const located = identities.locate(ws.projectId, rootDir);
    if (located && samePath(located.path, ws.canonicalRoot)) return located.path;
    const resolved = identities.resolve(ws.canonicalRoot);
    if (!resolved || resolved.id !== ws.projectId) {
      throw new WorkspaceError('invalid_repo', 'O projeto canônico associado a esta worktree não confere.');
    }
    return resolved.path;
  }

  function getCreator(adapter: string): WorktreeCreator {
    const creator = creators.get(adapter);
    if (!creator) {
      throw new WorkspaceError('invalid_repo', `Nenhum criador de worktree registrado para o adaptador ${adapter}.`);
    }
    return creator;
  }

  return {
    /** Registra o único criador de worktree permitido para um adaptador. Recusa duplicata. */
    registerCreator(creator: WorktreeCreator): void {
      if (creators.has(creator.adapter)) {
        throw new WorkspaceError('duplicate_creator', `O adaptador ${creator.adapter} já possui um criador de worktree registrado.`);
      }
      creators.set(creator.adapter, creator);
    },

    /** Substitui ou registra em testes antes de criar; ainda impede dois criadores no mesmo ciclo sem replace explícito. */
    hasCreator(adapter: string): boolean {
      return creators.has(adapter);
    },

    /** Lista e identifica `.dev` não versionado no clone original sem alterar nada. */
    identifyUnversionedDev(repoDir: string): UnversionedDevReport {
      const anchor = inspectRepository(repoDir, env);
      return listDevUnversioned(anchor.repoRoot);
    },

    /** Fixa repositório, branch e SHA base do clone original. */
    anchorRepository(repoDir: string): RepoAnchor & { projectId: string } {
      let anchor: RepoAnchor;
      try {
        anchor = inspectRepository(repoDir, env);
      } catch (err) {
        if (err instanceof WorkspaceError) throw err;
        throw new WorkspaceError('invalid_repo', (err as Error).message);
      }
      const identity = identities.resolve(anchor.repoRoot);
      if (!identity) {
        throw new WorkspaceError('invalid_repo', 'Não foi possível atribuir identidade estável ao repositório.');
      }
      return { ...anchor, projectId: identity.id };
    },

    /** Cria branch e worktree exclusivas na raiz autorizada, com contexto selecionado e estado por clone. */
    createWorkspace(input: CreateWorkspaceInput): WorkspaceRecord {
      const anchor = this.anchorRepository(input.repoDir);
      if (input.expectedBaseSha && input.expectedBaseSha !== anchor.baseSha) {
        throw new WorkspaceError('branch_advanced', 'A branch original avançou após a prévia. Revise antes de criar a worktree.');
      }
      const baseSha = input.baseSha ?? anchor.baseSha;
      if (!SHA_RE.test(baseSha)) {
        throw new WorkspaceError('invalid_repo', 'SHA base inválido.');
      }

      const attemptId = input.attemptId ?? randomUUID();
      const adapter = input.adapter ?? 'host';
      const creator = getCreator(adapter);
      const reg = loadRegistry();
      if (Object.values(reg.workspaces).some((w) => w.attemptId === attemptId && (w.state === 'active' || w.state === 'interrupted'))) {
        throw new WorkspaceError('duplicate_workspace', 'Esta tentativa já possui uma worktree reservada.');
      }

      if (input.work.kind === 'phase') {
        const phaseWork = input.work;
        const cloneRoots = listWorktreePaths(anchor.repoRoot);
        const existingState = cloneRoots.find((dir) => {
          const st = readState(dir);
          return st && st.plan === phaseWork.planId && st.phase === phaseWork.phaseId;
        });
        if (existingState) {
          throw new WorkspaceError('active_in_other_clone', `A fase ${phaseWork.planId}/${phaseWork.phaseId} já está ativa em outro clone.`);
        }
      }

      const authRoot = resolveAuthorizedWorktreeRoot(configuredWorktreeRoot(), anchor.repoRoot);
      const context = selectWorkspaceContext(anchor.repoRoot, input.selectedDevFiles ?? []);

      const shortAttempt = attemptId.slice(0, 8);
      const slug = workSlug(input.work);
      const projectFolder = join(authRoot, anchor.projectId);
      assertContainedNoSymlinks(authRoot, projectFolder);
      mkdirSync(projectFolder, { recursive: true, mode: 0o700 });

      let worktreePath = join(projectFolder, `${slug}-${shortAttempt}`);
      let branch = `bd/${anchor.projectId.slice(4, 12)}/${slug}/${shortAttempt}`;
      let suffix = 2;
      while (existsSync(worktreePath) || branchExists(anchor.repoRoot, branch)) {
        worktreePath = join(projectFolder, `${slug}-${shortAttempt}-${suffix}`);
        branch = `bd/${anchor.projectId.slice(4, 12)}/${slug}/${shortAttempt}-${suffix}`;
        suffix += 1;
      }
      if (!isValidBranchName(branch)) {
        throw new WorkspaceError('invalid_path', `Nome de branch inválido gerado para a worktree: ${branch}`);
      }
      assertContainedNoSymlinks(authRoot, worktreePath);

      creator.create({
        repoRoot: anchor.repoRoot,
        worktreePath,
        branch,
        baseSha,
      });

      try {
        if (input.stageSelectedDevFiles && context.filesContent.length > 0) {
          const realWt = canonical(worktreePath);
          for (const item of context.filesContent) {
            const dest = resolve(realWt, item.path);
            assertContainedNoSymlinks(realWt, dest);
            mkdirSync(dirname(dest), { recursive: true });
            writeFileSync(dest, item.content, 'utf8');
          }
        }

        if (input.work.kind === 'phase') {
          const phaseWork = input.work;
          const timestamp = now();
          const hasPlanInWorktree = listPlans(worktreePath).some((p) => p.id === phaseWork.planId);
          if (hasPlanInWorktree) {
            startPhase(worktreePath, `${phaseWork.planId}/${phaseWork.phaseId}`, {
              now: timestamp,
              otherRoots: listWorktreePaths(anchor.repoRoot),
            });
          } else {
            writeState(worktreePath, { plan: phaseWork.planId, phase: phaseWork.phaseId, startedAt: timestamp.toISOString() });
          }
        }

        const stamp = now().toISOString();
        const record: WorkspaceRecord = {
          id: `wks_${randomBytes(12).toString('hex')}`,
          attemptId,
          projectId: anchor.projectId,
          canonicalRoot: anchor.repoRoot,
          work: input.work,
          adapter,
          creatorOwner: creator.owner,
          worktreePath: canonical(worktreePath),
          authorizedRoot: authRoot,
          branch,
          baseBranch: anchor.baseBranch,
          baseSha,
          state: 'active',
          interruptReason: null,
          selectedContextFiles: context.selectedFiles.map((f) => f.path),
          createdAt: stamp,
          updatedAt: stamp,
        };
        reg.workspaces[record.id] = record;
        saveRegistry(reg);
        return record;
      } catch (err) {
        try {
          creator.remove({ repoRoot: anchor.repoRoot, worktreePath, branch, force: true });
        } catch { /* melhor esforço para não deixar área órfã numa falha de criação */ }
        throw err;
      }
    },

    getWorkspace(id: string): WorkspaceRecord | null {
      return loadRegistry().workspaces[id] ?? null;
    },

    findByAttempt(attemptId: string): WorkspaceRecord | null {
      return Object.values(loadRegistry().workspaces).find((w) => w.attemptId === attemptId) ?? null;
    },

    listWorkspaces(filter?: { projectId?: string; state?: WorkspaceState }): WorkspaceRecord[] {
      return Object.values(loadRegistry().workspaces).filter((w) =>
        (filter?.projectId === undefined || w.projectId === filter.projectId) &&
        (filter?.state === undefined || w.state === filter.state));
    },

    /** Inspeciona a worktree gerenciada, preservando diff e caminho de recuperação em interrupções. */
    inspectWorkspace(id: string, targetBranch?: string): WorkspaceInspection {
      const { ws } = requireWorkspace(id);
      const exists = existsSync(ws.worktreePath);
      if (!exists) {
        return {
          workspace: ws,
          exists: false,
          inspect: null,
          integrated: false,
          activePhase: null,
          recovery: {
            preserved: false,
            hasChanges: false,
            commitsAhead: 0,
            worktreePath: ws.worktreePath,
            branch: ws.branch,
            baseSha: ws.baseSha,
            diff: '',
            untracked: [],
            hint: 'A pasta da worktree não está mais no disco.',
          },
        };
      }

      const inspect = inspectWorktree(ws.worktreePath, ws.baseSha);
      const targetRef = targetBranch ?? ws.baseBranch ?? ws.baseSha;
      const integrated = isCommitIntegrated(ws.canonicalRoot, inspect.headSha, targetRef);
      const activePhase = readState(ws.worktreePath);
      const hasChanges = !inspect.clean || inspect.commitsAhead > 0;

      return {
        workspace: ws,
        exists: true,
        inspect,
        integrated,
        activePhase,
        recovery: {
          preserved: true,
          hasChanges,
          commitsAhead: inspect.commitsAhead,
          worktreePath: ws.worktreePath,
          branch: ws.branch,
          baseSha: ws.baseSha,
          diff: inspect.diff,
          untracked: inspect.untracked,
          hint: hasChanges
            ? `Alterações preservadas na branch ${ws.branch} em ${ws.worktreePath}; revise o diff antes de integrar ou descartar.`
            : `Worktree limpa na branch ${ws.branch}.`,
        },
      };
    },

    /** Marca a worktree como interrompida sem apagar diff nem branch. */
    markInterrupted(id: string, reason = 'interrupted'): WorkspaceInspection {
      const { reg, ws } = requireWorkspace(id);
      if (ws.state === 'active') {
        reg.workspaces[id] = {
          ...ws,
          state: 'interrupted',
          interruptReason: reason,
          updatedAt: now().toISOString(),
        };
        saveRegistry(reg);
      }
      return this.inspectWorkspace(id);
    },

    /** Atualiza tarefa exclusivamente pelo núcleo no projeto canônico associado à worktree. */
    updateCanonicalTask(id: string, taskId: string, patch: UpdateTaskPatch, opts?: Parameters<typeof updateTask>[3]): Task {
      const { ws } = requireWorkspace(id);
      const root = canonicalProjectFor(ws);
      return updateTask(root, taskId, patch, { ...opts, env: opts?.env ?? env });
    },

    /** Registra entrega de tarefa do piloto exclusivamente pelo núcleo no projeto canônico. */
    deliverCanonicalTask(
      id: string,
      taskId: string,
      delivery: { attemptId: string; summary: string; evidence: string },
      opts: Parameters<typeof submitPilotTaskDelivery>[3],
    ): Task {
      const { ws } = requireWorkspace(id);
      if (ws.attemptId !== delivery.attemptId) {
        throw new WorkspaceError('invalid_repo', 'A tentativa informada não corresponde à worktree gerenciada.');
      }
      const root = canonicalProjectFor(ws);
      return submitPilotTaskDelivery(root, taskId, delivery, { ...opts, env: opts.env ?? env });
    },

    /**
     * Remove apenas uma área gerenciada pelo host que esteja limpa e comprovadamente integrada, ou descartada mediante
     * autorização explícita de um ator humano.
     */
    removeWorkspace(id: string, opts: RemoveWorkspaceOptions = {}): WorkspaceRecord {
      const { reg, ws } = requireWorkspace(id);
      const mode = opts.mode ?? 'integrated';
      const authRoot = resolveAuthorizedWorktreeRoot(ws.authorizedRoot, ws.canonicalRoot);

      if (!within(authRoot, ws.worktreePath) || samePath(authRoot, ws.worktreePath)) {
        throw new WorkspaceError('invalid_path', 'Recusado: a worktree registrada está fora da raiz autorizada pelo host.');
      }
      if (existsSync(ws.worktreePath)) {
        assertContainedNoSymlinks(authRoot, ws.worktreePath);
      }

      const creator = getCreator(ws.adapter);

      if (mode === 'discard') {
        if (opts.actor?.kind !== 'user' || opts.confirmed !== true || !opts.reason?.trim()) {
          throw new WorkspaceError(
            'unauthorized_discard',
            'Descartar uma worktree com alterações exige ator humano, confirmação e motivo explícito.',
          );
        }
        creator.remove({ repoRoot: ws.canonicalRoot, worktreePath: ws.worktreePath, branch: ws.branch, force: true });
        const updated: WorkspaceRecord = { ...ws, state: 'discarded', updatedAt: now().toISOString() };
        reg.workspaces[id] = updated;
        saveRegistry(reg);
        return updated;
      }

      if (existsSync(ws.worktreePath)) {
        const inspect = inspectWorktree(ws.worktreePath, ws.baseSha);
        if (!inspect.clean) {
          throw new WorkspaceError(
            'unclean_workspace',
            'A worktree tem alterações não commitadas. Integre ou autorize o descarte explícito antes de remover.',
          );
        }
        const targetRef = opts.targetBranch ?? ws.baseBranch ?? ws.baseSha;
        if (!isCommitIntegrated(ws.canonicalRoot, inspect.headSha, targetRef)) {
          throw new WorkspaceError(
            'unintegrated_workspace',
            `Os commits da branch ${ws.branch} ainda não estão integrados em ${targetRef}.`,
          );
        }
      }

      creator.remove({ repoRoot: ws.canonicalRoot, worktreePath: ws.worktreePath, branch: ws.branch, force: false });
      const updated: WorkspaceRecord = { ...ws, state: 'removed', updatedAt: now().toISOString() };
      reg.workspaces[id] = updated;
      saveRegistry(reg);
      return updated;
    },
  };
}

export type WorkspaceManager = ReturnType<typeof createWorkspaceManager>;

/** Helper conveniente para testes e diagnósticos: encontra o projeto raiz a partir de qualquer subpasta ou worktree. */
export { findProjectRoot };
