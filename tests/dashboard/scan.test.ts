import { cpSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AwaitingPhase, BuilderdevInfo } from '../../src/dashboard/builderdev';
import { NEXT_IN_SCAN, awaitingAcross, classify, nextAcross, scanRoot } from '../../src/dashboard/scan';
import type { NextPhase } from '../../src/plan/next';
import { commit, git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

// A própria raiz é um repositório: um projeto com .git quebrado não pode herdar os dados dela.
let root: string;

beforeEach(() => {
  root = makeRepo('builderdev-scan-');
});

afterEach(() => {
  removeRepo(root);
});

function repoAt(name: string): string {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), '1');
  git(dir, 'add', 'a.txt');
  git(dir, 'commit', '-q', '-m', `feat: início de ${name}`);
  return dir;
}

describe('scanRoot', { timeout: 30_000 }, () => {
  it('classifica as pastas de primeiro nível e ignora ocultas e node_modules', async () => {
    mkdirSync(join(root, 'comum'));
    writeFileSync(join(root, 'comum', 'notas.txt'), 'x');
    repoAt('repo');
    const bd = repoAt('com builderdev');
    mkdirSync(join(bd, '.dev', 'plans'), { recursive: true });
    mkdirSync(join(root, '.oculta'));
    mkdirSync(join(root, 'node_modules'));
    writeFileSync(join(root, 'arquivo-solto.txt'), 'x');

    const scan = await scanRoot(root);
    expect(scan.root).toBe(root);
    expect(scan.durationMs).toBeGreaterThanOrEqual(0);
    expect(Date.parse(scan.scannedAt)).not.toBeNaN();
    const kinds = Object.fromEntries(scan.projects.map((p) => [p.name, p.kind]));
    expect(kinds).toEqual({ comum: 'sem-git', repo: 'git', 'com builderdev': 'builderdev' });

    const repo = scan.projects.find((p) => p.name === 'repo')!;
    expect(repo.error).toBeNull();
    expect(repo.path).toBe(join(root, 'repo'));
    expect(repo.git?.lastCommit?.subject).toBe('feat: início de repo');
    expect(repo.lastActivity).toBe(repo.git?.lastActivity);

    const comum = scan.projects.find((p) => p.name === 'comum')!;
    expect(comum.git).toBeNull();
    expect(comum.lastActivity).not.toBeNull();
    expect(comum.alerts.map((a) => a.code)).toEqual(['sem-git']);
  });

  it('pasta sem git: última atividade é o mtime mais recente das entradas', async () => {
    const dir = join(root, 'comum');
    mkdirSync(dir);
    const recent = new Date('2026-05-02T00:00:00.000Z');
    const older = new Date('2026-01-01T00:00:00.000Z');
    writeFileSync(join(dir, 'a.txt'), 'x');
    writeFileSync(join(dir, 'b.txt'), 'x');
    utimesSync(join(dir, 'a.txt'), older, older);
    utimesSync(join(dir, 'b.txt'), recent, recent);
    utimesSync(dir, older, older);

    const scan = await scanRoot(root, () => new Date('2026-10-09T00:00:00.000Z'));
    const comum = scan.projects[0]!;
    expect(comum.lastActivity).toBe(recent.toISOString());
    expect(comum.alerts.map((a) => a.code)).toEqual(['sem-git', 'parado']);
  });

  it('repositório corrompido vira card com erro sem derrubar a varredura', async () => {
    repoAt('bom');
    mkdirSync(join(root, 'quebrado', '.git'), { recursive: true });
    mkdirSync(join(root, 'gitfile'));
    writeFileSync(join(root, 'gitfile', '.git'), 'gitdir: ./nao-existe\n');

    const scan = await scanRoot(root);
    const byName = Object.fromEntries(scan.projects.map((p) => [p.name, p]));
    expect(byName.bom!.error).toBeNull();
    for (const name of ['quebrado', 'gitfile']) {
      expect(byName[name]!.kind).toBe('git');
      expect(byName[name]!.git).toBeNull();
      expect(byName[name]!.error).toMatch(/^git status: not a git repository/);
    }
  });

  it('ordena: atenção primeiro, depois pela atividade mais recente', async () => {
    const a = repoAt('antigo');
    const b = repoAt('recente');
    repoAt('pendente');
    process.env.GIT_COMMITTER_DATE = '2026-01-01T00:00:00Z';
    try {
      git(a, 'commit', '-q', '--amend', '--no-edit');
    } finally {
      delete process.env.GIT_COMMITTER_DATE;
    }
    // Mudança sem commit esquecida há dias: alerta de atenção.
    const stale = new Date(Date.now() - 5 * 24 * 3600_000);
    writeFileSync(join(root, 'pendente', 'a.txt'), 'mudou');
    utimesSync(join(root, 'pendente', 'a.txt'), stale, stale);
    writeFileSync(join(b, 'novo.txt'), 'x');

    const scan = await scanRoot(root);
    expect(scan.projects.map((p) => p.name)).toEqual(['pendente', 'recente', 'antigo']);
  });

  it('projeto BuilderDev traz os blocos do git e do BuilderDev; os outros ficam sem', async () => {
    const dir = join(root, 'com builderdev');
    cpSync(fileURLToPath(new URL('../fixtures/dashboard/projeto', import.meta.url)), dir, { recursive: true });
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.dev/plans');
    git(dir, 'commit', '-q', '-m', 'docs: planos');
    commit(dir, 'feat: coleta dos dados do relatório', 'relatorios/f1');
    repoAt('repo');

    const scan = await scanRoot(root);
    const bd = scan.projects.find((p) => p.name === 'com builderdev')!;
    expect(bd.kind).toBe('builderdev');
    expect(bd.error).toBeNull();
    expect(bd.git?.lastCommit?.subject).toBe('feat: coleta dos dados do relatório');
    expect(bd.builderdev?.currentPlan).toBe('relatorios');
    expect(bd.builderdev?.active?.phase).toBe('f2');
    expect(bd.builderdev?.memory).toEqual({ knowledge: 2, bugs: 2, repeated: 1 });
    expect(bd.alerts.map((a) => a.code)).toContain('erro-repetido');
    // A f2 está ativa e vem primeiro; a importacao ainda não começou. O Scan repete a lista com o nome do projeto.
    expect(bd.builderdev?.next.map((n) => [n.plan, n.phase, n.active])).toEqual([
      ['relatorios', 'f2', true],
      ['importacao', 'f1', false],
    ]);
    expect(scan.next.map((n) => [n.project, n.plan, n.phase])).toEqual([
      ['com builderdev', 'relatorios', 'f2'],
      ['com builderdev', 'importacao', 'f1'],
    ]);

    expect(scan.projects.find((p) => p.name === 'repo')!.builderdev).toBeNull();
  });

  it('raiz vazia devolve lista vazia', async () => {
    const scan = await scanRoot(join(root, '.git', 'refs', 'tags'));
    expect(scan.projects).toEqual([]);
  });
});

