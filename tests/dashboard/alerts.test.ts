import { describe, expect, it } from 'vitest';
import { AWAITING_MS, IDLE_MS, IDLE_PLAN_MS, STALE_CHANGES_MS, STALLED_PHASE_MS, alertsFor, formatAge, stalledFor } from '../../src/dashboard/alerts';
import type { BuilderdevInfo } from '../../src/dashboard/builderdev';
import type { GitInfo } from '../../src/dashboard/git-info';
import type { Project } from '../../src/dashboard/scan';

const NOW = new Date('2026-10-09T12:00:00.000Z');
const MINUTE = 60_000;
const before = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

function gitWith(over: Partial<GitInfo> = {}, changes: Partial<GitInfo['changes']> = {}): GitInfo {
  return {
    branch: 'main',
    detached: false,
    lastCommit: { hash: 'abc1234', subject: 'feat: x', date: before(MINUTE), author: 'Teste' },
    changes: { modified: 0, untracked: 0, oldestMtime: null, newestMtime: null, ...changes },
    behind: 0,
    ahead: 0,
    commitsLast7Days: 1,
    lastActivity: before(MINUTE),
    ...over,
  };
}

function project(git: GitInfo | null, lastActivity: string | null = before(MINUTE)): Pick<Project, 'kind' | 'git' | 'lastActivity'> {
  return { kind: git ? 'git' : 'sem-git', git, lastActivity };
}

const codes = (p: Pick<Project, 'kind' | 'git' | 'lastActivity'>) => alertsFor(p, NOW).map((a) => a.code);

describe('alertsFor', () => {
  it('projeto em dia não tem alerta', () => {
    expect(codes(project(gitWith()))).toEqual([]);
  });

  it('mudancas-paradas: 2 dias exatos não alerta, 2 dias e 1 min alerta', () => {
    const at = (age: number) => project(gitWith({}, { modified: 1, oldestMtime: before(age), newestMtime: before(MINUTE) }));
    expect(codes(at(STALE_CHANGES_MS))).toEqual([]);
    const alerts = alertsFor(at(STALE_CHANGES_MS + MINUTE), NOW);
    expect(alerts).toEqual([{ code: 'mudancas-paradas', severity: 'atencao', message: 'mudanças sem commit há 2 dias' }]);
  });

  it('atras-do-remoto: atrás 0 não alerta, atrás 1 alerta com atenção', () => {
    expect(codes(project(gitWith({ behind: 0 })))).toEqual([]);
    expect(alertsFor(project(gitWith({ behind: 1 })), NOW)).toEqual([
      { code: 'atras-do-remoto', severity: 'atencao', message: '1 commit atrás do remoto' },
    ]);
  });

  it('sem-push: à frente 0 não alerta, à frente 3 é informativo', () => {
    expect(codes(project(gitWith({ ahead: 0 })))).toEqual([]);
    expect(alertsFor(project(gitWith({ ahead: 3 })), NOW)).toEqual([{ code: 'sem-push', severity: 'info', message: '3 commits sem push' }]);
  });

  it('sem upstream (null) não gera alerta de remoto', () => {
    expect(codes(project(gitWith({ ahead: null, behind: null })))).toEqual([]);
  });

  it('parado: 30 dias exatos não alerta, 30 dias e 1 min alerta', () => {
    expect(codes(project(gitWith(), before(IDLE_MS)))).toEqual([]);
    expect(alertsFor(project(gitWith(), before(IDLE_MS + MINUTE)), NOW)).toEqual([
      { code: 'parado', severity: 'info', message: 'sem atividade há 30 dias' },
    ]);
  });

  it('sem-git: pasta comum, também sujeita a parado', () => {
    expect(codes(project(null))).toEqual(['sem-git']);
    expect(codes(project(null, before(IDLE_MS + MINUTE)))).toEqual(['sem-git', 'parado']);
    expect(codes(project(null, null))).toEqual(['sem-git']);
  });

  it('os de atenção vêm antes dos informativos', () => {
    const git = gitWith({ ahead: 2, behind: 1 }, { modified: 1, oldestMtime: before(STALE_CHANGES_MS * 2), newestMtime: before(MINUTE) });
    expect(codes(project(git, before(IDLE_MS * 2)))).toEqual(['mudancas-paradas', 'atras-do-remoto', 'sem-push', 'parado']);
  });
});

