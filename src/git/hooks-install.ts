import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { git } from './log';

/** Git hooks que o builderdev instala para preparar, validar e registrar a entrega. */
export const HOOK_NAMES = ['prepare-commit-msg', 'post-commit', 'commit-msg'] as const;
export type HookName = (typeof HOOK_NAMES)[number];

export const HOOK_NAME: HookName = 'prepare-commit-msg';
const BEGIN = '# builderdev:inicio';
const END = '# builderdev:fim';
const SHEBANG = '#!/bin/sh';

/** Comando que cada hook chama. */
/** Só uma auditoria ausente deve barrar o commit pelo bloco do builderdev. */
export const MISSING_AUDIT_EXIT = 3;
const HOOK_COMMANDS: Record<HookName, string[]> = {
  'prepare-commit-msg': ['  builderdev commit-msg "$1" "$2" || true'],
  'post-commit': ['  builderdev post-commit || true'],
  'commit-msg': [
    '  builderdev validate-commit "$1" || {',
    `    if [ "$?" -eq ${MISSING_AUDIT_EXIT} ]; then exit 1; fi`,
    '  }',
  ],
};

/**
 * Bloco instalado no hook. Só age se `builderdev` estiver no PATH. Preserva o código de saída
 * do hook anterior e recusa uma entrega quando faltam resultados dos portões.
 */
export function hookBlock(name: HookName): string {
  return [
    `${BEGIN} · gerado por "builderdev hooks install"; remova com "builderdev hooks uninstall"`,
    'builderdev_status=$?',
    'if command -v builderdev >/dev/null 2>&1; then',
    ...HOOK_COMMANDS[name],
    'fi',
    '(exit "$builderdev_status")',
    END,
  ].join('\n');
}

/** Bloco do `prepare-commit-msg`. */
export const HOOK_BLOCK = hookBlock('prepare-commit-msg');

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
export function installHook(cwd: string, name: HookName = HOOK_NAME): HookResult {
  const dir = hooksDir(cwd);
  const file = join(dir, name);
  const block = hookBlock(name);
  const path = display(cwd, file);

  if (!existsSync(file)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, `${SHEBANG}\n${block}\n`);
    chmodSync(file, 0o755);
    return { action: 'criado', path };
  }

  const current = readFileSync(file, 'utf8');
  const found = findBlock(current);
  if (found) {
    const updated = `${current.slice(0, found.start)}${block}${current.slice(found.end)}`;
    if (updated === current) return { action: 'inalterado', path };
    writeFileSync(file, updated);
    return { action: 'atualizado', path };
  }

  const backup = `${file}.bak`;
  copyFileSync(file, backup);
  const separator = current.endsWith('\n') ? '\n' : '\n\n';
  writeFileSync(file, `${current}${separator}${block}\n`);
  return { action: 'acrescentado', path, backup: display(cwd, backup) };
}

/** Instala todos os hooks de `HOOK_NAMES`, na ordem. */
export function installHooks(cwd: string): Array<HookResult & { name: HookName }> {
  return HOOK_NAMES.map((name) => ({ name, ...installHook(cwd, name) }));
}

/** O hook existe e tem o bloco do builderdev. Lança fora de um repositório git. */
export function isHookInstalled(cwd: string, name: HookName = HOOK_NAME): boolean {
  const file = join(hooksDir(cwd), name);
  return existsSync(file) && findBlock(readFileSync(file, 'utf8')) !== null;
}

/** Bloco do builderdev no hook: igual ao `hookBlock(name)`, diferente dele ou ausente. Lança fora de um repositório git. */
export function hookStatus(cwd: string, name: HookName = HOOK_NAME): 'atual' | 'desatualizado' | 'ausente' {
  const file = join(hooksDir(cwd), name);
  if (!existsSync(file)) return 'ausente';
  const text = readFileSync(file, 'utf8');
  const block = findBlock(text);
  if (!block) return 'ausente';
  return text.slice(block.start, block.end).replace(/\r\n/g, '\n') === hookBlock(name) ? 'atual' : 'desatualizado';
}

/**
 * Remove só o bloco do builderdev. Se o hook era só o bloco, apaga o arquivo; se sobra exatamente
 * o hook alheio guardado no `.bak`, restaura-o byte a byte e apaga a cópia.
 */
export function uninstallHook(cwd: string, name: HookName = HOOK_NAME): HookResult {
  const file = join(hooksDir(cwd), name);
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

/** Remove o bloco de todos os hooks de `HOOK_NAMES`, na ordem. */
export function uninstallHooks(cwd: string): Array<HookResult & { name: HookName }> {
  return HOOK_NAMES.map((name) => ({ name, ...uninstallHook(cwd, name) }));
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
