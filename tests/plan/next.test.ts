import { describe, expect, it } from 'vitest';
import type { Priority } from '../../src/plan/lint';
import { type NextPlan, compareNext, nextPhases, nextPlans, nextState, targetIn } from '../../src/plan/next';
import type { PhaseStatus } from '../../src/plan/status';

// Meio-dia em UTC: o mesmo dia local em qualquer fuso, do Brasil à Europa.
const NOW = new Date('2026-10-10T12:00:00Z');
const PACE = 2;

interface PhaseSpec {
  id: string;
  status: PhaseStatus;
  blockedBy?: string[];
}

function plan(id: string, phases: PhaseSpec[], over: Partial<NextPlan> = {}): NextPlan {
  return {
    id,
    title: `Plano ${id}`,
    created: '2026-10-01',
    priority: null,
    target: null,
    phases: phases.map((p) => ({
      id: p.id,
      title: `Fase ${p.id}`,
      status: p.status,
      needs: null,
      dependsOn: [],
      blockedBy: p.blockedBy ?? [],
      gates: [],
      commits: p.status === 'concluida' ? [`${id}${p.id}`] : [],
      approvals: [],
      deliveredAt: null,
      elsewhere: null,
    })),
    ...over,
  };
}

/** Plano com uma única fase pendente, para os critérios de ordem. */
const single = (id: string, over: Partial<NextPlan> = {}) => plan(id, [{ id: 'f1', status: 'pendente' }], over);

const refs = (plans: NextPlan[], pace: number | null = PACE, active = null as Parameters<typeof nextPhases>[2]) =>
  nextPhases(plans, pace, active, NOW).map((n) => `${n.plan}/${n.phase}`);

describe('nextPhases: quais fases entram', () => {
  it('uma por plano: a primeira liberada, sem as seguintes', () => {
    const p = plan('a', [
      { id: 'f1', status: 'concluida' },
      { id: 'f2', status: 'pendente' },
      { id: 'f3', status: 'pendente' },
      { id: 'f4', status: 'bloqueada', blockedBy: ['f2'] },
    ]);
    expect(refs([p])).toEqual(['a/f2']);
  });

  it('a fase ativa é a escolhida do plano, mesmo com outra pendente liberada', () => {
    const p = plan('a', [
      { id: 'f1', status: 'ativa' },
      { id: 'f2', status: 'pendente' },
    ]);
    const [first] = nextPhases([p], PACE, { plan: 'a', phase: 'f1', startedAt: NOW.toISOString() }, NOW);
    expect(first).toMatchObject({ plan: 'a', phase: 'f1', active: true });
    expect(refs([p])).toEqual(['a/f1']);
  });

  it('fase bloqueada nunca entra: plano só com bloqueadas fica de fora', () => {
    const blocked = plan('a', [
      { id: 'f1', status: 'concluida' },
      { id: 'f2', status: 'bloqueada', blockedBy: ['f9'] },
    ]);
    expect(refs([blocked, single('b')])).toEqual(['b/f1']);
  });

  it('lista vazia: sem planos, plano concluído, plano sem fases e plano ilegível', () => {
    expect(refs([])).toEqual([]);
    expect(refs([plan('a', [{ id: 'f1', status: 'concluida' }])])).toEqual([]);
    expect(refs([plan('a', [])])).toEqual([]);
  });

  it('traz plano, fase, título, prioridade, meta, situação e folga', () => {
    const p = single('a', { priority: 'alta', target: '2026-10-20', created: '2026-09-30' });
    expect(nextPhases([p], PACE, null, NOW)).toEqual([
      {
        plan: 'a',
        phase: 'f1',
        title: 'Fase f1',
        priority: 'alta',
        target: '2026-10-20',
        deadline: 'no-prazo',
        active: false,
        created: '2026-09-30',
        // previsão em 12/10, meta em 20/10
        slackDays: 8,
      },
    ]);
  });
});

