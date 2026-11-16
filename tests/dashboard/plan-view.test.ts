import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { builderdevInfo } from '../../src/dashboard/builderdev';
import { commitFiles, planView, resolveLinks } from '../../src/dashboard/plan-view';
import { ProjectError } from '../../src/plan/find';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

describe('auditoria na view do plano', { timeout: 30_000 }, () => {
  it('mostra as notas e sinaliza os portões sem resultado da última entrega', () => {
    const repo = makeRepo('builderdev-audit-view-');
    const audit = 'seguranca ok · design 2 achados';
    try {
      const source = planSource('audit', [{ id: 'f1', gates: ['seguranca', 'design'] }, { id: 'f2', gates: ['ux'] }])
        .replace('phases:', 'type: ui\nphases:')
        .replace('## Fora do escopo', '## Referências visuais\n\nComponentes atuais.\n\n## Fora do escopo');
      writePlan(repo, 'audit', source);
      writeFileSync(join(repo, '.dev', 'builderdev.json'), JSON.stringify({ approval_since: '2026-01-01' }));
      git(repo, 'commit', '-q', '--allow-empty', '-m', 'feat: primeiro commit', '-m', `Auditoria: ${audit}`, '--trailer', 'Plan-Step: audit/f1');

      const view = planView(repo, 'audit');
      expect(view.type).toBe('ui');
      expect(view.phases[0]).toMatchObject({ status: 'entregue', gates: ['seguranca', 'design'], missingAudits: [], notes: { audit } });
      expect(view.phases[1]).toMatchObject({ gates: ['ux'], missingAudits: [] });
      expect(builderdevInfo(repo).auditGaps).toEqual([]);

      commit(repo, 'fix: ajusta o escopo entregue', 'audit/f1');
      expect(planView(repo, 'audit').phases[0]).toMatchObject({ status: 'entregue', notes: {}, missingAudits: ['seguranca', 'design'] });
      expect(builderdevInfo(repo).auditGaps).toEqual([{ ref: 'audit/f1', gates: ['seguranca', 'design'] }]);
    } finally {
      removeRepo(repo);
    }
  });
});

const FIXTURE = fileURLToPath(new URL('../fixtures/dashboard/projeto', import.meta.url));

// Plano com todas as seções fixas na f1, uma seção a mais ("Dados") e só as obrigatórias na f2.
const COMPLETO = `---
id: completo
title: Plano completo
branch: feat/completo
created: 2026-10-01
phases:
  - id: f1
    title: Base
    files: [src/a.ts, tests/a/]
    verify: ["npm test -- a"]
    commit_msg: "feat: base"
  - id: f2
    title: Tela
    needs: [f1]
    files: src/b.ts
    verify: ["npm test -- b", "npm run build"]
    commit_msg: "feat: tela"
---

# Plano completo

## Contexto

Veja [a concepção](../../CONCEPCAO.md#62-arquitetura) e [o site](https://exemplo.com/a(b)).

## Fora do escopo

- Escrita: só leitura.

## Restrições herdadas

- Status derivado ([CONCEPCAO §3.3](../../CONCEPCAO.md#33-status-derivado)).
- Fora do projeto: [x](../../../fora.md), em código: \`[y](../../y.md)\`.

## f1 · Base

### Objetivo

Objetivo da f1.

### Escopo

#### Código

- \`src/a.ts\`

#### Interface

\`\`\`
┌ tela ┐
\`\`\`

#### Testes

- teste da f1

#### Dados

- tabela nova

### Validação visual

- Abrir a tela.
<!-- nota que não aparece -->

## f2 · Tela

### Objetivo

Objetivo da f2.

### Escopo

#### Código

- \`src/b.ts\`

### Validação visual

- Conferir a tela.
`;

// Cópia da fixture da f2 com commits reais: relatorios/f1 concluída (f2 ativa no state.json),
// completo/f1 concluída e commits de fases que não existem no YAML (completo/f9 e relatorios/f7).
let dir: string;
const hashes: Record<string, string> = {};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'builderdev plan view '));
  cpSync(FIXTURE, dir, { recursive: true });
  writePlan(dir, 'completo', COMPLETO);
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', '.dev/plans');
  git(dir, 'commit', '-q', '-m', 'docs: planos');
  hashes.relatorios = commit(dir, 'feat: coleta dos dados do relatório', 'relatorios/f1');
  hashes.completo = commit(dir, 'feat: base', 'completo/f1');
  hashes.orfa = commit(dir, 'feat: fase que saiu do plano', 'completo/f9');
  hashes.orfaRelatorios = commit(dir, 'fix: outra fase removida', 'relatorios/f7');
}, 60_000);

