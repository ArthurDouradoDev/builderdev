// Contratos do harness. Este arquivo é puro: sem Node, DOM, caminho local nem segredo de provedor. O host e os clientes
// (desktop, web e o futuro celular) importam os mesmos esquemas executáveis.
import {
  type Infer, anyOf, arr, bool, dict, int, iso, nullable, obj, oneOf, opt, str, variant,
} from '../client/schema';

/** Fronteira do piloto. Os identificadores do executor são opacos para o núcleo. */
export interface PilotSession {
  threadId: string;
  runId: string;
}

export interface PilotLaunch {
  title: string;
  context: string;
}

export interface PilotObservation {
  state: 'executando' | 'aguardando-entrada' | 'encerrada' | 'falha' | 'cancelada';
  result?: string;
}

export interface PilotRunner {
  check(): Promise<void>;
  launch(input: PilotLaunch): Promise<PilotSession>;
  observe(session: PilotSession, title: string): Promise<PilotObservation>;
  reconcile(title: string, contextDigest: string): Promise<PilotSession>;
}

// ---------------------------------------------------------------------------------------------------------------
// Versão e negociação
// ---------------------------------------------------------------------------------------------------------------

/**
 * `major` só muda com quebra de contrato e vai na URL (`/api/v1`). `minor` só cresce com acréscimos: comandos, campos e
 * valores novos. `minClientMinor` é o cliente mais antigo que o host ainda atende.
 */
export const PROTOCOL = { major: 1, minor: 1, minClientMinor: 0 } as const;
export const API_BASE = '/api/v1';
export const PROTOCOL_HEADER = 'x-builderdev-protocol';
export const REQUEST_ID_HEADER = 'x-request-id';
export const REPLAYED_HEADER = 'x-builderdev-replayed';
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

export interface Version {
  major: number;
  minor: number;
}

export function formatVersion({ major, minor }: Version): string {
  return `${major}.${minor}`;
}

export function parseVersion(value: unknown): Version | null {
  const match = typeof value === 'string' ? /^(\d{1,3})\.(\d{1,3})$/.exec(value.trim()) : null;
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : null;
}

export type Negotiation =
  | { ok: true; minor: number }
  | { ok: false; reason: 'major_mismatch' | 'client_too_old' };

/**
 * Cliente e host só conversam dentro do mesmo `major`. O recurso disponível é o do menor `minor` entre os dois, e o
 * cliente descobre o resto por `capabilities`, nunca pela suposição de que o host é da mesma versão.
 */
export function negotiate(client: Version, server: Version & { minClientMinor: number }): Negotiation {
  if (client.major !== server.major) return { ok: false, reason: 'major_mismatch' };
  if (client.minor < server.minClientMinor) return { ok: false, reason: 'client_too_old' };
  return { ok: true, minor: Math.min(client.minor, server.minor) };
}

// ---------------------------------------------------------------------------------------------------------------
// Identificadores opacos
// ---------------------------------------------------------------------------------------------------------------

const id = (prefix: string) => str({ max: 40, pattern: new RegExp(`^${prefix}_[a-f0-9]{32}$`), single: true });
export const hostId = id('hst');
export const projectId = id('prj');
export const sessionRef = id('ses');
export const interactionId = id('int');
export const eventId = id('evt');
export const taskId = str({ max: 80, pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, single: true });
export const planId = str({ max: 80, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, single: true });
export const phaseId = str({ max: 80, pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/, single: true });
export const attemptId = str({
  max: 36, pattern: /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/, single: true,
});
export const revision = str({ max: 32, min: 32, pattern: /^[a-f0-9]{32}$/, single: true });
export const confirmation = str({ max: 64, min: 64, pattern: /^[a-f0-9]{64}$/, single: true });
export const requestId = str({ max: 128, min: 8, pattern: /^[A-Za-z0-9][A-Za-z0-9_.:-]{7,127}$/, single: true });
export const idempotencyKey = str({ max: 128, min: 16, pattern: /^[A-Za-z0-9][A-Za-z0-9_.:-]{15,127}$/, single: true });
export const cursor = str({ max: 512, min: 1, pattern: /^[A-Za-z0-9_-]+$/, single: true });

