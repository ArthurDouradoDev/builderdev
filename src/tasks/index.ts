import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  TASKS_DIR,
  TASK_INDEX_FILE,
  loadTasks,
  sortTasks,
  type SkippedTask,
  type Task,
} from './schema';

export const TASKS_INDEX_HEADER = '<!-- GERADO por builderdev; não editar -->';

export interface TaskReindexResult {
  path: string;
  entries: number;
  open: number;
  lines: number;
  changed: boolean;
  skipped: SkippedTask[];
}

function cleanOneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Formata `.dev/tasks/index.md` de modo determinístico com 1 linha por tarefa aberta. */
export function formatTasksIndex(tasks: readonly Task[]): string {
  const sorted = sortTasks(tasks);
  const open = sorted.filter((t) => t.status !== 'concluida' && t.status !== 'descartada');
  const doneCount = sorted.filter((t) => t.status === 'concluida').length;
  const discardedCount = sorted.filter((t) => t.status === 'descartada').length;

  const stats: string[] = [`${open.length} ${open.length === 1 ? 'aberta' : 'abertas'}`];
  if (doneCount > 0) stats.push(`${doneCount} ${doneCount === 1 ? 'concluída' : 'concluídas'}`);
  if (discardedCount > 0) stats.push(`${discardedCount} ${discardedCount === 1 ? 'descartada' : 'descartadas'}`);

  const lines = open.map((t) => {
    const meta = [
      t.status,
      t.owner,
      `u:${t.urgency} i:${t.importance}`,
      ...(t.module ? [cleanOneLine(t.module)] : []),
      ...(t.plan ? [`plano:${t.plan}`] : []),
    ].join(' · ');
    return `- [${t.id}](${t.id}.md) · ${meta} - ${cleanOneLine(t.title)}`;
  });

  return [TASKS_INDEX_HEADER, `# Tarefas · ${stats.join(' · ')}`, '', ...lines, ''].join('\n');
}

/** Regenera `.dev/tasks/index.md` se a pasta `.dev/tasks/` existir; só grava se o conteúdo mudou. */
export function reindexTasks(root: string): TaskReindexResult | null {
  const dir = join(root, TASKS_DIR);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return null;

  const { tasks, skipped } = loadTasks(root);
  const content = formatTasksIndex(tasks);
  const file = join(dir, TASK_INDEX_FILE);
  const changed = !existsSync(file) || readFileSync(file, 'utf8') !== content;
  if (changed) writeFileSync(file, content, 'utf8');

  const lines = content.endsWith('\n') ? content.split('\n').length - 1 : content.split('\n').length;
  const open = tasks.filter((t) => t.status !== 'concluida' && t.status !== 'descartada').length;
  return {
    path: `${TASKS_DIR}/${TASK_INDEX_FILE}`,
    entries: tasks.length,
    open,
    lines,
    changed,
    skipped,
  };
}