afterAll(() => {
  removeRepo(dir);
});

describe('planView', { timeout: 30_000 }, () => {
  it('cabeçalho: id, título, branch, created e as seções do plano em markdown cru', () => {
    const view = planView(dir, 'completo');
    expect(view).toMatchObject({
      id: 'completo',
      title: 'Plano completo',
      path: '.dev/plans/completo.md',
      branch: 'feat/completo',
      created: '2026-10-01',
      done: 1,
      total: 2,
      activePhase: null,
    });
    expect(view.outOfScope).toBe('- Escrita: só leitura.');
  });

  it('links relativos são resolvidos para a raiz do projeto; externos, de fora e em código ficam como estão', () => {
    const view = planView(dir, 'completo');
    expect(view.context).toBe('Veja [a concepção](CONCEPCAO.md#62-arquitetura) e [o site](https://exemplo.com/a(b)).');
    expect(view.constraints).toContain('[CONCEPCAO §3.3](CONCEPCAO.md#33-status-derivado)');
    expect(view.constraints).toContain('[x](../../../fora.md)');
    expect(view.constraints).toContain('`[y](../../y.md)`');
    expect(resolveLinks('[a](./b/c.md) [d](#ancora) [e](mailto:x@y.z)', 'docs')).toBe('[a](docs/b/c.md) [d](#ancora) [e](mailto:x@y.z)');
  });

  it('seções extraídas por fase; seção ausente vira null', () => {
    const [f1, f2] = planView(dir, 'completo').phases;
    expect(f1!.sections).toEqual({
      objective: 'Objetivo da f1.',
      code: '- `src/a.ts`',
      interface: '```\n┌ tela ┐\n```',
      tests: '- teste da f1',
      visualValidation: '- Abrir a tela.',
    });
    expect(f1!.extraSections).toEqual([{ title: 'Dados', markdown: '- tabela nova' }]);
    expect(f1!.missingBody).toBe(false);

    expect(f2!.sections).toEqual({
      objective: 'Objetivo da f2.',
      code: '- `src/b.ts`',
      interface: null,
      tests: null,
      visualValidation: '- Conferir a tela.',
    });
    expect(f2!.extraSections).toEqual([]);
  });

  it('campos do YAML de cada fase', () => {
    const [f1, f2] = planView(dir, 'completo').phases;
    expect(f1).toMatchObject({ files: ['src/a.ts', 'tests/a/'], verify: ['npm test -- a'], commitMsg: 'feat: base', dependsOn: [] });
    // `files` como texto solto vira lista de um item.
    expect(f2).toMatchObject({ files: ['src/b.ts'], verify: ['npm test -- b', 'npm run build'], commitMsg: 'feat: tela', dependsOn: ['f1'] });
  });

  it('status e commits com hash curto, assunto e data', () => {
    const view = planView(dir, 'completo');
    const [f1, f2] = view.phases;
    expect(f1!.status).toBe('concluida');
    expect(f1!.commits).toEqual([
      { hash: hashes.completo, short: expect.stringMatching(/^[0-9a-f]{7,}$/), subject: 'feat: base', date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) },
    ]);
    expect(hashes.completo!.startsWith(f1!.commits[0]!.short)).toBe(true);
    expect(f2).toMatchObject({ status: 'pendente', blockedBy: [], commits: [] });
  });

  it('fase ativa, bloqueio e último verify vêm do estado e do metrics.jsonl', () => {
    const view = planView(dir, 'relatorios');
    expect(view.activePhase).toBe('f2');
    expect(view.phases.map((p) => [p.id, p.status])).toEqual([
      ['f1', 'concluida'],
      ['f2', 'ativa'],
      ['f3', 'bloqueada'],
      ['f4', 'pendente'],
    ]);
    expect(view.phases[2]).toMatchObject({ dependsOn: ['f2'], blockedBy: ['f2'] });
    expect(view.phases[3]).toMatchObject({ dependsOn: ['f1'], blockedBy: [] });
    expect(view.phases[1]!.lastVerify).toMatchObject({ result: 'aprovado', at: '2026-10-08T11:00:00.000Z' });
    expect(view.phases[0]!.lastVerify).toMatchObject({ result: 'aprovado', at: '2026-10-01T10:00:00.000Z' });
    expect(view.phases[3]!.lastVerify).toBeNull();
    // A fixture não tem Interface nem Testes.
    expect(view.phases[0]!.sections.interface).toBeNull();
    expect(view.phases[0]!.sections.tests).toBeNull();
  });

  it('fase órfã: commit com trailer de uma fase que não está no YAML aparece à parte', () => {
    const view = planView(dir, 'completo');
    expect(view.orphans).toEqual([
      { phase: 'f9', commits: [expect.objectContaining({ hash: hashes.orfa, subject: 'feat: fase que saiu do plano' })] },
    ]);
    expect(view.phases.map((p) => p.id)).toEqual(['f1', 'f2']);
    // Cada plano só vê as próprias órfãs.
    expect(planView(dir, 'relatorios').orphans.map((o) => o.phase)).toEqual(['f7']);
    expect(planView(dir, 'importacao').orphans).toEqual([]);
  });

  it('plano inexistente lança ProjectError com os ids existentes', () => {
    expect(() => planView(dir, 'nao-existe')).toThrow(ProjectError);
    expect(() => planView(dir, 'nao-existe')).toThrow(/completo, importacao, relatorios/);
  });

  it('plano ilegível lança ProjectError', () => {
    const copy = mkdtempSync(join(tmpdir(), 'builderdev plan view quebrado '));
    try {
      cpSync(dir, copy, { recursive: true });
      writePlan(copy, 'quebrado', '---\nid: [quebrado\n---\n');
      expect(() => planView(copy, 'quebrado')).toThrow(ProjectError);
    } finally {
      removeRepo(copy);
    }
  });
});

