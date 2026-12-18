// Eventos do diário: catálogo, conteúdo permitido, cursor e redução. Este arquivo é puro (sem Node, DOM nem caminho
// local) para que o host e todo cliente reduzam os eventos do mesmo jeito. O host o usa para decidir o que pode entrar no
// diário; o cliente, para manter um espelho das tentativas e retomar por cursor.
import { clip, cleanText } from '../client/schema';
import type { AttemptRecord, EventEnvelope } from './contracts';

// ---------------------------------------------------------------------------------------------------------------
// Estados e transições
// ---------------------------------------------------------------------------------------------------------------

/** Estados que o diário controla. `consulta-indisponivel` e `desconhecido` existem só nas respostas, nunca no diário. */
export const JOURNAL_STATES = [
  'fila',
  'iniciando',
  'executando',
  'aguardando-entrada',
  'cancelamento-solicitado',
  'encerrada',
  'falha',
  'cancelada',
  'indeterminada',
] as const;
export type JournalState = (typeof JOURNAL_STATES)[number];

/** Resultado técnico final. Não volta atrás: o executor que reabrir a sessão não reabre a tentativa. */
export const TERMINAL_STATES = ['encerrada', 'falha', 'cancelada'] as const;
export type TerminalState = (typeof TERMINAL_STATES)[number];

/** Tudo o que não é terminal ocupa o trabalho: uma tentativa indeterminada também bloqueia um novo envio. */
export const ACTIVE_STATES: readonly JournalState[] = JOURNAL_STATES.filter((state) => !isTerminal(state));

export function isTerminal(state: string): state is TerminalState {
  return (TERMINAL_STATES as readonly string[]).includes(state);
}

const OBSERVED: readonly JournalState[] = ['executando', 'aguardando-entrada', 'encerrada', 'falha', 'cancelada'];

/**
 * Quem pode ir para onde. A observação do executor leva uma tentativa ativa a qualquer estado observável e entre os
 * observáveis não terminais em qualquer sentido; só `iniciando` e `indeterminada` dependem de decisões do host.
 */
export const TRANSITIONS: Readonly<Record<JournalState, readonly JournalState[]>> = {
  fila: ['iniciando', 'cancelada'],
  iniciando: ['executando', 'aguardando-entrada', 'encerrada', 'falha', 'cancelada', 'indeterminada'],
  executando: [...OBSERVED, 'cancelamento-solicitado'],
  'aguardando-entrada': [...OBSERVED, 'cancelamento-solicitado'],
  'cancelamento-solicitado': ['executando', 'aguardando-entrada', 'encerrada', 'falha', 'cancelada'],
  encerrada: [],
  falha: [],
  cancelada: [],
  indeterminada: ['executando', 'aguardando-entrada', 'encerrada', 'falha', 'cancelada'],
};

export function canTransition(from: JournalState, to: JournalState): boolean {
  return from !== to && TRANSITIONS[from].includes(to);
}

export const isJournalState = (value: unknown): value is JournalState =>
  typeof value === 'string' && (JOURNAL_STATES as readonly string[]).includes(value);

// ---------------------------------------------------------------------------------------------------------------
// Conteúdo permitido por tipo de evento
// ---------------------------------------------------------------------------------------------------------------

type DataKind = 'state' | 'bool' | 'code' | 'int';

/**
 * O diário só aceita estes campos em cada tipo de evento. Texto livre, resultado do agente, caminho, comando, id do
 * executor e credencial não têm onde entrar, mesmo por engano de quem chama.
 */
export const EVENT_DATA: Readonly<Record<string, Readonly<Record<string, DataKind>>>> = {
  'attempt.requested': { state: 'state', queued: 'bool' },
  'attempt.accepted': { state: 'state', linked: 'bool' },
  'attempt.reconciled': { state: 'state', linked: 'bool', via: 'code' },
  'attempt.state_changed': { from: 'state', to: 'state', bytes: 'int' },
  'attempt.indeterminate': { from: 'state', reason: 'code', linked: 'bool' },
  'attempt.delivered': { delivered: 'bool' },
  'attempt.imported': { state: 'state', linked: 'bool', delivered: 'bool' },
};

const CODE = /^[a-z][a-z0-9_-]{0,63}$/;

export type EventData = Record<string, string | number | boolean>;

/** Confere `data` contra o catálogo. Lança em campo ou tipo fora dele: é erro de quem grava, nunca dado do usuário. */
export function reduceData(type: string, data: Readonly<Record<string, unknown>>): EventData {
  const allowed = Object.hasOwn(EVENT_DATA, type) ? EVENT_DATA[type] : undefined;
  if (!allowed) throw new TypeError(`Tipo de evento desconhecido: ${type}`);
  const out: EventData = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    const kind = Object.hasOwn(allowed, key) ? allowed[key] : undefined;
    const ok =
      kind === 'state' ? isJournalState(value)
        : kind === 'bool' ? typeof value === 'boolean'
          : kind === 'int' ? typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
            : kind === 'code' ? typeof value === 'string' && CODE.test(value)
              : false;
    if (!ok) throw new TypeError(`Campo ${key} não é permitido no evento ${type}`);
    out[key] = clipScalar(value as string | number | boolean);
  }
  return out;
}

