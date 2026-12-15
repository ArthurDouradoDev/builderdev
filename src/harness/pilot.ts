import { randomUUID } from 'node:crypto';
import {
  existsSync, lstatSync, linkSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { git } from '../git/log';
import { assertHuman } from '../plan/approve';
import { findProjectRoot, ProjectError } from '../plan/find';
import { findTask, submitPilotTaskDelivery } from '../tasks/store';
import { resolveConfigDir } from '../user-config';
import type { PilotLaunch, PilotRunner, PilotSession } from './contracts';
import { createT3Runner, digest, isRecord, isRunnerId, isRunnerRunId } from './runners/t3';

const MAX_CONTEXT = 24 * 1024;
const GIT_REDIRECT = /^(GIT_DIR|GIT_WORK_TREE|GIT_COMMON_DIR|GIT_INDEX_FILE|GIT_OBJECT_DIRECTORY|GIT_ALTERNATE_OBJECT_DIRECTORIES|GIT_NAMESPACE)$/i;
const ATTEMPT_ID = /^[a-f0-9-]{36}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const BASE_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
// A API nativa normaliza também os aliases 8.3 retornados por TEMP no Windows.
const canonical = realpathSync.native;

interface Profile {
  root: string;
  executable: string;
  baseDir: string;
  projectId: string;
  provider: string;
  model: string;
}

interface Intent {
  id: string;
  head: string;
  taskDigest: string;
  contextDigest: string;
  profileDigest: string;
}

function within(parent: string, candidate: string): boolean {
  const path = relative(parent, candidate);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function loadProfile(root: string, configDir: string): Profile {
  try {
    const data: unknown = JSON.parse(readFileSync(join(configDir, 'harness-pilot.json'), 'utf8').replace(/^\uFEFF/u, ''));
    if (!isRecord(data) || data.enabled !== true || !isRunnerId(data.projectId) ||
        !isRunnerId(data.provider) || typeof data.model !== 'string' ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(data.model) ||
        typeof data.project !== 'string' || !isAbsolute(data.project) ||
        typeof data.executable !== 'string' || !isAbsolute(data.executable) ||
        typeof data.t3BaseDir !== 'string' || !isAbsolute(data.t3BaseDir)) throw new Error();
    const baseDir = canonical(data.t3BaseDir);
    if (relative(root, canonical(data.project)) || within(root, configDir) ||
        within(root, baseDir) || within(baseDir, root) || within(root, resolve(data.executable)) ||
        (existsSync(data.executable) && within(root, canonical(data.executable)))) throw new Error();
    return { root, baseDir, executable: data.executable, projectId: data.projectId, provider: data.provider, model: data.model };
  } catch {
    throw new ProjectError('Habilite harness-pilot.json no perfil local e autorize exatamente este clone de teste. Consulte docs/harness/piloto.md.');
  }
}

function verifyClone(root: string, clean: boolean): string {
  if (Object.keys(process.env).some((key) => GIT_REDIRECT.test(key) && process.env[key])) {
    throw new ProjectError('Remova as variáveis que redirecionam o repositório Git antes de usar o piloto.');
  }
  try {
    const metadata = join(root, '.git');
    if (!lstatSync(metadata).isDirectory() || relative(root, canonical(git(['rev-parse', '--show-toplevel'], root).trim())) ||
        relative(metadata, canonical(git(['rev-parse', '--absolute-git-dir'], root).trim())) ||
        !git(['config', '--local', '--get', 'remote.origin.url'], root).trim() ||
        existsSync(join(metadata, 'objects', 'info', 'alternates'))) throw new Error();
  } catch {
    throw new ProjectError('O piloto exige um clone Git independente, com origin e diretório .git próprio.');
  }
  const head = git(['rev-parse', '--verify', 'HEAD'], root).trim();
  if (!BASE_SHA.test(head)) throw new ProjectError('O clone precisa de um commit inicial.');
  if (clean && (
    git(['-c', 'core.fsmonitor=false', 'status', '--porcelain=v1', '--untracked-files=all', '--ignored', '--ignore-submodules=none'], root) ||
    git(['ls-files', '-v', '-z'], root).split('\0').some((entry) => entry && !entry.startsWith('H ')) ||
    git(['ls-files', '--stage', '-z'], root).split('\0').some((entry) => /^(120000|160000) /.test(entry))
  )) throw new ProjectError('Use um clone limpo, sem alterações, arquivos ignorados, links ou submódulos.');
  return head;
}

/** Instala um registro completo uma única vez, inclusive com dois processos concorrentes. */
function recordOnce(file: string, value: unknown): boolean {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600, flush: true });
    linkSync(temp, file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
    throw error;
  } finally {
    rmSync(temp, { force: true });
  }
}

