import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import pkg from '../../package.json' with { type: 'json' };
import { type Actor, actorFromEnv } from '../harness/policy';
import { type HarnessService, type PilotRunnerFactory, createHarnessService } from '../harness/service';
import { ProjectError } from '../plan/find';
import { listTasks } from '../tasks/store';
import { type UserConfig, defaultRootDir, readUserConfig, resolveConfigDir } from '../user-config';
import { handleV1, isV1Path } from './api-v1';
import { type PlanSummary, gitRepoStamp } from './builderdev';
import { planView } from './plan-view';
import { memoryView } from './memory-view';
import { agentsView } from './agents-view';
import { capabilitiesView } from './capabilities-view';
import { type Project, type Scan, findProject, listBuilderdevProjects, scanProject, scanRoot } from './scan';
import { TASKS_ORDER_ROUTE, isWriteRoute, writeRoute } from './write';

export const DEFAULT_PORT = 4317;
const HOST = '127.0.0.1';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

export interface ServerOptions {
  /** Pasta cujas subpastas são os projetos. */
  root: string;
  /** 0 escolhe uma porta livre. */
  port: number;
  /** Pasta com `index.html` e os arquivos da UI. */
  uiDir: string;
  /** Ambiente de quem sobe o servidor; padrão `process.env`. Dentro de uma sessão de agente, aprovar é recusado. */
  env?: NodeJS.ProcessEnv;
  /** Pasta do `config.json` do usuário (no Electron, `app.getPath('userData')`); `BUILDERDEV_CONFIG_DIR` tem precedência. */
  configDir?: string;
  /** Chamado depois que `POST /api/config` grava uma alteração válida. */
  onConfigChange?: (config: UserConfig) => void;
  /** Chamado depois que uma rota de escrita grava uma alteração válida (ex.: aprovação/tarefa). */
  onWrite?: (event: { pathname: string }) => void;
  /** Executor do harness. Só quem embute o servidor escolhe; a API nunca recebe isso de um cliente. */
  harness?: { runner?: PilotRunnerFactory };
  /**
   * Credenciais extras que só a API v1 aceita, cada uma com o ator que o host lhe atribui (o pareamento da f16 as
   * cria). O painel e as rotas anteriores continuam aceitando apenas o token da página.
   */
  credentials?: ReadonlyArray<{ token: string; actor: Actor }>;
}

export interface DashboardServer {
  url: string;
  port: number;
  /** Token desta execução, entregue na página; todo `POST` precisa dele. */
  token: string;
  server: Server;
  /** Varredura da raiz; pedidos simultâneos dividem a mesma. */
  scan(): Promise<Scan>;
  /** Atualiza a raiz varrida pelo servidor e descarta qualquer varredura pendente. */
  setRoot(newRoot: string): void;
  close(): Promise<void>;
}

