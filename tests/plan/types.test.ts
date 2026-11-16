import { describe, expect, it } from 'vitest';
import { lintPlanSource } from '../../src/plan/lint';
import { PLAN_TYPES, planType, readPlanProfile, type PlanType } from '../../src/plan/types';
import { planSource, type PhaseSpec } from '../helpers/repo';

const PROFILE_FIELDS: Record<PlanType, { sections: string[]; gates: string[]; research?: boolean }> = {
  feature: { sections: [], gates: [] },
  bugfix: { sections: ['Reprodução'], gates: [] },
  refactor: { sections: ['Comportamento preservado'], gates: [] },
  ui: { sections: ['Referências visuais'], gates: ['design', 'ux'], research: true },
  performance: { sections: ['Linha de base', 'Orçamento'], gates: ['performance'] },
  migracao: { sections: ['Plano de volta'], gates: ['seguranca'] },
  investigacao: { sections: ['Pergunta'], gates: [] },
};

function fixture(type: PlanType): string {
  const profile = PROFILE_FIELDS[type];
  const phases: PhaseSpec[] = [{ id: 'f1', gates: profile.gates }];
  if (type === 'performance') phases[0]!.verify = ['npm run benchmark'];
  if (type === 'migracao') phases[0]!.title = 'Cria e verifica o backup';
  const sections = profile.sections.map((heading) => `## ${heading}\n\nDetalhe do plano.\n\n`).join('');
  const source = planSource('demo', phases)
    .replace('phases:', `type: ${type}\nphases:`)
    .replace('## Fora do escopo', `${sections}## Fora do escopo`);
  return type === 'bugfix'
    ? source.replace('### Validação visual', '#### Testes\n\n- Caso de regressão.\n\n### Validação visual')
    : source;
}

describe('tipos de plano', () => {
  it.each(PLAN_TYPES)('lê o perfil %s do plugin e aceita uma instância válida', (type) => {
    const { sections, gates, research } = PROFILE_FIELDS[type];
    expect(readPlanProfile(type)).toMatchObject({ sections, gates, research: research ?? false, roles: expect.any(Array) });
    expect(lintPlanSource(fixture(type))).toEqual([]);
  });

  it.each(PLAN_TYPES.flatMap((type) => PROFILE_FIELDS[type].sections.map((section) => [type, section] as const)))(
    '%s exige ## %s', (type, section) => {
      const source = fixture(type).replace(`## ${section}\n`, `### ${section}\n`);
      expect(lintPlanSource(source)).toEqual([
        { line: 4, code: 'type-section-missing', severity: 'erro', message: expect.stringContaining(`## ${section}`) },
      ]);
    },
  );

  it('feature continua exigindo o Contexto do formato atual', () => {
    expect(lintPlanSource(fixture('feature').replace('## Contexto', '### Contexto'))).toMatchObject([
      { code: 'section-missing', severity: 'erro' },
    ]);
  });

  it('bugfix exige #### Testes em pelo menos uma fase do plano', () => {
    const source = fixture('bugfix').replace('#### Testes', '#### Dados');
    expect(lintPlanSource(source)).toMatchObject([
      { code: 'type-section-missing', severity: 'erro', message: expect.stringContaining('#### Testes') },
    ]);
  });

  it('refactor avisa quando uma fase tem Interface', () => {
    const source = fixture('refactor').replace('### Validação visual', '#### Interface\n\n### Validação visual');
    expect(lintPlanSource(source)).toMatchObject([{ code: 'refactor-interface', severity: 'aviso' }]);
  });

  it('type ausente equivale a feature', () => {
    expect(planType(undefined)).toBe('feature');
    expect(lintPlanSource(fixture('feature').replace('type: feature\n', ''))).toEqual([]);
  });

  it.each([['bug', 'bugfix'], ['migração', 'migracao'], ['PERFORMNCE', 'performance']])(
    'sugere o tipo mais próximo de %s', (value, closest) => {
      const source = fixture('feature').replace('type: feature', `type: ${value}`);
      expect(lintPlanSource(source)).toEqual([
        { line: 4, code: 'type-invalid', severity: 'erro', message: expect.stringContaining(`use "${closest}"`) },
      ]);
    },
  );

  it.each(['[feature]', 'null', '42'])('rejeita type que não é texto (%s)', (value) => {
    const source = fixture('feature').replace('type: feature', `type: ${value}`);
    expect(lintPlanSource(source)).toMatchObject([{ line: 4, code: 'type-invalid', severity: 'erro' }]);
  });
});