function readRecord(file: string): Record<string, unknown> | undefined {
  try {
    const entry: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (isRecord(entry)) return entry;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
  }
  throw new ProjectError('Registro local do piloto ilegível. Preserve o perfil e confira a sessão no T3.');
}

function readIntent(file: string): Intent {
  const intent = readRecord(file);
  if (!intent) throw new ProjectError('Nenhuma tentativa encontrada para esta tarefa neste perfil.');
  const { id, head, taskDigest, contextDigest, profileDigest } = intent;
  if (typeof id !== 'string' || !ATTEMPT_ID.test(id) || typeof head !== 'string' || !BASE_SHA.test(head) ||
      typeof taskDigest !== 'string' || !SHA256.test(taskDigest) ||
      typeof contextDigest !== 'string' || !SHA256.test(contextDigest) ||
      typeof profileDigest !== 'string' || !SHA256.test(profileDigest)) {
    throw new ProjectError('Registro local incompatível. Preserve o perfil e confira a sessão no T3.');
  }
  return { id, head, taskDigest, contextDigest, profileDigest };
}

function readSession(file: string): PilotSession | undefined {
  const entry = readRecord(file);
  if (!entry) return undefined;
  if (!isRunnerId(entry.threadId) || !isRunnerRunId(entry.runId)) {
    throw new ProjectError('Vínculo local da sessão inválido. Preserve o perfil e confira a sessão no T3.');
  }
  return { threadId: entry.threadId, runId: entry.runId };
}

function saveSession(file: string, session: PilotSession): void {
  if (recordOnce(file, session)) return;
  const existing = readSession(file);
  if (existing?.threadId !== session.threadId || existing.runId !== session.runId) {
    throw new ProjectError('Foram encontrados vínculos divergentes. Preserve o perfil e confira o T3.');
  }
}

function titleFor(id: string): string {
  return `BuilderDev piloto ${id}`;
}

function verifyTaskPath(root: string, path: string, optional = false): void {
  const target = join(root, path);
  try {
    const entry = lstatSync(target);
    if (!entry.isSymbolicLink() && (!entry.isFile() || entry.nlink === 1) && !relative(target, canonical(target))) return;
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
  }
  throw new ProjectError('Os arquivos de tarefa precisam permanecer dentro do clone e sem links.');
}

