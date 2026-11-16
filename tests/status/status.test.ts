import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readPlanSteps } from '../../src/git/log';
import { findPlan, listPlans } from '../../src/plan/find';
import { formatPlanStatus, planStatus, readPlanLog, type PhaseState } from '../../src/plan/status';
import { STATE_FILE, clearState, readState, startPhase, writeState } from '../../src/state';
import { buildCli, runCli, type BuiltCli } from '../helpers/cli';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let root: string;

beforeEach(() => {
  root = makeRepo('builderdev-status-');
});

afterEach(() => {
  removeRepo(root);
});

const LINEAR = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }];
const PARALLEL = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3', needs: ['f1'] }, { id: 'f4', needs: ['f2', 'f3'] }];

/** Status do plano `id` como `[fase, status, bloqueios, nº de commits]`. */
function statusOf(id: string, { all = false } = {}): Array<[string, string, string[], number]> {
  const phases = planStatus(findPlan(root, id), readPlanSteps(root, { all }), readState(root)).phases;
  return phases.map((p: PhaseState) => [p.id, p.status, p.blockedBy, p.commits.length]);
}

describe('status derivado do git', { timeout: 30_000 }, () => {
  it('cadeia linear: cada fase depende da anterior', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    expect(statusOf('linear')).toEqual([
      ['f1', 'pendente', [], 0],
      ['f2', 'bloqueada', ['f1'], 0],
      ['f3', 'bloqueada', ['f2'], 0],
    ]);

    commit(root, 'feat: f1', 'linear/f1');
    expect(statusOf('linear')).toEqual([
      ['f1', 'concluida', [], 1],
      ['f2', 'pendente', [], 0],
      ['f3', 'bloqueada', ['f2'], 0],
    ]);

    commit(root, 'feat: f2', 'linear/f2');
    commit(root, 'fix: ajuste da f2', 'linear/f2');
    expect(statusOf('linear')).toEqual([
      ['f1', 'concluida', [], 1],
      ['f2', 'concluida', [], 2],
      ['f3', 'pendente', [], 0],
    ]);
  });

  it('needs paralelo: f3 é liberada só com a f1, e f4 espera f2 e f3', () => {
    writePlan(root, 'par', planSource('par', PARALLEL));
    commit(root, 'feat: f1', 'par/f1');

    expect(statusOf('par')).toEqual([
      ['f1', 'concluida', [], 1],
      ['f2', 'pendente', [], 0],
      ['f3', 'pendente', [], 0],
      ['f4', 'bloqueada', ['f2', 'f3'], 0],
    ]);

    commit(root, 'feat: f3', 'par/f3');
    expect(statusOf('par').slice(2)).toEqual([
      ['f3', 'concluida', [], 1],
      ['f4', 'bloqueada', ['f2'], 0],
    ]);
  });

  it('ignora commits sem trailer e trailers de outros planos, e aceita a chave em minúsculas', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'chore: sem trailer');
    commit(root, 'feat: outro plano', 'outro/f1', 'linear-2/f1');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'feat: f1', '-m', 'plan-step: linear/f1');

    expect(statusOf('linear').map(([id, status]) => [id, status])).toEqual([
      ['f1', 'concluida'],
      ['f2', 'pendente'],
      ['f3', 'bloqueada'],
    ]);
  });

  it('um commit pode concluir várias fases, e cada fase lista seus commits', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    const hash = commit(root, 'feat: f1 e f2', 'linear/f1', 'linear/f2');

    const steps = readPlanSteps(root);
    expect(steps.get('linear/f1')).toEqual([hash]);
    expect(steps.get('linear/f2')).toEqual([hash]);
  });

  it('repositório sem commits: nada concluído, sem erro', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));

    expect(readPlanSteps(root).size).toBe(0);
    expect(readPlanSteps(root, { all: true }).size).toBe(0);
    expect(statusOf('linear')[0]).toEqual(['f1', 'pendente', [], 0]);
  });

  it('trailer em outra branch só aparece com --all', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'chore: base');
    git(root, 'switch', '-q', '-c', 'outra');
    commit(root, 'feat: f1', 'linear/f1');
    git(root, 'switch', '-q', 'main');

    expect(statusOf('linear')[0]).toEqual(['f1', 'pendente', [], 0]);
    expect(statusOf('linear', { all: true })[0]).toEqual(['f1', 'concluida', [], 1]);
  });
});