/** Sobe o painel em 127.0.0.1. Rejeita com o erro do `listen` (ex.: `EADDRINUSE`). */
export async function startServer({
  root,
  port,
  uiDir,
  env = process.env,
  configDir,
  onConfigChange,
  onWrite,
  harness,
  credentials = [],
}: ServerOptions): Promise<DashboardServer> {
  const ui = resolve(uiDir);
  const token = randomBytes(24).toString('base64url');
  let currentRoot = resolve(root);
  let pending: Promise<Scan> | null = null;
  let lastScan: { value: Scan; at: number } | null = null;
  let scanGen = 0;

  // Cache SWR para /api/projects: serve imediatamente se recente e revalida em background quando envelhece.
  const SCAN_FRESH_MS = 10_000;
  const SCAN_STALE_MS = 60_000;
  const scanSnapshotFile = (): string | null => {
    try { return join(resolveConfigDir(configDir, env), 'last-scan-v1.json'); }
    catch { return null; }
  };

  // Carrega o último snapshot em disco (se for da mesma pasta raiz) como stale para abertura instantânea.
  try {
    const snapFile = scanSnapshotFile();
    if (snapFile && existsSync(snapFile)) {
      const saved = JSON.parse(readFileSync(snapFile, 'utf8')) as Scan;
      if (saved && saved.root === currentRoot && Array.isArray(saved.projects)) {
        lastScan = { value: saved, at: 0 };
      }
    }
  } catch { /* snapshot opcional */ }

  const saveScanSnapshot = (result: Scan): void => {
    const snapFile = scanSnapshotFile();
    if (!snapFile) return;
    try {
      mkdirSync(dirname(snapFile), { recursive: true });
      writeFileSync(snapFile, JSON.stringify(result), 'utf8');
    } catch { /* snapshot opcional */ }
  };

  const planResponseCache = new Map<string, { stamp: string; at: number; body: string }>();

  const invalidateScan = () => {
    scanGen++;
    pending = null;
    lastScan = null;
    planResponseCache.clear();
  };

  const setRoot = (newRoot: string) => {
    currentRoot = resolve(newRoot);
    invalidateScan();
  };

  const runScan = (): Promise<Scan> => {
    if (!pending) {
      const gen = scanGen;
      pending = scanRoot(currentRoot)
        .then((result) => {
          if (gen === scanGen) {
            lastScan = { value: result, at: Date.now() };
            saveScanSnapshot(result);
          }
          return result;
        })
        .finally(() => {
          if (gen === scanGen) pending = null;
        });
    }
    return pending;
  };

  const scan = (fresh = false): Promise<Scan> => {
    if (!fresh && lastScan) {
      const age = Date.now() - lastScan.at;
      if (age < SCAN_FRESH_MS) return Promise.resolve(lastScan.value);
      if (lastScan.at === 0 || age < SCAN_STALE_MS) {
        if (!pending) {
          const gen = scanGen;
          setTimeout(() => { if (gen === scanGen && !pending) void runScan().catch(() => undefined); }, 300).unref();
        }
        return Promise.resolve(lastScan.value);
      }
    }
    return runScan();
  };
  // Uma escrita por vez: duas aprovações simultâneas disputariam o mesmo HEAD.
  let writing: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = writing.then(fn, fn);
    writing = run.catch(() => undefined);
    return run;
  };

  const service = createHarnessService({
    root: () => currentRoot,
    projects: async () =>
      (await scan()).projects.map(({ name, path, kind, lastActivity }) => ({ name, path, kind, lastActivity })),
    configDir,
    env,
    version: pkg.version,
    runner: harness?.runner,
  });

  let actualPort = port;
  const server = createServer((req, res) => {
    handle(req, res, {
      service,
      credentials,
      getRoot: () => currentRoot,
      setRoot,
      configDir,
      onConfigChange,
      onWrite,
      port: actualPort,
      ui,
      scan,
      invalidateScan,
      planResponseCache,
      token,
      env,
      serial,
    }).catch((err: unknown) => {
      send(res, 500, 'text/plain; charset=utf-8', `erro interno: ${(err as Error).message}`);
    });
  });

  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, HOST, () => {
      server.off('error', fail);
      done();
    });
  });
  actualPort = (server.address() as AddressInfo).port;

  return {
    url: `http://${HOST}:${actualPort}`,
    port: actualPort,
    token,
    server,
    scan: () => runScan(),
    setRoot,
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

interface Context {
  getRoot: () => string;
  setRoot: (newRoot: string) => void;
  configDir?: string;
  onConfigChange?: (config: UserConfig) => void;
  onWrite?: (event: { pathname: string }) => void;
  port: number;
  ui: string;
  scan: (fresh?: boolean) => Promise<Scan>;
  invalidateScan: () => void;
  planResponseCache: Map<string, { stamp: string; at: number; body: string }>;
  token: string;
  env: NodeJS.ProcessEnv;
  serial: <T>(fn: () => Promise<T>) => Promise<T>;
  service: HarnessService;
  credentials: ReadonlyArray<{ token: string; actor: Actor }>;
}

/** Cabeçalho em que a página manda o token de escrita. */
export const TOKEN_HEADER = 'x-builderdev-token';
/** Maior corpo aceito num `POST`: as escritas mandam poucos campos. */
const BODY_MAX = 16 * 1024;

async function handle(req: IncomingMessage, res: ServerResponse, ctx: Context): Promise<void> {
  // Um site qualquer pode apontar o próprio domínio para 127.0.0.1 (DNS rebinding); o Host denuncia.
  const host = (req.headers.host ?? '').toLowerCase();
  const allowed = [`${HOST}:${ctx.port}`, `localhost:${ctx.port}`];
  if (!allowed.includes(host)) {
    return send(res, 403, 'text/plain; charset=utf-8', 'host não permitido');
  }
  const reqUrl = new URL(req.url ?? '/', `http://${HOST}`);
  const pathname = reqUrl.pathname;

  if (isV1Path(pathname)) {
    return handleV1(req, res, pathname, reqUrl.search, {
      service: ctx.service,
      origin: `http://${host}`,
      readJson,
      send: (response, status, body, headers) => send(response, status, CONTENT_TYPES['.json']!, body, headers),
      // O token da página vale o ator do processo (uma sessão de agente continua sendo agente). Credenciais extras
      // trazem o ator que o host lhes deu. Nada no corpo ou nos cabeçalhos escolhe o papel.
      authenticate(request) {
        const received = request.headers[TOKEN_HEADER];
        if (sameToken(received, ctx.token)) return actorFromEnv(ctx.env);
        let actor: Actor | null = null;
        for (const credential of ctx.credentials) if (sameToken(received, credential.token)) actor ??= credential.actor;
        return actor;
      },
    });
  }

  if (req.method === 'POST') {
    // Escrita só da própria página: Origin igual ao endereço do painel e o token desta execução. Nada de detalhe na
    // recusa, para não ensinar o que faltou.
    if (req.headers.origin !== `http://${host}` || !sameToken(req.headers[TOKEN_HEADER], ctx.token)) {
      return send(res, 403, 'text/plain; charset=utf-8', 'proibido');
    }
    let body: unknown;
    try {
      body = await readJson(req, TASKS_ORDER_ROUTE.test(pathname) ? 512 * 1024 : BODY_MAX);
    } catch (err) {
      return sendJson(res, (err as { status?: number }).status ?? 400, { error: (err as Error).message });
    }
    const reply = await ctx.serial(() =>
      writeRoute(pathname, body, {
        root: ctx.getRoot(),
        env: ctx.env,
        configDir: ctx.configDir,
        setRoot: ctx.setRoot,
        onConfigChange: ctx.onConfigChange,
        onWrite: ctx.onWrite,
      }),
    );
    if (!reply) return sendJson(res, 404, { error: 'rota desconhecida' });
    if (!reply.readOnly && reply.status >= 200 && reply.status < 300) ctx.invalidateScan();
    return sendJson(res, reply.status, reply.body);
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return send(res, 405, 'text/plain; charset=utf-8', 'só GET e POST');
  }
  if (isWriteRoute(pathname)) {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'esta rota só aceita POST' });
  }

  if (pathname === '/api/config' || pathname === '/api/config/') {
    return sendJson(res, 200, { ...readUserConfig(ctx.configDir, ctx.env), defaultRootDir: defaultRootDir() });
  }
  if (pathname === '/api/projects') {
    const fresh = reqUrl.searchParams.get('fresh') === '1';
    return send(res, 200, CONTENT_TYPES['.json']!, JSON.stringify(await ctx.scan(fresh)));
  }
  if (pathname === '/api/memory' || pathname === '/api/memory/') {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`)) {
      return send(res, 403, 'text/plain; charset=utf-8', 'proibido');
    }
    return sendJson(res, 200, { entries: await memoryView(ctx.getRoot()) });
  }
  if (pathname === '/api/agents' || pathname === '/api/agents/') {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`)) {
      return send(res, 403, 'text/plain; charset=utf-8', 'proibido');
    }
    return sendJson(res, 200, await agentsView(ctx.getRoot(), ctx.env, readUserConfig(ctx.configDir, ctx.env).pricing));
  }
  if (pathname === '/api/capabilities' || pathname === '/api/capabilities/') {
    if (!sameToken(req.headers[TOKEN_HEADER], ctx.token) || (req.headers.origin !== undefined && req.headers.origin !== `http://${host}`)) {
      return send(res, 403, 'text/plain; charset=utf-8', 'proibido');
    }
    return sendJson(res, 200, await capabilitiesView(ctx.getRoot(), ctx.env));
  }
  if (pathname === '/api/tasks' || pathname === '/api/tasks/') {
    return tasksListRoute(res, ctx.getRoot(), reqUrl.searchParams.get('project'));
  }
  const tasksRoute = PROJECT_TASKS_ROUTE.exec(pathname);
  if (tasksRoute) return projectTasksRoute(res, ctx.getRoot(), tasksRoute[1]!);
  const route = PROJECT_ROUTE.exec(pathname);
  if (route) return projectRoute(res, ctx.getRoot(), route[1]!, route[2], ctx.planResponseCache);
  if (pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'rota desconhecida' });

  const file = (await staticFile(ctx.ui, pathname)) ?? join(ctx.ui, 'index.html');
  const type = CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
  let content: Buffer;
  try {
    content = await readFile(file);
  } catch {
    return send(res, 404, 'text/plain; charset=utf-8', 'UI não encontrada: rode npm run build');
  }
  send(res, 200, type, basename(file) === 'index.html' ? withToken(content.toString('utf8'), ctx.token) : content);
}