export const ACTOR_KINDS = ['user', 'device', 'agent'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

/** Ações que a política distingue. Os clientes só mostram o que o host lista em `allowedActions`. */
export const ACTIONS = [
  'project.read',
  'work.read',
  'attempt.preview',
  'attempt.read',
  'attempt.start',
  'attempt.deliver',
  'task.write',
  'task.decide',
  'project.write',
  'plan.decide',
  'config.write',
] as const;
export type Action = (typeof ACTIONS)[number];
const actionName = str({ max: 64, pattern: /^[a-z]+(?:\.[a-z-]+)+$/, single: true });

/** Tarefa ou fase de plano. O nome da pasta e o título nunca identificam nada. */
export const workRef = variant('kind', {
  task: { taskId },
  phase: { planId, phaseId },
});
export type WorkRef = Infer<typeof workRef>;
export const workKind = oneOf(['task', 'phase'] as const);

/** Onde um fato aconteceu. Cada campo é opaco e só vale junto com o `hostId`. */
export const scope = obj({
  hostId,
  projectId,
  work: opt(workRef),
  attemptId: opt(attemptId),
  session: opt(sessionRef),
  interactionId: opt(interactionId),
});
export type Scope = Infer<typeof scope>;

// ---------------------------------------------------------------------------------------------------------------
// Erros
// ---------------------------------------------------------------------------------------------------------------

export const ERROR_STATUS = {
  invalid_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  action_not_allowed: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  stale_revision: 409,
  precondition_failed: 409,
  attempt_indeterminate: 409,
  payload_too_large: 413,
  /** O cursor ficou fora do que o diário guarda, ou é de outro host. O cliente recomeça pelo snapshot. */
  cursor_expired: 410,
  idempotency_mismatch: 422,
  unsupported: 422,
  protocol_incompatible: 426,
  internal: 500,
  unavailable: 503,
} as const;
export type ErrorCode = keyof typeof ERROR_STATUS;
/** Só estes podem ser repetidos com a mesma chave idempotente sem mudar nada. */
export const RETRYABLE_ERRORS: ReadonlySet<string> = new Set<ErrorCode>(['unavailable', 'internal']);

export const errorResponse = obj({
  error: obj({
    // Um host mais novo pode ter códigos que este cliente não conhece: ficam como texto.
    code: str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true }),
    message: str({ max: 600 }),
    requestId: str({ max: 128, single: true }),
    retryable: bool(),
    details: opt(obj({
      issues: opt(arr(obj({ path: str({ max: 200, single: true }), message: str({ max: 300, single: true }) }), { max: 20 })),
      action: opt(actionName),
      reason: opt(str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true })),
      expectedRevision: opt(revision),
      currentRevision: opt(revision),
      attemptId: opt(attemptId),
      supported: opt(obj({ major: int({ min: 0, max: 999 }), minMinor: int({ min: 0, max: 999 }), maxMinor: int({ min: 0, max: 999 }) })),
    })),
  }),
});
export type ErrorResponse = Infer<typeof errorResponse>;

// ---------------------------------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------------------------------

export function page<T>(item: Parameters<typeof arr<T>>[0]) {
  return obj({ items: arr(item, { max: MAX_PAGE_SIZE }), nextCursor: nullable(cursor) });
}

export const CAPABILITIES = [
  'projects.list',
  'work.list',
  'work.read',
  'attempts.preview',
  'attempts.start',
  'attempts.read',
  'commands.idempotency',
  'commands.expected-revision',
  'attempts.snapshot',
  'events.read',
] as const;

export const metaResponse = obj({
  protocol: obj({ major: int({ min: 0, max: 999 }), minor: int({ min: 0, max: 999 }), minClientMinor: int({ min: 0, max: 999 }) }),
  host: obj({ id: hostId }),
  server: obj({ name: str({ max: 40, single: true }), version: str({ max: 40, single: true }) }),
  capabilities: arr(str({ max: 64, pattern: /^[a-z][a-z.-]*$/, single: true }), { max: 64 }),
  /** Quem o host reconhece neste pedido. O corpo nunca declara papel. */
  actor: obj({ kind: oneOf(ACTOR_KINDS), id: str({ max: 128, single: true }) }),
});
export type Meta = Infer<typeof metaResponse>;

