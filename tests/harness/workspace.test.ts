// Worktrees e fila de execução segura (f4): isolamento em raiz autorizada, alterações staged/unstaged, dois slugs
// iguais, duas fases, branch avançada, limites por host/projeto/provedor, processo órfão e cancelamento na fila.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { inspectWorktree, listWorktrees } from '../../src/git/worktree';
import { QueueError, createExecutionQueue } from '../../src/harness/queue';
import { WorkspaceError, createWorkspaceManager, selectWorkspaceContext } from '../../src/harness/workspaces';
import { init } from '../../src/init';
import { checkPhaseEligibility, eligiblePhases, nextPlans } from '../../src/plan/next';
import { pacePlan, planStatusSafe, readPlanLog } from '../../src/plan/status';
import { findPlan, listPlans } from '../../src/plan/find';
import { readState, startPhase } from '../../src/state';
import { approvePhases } from '../../src/plan/approve';
import { createTask, findTask } from '../../src/tasks/store';
import { defaultUserConfig, normalizeUserConfig, readUserConfig, updateUserConfig } from '../../src/user-config';
import { commit, git, makeRepo, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const sandboxes: string[] = [];
const spawnedPids: number[] = [];
const sha = (buf: Buffer | string) => createHash('sha256').update(buf).digest('hex');
const hashFile = (file: string) => sha(readFileSync(file));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function tmp(prefix = 'builderdev-f4-'): string {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  sandboxes.push(dir);
  return dir;
}

function initProject(prefix = 'builderdev-f4-repo-'): string {
  const repo = realpathSync.native(makeRepo(prefix));
  sandboxes.push(repo);
  init(repo);
  writeFileSync(join(repo, 'app.txt'), 'versao inicial\n', 'utf8');
  writeFileSync(join(repo, 'staged.txt'), 'base staged\n', 'utf8');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'chore: base');
  return repo;
}

function makeTask(repo: string, id: string, title = `Tarefa ${id}`) {
  const task = createTask(repo, { id, title, status: 'pronto', owner: 'agente', body: `Executar ${id}.` });
  git(repo, 'add', '.dev/tasks');
  git(repo, 'commit', '-q', '-m', `chore: tarefa ${id}`);
  return task;
}

