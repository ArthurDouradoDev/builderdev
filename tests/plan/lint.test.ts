import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findCycles, formatReport, lintPlan, lintPlanFile, lintPlanSource } from '../../src/plan/lint';
import { parsePlan } from '../../src/plan/parse';
import { planSource } from '../helpers/repo';

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/plans/${name}`, import.meta.url));
const lint = (name: string) => lintPlanFile(fixture(name));
const summary = (name: string) => lint(name).map((p) => [p.line, p.severity, p.code]);

describe('lintPlan', () => {
  it('aceita um plano de três fases, com sugestão de portão para a API', () => {
    expect(summary('valid.md')).toEqual([[14, 'aviso', 'gate-suggested']]);
    expect(summary('single-phase.md')).toEqual([[9, 'aviso', 'gate-suggested']]);
  });

  it('aceita o template preenchido com exemplo', () => {
    const template = readFileSync(fileURLToPath(new URL('../../templates/plan.md', import.meta.url)), 'utf8');
    const filled = template.replace('<tipo>', 'feat').replace(/<([^<>!\n]+)>/g, '$1');

    expect(filled).not.toMatch(/<[^!]/);
    expect(lintPlanSource(filled)).toEqual([]);
  });

  it('o template traz priority e target comentados, e descomentados passam no lint', () => {
    const template = readFileSync(fileURLToPath(new URL('../../templates/plan.md', import.meta.url)), 'utf8');
    expect(template).toMatch(/^# priority: alta +# opcional: alta \| media \| baixa/m);
    expect(template).toMatch(/^# target: AAAA-MM-DD +# opcional/m);

    const filled = template
      .replace('<tipo>', 'feat')
      .replace('# priority: alta', 'priority: alta')
      .replace('# target: AAAA-MM-DD', 'target: 2030-01-01')
      .replace(/<([^<>!\n]+)>/g, (_, text: string) => (text === 'AAAA-MM-DD' ? '2026-10-22' : text));
    expect(lintPlanSource(filled)).toEqual([]);
  });

  it('acusa título de fase divergente, apontando a linha do corpo e os dois títulos', () => {
    expect(lint('title-mismatch.md').filter((p) => p.severity === 'erro')).toEqual([
      {
        line: 39,
        severity: 'erro',
        code: 'phase-title-mismatch',
        message: '"## f2 · Endpoint A/B" difere do YAML "Endpoint de diff A/B"',
      },
    ]);
  });

  it('acusa fase do YAML sem corpo', () => {
    const problems = lint('phase-without-body.md');

    expect(summary('phase-without-body.md')).toEqual([[10, 'erro', 'phase-missing-body']]);
    expect(problems[0]!.message).toBe('f2 está no YAML mas não tem "## f2 · Segunda fase" no corpo');
  });

  it('acusa corpo sem fase no YAML', () => {
    expect(summary('body-without-phase.md')).toEqual([[34, 'erro', 'phase-missing-yaml']]);
  });

  it('acusa needs desconhecido e aceita ids não sequenciais', () => {
    const problems = lint('needs-unknown.md');

    expect(summary('needs-unknown.md')).toEqual([[12, 'erro', 'needs-unknown']]);
    expect(problems[0]!.message).toBe('f3 depende de "f9", que não existe');
  });

  it('acusa ciclo, contando a dependência implícita da fase anterior', () => {
    const problems = lint('needs-cycle.md');

    expect(summary('needs-cycle.md')).toEqual([[7, 'erro', 'needs-cycle']]);
    expect(problems[0]!.message).toBe('ciclo de dependências: f1 → f3 → f2 → f1');
  });

  it('acusa commit_msg fora do padrão', () => {
    const problems = lint('commit-msg.md');

    expect(summary('commit-msg.md')).toEqual([[9, 'erro', 'commit-msg-format']]);
    expect(problems[0]!.message).toContain('"Adiciona a primeira fase"');
  });

  it('acusa seções obrigatórias ausentes', () => {
    const problems = lint('section-missing.md');

    expect(summary('section-missing.md')).toEqual([
      [12, 'erro', 'section-missing'],
      [18, 'erro', 'section-missing'],
      [24, 'erro', 'section-missing'],
    ]);
    expect(problems.map((p) => p.message)).toEqual([
      'falta a seção "## Contexto"',
      'f1 sem "### Validação visual"',
      'f1 sem "#### Código" dentro de "### Escopo"',
    ]);
  });

  it('avisa, sem erro, quando o Objetivo passa de 3 linhas', () => {
    expect(lint('objective-too-long.md')).toEqual([
      {
        line: 20,
        severity: 'aviso',
        code: 'objective-too-long',
        message: 'Objetivo da f1 tem 5 linhas (máximo 3)',
      },
    ]);
  });

  it('acusa frontmatter ausente ou inválido como problema, sem lançar exceção', () => {
    expect(summary('no-frontmatter.md')).toEqual([[1, 'erro', 'frontmatter-invalid']]);
    expect(lint('invalid-frontmatter.md')[0]!.code).toBe('frontmatter-invalid');
  });

  it('acusa ids fora do formato ou repetidos e campos vazios', () => {
    const source = `---
id: campos
title: Campos
phases:
  - id: fase1
    title: A
    files: []
    verify: "npm test"
    commit_msg: "feat: a"
  - id: f2
    title: B
    files: [src/b.ts]
    verify: ["npm test"]
    commit_msg: "feat: b"
  - id: f2
    needs: f1
    files: [src/c.ts]
    verify: ["npm test"]
    commit_msg: "feat: c"
  - apenas-texto
---

## Contexto