describe('nextAcross', () => {
  const item = (over: Partial<NextPhase>): NextPhase => ({
    plan: 'p',
    phase: 'f1',
    title: 'T',
    priority: null,
    target: null,
    deadline: 'sem-meta',
    active: false,
    created: '2026-10-01',
    slackDays: null,
    ...over,
  });
  const names = (projects: Parameters<typeof nextAcross>[0]) => nextAcross(projects).map((n) => n.project);
  const project = (name: string, next: NextPhase[]) => ({ name, builderdev: { next } as BuilderdevInfo });

  it('junta as listas na ordem do próximo passo: ativa, urgência, prioridade, folga, plano mais antigo', () => {
    expect(
      names([
        project('sem-meta', [item({})]),
        project('prioridade', [item({ priority: 'alta' })]),
        project('atrasado', [item({ deadline: 'atrasado', target: '2026-10-01', slackDays: -3 })]),
        project('ativo', [item({ active: true, priority: 'baixa' })]),
        project('antigo', [item({ created: '2026-08-01' })]),
      ]),
    ).toEqual(['ativo', 'atrasado', 'prioridade', 'antigo', 'sem-meta']);
  });

  it('cada item leva o nome do projeto, e empate fica na ordem dos projetos', () => {
    const merged = nextAcross([project('b', [item({ plan: 'x' })]), project('a', [item({ plan: 'y' })])]);
    expect(merged.map((n) => [n.project, n.plan])).toEqual([['b', 'x'], ['a', 'y']]);
  });

  it('mantém a ordem interna de cada projeto e corta em 8', () => {
    const many = Array.from({ length: 5 }, (_, i) => item({ plan: `p${i}`, active: i === 0 }));
    const merged = nextAcross([project('um', many), project('dois', many)]);
    expect(merged).toHaveLength(NEXT_IN_SCAN);
    expect(merged.map((n) => n.project)).toEqual(['um', 'dois', 'um', 'um', 'um', 'um', 'dois', 'dois']);
  });

  it('ignora projetos sem BuilderDev e planos sem fase liberada', () => {
    expect(nextAcross([{ name: 'git', builderdev: null }, project('vazio', [])])).toEqual([]);
  });
});

describe('classify', () => {
  it('builderdev exige .git e .dev/plans', () => {
    const dir = join(root, 'p');
    mkdirSync(join(dir, '.dev', 'plans'), { recursive: true });
    expect(classify(dir)).toBe('sem-git');
    mkdirSync(join(dir, '.git'));
    expect(classify(dir)).toBe('builderdev');
  });
});

describe('awaitingAcross', () => {
  const phase = (plan: string, deliveredAt: string): AwaitingPhase => ({ plan, phase: 'f1', title: 'T', deliveredAt, humanChecks: 1 });
  const project = (name: string, awaiting: AwaitingPhase[]) => ({ name, builderdev: { awaiting } as BuilderdevInfo });

  it('junta as fases entregues dos projetos, da entrega mais antiga para a mais nova; sem data vai para o fim', () => {
    const items = awaitingAcross([
      project('b', [phase('b1', '2026-11-10T10:00:00Z'), phase('b2', '')]),
      { name: 'sem bd', builderdev: null },
      project('a', [phase('a1', '2026-11-12T10:00:00Z'), phase('a2', '2026-11-01T10:00:00Z')]),
    ]);
    expect(items.map((i) => `${i.project}:${i.plan}`)).toEqual(['a:a2', 'b:b1', 'a:a1', 'b:b2']);
    expect(items[0]).toMatchObject({ project: 'a', humanChecks: 1 });
  });

  it('a varredura traz a fila vazia sem projetos BuilderDev', async () => {
    repoAt('repo');
    expect((await scanRoot(root)).awaiting).toEqual([]);
  });
});