function bdWith(over: Partial<BuilderdevInfo> = {}): BuilderdevInfo {
  return {
    plans: [
      {
        id: 'v2',
        title: 'Plano',
        created: '2026-10-01',
        priority: null,
        target: null,
        forecast: null,
        deadline: 'sem-meta',
        lastStep: before(MINUTE),
        phases: [
          { id: 'f1', title: 'Um', status: 'concluida', blockedBy: [] },
          { id: 'f2', title: 'Dois', status: 'ativa', blockedBy: [] },
        ],
        done: 1,
        total: 2,
        counts: { concluida: 1, ativa: 1, entregue: 0, bloqueada: 0, pendente: 0 },
        lintErrors: 0,
        error: null,
      },
    ],
    currentPlan: 'v2',
    active: { plan: 'v2', phase: 'f2', title: 'Dois', startedAt: before(60 * MINUTE), status: 'ativa', blockedBy: [] },
    next: [],
    outOfScope: [],
    note: null,
    lastVerify: { result: 'aprovado', at: before(5 * MINUTE), command: null, durationMs: 1000, log: null },
    memory: { knowledge: 3, bugs: 1, repeated: 0 },
    sync: { project: '0.3.0', plugin: '0.3.0', recorded: true },
    pace: null,
    awaiting: [],
    auditGaps: [],
    lostTrailers: [],
    ...over,
  };
}

const withBd = (bd: BuilderdevInfo) => ({ ...project(gitWith()), kind: 'builderdev' as const, builderdev: bd });

