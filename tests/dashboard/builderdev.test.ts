import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { alertsFor } from '../../src/dashboard/alerts';
import { METRICS_TAIL_BYTES, builderdevInfo, builderdevInfoAsync, lastVerify } from '../../src/dashboard/builderdev';
import { NOTES_DIR, notePath } from '../../src/plan/notes';
import { clearState, writeState } from '../../src/state';
import { commit, git, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const FIXTURE = fileURLToPath(new URL('../fixtures/dashboard/projeto', import.meta.url));
const METRICS = '.dev/.local/metrics.jsonl';

// Cópia da fixture com commits reais: importacao concluída (f1, f2) e relatorios com a f1 concluída.
// O repositório é montado uma vez; cada teste trabalha numa cópia dele (commits no Windows são lentos).
let template: string;
let dir: string;

beforeAll(() => {
  template = mkdtempSync(join(tmpdir(), 'builderdev bd modelo '));
  cpSync(FIXTURE, template, { recursive: true });
  git(template, 'init', '-q', '-b', 'main');
  git(template, 'add', '.dev/plans', '.dev/memory', '.dev/errors');
  git(template, 'commit', '-q', '-m', 'docs: planos');
  // Datas fixas para o ritmo: importacao (created 15/09) f1 em 2 dias e f2 em mais 3; relatorios (created 01/09) f1 em 3.
  // Mediana de 2, 3 e 3 dias: ritmo de 3 dias por fase.
  commitAt('2026-09-17T00:00:00Z', 'feat: leitura do CSV', 'importacao/f1');
  commitAt('2026-09-20T00:00:00Z', 'feat: validação das linhas importadas', 'importacao/f2');
  commitAt('2026-09-04T00:00:00Z', 'feat: coleta dos dados do relatório', 'relatorios/f1');
}, 60_000);

function commitAt(date: string, subject: string, ref: string): string {
  process.env.GIT_COMMITTER_DATE = date;
  try {
    return commit(template, subject, ref);
  } finally {
    delete process.env.GIT_COMMITTER_DATE;
  }
}

afterAll(() => {
  removeRepo(template);
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'builderdev bd '));
  cpSync(template, dir, { recursive: true });
});

afterEach(() => {
  removeRepo(dir);
});

