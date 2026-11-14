import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { init } from '../src/init';
import { NOTES_DIR, notePath } from '../src/plan/notes';
import { type ProjectReport, REPORT_MAX, buildProjectReport, formatProjectReport } from '../src/report';
import { writeState } from '../src/state';
import { currentPlugin } from '../src/sync';
import { buildCli, runCli, type BuiltCli } from './helpers/cli';
import { git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from './helpers/repo';

useIsolatedGit();

// Meio-dia em UTC: o mesmo dia local em qualquer fuso do Brasil à Europa.
const NOW = new Date('2026-10-10T12:00:00Z');

const KEYS = ['plans', 'pace', 'next', 'alerts', 'note', 'recent', 'outOfScope', 'sync'];

let repo: string;
let cliDir: string;
let cli: BuiltCli;

/** Commit da fase, com data fixa, arquivos de verdade e as linhas de nota entre o assunto e o trailer. */
function commitPhase(date: string, subject: string, ref: string, body?: string, files: Record<string, string> = {}) {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, rel)), { recursive: true });
    writeFileSync(join(repo, rel), text);
  }
  git(repo, 'add', '-A');
  process.env.GIT_COMMITTER_DATE = date;
  try {
    git(repo, 'commit', '-q', '--allow-empty', '-m', subject, ...(body ? ['-m', body] : []), '--trailer', `Plan-Step: ${ref}`);
  } finally {
    delete process.env.GIT_COMMITTER_DATE;
  }
}

// Plano demo de 5 fases, criado em 01/10, prioridade alta, meta 12/10. As fases f1 a f3 levaram 3 dias cada (ritmo de 3
// dias por fase), a f4 está ativa desde NOW e a f5 depende dela: previsão em 16/10, depois da meta. A f2 mexeu fora dos
// `files` e há um README novo sem commit, fora do escopo da f4.
beforeAll(() => {
  repo = makeRepo('builderdev report ');
  init(repo);
  const phases = [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }, { id: 'f5' }];
  writePlan(repo, 'demo', planSource('demo', phases).replace(/^title: .*$/m, (title) => `${title}\ncreated: 2026-10-01\npriority: alta\ntarget: 2026-10-12`));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'chore: base');
  commitPhase('2026-10-04T00:00:00Z', 'feat: f1', 'demo/f1', 'Feito: a base\nDesvios: gitAsync ganhou env', { 'src/f1.ts': '1\n' });
  commitPhase('2026-10-07T00:00:00Z', 'feat: f2', 'demo/f2', undefined, { 'src/f2.ts': '1\n', 'docs/extra.md': 'x\n' });
  commitPhase('2026-10-10T00:00:00Z', 'feat: f3', 'demo/f3', 'Feito: varredura e cards\nPendente: tema escuro do grafo\nValidado: 2/2 auto; 1 para o humano', { 'src/f3.ts': '1\n' });
  writeState(repo, { plan: 'demo', phase: 'f4', startedAt: NOW.toISOString() });
  mkdirSync(join(repo, NOTES_DIR), { recursive: true });
  writeFileSync(join(repo, notePath('demo', 'f4')), 'Parou: no cálculo de folga\nTrava: como tratar plano sem meta\nConfiança: média\n');
  writeFileSync(join(repo, 'README.md'), 'novo\n');

  cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
  cli = buildCli(cliDir);
}, 60_000);

afterAll(() => {
  removeRepo(repo);
  rmSync(cliDir, { recursive: true, force: true });
});

describe('buildProjectReport', { timeout: 30_000 }, () => {
  it('junta planos, ritmo, próximo passo, alertas, nota, últimas fases, escopo e versões', async () => {
    const report = await buildProjectReport(repo, NOW);

    expect(Object.keys(report)).toEqual(KEYS);
    expect(report.plans).toEqual([
      expect.objectContaining({ id: 'demo', priority: 'alta', target: '2026-10-12', done: 3, total: 5, deadline: 'em-risco', error: null }),
    ]);
    expect(report.pace).toBeCloseTo(3);
    expect(report.next[0]).toMatchObject({ plan: 'demo', phase: 'f4', active: true, priority: 'alta', deadline: 'em-risco' });
    expect(report.alerts.map((a) => a.code)).toEqual(expect.arrayContaining(['plano-em-risco', 'fora-do-escopo']));
    expect(report.note).toEqual({ plan: 'demo', phase: 'f4', headline: 'no cálculo de folga', next: null, blocker: 'como tratar plano sem meta', confidence: 'media' });
    expect(report.recent.map((r) => r.phase)).toEqual(['f3', 'f2', 'f1']);
    expect(report.recent[0]!.notes).toEqual({ done: 'varredura e cards', pending: 'tema escuro do grafo', validated: '2/2 auto; 1 para o humano' });
    expect(report.recent[1]!.notes).toEqual({});
    expect(report.outOfScope).toEqual({ changes: ['README.md'], phases: [{ plan: 'demo', phase: 'f2', files: ['docs/extra.md'] }] });
    expect(report.sync).toEqual({ project: currentPlugin().version, plugin: currentPlugin().version, recorded: true });
  });

  it('sem fase ativa, não há nota; o próximo passo é a fase liberada', async () => {
    rmSync(join(repo, '.dev/.local/state.json'));
    try {
      const report = await buildProjectReport(repo, NOW);

      expect(report.note).toBeNull();
      expect(report.next[0]).toMatchObject({ phase: 'f4', active: false });
      expect(report.outOfScope.changes).toEqual([]);
    } finally {
      writeState(repo, { plan: 'demo', phase: 'f4', startedAt: NOW.toISOString() });
    }
  });

  it('no máximo as 5 últimas fases concluídas', async () => {
    const report = await buildProjectReport(repo, NOW);

    expect(report.recent.length).toBeLessThanOrEqual(5);
  });
});

