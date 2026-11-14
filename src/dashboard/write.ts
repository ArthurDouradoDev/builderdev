// Rotas de escrita do painel. O painel escreve só o que é decisão do humano ou intenção do plano: aprovar e rejeitar
// fases entregues (as mesmas funções do `builderdev approve`/`reject`) e mudar a meta e a prioridade do plano. Status
// continua derivado do git; nada aqui grava status. A proteção (Host, Origin e token) fica em server.ts.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { git, GitError, hasCommits } from '../git/log';
import { approvePhases, assertHuman, rejectPhase } from '../plan/approve';
import { type MetaPatch, setPlanMeta } from '../plan/edit';
import { ProjectError, findPhase, findPlan } from '../plan/find';
import { findProject } from './scan';

export interface WriteReply {
  status: number;
  body: unknown;
}

export interface WriteContext {
  /** Raiz da varredura: o projeto só é aceito se for uma pasta dela. */
  root: string;
  /** Ambiente de quem subiu o servidor; dentro de uma sessão de agente, aprovar e rejeitar são recusados. */
  env: NodeJS.ProcessEnv;
  now?: () => Date;
}

// /api/projects/<p>/plans/<id>/phases/<f>/(approve|reject) e /api/projects/<p>/plans/<id>/meta[/commit].
const WRITE_ROUTE = /^\/api\/projects\/([^/]+)\/plans\/([^/]+)\/(?:phases\/([^/]+)\/(approve|reject)|(meta)(\/commit)?)\/?$/;

/** `true` quando `pathname` é uma rota de escrita (para responder 405 a um GET nela). */
export const isWriteRoute = (pathname: string) => WRITE_ROUTE.test(pathname);

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Atende um `POST` já autorizado. Devolve `null` quando `pathname` não é rota de escrita. Projeto fora da varredura,
 * plano ou fase inexistente: 404. Fase que não está entregue: 409. Corpo inválido: 400. Meta inválida: 422.
 */
export async function writeRoute(pathname: string, body: unknown, ctx: WriteContext): Promise<WriteReply | null> {
  const m = WRITE_ROUTE.exec(pathname);
  if (!m) return null;
  try {
    const [name, planId, phaseId] = [decodeSegment(m[1]!), decodeSegment(m[2]!), m[3] === undefined ? undefined : decodeSegment(m[3])];
    if (name === null || planId === null || phaseId === null) throw new HttpError(404, 'rota inválida');
    const project = await findProject(ctx.root, name);
    if (!project) throw new HttpError(404, `projeto "${name}" não encontrado na raiz`);
    if (project.kind !== 'builderdev') throw new HttpError(404, `"${name}" não usa o BuilderDev`);
    const entry = lookup(() => findPlan(project.path, planId));

    if (phaseId !== undefined) {
      lookup(() => findPhase(entry, phaseId));
      const ref = `${entry.id}/${phaseId}`;
      human(m[4] === 'approve' ? 'aprovar fase' : 'rejeitar fase', ctx.env);
      if (m[4] === 'approve') {
        const result = conflict(() => approvePhases(project.path, ref, { env: ctx.env }));
        return { status: 200, body: { refs: result.refs, hash: result.hash } };
      }
      const motivo = field(body, 'motivo');
      if (typeof motivo !== 'string' || !motivo.trim()) throw new HttpError(400, 'diga o motivo da rejeição');
      const result = conflict(() => rejectPhase(project.path, ref, motivo, { env: ctx.env, now: ctx.now?.() }));
      return { status: 200, body: { ref: result.ref, note: result.note } };
    }

    if (m[6]) {
      const hash = commitPlanFile(project.path, entry.path, `docs: meta do plano ${entry.id}`);
      return { status: 200, body: { hash } };
    }

    const patch: MetaPatch = {};
    for (const key of ['priority', 'target'] as const) {
      const value = field(body, key);
      if (value !== undefined && value !== null && typeof value !== 'string') throw new HttpError(400, `${key} deve ser texto ou null`);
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
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { error: err.message } };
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

/** Recusa de quem não pode decidir vira 403, com a explicação. */
function human(action: string, env: NodeJS.ProcessEnv): void {
  try {
    assertHuman(action, env);
  } catch (err) {
    if (err instanceof ProjectError) throw new HttpError(403, err.message);
    throw err;
  }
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

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>)[key] : undefined;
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