function clipScalar(value: string | number | boolean): string | number | boolean {
  return typeof value === 'string' ? clip(cleanText(value, { single: true }), 256).text : value;
}

// ---------------------------------------------------------------------------------------------------------------
// Cursor
// ---------------------------------------------------------------------------------------------------------------

const CURSOR = /^e1_([a-f0-9]{32})_(\d{1,15})$/;

/** Cursor opaco para o cliente. Leva o host: um cursor de outro host (ou de um perfil recriado) nunca vale. */
export function encodeEventCursor(hostId: string, seq: number): string {
  const host = hostId.replace(/^hst_/, '');
  return `e1_${host}_${seq}`;
}

export function decodeEventCursor(cursor: string): { host: string; seq: number } | null {
  const match = CURSOR.exec(cursor);
  if (!match) return null;
  const seq = Number(match[2]);
  return Number.isSafeInteger(seq) ? { host: `hst_${match[1]}`, seq } : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Redução
// ---------------------------------------------------------------------------------------------------------------

/**
 * Aplica um evento a um espelho de tentativas. Devolve:
 * - `applied`: o evento mudou o espelho;
 * - `duplicate`: já refletido (versão igual ou menor), nada a fazer;
 * - `gap`: o evento não é o seguinte da tentativa, ou a tentativa é desconhecida. O espelho está defasado e o cliente
 *   deve recomeçar pelo snapshot em vez de adivinhar o que perdeu.
 */
export function applyEvent(attempts: Map<string, AttemptRecord>, event: EventEnvelope): 'applied' | 'duplicate' | 'gap' | 'ignored' {
  const attemptId = event.scope.attemptId;
  if (!attemptId || !event.type.startsWith('attempt.')) return 'ignored';
  const known = attempts.get(attemptId);
  const data = event.data;
  const session = event.scope.session ? { ref: event.scope.session } : null;

  if (event.type === 'attempt.requested' || event.type === 'attempt.imported') {
    if (known) return event.version <= known.version ? 'duplicate' : 'gap';
    const work = event.scope.work;
    const state = data.state;
    if (event.version !== 1 || !work || typeof state !== 'string' || !isJournalState(state)) return 'gap';
    attempts.set(attemptId, {
      id: attemptId,
      projectId: event.scope.projectId,
      work,
      state,
      version: 1,
      session,
      outcome: null,
      delivered: data.delivered === true,
      imported: event.type === 'attempt.imported',
      createdAt: event.at,
      updatedAt: event.at,
    });
    return 'applied';
  }

  if (!known) return 'gap';
  if (event.version <= known.version) return 'duplicate';
  if (event.version !== known.version + 1) return 'gap';

  const next: AttemptRecord = { ...known, version: event.version, updatedAt: event.at };
  switch (event.type) {
    case 'attempt.accepted':
    case 'attempt.reconciled':
      if (typeof data.state !== 'string' || !isJournalState(data.state)) return 'gap';
      next.state = data.state;
      next.session = session ?? known.session;
      break;
    case 'attempt.state_changed': {
      if (typeof data.to !== 'string' || !isJournalState(data.to)) return 'gap';
      next.state = data.to;
      if (isTerminal(data.to)) next.outcome = { code: data.to, at: event.at };
      break;
    }
    case 'attempt.indeterminate':
      next.state = 'indeterminada';
      break;
    case 'attempt.delivered':
      next.delivered = true;
      break;
    default:
      // Tipo desconhecido de um host mais novo: avança a versão sem tocar nos campos que este cliente conhece.
      break;
  }
  attempts.set(attemptId, next);
  return 'applied';
}

/** Espelho das tentativas mantido por um cliente: snapshot, depois eventos a partir do cursor. */
export function createMirror() {
  const attempts = new Map<string, AttemptRecord>();
  let cursor: string | null = null;
  let stale = false;
  return {
    attempts,
    /** Onde retomar. `null` antes do primeiro snapshot. */
    get cursor(): string | null {
      return cursor;
    },
    /** O espelho perdeu algum evento e só o snapshot o corrige. */
    get stale(): boolean {
      return stale;
    },
    /** Substitui o conteúdo pelo de um snapshot completo, que o chamador montou juntando as páginas. */
    reset(items: readonly AttemptRecord[], asOf: string): void {
      attempts.clear();
      for (const item of items) attempts.set(item.id, item);
      cursor = asOf;
      stale = false;
    },
    /** Aplica os eventos em ordem. Devolve quantos mudaram o espelho. */
    apply(events: readonly EventEnvelope[], next: string): number {
      let applied = 0;
      for (const event of events) {
        const result = applyEvent(attempts, event);
        if (result === 'applied') applied += 1;
        else if (result === 'gap') stale = true;
      }
      if (!stale) cursor = next;
      return applied;
    },
  };
}
export type Mirror = ReturnType<typeof createMirror>;

/** Reproduz o diário inteiro: o resultado de aplicar `events` a um espelho vazio. */
export function replay(events: readonly EventEnvelope[]): { attempts: AttemptRecord[]; gaps: number } {
  const attempts = new Map<string, AttemptRecord>();
  let gaps = 0;
  for (const event of events) if (applyEvent(attempts, event) === 'gap') gaps += 1;
  return { attempts: [...attempts.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)), gaps };
}