export const projectSummary = obj({
  id: projectId,
  name: str({ max: 200, single: true }),
  kind: oneOf(['git', 'builderdev'] as const, { fallback: 'git' }),
  lastActivity: nullable(iso()),
  allowedActions: arr(actionName, { max: 32 }),
});
export type ProjectSummary = Infer<typeof projectSummary>;
export const projectPage = page(projectSummary);
export type ProjectPage = Infer<typeof projectPage>;

export const ATTEMPT_STATES = [
  'fila',
  'iniciando',
  'executando',
  'aguardando-entrada',
  'cancelamento-solicitado',
  'encerrada',
  'falha',
  'cancelada',
  'indeterminada',
  'consulta-indisponivel',
  'desconhecido',
] as const;
export type AttemptState = (typeof ATTEMPT_STATES)[number];

export const attemptSummary = obj({
  id: attemptId,
  work: workRef,
  state: oneOf(ATTEMPT_STATES, { fallback: 'desconhecido' }),
  session: nullable(obj({ ref: sessionRef })),
  observedAt: iso(),
  result: opt(obj({ text: str({ max: 8000 }), truncated: bool() })),
  notice: opt(str({ max: 500 })),
});
export type AttemptSummary = Infer<typeof attemptSummary>;
export const attemptResponse = obj({ attempt: attemptSummary });

/** Resultado técnico do executor. A entrega registrada pela pessoa é outro campo (`delivered`) e nunca o implica. */
export const OUTCOME_CODES = ['encerrada', 'falha', 'cancelada'] as const;

/**
 * A tentativa como o diário a guarda. É o que `snapshot` devolve e o que a redução de eventos (`events.ts`) reconstrói:
 * os dois têm de coincidir campo a campo. Sem texto de resultado, sem caminho e sem id do executor (só a referência).
 */
export const attemptRecord = obj({
  id: attemptId,
  projectId,
  work: workRef,
  state: oneOf(ATTEMPT_STATES, { fallback: 'desconhecido' }),
  /** Cresce a cada evento da tentativa. Evento com versão que não é a seguinte nunca é aplicado. */
  version: int({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  session: nullable(obj({ ref: sessionRef })),
  outcome: nullable(obj({ code: oneOf([...OUTCOME_CODES, 'desconhecido'] as const, { fallback: 'desconhecido' }), at: iso() })),
  delivered: bool(),
  /** Veio do arquivo local do piloto (f1), importado uma única vez. */
  imported: bool(),
  createdAt: iso(),
  updatedAt: iso(),
});
export type AttemptRecord = Infer<typeof attemptRecord>;

export const delegation = obj({
  /** Elegível pela regra do host. A prévia ainda confere clone, executor e perfil antes de qualquer envio. */
  eligible: bool(),
  blockedBy: opt(str({ max: 64, pattern: /^[a-z][a-z0-9_]*$/, single: true })),
});

export const workSummaryShape = {
  ref: workRef,
  title: str({ max: 300, single: true }),
  status: str({ max: 40, single: true }),
  owner: opt(str({ max: 40, single: true })),
  revision,
  updatedAt: nullable(iso()),
} as const;
export const workSummary = obj(workSummaryShape);
export type WorkSummary = Infer<typeof workSummary>;
export const workPage = page(workSummary);
export type WorkPage = Infer<typeof workPage>;

export const workDetail = obj({
  ...workSummaryShape,
  body: str({ max: 65_536 }),
  bodyTruncated: bool(),
  plan: opt(nullable(str({ max: 80, single: true }))),
  tags: arr(str({ max: 60, single: true }), { max: 50 }),
  needs: opt(arr(str({ max: 80, single: true }), { max: 50 })),
  gates: opt(arr(str({ max: 40, single: true }), { max: 20 })),
  allowedActions: arr(actionName, { max: 32 }),
  delegation,
  attempt: nullable(obj({ id: attemptId, linked: bool() })),
});
export type WorkDetail = Infer<typeof workDetail>;
export const workResponse = obj({ work: workDetail });

export const attemptPreview = obj({
  work: workRef,
  revision,
  baseCommit: str({ max: 64, min: 40, pattern: /^[a-f0-9]{40,64}$/, single: true }),
  executor: obj({ name: str({ max: 40, single: true }), version: str({ max: 40, single: true }) }),
  target: obj({ provider: str({ max: 128, single: true }), model: str({ max: 128, single: true }) }),
  /** Texto integral que seguirá para o executor e para o provedor. */
  context: obj({ text: str({ max: 32_768 }), bytes: int({ min: 0, max: 262_144 }) }),
  /** Prova do que foi visto. Muda com a tarefa, o commit, o contexto ou o destino; vale só neste host. */
  confirmation,
});
export type AttemptPreview = Infer<typeof attemptPreview>;
export const attemptPreviewResponse = obj({ preview: attemptPreview });

// ---------------------------------------------------------------------------------------------------------------
// Comandos e consultas
// ---------------------------------------------------------------------------------------------------------------

/**
 * Todo comando que muda algo leva `requestId` (rastreio de uma tentativa de envio) e `idempotencyKey` (a intenção:
 * repetir o envio com a mesma chave devolve o mesmo resultado sem repetir o efeito). `expectedRevision` recusa o
 * comando quando o trabalho mudou depois que a pessoa o viu.
 */
export const commandMeta = obj(
  { requestId, idempotencyKey, expectedRevision: opt(revision) },
  { strict: true },
);
export type CommandMeta = Infer<typeof commandMeta>;

export const startAttemptCommand = obj({ meta: commandMeta, confirmation }, { strict: true });
export type StartAttemptCommand = Infer<typeof startAttemptCommand>;

export const pageQuery = obj({ limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })), cursor: opt(cursor) });
export const workQuery = obj({ limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })), cursor: opt(cursor), kind: opt(workKind) });

