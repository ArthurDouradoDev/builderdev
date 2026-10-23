import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { git } from './log';

export const HOOK_NAME = 'prepare-commit-msg';
const BEGIN = '# builderdev:inicio';
const END = '# builderdev:fim';
const SHEBANG = '#!/bin/sh';

/**
 * Bloco instalado no hook. Só age se `builderdev` estiver no PATH e nunca bloqueia o commit:
 * ignora a falha do builderdev e devolve o código de saída do que veio antes no arquivo.
 */
export const HOOK_BLOCK = [
  `${BEGIN} · gerado por "builderdev hooks install"; remova com "builderdev hooks uninstall"`,
  'builderdev_status=$?',
  'if command -v builderdev >/dev/null 2>&1; then',
  '  builderdev commit-msg "$1" "$2" || true',
  'fi',
  '(exit "$builderdev_status")',
  END,
].join('\n');

/** Pasta de hooks efetiva do repositório (respeita `core.hooksPath`). O git devolve o caminho relativo a `cwd`. */
export function hooksDir(cwd: string): string {
  return resolve(cwd, git(['rev-parse', '--git-path', 'hooks'], cwd).trim());
}

export interface HookResult {
  action: 'criado' | 'atualizado' | 'inalterado' | 'acrescentado' | 'removido' | 'restaurado' | 'bloco removido' | 'ausente';
  /** Caminho do hook relativo a `cwd`, com `/`. */
  path: string;
  /** Cópia do hook alheio feita antes de acrescentar o bloco. */
  backup?: string;
}

/**
 * Hook ausente: cria. Hook com o bloco do builderdev: atualiza o bloco. Hook de outra ferramenta:
 * salva `<hook>.bak` e acrescenta o bloco no final.
 */
export function installHook(cwd: string): HookResult {
  const dir = hooksDir(cwd);
  const file = join(dir, HOOK_NAME);
  const path = display(cwd, file);

  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${SHEBANG}\n${HOOK_BLOCK}\n`);
    chmodSync(file, 0o755);
    return { action: 'criado', path };
  }

  const current = readFileSync(file, 'utf8');
  const block = findBlock(current);
  if (block) {
    const updated = `${current.slice(0, block.start)}${HOOK_BLOCK}${current.slice(block.end)}`;
    if (updated === current) return { action: 'inalterado', path };
    writeFileSync(file, updated);
    return { action: 'atualizado', path };
  }

  const backup = `${file}.bak`;
  copyFileSync(file, backup);
  const separator = current.endsWith('\n') ? '\n' : '\n\n';
  writeFileSync(file, `${current}${separator}${HOOK_BLOCK}\n`);
  return { action: 'acrescentado', path, backup: display(cwd, backup) };
}

/** O `prepare-commit-msg` existe e tem o bloco do builderdev. Lança fora de um repositório git. */
export function isHookInstalled(cwd: string): boolean {
  const file = join(hooksDir(cwd), HOOK_NAME);
  return existsSync(file) && findBlock(readFileSync(file, 'utf8')) !== null;
}

/** Bloco do builderdev no `prepare-commit-msg`: igual ao `HOOK_BLOCK`, diferente dele ou ausente. Lança fora de um repositório git. */
export function hookStatus(cwd: string): 'atual' | 'desatualizado' | 'ausente' {
  const file = join(hooksDir(cwd), HOOK_NAME);
  if (!existsSync(file)) return 'ausente';
  const text = readFileSync(file, 'utf8');
  const block = findBlock(text);
  if (!block) return 'ausente';
  return text.slice(block.start, block.end).replace(/\r\n/g, '\n') === HOOK_BLOCK ? 'atual' : 'desatualizado';
}

/**
 * Remove só o bloco do builderdev. Se o hook era só o bloco, apaga o arquivo; se sobra exatamente
 * o hook alheio guardado no `.bak`, restaura-o byte a byte e apaga a cópia.
 */
export function uninstallHook(cwd: string): HookResult {
  const file = join(hooksDir(cwd), HOOK_NAME);
  const path = display(cwd, file);
  if (!existsSync(file)) return { action: 'ausente', path };

  const current = readFileSync(file, 'utf8');
  const block = findBlock(current);
  if (!block) return { action: 'ausente', path };

  let before = current.slice(0, block.start);
  // Linha em branco que o install põe entre o hook alheio e o bloco.
  if (before.endsWith('\n\n')) before = before.slice(0, -1);
  const after = current.slice(block.end).replace(/^\r?\n/, '');
  const rest = before + after;

  const backup = `${file}.bak`;
  if (existsSync(backup)) {
    const original = readFileSync(backup, 'utf8');
    if (rest === original || rest === `${original}\n`) {
      writeFileSync(file, original);
      rmSync(backup);
      return { action: 'restaurado', path };
    }
  }
  if (rest.trim() === '' || rest.trim() === SHEBANG) {
    rmSync(file);
    return { action: 'removido', path };
  }
  writeFileSync(file, rest);
  return { action: 'bloco removido', path };
}

/** Intervalo do bloco no texto: do início da linha `# builderdev:inicio` até o fim da linha `# builderdev:fim`. */
function findBlock(text: string): { start: number; end: number } | null {
  const begin = new RegExp(`^${BEGIN}.*$`, 'm').exec(text);
  if (!begin) return null;
  const endMatch = new RegExp(`^${END}[ \\t]*\\r?$`, 'm').exec(text.slice(begin.index));
  // Sem a linha de fim, o bloco vai até o final do arquivo.
  const end = endMatch ? begin.index + endMatch.index + endMatch[0].replace(/\r$/, '').length : text.replace(/\s+$/, '').length;
  return { start: begin.index, end };
}

function display(cwd: string, file: string): string {
  return relative(cwd, file).split(sep).join('/');
}
