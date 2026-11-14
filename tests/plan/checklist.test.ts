import { describe, expect, it } from 'vitest';
import { checklistItems, humanChecks } from '../../src/plan/checklist';
import { parsePlan } from '../../src/plan/parse';
import { planSource } from '../helpers/repo';

describe('checklistItems', () => {
  it('separa (auto) e (humano); sem marcador vale humano; continuação segue o item', () => {
    const md = ['- (auto) Rodar `npm test`.', '- (humano) Abrir o painel', '  nos dois temas.', '* Conferir o log.', '', 'Texto solto.', '- (AUTO) curl.'].join('\n');
    expect(checklistItems(md)).toEqual([
      { owner: 'auto', text: 'Rodar `npm test`.' },
      { owner: 'humano', text: 'Abrir o painel\nnos dois temas.' },
      { owner: 'humano', text: 'Conferir o log.' },
      { owner: 'auto', text: 'curl.' },
    ]);
  });

  it('humanChecks conta os itens do humano da fase; 0 sem a seção ou sem a fase', () => {
    const source = planSource('demo', [{ id: 'f1' }, { id: 'f2' }]).replace('- Conferir a f1.', '- (auto) Teste.\n- (humano) Olhar.\n- Ler.');
    const plan = parsePlan(source);
    expect(humanChecks(plan, 'f1')).toBe(2);
    expect(humanChecks(plan, 'f2')).toBe(1);
    expect(humanChecks(plan, 'f9')).toBe(0);
  });
});
