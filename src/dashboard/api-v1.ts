// Transporte HTTP da API v1. Só traduz: valida o pedido contra os contratos, chama o serviço e valida a resposta contra
// os contratos antes de enviar. Host, Origin e token continuam sendo conferidos aqui, como nas rotas do painel.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Issue, type Schema, parse } from '../client/schema';
import {
  API_BASE, PROTOCOL, PROTOCOL_HEADER, REPLAYED_HEADER, REQUEST_ID_HEADER,
  type WorkRef,
  attemptId, attemptPreviewResponse, attemptResponse, eventsQuery, eventsResponse, formatVersion, metaResponse, negotiate,
  pageQuery, parseVersion, phaseId, planId, projectId, projectPage, requestId, snapshotPage, startAttemptCommand, taskId,
  workPage, workQuery, workResponse,
} from '../harness/contracts';
import type { Actor } from '../harness/policy';
import { ServiceError, type HarnessService } from '../harness/service';

export const isV1Path = (pathname: string) => pathname === API_BASE || pathname.startsWith(`${API_BASE}/`);

export interface V1Context {
  service: HarnessService;
  /** Resolve o ator pela credencial do pedido; `null` quando não há credencial válida. */
  authenticate(req: IncomingMessage): Actor | null;
  /** `http://<host>` do painel, já conferido contra a lista de hosts permitidos. */
  origin: string;
  readJson(req: IncomingMessage, maxBytes: number): Promise<unknown>;
  send(res: ServerResponse, status: number, body: string, headers: Record<string, string>): void;
}

const COMMAND_MAX = 8 * 1024;

type Params = string[];
interface Handlers {
  GET?: (params: Params, call: Call) => Promise<Reply>;
  POST?: (params: Params, call: Call) => Promise<Reply>;
}
interface Call {
  actor: Actor;
  req: IncomingMessage;
  query: URLSearchParams;
  ctx: V1Context;
  /** Id do pedido; um comando o troca pelo `requestId` do próprio corpo. */
  requestId: string;
}
interface Reply {
  status: number;
  body: unknown;
  schema: Schema<unknown, boolean>;
  headers?: Record<string, string>;
}

const seg = '([^/]+)';
const route = (pattern: string) => new RegExp(`^${API_BASE}${pattern}/?$`);

function issuesOf(issues: Issue[]) {
  return issues.slice(0, 20).map(({ path, message }) => ({ path: path.slice(0, 200), message: message.slice(0, 300) }));
}

function invalid(what: string, issues: Issue[]): ServiceError {
  return new ServiceError('invalid_request', `${what} inválido.`, { issues: issuesOf(issues) });
}

function decoded(raw: string | undefined, schema: Schema<string, boolean>): string {
  let value: string | undefined;
  try {
    value = raw === undefined ? undefined : decodeURIComponent(raw);
  } catch { /* identificador malformado não existe */ }
  const checked = parse(schema, value);
  if (!checked.ok) throw new ServiceError('not_found', 'Recurso não encontrado.');
  return checked.value;
}

function queryObject(query: URLSearchParams, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const value = query.get(key);
    if (value === null) continue;
    out[key] = key === 'limit' && /^\d{1,4}$/.test(value) ? Number(value) : value;
  }
  return out;
}

function checked<T>(schema: Schema<T, boolean>, value: unknown, what: string): T {
  const result = parse(schema, value);
  if (!result.ok) throw invalid(what, result.issues);
  return result.value;
}