/** A página com o token desta execução numa `<meta>`: a CSP não deixa script inline, e a meta não precisa dele. */
export function withToken(html: string, token: string): string {
  const meta = `<meta name="builderdev-token" content="${token}" />`;
  const placeholder = /<meta name="builderdev-token" content="[^"]*"\s*\/?>/;
  if (placeholder.test(html)) return html.replace(placeholder, meta);
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${meta}\n</head>`);
  return html.replace(/^(<!doctype html>)?/i, (doctype) => `${doctype}${meta}`);
}

/** Comparação em tempo constante; cabeçalho ausente ou repetido não vale. */
function sameToken(received: string | string[] | undefined, token: string): boolean {
  if (typeof received !== 'string') return false;
  const a = Buffer.from(received);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Corpo do pedido como JSON; vazio vale `{}`. Lança 413 acima do limite da rota e 400 com JSON inválido. */
async function readJson(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw Object.assign(new Error('corpo grande demais'), { status: 413 });
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw Object.assign(new Error('corpo não é JSON válido'), { status: 400 });
  }
}

// /api/projects/<nome> e /api/projects/<nome>/plans/<id>, com cada parte ainda codificada.
const PROJECT_ROUTE = /^\/api\/projects\/([^/]+)(?:\/plans\/([^/]+))?\/?$/;
const PROJECT_TASKS_ROUTE = /^\/api\/projects\/([^/]+)\/tasks\/?$/;

async function tasksListRoute(res: ServerResponse, root: string, projectFilter: string | null): Promise<void> {
  if (projectFilter !== null && projectFilter !== '') {
    if (/[/\\\0]/.test(projectFilter)) return sendJson(res, 404, { error: 'projeto não encontrado' });
    const proj = await findProject(root, projectFilter);
    if (!proj) return sendJson(res, 404, { error: `projeto "${projectFilter}" não encontrado na raiz` });
    if (proj.kind !== 'builderdev') return sendJson(res, 200, { tasks: [] });
    return sendJson(res, 200, { tasks: listTasks(proj.path).map((t) => ({ ...t, project: proj.name })) });
  }
  const projects = await listBuilderdevProjects(root);
  const tasks = projects.flatMap((p) => listTasks(p.path).map((t) => ({ ...t, project: p.name })));
  return sendJson(res, 200, { tasks });
}

async function projectTasksRoute(res: ServerResponse, root: string, rawName: string): Promise<void> {
  const name = decodeSegment(rawName);
  if (name === null) return sendJson(res, 404, { error: 'projeto não encontrado' });
  const project = await findProject(root, name);
  if (!project) return sendJson(res, 404, { error: `projeto "${name}" não encontrado na raiz` });
  if (project.kind !== 'builderdev') return sendJson(res, 404, { error: `"${name}" não usa o BuilderDev` });
  return sendJson(res, 200, { tasks: listTasks(project.path).map((t) => ({ ...t, project: project.name })) });
}

export interface ProjectPage {
  project: Project;
  /** Do mais recente ao mais antigo (por `created`); vazio em projeto sem BuilderDev. */
  plans: PlanSummary[];
}

/**
 * `GET /api/projects/<nome>[/plans/<id>]`. O nome só é aceito se for o de uma pasta da varredura
 * (`scanProject` confere), então `..` ou um caminho codificado caem no 404.
 */
async function projectRoute(
  res: ServerResponse,
  root: string,
  rawName: string,
  rawPlan: string | undefined,
  planCache: Map<string, { stamp: string; at: number; body: string }>,
): Promise<void> {
  const name = decodeSegment(rawName);
  const planId = rawPlan === undefined ? undefined : decodeSegment(rawPlan);
  if (name === null || planId === null) return sendJson(res, 404, { error: 'projeto não encontrado' });

  if (planId === undefined) {
    const project = await scanProject(root, name);
    if (!project) return sendJson(res, 404, { error: `projeto "${name}" não encontrado na raiz` });
    const page: ProjectPage = { project, plans: newestFirst(project.builderdev?.plans ?? []) };
    return sendJson(res, 200, page);
  }

  // Para o plano, basta saber que a pasta é um projeto da raiz; a leitura completa do card fica de fora.
  const project = await findProject(root, name);
  if (!project) return sendJson(res, 404, { error: `projeto "${name}" não encontrado na raiz` });
  if (project.kind !== 'builderdev') return sendJson(res, 404, { error: `"${name}" não usa o BuilderDev` });
  const cacheKey = `${project.path}\0${planId}`;
  const stamp = await planFileStamp(project.path, planId);
  const cached = stamp ? planCache.get(cacheKey) : undefined;
  if (cached && cached.stamp === stamp && Date.now() - cached.at < 15_000) {
    return send(res, 200, CONTENT_TYPES['.json']!, cached.body);
  }
  try {
    const body = JSON.stringify(planView(project.path, planId));
    if (stamp) {
      if (planCache.size >= 48) planCache.delete(planCache.keys().next().value!);
      planCache.set(cacheKey, { stamp, at: Date.now(), body });
    }
    return send(res, 200, CONTENT_TYPES['.json']!, body);
  } catch (err) {
    if (err instanceof ProjectError) return sendJson(res, 404, { error: err.message });
    return sendJson(res, 500, { error: (err as Error).message });
  }
}

async function planFileStamp(projectPath: string, planId: string): Promise<string | null> {
  const gitStamp = gitRepoStamp(projectPath, true);
  if (!gitStamp) return null;
  const statKey = async (file: string) => {
    try {
      const st = await stat(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return 'missing';
    }
  };
  const [planSt, stateSt, metricsSt] = await Promise.all([
    statKey(join(projectPath, '.dev', 'plans', `${planId}.md`)),
    statKey(join(projectPath, '.dev', '.local', 'state.json')),
    statKey(join(projectPath, '.dev', '.local', 'metrics.jsonl')),
  ]);
  return `${gitStamp}|${planSt}|${stateSt}|${metricsSt}`;
}

/** Parte da URL decodificada; `null` quando a codificação é inválida, vazia ou traz separador de caminho ou `\0`. */
function decodeSegment(raw: string): string | null {
  let value: string;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  return value && !/[/\\\0]/.test(value) ? value : null;
}

function newestFirst(plans: PlanSummary[]): PlanSummary[] {
  return plans
    .map((plan, index) => ({ plan, index }))
    .sort((a, b) => (b.plan.created ?? '').localeCompare(a.plan.created ?? '') || b.index - a.index)
    .map((x) => x.plan);
}

/** Arquivo de `ui` pedido em `pathname`, ou `null` se não existir ou cair fora de `ui`. */
async function staticFile(ui: string, pathname: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = resolve(ui, `.${decoded}`);
  const rel = relative(ui, file);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  try {
    return (await stat(file)).isFile() ? file : null;
  } catch {
    return null;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  send(res, status, CONTENT_TYPES['.json']!, JSON.stringify(body));
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    ...extra,
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
  });
  res.end(body);
}