afterEach(() => {
  for (const pid of spawnedPids.splice(0)) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* já encerrou */ }
  }
  for (const dir of sandboxes.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

describe('user-config: limites de execução separados de WIP', () => {
  it('normaliza executionLimits e worktreeRoot preservando wipLimit independente', () => {
    const defaults = defaultUserConfig();
    expect(defaults.executionLimits).toEqual({ host: 4, project: 2, provider: 2 });
    expect(defaults.worktreeRoot).toBeNull();

    const cfgDir = tmp('builderdev-f4-cfg-');
    const customRoot = join(tmp('builderdev-f4-wtroot-'), 'areas');
    const updated = updateUserConfig(
      { wipLimit: { foco: 1, ativo: 1 }, executionLimits: { host: 6, provider: 3 }, worktreeRoot: customRoot },
      cfgDir,
      {},
    );
    expect(updated.wipLimit).toEqual({ foco: 1, ativo: 1 });
    expect(updated.executionLimits).toEqual({ host: 6, project: 2, provider: 3 });
    expect(updated.worktreeRoot).toBe(customRoot);
    expect(readUserConfig(cfgDir, {}).executionLimits).toEqual({ host: 6, project: 2, provider: 3 });

    const invalid = normalizeUserConfig({
      executionLimits: { host: 0, project: 99, provider: 1.5 },
      worktreeRoot: 'bad\0path',
    });
    expect(invalid.executionLimits).toEqual(defaults.executionLimits);
    expect(invalid.worktreeRoot).toBeNull();
  });
});

describe('workspaces: isolamento, contexto selecionado, links e remoção segura', { timeout: 30_000 }, () => {
  it('preserva hashes e índice originais com alterações staged/unstaged após falha e exclui credenciais', async () => {
    const repo = initProject();
    makeTask(repo, 'tarefa-isolada');
    const cfgDir = tmp('builderdev-f4-cfg-');
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');

    // Alterações do usuário no clone original: staged, unstaged, não rastreadas, credencial e .dev não versionado.
    writeFileSync(join(repo, 'staged.txt'), 'alteracao staged do usuario\n', 'utf8');
    git(repo, 'add', 'staged.txt');
    writeFileSync(join(repo, 'app.txt'), 'alteracao unstaged do usuario\n', 'utf8');
    writeFileSync(join(repo, '.env'), 'API_KEY=segredo-real\n', 'utf8');
    writeFileSync(join(repo, 'secret.key'), 'PRIVATE-KEY\n', 'utf8');
    writeFileSync(join(repo, '.dev', '.local', 'state.json'), JSON.stringify({ plan: 'local', phase: 'f0', startedAt: '2026-12-01T00:00:00Z' }), 'utf8');
    writeFileSync(join(repo, '.dev', 'tasks', 'rascunho.md'), '---\nid: rascunho\ntitle: Rascunho\nstatus: ideia\nowner: humano\n---\nCorpo\n', 'utf8');

    const indexHashBefore = hashFile(join(repo, '.git', 'index'));
    const appHashBefore = hashFile(join(repo, 'app.txt'));
    const stagedHashBefore = hashFile(join(repo, 'staged.txt'));
    const envHashBefore = hashFile(join(repo, '.env'));
    const localStateBefore = hashFile(join(repo, '.dev', '.local', 'state.json'));
    const statusBefore = git(repo, 'status', '--porcelain=v1', '--untracked-files=all');

    const workspaces = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: wtRoot });
    const unversioned = workspaces.identifyUnversionedDev(repo);
    expect(unversioned.hasUnversioned).toBe(true);
    expect(unversioned.untracked).toContain('.dev/tasks/rascunho.md');
    expect(unversioned.untracked.some((p) => p.includes('.dev/.local'))).toBe(false);

    // Recusa credenciais, .dev/.local e escapes no contexto selecionado.
    expect(() => selectWorkspaceContext(repo, ['.env'])).toThrow(WorkspaceError);
    expect(() => selectWorkspaceContext(repo, ['secret.key'])).toThrow(WorkspaceError);
    expect(() => selectWorkspaceContext(repo, ['.dev/.local/state.json'])).toThrow(WorkspaceError);
    expect(() => selectWorkspaceContext(repo, ['../fora.txt'])).toThrow(WorkspaceError);
    expect(() => selectWorkspaceContext(repo, ['app.txt'])).toThrow(WorkspaceError);

    const queue = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      workspaces,
      executor: {
        async run({ workspace }) {
          // Worktree não recebeu credenciais, .dev/.local nem alterações staged/unstaged do usuário.
          expect(existsSync(join(workspace.worktreePath, '.env'))).toBe(false);
          expect(existsSync(join(workspace.worktreePath, 'secret.key'))).toBe(false);
          expect(existsSync(join(workspace.worktreePath, '.dev', '.local', 'state.json'))).toBe(false);
          expect(readFileSync(join(workspace.worktreePath, 'app.txt'), 'utf8')).toBe('versao inicial\n');
          expect(readFileSync(join(workspace.worktreePath, 'staged.txt'), 'utf8')).toBe('base staged\n');
          expect(existsSync(join(workspace.worktreePath, '.dev', 'tasks', 'rascunho.md'))).toBe(true);

          // Simula alteração na worktree seguida de falha.
          writeFileSync(join(workspace.worktreePath, 'app.txt'), 'alteracao parcial do agente\n', 'utf8');
          return { outcome: 'falha', error: 'falha simulada apos editar' };
        },
      },
    });

    const { job } = await queue.enqueue({
      repoDir: repo,
      work: { kind: 'task', taskId: 'tarefa-isolada' },
      provider: 'codex',
      selectedDevFiles: ['.dev/tasks/rascunho.md'],
      stageSelectedDevFiles: true,
    });
    await queue.pump();
    await queue.waitForIdle();

    const finished = queue.getJob(job.id)!;
    expect(finished.status).toBe('falha');
    expect(finished.recovery).toMatchObject({
      hasChanges: true,
      branch: finished.branch,
      worktreePath: finished.worktreePath,
    });

    // Hashes e índice do clone original continuam idênticos após a falha.
    expect(hashFile(join(repo, '.git', 'index'))).toBe(indexHashBefore);
    expect(hashFile(join(repo, 'app.txt'))).toBe(appHashBefore);
    expect(hashFile(join(repo, 'staged.txt'))).toBe(stagedHashBefore);
    expect(hashFile(join(repo, '.env'))).toBe(envHashBefore);
    expect(hashFile(join(repo, '.dev', '.local', 'state.json'))).toBe(localStateBefore);
    expect(git(repo, 'status', '--porcelain=v1', '--untracked-files=all')).toBe(statusBefore);

    // Diff preservado na worktree e bloqueio de remoção sem descarte explícito.
    const inspected = workspaces.inspectWorkspace(finished.workspaceId!);
    expect(inspected.recovery.preserved).toBe(true);
    expect(inspected.recovery.diff).toContain('alteracao parcial do agente');
    expect(() => workspaces.removeWorkspace(finished.workspaceId!, { mode: 'integrated' })).toThrow(WorkspaceError);
  });

  it('recusa caminhos inválidos, links simbólicos, redirecionamentos Git e segundo criador por adaptador', () => {
    const repo = initProject();
    const cfgDir = tmp('builderdev-f4-cfg-');
    const badInside = join(repo, '.worktrees');
    const badOutside = tmp('builderdev-f4-linkroot-');

    const mgrInside = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: badInside });
    expect(() => mgrInside.createWorkspace({ repoDir: repo, work: { kind: 'task', taskId: 'x' } })).toThrow(WorkspaceError);

    const mgr = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: badOutside });
    expect(() => mgr.registerCreator({
      adapter: 't3-code',
      owner: 'adapter',
      create() {},
      remove() {},
    })).toThrow(WorkspaceError);

    // Redirecionamento GIT_* é recusado.
    const mgrRedirect = createWorkspaceManager({
      configDir: cfgDir,
      env: { GIT_DIR: join(repo, '.git') },
      worktreeRoot: badOutside,
    });
    expect(() => mgrRedirect.anchorRepository(repo)).toThrow(WorkspaceError);

    // Link simbólico na raiz autorizada ou em subpasta é recusado (quando o SO permite criar symlink).
    const linkTarget = tmp('builderdev-f4-target-');
    const symlinkPath = join(badOutside, 'atalho');
    let symlinkCreated = false;
    try {
      symlinkSync(linkTarget, symlinkPath, 'junction');
      symlinkCreated = true;
    } catch { /* ambiente sem permissão de link */ }
    if (symlinkCreated) {
      const mgrLink = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: symlinkPath });
      expect(() => mgrLink.createWorkspace({ repoDir: repo, work: { kind: 'task', taskId: 'x' } })).toThrow(WorkspaceError);
    }

    // Link simbólico dentro de .dev também é recusado no contexto selecionado.
    const outsideFile = join(tmp('builderdev-f4-ext-'), 'vazamento.md');
    writeFileSync(outsideFile, 'segredo', 'utf8');
    const devLink = join(repo, '.dev', 'tasks', 'link-externo.md');
    let fileLinkCreated = false;
    try {
      symlinkSync(outsideFile, devLink, 'file');
      fileLinkCreated = true;
    } catch { /* ambiente Windows sem privilégio de symlink de arquivo */ }
    if (fileLinkCreated) {
      expect(() => selectWorkspaceContext(repo, ['.dev/tasks/link-externo.md'])).toThrow(WorkspaceError);
    }
  });

  it('branch avançada e remoção segura: exige integração comprovada ou descarte humano autorizado', async () => {
    const repo = initProject();
    makeTask(repo, 't-avancada');
    const cfgDir = tmp('builderdev-f4-cfg-');
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');
    const workspaces = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: wtRoot });

    const pinned = workspaces.anchorRepository(repo);
    const ws = workspaces.createWorkspace({
      repoDir: repo,
      work: { kind: 'task', taskId: 't-avancada' },
      expectedBaseSha: pinned.baseSha,
    });

    // Branch main avança depois da ancoragem.
    writeFileSync(join(repo, 'main-extra.txt'), 'avanco na main\n', 'utf8');
    git(repo, 'add', 'main-extra.txt');
    git(repo, 'commit', '-q', '-m', 'feat: avanco na main');

    // Novo enfileiramento com expectedBaseSha antigo é recusado.
    expect(() => workspaces.createWorkspace({
      repoDir: repo,
      work: { kind: 'task', taskId: 't-avancada-2' },
      expectedBaseSha: pinned.baseSha,
    })).toThrow(WorkspaceError);

    // Commit exclusivo na worktree: não foi integrado na main, portanto remoção normal é recusada.
    writeFileSync(join(ws.worktreePath, 'entrega.txt'), 'ok\n', 'utf8');
    git(ws.worktreePath, 'add', 'entrega.txt');
    git(ws.worktreePath, 'commit', '-q', '-m', 'feat: entrega na worktree');
    expect(() => workspaces.removeWorkspace(ws.id, { mode: 'integrated' })).toThrow(WorkspaceError);

    // Agente não pode autorizar descarte; humano sem confirmação ou motivo também não.
    expect(() => workspaces.removeWorkspace(ws.id, {
      mode: 'discard',
      actor: { kind: 'agent', id: 'agent:local' },
      confirmed: true,
      reason: 'descartar',
    })).toThrow(WorkspaceError);
    expect(() => workspaces.removeWorkspace(ws.id, {
      mode: 'discard',
      actor: { kind: 'user', id: 'user:local' },
      confirmed: false,
      reason: 'sem confirmacao',
    })).toThrow(WorkspaceError);

    // Após integrar o commit da worktree na main, remoção limpa e integrada é permitida.
    git(repo, 'merge', '--no-ff', '--no-edit', ws.branch);
    const removed = workspaces.removeWorkspace(ws.id, { mode: 'integrated' });
    expect(removed.state).toBe('removed');
    expect(existsSync(ws.worktreePath)).toBe(false);
    expect(listWorktrees(repo).some((w) => w.path === ws.worktreePath)).toBe(false);
  });
});

