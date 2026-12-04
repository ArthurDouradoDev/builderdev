import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { agentsView } from '../../src/dashboard/agents-view';
import { projectSlug } from '../../src/stats/transcripts';

it('separa saída ausente, zero real e preço desconhecido, assumindo zero para cache omitido', async () => {
  const root = mkdtempSync(join(tmpdir(), 'builderdev-agent-cost-'));
  const project = join(root, 'projetos', 'p'), claude = join(root, 'claude');
  const dir = join(claude, 'projects', projectSlug(project)); mkdirSync(project, { recursive: true }); mkdirSync(dir, { recursive: true });
  const write = (id: string, model: string, usage: object) => writeFileSync(join(dir, `${id}.jsonl`), JSON.stringify({ type: 'assistant', timestamp: '2026-01-01T12:00:00Z', message: { id, model, usage } }));
  write('legado', 'claude-sonnet-4-5', { input_tokens: 10 });
  write('zero', 'claude-sonnet-4-5', { input_tokens: 10, output_tokens: 0 });
  write('novo', 'modelo-novo', { input_tokens: 10, output_tokens: 0 });
  write('cache1h', 'claude-sonnet-4-5', { input_tokens: 10, output_tokens: 0, cache_creation_input_tokens: 100, cache_creation: { ephemeral_1h_input_tokens: 100 } });
  try {
    const { sessions, note } = await agentsView(join(root, 'projetos'), { CLAUDE_CONFIG_DIR: claude }, {});
    expect(sessions.find(s => s.id === 'legado')?.costs['claude-sonnet-4-5']).toBeNull();
    expect(sessions.find(s => s.id === 'zero')?.costs['claude-sonnet-4-5']).toBeCloseTo(0.00003);
    expect(sessions.find(s => s.id === 'novo')?.costs['modelo-novo']).toBeNull();
    expect(sessions.find(s => s.id === 'cache1h')?.costs['claude-sonnet-4-5']).toBeNull();
    expect(note).toContain('cache ausentes são presumidos zero');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