const routes: Array<{ pattern: RegExp; handlers: Handlers }> = [
  {
    pattern: route(''),
    handlers: { GET: async (_p, { actor, ctx }) => ({ status: 200, body: ctx.service.meta(actor), schema: metaResponse }) },
  },
  {
    pattern: route('/snapshot'),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(pageQuery, queryObject(query, ['limit', 'cursor']), 'Parâmetro');
        return { status: 200, body: await ctx.service.snapshot(actor, params), schema: snapshotPage };
      },
    },
  },
  {
    pattern: route('/events'),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(eventsQuery, queryObject(query, ['limit', 'after']), 'Parâmetro');
        return { status: 200, body: await ctx.service.events(actor, params), schema: eventsResponse };
      },
    },
  },
  {
    pattern: route('/projects'),
    handlers: {
      GET: async (_p, { actor, ctx, query }) => {
        const params = checked(pageQuery, queryObject(query, ['limit', 'cursor']), 'Parâmetro');
        return { status: 200, body: await ctx.service.listProjects(actor, params), schema: projectPage };
      },
    },
  },
  {
    pattern: route(`/projects/${seg}/work`),
    handlers: {
      GET: async ([project], { actor, ctx, query }) => {
        const params = checked(workQuery, queryObject(query, ['limit', 'cursor', 'kind']), 'Parâmetro');
        return { status: 200, body: await ctx.service.listWork(actor, decoded(project, projectId), params), schema: workPage };
      },
    },
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}`),
    handlers: {
      GET: async ([project, task], { actor, ctx }) => {
        const ref: WorkRef = { kind: 'task', taskId: decoded(task, taskId) };
        return { status: 200, body: { work: await ctx.service.getWork(actor, decoded(project, projectId), ref) }, schema: workResponse };
      },
    },
  },
  {
    pattern: route(`/projects/${seg}/work/phases/${seg}/${seg}`),
    handlers: {
      GET: async ([project, plan, phase], { actor, ctx }) => {
        const ref: WorkRef = { kind: 'phase', planId: decoded(plan, planId), phaseId: decoded(phase, phaseId) };
        return { status: 200, body: { work: await ctx.service.getWork(actor, decoded(project, projectId), ref) }, schema: workResponse };
      },
    },
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempt-preview`),
    handlers: {
      GET: async ([project, task], { actor, ctx }) => ({
        status: 200,
        body: { preview: await ctx.service.previewAttempt(actor, decoded(project, projectId), decoded(task, taskId)) },
        schema: attemptPreviewResponse,
      }),
    },
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempts`),
    handlers: {
      POST: async ([project, task], call) => {
        const { actor, ctx, req } = call;
        const type = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
        if (type !== 'application/json') {
          throw new ServiceError('invalid_request', 'Envie o comando como application/json.', {
            issues: [{ path: 'content-type', message: 'use application/json' }],
          });
        }
        let raw: unknown;
        try {
          raw = await ctx.readJson(req, COMMAND_MAX);
        } catch (error) {
          if ((error as { status?: number }).status === 413) throw new ServiceError('payload_too_large', 'O comando passou do tamanho permitido.');
          throw new ServiceError('invalid_request', 'O corpo não é JSON válido.');
        }
        const command = checked(startAttemptCommand, raw, 'Comando');
        call.requestId = command.meta.requestId;
        const outcome = await ctx.service.startAttempt(actor, decoded(project, projectId), decoded(task, taskId), command);
        return {
          status: outcome.status,
          body: outcome.body,
          schema: attemptResponse,
          headers: outcome.replayed ? { [REPLAYED_HEADER]: 'true' } : undefined,
        };
      },
    },
  },
  {
    pattern: route(`/projects/${seg}/work/tasks/${seg}/attempts/${seg}`),
    handlers: {
      GET: async ([project, task, attempt], { actor, ctx }) => ({
        status: 200,
        body: await ctx.service.getAttempt(actor, decoded(project, projectId), decoded(task, taskId), decoded(attempt, attemptId)),
        schema: attemptResponse,
      }),
    },
  },
];

export async function handleV1(req: IncomingMessage, res: ServerResponse, pathname: string, search: string, ctx: V1Context): Promise<void> {
  const header = req.headers[REQUEST_ID_HEADER];
  const offered = parse(requestId, typeof header === 'string' ? header : undefined);
  const call: Call = {
    actor: undefined as unknown as Actor,
    req,
    query: new URLSearchParams(search),
    ctx,
    requestId: offered.ok ? offered.value : randomUUID(),
  };

  const send = (status: number, body: unknown, extra: Record<string, string> = {}) =>
    ctx.send(res, status, JSON.stringify(body), {
      [REQUEST_ID_HEADER]: call.requestId,
      [PROTOCOL_HEADER]: formatVersion(PROTOCOL),
      ...extra,
    });

  const fail = (error: ServiceError) =>
    send(
      error.status,
      {
        error: {
          code: error.code,
          message: error.message,
          requestId: call.requestId,
          retryable: error.retryable,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      error.replayed ? { [REPLAYED_HEADER]: 'true' } : {},
    );

  try {
    // 1. Credencial. Sem ela o pedido não aprende nada sobre o host.
    const actor = ctx.authenticate(req);
    if (!actor) throw new ServiceError('unauthenticated', 'Credenciais ausentes ou inválidas.');
    call.actor = actor;

    // 2. Origem. Escrever exige a origem do painel; ler aceita pedido sem Origin (cliente que não é navegador).
    const origin = req.headers.origin;
    if (req.method === 'POST' ? origin !== ctx.origin : origin !== undefined && origin !== ctx.origin) {
      throw new ServiceError('forbidden', 'Origem não permitida.');
    }

    // 3. Versão. Sem o cabeçalho vale o protocolo mais antigo que o host atende.
    const declared = req.headers[PROTOCOL_HEADER];
    const client = declared === undefined ? { major: PROTOCOL.major, minor: PROTOCOL.minClientMinor } : parseVersion(declared);
    if (!client) throw invalid('Cabeçalho de protocolo', [{ path: PROTOCOL_HEADER, message: 'use o formato <major>.<minor>' }]);
    if (!negotiate(client, PROTOCOL).ok) {
      throw new ServiceError('protocol_incompatible', 'Este host não atende a versão do protocolo do cliente.', {
        supported: { major: PROTOCOL.major, minMinor: PROTOCOL.minClientMinor, maxMinor: PROTOCOL.minor },
      });
    }

    // 4. Rota.
    let matched: { handlers: Handlers; params: string[] } | null = null;
    for (const { pattern, handlers } of routes) {
      const match = pattern.exec(pathname);
      if (match) {
        matched = { handlers, params: match.slice(1) };
        break;
      }
    }
    if (!matched) throw new ServiceError('not_found', 'Rota desconhecida.');
    const handler = req.method === 'GET' ? matched.handlers.GET : req.method === 'POST' ? matched.handlers.POST : undefined;
    if (!handler) {
      throw Object.assign(new ServiceError('method_not_allowed', 'Método não permitido nesta rota.'), {
        allow: Object.keys(matched.handlers).join(', '),
      });
    }

    const reply = await handler(matched.params, call);
    // A resposta passa pelo mesmo esquema que o cliente usa: campo interno que escapou é descartado, e uma resposta fora
    // do contrato vira erro em vez de chegar a um cliente que confia nela.
    const valid = parse(reply.schema, reply.body);
    if (!valid.ok) {
      process.stderr.write(`builderdev: resposta fora do contrato em ${pathname}: ${valid.issues.map((i) => i.path).join(', ')}\n`);
      throw new ServiceError('internal', 'Erro interno.');
    }
    send(reply.status, valid.value, reply.headers);
  } catch (error) {
    if (error instanceof ServiceError) {
      const allow = (error as { allow?: string }).allow;
      if (allow) res.setHeader('Allow', allow);
      return fail(error);
    }
    process.stderr.write(`builderdev: erro interno em ${pathname}: ${(error as Error).message}\n`);
    fail(new ServiceError('internal', 'Erro interno.'));
  }
}
