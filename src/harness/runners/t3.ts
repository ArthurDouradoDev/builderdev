import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, accessSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { ProjectError } from '../../plan/find';
import type { PilotObservation, PilotRunner, PilotSession } from '../contracts';

export const T3_VERSION = '0.1.16';
const MAX_OUTPUT = 2 * 1024 * 1024;
const CLI_ENV = /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|XDG_RUNTIME_DIR)$/i;
const ACTIVE = new Set(['preparing', 'queued', 'starting', 'running', 'waiting']);
const FAILED = new Set(['failed', 'interrupted', 'rolled_back']);

export function digest(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function isRunnerId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value);
}

export function isRunnerRunId(value: unknown): value is string {
  // O T3 codifica o ID da thread dentro do ID da execução, por exemplo mcp%3A...
  return typeof value === 'string' && value.length <= 256 &&
    /^[a-zA-Z0-9](?:[a-zA-Z0-9_.:-]|%[a-fA-F0-9]{2})*$/.test(value);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

interface T3Options {
  executable: string;
  baseDir: string;
  projectId: string;
  root: string;
  provider: string;
  model: string;
  timeoutMs?: number;
}

export function createT3Runner(options: T3Options, spawnProcess: typeof spawn = spawn): PilotRunner {
  const { executable, baseDir, projectId, root, timeoutMs = 15_000 } = options;

  function checkRuntime(): void {
    try {
      const runtime: unknown = JSON.parse(readFileSync(join(baseDir, 'userdata', 'server-runtime.json'), 'utf8'));
      if (!isRecord(runtime) || runtime.version !== 1 || runtime.serverVersion !== T3_VERSION ||
          (runtime.host !== '127.0.0.1' && runtime.host !== '::1') || typeof runtime.origin !== 'string') {
        throw new Error();
      }
      const url = new URL(runtime.origin);
      if (url.href !== `http://${runtime.host === '::1' ? '[::1]' : runtime.host}:${runtime.port}/`) throw new Error();
    } catch {
      throw new ProjectError(`Abra o servidor T3 ${T3_VERSION} no perfil isolado, com host explícito 127.0.0.1 ou ::1.`);
    }
  }

  function call(args: string[], input?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawnProcess(executable, args, {
        cwd: root,
        env: Object.fromEntries(Object.entries(process.env).filter(([key]) => CLI_ENV.test(key))),
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const chunks: Buffer[] = [];
      let bytes = 0;
      const fail = (message: string) => {
        clearTimeout(timer);
        child.stdin.destroy();
        child.stdout.destroy();
        child.kill('SIGKILL');
        reject(new ProjectError(message));
      };
      const timer = setTimeout(() => fail('Tempo limite da CLI do T3. A sessão no servidor pode continuar.'), timeoutMs);
      child.stdin.on('error', () => {
        // Uma saída antecipada fecha stdin. O resultado é decidido pelo código de saída e pelo JSON.
      });
      child.stdout.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > MAX_OUTPUT) fail('A resposta da CLI do T3 passou do limite do piloto.');
        else chunks.push(chunk);
      });
      child.once('error', () => fail('Não foi possível iniciar o executável do T3.'));
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(Buffer.concat(chunks).toString('utf8'));
        else reject(new ProjectError('A CLI do T3 saiu com erro. Confira o servidor no perfil isolado.'));
      });
      child.stdin.end(input, 'utf8');
    });
  }

  async function json(args: string[], input?: string): Promise<unknown> {
    checkRuntime();
    const raw = await call(['thread', ...args, '--base-dir', baseDir, '--json'], input);
    try {
      return JSON.parse(raw);
    } catch {
      throw new ProjectError('A CLI do T3 retornou JSON inválido.');
    }
  }

  function incompatible(): never {
    throw new ProjectError('Resposta incompatível ou vínculo divergente no T3. Confira a sessão no perfil isolado.');
  }

  async function show(threadId: string, title: string) {
    const result = await json(['show', threadId, '--messages', '10']);
    if (!isRecord(result) || !isRecord(result.thread) || !Array.isArray(result.messages) ||
        !(result.error === null || typeof result.error === 'string')) return incompatible();
    const { thread, messages, error } = result;
    if (thread.threadId !== threadId || thread.title !== title || thread.projectId !== projectId ||
        thread.providerInstanceId !== options.provider || thread.model !== options.model ||
        thread.worktreePath !== null || !isRunnerRunId(thread.latestRunId) || thread.runCount !== 1 ||
        typeof thread.status !== 'string' || typeof thread.pendingRequestCount !== 'number' ||
        !Number.isSafeInteger(thread.pendingRequestCount) || thread.pendingRequestCount < 0) return incompatible();
    if (!messages.every((item: unknown): item is { text: string; role: string; runId: string | null } =>
        isRecord(item) && typeof item.text === 'string' &&
        (item.runId === null || isRunnerRunId(item.runId)) &&
        (item.role === 'user' || item.role === 'assistant' || item.role === 'system'))) return incompatible();
    return { status: thread.status, pending: thread.pendingRequestCount, runId: thread.latestRunId, messages, error };
  }

  return {
    async check() {
      try {
        if (!statSync(executable).isFile() || (process.platform === 'win32' && extname(executable).toLowerCase() !== '.exe')) {
          throw new Error();
        }
        accessSync(executable, constants.X_OK);
      } catch {
        throw new ProjectError('Executável nativo do T3 ausente ou inválido no perfil do piloto.');
      }
      const version = (await call(['--version'])).trim();
      if (version !== `t3 v${T3_VERSION}`) {
        throw new ProjectError(`Versão da CLI incompatível. O piloto exige T3 ${T3_VERSION}.`);
      }
      checkRuntime();
      for (const target of [root, projectId]) {
        const threads = await json(['list', '--project', target]);
        if (!Array.isArray(threads) || !threads.every((thread: unknown) =>
          isRecord(thread) && thread.projectId === projectId)) return incompatible();
      }
    },
    async launch({ title, context }) {
      // Sem --wait: preserva os IDs antes de qualquer consulta de andamento.
      const result = await json([
        'start', projectId, '-', '--title', title, '--provider', options.provider, '--model', options.model,
      ], context);
      if (!isRecord(result) || result.projectId !== projectId ||
          !isRunnerId(result.threadId) || !isRunnerRunId(result.runId)) return incompatible();
      return { threadId: result.threadId, runId: result.runId };
    },
    async observe({ threadId, runId }, title) {
      const snapshot = await show(threadId, title);
      if (snapshot.runId !== runId) return incompatible();
      const { status, pending, messages, error } = snapshot;
      const reply = [...messages].reverse().find((item) => item.role === 'assistant' && item.runId === runId)?.text;
      if (pending > 0 || status === 'waiting') return { state: 'aguardando-entrada', result: reply };
      if (ACTIVE.has(status)) return { state: 'executando' };
      if (status === 'completed') return { state: 'encerrada', result: reply };
      if (status === 'cancelled') return { state: 'cancelada', result: error ?? undefined };
      if (FAILED.has(status)) return { state: 'falha', result: error ?? undefined } satisfies PilotObservation;
      return incompatible();
    },
    async reconcile(title, contextDigest) {
      const threads = await json(['list', '--project', projectId]);
      if (!Array.isArray(threads) || !threads.every(isRecord)) return incompatible();
      const candidates = threads.filter((thread) => thread.title === title);
      const threadId = candidates[0]?.threadId;
      if (candidates.length !== 1 || !isRunnerId(threadId)) {
        throw new ProjectError('O título do piloto não identifica uma única sessão. O envio continua bloqueado.');
      }
      const { runId, messages } = await show(threadId, title);
      const original = messages.filter((item) => item.role === 'user' && item.runId === runId);
      if (original.length !== 1 || !original[0] || digest(original[0].text) !== contextDigest) return incompatible();
      return { threadId, runId } satisfies PilotSession;
    },
  };
}
