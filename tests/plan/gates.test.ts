import { describe, expect, it } from 'vitest';
import { missingGateAudits, suggestGates } from '../../src/plan/gates';
import { lintPlanSource } from '../../src/plan/lint';
import { planSource } from '../helpers/repo';

describe('portões de auditoria', () => {
  it.each([
    'src/auth/login.ts', 'src/SessionManager.ts', 'src\\api\\routes\\users.ts', 'db/schema.sql', 'db/migrations/**', 'src/AuthToken.ts',
  ])('%s sugere segurança', (file) => {
    expect(suggestGates([file])).toEqual(['seguranca']);
  });

  it.each(['src/componentes/Form.tsx', 'src\\styles\\layout.css', 'src/páginas/perfil.tsx'])('%s sugere design', (file) => {
    expect(suggestGates([file])).toEqual(['design']);
  });

  it('caminhos neutros não sugerem portões e a lista é estável e sem repetições', () => {
    expect(suggestGates(['src/index.ts', 'docs/authors.md'])).toEqual([]);
    expect(suggestGates(['src/styles.css', 'src/AuthToken.ts', 'src/auth/login.ts'])).toEqual(['seguranca', 'design']);
  });

  it('o lint avisa só sobre portões sugeridos que faltaram e permite dispensar todos', () => {
    const lint = (gates?: string[]) => lintPlanSource(planSource('p', [{ id: 'f1', files: ['src/auth/session.ts', 'src/components/Form.tsx'], gates }]));
    expect(lint()).toMatchObject([{ code: 'gate-suggested', severity: 'aviso', message: expect.stringContaining('seguranca, design') }]);
    expect(lint(['seguranca'])).toMatchObject([{ code: 'gate-suggested', severity: 'aviso', message: expect.stringContaining('sugerem design') }]);
    expect(lint(['seguranca', 'design'])).toEqual([]);
    expect(lint([])).toEqual([]);
  });

  it.each(['[security]', 'design', 'null', '[seguranca, false]'])('rejeita gates inválido (%s)', (value) => {
    const source = planSource('p', [{ id: 'f1' }]).replace('    files:', `    gates: ${value}\n    files:`);
    expect(lintPlanSource(source)).toMatchObject([{ code: 'gate-invalid', severity: 'erro', line: 7 }]);
  });

  it('a auditoria precisa trazer o resultado de cada portão declarado', () => {
    expect(missingGateAudits(['seguranca', 'design'])).toEqual(['seguranca', 'design']);
    expect(missingGateAudits(['seguranca', 'design'], 'seguranca ok · design <resultado>')).toEqual(['design']);
    expect(missingGateAudits(['seguranca', 'design'], 'Seguranca: ok · design 2 achados')).toEqual([]);
  });
});
