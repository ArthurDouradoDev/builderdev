// Acesso ao SQLite embutido (`node:sqlite`). O módulo é carregado só quando o diário abre: a CLI, os hooks e o painel
// continuam funcionando sem ele em um Node mais antigo. Nenhuma dependência nativa: o mesmo módulo vem no Node 24 e no
// Electron do BuilderDev, e não há o que recompilar para o empacotamento.
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { ProjectError } from '../../plan/find';

export type SqlValue = string | number | bigint | null;

export type JournalErrorCode =
  | 'unsupported_runtime'
  | 'busy'
  | 'corrupt'
  | 'newer_schema'
  | 'foreign_database'
  | 'host_mismatch'
  | 'migration_failed'
  | 'work_locked'
  | 'idempotency_mismatch'
  | 'not_found'
  | 'invalid_transition'
  | 'divergent_session'
  | 'delivery_conflict'
  | 'cursor_expired'
  | 'legacy_unreadable';

/** Falha do diário com código estável. É um `ProjectError`: a CLI mostra a mensagem e sai com 1. */
export class JournalError extends ProjectError {
  constructor(
    readonly code: JournalErrorCode,
    message: string,
    readonly details: Readonly<Record<string, string | number | boolean>> = {},
  ) {
    super(message);
    this.name = 'JournalError';
  }
}

type Sqlite = typeof import('node:sqlite');
let loaded: Sqlite | undefined;

export function loadSqlite(): Sqlite {
  if (loaded) return loaded;
  // getBuiltinModule carrega sob demanda e dispensa import estático e createRequire, que o pacote da CLI já declara.
  const found = (process as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule?.('node:sqlite') as Sqlite | undefined;
  if (found) {
    loaded = found;
  } else {
    throw new JournalError(
      'unsupported_runtime',
      'O diário do harness exige o módulo node:sqlite (Node 24 ou o desktop do BuilderDev). Tarefas, planos e memória seguem disponíveis.',
    );
  }
  return loaded;
}

const resultCode = (error: unknown): number => {
  const { code, errcode } = (error ?? {}) as { code?: unknown; errcode?: unknown };
  return code === 'ERR_SQLITE_ERROR' && typeof errcode === 'number' ? errcode : 0;
};
/** Violação de unicidade, chave ou CHECK. */
export const isConstraint = (error: unknown): boolean => (resultCode(error) & 0xff) === 19;
/** Outro processo segura o banco além do tempo de espera. */
export const isBusy = (error: unknown): boolean => [5, 6].includes(resultCode(error) & 0xff);
const isNotDatabase = (error: unknown): boolean => [11, 26].includes(resultCode(error) & 0xff);

export interface Db {
  exec(sql: string): void;
  run(sql: string, ...params: SqlValue[]): { changes: number; lastInsertRowid: number };
  get<T>(sql: string, ...params: SqlValue[]): T | undefined;
  all<T>(sql: string, ...params: SqlValue[]): T[];
  /** Uma transação. `IMMEDIATE` reserva a escrita já na entrada, de modo que dois escritores se enfileiram. */
  tx<T>(mode: 'IMMEDIATE' | 'DEFERRED', fn: () => T): T;
  /** Liga a durabilidade (WAL, synchronous = FULL, chaves). Só depois de confirmar que o arquivo é do diário. */
  configure(): void;
  close(): void;
}

const BUSY_TIMEOUT_MS = 5_000;

/** Traduz falhas do SQLite em `JournalError` para quem chama não depender de códigos do motor. */
function wrap<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof ProjectError) throw error;
    if (isBusy(error)) throw new JournalError('busy', 'O diário está ocupado por outro processo. Tente de novo em instantes.');
    if (isNotDatabase(error)) {
      throw new JournalError('corrupt', 'O arquivo do diário está ilegível. Preserve-o e siga docs/harness/diario.md para restaurar uma cópia.');
    }
    throw error;
  }
}

/** Abre o arquivo, com os ajustes de durabilidade que o diário exige. Não cria a pasta. */
export function openDb(file: string): Db {
  const { DatabaseSync: Database } = loadSqlite();
  let db: DatabaseSync;
  try {
    db = new Database(file);
  } catch (error) {
    return wrap(() => { throw error; });
  }
  const statements = new Map<string, StatementSync>();
  let depth = 0;
  const statement = (sql: string) => {
    let found = statements.get(sql);
    if (!found) {
      found = db.prepare(sql);
      statements.set(sql, found);
    }
    return found;
  };

  const api: Db = {
    exec: (sql) => wrap(() => db.exec(sql)),
    run: (sql, ...params) => wrap(() => {
      const { changes, lastInsertRowid } = statement(sql).run(...params);
      return { changes: Number(changes), lastInsertRowid: Number(lastInsertRowid) };
    }),
    get: <T>(sql: string, ...params: SqlValue[]) => wrap(() => statement(sql).get(...params) as T | undefined),
    all: <T>(sql: string, ...params: SqlValue[]) => wrap(() => statement(sql).all(...params) as T[]),
    tx<T>(mode: 'IMMEDIATE' | 'DEFERRED', fn: () => T): T {
      if (depth > 0) throw new Error('Transação aninhada no diário.');
      api.exec(`BEGIN ${mode}`);
      depth += 1;
      try {
        const value = fn();
        api.exec('COMMIT');
        return value;
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch { /* a transação já foi encerrada pelo motor */ }
        throw error;
      } finally {
        depth -= 1;
      }
    },
    configure() {
      // WAL deixa leitores e o escritor trabalharem juntos; FULL garante que a intenção gravada antes de um efeito externo
      // sobreviva a queda de energia, não só a queda do processo.
      api.exec('PRAGMA journal_mode = WAL');
      api.exec('PRAGMA synchronous = FULL');
      api.exec('PRAGMA foreign_keys = ON');
      api.exec('PRAGMA trusted_schema = OFF');
    },
    close() {
      statements.clear();
      try { db.close(); } catch { /* já fechado */ }
    },
  };

  try {
    api.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  } catch (error) {
    api.close();
    throw error;
  }
  return api;
}
