import { describe, expect, it } from 'vitest';
import {
  PACE_MIN,
  PACE_SAMPLE,
  deadlineStatus,
  deadlineText,
  forecast,
  formatDuration,
  formatOutlookLine,
  formatPace,
  localDay,
  outlook,
  phaseDurations,
  projectPace,
  shortDate,
  type PacePlan,
  type PhaseDuration,
} from '../../src/plan/pace';
import type { PhaseStatus } from '../../src/plan/status';

const DAY = 24 * 60 * 60 * 1000;

interface PhaseSpec {
  id: string;
  status?: PhaseStatus;
  dependsOn?: string[];
  commits?: string[];
}

/** Plano com as fases dadas; sem `status`, a fase é concluída quando tem commit e pendente quando não tem. */
function plan(phases: PhaseSpec[], over: Partial<PacePlan> = {}): PacePlan {
  return {
    id: 'p',
    created: '2026-10-01',
    target: null,
    phases: phases.map((p) => ({
      id: p.id,
      title: p.id,
      status: p.status ?? (p.commits?.length ? 'concluida' : 'pendente'),
      needs: null,
      dependsOn: p.dependsOn ?? [],
      blockedBy: [],
      gates: [],
      commits: p.commits ?? [],
      approvals: [],
      deliveredAt: null,
      elsewhere: null,
    })),
    ...over,
  };
}

const dates = (entries: Record<string, string>) => new Map(Object.entries(entries));
const daysOf = (durations: PhaseDuration[]) => durations.map((d) => [d.plan, d.phase, d.days]);

describe('phaseDurations', () => {
  it('cadeia linear: f1 conta a partir do created, f2 a partir do fim de f1', () => {
    const p = plan([
      { id: 'f1', commits: ['a'] },
      { id: 'f2', dependsOn: ['f1'], commits: ['b'] },
      { id: 'f3', dependsOn: ['f2'] },
    ]);
    const result = phaseDurations([p], dates({ a: '2026-10-03T12:00:00Z', b: '2026-10-06T00:00:00Z' }));

    // 01/10 00:00 até 03/10 12:00 = 2,5 dias; 03/10 12:00 até 06/10 00:00 = 2,5 dias. A f3 não terminou.
    expect(daysOf(result)).toEqual([
      ['p', 'f1', 2.5],
      ['p', 'f2', 2.5],
    ]);
    expect(result[1]!.end).toBe('2026-10-06T00:00:00.000Z');
  });

  it('needs paralelo: a fase que depende de duas começa no fim da mais tardia', () => {
    const p = plan([
      { id: 'f1', commits: ['a'] },
      { id: 'f2', dependsOn: ['f1'], commits: ['b'] },
      { id: 'f3', dependsOn: ['f1'], commits: ['c'] },
      { id: 'f4', dependsOn: ['f2', 'f3'], commits: ['d'] },
    ]);
    const result = phaseDurations(
      [p],
      dates({ a: '2026-10-02T00:00:00Z', b: '2026-10-04T00:00:00Z', c: '2026-10-07T00:00:00Z', d: '2026-10-09T00:00:00Z' }),
    );

    expect(daysOf(result)).toEqual([
      ['p', 'f1', 1],
      ['p', 'f2', 2],
      ['p', 'f3', 5],
      ['p', 'f4', 2], // de 07/10 (f3, a mais tardia) a 09/10
    ]);
  });

  it('fase com dois commits termina no mais antigo, em qualquer ordem da lista', () => {
    const p = plan([{ id: 'f1', commits: ['novo', 'antigo'] }]);
    const result = phaseDurations([p], dates({ novo: '2026-10-09T00:00:00Z', antigo: '2026-10-03T00:00:00Z' }));
    expect(daysOf(result)).toEqual([['p', 'f1', 2]]);
    const swapped = plan([{ id: 'f1', commits: ['antigo', 'novo'] }]);
    expect(daysOf(phaseDurations([swapped], dates({ novo: '2026-10-09T00:00:00Z', antigo: '2026-10-03T00:00:00Z' })))).toEqual([['p', 'f1', 2]]);
  });

  it('deixa de fora a fase sem início ou sem fim conhecidos', () => {
    const base = dates({ a: '2026-10-03T00:00:00Z', b: '2026-10-05T00:00:00Z' });
    // Sem created: a primeira fase não tem de onde começar, e a seguinte depende dela.
    expect(daysOf(phaseDurations([plan([{ id: 'f1', commits: ['a'] }, { id: 'f2', dependsOn: ['f1'], commits: ['b'] }], { created: null })], base))).toEqual([
      ['p', 'f2', 2],
    ]);
    // Commit sem data (sumiu do repositório): a fase não tem fim, e a dependente não tem início.
    expect(daysOf(phaseDurations([plan([{ id: 'f1', commits: ['sumiu'] }, { id: 'f2', dependsOn: ['f1'], commits: ['b'] }])], base))).toEqual([]);
    // Dependência que não existe no plano.
    expect(daysOf(phaseDurations([plan([{ id: 'f1', dependsOn: ['f9'], commits: ['a'] }])], base))).toEqual([]);
    // Terminou antes do created (relógio ou rebase): não vira duração negativa.
    expect(daysOf(phaseDurations([plan([{ id: 'f1', commits: ['a'] }], { created: '2026-10-20' })], base))).toEqual([]);
  });

  it('cada plano parte do próprio created e junta tudo no mesmo resultado', () => {
    const a = plan([{ id: 'f1', commits: ['a'] }], { id: 'a', created: '2026-10-01' });
    const b = plan([{ id: 'f1', commits: ['b'] }], { id: 'b', created: '2026-10-04' });
    expect(daysOf(phaseDurations([a, b], dates({ a: '2026-10-03T00:00:00Z', b: '2026-10-05T00:00:00Z' })))).toEqual([
      ['a', 'f1', 2],
      ['b', 'f1', 1],
    ]);
  });
});

