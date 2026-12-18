// Esquema e migrações do diário. Cada migração roda em uma transação própria e só avança `user_version` ao final: uma
// queda no meio deixa o banco na versão anterior, inteiro. Antes de migrar um banco que já tem dados, o diário copia o
// arquivo (`VACUUM INTO`, consistente mesmo em WAL). Um banco mais novo que este executável nunca é migrado para trás.
import { readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { ACTIVE_STATES, JOURNAL_STATES, TERMINAL_STATES } from '../events';
import { type Db, JournalError } from './sqlite';

export interface Migration {
  version: number;
  name: string;
  up(db: Db): void;
}

const list = (values: readonly string[]) => values.map((value) => `'${value}'`).join(', ');

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'esquema inicial: tentativas, comandos e eventos',
    up(db) {
      db.exec(`
        CREATE TABLE meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        ) WITHOUT ROWID;

        CREATE TABLE attempts (
          id TEXT PRIMARY KEY CHECK (length(id) = 36),
          project_id TEXT NOT NULL,
          work_kind TEXT NOT NULL CHECK (work_kind IN ('task', 'phase')),
          task_id TEXT,
          plan_id TEXT,
          phase_id TEXT,
          work_key TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN (${list(JOURNAL_STATES)})),
          version INTEGER NOT NULL CHECK (version >= 1),
          base_commit TEXT NOT NULL,
          task_digest TEXT NOT NULL,
          context_digest TEXT NOT NULL,
          profile_digest TEXT NOT NULL,
          session_thread TEXT,
          session_run TEXT,
          lease_until TEXT,
          outcome_code TEXT CHECK (outcome_code IN (${list(TERMINAL_STATES)})),
          outcome_at TEXT,
          outcome_digest TEXT,
          outcome_bytes INTEGER,
          delivered_at TEXT,
          delivery_digest TEXT,
          imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
          legacy_key TEXT UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          CHECK (
            (work_kind = 'task' AND task_id IS NOT NULL AND plan_id IS NULL AND phase_id IS NULL) OR
            (work_kind = 'phase' AND task_id IS NULL AND plan_id IS NOT NULL AND phase_id IS NOT NULL)
          ),
          CHECK ((session_thread IS NULL) = (session_run IS NULL)),
          CHECK ((outcome_code IS NULL) = (outcome_at IS NULL)),
          CHECK ((delivered_at IS NULL) = (delivery_digest IS NULL))
        );

        -- A trava por trabalho: no máximo uma tentativa não terminal por projeto e trabalho.
        CREATE UNIQUE INDEX attempts_active_work ON attempts (project_id, work_key)
          WHERE state IN (${list(ACTIVE_STATES)});
        -- Uma sessão do executor pertence a uma só tentativa.
        CREATE UNIQUE INDEX attempts_session ON attempts (session_thread, session_run)
          WHERE session_thread IS NOT NULL;
        CREATE INDEX attempts_by_work ON attempts (project_id, work_key, created_at);
        CREATE INDEX attempts_by_lease ON attempts (lease_until) WHERE state = 'iniciando';

        CREATE TABLE commands (
          key_hash TEXT PRIMARY KEY CHECK (length(key_hash) = 64),
          kind TEXT NOT NULL,
          payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 64),
          request_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          attempt_id TEXT NOT NULL REFERENCES attempts (id),
          outcome TEXT NOT NULL CHECK (outcome IN ('pending', 'accepted', 'indeterminate')),
          outcome_at TEXT,
          created_at TEXT NOT NULL
        ) WITHOUT ROWID;
        CREATE INDEX commands_by_attempt ON commands (attempt_id);
        CREATE INDEX commands_by_created ON commands (created_at);

        CREATE TABLE events (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT NOT NULL UNIQUE,
          at TEXT NOT NULL,
          type TEXT NOT NULL,
          project_id TEXT NOT NULL,
          work_kind TEXT,
          task_id TEXT,
          plan_id TEXT,
          phase_id TEXT,
          attempt_id TEXT,
          session_ref TEXT,
          interaction_id TEXT,
          version INTEGER NOT NULL,
          correlation_id TEXT,
          data TEXT NOT NULL
        );
        CREATE INDEX events_by_project ON events (project_id, seq);
        CREATE INDEX events_by_attempt ON events (attempt_id, seq);
      `);
    },
  },
];

