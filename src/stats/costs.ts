import type { TokenUsage } from './transcripts';

/** US dollars per million tokens, Claude API standard rates, retrieved 2026-12-04.
 * https://platform.claude.com/docs/en/about-claude/pricing
 * Cache creation assumes the five-minute duration; Batch, contracts and other
 * pricing modifiers are not reflected in transcripts and are not included. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreation: number;
}

export const DEFAULT_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-opus-4-6': { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 },
  'claude-opus-4-5': { input: 5, output: 25, cacheRead: 0.5, cacheCreation: 6.25 },
  'claude-opus-4-1': { input: 15, output: 75, cacheRead: 1.5, cacheCreation: 18.75 },
  'claude-opus-4': { input: 15, output: 75, cacheRead: 1.5, cacheCreation: 18.75 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  'claude-sonnet-4-5': { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  'claude-sonnet-4': { input: 3, output: 15, cacheRead: 0.3, cacheCreation: 3.75 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1, cacheCreation: 1.25 },
};

/** Unknown models have no estimate; an explicitly configured zero remains zero. */
export function estimateCost(model: string, usage: TokenUsage, prices: Readonly<Record<string, ModelPrice>> = DEFAULT_PRICES): number | null {
  const undated = model.replace(/-\d{8}$/, '');
  const price = Object.hasOwn(prices, model) ? prices[model] : Object.hasOwn(prices, undated) ? prices[undated] : undefined;
  if (!price) return null;
  return (usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheCreation * price.cacheCreation) / 1_000_000;
}
