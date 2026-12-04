import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listBuilderdevProjects } from './scan';

export type MemoryKind = 'memory' | 'errors' | 'refs';
export interface MemoryEntry {
  project: string;
  kind: MemoryKind;
  name: string;
  content: string;
  size: number;
}

/** Apenas Markdown em diretórios reais do projeto; links simbólicos nunca são seguidos. */
export async function memoryView(root: string): Promise<MemoryEntry[]> {
  const projects = await listBuilderdevProjects(root);
  const entries: MemoryEntry[] = [];
  for (const project of projects) {
    const dev = join(project.path, '.dev');
    try { if (!(await lstat(dev)).isDirectory()) continue; } catch { continue; }
    for (const kind of ['memory', 'errors', 'refs'] as const) {
      const dir = join(dev, kind);
      async function visit(path: string, prefix: string): Promise<void> {
        let names;
        try {
          if (!(await lstat(path)).isDirectory()) return;
          names = await readdir(path, { withFileTypes: true });
        } catch { return; }
        for (const item of names) {
          if (item.isSymbolicLink()) continue;
          const name = prefix ? `${prefix}/${item.name}` : item.name;
          const file = join(path, item.name);
          if (item.isDirectory()) await visit(file, name);
          else if (item.isFile() && /\.md$/i.test(item.name)) {
            try {
              const info = await lstat(file);
              if (!info.isFile()) continue;
              entries.push({ project: project.name, kind, name, content: await readFile(file, 'utf8'), size: info.size });
            } catch { /* Arquivo removido durante a leitura. */ }
          }
        }
      }
      await visit(dir, '');
    }
  }
  return entries;
}