describe('alertsFor com BuilderDev', () => {
  it('portao-sem-auditoria traz atenção para o portão sem resultado', () => {
    const bd = bdWith({ auditGaps: [{ ref: 'v2/f1', gates: ['seguranca', 'ux'] }] });
    expect(alertsFor(withBd(bd), NOW)).toContainEqual({
      code: 'portao-sem-auditoria', severity: 'atencao', message: 'v2/f1 sem resultado de auditoria para seguranca, ux no commit de entrega',
    });
    expect(alertsFor(withBd(bdWith()), NOW).map((alert) => alert.code)).not.toContain('portao-sem-auditoria');
  });
  it('projeto BuilderDev em dia não tem alerta', () => {
    expect(alertsFor(withBd(bdWith()), NOW)).toEqual([]);
  });

  it('verify-falhou: o último verify da fase ativa falhou', () => {
    const failed = bdWith({ lastVerify: { result: 'falhou', at: before(5 * MINUTE), command: 'npm test', durationMs: 900, log: 'x.log' } });
    expect(alertsFor(withBd(failed), NOW)).toEqual([
      { code: 'verify-falhou', severity: 'atencao', message: 'verificação da f2 falhou: npm test' },
    ]);
    // sem-mudanca mantém a aprovação anterior; sem fase ativa, não há verify a julgar.
    expect(codes(withBd(bdWith({ lastVerify: { ...failed.lastVerify!, result: 'sem-mudanca' } })))).toEqual([]);
    expect(codes(withBd(bdWith({ active: null, lastVerify: failed.lastVerify })))).toEqual([]);
  });

  it('fase-bloqueada: a fase ativa tem dependência pendente', () => {
    const bd = bdWith();
    bd.active = { ...bd.active!, phase: 'f3', blockedBy: ['f2'] };
    expect(alertsFor(withBd(bd), NOW)).toEqual([{ code: 'fase-bloqueada', severity: 'atencao', message: 'fase ativa f3 bloqueada: aguarda f2' }]);
  });

  it('fase-ativa-concluida: o estado local aponta para fase já concluída', () => {
    const bd = bdWith();
    bd.active = { ...bd.active!, phase: 'f1', status: 'concluida' };
    expect(alertsFor(withBd(bd), NOW)).toEqual([
      { code: 'fase-ativa-concluida', severity: 'info', message: 'a fase ativa f1 já está concluída' },
    ]);
  });

  it('plano-invalido: algum plano tem erro no lint', () => {
    const bd = bdWith();
    bd.plans.push({ ...bd.plans[0]!, id: 'quebrado', phases: [], total: 0, done: 0, lintErrors: 1, error: 'quebrado.md:2: frontmatter inválido' });
    expect(alertsFor(withBd(bd), NOW)).toEqual([{ code: 'plano-invalido', severity: 'atencao', message: 'plano quebrado com 1 erro no lint' }]);
    bd.plans[0]!.lintErrors = 2;
    expect(alertsFor(withBd(bd), NOW)[0]!.message).toBe('planos v2, quebrado com 3 erros no lint');
  });

  it('erro-repetido: há entrada de bug com occurrences > 1', () => {
    expect(alertsFor(withBd(bdWith({ memory: { knowledge: 0, bugs: 2, repeated: 1 } })), NOW)).toEqual([
      { code: 'erro-repetido', severity: 'info', message: '1 erro registrado voltou a acontecer' },
    ]);
  });

  it('plano-atrasado e plano-em-risco: de atenção, só para esses dois estados da meta', () => {
    const plan = (over: Partial<BuilderdevInfo['plans'][number]>): BuilderdevInfo => {
      const bd = bdWith();
      bd.plans[0] = { ...bd.plans[0]!, ...over };
      return bd;
    };
    // NOW é 2026-10-09 (UTC), meio-dia: o mesmo dia local em qualquer fuso do Brasil à Europa.
    expect(alertsFor(withBd(plan({ target: '2026-10-05', deadline: 'atrasado', forecast: '2026-10-12T12:00:00.000Z' })), NOW)).toEqual([
      { code: 'plano-atrasado', plan: 'v2', severity: 'atencao', message: 'plano v2 atrasado: previsão 12/10, meta 05/10' },
    ]);
    expect(alertsFor(withBd(plan({ target: '2026-10-11', deadline: 'em-risco', forecast: '2026-10-12T12:00:00.000Z' })), NOW)).toEqual([
      { code: 'plano-em-risco', plan: 'v2', severity: 'atencao', message: 'plano v2 em risco: previsão 12/10, meta 11/10' },
    ]);
    // Atrasado sem ritmo: não há previsão a citar.
    expect(alertsFor(withBd(plan({ target: '2026-10-05', deadline: 'atrasado' })), NOW)[0]!.message).toBe('plano v2 atrasado: meta 05/10');
    // Os outros estados não alertam.
    for (const deadline of ['concluido', 'sem-meta', 'no-prazo', 'sem-historico'] as const) {
      expect(codes(withBd(plan({ target: '2026-10-20', deadline })))).toEqual([]);
    }
  });

  it('plano-em-risco: um alerta por plano, e a meta em outro ano mostra o ano', () => {
    const bd = bdWith();
    bd.plans.push({ ...bd.plans[0]!, id: 'v3', target: '2027-01-10', deadline: 'em-risco', forecast: '2027-01-12T12:00:00.000Z' });
    bd.plans.push({ ...bd.plans[0]!, id: 'v4', target: '2026-10-11', deadline: 'em-risco', forecast: '2026-10-12T12:00:00.000Z' });
    expect(alertsFor(withBd(bd), NOW).map((a) => a.message)).toEqual([
      'plano v3 em risco: previsão 12/01/2027, meta 10/01/2027',
      'plano v4 em risco: previsão 12/10, meta 11/10',
    ]);
  });

  it('fase-parada: de atenção, só com a fase ativa há mais de 3 dias e o projeto sem atividade há mais de 3 dias', () => {
    const at = (startedAgo: number, activityAgo: number | null, over: Partial<BuilderdevInfo> = {}) => {
      const bd = bdWith(over);
      if (bd.active) bd.active = { ...bd.active, startedAt: before(startedAgo) };
      return alertsFor({ ...withBd(bd), lastActivity: activityAgo === null ? null : before(activityAgo) }, NOW);
    };
    const parada = at(STALLED_PHASE_MS + MINUTE, STALLED_PHASE_MS + MINUTE);
    expect(parada).toEqual([{ code: 'fase-parada', severity: 'atencao', message: 'fase ativa f2 parada: projeto sem atividade há 3 dias' }]);

    // Nos limites exatos (3 dias), nenhum dos dois lados alerta.
    expect(at(STALLED_PHASE_MS, STALLED_PHASE_MS + MINUTE)).toEqual([]);
    expect(at(STALLED_PHASE_MS + MINUTE, STALLED_PHASE_MS)).toEqual([]);
    // Projeto com atividade recente: a fase é antiga, mas o trabalho continua.
    expect(at(10 * STALLED_PHASE_MS, MINUTE)).toEqual([]);
    // Sem data de atividade ou sem fase ativa, não há o que julgar.
    expect(at(10 * STALLED_PHASE_MS, null)).toEqual([]);
    expect(at(10 * STALLED_PHASE_MS, 10 * STALLED_PHASE_MS, { active: null })).toEqual([]);
    // Fase ativa já concluída ou bloqueada pelo --force: os outros alertas falam, este não.
    const concluida = bdWith();
    concluida.active = { ...concluida.active!, startedAt: before(10 * STALLED_PHASE_MS), status: 'concluida' };
    expect(alertsFor({ ...withBd(concluida), lastActivity: before(10 * STALLED_PHASE_MS) }, NOW).map((a) => a.code)).toEqual(['fase-ativa-concluida']);
  });

  it('stalledFor: devolve há quanto tempo o projeto está parado, ou null', () => {
    expect(stalledFor(before(4 * 24 * 60 * MINUTE), before(5 * 24 * 60 * MINUTE), NOW)).toBe(5 * 24 * 60 * MINUTE);
    expect(stalledFor('', before(IDLE_MS), NOW)).toBeNull();
    expect(stalledFor(before(IDLE_MS), 'não é data', NOW)).toBeNull();
  });

  it('plano-parado: informativo, com fase pendente, sem fase ativa e sem commit de fase há mais de 14 dias', () => {
    const idle = (ago: number, over: Partial<BuilderdevInfo['plans'][number]> = {}, bdOver: Partial<BuilderdevInfo> = {}) => {
      const bd = bdWith({ active: null, lastVerify: null, ...bdOver });
      bd.plans[0] = {
        ...bd.plans[0]!,
        lastStep: before(ago),
        counts: { concluida: 1, ativa: 0, entregue: 0, bloqueada: 0, pendente: 1 },
        phases: bd.plans[0]!.phases.map((p) => ({ ...p, status: p.id === 'f1' ? 'concluida' : 'pendente' })),
        ...over,
      };
      return alertsFor(withBd(bd), NOW);
    };
    expect(idle(IDLE_PLAN_MS + MINUTE)).toEqual([{ code: 'plano-parado', plan: 'v2', severity: 'info', message: 'plano v2 parado: sem commit de fase há 14 dias' }]);
    // 14 dias exatos não alerta.
    expect(idle(IDLE_PLAN_MS)).toEqual([]);
    // Plano concluído, com fase ativa, ilegível ou sem fases não conta como parado.
    expect(idle(IDLE_PLAN_MS * 3, { done: 2, counts: { concluida: 2, ativa: 0, entregue: 0, bloqueada: 0, pendente: 0 } })).toEqual([]);
    expect(idle(IDLE_PLAN_MS * 3, { counts: { concluida: 1, ativa: 1, entregue: 0, bloqueada: 0, pendente: 0 } })).toEqual([]);
    expect(idle(IDLE_PLAN_MS * 3, { error: 'quebrado', lintErrors: 0 })).toEqual([]);
    expect(idle(IDLE_PLAN_MS * 3, { total: 0, done: 0 })).toEqual([]);
  });

  it('plano-parado: sem nenhum commit de fase, conta a partir da criação do plano', () => {
    const bd = bdWith({ active: null, lastVerify: null });
    bd.plans[0] = { ...bd.plans[0]!, lastStep: null, created: '2026-09-01', counts: { concluida: 0, ativa: 0, entregue: 0, bloqueada: 1, pendente: 1 }, done: 0 };
    expect(alertsFor(withBd(bd), NOW).map((a) => a.message)).toEqual(['plano v2 parado: sem commit de fase há 38 dias']);
    // Criado há 13 dias e meio: não alerta; sem data de criação, não há o que medir.
    bd.plans[0]!.created = '2026-09-26';
    expect(alertsFor(withBd(bd), NOW)).toEqual([]);
    bd.plans[0]!.created = null;
    expect(alertsFor(withBd(bd), NOW)).toEqual([]);
  });

  it('fora-do-escopo: informativo, diz quantos arquivos e cita o primeiro', () => {
    expect(alertsFor(withBd(bdWith({ outOfScope: ['README.md'] })), NOW)).toEqual([
      { code: 'fora-do-escopo', severity: 'info', message: '1 arquivo alterado fora do escopo da fase f2 (primeiro: README.md)' },
    ]);
    expect(alertsFor(withBd(bdWith({ outOfScope: ['docs/guia.md', 'README.md', 'src/x.ts'] })), NOW)[0]!.message).toBe(
      '3 arquivos alterados fora do escopo da fase f2 (primeiro: docs/guia.md)',
    );
    // Sem fase ativa, nada está fora do escopo de ninguém.
    expect(alertsFor(withBd(bdWith({ active: null, lastVerify: null, outOfScope: ['README.md'] })), NOW)).toEqual([]);
  });

  it('builderdev-desatualizado: versão do projeto diferente da do plugin, ou sem registro', () => {
    const at = (sync: BuilderdevInfo['sync']) => alertsFor(withBd(bdWith({ sync })), NOW).map((a) => [a.code, a.severity, a.message]);
    expect(at({ project: '0.2.0', plugin: '0.3.0', recorded: true })).toEqual([
      ['builderdev-desatualizado', 'info', 'builderdev 0.2.0 · plugin 0.3.0 · /builderdev:sync'],
    ]);
    expect(at({ project: null, plugin: '0.3.0', recorded: false })[0]![2]).toBe('sem versão registrada · plugin 0.3.0 · /builderdev:sync');
    expect(at({ project: null, plugin: '0.3.0', recorded: true })[0]![2]).toBe('sincronização pendente · plugin 0.3.0 · /builderdev:sync');
  });
});

