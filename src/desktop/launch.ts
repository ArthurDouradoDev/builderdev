import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import type { EditorKind, TerminalKind } from '../user-config';

export interface LaunchSpec {
  command: string;
  args: string[];
  cwd?: string;
}

export interface LaunchOutcome {
  ok: boolean;
  error?: string;
}

/**
 * Valida que `targetPath` é uma string absoluta existente no disco, sem bytes nulos.
 * Impede caminhos relativos ou injeção antes de acionar Explorer/Editor/Terminal.
 */
export function validateTargetPath(targetPath: unknown): string {
  if (typeof targetPath !== 'string') throw new Error('caminho inválido: esperado texto');
  const trimmed = targetPath.trim();
  if (!trimmed || trimmed.includes('\0')) throw new Error('caminho inválido');
  if (!isAbsolute(trimmed) || (process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(trimmed))) throw new Error('caminho precisa ser absoluto');
  const resolved = resolve(trimmed);
  if (!existsSync(resolved)) throw new Error(`caminho não encontrado: ${resolved}`);
  return resolved;
}

function pathEntries(env: NodeJS.ProcessEnv): string[] {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  return (env[key] ?? '').split(delimiter).filter(Boolean);
}

function findInPath(names: string[], env: NodeJS.ProcessEnv): string | null {
  for (const dir of pathEntries(env)) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function findWindowsAppExe(
  candidates: string[],
  pathExeNames: string[],
  cmdLauncherName: string | null,
  guiExeName: string,
  env: NodeJS.ProcessEnv,
): string | null {
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  const direct = findInPath(pathExeNames, env);
  if (direct) return direct;
  if (cmdLauncherName) {
    const cmd = findInPath([cmdLauncherName], env);
    if (cmd) {
      // VS Code e Cursor colocam `bin/code.cmd` um nível abaixo de `Code.exe` / `Cursor.exe`.
      const gui = join(dirname(dirname(cmd)), guiExeName);
      if (existsSync(gui)) return gui;
    }
  }
  return null;
}

/** Resolve o executável `.exe` (sem `.cmd`/shell) do editor configurado. */
export function resolveEditorExecutable(
  editor: EditorKind,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (platform !== 'win32') return findInPath([editor], env);

  const localAppData = env.LOCALAPPDATA ?? '';
  const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
  const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';

  if (editor === 'code') {
    return findWindowsAppExe(
      [
        localAppData ? join(localAppData, 'Programs', 'Microsoft VS Code', 'Code.exe') : '',
        join(programFiles, 'Microsoft VS Code', 'Code.exe'),
        join(programFilesX86, 'Microsoft VS Code', 'Code.exe'),
      ],
      ['Code.exe', 'code.exe'],
      'code.cmd',
      'Code.exe',
      env,
    );
  }
  if (editor === 'cursor') {
    return findWindowsAppExe(
      [
        localAppData ? join(localAppData, 'Programs', 'cursor', 'Cursor.exe') : '',
        localAppData ? join(localAppData, 'Programs', 'Cursor', 'Cursor.exe') : '',
        join(programFiles, 'Cursor', 'Cursor.exe'),
      ],
      ['Cursor.exe', 'cursor.exe'],
      'cursor.cmd',
      'Cursor.exe',
      env,
    );
  }
  return findWindowsAppExe(
    [
      localAppData ? join(localAppData, 'Programs', 'Zed', 'Zed.exe') : '',
      localAppData ? join(localAppData, 'Zed', 'Zed.exe') : '',
      join(programFiles, 'Zed', 'Zed.exe'),
    ],
    ['Zed.exe', 'zed.exe'],
    null,
    'Zed.exe',
    env,
  );
}

/** Monta o comando para abrir o Explorer na pasta ou selecionando o arquivo. */
export function buildExplorerSpec(targetPath: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): LaunchSpec | null {
  const resolved = validateTargetPath(targetPath);
  if (platform !== 'win32') return null;
  const explorer = join(env.SystemRoot ?? 'C:\\Windows', 'explorer.exe');
  const command = existsSync(explorer) ? explorer : 'explorer.exe';
  const isDir = statSync(resolved).isDirectory();
  return { command, args: isDir ? [resolved] : [`/select,${resolved}`] };
}

/** Monta o comando para abrir o editor configurado no arquivo ou pasta. */
export function buildEditorSpec(
  targetPath: string,
  editor: EditorKind,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): LaunchSpec {
  const resolved = validateTargetPath(targetPath);
  const exe = resolveEditorExecutable(editor, env, platform);
  if (!exe) throw new Error(`editor "${editor}" não encontrado no sistema`);
  return { command: exe, args: [resolved] };
}

/** Monta o comando para abrir o terminal na pasta (ou pasta-pai, se `targetPath` for arquivo). */
export function buildTerminalSpec(
  targetPath: string,
  terminal: TerminalKind,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): LaunchSpec {
  const resolved = validateTargetPath(targetPath);
  const folder = statSync(resolved).isDirectory() ? resolved : dirname(resolved);

  if (platform !== 'win32') {
    const bin = findInPath(platform === 'darwin' ? ['open'] : ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm'], env);
    if (!bin) throw new Error('nenhum terminal encontrado no sistema');
    return platform === 'darwin' ? { command: bin, args: ['-a', 'Terminal', folder] } : { command: bin, args: [], cwd: folder };
  }

  if (terminal === 'wt') {
    const localAppData = env.LOCALAPPDATA ?? '';
    const wtCandidate = localAppData ? join(localAppData, 'Microsoft', 'WindowsApps', 'wt.exe') : '';
    const wt = (wtCandidate && existsSync(wtCandidate) ? wtCandidate : null) ?? findInPath(['wt.exe'], env);
    if (wt) return { command: wt, args: ['-d', folder], cwd: folder };
  }

  const psCandidate = join(env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const ps = (existsSync(psCandidate) ? psCandidate : null) ?? findInPath(['powershell.exe', 'pwsh.exe'], env);
  if (!ps) throw new Error('PowerShell não encontrado no sistema');
  return { command: ps, args: ['-NoExit'], cwd: folder };
}

/** Dispara o processo filho sem shell (`shell: false`), tratando falhas de spawn de forma segura. */
export function spawnDetached(spec: LaunchSpec): Promise<LaunchOutcome> {
  return new Promise((resolveOutcome) => {
    try {
      const child = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        shell: false,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      let settled = false;
      const finish = (outcome: LaunchOutcome) => {
        if (settled) return;
        settled = true;
        resolveOutcome(outcome);
      };
      child.once('spawn', () => {
        child.unref();
        finish({ ok: true });
      });
      child.once('error', (err) => {
        finish({ ok: false, error: err.message });
      });
    } catch (err) {
      resolveOutcome({ ok: false, error: (err as Error).message });
    }
  });
}