describe('formatProjectReport', { timeout: 30_000 }, () => {
  it('cabe em 4000 caracteres e traz meta, previsão, próximo passo, alertas, nota e notas dos commits', async () => {
    const text = formatProjectReport(await buildProjectReport(repo, NOW), NOW);
    const lines = text.split('\n');

    expect(text.length).toBeLessThanOrEqual(REPORT_MAX);
    expect(lines[0]).toBe('demo · alta · 3/5 fases · previsão 16/10 · em risco (meta 12/10) · ritmo 3,0 dias/fase');
    expect(lines).toContain('próximo: demo/f4 · Fase f4 (ativa · alta · em risco)');
    expect(lines).toContain('alerta (atenção): plano demo em risco: previsão 16/10, meta 12/10 [plano-em-risco]');
    expect(lines).toContain('nota (f4): parou: no cálculo de folga; travado em como tratar plano sem meta · confiança média');
    expect(lines.indexOf('últimas fases:')).toBeGreaterThan(lines.indexOf('nota (f4): parou: no cálculo de folga; travado em como tratar plano sem meta · confiança média'));
    expect(lines.some((l) => /^ {2}demo\/f3 \(\d\d\/10\) Feito: varredura e cards · Pendente: tema escuro do grafo · Validado: 2\/2 auto; 1 para o humano$/.test(l))).toBe(true);
    expect(lines.some((l) => /^ {2}demo\/f1 \(\d\d\/10\) Feito: a base · Desvios: gitAsync ganhou env$/.test(l))).toBe(true);
    expect(lines.some((l) => /^ {2}demo\/f2 \(\d\d\/10\) sem notas no commit$/.test(l))).toBe(true);
    expect(lines).toContain('fora do escopo, sem commit: README.md');
    expect(lines).toContain('fora do escopo em demo/f2: docs/extra.md');
    expect(lines.at(-1)).toBe(`builderdev: projeto ${currentPlugin().version} · plugin ${currentPlugin().version}`);
  });

  it('é determinístico: o mesmo projeto e o mesmo instante dão o mesmo texto', async () => {
    const first = formatProjectReport(await buildProjectReport(repo, NOW), NOW);
    const second = formatProjectReport(await buildProjectReport(repo, NOW), NOW);

    expect(second).toBe(first);
  });

  describe('com mais dados que o limite', () => {
    const long = (c: string) => c.repeat(200);
    const phase = (n: number) => ({
      plan: 'grande',
      phase: `f${n}`,
      title: `Fase ${n}`,
      date: `2026-10-0${9 - n}T12:00:00.000Z`,
      notes: { done: long('a'), deviations: long('b'), pending: long('c') },
    });
    const big: ProjectReport = {
      plans: Array.from({ length: 10 }, (_, i) => ({
        id: `plano-${i}`,
        title: `Plano ${i}`,
        priority: null,
        target: null,
        forecast: null,
        deadline: 'sem-meta' as const,
        done: 1,
        total: 4,
        error: null,
      })),
      pace: 2.5,
      next: [],
      alerts: Array.from({ length: 12 }, (_, i) => ({ code: 'mudancas-paradas' as const, severity: 'atencao' as const, message: `alerta número ${i} com um texto bem comprido para ocupar espaço ${'z'.repeat(60)}` })),
      note: { plan: 'grande', phase: 'f9', headline: long('n'), next: null, blocker: null, confidence: 'baixa' },
      recent: [1, 2, 3, 4, 5].map(phase),
      outOfScope: {
        changes: [],
        phases: ['f1', 'f5'].map((id) => ({ plan: 'grande', phase: id, files: Array.from({ length: 40 }, (_, i) => `src/arquivo-${i}.ts`) })),
      },
      sync: { project: '0.1.0', plugin: '0.2.0', recorded: true },
    };

    it('cai em 4000 caracteres tirando as fases mais antigas, com o que fugiu do escopo nelas', () => {
      const text = formatProjectReport(big, NOW);

      expect(text.length).toBeLessThanOrEqual(REPORT_MAX);
      expect(text).toContain('grande/f1 (');
      expect(text).toContain('fora do escopo em grande/f1: src/arquivo-0.ts, src/arquivo-1.ts, src/arquivo-2.ts, src/arquivo-3.ts, src/arquivo-4.ts (+35)');
      expect(text).not.toContain('grande/f5');
      // Planos, alertas, nota e versão ficam.
      expect(text).toContain('plano-0 · 1/4 fases');
      expect(text).toContain('nota (f9): parou: ');
      expect(text.split('\n').at(-1)).toBe('builderdev: projeto 0.1.0 · plugin 0.2.0 (builderdev sync --check)');
    });

    it('com os dados essenciais já maiores que o limite, corta no fim com o marcador', () => {
      const text = formatProjectReport(big, NOW, 500);

      expect(text.length).toBeLessThanOrEqual(500);
      expect(text.endsWith('[cortado: builderdev report --json]')).toBe(true);
    });
  });

  it('projeto sem planos nem fases: diz isso em vez de ficar em branco', async () => {
    const empty = makeRepo('builderdev report vazio ');
    try {
      init(empty);
      const text = formatProjectReport(await buildProjectReport(empty, NOW), NOW);

      expect(text).toContain('planos: nenhum em .dev/plans/');
      expect(text).toContain('próximo: nenhuma fase liberada');
      expect(text).toContain('alertas: nenhum');
    } finally {
      removeRepo(empty);
    }
  });
});

