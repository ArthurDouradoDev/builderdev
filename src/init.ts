import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYNC_FILE, currentPlugin, recordInitial } from './sync';

export const DEV_DIRS = ['.dev', '.dev/plans', '.dev/tasks', '.dev/memory', '.dev/errors', '.dev/refs', '.dev/templates', '.dev/.local'];
/** Estado local e índices gerados pelo `builderdev reindex`: nunca vão para o git. */
export const IGNORED = ['.dev/.local/', '.dev/memory/index.md', '.dev/errors/index.md', '.dev/refs/index.md', '.dev/tasks/index.md'];

/** Pasta `templates/` do plugin. Vale para `src/init.ts`, `dist/cli.js` e `dist/desktop/main.cjs`. */
export function pluginTemplatesDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const rel of ['../templates', '../../templates']) {
    const candidate = resolve(here, rel);
    if (existsSync(join(candidate, 'plan.md'))) return candidate;
  }
  return resolve(here, '..', 'templates');
}

/**
 * Cria a estrutura `.dev/` em `root`. Idempotente: não sobrescreve nada que já exista
 * e não toca no CLAUDE.md. Garante no `.gitignore` as regras de `IGNORED` e cria o `.dev/builderdev.json`.
 * Devolve uma linha por mudança feita.
 */
export function init(root: string, templatesDir = pluginTemplatesDir()): string[] {
  const actions: string[] = [];

  for (const dir of DEV_DIRS) {
    const path = join(root, dir);
    if (!existsSync(path)) {
      mkdirSync(path, { recursive: true });
      actions.push(`criado      ${dir}/`);
    }
  }

  const template = join(root, '.dev/templates/plan.md');
  if (!existsSync(template)) {
    copyFileSync(join(templatesDir, 'plan.md'), template, constants.COPYFILE_EXCL);
    actions.push('criado      .dev/templates/plan.md');
  }

  const ignored = ensureIgnored(root);
  if (ignored) actions.push(ignored);

  if (recordInitial(root, currentPlugin(templatesDir))) actions.push(`criado      ${SYNC_FILE}`);

  return actions;
}

/** Regras de `IGNORED` que o `.gitignore` de `root` ainda não cobre. */
export function missingIgnoreRules(root: string): string[] {
  const gitignore = join(root, '.gitignore');
  const current = existsSync(gitignore) ? readFileSync(gitignore, 'utf8') : '';
  const existing = new Set(current.split(/\r?\n/).map((l) => l.trim().replace(/^\//, '').replace(/\/$/, '')));
  return IGNORED.filter((rule) => !existing.has(rule.replace(/\/$/, '')));
}

/** Acrescenta ao `.gitignore` as regras que faltam, no fim de linha do arquivo. Devolve a linha da ação, ou `null` se nada faltava. */
export function ensureIgnored(root: string): string | null {
  const missing = missingIgnoreRules(root);
  if (!missing.length) return null;
  const gitignore = join(root, '.gitignore');
  const current = existsSync(gitignore) ? readFileSync(gitignore, 'utf8') : null;
  const eol = current?.includes('\r\n') ? '\r\n' : '\n';
  const prefix = current && !current.endsWith('\n') ? eol : '';
  writeFileSync(gitignore, `${current ?? ''}${prefix}${missing.map((rule) => `${rule}${eol}`).join('')}`);
  return `${current === null ? 'criado    ' : 'atualizado'}  .gitignore (${missing.join(', ')})`;
}
