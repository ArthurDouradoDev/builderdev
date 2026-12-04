import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeRoute } from '../../src/dashboard/write';
import { AGENT_ENV } from '../../src/plan/approve';
import { findPlan } from '../../src/plan/find';
import { notePath } from '../../src/plan/notes';
import { planStatus, readPlanLog } from '../../src/plan/status';
import { readState, startPhase } from '../../src/state';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let base: string;
let root: string;
let project: string;
const HUMAN = {} as NodeJS.ProcessEnv;
const ctx = () => ({ root, env: HUMAN });

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-write-'));
  root = join(base, 'projetos');
  project = join(root, 'meu projeto');
  mkdirSync(join(project, '.dev'), { recursive: true });
  mkdirSync(join(root, 'sem bd'));
  git(project, 'init', '-q', '-b', 'main');
  writeFileSync(join(project, '.dev/builderdev.json'), JSON.stringify({ version: '0.2.0', synced: '2000-01-01', approval_since: '2000-01-01', managed: {} }));
  writePlan(project, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }]));
  git(project, 'add', '-A');
  commit(project, 'chore: base');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

const url = (rest: string) => `/api/projects/meu%20projeto/plans/demo${rest}`;
const statusOf = (id: string) => planStatus(findPlan(project, 'demo'), readPlanLog(project), readState(project)).phases.find((p) => p.id === id)!.status;