describe('fase ativa', { timeout: 30_000 }, () => {
  it('start grava o estado local e a fase aparece como ativa', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'feat: f1', 'linear/f1');

    const result = startPhase(root, 'linear/f2', { now: new Date('2026-09-29T12:00:00Z') });

    expect(result.warnings).toEqual([]);
    expect(result.title).toBe('Fase f2');
    expect(JSON.parse(readFileSync(join(root, STATE_FILE), 'utf8'))).toEqual({
      plan: 'linear',
      phase: 'f2',
      startedAt: '2026-09-29T12:00:00.000Z',
    });
    expect(statusOf('linear').map(([id, status]) => [id, status])).toEqual([
      ['f1', 'concluida'],
      ['f2', 'ativa'],
      ['f3', 'bloqueada'],
    ]);
  });

  it('fase bloqueada: start recusa sem --force e ativa com --force, mantendo o bloqueio visível', () => {
    writePlan(root, 'par', planSource('par', PARALLEL));

    expect(() => startPhase(root, 'par/f4')).toThrow('par/f4 está bloqueada: aguarda f2, f3 (use --force para ativar mesmo assim)');
    expect(readState(root)).toBeNull();

    const result = startPhase(root, 'par/f4', { force: true });
    expect(result.warnings).toEqual(['par/f4 está bloqueada: aguarda f2, f3']);
    expect(statusOf('par')[3]).toEqual(['f4', 'ativa', ['f2', 'f3'], 0]);
  });

  it('fase concluída vence a ativa, e start avisa', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'feat: f1', 'linear/f1');

    const result = startPhase(root, 'linear/f1');

    expect(result.warnings[0]).toMatch(/^linear\/f1 já está concluída \([0-9a-f]{7}\)/);
    expect(statusOf('linear')[0]![1]).toBe('concluida');
  });

  it('start valida plano e fase, e registra a fase anterior', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));

    expect(() => startPhase(root, 'linear')).toThrow('formato <plano>/<fase>');
    expect(() => startPhase(root, 'nada/f1')).toThrow('plano "nada" não encontrado em .dev/plans/ (existentes: linear)');
    expect(() => startPhase(root, 'linear/f9')).toThrow('fase "f9" não existe no plano linear (fases: f1, f2, f3)');

    startPhase(root, 'linear/f1');
    commit(root, 'feat: f1', 'linear/f1');
    expect(startPhase(root, 'linear/f2').previous).toMatchObject({ plan: 'linear', phase: 'f1' });
  });

  it('stop limpa o estado; estado corrompido conta como nenhum', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    startPhase(root, 'linear/f1');

    expect(clearState(root)).toMatchObject({ plan: 'linear', phase: 'f1' });
    expect(existsSync(join(root, STATE_FILE))).toBe(false);
    expect(clearState(root)).toBeNull();

    writeFileSync(join(root, STATE_FILE), '{"plan": "linear",');
    expect(readState(root)).toBeNull();
    writeFileSync(join(root, STATE_FILE), '{"plan": "linear"}');
    expect(readState(root)).toBeNull();
  });
});

describe('listPlans', () => {
  it('ignora as subpastas, onde o /setup guarda os planos originais', () => {
    writePlan(root, 'novo', planSource('novo', LINEAR));
    mkdirSync(join(root, '.dev/plans/originais'));
    writeFileSync(join(root, '.dev/plans/originais/ROADMAP.md'), '# Roadmap antigo\n\n- [x] etapa 1\n');
    expect(listPlans(root).map((p) => p.path)).toEqual(['.dev/plans/novo.md']);
  });
});