describe('builderdevInfo', { timeout: 30_000 }, () => {
  it('resume cada plano com fases, contagem por status e lint', () => {
    const info = builderdevInfo(dir);
    expect(info.plans.map((p) => p.id)).toEqual(['importacao', 'relatorios']);

    const [importacao, relatorios] = info.plans;
    expect(importacao).toMatchObject({
      title: 'Importação de planilhas',
      created: '2026-09-15',
      done: 2,
      total: 2,
      counts: { concluida: 2, ativa: 0, bloqueada: 0, pendente: 0 },
      lintErrors: 0,
      error: null,
    });
    expect(relatorios).toMatchObject({
      title: 'Relatórios mensais',
      created: '2026-09-01',
      done: 1,
      total: 4,
      counts: { concluida: 1, ativa: 1, bloqueada: 1, pendente: 1 },
      lintErrors: 0,
    });
    expect(relatorios!.phases.map((p) => [p.id, p.status])).toEqual([
      ['f1', 'concluida'],
      ['f2', 'ativa'],
      ['f3', 'bloqueada'],
      ['f4', 'pendente'],
    ]);
    expect(relatorios!.phases[2]!.blockedBy).toEqual(['f2']);
  });

  it('currentPlan: o plano da fase ativa', () => {
    const info = builderdevInfo(dir);
    expect(info.currentPlan).toBe('relatorios');
    expect(info.active).toEqual({
      plan: 'relatorios',
      phase: 'f2',
      title: 'Geração do PDF',
      startedAt: '2026-10-08T09:00:00.000Z',
      status: 'ativa',
      blockedBy: [],
    });
    // A fase ativa é a única do próximo passo do relatorios; a importacao está concluída.
    expect(info.next).toEqual([
      expect.objectContaining({ plan: 'relatorios', phase: 'f2', title: 'Geração do PDF', active: true, deadline: 'sem-meta' }),
    ]);
  });

  it('note: a nota de retomada da fase ativa chega com a linha de onde parou e a confiança', () => {
    expect(builderdevInfo(dir).note).toBeNull();

    mkdirSync(join(dir, NOTES_DIR), { recursive: true });
    writeFileSync(join(dir, notePath('relatorios', 'f2')), 'Parou: no layout do PDF\nPróximo: paginar a tabela\nConfiança: média\n');
    writeFileSync(join(dir, notePath('relatorios', 'f3')), 'Parou: na f3\n');
    expect(builderdevInfo(dir).note).toEqual({ headline: 'no layout do PDF', confidence: 'media' });

    // Sem fase ativa, a nota de uma fase não aparece.
    clearState(dir);
    expect(builderdevInfo(dir).note).toBeNull();
  });

  it('currentPlan: sem fase ativa, o mais recente com fase não concluída, mesmo que outro seja mais novo', () => {
    clearState(dir);
    const info = builderdevInfo(dir);
    // importacao é mais nova (2026-09-15), mas está concluída.
    expect(info.currentPlan).toBe('relatorios');
    expect(info.active).toBeNull();
    expect(info.lastVerify).toBeNull();
    expect(info.next).toEqual([
      expect.objectContaining({ plan: 'relatorios', phase: 'f2', title: 'Geração do PDF', active: false, priority: null, target: null }),
    ]);
  });

  it('currentPlan: com todos concluídos, o último concluído', () => {
    clearState(dir);
    for (const phase of ['f2', 'f3', 'f4']) commit(dir, `feat: ${phase}`, `relatorios/${phase}`);
    const info = builderdevInfo(dir);
    expect(info.currentPlan).toBe('importacao');
    expect(info.next).toEqual([]);
  });

  describe('próximo passo', () => {
    const NOW = new Date('2026-10-09T09:00:00Z');
    const planFile = () => join(dir, '.dev/plans/relatorios.md');
    const edit = (change: (source: string) => string) => writeFileSync(planFile(), change(readFileSync(planFile(), 'utf8')));

    it('uma fase por plano, ordenadas: prioridade e meta de cada plano decidem', () => {
      clearState(dir);
      // importacao já está concluída; um segundo plano com a mesma data e prioridade mais alta passa à frente.
      writePlan(
        dir,
        'urgente',
        '---\nid: urgente\ntitle: Urgente\ncreated: 2026-10-01\npriority: alta\nphases:\n  - id: f1\n    title: Primeira\n    files: [src/u.ts]\n    verify: ["npm test"]\n    commit_msg: "feat: u"\n---\n\n# Urgente\n',
      );
      const info = builderdevInfo(dir, NOW);
      expect(info.next.map((n) => `${n.plan}/${n.phase}`)).toEqual(['urgente/f1', 'relatorios/f2']);
      expect(info.next[0]).toMatchObject({ priority: 'alta', title: 'Primeira' });
    });

    it('a fase ativa vem primeiro, atrás de nenhum plano atrasado', () => {
      writePlan(
        dir,
        'atrasado',
        '---\nid: atrasado\ntitle: Atrasado\ncreated: 2026-10-01\npriority: alta\ntarget: 2026-10-01\nphases:\n  - id: f1\n    title: Primeira\n    files: [src/u.ts]\n    verify: ["npm test"]\n    commit_msg: "feat: u"\n---\n\n# Atrasado\n',
      );
      const info = builderdevInfo(dir, NOW);
      expect(info.next.map((n) => [n.plan, n.phase, n.active, n.deadline])).toEqual([
        ['relatorios', 'f2', true, 'sem-meta'],
        ['atrasado', 'f1', false, 'atrasado'],
      ]);
    });

    it('traz no máximo 3 fases', () => {
      clearState(dir);
      for (const id of ['a', 'b', 'c', 'd']) {
        writePlan(dir, id, `---\nid: ${id}\ntitle: Plano ${id}\nphases:\n  - id: f1\n    title: Primeira\n    files: [src/u.ts]\n    verify: ["npm test"]\n    commit_msg: "feat: u"\n---\n\n# Plano ${id}\n`);
      }
      expect(builderdevInfo(dir, NOW).next).toHaveLength(3);
    });

    it('prioridade e meta do relatorios chegam ao item, com a folga', () => {
      clearState(dir);
      edit((s) => s.replace('created: 2026-09-01\n', 'created: 2026-09-01\npriority: media\ntarget: 2026-10-30\n'));
      const [item] = builderdevInfo(dir, NOW).next;
      // ritmo de 3 dias; f2, f3 e f4 por fazer: previsão em 18/10, meta em 30/10.
      expect(item).toMatchObject({ plan: 'relatorios', phase: 'f2', priority: 'media', target: '2026-10-30', deadline: 'no-prazo', slackDays: 12 });
    });
  });

  describe('lastStep', () => {
    it('data do commit de fase mais recente de cada plano', () => {
      const byId = Object.fromEntries(builderdevInfo(dir).plans.map((p) => [p.id, p.lastStep]));
      expect(byId).toEqual({ importacao: '2026-09-20T00:00:00.000Z', relatorios: '2026-09-04T00:00:00.000Z' });
    });

    it('plano sem commit de fase fica com null', () => {
      writePlan(dir, 'novo', '---\nid: novo\ntitle: Novo\nphases:\n  - id: f1\n    title: Primeira\n---\n\n# Novo\n');
      expect(builderdevInfo(dir).plans.find((p) => p.id === 'novo')!.lastStep).toBeNull();
    });
  });

  describe('fora do escopo', () => {
    it('com fase ativa, lista as mudanças sem commit fora dos files dela', () => {
      // A f2 do relatorios declara só src/pdf.ts.
      mkdirSync(join(dir, 'src'), { recursive: true });
      writeFileSync(join(dir, 'src/pdf.ts'), 'a\n');
      writeFileSync(join(dir, 'README.md'), 'b\n');
      writeFileSync(join(dir, 'src/outro.ts'), 'c\n');
      const info = builderdevInfo(dir);
      expect(info.outOfScope.sort()).toEqual(['README.md', 'src/outro.ts']);
      // O alerta cita o primeiro e é só informativo.
      expect(alertsFor({ kind: 'builderdev', git: null, lastActivity: null, builderdev: info }, new Date()).filter((a) => a.code === 'fora-do-escopo')).toEqual([
        { code: 'fora-do-escopo', severity: 'info', message: '2 arquivos alterados fora do escopo da fase f2 (primeiro: README.md)' },
      ]);
    });

    it('.dev/ e dist/ não contam', () => {
      mkdirSync(join(dir, 'dist'), { recursive: true });
      writeFileSync(join(dir, 'dist/cli.js'), 'x\n');
      writeFileSync(join(dir, '.dev/anotacao.md'), 'x\n');
      expect(builderdevInfo(dir).outOfScope).toEqual([]);
    });

    it('sem fase ativa ou sem files na fase, nada fica de fora', () => {
      writeFileSync(join(dir, 'README.md'), 'b\n');
      clearState(dir);
      expect(builderdevInfo(dir).outOfScope).toEqual([]);

      writeState(dir, { plan: 'relatorios', phase: 'f2', startedAt: '2026-10-08T09:00:00.000Z' });
      writeFileSync(
        join(dir, '.dev/plans/relatorios.md'),
        readFileSync(join(dir, '.dev/plans/relatorios.md'), 'utf8').replace('    files: [src/pdf.ts]\n', ''),
      );
      expect(builderdevInfo(dir).outOfScope).toEqual([]);
    });

    it('fase ativa já concluída não é julgada', () => {
      writeFileSync(join(dir, 'README.md'), 'b\n');
      writeState(dir, { plan: 'importacao', phase: 'f1', startedAt: '2026-10-08T09:00:00.000Z' });
      expect(builderdevInfo(dir).outOfScope).toEqual([]);
    });
  });

  it('estado apontando para plano inexistente cai na regra sem fase ativa', () => {
    writeState(dir, { plan: 'sumiu', phase: 'f1', startedAt: '2026-10-08T09:00:00.000Z' });
    const info = builderdevInfo(dir);
    expect(info.active).toMatchObject({ plan: 'sumiu', phase: 'f1', title: '', status: null });
    expect(info.currentPlan).toBe('relatorios');
  });

  it('fase ativa bloqueada (start --force) e fase ativa já concluída', () => {
    writeState(dir, { plan: 'relatorios', phase: 'f3', startedAt: '' });
    expect(builderdevInfo(dir).active).toMatchObject({ status: 'ativa', blockedBy: ['f2'] });

    writeState(dir, { plan: 'importacao', phase: 'f1', startedAt: '' });
    const info = builderdevInfo(dir);
    expect(info.active).toMatchObject({ status: 'concluida', blockedBy: [] });
    expect(info.currentPlan).toBe('importacao');
  });

  it('lastVerify: o registro mais recente da fase ativa, ignorando outras fases e linhas quebradas', () => {
    const info = builderdevInfo(dir);
    // Depois do aprovado das 11h há uma linha quebrada da f2 e um falhou da importacao/f2.
    expect(info.lastVerify).toEqual({
      result: 'aprovado',
      at: '2026-10-08T11:00:00.000Z',
      command: null,
      durationMs: 3900,
      log: '.dev/.local/verify/2026-10-08T11-00-00.log',
    });
    expect(lastVerify(dir, 'importacao/f2')).toMatchObject({ result: 'falhou', command: 'npm test -- validacao' });
    expect(lastVerify(dir, 'relatorios/f9')).toBeNull();
  });

  it('lastVerify: lê só o fim do arquivo e descarta a linha cortada', () => {
    const old = JSON.stringify({ evento: 'verify', fase: 'relatorios/f2', resultado: 'falhou', ts: '2026-10-09T00:00:00.000Z' });
    const filler = `${JSON.stringify({ evento: 'compact', trigger: 'auto', pad: 'x'.repeat(200) })}\n`;
    // O registro antigo fica antes da janela lida; depois dele, só preenchimento.
    writeFileSync(join(dir, METRICS), `${old}\n${filler.repeat(Math.ceil((METRICS_TAIL_BYTES * 2) / filler.length))}`);
    expect(lastVerify(dir, 'relatorios/f2')).toBeNull();

    appendFileSync(join(dir, METRICS), `${old}\n`);
    expect(lastVerify(dir, 'relatorios/f2')).toMatchObject({ result: 'falhou', at: '2026-10-09T00:00:00.000Z' });
  });

  it('metrics.jsonl ausente ou só com lixo não lança erro', () => {
    rmSync(join(dir, METRICS));
    expect(builderdevInfo(dir).lastVerify).toBeNull();
    writeFileSync(join(dir, METRICS), '{quebrado\n\n[1,2]\nnull\n"texto"\n');
    expect(builderdevInfo(dir).lastVerify).toBeNull();
  });

  it('plano inválido vira error com a contagem do lint, sem derrubar os outros', () => {
    writePlan(dir, 'quebrado', '---\nid: [quebrado\n---\n# Quebrado\n');
    writePlan(dir, 'incompleto', '---\nid: incompleto\ntitle: Incompleto\nphases:\n  - id: f1\n    title: Única\n---\n\n# Incompleto\n');
    const info = builderdevInfo(dir);
    const byId = Object.fromEntries(info.plans.map((p) => [p.id, p]));

    expect(byId.quebrado).toMatchObject({ error: expect.stringMatching(/frontmatter inválido/), lintErrors: 1, total: 0, phases: [] });
    // Lido, mas fora do formato: tem status e a contagem do lint.
    expect(byId.incompleto!.error).toBeNull();
    expect(byId.incompleto!.total).toBe(1);
    expect(byId.incompleto!.lintErrors).toBeGreaterThan(1);
    expect(byId.relatorios!.error).toBeNull();
    expect(info.currentPlan).toBe('relatorios');
  });

  describe('ritmo e previsão', () => {
    // A f2 do relatorios começou em 08/10 09:00 UTC: com `now` um dia depois, faltam 2 dias dos 3 do ritmo,
    // mais 3 da f3 e 3 da f4, ou seja, previsão para 17/10 09:00 UTC em qualquer fuso.
    const NOW = new Date('2026-10-09T09:00:00Z');
    const FORECAST = '2026-10-17T09:00:00.000Z';
    const summary = (id: string, now = NOW) => builderdevInfo(dir, now).plans.find((p) => p.id === id)!;

    /** Acrescenta prioridade e meta ao frontmatter do relatorios, depois do `created`. */
    function setTarget(target: string, priority = 'alta') {
      const file = join(dir, '.dev/plans/relatorios.md');
      const source = readFileSync(file, 'utf8').replace(/^(priority|target):.*\n/gm, '');
      writeFileSync(file, source.replace('created: 2026-09-01\n', `created: 2026-09-01\npriority: ${priority}\ntarget: ${target}\n`));
    }

    it('o ritmo é a mediana das fases concluídas do projeto, de todos os planos', () => {
      expect(builderdevInfo(dir, NOW).pace).toBe(3);
    });

    it('plano sem meta tem previsão e fica sem-meta; o concluído não tem previsão', () => {
      expect(summary('relatorios')).toMatchObject({ priority: null, target: null, forecast: FORECAST, deadline: 'sem-meta' });
      expect(summary('importacao')).toMatchObject({ forecast: null, deadline: 'concluido' });
    });

    it('meta depois da previsão: no-prazo; antes dela: em-risco; já passada: atrasado', () => {
      setTarget('2026-10-30');
      expect(summary('relatorios')).toMatchObject({ priority: 'alta', target: '2026-10-30', forecast: FORECAST, deadline: 'no-prazo' });

      setTarget('2026-10-12', 'media');
      expect(summary('relatorios')).toMatchObject({ priority: 'media', target: '2026-10-12', forecast: FORECAST, deadline: 'em-risco' });

      setTarget('2026-10-01');
      expect(summary('relatorios')).toMatchObject({ target: '2026-10-01', deadline: 'atrasado' });
    });

    it('sem fases concluídas suficientes não há ritmo: sem previsão, e a meta futura fica sem-historico', () => {
      git(dir, 'reset', '-q', '--hard', 'HEAD~1'); // tira a relatorios/f1: sobram 2 fases concluídas
      setTarget('2026-10-30');
      const info = builderdevInfo(dir, NOW);

      expect(info.pace).toBeNull();
      expect(info.plans.find((p) => p.id === 'relatorios')).toMatchObject({ forecast: null, deadline: 'sem-historico' });
    });

    it('alertas do plano em risco chegam ao projeto', () => {
      setTarget('2026-10-12');
      const bd = builderdevInfo(dir, NOW);
      const alerts = alertsFor({ kind: 'builderdev', git: null, lastActivity: null, builderdev: bd }, NOW);
      expect(alerts.map((a) => [a.code, a.severity])).toContainEqual(['plano-em-risco', 'atencao']);
    });
  });

  it('conta as entradas de memória e de erro, e os erros repetidos', () => {
    expect(builderdevInfo(dir).memory).toEqual({ knowledge: 2, bugs: 2, repeated: 1 });
    writeFileSync(join(dir, '.dev/errors/sem-frontmatter.md'), '# sem frontmatter\n');
    expect(builderdevInfo(dir).memory).toEqual({ knowledge: 2, bugs: 3, repeated: 1 });
  });
});

