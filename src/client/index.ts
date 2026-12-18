// Cliente portátil da API v1. Não conhece Node, Electron, DOM, caminho local nem segredo de provedor: o transporte
// (HTTP em loopback hoje, outro canal autenticado depois) e o gerador de ids entram por injeção, e todo o resto é o
// contrato executável de `src/harness/contracts.ts`.
import {
  API_BASE, PROTOCOL, PROTOCOL_HEADER, REPLAYED_HEADER, REQUEST_ID_HEADER,
  type AttemptPreview, type AttemptRecord, type AttemptSummary, type EventsResponse, type Meta, type ProjectPage,
  type SnapshotPage, type WorkDetail, type WorkPage, type WorkRef,
  attemptPreviewResponse, attemptResponse, errorResponse, eventsResponse, formatVersion, metaResponse, negotiate,
  parseVersion, projectPage, snapshotPage, workPage, workResponse,
} from '../harness/contracts';
import type { Mirror } from '../harness/events';
import { type Issue, type Schema, parse } from './schema';

export type {
  AttemptPreview, AttemptRecord, AttemptSummary, ErrorCode, EventEnvelope, EventsResponse, Meta, ProjectPage, ProjectSummary,
  SnapshotPage, Version, WorkDetail, WorkPage, WorkRef, WorkSummary,
} from '../harness/contracts';
export { ACTIONS, ATTEMPT_STATES, CAPABILITIES, PROTOCOL, formatVersion, negotiate } from '../harness/contracts';
export { type Mirror, applyEvent, createMirror, replay } from '../harness/events';

export interface HttpRequest {
  method: 'GET' | 'POST';
  /** Caminho com a consulta, por exemplo `/api/v1/projects?limit=20`. */
  path: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  /** Nomes em minúsculas. */
  headers: Record<string, string>;
  body: string;
}

/** Quem fala com o host. Credenciais, TLS e reconexão ficam aqui, nunca no cliente. */
export interface Transport {
  send(request: HttpRequest): Promise<HttpResponse>;
}

/** O host respondeu com um erro do contrato. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly requestId: string,
    readonly retryable: boolean,
    readonly details?: NonNullable<ReturnType<typeof readError>>['details'],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A conversa falhou fora do contrato: resposta inválida, host incompatível ou dependência ausente. */
export class ClientError extends Error {
  constructor(
    readonly code: 'invalid_response' | 'incompatible_host' | 'missing_capability' | 'missing_dependency',
    message: string,
    readonly issues: Issue[] = [],
  ) {
    super(message);
    this.name = 'ClientError';
  }
}

function readError(body: string) {
  try {
    const parsed = parse(errorResponse, JSON.parse(body) as unknown);
    return parsed.ok ? parsed.value.error : null;
  } catch {
    return null;
  }
}

function defaultNewId(): string {
  const crypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  throw new ClientError('missing_dependency', 'Este ambiente não tem crypto.randomUUID: informe newId ao criar o cliente.');
}

export interface ClientOptions {
  transport: Transport;
  /** Versão do protocolo para a qual este cliente foi escrito. */
  protocol?: { major: number; minor: number };
  /** Gera ids de pedido e chaves idempotentes. Padrão: `crypto.randomUUID`. */
  newId?: () => string;
}

export interface Query {
  limit?: number;
  cursor?: string;
}

