import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { memoryView } from '../../src/dashboard/memory-view';

it('restringe memória aos diretórios previstos e ignora junctions com marcador falso', async () => {
  const base = mkdtempSync(join(tmpdir(), 'bd-memory-boundary-'));
  try {
    const root = join(base, 'root');
    const p = join(root, 'project');
    const outside = join(base, 'outside');
    for (const path of [join(p, '.git'), join(p, '.dev', 'plans'), join(p, '.dev', 'memory'), join(p, '.dev', 'errors'), outside]) mkdirSync(path, { recursive: true });
    writeFileSync(join(p, '.dev', 'memory', 'index.md'), '# permitido');
    writeFileSync(join(p, '.mcp.json'), 'MARCADOR_FALSO_NAO_EXIBIR');
    writeFileSync(join(p, '.dev', 'settings.md'), 'MARCADOR_FALSO_NAO_EXIBIR');
    writeFileSync(join(outside, 'outside.md'), 'MARCADOR_FALSO_NAO_EXIBIR');
    symlinkSync(outside, join(p, '.dev', 'memory', 'junction'), 'junction');
    symlinkSync(outside, join(p, '.dev', 'refs'), 'junction');
    const entries = await memoryView(root);
    expect(entries.map(e => e.name)).toEqual(['index.md']);
    expect(JSON.stringify(entries)).not.toContain('MARCADOR_FALSO_NAO_EXIBIR');
  } finally { rmSync(base, { recursive: true, force: true }); }
});