describe('projectPace', () => {
  const durations = (days: number[]): PhaseDuration[] =>
    days.map((d, i) => ({ plan: 'p', phase: `f${i + 1}`, end: new Date(Date.UTC(2026, 9, 1 + i)).toISOString(), days: d }));

  it('menos de PACE_MIN fases: sem ritmo', () => {
    expect(PACE_MIN).toBe(3);
    expect(projectPace([])).toBeNull();
    expect(projectPace(durations([1, 2]))).toBeNull();
  });

  it('mediana com 3 e com 4 fases (média das duas do meio)', () => {
    expect(projectPace(durations([9, 1, 2]))).toBe(2);
    expect(projectPace(durations([4, 1, 3, 2]))).toBe(2.5);
  });

  it('com mais de PACE_SAMPLE fases, só as 10 mais recentes entram', () => {
    expect(PACE_SAMPLE).toBe(10);
    // f1 (a mais antiga) dura 100 dias e ficaria de fora; as 10 restantes são 2..11, de mediana 6,5.
    const all = durations([100, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(projectPace(all)).toBe(6.5);
    // A ordem da lista não importa: vale a data de fim.
    expect(projectPace([...all].reverse())).toBe(6.5);
  });

  it('junta fases de todos os planos', () => {
    const a = durations([1, 5]).map((d) => ({ ...d, plan: 'a' }));
    const b = [{ plan: 'b', phase: 'f1', end: '2026-10-20T00:00:00.000Z', days: 3 }];
    expect(projectPace([...a, ...b])).toBe(3);
  });
});

describe('forecast', () => {
  const now = new Date('2026-10-10T12:00:00Z');
  const active = (startedAt: string) => ({ plan: 'p', phase: 'f2', startedAt });
  const phases = [{ id: 'f1', commits: ['a'] }, { id: 'f2', status: 'ativa' as const }, { id: 'f3' }, { id: 'f4' }];

  it('soma o ritmo de cada fase não concluída a partir de agora', () => {
    const p = plan([{ id: 'f1', commits: ['a'] }, { id: 'f2' }, { id: 'f3' }]);
    expect(forecast(p, 2, null, now)).toBe('2026-10-14T12:00:00.000Z');
  });

  it('a fase ativa conta o que falta do ritmo', () => {
    const p = plan(phases);
    // f2 começou há 0,5 dia: faltam 1,5; f3 e f4 contam 2 cada.
    expect(forecast(p, 2, active('2026-10-10T00:00:00Z'), now)).toBe('2026-10-16T00:00:00.000Z');
  });

  it('fase ativa que passou do ritmo conta zero', () => {
    const p = plan(phases);
    expect(forecast(p, 2, active('2026-10-01T00:00:00Z'), now)).toBe('2026-10-14T12:00:00.000Z');
  });

  it('startedAt ilegível ou no futuro conta a fase ativa inteira, sem dar crédito', () => {
    const p = plan(phases);
    expect(forecast(p, 2, active(''), now)).toBe('2026-10-16T12:00:00.000Z');
    expect(forecast(p, 2, active('2026-10-20T00:00:00Z'), now)).toBe('2026-10-16T12:00:00.000Z');
  });

  it('o paralelismo de needs não encurta a previsão', () => {
    const p = plan([{ id: 'f1', commits: ['a'] }, { id: 'f2', dependsOn: ['f1'] }, { id: 'f3', dependsOn: ['f1'] }]);
    expect(forecast(p, 1, null, now)).toBe('2026-10-12T12:00:00.000Z');
  });

  it('null sem ritmo e com o plano concluído', () => {
    expect(forecast(plan(phases), null, null, now)).toBeNull();
    expect(forecast(plan([{ id: 'f1', commits: ['a'] }]), 2, null, now)).toBeNull();
    expect(forecast(plan([]), 2, null, now)).toBeNull();
  });
});

describe('deadlineStatus', () => {
  // Meio-dia local: o dia não muda em nenhum fuso, e `localDay` compara com a meta no calendário do dev.
  const now = new Date(2026, 9, 15, 12);
  const at = (day: number, hour = 12) => new Date(2026, 9, day, hour).toISOString();
  const pending = [{ id: 'f1', commits: ['a'] }, { id: 'f2' }];
  const target = (t: string | null) => plan(pending, { target: t });

  it('concluido: todas as fases concluídas, mesmo com a meta no passado', () => {
    const done = plan([{ id: 'f1', commits: ['a'] }], { target: '2026-10-01' });
    expect(deadlineStatus(done, null, now)).toBe('concluido');
  });

  it('sem-meta: nada a comparar, tenha ou não previsão; plano sem fases também', () => {
    expect(deadlineStatus(target(null), at(20), now)).toBe('sem-meta');
    expect(deadlineStatus(plan([]), null, now)).toBe('sem-meta');
  });

  it('atrasado: hoje depois da meta com fase pendente, com ou sem ritmo', () => {
    expect(deadlineStatus(target('2026-10-14'), at(20), now)).toBe('atrasado');
    expect(deadlineStatus(target('2026-10-14'), null, now)).toBe('atrasado');
  });

  it('sem-historico: tem meta ainda por vir, não tem ritmo', () => {
    expect(deadlineStatus(target('2026-10-20'), null, now)).toBe('sem-historico');
  });

  it('em-risco: a previsão cai depois da meta', () => {
    expect(deadlineStatus(target('2026-10-20'), at(21, 8), now)).toBe('em-risco');
  });

  it('no-prazo: a previsão cai na meta ou antes dela', () => {
    expect(deadlineStatus(target('2026-10-20'), at(20, 23), now)).toBe('no-prazo');
    expect(deadlineStatus(target('2026-10-20'), at(18), now)).toBe('no-prazo');
  });

  it('meta exatamente hoje: não está atrasado; no-prazo se a previsão ainda é hoje, em-risco se passa para amanhã', () => {
    expect(deadlineStatus(target('2026-10-15'), at(15, 20), now)).toBe('no-prazo');
    expect(deadlineStatus(target('2026-10-15'), at(16, 1), now)).toBe('em-risco');
    expect(deadlineStatus(target('2026-10-15'), null, now)).toBe('sem-historico');
  });

  it('outlook junta a previsão e a situação', () => {
    const p = plan([{ id: 'f1', commits: ['a'] }, { id: 'f2' }], { target: '2026-10-16' });
    const result = outlook(p, 2, null, now);
    expect(result.forecast).toBe(new Date(now.getTime() + 2 * DAY).toISOString());
    expect(result.deadline).toBe('em-risco');
    expect(outlook(p, null, null, now)).toEqual({ forecast: null, deadline: 'sem-historico' });
  });
});

describe('formatadores', () => {
  const now = new Date(2026, 9, 20, 12);

  it('formatDuration: dias com vírgula, horas abaixo de um dia', () => {
    expect(formatDuration(2.1)).toBe('2,1 dias');
    expect(formatDuration(2.04)).toBe('2,0 dias');
    expect(formatDuration(1)).toBe('1 dia');
    expect(formatDuration(12.34)).toBe('12,3 dias');
    expect(formatDuration(5 / 24)).toBe('5 h');
    expect(formatDuration(0.001)).toBe('menos de 1 h');
    expect(formatDuration(23.7 / 24)).toBe('1 dia');
    expect(formatPace(2.5)).toBe('2,5 dias/fase');
  });

  it('shortDate: DD/MM no ano corrente, com o ano nos outros', () => {
    expect(shortDate('2026-11-15', now)).toBe('15/11');
    expect(shortDate('2027-01-05', now)).toBe('05/01/2027');
  });

  it('localDay usa o calendário local', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDay(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
  });

  it('deadlineText: uma frase por estado, vazia sem meta ou com o plano concluído', () => {
    const forecastAt = new Date(2026, 10, 18, 12).toISOString();
    const base = { target: '2026-11-15', forecast: forecastAt };
    expect(deadlineText({ ...base, deadline: 'em-risco' }, now)).toBe('em risco: previsão 18/11, meta 15/11');
    expect(deadlineText({ ...base, deadline: 'no-prazo' }, now)).toBe('no prazo: previsão 18/11, meta 15/11');
    expect(deadlineText({ target: '2026-11-15', forecast: null, deadline: 'atrasado' }, now)).toBe('atrasado: meta 15/11');
    expect(deadlineText({ target: '2026-11-15', forecast: null, deadline: 'sem-historico' }, now)).toBe(
      'meta 15/11 · previsão depois de 3 fases concluídas',
    );
    expect(deadlineText({ ...base, deadline: 'concluido' }, now)).toBeNull();
    expect(deadlineText({ target: null, forecast: forecastAt, deadline: 'sem-meta' }, now)).toBeNull();
  });

  it('formatOutlookLine: a linha do builderdev status', () => {
    const forecastAt = new Date(2026, 10, 18, 12).toISOString();
    expect(formatOutlookLine({ target: '2026-11-15' }, { forecast: forecastAt, deadline: 'em-risco' }, 2.5, now)).toBe(
      'previsão 18/11 · em risco (meta 15/11) · ritmo 2,5 dias/fase',
    );
    expect(formatOutlookLine({ target: null }, { forecast: forecastAt, deadline: 'sem-meta' }, 2.5, now)).toBe('previsão 18/11 · ritmo 2,5 dias/fase');
    expect(formatOutlookLine({ target: '2026-11-15' }, { forecast: null, deadline: 'sem-historico' }, null, now)).toBe(
      'previsão depois de 3 fases concluídas (meta 15/11)',
    );
    expect(formatOutlookLine({ target: '2026-11-15' }, { forecast: null, deadline: 'concluido' }, 1, now)).toBe('ritmo 1 dia/fase');
    expect(formatOutlookLine({ target: null }, { forecast: null, deadline: 'sem-meta' }, null, now)).toBeNull();
  });
});

describe('fase entregue esperando validação', () => {
  const now = new Date(2026, 9, 15, 12);

  it('a duração termina na entrega: a fase entregue entra no ritmo', () => {
    const p = plan([{ id: 'f1', status: 'entregue', commits: ['a'] }]);
    expect(daysOf(phaseDurations([p], dates({ a: '2026-10-03T12:00:00Z' })))).toEqual([['p', 'f1', 2.5]]);
  });

  it('não conta como restante na previsão', () => {
    const p = plan([{ id: 'f1', status: 'entregue', commits: ['a'] }, { id: 'f2' }]);
    expect(forecast(p, 2, null, new Date('2026-10-10T12:00:00Z'))).toBe('2026-10-12T12:00:00.000Z');
  });

  it('plano com fase entregue não é concluido; tudo entregue fica no prazo, sem previsão', () => {
    const delivered = plan([{ id: 'f1', commits: ['a'] }, { id: 'f2', status: 'entregue', commits: ['b'] }], { target: '2026-10-20' });
    expect(forecast(delivered, 2, null, now)).toBeNull();
    expect(deadlineStatus(delivered, null, now)).toBe('no-prazo');
    // Meta vencida continua atrasada até a aprovação.
    expect(deadlineStatus({ ...delivered, target: '2026-10-01' }, null, now)).toBe('atrasado');
  });
});