describe('planView: arquivos fora do escopo', { timeout: 60_000 }, () => {
  let repo: string;

  /** Commit com arquivos de verdade (os do `files` ficam na lista dada) e o trailer da fase. */
  function commitWith(subject: string, ref: string, files: string[]) {
    for (const file of files) {
      mkdirSync(join(repo, file, '..'), { recursive: true });
      writeFileSync(join(repo, file), subject + '\n');
    }
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', subject, '--trailer', 'Plan-Step: ' + ref);
  }

  beforeAll(() => {
    repo = makeRepo('builderdev fora do escopo ');
    writePlan(
      repo,
      'p',
      planSource('p', [
        { id: 'f1', files: ['src/a.ts', 'tests/a/'] },
        { id: 'f2', files: ['src/b.ts'] },
        { id: 'f3', files: ['src/c.ts'] },
        { id: 'f4', files: ['src/d.ts'] },
      ]),
    );
    git(repo, 'add', '.dev/plans');
    git(repo, 'commit', '-q', '-m', 'docs: plano');
    commitWith('feat: f1', 'p/f1', [
      'src/a.ts',
      'tests/a/x.test.ts',
      'tests/a/fundo/y.test.ts',
      'README.md',
      'docs/guia ação.md',
      '.dev/notas.md',
      'dist/cli.js',
    ]);
    // A f2 tem dois commits: o segundo mexe fora do escopo.
    commitWith('feat: f2', 'p/f2', ['src/b.ts']);
    commitWith('fix: f2 de novo', 'p/f2', ['src/b.ts', 'scripts/extra.mjs', 'README.md']);
    commitWith('feat: f3', 'p/f3', ['src/c.ts']);
  }, 60_000);

  afterAll(() => {
    removeRepo(repo);
  });

  const outOfScope = (phase: string) => planView(repo, 'p').phases.find((p) => p.id === phase)!.outOfScope;

  it('lista os arquivos dos commits da fase fora dos files, sem repetir, com acento e espaço no nome', () => {
    expect(outOfScope('f1').sort()).toEqual(['README.md', 'docs/guia ação.md']);
  });

  it('junta todos os commits da fase', () => {
    expect(outOfScope('f2').sort()).toEqual(['README.md', 'scripts/extra.mjs']);
  });

  it('fase que ficou no escopo, e fase não concluída, vêm com lista vazia', () => {
    expect(outOfScope('f3')).toEqual([]);
    expect(outOfScope('f4')).toEqual([]);
  });

  it('.dev/ e dist/ nunca entram, mesmo mexidos pelo commit', () => {
    expect(outOfScope('f1')).not.toContain('dist/cli.js');
    expect(outOfScope('f1')).not.toContain('.dev/notas.md');
  });

  it('commit que sumiu do repositório fica de fora, sem derrubar a leitura dos outros', () => {
    const real = git(repo, 'log', '--format=%H', '--grep=feat: f3').trim();
    expect(commitFiles(repo, [real])).toEqual(['src/c.ts']);
    expect(commitFiles(repo, ['0123456789abcdef0123456789abcdef01234567', real])).toEqual(['src/c.ts']);
    expect(commitFiles(repo, ['0123456789abcdef0123456789abcdef01234567'])).toEqual([]);
    expect(commitFiles(repo, [])).toEqual([]);
  });
});

