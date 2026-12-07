import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listBuilderdevProjects } from './scan';
import { entryFields, parseEntry } from '../memory/schema';

export type MemoryKind = 'memory' | 'errors' | 'refs';
export interface MemoryEntry {
  project: string;
  kind: MemoryKind;
  name: string;
  content: string;
  size: number;
  title?: string;
  summary?: string;
  tags?: string[];
  date?: string;
  body?: string;
}

/** Apenas Markdown em diretórios reais do projeto; links simbólicos nunca são seguidos. */
export async function memoryView(root: string): Promise<MemoryEntry[]> {
  const projects = await listBuilderdevProjects(root);
  const perProject = await Promise.all(
    projects.map(async (project): Promise<MemoryEntry[]> => {
      const entries: MemoryEntry[] = [];
      const dev = join(project.path, '.dev');
      try { if (!(await lstat(dev)).isDirectory()) return entries; } catch { return entries; }
      await Promise.all(
        (['memory', 'errors', 'refs'] as const).map(async (kind) => {
          const dir = join(dev, kind);
          async function visit(path: string, prefix: string): Promise<void> {
            let names;
            try {
              if (!(await lstat(path)).isDirectory()) return;
              names = await readdir(path, { withFileTypes: true });
            } catch { return; }
            await Promise.all(
              names.map(async (item) => {
                if (item.isSymbolicLink()) return;
                const name = prefix ? `${prefix}/${item.name}` : item.name;
                const file = join(path, item.name);
                if (item.isDirectory()) {
                  await visit(file, name);
                } else if (item.isFile() && /\.md$/i.test(item.name)) {
                  try {
                    const info = await lstat(file);
                    if (!info.isFile()) return;
                    const content = await readFile(file, 'utf8');
                    let metadata: Pick<MemoryEntry, 'title' | 'summary' | 'tags' | 'date' | 'body'> = {};
                    try {
                      const parsed = parseEntry(content, name);
                      const fields = entryFields(parsed);
                      const date = parsed.frontmatter.updated ?? parsed.frontmatter.created;
                      metadata = { title: parsed.title, summary: fields.summary, tags: fields.tags, date: typeof date === 'string' ? date : '', body: parsed.lines.slice(parsed.bodyStartLine - 1).join('\n') };
                    } catch { /* Índices e arquivos sem frontmatter continuam legíveis. */ }
                    entries.push({ project: project.name, kind, name, content, size: info.size, ...metadata });
                  } catch { /* Arquivo removido durante a leitura. */ }
                }
              }),
            );
          }
          await visit(dir, '');
        }),
      );
      return entries;
    }),
  );
  return perProject.flat();
}