Vários campos errados.
`;
    expect(lintPlanSource(source).map((p) => [p.line, p.code])).toEqual([
      [5, 'phase-id-format'],
      [7, 'files-empty'],
      [8, 'verify-empty'],
      [10, 'phase-missing-body'],
      [15, 'phase-id-duplicate'],
      [15, 'phase-title-missing'],
      [16, 'needs-invalid'],
      [20, 'phase-invalid'],
    ]);
  });
});

describe('priority e target', () => {
  /** Plano válido com linhas extras no frontmatter, logo depois do `title`. */
  const withFields = (...fields: string[]) =>
    planSource('p', [{ id: 'f1' }]).replace('title: Plano p\n', `title: Plano p\n${fields.map((f) => `${f}\n`).join('')}`);
  const problems = (...fields: string[]) => lintPlanSource(withFields(...fields));

  it('aceita alta, media e baixa', () => {
    for (const priority of ['alta', 'media', 'baixa']) expect(problems(`priority: ${priority}`)).toEqual([]);
  });

  it('acusa priority fora dos valores e sugere media para média', () => {
    const urgente = problems('priority: urgente');
    expect(urgente.map((p) => [p.line, p.severity, p.code])).toEqual([[4, 'erro', 'priority-invalid']]);
    expect(urgente[0]!.message).toContain('use alta, media, baixa');

    const acento = problems('priority: média');
    expect(acento.map((p) => [p.severity, p.code])).toEqual([['erro', 'priority-invalid']]);
    expect(acento[0]!.message).toContain('use "media"');
    expect(problems('priority: Alta')[0]!.message).toContain('use "alta"');
  });

  it('acusa priority vazio ou que não é texto', () => {
    expect(problems('priority:').map((p) => p.code)).toEqual(['priority-invalid']);
    expect(problems('priority: [alta]').map((p) => p.code)).toEqual(['priority-invalid']);
  });

  it('aceita target com e sem aspas', () => {
    expect(problems('target: 2026-11-15')).toEqual([]);
    expect(problems('target: "2026-11-15"')).toEqual([]);
    expect(problems("target: '2026-11-15'")).toEqual([]);
  });

  it('aceita target lido como Date', () => {
    const plan = parsePlan(withFields('target: 2026-11-15'));
    plan.frontmatter.target = new Date('2026-11-15T00:00:00Z');
    expect(lintPlan(plan)).toEqual([]);

    plan.frontmatter.target = new Date('inválida');
    expect(lintPlan(plan).map((p) => p.code)).toEqual(['target-invalid']);
  });

  it('acusa target que não é data AAAA-MM-DD', () => {
    for (const value of ['2026-02-30', 'amanhã', '15/11/2026', '2026-13-01', '2026-1-5']) {
      const found = problems(`target: ${value}`);
      expect(found.map((p) => [p.line, p.severity, p.code])).toEqual([[4, 'erro', 'target-invalid']]);
      expect(found[0]!.message).toContain('AAAA-MM-DD');
    }
    expect(problems('target:').map((p) => p.code)).toEqual(['target-invalid']);
  });

  it('avisa, sem erro, quando target é anterior a created', () => {
    expect(problems('created: 2026-10-22', 'target: 2026-10-01')).toEqual([
      { line: 5, severity: 'aviso', code: 'target-before-created', message: 'target 2026-10-01 é anterior a created 2026-10-22' },
    ]);
    expect(problems('created: 2026-10-22', 'target: 2026-10-22')).toEqual([]);
    expect(problems('created: 2026-10-22', 'target: 2026-11-15')).toEqual([]);
  });

  it('não compara com um created inválido', () => {
    expect(problems('created: <AAAA-MM-DD>', 'target: 2026-11-15')).toEqual([]);
  });

  it('plano sem os dois campos continua sem problema novo', () => {
    expect(problems()).toEqual([]);
  });
});

describe('findCycles', () => {
  it('não acusa cadeia linear nem needs paralelo', () => {
    expect(findCycles([{ id: 'f1', needs: undefined }, { id: 'f2', needs: undefined }, { id: 'f3', needs: ['f1'] }])).toEqual([]);
  });

  it('acusa fase que depende de si mesma', () => {
    expect(findCycles([{ id: 'f1', needs: ['f1'] }])).toEqual([['f1', 'f1']]);
  });
});

describe('formatReport', () => {
  it('produz uma linha por problema e o resumo, no formato da interface', () => {
    const text = formatReport([
      {
        file: '.dev/plans/e4.md',
        problems: [
          { line: 34, severity: 'erro', code: 'phase-title-mismatch', message: '"## f2 · Endpoint A/B" difere do YAML "Endpoint de diff A/B"' },
          { line: 12, severity: 'erro', code: 'needs-unknown', message: 'f3 depende de "f9", que não existe' },
          { line: 41, severity: 'aviso', code: 'objective-too-long', message: 'Objetivo da f2 tem 5 linhas (máximo 3)' },
        ],
      },
    ]);

    expect(text).toBe(
      [
        '.dev/plans/e4.md:34  erro   phase-title-mismatch  "## f2 · Endpoint A/B" difere do YAML "Endpoint de diff A/B"',
        '.dev/plans/e4.md:12  erro   needs-unknown         f3 depende de "f9", que não existe',
        '.dev/plans/e4.md:41  aviso  objective-too-long    Objetivo da f2 tem 5 linhas (máximo 3)',
        '2 erros, 1 aviso',
      ].join('\n'),
    );
  });

  it('resume sem problemas', () => {
    expect(formatReport([{ file: 'a.md', problems: [] }])).toBe('0 erros, 0 avisos');
  });
});