describe('planView: duração das fases e previsão', { timeout: 60_000 }, () => {
  // Cópia da fixture com datas de commit fixas: importacao (created 15/09) f1 em 2 dias e f2 em mais 3;
  // relatorios (created 01/09) f1 em 3 dias. Ritmo de 3 dias por fase (mediana de 2, 3 e 3).
  let dated: string;
  // A f2 do relatorios começou em 08/10 09:00 UTC: um dia depois, faltam 2 dos 3 dias, mais 3 da f3 e 3 da f4.
  const NOW = new Date('2026-10-09T09:00:00Z');
  const FORECAST = '2026-10-17T09:00:00.000Z';

  function commitAt(date: string, subject: string, ref: string) {
    process.env.GIT_COMMITTER_DATE = date;
    try {
      commit(dated, subject, ref);
    } finally {
      delete process.env.GIT_COMMITTER_DATE;
    }
  }

  beforeAll(() => {
    dated = mkdtempSync(join(tmpdir(), 'builderdev plan view datas '));
    cpSync(FIXTURE, dated, { recursive: true });
    git(dated, 'init', '-q', '-b', 'main');
    git(dated, 'add', '.dev/plans');
    git(dated, 'commit', '-q', '-m', 'docs: planos');
    commitAt('2026-09-17T00:00:00Z', 'feat: leitura do CSV', 'importacao/f1');
    commitAt('2026-09-20T00:00:00Z', 'feat: validação das linhas importadas', 'importacao/f2');
    commitAt('2026-09-04T00:00:00Z', 'feat: coleta dos dados do relatório', 'relatorios/f1');
  }, 60_000);

  afterAll(() => {
    removeRepo(dated);
  });

  it('a fase concluída traz quanto levou; as demais, null', () => {
    expect(planView(dated, 'importacao', NOW).phases.map((p) => [p.id, p.durationDays])).toEqual([
      ['f1', 2],
      ['f2', 3],
    ]);
    expect(planView(dated, 'relatorios', NOW).phases.map((p) => [p.id, p.status, p.durationDays])).toEqual([
      ['f1', 'concluida', 3],
      ['f2', 'ativa', null],
      ['f3', 'bloqueada', null],
      ['f4', 'pendente', null],
    ]);
  });

  it('plano sem meta tem previsão; plano concluído não; sem prioridade nem meta, tudo null', () => {
    expect(planView(dated, 'relatorios', NOW)).toMatchObject({ priority: null, target: null, forecast: FORECAST, deadline: 'sem-meta' });
    expect(planView(dated, 'importacao', NOW)).toMatchObject({ priority: null, target: null, forecast: null, deadline: 'concluido' });
  });

  it('prioridade e meta do frontmatter chegam com a situação da meta', () => {
    const file = join(dated, '.dev/plans/relatorios.md');
    const original = readFileSync(file, 'utf8');
    try {
      writeFileSync(file, original.replace('created: 2026-09-01\n', 'created: 2026-09-01\npriority: alta\ntarget: 2026-10-12\n'));
      expect(planView(dated, 'relatorios', NOW)).toMatchObject({ priority: 'alta', target: '2026-10-12', forecast: FORECAST, deadline: 'em-risco' });

      writeFileSync(file, original.replace('created: 2026-09-01\n', 'created: 2026-09-01\ntarget: 2026-10-30\n'));
      expect(planView(dated, 'relatorios', NOW)).toMatchObject({ priority: null, target: '2026-10-30', deadline: 'no-prazo' });
    } finally {
      writeFileSync(file, original);
    }
  });

  it('o ritmo vem do projeto inteiro: sem fases concluídas suficientes, não há previsão', () => {
    // Com os dois planos do repositório da suíte (2 fases concluídas), o ritmo não existe.
    expect(planView(dir, 'relatorios', NOW)).toMatchObject({ forecast: null, deadline: 'sem-meta' });
  });
});