describe('formatAge', () => {
  it('escolhe a unidade pela grandeza', () => {
    expect(formatAge(10_000)).toBe('1 min');
    expect(formatAge(59 * MINUTE)).toBe('59 min');
    expect(formatAge(60 * MINUTE)).toBe('1 h');
    expect(formatAge(24 * 60 * MINUTE)).toBe('1 dia');
    expect(formatAge(45 * 24 * 60 * MINUTE)).toBe('45 dias');
    expect(formatAge(90 * 24 * 60 * MINUTE)).toBe('3 meses');
    expect(formatAge(800 * 24 * 60 * MINUTE)).toBe('2 anos');
  });
});

describe('aprovação humana', () => {
  const DAY = 24 * 60 * MINUTE;
  const awaiting = (deliveredAt: string, extra: BuilderdevInfo['awaiting'] = []) =>
    bdWith({ awaiting: [{ plan: 'v2', phase: 'f1', title: 'Um', deliveredAt, humanChecks: 1 }, ...extra] });

  it('aguardando-validacao: informação até 3 dias, atenção depois', () => {
    expect(alertsFor(withBd(awaiting(before(AWAITING_MS))), NOW)).toEqual([
      { code: 'aguardando-validacao', severity: 'info', message: '1 fase aguardando validação: v2/f1 (a mais antiga há 3 dias)' },
    ]);
    const late = alertsFor(withBd(awaiting(before(AWAITING_MS + MINUTE), [{ plan: 'v2', phase: 'f3', title: 'Três', deliveredAt: before(DAY), humanChecks: 0 }])), NOW);
    expect(late).toEqual([
      { code: 'aguardando-validacao', severity: 'atencao', message: '2 fases aguardando validação: v2/f1, v2/f3 (a mais antiga há 3 dias)' },
    ]);
  });

  it('trailer-perdido: atenção, com o record pronto para copiar', () => {
    const bd = bdWith({
      lostTrailers: [
        { hash: 'a'.repeat(40), short: 'aaaaaaa', subject: 'Squashed', key: 'Plan-Step', ref: 'v2/f1' },
        { hash: 'a'.repeat(40), short: 'aaaaaaa', subject: 'Squashed', key: 'Plan-Approve', ref: 'v2/f1' },
      ],
    });
    expect(alertsFor(withBd(bd), NOW)).toEqual([
      { code: 'trailer-perdido', severity: 'atencao', message: 'trailer Plan-Step: v2/f1 perdido em aaaaaaa: builderdev record v2/f1' },
      { code: 'trailer-perdido', severity: 'atencao', message: 'trailer Plan-Approve: v2/f1 perdido em aaaaaaa: builderdev record v2/f1 --approve' },
    ]);
  });

  it('a fase ativa já entregue vira informação; plano com tudo entregue não está parado', () => {
    const bd = bdWith();
    bd.active = { ...bd.active!, status: 'entregue' };
    expect(alertsFor(withBd(bd), NOW)).toContainEqual({ code: 'fase-ativa-concluida', severity: 'info', message: 'a fase ativa f2 já foi entregue' });

    const idle = bdWith({ active: null });
    idle.plans[0] = { ...idle.plans[0]!, lastStep: before(IDLE_PLAN_MS * 2), counts: { concluida: 1, ativa: 0, entregue: 1, bloqueada: 0, pendente: 0 } };
    expect(codes(withBd(idle))).not.toContain('plano-parado');
  });
});
