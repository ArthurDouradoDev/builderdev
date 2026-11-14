import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const skill = readFileSync(fileURLToPath(new URL('../../skills/wrap/SKILL.md', import.meta.url)));
const text = skill.toString('utf8');

// Checagem estrutural; o comportamento do modelo é validado à mão (Validação visual da f4).
describe('skills/wrap/SKILL.md', () => {
  it('tem no máximo 8 KB', () => {
    expect(skill.byteLength).toBeLessThanOrEqual(8 * 1024);
  });

  it('pode ser disparada pela IA quando a fase é entregue ou a sessão encerra', () => {
    const frontmatter = parse(text.split(/^---$/m)[1]!) as Record<string, unknown>;
    expect(frontmatter).toMatchObject({ name: 'wrap' });
    expect(frontmatter).not.toHaveProperty('disable-model-invocation');
    expect(frontmatter.description).toContain('Use quando a fase foi entregue ou a sessão está encerrando');
  });

  it('traz o critério de durabilidade antes do limite de uma entrada', () => {
    const criterion = text.indexOf('alguém lendo o código final repetiria o erro ou refaria uma investigação grande?');
    const limit = text.indexOf('no máximo uma entrada por sessão');

    expect(criterion).toBeGreaterThan(0);
    expect(limit).toBeGreaterThan(criterion);
    expect(text.indexOf('nada a registrar')).toBeLessThan(limit);
  });

  it('"nada a registrar" não encerra o wrap: segue para a nota de retomada', () => {
    expect(text).toContain('vá direto ao passo 5');
    expect(text).not.toContain('termine aqui');
  });

  it('deixa a nota de retomada depois do registro da memória, só com fase ativa', () => {
    const memory = text.indexOf('## 4. Valide');
    const note = text.indexOf('## 5. Deixe a nota de retomada');
    const report = text.indexOf('## 6. Reporte');

    expect(memory).toBeGreaterThan(0);
    expect(note).toBeGreaterThan(memory);
    expect(report).toBeGreaterThan(note);
    const step = text.slice(note, report);
    expect(step).toContain('.dev/.local/state.json');
    expect(step).toContain('Sem esse arquivo, não há fase ativa: pule este passo.');
    expect(step).toContain('.dev/.local/notes/<plano>--<fase>.md');
    expect(step).toContain('no máximo 8 linhas');
    for (const label of ['Parou:', 'Próximo:', 'Trava:', 'Confiança: alta | média | baixa']) expect(step).toContain(label);
    expect(step).toContain('fora do git');
  });

  it('valida e reindexa pelo script', () => {
    expect(text).toContain('builderdev entry new');
    expect(text).toContain('builderdev lint');
    expect(text).toContain('builderdev reindex');
    expect(text).toContain('incremente `occurrences`');
  });
});