describe('formatPlanStatus', { timeout: 30_000 }, () => {
  it('segue o formato da tabela do plano', () => {
    writePlan(
      root,
      'v1',
      planSource('v1', [
        { id: 'f1', title: 'Fundação' },
        { id: 'f2', title: 'Status derivado' },
        { id: 'f3', title: 'Memória', needs: ['f1'] },
        { id: 'f4', title: 'Hooks', needs: ['f2', 'f3'] },
      ]),
    );
    const hash = commit(root, 'feat: f1', 'v1/f1');
    startPhase(root, 'v1/f2');

    expect(formatPlanStatus(planStatus(findPlan(root, 'v1'), readPlanSteps(root), readState(root)))).toBe(
      [
        'v1 · Plano v1 · feature',
        `  f1  concluída  Fundação         ${hash.slice(0, 7)}`,
        '  f2  ativa      Status derivado',
        '  f3  pendente   Memória',
        '  f4  bloqueada  Hooks            aguarda f2, f3',
      ].join('\n'),
    );
  });
});

describe('builderdev status (CLI)', { timeout: 30_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  it('--json traz a fase ativa e, por fase, status, dependências e commits', () => {
    writePlan(root, 'par', planSource('par', PARALLEL));
    const hash = commit(root, 'feat: f1', 'par/f1');
    expect(runCli(cli, root, 'start', 'par/f2').status).toBe(0);

    const r = runCli(cli, root, 'status', 'par', '--json');

    expect(r.status).toBe(0);
    const data = JSON.parse(r.stdout);
    expect(data.active).toMatchObject({ plan: 'par', phase: 'f2' });
    expect(data.plans).toHaveLength(1);
    expect(data.plans[0]).toMatchObject({ id: 'par', title: 'Plano par', path: '.dev/plans/par.md', type: 'feature' });
    const none = { approvals: [], elsewhere: null, gates: [] };
    expect(data.plans[0].phases).toEqual([
      { id: 'f1', title: 'Fase f1', status: 'concluida', needs: null, dependsOn: [], blockedBy: [], commits: [hash], deliveredAt: expect.any(String), ...none },
      { id: 'f2', title: 'Fase f2', status: 'ativa', needs: null, dependsOn: ['f1'], blockedBy: [], commits: [], deliveredAt: null, ...none },
      { id: 'f3', title: 'Fase f3', status: 'pendente', needs: ['f1'], dependsOn: ['f1'], blockedBy: [], commits: [], deliveredAt: null, ...none },
      { id: 'f4', title: 'Fase f4', status: 'bloqueada', needs: ['f2', 'f3'], dependsOn: ['f2', 'f3'], blockedBy: ['f2', 'f3'], commits: [], deliveredAt: null, ...none },
    ]);
    expect(data).toMatchObject({ approvalSince: null, lostTrailers: [] });
  });

  it('--json inclui priority e target, null quando ausentes', () => {
    const source = planSource('a', [{ id: 'f1' }]).replace('title: Plano a\n', 'title: Plano a\npriority: alta\ntarget: 2026-11-15\n');
    writePlan(root, 'a', source);
    writePlan(root, 'b', planSource('b', [{ id: 'f1' }]));

    const data = JSON.parse(runCli(cli, root, 'status', '--json').stdout);

    expect(data.plans.map((p: { id: string; priority: unknown; target: unknown }) => [p.id, p.priority, p.target])).toEqual([
      ['a', 'alta', '2026-11-15'],
      ['b', null, null],
    ]);
  });

  it('o cabeçalho mostra prioridade e meta', () => {
    writePlan(root, 'a', planSource('a', [{ id: 'f1' }]).replace('title: Plano a\n', 'title: Plano a\npriority: alta\ntarget: 2026-11-15\n'));

    expect(runCli(cli, root, 'status', 'a').stdout.split('\n')[0]).toBe('a · Plano a · feature · alta · meta 15/11/2026');
  });

  it('mostra type declarado no cabeçalho e gates no JSON', () => {
    writePlan(root, 'demo', planSource('demo', [{ id: 'f1', gates: ['design', 'ux'] }]).replace('phases:', 'type: ui\nphases:'));
    expect(runCli(cli, root, 'status', 'demo').stdout.split('\n')[0]).toBe('demo · Plano demo · ui');
    expect(JSON.parse(runCli(cli, root, 'status', 'demo', '--json').stdout).plans[0]).toMatchObject({
      type: 'ui', phases: [{ gates: ['design', 'ux'] }],
    });
  });

  describe('previsão pelo ritmo', () => {
    const FIVE = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }, { id: 'f5' }];

    function commitAt(date: string, subject: string, ref: string) {
      process.env.GIT_COMMITTER_DATE = date;
      try {
        commit(root, subject, ref);
      } finally {
        delete process.env.GIT_COMMITTER_DATE;
      }
    }

    /** Plano `id` com `created` e a meta dada; f1 a f3 concluídas em 2 dias cada, o que dá o ritmo de 2 dias por fase. */
    function pacedPlan(id: string, target?: string) {
      const fields = `created: 2026-10-01\n${target ? `target: ${target}\n` : ''}`;
      writePlan(root, id, planSource(id, FIVE).replace(`title: Plano ${id}\n`, `title: Plano ${id}\n${fields}`));
      commitAt('2026-10-03T00:00:00Z', 'feat: f1', `${id}/f1`);
      commitAt('2026-10-05T00:00:00Z', 'feat: f2', `${id}/f2`);
      commitAt('2026-10-07T00:00:00Z', 'feat: f3', `${id}/f3`);
    }

    it('meta distante: a linha traz previsão, no prazo e o ritmo', () => {
      pacedPlan('a', '2099-12-31');

      const lines = runCli(cli, root, 'status', 'a').stdout.split('\n');

      expect(lines[0]).toBe('a · Plano a · feature · meta 31/12/2099');
      expect(lines[1]).toMatch(/^ {2}previsão \d{2}\/\d{2}(\/\d{4})? · no prazo \(meta 31\/12\/2099\) · ritmo 2,0 dias\/fase$/);
      expect(lines[2]).toMatch(/^ {2}f1 {2}concluída/);
    });

    it('meta no passado: atrasado', () => {
      pacedPlan('a', '2000-01-01');
      expect(runCli(cli, root, 'status', 'a').stdout.split('\n')[1]).toMatch(/· atrasado \(meta 01\/01\/2000\) · ritmo 2,0 dias\/fase$/);
    });

    it('sem meta: previsão e ritmo; o ritmo vale para todos os planos, também quando só um é pedido', () => {
      pacedPlan('a');
      writePlan(root, 'b', planSource('b', [{ id: 'f1' }]));

      const line = runCli(cli, root, 'status', 'b').stdout.split('\n')[1];

      expect(line).toMatch(/^ {2}previsão \d{2}\/\d{2}(\/\d{4})? · ritmo 2,0 dias\/fase$/);
    });

    it('menos de 3 fases concluídas: sem número inventado', () => {
      writePlan(root, 'a', planSource('a', FIVE).replace('title: Plano a\n', 'title: Plano a\ncreated: 2026-10-01\ntarget: 2099-12-31\n'));
      commitAt('2026-10-03T00:00:00Z', 'feat: f1', 'a/f1');

      const out = runCli(cli, root, 'status', 'a').stdout.split('\n');

      expect(out[1]).toBe('  previsão depois de 3 fases concluídas (meta 31/12/2099)');
      const data = JSON.parse(runCli(cli, root, 'status', 'a', '--json').stdout);
      expect(data.pace).toBeNull();
      expect(data.plans[0]).toMatchObject({ forecast: null, deadline: 'sem-historico' });
    });

    it('--json inclui o ritmo e, por plano, previsão e situação da meta', () => {
      pacedPlan('a', '2099-12-31');
      pacedPlan('c');

      const data = JSON.parse(runCli(cli, root, 'status', '--json').stdout);

      expect(data.pace).toBe(2);
      expect(data.plans.map((p: { id: string; deadline: string }) => [p.id, p.deadline])).toEqual([
        ['a', 'no-prazo'],
        ['c', 'sem-meta'],
      ]);
      expect(Date.parse(data.plans[0].forecast)).toBeGreaterThan(Date.now());
    });

    it('sem meta e sem ritmo, o plano não ganha linha nova', () => {
      writePlan(root, 'done', planSource('done', [{ id: 'f1' }]));
      git(root, 'commit', '-q', '--allow-empty', '-m', 'chore: base');
      expect(runCli(cli, root, 'status').stdout).toBe('done · Plano done · feature\n  f1  pendente  Fase f1\n');
    });
  });

  it('sem argumento mostra todos os planos, também a partir de uma subpasta', () => {
    writePlan(root, 'a', planSource('a', [{ id: 'f1' }]));
    writePlan(root, 'b', planSource('b', [{ id: 'f1' }]));
    git(root, 'commit', '-q', '--allow-empty', '-m', 'chore: base');
    const sub = join(root, '.dev/plans');

    const r = runCli(cli, sub, 'status');

    expect(r.status).toBe(0);
    expect(r.stdout).toBe('a · Plano a · feature\n  f1  pendente  Fase f1\n\nb · Plano b · feature\n  f1  pendente  Fase f1\n');
  });

  it('start de fase bloqueada sai com 1 e explica; plano inexistente também', () => {
    writePlan(root, 'par', planSource('par', PARALLEL));

    const blocked = runCli(cli, root, 'start', 'par/f2');
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain('par/f2 está bloqueada: aguarda f1');

    const forced = runCli(cli, root, 'start', 'par/f2', '--force');
    expect(forced.status).toBe(0);
    expect(forced.stderr).toContain('aviso: par/f2 está bloqueada');
    expect(forced.stdout).toBe('fase ativa: par/f2 · Fase f2\n');

    expect(runCli(cli, root, 'status', 'zzz').stderr).toContain('plano "zzz" não encontrado');
    expect(runCli(cli, root, 'stop').stdout).toBe('fase par/f2 desativada\n');
    expect(runCli(cli, root, 'stop').stdout).toBe('nenhuma fase ativa\n');
  });

  it('avisa quando a fase ativa já foi concluída', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    runCli(cli, root, 'start', 'linear/f1');
    commit(root, 'feat: f1', 'linear/f1');

    expect(runCli(cli, root, 'status').stdout).toContain('A fase ativa linear/f1 já está concluída');
  });
});