describe('builderdevInfoAsync', { timeout: 30_000 }, () => {
  const NOW = new Date('2026-10-09T09:00:00Z');
  it('dá o mesmo que a versão síncrona, com fase ativa, mudança fora do escopo e cache de histórico', async () => {
    writeState(dir, { plan: 'relatorios', phase: 'f2', startedAt: '2026-10-08T09:00:00.000Z' });
    writeFileSync(join(dir, 'README.md'), 'b\n');
    const head = git(dir, 'rev-parse', 'HEAD').trim();
    const sync = builderdevInfo(dir, NOW);
    const cold = await builderdevInfoAsync(dir, NOW, head);
    expect(cold).toEqual(sync);
    expect(cold.outOfScope).toContain('README.md');
    expect(await builderdevInfoAsync(dir, NOW, head)).toEqual(sync); // agora do cache
  });

  it('repositório sem commits: sem git de histórico e mesmo resultado', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'builderdev bd vazio '));
    try {
      cpSync(join(FIXTURE, '.dev'), join(empty, '.dev'), { recursive: true });
      git(empty, 'init', '-q', '-b', 'main');
      expect(await builderdevInfoAsync(empty, NOW, null)).toEqual(builderdevInfo(empty, NOW, null));
    } finally {
      removeRepo(empty);
    }
  });
});