describe('nextPhases: ordem', () => {
  it('a ativa vem primeiro, mesmo atrás de um plano atrasado e de prioridade alta', () => {
    const late = single('atrasado', { priority: 'alta', target: '2026-10-01' });
    const active = plan('ativo', [{ id: 'f1', status: 'ativa' }], { priority: 'baixa' });
    expect(refs([late, active], PACE, { plan: 'ativo', phase: 'f1', startedAt: NOW.toISOString() })).toEqual(['ativo/f1', 'atrasado/f1']);
  });

  it('atrasado, depois em risco, antes de qualquer prioridade', () => {
    const onTime = single('no-prazo', { priority: 'alta', target: '2026-10-30' });
    const risk = single('em-risco', { priority: 'baixa', target: '2026-10-11' }); // previsão 12/10
    const late = single('atrasado', { target: '2026-10-09' });
    expect(refs([onTime, risk, late])).toEqual(['atrasado/f1', 'em-risco/f1', 'no-prazo/f1']);
  });

  it('prioridade: alta, média, baixa e sem prioridade', () => {
    const at = (id: string, priority: Priority | null) => single(id, { priority });
    expect(refs([at('sem', null), at('baixa', 'baixa'), at('media', 'media'), at('alta', 'alta')])).toEqual([
      'alta/f1',
      'media/f1',
      'baixa/f1',
      'sem/f1',
    ]);
  });

  it('folga: a menor primeiro, e sem meta por último', () => {
    const at = (id: string, target: string | null) => single(id, { target });
    expect(refs([at('sem-meta', null), at('folgado', '2026-10-25'), at('apertado', '2026-10-13'), at('medio', '2026-10-18')])).toEqual([
      'apertado/f1',
      'medio/f1',
      'folgado/f1',
      'sem-meta/f1',
    ]);
  });

  it('folga sem ritmo conta a partir de hoje: meta com histórico curto vem antes de plano sem meta', () => {
    const [first, second] = nextPhases([single('sem-meta'), single('com-meta', { target: '2026-10-15' })], null, null, NOW);
    expect(first).toMatchObject({ plan: 'com-meta', deadline: 'sem-historico', slackDays: 5 });
    expect(second).toMatchObject({ plan: 'sem-meta', slackDays: null });
  });

  it('meta exatamente hoje tem folga 0 e está no prazo', () => {
    const [n] = nextPhases([plan('a', [{ id: 'f1', status: 'pendente' }], { target: '2026-10-10' })], null, null, NOW);
    expect(n).toMatchObject({ deadline: 'sem-historico', slackDays: 0 });
  });

  it('empate em tudo: o plano mais antigo; depois a ordem de entrada', () => {
    const at = (id: string, created: string | null) => single(id, { created });
    expect(refs([at('novo', '2026-10-05'), at('velho', '2026-09-01'), at('sem-data', null)])).toEqual(['velho/f1', 'novo/f1', 'sem-data/f1']);
    expect(refs([at('b', '2026-10-01'), at('a', '2026-10-01')])).toEqual(['b/f1', 'a/f1']);
  });
});

describe('compareNext', () => {
  it('é estável: itens iguais mantêm a ordem em que chegaram', () => {
    const items = nextPhases([single('x'), single('y'), single('z')], PACE, null, NOW);
    expect([...items].reverse().sort(compareNext).map((n) => n.plan)).toEqual(['z', 'y', 'x']);
  });
});

describe('nextPlans', () => {
  it('junta título e prioridade do status ao plano do ritmo', () => {
    const { title: _title, priority: _priority, ...paced } = single('a');
    const [p] = nextPlans([paced], [{ title: 'Título', priority: 'media' }]);
    expect(p).toMatchObject({ id: 'a', title: 'Título', priority: 'media' });
  });
});

describe('targetIn e nextState', () => {
  it('quanto falta para a meta', () => {
    expect(targetIn('2026-10-14', NOW)).toBe('meta em 4 dias');
    expect(targetIn('2026-10-11', NOW)).toBe('meta amanhã');
    expect(targetIn('2026-10-10', NOW)).toBe('meta hoje');
    expect(targetIn('2026-10-09', NOW)).toBe('meta venceu ontem');
    expect(targetIn('2026-10-07', NOW)).toBe('meta venceu há 3 dias');
  });

  it('atrasado e em risco falam a situação; os outros, o tempo até a meta; sem meta, nada', () => {
    expect(nextState({ deadline: 'atrasado', target: '2026-10-07' }, NOW)).toBe('atrasado');
    expect(nextState({ deadline: 'em-risco', target: '2026-10-14' }, NOW)).toBe('em risco');
    expect(nextState({ deadline: 'no-prazo', target: '2026-10-19' }, NOW)).toBe('meta em 9 dias');
    expect(nextState({ deadline: 'sem-historico', target: '2026-10-19' }, NOW)).toBe('meta em 9 dias');
    expect(nextState({ deadline: 'sem-meta', target: null }, NOW)).toBeNull();
  });
});

describe('nextPhases: fase entregue', () => {
  it('a entregue não entra: o próximo passo é a fase que ela liberou', () => {
    const p = plan('a', [
      { id: 'f1', status: 'entregue' },
      { id: 'f2', status: 'pendente' },
    ]);
    expect(refs([p])).toEqual(['a/f2']);
  });

  it('plano só com fases entregues fica de fora', () => {
    expect(refs([plan('a', [{ id: 'f1', status: 'entregue' }])])).toEqual([]);
  });
});