export function createClient(options: ClientOptions) {
  const { transport } = options;
  const protocol = options.protocol ?? { major: PROTOCOL.major, minor: PROTOCOL.minor };
  const newId = options.newId ?? defaultNewId;
  let hostMeta: Meta | undefined;

  const seg = encodeURIComponent;
  const query = (params: { limit?: number; cursor?: string; kind?: string }) => {
    const parts = Object.entries(params)
      .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
      .map(([key, value]) => `${seg(key)}=${seg(String(value))}`);
    return parts.length ? `?${parts.join('&')}` : '';
  };

  async function call<T>(
    method: 'GET' | 'POST',
    path: string,
    schema: Schema<T, boolean>,
    body?: unknown,
  ): Promise<{ value: T; headers: Record<string, string> }> {
    const requestId = newId();
    const response = await transport.send({
      method,
      path,
      headers: {
        accept: 'application/json',
        [PROTOCOL_HEADER]: formatVersion(protocol),
        [REQUEST_ID_HEADER]: requestId,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const headers = Object.fromEntries(Object.entries(response.headers).map(([key, value]) => [key.toLowerCase(), value]));
    const host = parseVersion(headers[PROTOCOL_HEADER]);
    if (host && host.major !== protocol.major) {
      throw new ClientError('incompatible_host', `O host fala o protocolo ${formatVersion(host)}; este cliente fala ${formatVersion(protocol)}.`);
    }
    if (response.status >= 400) {
      const error = readError(response.body);
      if (!error) throw new ClientError('invalid_response', `Resposta de erro fora do contrato (HTTP ${response.status}).`);
      throw new ApiError(error.code, error.message, response.status, error.requestId, error.retryable, error.details);
    }
    let json: unknown;
    try {
      json = JSON.parse(response.body);
    } catch {
      throw new ClientError('invalid_response', 'O host respondeu algo que não é JSON.');
    }
    const parsed = parse(schema, json);
    if (!parsed.ok) throw new ClientError('invalid_response', 'A resposta do host não cumpre o contrato.', parsed.issues);
    return { value: parsed.value, headers };
  }

  return {
    /** Gera uma chave idempotente. Guarde-a para repetir o mesmo comando depois de uma falha de rede. */
    newKey: newId,

    /** Primeira chamada de toda sessão: confere a versão e devolve o que o host oferece a este cliente. */
    async meta(): Promise<Meta> {
      const { value } = await call('GET', API_BASE, metaResponse);
      const verdict = negotiate(protocol, value.protocol);
      if (!verdict.ok) {
        throw new ClientError(
          'incompatible_host',
          verdict.reason === 'major_mismatch'
            ? `O host fala o protocolo ${value.protocol.major}.x; este cliente fala ${protocol.major}.x.`
            : `O host exige um cliente do protocolo ${value.protocol.major}.${value.protocol.minClientMinor} ou mais novo.`,
        );
      }
      hostMeta = value;
      return value;
    },

    /** Confere uma capacidade antes de usá-la. O host pode ser mais antigo ou mais novo que o cliente. */
    async requires(capability: string): Promise<void> {
      const meta = hostMeta ?? (await this.meta());
      if (!meta.capabilities.includes(capability)) {
        throw new ClientError('missing_capability', `O host não oferece "${capability}".`);
      }
    },

    async listProjects(params: Query = {}): Promise<ProjectPage> {
      return (await call('GET', `${API_BASE}/projects${query(params)}`, projectPage)).value;
    },

    async listWork(projectId: string, params: Query & { kind?: 'task' | 'phase' } = {}): Promise<WorkPage> {
      return (await call('GET', `${API_BASE}/projects/${seg(projectId)}/work${query(params)}`, workPage)).value;
    },

    async getWork(projectId: string, ref: WorkRef): Promise<WorkDetail> {
      const path = ref.kind === 'task'
        ? `/work/tasks/${seg(ref.taskId)}`
        : `/work/phases/${seg(ref.planId)}/${seg(ref.phaseId)}`;
      return (await call('GET', `${API_BASE}/projects/${seg(projectId)}${path}`, workResponse)).value.work;
    },

    async previewAttempt(projectId: string, taskId: string): Promise<AttemptPreview> {
      const path = `${API_BASE}/projects/${seg(projectId)}/work/tasks/${seg(taskId)}/attempt-preview`;
      return (await call('GET', path, attemptPreviewResponse)).value.preview;
    },

    /**
     * Inicia a tentativa que a pessoa viu na prévia. Repetir com a mesma `idempotencyKey` devolve o mesmo resultado sem
     * enviar de novo; `replayed` diz se foi o caso. `expectedRevision` recusa o envio se a tarefa mudou desde a prévia.
     */
    async startAttempt(
      projectId: string,
      taskId: string,
      command: { confirmation: string; idempotencyKey: string; expectedRevision?: string },
    ): Promise<{ attempt: AttemptSummary; replayed: boolean }> {
      const path = `${API_BASE}/projects/${seg(projectId)}/work/tasks/${seg(taskId)}/attempts`;
      const { value, headers } = await call('POST', path, attemptResponse, {
        meta: {
          requestId: newId(),
          idempotencyKey: command.idempotencyKey,
          ...(command.expectedRevision === undefined ? {} : { expectedRevision: command.expectedRevision }),
        },
        confirmation: command.confirmation,
      });
      return { attempt: value.attempt, replayed: headers[REPLAYED_HEADER] === 'true' };
    },

    async getAttempt(projectId: string, taskId: string, attemptId: string): Promise<AttemptSummary> {
      const path = `${API_BASE}/projects/${seg(projectId)}/work/tasks/${seg(taskId)}/attempts/${seg(attemptId)}`;
      return (await call('GET', path, attemptResponse)).value.attempt;
    },

    /**
     * Uma página de tentativas e o cursor de eventos do instante da leitura (`asOf`). Para um espelho completo use
     * `sync`, que percorre as páginas e retoma por cursor.
     */
    async snapshot(params: Query = {}): Promise<SnapshotPage> {
      return (await call('GET', `${API_BASE}/snapshot${query(params)}`, snapshotPage)).value;
    },

    /** Eventos depois de `after`. `cursor_expired` (ApiError) pede um novo snapshot; `sync` já faz isso. */
    async events(params: { after?: string; limit?: number } = {}): Promise<EventsResponse> {
      const search = Object.entries(params)
        .filter((entry): entry is [string, string | number] => entry[1] !== undefined)
        .map(([key, value]) => `${seg(key)}=${seg(String(value))}`);
      return (await call('GET', `${API_BASE}/events${search.length ? `?${search.join('&')}` : ''}`, eventsResponse)).value;
    },

    /**
     * Põe o espelho em dia: sem cursor, ou com o espelho defasado, recomeça pelo snapshot; depois lê os eventos até o fim.
     * Cursor vencido (o diário já não retém o que falta) também recomeça pelo snapshot. Nunca repete um comando.
     */
    async sync(mirror: Mirror, options: { limit?: number } = {}): Promise<{ resnapshot: boolean; applied: number }> {
      const limit = options.limit ?? 100;
      let resnapshot = false;
      let applied = 0;
      const reload = async () => {
        const items: AttemptRecord[] = [];
        let asOf: string | undefined;
        let cursor: string | undefined;
        do {
          const page = await this.snapshot({ cursor, limit });
          asOf ??= page.asOf;
          items.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor !== undefined);
        mirror.reset(items, asOf!);
        resnapshot = true;
      };
      let reloads = 0;
      if (mirror.cursor === null || mirror.stale) await reload();
      for (;;) {
        let page: EventsResponse;
        try {
          page = await this.events({ after: mirror.cursor!, limit });
        } catch (error) {
          if (!(error instanceof ApiError) || error.code !== 'cursor_expired' || reloads >= 2) throw error;
          reloads += 1;
          await reload();
          continue;
        }
        applied += mirror.apply(page.items, page.cursor);
        if (mirror.stale) {
          if (reloads >= 2) throw new ClientError('invalid_response', 'O host entregou eventos que não se encaixam no snapshot.');
          reloads += 1;
          await reload();
          continue;
        }
        if (!page.hasMore) return { resnapshot, applied };
      }
    },
    /** Percorre todas as páginas de uma lista. */
    async *pages<T>(fetchPage: (cursor?: string) => Promise<{ items: T[]; nextCursor: string | null }>): AsyncGenerator<T> {
      let cursor: string | undefined;
      do {
        const page = await fetchPage(cursor);
        yield* page.items;
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
    },
  };
}

export type Client = ReturnType<typeof createClient>;