describe('queue: dois slugs iguais, duas fases, limites, cancelamento e processo órfão', { timeout: 30_000 }, () => {
  it('isola dois projetos com o mesmo slug de tarefa e atualiza tarefas somente pelo núcleo canônico', async () => {
    const repoA = initProject('builderdev-f4-a-');
    const repoB = initProject('builderdev-f4-b-');
    makeTask(repoA, 'mesmo-slug', 'Mesmo slug A');
    makeTask(repoB, 'mesmo-slug', 'Mesmo slug B');

    const cfgDir = tmp('builderdev-f4-cfg-');
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');
    const workspaces = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: wtRoot });

    const seenWorktrees = new Set<string>();
    const seenBranches = new Set<string>();

    const queue = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      workspaces,
      limits: { host: 4, project: 2, provider: 2 },
      executor: {
        async run({ job, workspace }) {
          seenWorktrees.add(workspace.worktreePath);
          seenBranches.add(workspace.branch);
          writeFileSync(join(workspace.worktreePath, 'resultado.txt'), `feito em ${job.projectId}\n`, 'utf8');
          workspaces.deliverCanonicalTask(
            workspace.id,
            'mesmo-slug',
            { attemptId: job.id, summary: `Resumo ${job.projectId}`, evidence: 'teste ok' },
            { taskUnchanged: () => true, now: new Date('2026-12-18T12:00:00Z') },
          );
          return { outcome: 'encerrada' };
        },
      },
    });

    const a = await queue.enqueue({ repoDir: repoA, work: { kind: 'task', taskId: 'mesmo-slug' }, provider: 'codex' });
    const b = await queue.enqueue({ repoDir: repoB, work: { kind: 'task', taskId: 'mesmo-slug' }, provider: 'claude' });
    expect(a.job.projectId).not.toBe(b.job.projectId);

    // Duplicata no mesmo projeto é bloqueada.
    await expect(queue.enqueue({ repoDir: repoA, work: { kind: 'task', taskId: 'mesmo-slug' }, provider: 'codex' }))
      .rejects.toMatchObject({ code: 'duplicate_work' });

    await queue.pump();
    await queue.waitForIdle();

    expect(queue.getJob(a.job.id)?.status).toBe('encerrada');
    expect(queue.getJob(b.job.id)?.status).toBe('encerrada');
    expect(seenWorktrees.size).toBe(2);
    expect(seenBranches.size).toBe(2);
    expect(findTask(repoA, 'mesmo-slug').status).toBe('aguardando-validacao');
    expect(findTask(repoB, 'mesmo-slug').status).toBe('aguardando-validacao');
    expect(findTask(repoA, 'mesmo-slug').body).toContain(a.job.projectId);
    expect(findTask(repoB, 'mesmo-slug').body).toContain(b.job.projectId);
  });

  it('executa duas fases independentes com estado por clone, bloqueia dependente e respeita aprovação', async () => {
    const repo = initProject();
    writePlan(repo, 'dag', planSource('dag', [
      { id: 'f1', title: 'Base 1', needs: [] },
      { id: 'f2', title: 'Base 2', needs: [] },
      { id: 'f3', title: 'Final', needs: ['f1', 'f2'] },
    ]));
    git(repo, 'add', '.dev/plans');
    git(repo, 'commit', '-q', '-m', 'chore: plano dag');

    // Usuário tem uma fase qualquer ou nenhuma ativa no clone principal; não será sobrescrita.
    startPhase(repo, 'dag/f1');
    const cfgDir = tmp('builderdev-f4-cfg-');
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');
    const workspaces = createWorkspaceManager({ configDir: cfgDir, env: {}, worktreeRoot: wtRoot });

    const queue = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      workspaces,
      executor: {
        async run({ workspace }) {
          const st = readState(workspace.worktreePath);
          expect(st).toMatchObject({ plan: 'dag', phase: 'f2' });
          return { outcome: 'encerrada' };
        },
      },
    });

    // f1 já está ativa no clone principal -> bloqueada como duplicata!
    await expect(queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'dag', phaseId: 'f1' }, provider: 'codex' }))
      .rejects.toMatchObject({ code: 'duplicate_work' });

    // f3 depende de f1 e f2 -> bloqueada por dependências!
    await expect(queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'dag', phaseId: 'f3' }, provider: 'codex' }))
      .rejects.toMatchObject({ code: 'blocked_by_dependencies' });

    // Verificar também eligiblePhases & checkPhaseEligibility em src/plan/next.ts:
    const entries = listPlans(repo);
    const log = readPlanLog(repo);
    const status = planStatusSafe(entries[0]!, log, readState(repo));
    const pacePlans = [pacePlan(findPlan(repo, 'dag'), status)];
    const eligible = eligiblePhases(nextPlans(pacePlans, [status]), null, readState(repo), new Date('2026-12-18T12:00:00Z'));
    expect(eligible.map((e) => `${e.plan}/${e.phase}`)).toEqual(['dag/f2']);
    expect(checkPhaseEligibility(status, 'f3')).toMatchObject({ eligible: false, reason: 'blocked_by_dependencies', blockedBy: ['f1', 'f2'] });

    // f2 é independente e executa na própria worktree sem alterar state.json do clone principal!
    const { job } = await queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'dag', phaseId: 'f2' }, provider: 'codex' });
    await queue.pump();
    await queue.waitForIdle();

    expect(queue.getJob(job.id)?.status).toBe('encerrada');
    expect(readState(repo)).toMatchObject({ plan: 'dag', phase: 'f1' });

    // Depois que f1 e f2 são entregues na main, f3 fica elegível.
    commit(repo, 'feat: entrega f1', 'dag/f1');
    commit(repo, 'feat: entrega f2', 'dag/f2');
    const enq3 = await queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'dag', phaseId: 'f3' }, provider: 'claude' });
    expect(enq3.job.status).toBe('fila');

    // Plano com aprovação estrita: entrega sem aprovação humana continua bloqueando a fase dependente.
    const strictSource = planSource('estrito', [
      { id: 'f1', title: 'Estrita 1' },
      { id: 'f2', title: 'Estrita 2', needs: ['f1'] },
    ]).replace('phases:', 'approval: estrita\nphases:');
    writePlan(repo, 'estrito', strictSource);
    git(repo, 'add', '.dev/plans');
    git(repo, 'commit', '-q', '-m', 'chore: plano estrito');
    commit(repo, 'feat: entrega estrito f1', 'estrito/f1');
    await expect(queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'estrito', phaseId: 'f2' }, provider: 'codex' }))
      .rejects.toMatchObject({ code: 'blocked_by_dependencies', details: { blockedBy: ['f1'] } });

    approvePhases(repo, 'estrito/f1', { env: {} });
    const enqStrict = await queue.enqueue({ repoDir: repo, work: { kind: 'phase', planId: 'estrito', phaseId: 'f2' }, provider: 'codex' });
    expect(enqStrict.job.status).toBe('fila');
  });

  it('limita simultaneidade por host, projeto e provedor, serializa referência e cancela na fila', async () => {
    const repoA = initProject('builderdev-f4-lim-a-');
    const repoB = initProject('builderdev-f4-lim-b-');
    makeTask(repoA, 't1');
    makeTask(repoA, 't2');
    makeTask(repoB, 't1');
    makeTask(repoB, 't2');

    const cfgDir = tmp('builderdev-f4-cfg-');
    // WIP de projeto = 1, mas limites de fila permitem host=2, project=1, provider=1.
    updateUserConfig({ wipLimit: { foco: 1, ativo: 1 }, executionLimits: { host: 2, project: 1, provider: 1 } }, cfgDir, {});
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');

    const startedOrder: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    const queue = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      autoPump: false,
      executor: {
        async run({ job }) {
          startedOrder.push(`${job.workKey}:${job.provider}:${job.projectId.slice(0, 8)}`);
          if (startedOrder.length === 1) await firstGate;
          return { outcome: 'encerrada' };
        },
      },
    });

    const a1 = await queue.enqueue({ repoDir: repoA, work: { kind: 'task', taskId: 't1' }, provider: 'codex' });
    const a2 = await queue.enqueue({ repoDir: repoA, work: { kind: 'task', taskId: 't2' }, provider: 'claude' });
    const b1 = await queue.enqueue({ repoDir: repoB, work: { kind: 'task', taskId: 't1' }, provider: 'codex' });
    const b2 = await queue.enqueue({ repoDir: repoB, work: { kind: 'task', taskId: 't2' }, provider: 'claude' });

    const started = await queue.pump();
    // a1 ocupa repoA + codex; a2 esbarra em project=1; b1 esbarra em provider=1 (codex); b2 (repoB + claude) inicia!
    expect(started.map((j) => j.id)).toEqual([a1.job.id, b2.job.id]);
    expect(queue.getJob(a2.job.id)?.status).toBe('fila');
    expect(queue.getJob(b1.job.id)?.status).toBe('fila');

    // Cancela a2 enquanto ainda está na fila: não cria worktree e nunca executa.
    const cancelled = await queue.cancel(a2.job.id, { reason: 'desistência na fila' });
    expect(cancelled.cancelledInQueue).toBe(true);
    expect(cancelled.job.status).toBe('cancelada');
    expect(cancelled.job.worktreePath).toBeNull();

    releaseFirst();
    await queue.waitForIdle();
    // Próxima bomba despacha b1 e nunca dispara a2.
    await queue.pump();
    await queue.waitForIdle();

    expect(queue.getJob(b1.job.id)?.status).toBe('encerrada');
    expect(queue.getJob(a2.job.id)?.status).toBe('cancelada');
    expect(startedOrder).toHaveLength(3);

    // Serialização explícita de alterações na mesma referência.
    const trace: string[] = [];
    await Promise.all([
      queue.serializeRef('refs/heads/main', async () => {
        trace.push('s1-in');
        await sleep(25);
        trace.push('s1-out');
      }),
      queue.serializeRef('refs/heads/main', async () => {
        trace.push('s2-in');
        trace.push('s2-out');
      }),
    ]);
    expect(trace).toEqual(['s1-in', 's1-out', 's2-in', 's2-out']);
  });

  it('detecta e encerra processo órfão preservando diff e recupera a fila após queda', async () => {
    const repo = initProject();
    makeTask(repo, 't-orfao');
    makeTask(repo, 't-seguinte');
    const cfgDir = tmp('builderdev-f4-cfg-');
    const wtRoot = join(tmp('builderdev-f4-wt-'), 'managed');

    // Lança um processo filho real que simula um executor órfão sobrevivente de uma queda do host.
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    expect(child.pid).toBeGreaterThan(0);
    spawnedPids.push(child.pid!);

    let releaseOrphanStub!: () => void;
    const orphanWait = new Promise<void>((resolve) => { releaseOrphanStub = resolve; });
    let orphanReady!: () => void;
    const readyPromise = new Promise<void>((resolve) => { orphanReady = resolve; });

    const firstHost = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      limits: { host: 1, project: 1, provider: 1 },
      executor: {
        async run({ workspace, reportPid }) {
          reportPid(child.pid!);
          writeFileSync(join(workspace.worktreePath, 'progresso.txt'), 'trabalho antes da queda\n', 'utf8');
          orphanReady();
          await orphanWait;
          return { outcome: 'encerrada' };
        },
      },
    });

    const { job: orphanJob } = await firstHost.enqueue({ repoDir: repo, work: { kind: 'task', taskId: 't-orfao' }, provider: 'codex' });
    const { job: queuedJob } = await firstHost.enqueue({ repoDir: repo, work: { kind: 'task', taskId: 't-seguinte' }, provider: 'codex' });
    await firstHost.pump();
    await readyPromise;

    // Nova instância do host após reinício: detecta o órfão vivo sem disparar o próximo antes de recuperar.
    const recoveredOrder: string[] = [];
    const secondHost = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      limits: { host: 1, project: 1, provider: 1 },
      executor: {
        async run({ job }) {
          recoveredOrder.push(job.id);
          return { outcome: 'encerrada' };
        },
      },
    });

    const peek = secondHost.recover({ terminateAliveOrphans: false });
    expect(peek.aliveOrphans.map((j) => j.id)).toEqual([orphanJob.id]);

    const reclaimed = secondHost.recover({ terminateAliveOrphans: true });
    expect(reclaimed.terminatedOrphans.map((j) => j.id)).toEqual([orphanJob.id]);

    const interrupted = secondHost.getJob(orphanJob.id)!;
    expect(interrupted.status).toBe('interrompida');
    expect(interrupted.orphan).toBe(true);
    expect(interrupted.recovery?.worktreePath).toBeTruthy();

    // O trabalho em progresso na worktree do processo órfão foi preservado!
    expect(readFileSync(join(interrupted.recovery!.worktreePath, 'progresso.txt'), 'utf8')).toBe('trabalho antes da queda\n');
    expect(inspectWorktree(interrupted.recovery!.worktreePath, interrupted.baseSha).untracked).toContain('progresso.txt');

    // A fila recuperou a vaga e despacha o trabalho pendente normalmente (sem duplicar o órfão!).
    await secondHost.pump();
    await secondHost.waitForIdle();
    expect(recoveredOrder).toEqual([queuedJob.id]);
    expect(secondHost.getJob(queuedJob.id)?.status).toBe('encerrada');

    // Trabalho interrompido segue bloqueando duplicata até ser resolvido explicitamente.
    await expect(secondHost.enqueue({ repoDir: repo, work: { kind: 'task', taskId: 't-orfao' }, provider: 'codex' }))
      .rejects.toMatchObject({ code: 'duplicate_work' });

    secondHost.resolveInterrupted(orphanJob.id, {
      mode: 'discard',
      actor: { kind: 'user', id: 'user:local' },
      confirmed: true,
      reason: 'revisado e descartado apos recuperacao',
    });
    const reEnqueued = await secondHost.enqueue({ repoDir: repo, work: { kind: 'task', taskId: 't-orfao' }, provider: 'codex' });
    expect(reEnqueued.job.status).toBe('fila');

    // Simula também um processo órfão já morto ao reabrir a fila.
    let deadRelease!: () => void;
    const deadWait = new Promise<void>((resolve) => { deadRelease = resolve; });
    let deadReady!: () => void;
    const deadReadyPromise = new Promise<void>((resolve) => { deadReady = resolve; });

    const fourthHost = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      executor: {
        async run({ workspace, reportPid }) {
          reportPid(999_999_999);
          writeFileSync(join(workspace.worktreePath, 'morto.txt'), 'parcial\n', 'utf8');
          deadReady();
          await deadWait;
          return { outcome: 'encerrada' };
        },
      },
    });
    await fourthHost.pump();
    await deadReadyPromise;

    const fifthHost = createExecutionQueue({
      configDir: cfgDir,
      env: {},
      worktreeRoot: wtRoot,
      isPidAlive: () => false,
    });
    const deadReport = fifthHost.recover();
    expect(deadReport.deadOrphans.map((j) => j.id)).toEqual([reEnqueued.job.id]);
    expect(fifthHost.getJob(reEnqueued.job.id)?.status).toBe('interrompida');
    expect(fifthHost.getJob(reEnqueued.job.id)?.recovery?.hasChanges).toBe(true);

    deadRelease();
    releaseOrphanStub();
    await firstHost.waitForIdle();
    await fourthHost.waitForIdle();
  });
});