/** Projeto que exige aprovação desde `since` (padrão: bem antes de qualquer commit do teste). */
function requireApproval(since = '2000-01-01'): void {
  mkdirSync(join(root, '.dev'), { recursive: true });
  writeFileSync(join(root, '.dev/builderdev.json'), JSON.stringify({ version: '0.2.0', synced: since, approval_since: since, managed: {} }));
}

/** Commit vazio de aprovação, como o `builderdev approve` cria. */
function approve(...refs: string[]): string {
  git(root, 'commit', '-q', '--allow-empty', '-m', 'chore: aprova', ...refs.flatMap((r) => ['--trailer', `Plan-Approve: ${r}`]));
  return git(root, 'rev-parse', 'HEAD').trim();
}

const phasesOf = (id: string) => planStatus(findPlan(root, id), readPlanLog(root, { elsewhere: true }), readState(root)).phases;

describe('entregue e concluída', { timeout: 30_000 }, () => {
  it('o commit entrega; a aprovação conclui; uma correção depois dela devolve a entregue', () => {
    requireApproval();
    writePlan(root, 'linear', planSource('linear', LINEAR));

    const delivery = commit(root, 'feat: f1', 'linear/f1');
    let [f1] = phasesOf('linear');
    expect(f1).toMatchObject({ status: 'entregue', commits: [delivery], approvals: [] });
    expect(f1!.deliveredAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const approval = approve('linear/f1');
    [f1] = phasesOf('linear');
    expect(f1).toMatchObject({ status: 'concluida', approvals: [approval] });

    commit(root, 'fix: ajuste da f1', 'linear/f1');
    [f1] = phasesOf('linear');
    expect(f1).toMatchObject({ status: 'entregue', approvals: [] });
    expect(f1!.commits).toHaveLength(2);
  });

  it('aprovação no mesmo commit da entrega (squash) conclui a fase', () => {
    requireApproval();
    writePlan(root, 'linear', planSource('linear', LINEAR));
    git(root, 'commit', '-q', '--allow-empty', '-m', 'feat: squash', '--trailer', 'Plan-Step: linear/f1', '--trailer', 'Plan-Approve: linear/f1');

    expect(phasesOf('linear')[0]!.status).toBe('concluida');
  });

  it('otimista: a dependência entregue libera a fase seguinte; estrita: só a concluída', () => {
    requireApproval();
    writePlan(root, 'oti', planSource('oti', LINEAR));
    writePlan(root, 'est', planSource('est', LINEAR).replace('title: Plano est\n', 'title: Plano est\napproval: estrita\n'));
    commit(root, 'feat: f1 dos dois', 'oti/f1', 'est/f1');

    expect(phasesOf('oti').map((p) => [p.id, p.status, p.blockedBy])).toEqual([
      ['f1', 'entregue', []],
      ['f2', 'pendente', []],
      ['f3', 'bloqueada', ['f2']],
    ]);
    expect(phasesOf('est').map((p) => [p.id, p.status, p.blockedBy])).toEqual([
      ['f1', 'entregue', []],
      ['f2', 'bloqueada', ['f1']],
      ['f3', 'bloqueada', ['f2']],
    ]);

    approve('est/f1');
    expect(phasesOf('est')[1]).toMatchObject({ status: 'pendente', blockedBy: [] });
  });

  it('entrega anterior ao approval_since conta como concluída; projeto sem o campo, como antes', () => {
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'feat: f1', 'linear/f1');
    expect(phasesOf('linear')[0]!.status).toBe('concluida');

    requireApproval('2999-01-01');
    expect(phasesOf('linear')[0]).toMatchObject({ status: 'concluida', approvals: [] });

    requireApproval('2000-01-01');
    expect(phasesOf('linear')[0]!.status).toBe('entregue');
  });

  it('a ativa vence a entregue só quando foi iniciada depois da entrega (fase reaberta)', () => {
    requireApproval();
    writePlan(root, 'linear', planSource('linear', LINEAR));
    writeState(root, { plan: 'linear', phase: 'f1', startedAt: '2001-01-01T00:00:00.000Z' });
    commit(root, 'feat: f1', 'linear/f1');
    // Ativada antes do commit: o estado ficou para trás, a fase está entregue.
    expect(phasesOf('linear')[0]!.status).toBe('entregue');

    writeState(root, { plan: 'linear', phase: 'f1', startedAt: new Date(Date.now() + 60_000).toISOString() });
    expect(phasesOf('linear')[0]!.status).toBe('ativa');
  });

  it('fase com o trailer só em outra branch traz o nome dela', () => {
    requireApproval();
    writePlan(root, 'linear', planSource('linear', LINEAR));
    commit(root, 'chore: base');
    git(root, 'switch', '-q', '-c', 'feat/f1');
    commit(root, 'feat: f1', 'linear/f1');
    git(root, 'switch', '-q', 'main');

    const [f1] = phasesOf('linear');
    expect(f1).toMatchObject({ status: 'pendente', elsewhere: 'feat/f1', commits: [] });
    expect(formatPlanStatus(planStatus(findPlan(root, 'linear'), readPlanLog(root, { elsewhere: true }), null))).toContain('entregue na branch feat/f1');
  });

  it('formatPlanStatus mostra a aprovação e o que aguarda validação', () => {
    requireApproval();
    writePlan(root, 'linear', planSource('linear', LINEAR));
    const d1 = commit(root, 'feat: f1', 'linear/f1');
    const a1 = approve('linear/f1');
    const d2 = commit(root, 'feat: f2', 'linear/f2');

    const text = formatPlanStatus(planStatus(findPlan(root, 'linear'), readPlanLog(root), null));
    expect(text).toContain(`f1  concluída  Fase f1  ${d1.slice(0, 7)} · aprovada ${a1.slice(0, 7)}`);
    expect(text).toContain(`f2  entregue   Fase f2  ${d2.slice(0, 7)} · aguarda validação`);
  });
});
