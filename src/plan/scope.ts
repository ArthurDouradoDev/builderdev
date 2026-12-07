// Quais arquivos alterados ficam fora dos `files` de uma fase. `outOfScope` é pura; `changedFiles` lê o git.
import { git, gitAsync } from '../git/log';

/** Pastas que o plano nunca declara em `files` (o próprio `.dev/` e a saída do build): nunca contam como fora do escopo. */
const IGNORED_DIRS = ['.dev/', 'dist/'];

/** `/` como separador e sem o `./` do início. */
const normalize = (path: string) => path.trim().replace(/\\/g, '/').replace(/^\.\//, '');

/**
 * Caminhos de `changed` que não batem com nenhum item de `files`. Um item terminado em `/` cobre a pasta inteira; os
 * outros, só o caminho exato. A comparação usa `/` e, no Windows, não diferencia maiúsculas (`ignoreCase`).
 * Sem `files`, não há escopo declarado e nada fica de fora.
 */
export function outOfScope(files: string[], changed: string[], { ignoreCase = process.platform === 'win32' } = {}): string[] {
  const fold = (path: string) => (ignoreCase ? normalize(path).toLowerCase() : normalize(path));
  const items = files.map(fold).filter(Boolean);
  if (!items.length) return [];
  const folders = items.filter((item) => item.endsWith('/'));
  const exact = new Set(items.filter((item) => !item.endsWith('/')));

  const out = new Set<string>();
  for (const path of changed) {
    const key = fold(path);
    if (!key || IGNORED_DIRS.some((dir) => key.startsWith(dir))) continue;
    if (exact.has(key) || folders.some((dir) => key.startsWith(dir))) continue;
    out.add(normalize(path));
  }
  return [...out];
}

/**
 * Caminhos com mudança sem commit (modificados, novos, removidos, renomeados), sem repetir, relativos à raiz do
 * repositório e na ordem do git. Vazio fora de um repositório.
 */
export function changedFiles(cwd: string): string[] {
  let out: string;
  try {
    out = git(CHANGED_ARGS, cwd);
  } catch {
    return [];
  }
  return parseChanged(out);
}

/** Como `changedFiles`, sem bloquear. */
export async function changedFilesAsync(cwd: string): Promise<string[]> {
  return gitAsync(CHANGED_ARGS, cwd, { GIT_OPTIONAL_LOCKS: '0' }).then(parseChanged, () => []);
}

const CHANGED_ARGS = ['status', '--porcelain=v1', '-z', '--untracked-files=all'];

function parseChanged(out: string): string[] {
  const tokens = out.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i]!;
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    if (code === '!!') continue;
    paths.push(entry.slice(3));
    // Renomeado ou copiado: o caminho de origem vem no token seguinte.
    if (code.includes('R') || code.includes('C')) i++;
  }
  return [...new Set(paths)];
}