describe('builderdev report', { timeout: 60_000 }, () => {
  it('imprime o relatório em texto, dentro do limite', () => {
    const r = runCli(cli, repo, 'report');

    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trimEnd().length).toBeLessThanOrEqual(REPORT_MAX);
    expect(r.stdout).toContain('demo · alta · 3/5 fases');
    expect(r.stdout).toContain('próximo: demo/f4 · Fase f4');
    expect(r.stdout).toContain('nota (f4): parou: no cálculo de folga');
  });

  it('--json tem as mesmas chaves e os mesmos dados do relatório', () => {
    const r = runCli(cli, repo, 'report', '--json');

    expect(r.status, r.stderr).toBe(0);
    const json = JSON.parse(r.stdout) as ProjectReport;
    expect(Object.keys(json)).toEqual(KEYS);
    expect(json.plans.map((p) => p.id)).toEqual(['demo']);
    expect(json.recent.map((p) => p.phase)).toEqual(['f3', 'f2', 'f1']);
    expect(json.note).toMatchObject({ phase: 'f4', confidence: 'media' });
  });

  it('fora de um projeto com .dev/, falha com a mensagem e código 1', () => {
    const bare = mkdtempSync(join(tmpdir(), 'builderdev sem dev '));
    try {
      const r = runCli(cli, bare, 'report');

      expect(r.status).toBe(1);
      expect(r.stderr).toContain('builderdev report: nenhuma pasta .dev/ encontrada');
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });

  it('lint avisa de nota de retomada com mais de 8 linhas, sem falhar', () => {
    const file = join(repo, notePath('demo', 'f5'));
    writeFileSync(file, Array.from({ length: 10 }, (_, i) => `Linha ${i + 1}`).join('\n'));
    try {
      const all = runCli(cli, repo, 'lint');
      expect(all.status, all.stderr).toBe(0);
      expect(all.stdout).toContain('note-too-long');
      expect(all.stdout).toContain('.dev/.local/notes/demo--f5.md:9');

      const one = runCli(cli, repo, 'lint', file);
      expect(one.status, one.stderr).toBe(0);
      expect(one.stdout).toContain('0 erros, 1 aviso');
    } finally {
      rmSync(file);
    }
    expect(runCli(cli, repo, 'lint').stdout).not.toContain('note-too-long');
  });
});

describe('skills/panorama/SKILL.md', () => {
  const skill = readFileSync(fileURLToPath(new URL('../skills/panorama/SKILL.md', import.meta.url)));
  const text = skill.toString('utf8');

  it('tem no máximo 8 KB e é disparada pela IA quando o usuário pergunta como o projeto está', () => {
    const frontmatter = parse(text.split(/^---$/m)[1]!) as Record<string, unknown>;

    expect(skill.byteLength).toBeLessThanOrEqual(8 * 1024);
    expect(frontmatter).toMatchObject({ name: 'panorama' });
    expect(frontmatter).not.toHaveProperty('disable-model-invocation');
    expect(frontmatter.description).toContain('Use quando o usuário pergunta como o projeto está');
  });

  it('roda o relatório, escreve até 3 parágrafos com o que ele traz e responde no chat sem gravar', () => {
    expect(text).toContain('builderdev report');
    expect(text).toContain('No máximo **3 parágrafos curtos**');
    expect(text).toContain('Cite só o que está no relatório');
    expect(text).toContain('Não grave arquivo');
  });

  it('pede os três pontos: onde está, o maior risco com a evidência e o que fazer a seguir', () => {
    const where = text.indexOf('Onde o projeto está');
    const risk = text.indexOf('O maior risco');
    const next = text.indexOf('O que fazer a seguir');

    expect(where).toBeGreaterThan(0);
    expect(risk).toBeGreaterThan(where);
    expect(next).toBeGreaterThan(risk);
    expect(text).toContain('com a evidência que o sustenta');
  });
});
