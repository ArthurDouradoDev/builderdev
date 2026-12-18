// Leitura dos registros do piloto da f1 (`harness-pilot/<clone>/<tarefa>/{intent,session,delivery}.json`) para importá-los
// ao diário uma única vez. Registro ilegível interrompe a importação: seguir sem ele deixaria a tarefa parecer livre e
// permitiria um segundo envio ao executor.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord, isRunnerId, isRunnerRunId } from '../runners/t3';
import { type LegacyAttempt } from './journal';
import { JournalError } from './sqlite';

const ATTEMPT_ID = /^[a-f0-9-]{36}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const BASE_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const TASK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const unreadable = () => new JournalError(
  'legacy_unreadable',
  'Registro local do piloto ilegível. Preserve o perfil e confira a sessão no T3.',
);

function readRecord(file: string): Record<string, unknown> | undefined {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw unreadable();
  }
  try {
    const value: unknown = JSON.parse(raw);
    if (isRecord(value)) return value;
  } catch { /* cai no erro abaixo */ }
  throw unreadable();
}

/** Registros do piloto de um clone, lidos e validados. `rootDigest` é o hash do caminho canônico do clone. */
export function readLegacyPilot(input: { configDir: string; rootDigest: string; projectId: string }): LegacyAttempt[] {
  const base = join(input.configDir, 'harness-pilot', input.rootDigest);
  if (!existsSync(base)) return [];
  const found: LegacyAttempt[] = [];
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !TASK.test(entry.name)) continue;
    const dir = join(base, entry.name);
    const intent = readRecord(join(dir, 'intent.json'));
    if (!intent) continue;
    const { id, head, taskDigest, contextDigest, profileDigest } = intent;
    if (typeof id !== 'string' || !ATTEMPT_ID.test(id) || typeof head !== 'string' || !BASE_SHA.test(head) ||
        typeof taskDigest !== 'string' || !SHA256.test(taskDigest) ||
        typeof contextDigest !== 'string' || !SHA256.test(contextDigest) ||
        typeof profileDigest !== 'string' || !SHA256.test(profileDigest)) throw unreadable();
    const session = readRecord(join(dir, 'session.json'));
    if (session && (!isRunnerId(session.threadId) || !isRunnerRunId(session.runId))) throw unreadable();
    const delivery = readRecord(join(dir, 'delivery.json'));
    if (delivery && (typeof delivery.digest !== 'string' || !SHA256.test(delivery.digest) ||
        typeof delivery.date !== 'string' || !Number.isFinite(Date.parse(delivery.date)))) throw unreadable();
    found.push({
      legacyKey: `piloto:${input.rootDigest}:${entry.name}`,
      id,
      projectId: input.projectId,
      work: { kind: 'task', taskId: entry.name },
      baseCommit: head,
      taskDigest,
      contextDigest,
      profileDigest,
      session: session ? { threadId: session.threadId as string, runId: session.runId as string } : null,
      delivery: delivery ? { at: delivery.date as string, digest: delivery.digest as string } : null,
    });
  }
  return found;
}