describe('planView: notas dos commits e "Ficou para depois"', { timeout: 60_000 }, () => {
  let repo: string;

  /** Commit vazio da fase, com o corpo (as linhas de nota) entre o assunto e o trailer. */
  function commitPhase(subject: string, ref: string, body?: string) {
    git(repo, 'commit', '-q', '--allow-empty', '-m', subject, ...(body ? ['-m', body] : []), '--trailer', 'Plan-Step: ' + ref);
  }

  beforeAll(() => {
    repo = makeRepo('builderdev notas do commit ');
    writePlan(repo, 'n', planSource('n', [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }]));
    commitPhase('feat: f1', 'n/f1', 'Feito: varredura e cards\nDesvios: gitAsync ganhou env\nPendente: tema escuro do grafo');
    commitPhase('feat: f2', 'n/f2');
    commitPhase('fix: f2, ajuste', 'n/f2', 'Feito: ajuste da f2\nPendente: documentar a f2');
    commitPhase('feat: f3', 'n/f3', 'Feito: só isto');
  }, 60_000);

  afterAll(() => {
    removeRepo(repo);
  });

  it('a fase concluída traz as notas do commit; de vários commits, vale a mais recente de cada tipo', () => {
    const [f1, f2, f3, f4] = planView(repo, 'n').phases;

    expect(f1!.notes).toEqual({ done: 'varredura e cards', deviations: 'gitAsync ganhou env', pending: 'tema escuro do grafo' });
    expect(f2!.notes).toEqual({ done: 'ajuste da f2', pending: 'documentar a f2' });
    expect(f3!.notes).toEqual({ done: 'só isto' });
    expect(f4!.notes).toEqual({});
  });

  it('"Ficou para depois" junta o Pendente das fases, na ordem delas, e deixa de fora quem não tem', () => {
    expect(planView(repo, 'n').later).toEqual([
      { phase: 'f1', title: 'Fase f1', text: 'tema escuro do grafo' },
      { phase: 'f2', title: 'Fase f2', text: 'documentar a f2' },
    ]);
  });

  it('fase que não foi concluída não tem notas, e plano sem notas nos commits tem a lista vazia', () => {
    expect(planView(dir, 'completo').later).toEqual([]);
    expect(planView(dir, 'completo').phases.map((p) => p.notes)).toEqual([{}, {}]);
  });
});

describe('planView: meta sem commit e mudanças da meta', { timeout: 60_000 }, () => {
  let repo: string;
  beforeAll(() => {
    repo = makeRepo('builderdev-planview-meta-');
    const file = writePlan(repo, 'meta', planSource('meta', [{ id: 'f1' }]));
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'docs: plano');
    const source = readFileSync(file, 'utf8');
    writeFileSync(file, source.replace('phases:', 'target: 2026-11-20\nphases:'));
    git(repo, 'commit', '-q', '-am', 'docs: meta do plano meta');
    writeFileSync(file, source.replace('phases:', 'priority: alta\ntarget: 2026-11-27\nphases:'));
    git(repo, 'commit', '-q', '-am', 'docs: meta adiada');
    // Só a prioridade muda: não conta como mudança da meta.
    writeFileSync(file, source.replace('phases:', 'priority: baixa\ntarget: 2026-11-27\nphases:'));
    git(repo, 'commit', '-q', '-am', 'docs: prioridade');
  }, 60_000);
  afterAll(() => removeRepo(repo));

  it('targetChanges conta os commits que puseram ou trocaram a linha target; arquivo limpo não é metaDirty', () => {
    const view = planView(repo, 'meta');
    expect(view.targetChanges).toBe(2);
    expect(view.metaDirty).toBe(false);
  });

  it('mudança sem commit no arquivo do plano é metaDirty; em outro arquivo, não', () => {
    writeFileSync(join(repo, 'outro.txt'), 'x');
    expect(planView(repo, 'meta').metaDirty).toBe(false);
    const file = join(repo, '.dev/plans/meta.md');
    writeFileSync(file, readFileSync(file, 'utf8').replace('priority: baixa', 'priority: media'));
    expect(planView(repo, 'meta')).toMatchObject({ metaDirty: true, targetChanges: 2 });
  });
});
