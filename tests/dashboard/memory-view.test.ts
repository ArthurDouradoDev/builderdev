import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { memoryView } from '../../src/dashboard/memory-view';

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

it('ignora junctions para fora da raiz e preserva texto Markdown como dado', async () => {
  const base = mkdtempSync(join(tmpdir(), 'builderdev memory '));
  dirs.push(base);
  const root = join(base, 'projetos');
  const project = join(root, 'com espaço');
  const outside = join(base, 'privado');
  mkdirSync(join(project, '.git'), { recursive: true });
  mkdirSync(join(project, '.dev', 'plans'), { recursive: true });
  mkdirSync(join(project, '.dev', 'memory'), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'segredo.md'), 'não deve aparecer');
  writeFileSync(join(project, '.dev', 'memory', 'index.md'), '---\r\ntitle: "<img>"\r\n---\r\n# Olá');
  symlinkSync(outside, join(project, '.dev', 'memory', 'externo'), 'junction');
  symlinkSync(outside, join(project, '.dev', 'refs'), 'junction');
  const entries = await memoryView(root);
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ project: 'com espaço', kind: 'memory', name: 'index.md', content: '---\r\ntitle: "<img>"\r\n---\r\n# Olá' });
});