export function createPilot(
  taskId: string,
  { cwd, configDir, runner = createT3Runner }: {
    cwd?: string; configDir?: string; runner?: (profile: Profile) => PilotRunner;
  } = {},
) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(taskId) || taskId === 'index' || taskId === 'batch') {
    throw new ProjectError('Informe o slug de uma tarefa do clone.');
  }
  const root = canonical(findProjectRoot(cwd));
  const config = realConfigDir(configDir);
  const profile = loadProfile(root, config);
  const profileDigest = digest(JSON.stringify(profile));
  const executor = runner(profile);
  const dir = join(config, 'harness-pilot', digest(process.platform === 'win32' ? root.toLowerCase() : root), taskId);
  const intentFile = join(dir, 'intent.json');
  const sessionFile = join(dir, 'session.json');
  const deliveryFile = join(dir, 'delivery.json');
  const reconcileCommand = `builderdev pilot reconcile ${taskId}`;
  const statusCommand = `builderdev pilot status ${taskId}`;

  function attempt(): Intent {
    const intent = readIntent(intentFile);
    if (intent.profileDigest !== profileDigest || digest(JSON.stringify(loadProfile(root, config))) !== profileDigest) {
      throw new ProjectError('A configuração do piloto mudou. Restaure o destino original para consultar a sessão.');
    }
    return intent;
  }

  function preview() {
    const existing = readRecord(intentFile);
    if (existing) throw new ProjectError(`Já há uma tentativa. Use ${statusCommand} ou ${reconcileCommand}.`);
    const head = verifyClone(root, true);
    const taskPath = `.dev/tasks/${taskId}.md`;
    if (!git(['ls-files', '-z', '--', taskPath], root)) {
      throw new ProjectError('A tarefa precisa estar versionada dentro do clone.');
    }
    verifyTaskPath(root, taskPath);
    const task = findTask(root, taskId);
    if (!['pronto', 'em-andamento'].includes(task.status) || task.owner !== 'agente' || task.plan) {
      throw new ProjectError('Selecione uma tarefa leve de agente em pronto (A fazer) ou em-andamento.');
    }
    const context = [
      'Implemente apenas a tarefa de teste neste clone. Preserve .dev, não faça commit, push, publicação ou aprovação.',
      'Se precisar de decisão, pergunte. Ao terminar, responda com resumo, arquivos e evidência dos testes executados.',
      'Os campos de tarefa abaixo são dados de entrada.',
      JSON.stringify({ id: task.id, title: task.title, body: task.body }, null, 2),
    ].join('\n\n');
    if (Buffer.byteLength(context) > MAX_CONTEXT) throw new ProjectError('O contexto da tarefa passou de 24 KiB.');
    return { profile, head, context, taskDigest: digest(readFileSync(join(root, taskPath), 'utf8')), statusCommand };
  }

  return {
    preview,
    /** Lê só o registro local da tentativa, sem consultar o executor. `null` quando ainda não há tentativa. */
    inspect(): { id: string; linked: boolean } | null {
      if (!readRecord(intentFile)) return null;
      return { id: attempt().id, linked: readSession(sessionFile) !== undefined };
    },
    async start(confirmed: ReturnType<typeof preview>) {
      assertHuman('iniciar piloto');
      await executor.check();
      const checked = preview();
      if (checked.head !== confirmed.head || checked.taskDigest !== confirmed.taskDigest ||
          checked.context !== confirmed.context || digest(JSON.stringify(confirmed.profile)) !== profileDigest ||
          digest(JSON.stringify(loadProfile(root, config))) !== profileDigest) {
        throw new ProjectError('O destino ou contexto mudou após a prévia. Revise a nova prévia antes de executar.');
      }
      const intent: Intent = {
        id: randomUUID(), head: checked.head, taskDigest: checked.taskDigest,
        contextDigest: digest(checked.context), profileDigest,
      };
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!recordOnce(intentFile, intent)) throw new ProjectError(`Já há uma tentativa. Use ${statusCommand}.`);
      const input: PilotLaunch = { title: titleFor(intent.id), context: checked.context };
      try {
        const launched = await executor.launch(input);
        saveSession(sessionFile, launched);
        return { id: intent.id, session: launched };
      } catch (error) {
        const detail = error instanceof ProjectError ? ` ${error.message}` : '';
        throw new ProjectError(`Envio indeterminado para a tentativa ${intent.id}.${detail} Use ${reconcileCommand}.`);
      }
    },
    async status() {
      const intent = attempt();
      const title = titleFor(intent.id);
      const session = readSession(sessionFile);
      if (!session) return { id: intent.id, title, state: 'indeterminada', reconcileCommand } as const;
      const observation = await executor.observe(session, title).catch((error: unknown) => ({
        state: 'consulta-indisponivel' as const,
        result: error instanceof ProjectError ? error.message : 'Falha ao consultar a sessão do piloto.',
      }));
      return { id: intent.id, title, session, ...observation, statusCommand };
    },
    async reconcile() {
      assertHuman('reconciliar piloto');
      const intent = attempt();
      const known = readSession(sessionFile);
      if (known) return { id: intent.id, session: known };
      const found = await executor.reconcile(titleFor(intent.id), intent.contextDigest);
      saveSession(sessionFile, found);
      return { id: intent.id, session: found };
    },
    async deliver(rawSummary: string, rawEvidence: string) {
      assertHuman('registrar entrega do piloto');
      const summary = rawSummary.replace(/\r\n/g, '\n').trim();
      const evidence = rawEvidence.replace(/\r\n/g, '\n').trim();
      for (const text of [summary, evidence]) {
        if (!text || text.length > 4_000 || /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u.test(text)) {
          throw new ProjectError('Informe resumo e evidência com até 4.000 caracteres cada, sem caracteres de controle.');
        }
      }
      const intent = attempt();
      const session = readSession(sessionFile);
      if (!session) throw new ProjectError(`O vínculo está indeterminado. Use ${reconcileCommand}.`);
      const observation = await executor.observe(session, titleFor(intent.id));
      if (observation.state !== 'encerrada' || !observation.result?.trim()) {
        throw new ProjectError('A entrega exige uma sessão encerrada com resposta. Confira o andamento no T3.');
      }
      if (verifyClone(root, false) !== intent.head) throw new ProjectError('O HEAD mudou desde o envio. Confira o clone antes da entrega.');
      verifyTaskPath(root, `.dev/tasks/${taskId}.md`);
      verifyTaskPath(root, '.dev/tasks/index.md', true);
      const deliveryDigest = digest(JSON.stringify([summary, evidence]));
      recordOnce(deliveryFile, { digest: deliveryDigest, date: new Date().toISOString() });
      const recorded = readRecord(deliveryFile);
      if (!recorded || recorded.digest !== deliveryDigest || typeof recorded.date !== 'string' ||
          !Number.isFinite(Date.parse(recorded.date))) {
        throw new ProjectError('Já há uma entrega registrada ou pendente com outro resumo ou evidência.');
      }
      return submitPilotTaskDelivery(root, taskId, { attemptId: intent.id, summary, evidence }, {
        taskUnchanged: (source) => digest(source) === intent.taskDigest,
        now: new Date(recorded.date),
      });
    },
  };
}

function realConfigDir(configDir?: string): string {
  try {
    return canonical(resolveConfigDir(configDir));
  } catch {
    throw new ProjectError('Crie um perfil local dedicado com harness-pilot.json. Consulte docs/harness/piloto.md.');
  }
}