// ---------------------------------------------------------------------------------------------------------------
// Eventos. O diário durável (f3) emite estes envelopes e a conversa ao vivo (f6) acrescentará os dela.
// ---------------------------------------------------------------------------------------------------------------

export const EVENT_TYPES = [
  'attempt.requested',
  'attempt.accepted',
  'attempt.state_changed',
  'attempt.indeterminate',
  'attempt.reconciled',
  'attempt.delivered',
  'attempt.imported',
  'work.changed',
] as const;

export const eventEnvelope = obj({
  id: eventId,
  /** Sequência do host: cresce sem lacunas e serve de cursor de retomada. */
  seq: int({ min: 1, max: Number.MAX_SAFE_INTEGER }),
  at: iso(),
  type: str({ max: 64, pattern: /^[a-z]+(?:\.[a-z_]+)+$/, single: true }),
  scope,
  /** Versão da entidade depois do evento, para descartar eventos fora de ordem. */
  version: int({ min: 0, max: Number.MAX_SAFE_INTEGER }),
  correlationId: opt(requestId),
  /** Conteúdo reduzido: só escalares curtos. Texto de conversa e caminhos ficam fora do evento. */
  data: dict(anyOf(str({ max: 256, single: true }), int({ min: -Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }), bool()), {
    max: 16, keys: /^[a-z][A-Za-z0-9_]{0,39}$/,
  }),
});
export type EventEnvelope = Infer<typeof eventEnvelope>;

/**
 * Consulta de eventos. `after` é o cursor devolvido pela resposta anterior (ou por `snapshot`). Sem ele a leitura
 * começa no primeiro evento que o diário ainda retém.
 */
export const eventsQuery = obj({ after: opt(cursor), limit: opt(int({ min: 1, max: MAX_PAGE_SIZE })) });

export const eventsResponse = obj({
  items: arr(eventEnvelope, { max: MAX_PAGE_SIZE }),
  /**
   * Onde retomar: o último evento devolvido, ou o fim do diário quando nada novo é visível a este ator. Sempre presente,
   * porque a sequência é do host inteiro e os eventos de projetos sem acesso não aparecem (a sequência pode saltar).
   */
  cursor,
  /** Há mais eventos já gravados além desta página. */
  hasMore: bool(),
});
export type EventsResponse = Infer<typeof eventsResponse>;

/**
 * Tentativas visíveis ao ator. `asOf` é o cursor de eventos no instante da leitura desta página, dentro da mesma
 * transação. Quem pagina usa o `asOf` da primeira página: eventos já refletidos nas páginas seguintes são descartados
 * pela versão da tentativa, então repeti-los é inofensivo.
 */
export const snapshotPage = obj({
  asOf: cursor,
  items: arr(attemptRecord, { max: MAX_PAGE_SIZE }),
  nextCursor: nullable(cursor),
});
export type SnapshotPage = Infer<typeof snapshotPage>;
