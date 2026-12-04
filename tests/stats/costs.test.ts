import { describe, expect, it } from 'vitest';
import { estimateCost } from '../../src/stats/costs';

describe('estimativa de custo', () => {
  const usage = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheCreation: 1_000_000 };
  it('aplica os quatro preços por modelo e aceita sufixo de data', () => {
    expect(estimateCost('claude-sonnet-4-5-20250929', usage)).toBeCloseTo(22.05);
  });
  it('distingue preço indisponível de custo zero configurado', () => {
    expect(estimateCost('modelo-novo', usage)).toBeNull();
    expect(estimateCost('modelo-novo', usage, { 'modelo-novo': { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 } })).toBe(0);
  });
});