describe('rotas de escrita do painel', { timeout: 30_000 }, () => {
  it('aprovar cria o commit com o trailer e a fase fica concluída', async () => {
    commit(project, 'feat: f1', 'demo/f1');
    const reply = await writeRoute(url('/phases/f1/approve'), {}, ctx());
    expect(reply).toMatchObject({ status: 200, body: { refs: ['demo/f1'] } });
    expect(git(project, 'log', '-1', '--format=%s%n%(trailers:key=Plan-Approve,valueonly)').trim()).toBe('chore: aprova demo/f1\ndemo/f1');
    expect(statusOf('f1')).toBe('concluida');
  });

  it('rejeitar grava o motivo na nota de retomada e reativa a fase', async () => {
    commit(project, 'feat: f1', 'demo/f1');
    // A reativação vale a partir de um instante depois da entrega; no teste, tudo cai no mesmo segundo.
    const later = { ...ctx(), now: () => new Date(Date.now() + 1000) };
    const reply = await writeRoute(url('/phases/f1/reject'), { motivo: 'o botão some no tema escuro' }, later);
    expect(reply?.status).toBe(200);
    expect(readFileSync(join(project, notePath('demo', 'f1')), 'utf8')).toMatch(/^Rejeitada: o botão some no tema escuro\n/);
    expect(readState(project)).toMatchObject({ plan: 'demo', phase: 'f1' });
    expect(statusOf('f1')).toBe('ativa');
  });

  it('rejeitar sem motivo dá 400 e não mexe em nada', async () => {
    commit(project, 'feat: f1', 'demo/f1');
    expect((await writeRoute(url('/phases/f1/reject'), { motivo: '  ' }, ctx()))?.status).toBe(400);
    expect(readState(project)).toBeNull();
  });

  it('fase não entregue dá 409', async () => {
    expect(await writeRoute(url('/phases/f1/approve'), {}, ctx())).toMatchObject({ status: 409, body: { error: expect.stringMatching(/pendente/) } });
    commit(project, 'feat: f1', 'demo/f1');
    await writeRoute(url('/phases/f1/approve'), {}, ctx());
    expect((await writeRoute(url('/phases/f1/approve'), {}, ctx()))?.status).toBe(409);
    expect((await writeRoute(url('/phases/f1/reject'), { motivo: 'x' }, ctx()))?.status).toBe(409);
  });

  it('projeto fora da varredura, sem BuilderDev, plano ou fase inexistente dão 404', async () => {
    for (const path of [
      '/api/projects/nada/plans/demo/phases/f1/approve',
      '/api/projects/sem%20bd/plans/demo/phases/f1/approve',
      '/api/projects/%2e%2e/plans/demo/meta',
      '/api/projects/meu%20projeto/plans/outro/meta',
      url('/phases/f9/approve'),
    ]) {
      expect((await writeRoute(path, {}, ctx()))?.status, path).toBe(404);
    }
  });

  it('dentro de uma sessão de agente, aprovar e rejeitar dão 403', async () => {
    commit(project, 'feat: f1', 'demo/f1');
    for (const key of AGENT_ENV) {
      const agent = { root, env: { [key]: '1' } as NodeJS.ProcessEnv };
      expect((await writeRoute(url('/phases/f1/approve'), {}, agent))?.status, key).toBe(403);
      expect((await writeRoute(url('/phases/f1/reject'), { motivo: 'x' }, agent))?.status, key).toBe(403);
    }
    expect(statusOf('f1')).toBe('entregue');
  });

  it('rota que não é de escrita devolve null', async () => {
    expect(await writeRoute('/api/projects', {}, ctx())).toBeNull();
    expect(await writeRoute(url('/phases/f1/apagar'), {}, ctx())).toBeNull();
  });

  it('meta grava priority e target; inválida dá 422; o commit leva só o plano, sem o trailer da fase ativa', async () => {
    const planFile = join(project, '.dev/plans/demo.md');
    expect(await writeRoute(url('/meta'), { priority: 'alta', target: '2026-12-01' }, ctx())).toMatchObject({
      status: 200,
      body: { changed: true, priority: 'alta', target: '2026-12-01' },
    });
    expect(readFileSync(planFile, 'utf8')).toContain('priority: alta\ntarget: 2026-12-01\nphases:');
    expect((await writeRoute(url('/meta'), { target: '2026-13-01' }, ctx()))?.status).toBe(422);
    expect((await writeRoute(url('/meta'), { target: 5 }, ctx()))?.status).toBe(400);
    expect((await writeRoute(url('/meta'), {}, ctx()))?.status).toBe(400);

    // Outra mudança no index e uma fase ativa: nenhuma das duas entra no commit da meta.
    writeFileSync(join(project, 'outro.txt'), 'preparado\n');
    git(project, 'add', 'outro.txt');
    startPhase(project, 'demo/f1');
    const reply = await writeRoute(url('/meta/commit'), {}, ctx());
    expect(reply?.status).toBe(200);
    expect(git(project, 'log', '-1', '--format=%s%n%b').trim()).toBe('docs: meta do plano demo');
    expect(git(project, 'show', '--name-only', '--format=', 'HEAD').trim()).toBe('.dev/plans/demo.md');
    expect(git(project, 'status', '--porcelain', '--', '.dev/plans/demo.md').trim()).toBe('');
    expect(git(project, 'diff', '--cached', '--name-only').trim()).toBe('outro.txt');
    expect(statusOf('f1')).toBe('ativa');

    // Sem mudança, não há o que commitar.
    expect((await writeRoute(url('/meta/commit'), {}, ctx()))?.status).toBe(409);
  });

  it('meta do projeto grava projectPriority, goal, apetite e startedAt em .dev/builderdev.json preservando sync; inválida dá 422/400', async () => {
    const metaUrl = '/api/projects/meu%20projeto/meta';
    const events: string[] = [];
    const reply = await writeRoute(
      metaUrl,
      { projectPriority: 'foco', goal: 'Lançar torre', apetite: 4, startedAt: '2026-12-01' },
      { ...ctx(), onWrite: ({ pathname }) => events.push(pathname) },
    );
    expect(reply).toEqual({
      status: 200,
      body: { projectPriority: 'foco', goal: 'Lançar torre', apetite: 4, startedAt: '2026-12-01' },
    });
    await new Promise((r) => setImmediate(r));
    expect(events).toEqual([metaUrl]);

    const raw = JSON.parse(readFileSync(join(project, '.dev/builderdev.json'), 'utf8')) as Record<string, unknown>;
    expect(raw.version).toBe('0.2.0');
    expect(raw.approval_since).toBe('2000-01-01');
    expect(raw.projectPriority).toBe('foco');

    expect((await writeRoute(metaUrl, { projectPriority: 'desconhecida' }, ctx()))?.status).toBe(422);
    expect((await writeRoute(metaUrl, { apetite: 0 }, ctx()))?.status).toBe(422);
    expect((await writeRoute(metaUrl, { apetite: 53 }, ctx()))?.status).toBe(422);
    expect((await writeRoute(metaUrl, { apetite: '4' }, ctx()))?.status).toBe(400);
    expect((await writeRoute(metaUrl, { startedAt: '2026-02-30' }, ctx()))?.status).toBe(422);
    expect((await writeRoute(metaUrl, {}, ctx()))?.status).toBe(400);
    expect((await writeRoute('/api/projects/sem%20bd/meta', { projectPriority: 'foco' }, ctx()))?.status).toBe(404);
  });

  it('writeRoute de tarefas aplica regras de painel, 403 para agente, 409 em transição ilegal e 404 em ausente', async () => {
    const baseUrl = '/api/projects/meu%20projeto/tasks';
    const created = await writeRoute(
      baseUrl,
      { title: 'Revisar card', status: 'em-andamento', owner: 'agente', urgency: 'alta', importance: 'alta' },
      ctx(),
    );
    expect(created?.status).toBe(201);
    const id = (created?.body as { task: { id: string } }).task.id;

    // Agente em em-andamento não pode pular direto para concluida nem entrar em aguardando-validacao pelo painel
    expect((await writeRoute(`${baseUrl}/${id}`, { status: 'concluida' }, ctx()))?.status).toBe(409);
    expect((await writeRoute(`${baseUrl}/${id}`, { status: 'aguardando-validacao' }, ctx()))?.status).toBe(409);

    // Sem motivo na revisão rejeitada dá 400
    expect((await writeRoute(`${baseUrl}/${id}/review`, { action: 'reject', motivo: '  ' }, ctx()))?.status).toBe(400);
    // Fora de aguardando-validacao dá 409
    expect((await writeRoute(`${baseUrl}/${id}/review`, { action: 'approve' }, ctx()))?.status).toBe(409);

    // Sessão de agente não pode revisar nem concluir no batch ou atualização
    for (const key of AGENT_ENV) {
      const agent = { root, env: { [key]: '1' } as NodeJS.ProcessEnv };
      expect((await writeRoute(`${baseUrl}/${id}`, { status: 'concluida' }, agent))?.status, key).toBe(403);
      expect((await writeRoute(`${baseUrl}/${id}/review`, { action: 'approve' }, agent))?.status, key).toBe(403);
      expect((await writeRoute(`${baseUrl}/batch`, { ids: [id], action: 'archive' }, agent))?.status, key).toBe(403);
    }

    // Tarefa inexistente dá 404
    expect((await writeRoute(`${baseUrl}/nao-existe`, { title: 'x' }, ctx()))?.status).toBe(404);
  });
});