export const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version;

const userVersion = (db: Db): number => db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0;
const BACKUP_KEEP = 3;

/**
 * Confere que o arquivo é um diário que este executável entende, sem alterar nada. Banco mais novo e banco de outro
 * programa são recusados aqui, antes de qualquer ajuste de durabilidade ou migração.
 */
export function preflight(db: Db, migrations: readonly Migration[] = MIGRATIONS): number {
  const latest = migrations[migrations.length - 1]!.version;
  const current = userVersion(db);
  if (current > latest) {
    throw new JournalError(
      'newer_schema',
      `O diário foi gravado por uma versão mais nova do BuilderDev (esquema ${current}; este executável entende até ${latest}). `+
        'Atualize o BuilderDev ou restaure uma cópia anterior. O banco migrado não volta atrás por troca de executável.',
      { found: current, supported: latest },
    );
  }
  const tables = db.get<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")?.n ?? 0;
  if (current === 0 && tables > 0) {
    throw new JournalError('foreign_database', 'O arquivo existe, mas não é um diário do BuilderDev. Ele foi preservado sem alterações.');
  }
  return current;
}

export interface MigrationReport {
  from: number;
  to: number;
  backup: string | null;
}

/**
 * Leva o banco à última versão. `migrations` e `backupPath` existem para os testes injetarem falhas; o chamador comum
 * usa os padrões.
 */
export function migrate(
  db: Db,
  file: string,
  { migrations = MIGRATIONS, now = () => new Date() }: { migrations?: readonly Migration[]; now?: () => Date } = {},
): MigrationReport {
  const latest = migrations[migrations.length - 1]!.version;
  const current = userVersion(db);
  if (current > latest) {
    throw new JournalError(
      'newer_schema',
      `O diário foi gravado por uma versão mais nova do BuilderDev (esquema ${current}; este executável entende até ${latest}). ` +
        'Atualize o BuilderDev ou restaure uma cópia anterior. O banco migrado não volta atrás por troca de executável.',
      { found: current, supported: latest },
    );
  }
  if (current === latest) return { from: current, to: current, backup: null };

  const tables = db.get<{ n: number }>("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")?.n ?? 0;
  if (current === 0 && tables > 0) {
    throw new JournalError('foreign_database', 'O arquivo existe, mas não é um diário do BuilderDev. Ele foi preservado sem alterações.');
  }

  let backup: string | null = null;
  if (current > 0) {
    backup = `${file}.backup-v${current}-${now().toISOString().replace(/[:.]/g, '-')}`;
    db.run('VACUUM INTO ?', backup);
    pruneBackups(file);
  }

  for (const migration of migrations) {
    if (migration.version <= current) continue;
    try {
      db.tx('IMMEDIATE', () => {
        // Outro processo pode ter migrado enquanto esperávamos a trava de escrita.
        if (userVersion(db) >= migration.version) return;
        migration.up(db);
        db.exec(`PRAGMA user_version = ${migration.version}`);
      });
    } catch (error) {
      if (error instanceof JournalError) throw error;
      throw new JournalError(
        'migration_failed',
        `A migração ${migration.version} do diário falhou e foi desfeita; o banco continua na versão ${userVersion(db)}.` +
          (backup ? ` Cópia anterior: ${basename(backup)}.` : '') +
          ` Detalhe: ${(error as Error).message}`,
        { version: migration.version },
      );
    }
  }
  return { from: current, to: userVersion(db), backup };
}

/** Mantém só as cópias mais recentes. Apaga apenas arquivos com o padrão das cópias do próprio diário. */
function pruneBackups(file: string): void {
  const prefix = `${basename(file)}.backup-v`;
  try {
    const copies = readdirSync(dirname(file)).filter((name) => name.startsWith(prefix)).sort();
    for (const name of copies.slice(0, Math.max(0, copies.length - BACKUP_KEEP))) rmSync(join(dirname(file), name), { force: true });
  } catch { /* a limpeza é opcional */ }
}
