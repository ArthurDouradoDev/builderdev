import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  defaultRootDir,
  defaultUserConfig,
  normalizeUserConfig,
  readUserConfig,
  resolveConfigDir,
  updateUserConfig,
  userConfigPath,
  writeUserConfig,
} from '../../src/user-config';

let base: string;
let configDir: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'builderdev-usercfg-'));
  configDir = join(base, 'config');
});

afterEach(() => {
  rmSync(base, { recursive: true, force: true });
});

describe('user-config', () => {
  it('resolveConfigDir respeita BUILDERDEV_CONFIG_DIR > configDir > ~/.builderdev', () => {
    const custom = join(base, 'override');
    expect(resolveConfigDir(configDir, { BUILDERDEV_CONFIG_DIR: custom })).toBe(resolve(custom));
    expect(resolveConfigDir(configDir, { BUILDERDEV_CONFIG_DIR: '   ' })).toBe(resolve(configDir));
    expect(resolveConfigDir(configDir, {})).toBe(resolve(configDir));
    expect(resolveConfigDir(undefined, {})).toBe(join(homedir(), '.builderdev'));
    expect(userConfigPath(configDir, {})).toBe(join(resolve(configDir), 'config.json'));
  });

  it('readUserConfig devolve os padrões quando não há arquivo ou o JSON é inválido', () => {
    expect(readUserConfig(configDir, {})).toEqual(defaultUserConfig());
    expect(defaultRootDir()).toBe(join(homedir(), 'Desktop', 'Projetos'));

    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'config.json'), '{quebrado');
    expect(readUserConfig(configDir, {})).toEqual(defaultUserConfig());

    writeFileSync(join(configDir, 'config.json'), '[]');
    expect(readUserConfig(configDir, {})).toEqual(defaultUserConfig());
  });

  it('normalizeUserConfig aplica fallback seguro por campo quando há valores inválidos', () => {
    const clean = normalizeUserConfig({
      rootDir: '   ',
      onboardingDone: 'sim',
      theme: 'roxo',
      railCollapsed: 1,
      wipLimit: { foco: 0, ativo: 4 },
      editor: 'vim',
      terminal: 'bash',
      openAtLogin: 'nao',
    });

    expect(clean).toEqual({
      ...defaultUserConfig(),
      wipLimit: { foco: 2, ativo: 4 },
    });

    expect(normalizeUserConfig({ wipLimit: { foco: 1.5, ativo: -3 } }).wipLimit).toEqual({ foco: 2, ativo: 3 });
  });

  it('writeUserConfig e updateUserConfig gravam atomicamente com suporte a BOM e mescla parcial', () => {
    const rootA = join(base, 'projetos A');
    mkdirSync(rootA, { recursive: true });

    const written = writeUserConfig(
      {
        ...defaultUserConfig(),
        rootDir: rootA,
        theme: 'dark',
        wipLimit: { foco: 3, ativo: 5 },
      },
      configDir,
      {},
    );

    expect(written.rootDir).toBe(rootA);
    expect(written.theme).toBe('dark');
    expect(written.wipLimit).toEqual({ foco: 3, ativo: 5 });
    expect(existsSync(join(configDir, 'config.json'))).toBe(true);
    expect(readdirSync(configDir)).toEqual(['config.json']);

    // Simula BOM gravado por outro editor no Windows.
    const raw = readFileSync(join(configDir, 'config.json'), 'utf8');
    writeFileSync(join(configDir, 'config.json'), `\uFEFF${raw}`, 'utf8');

    const updated = updateUserConfig({ onboardingDone: true, wipLimit: { foco: 1 } }, configDir, {});
    expect(updated.rootDir).toBe(rootA);
    expect(updated.onboardingDone).toBe(true);
    expect(updated.theme).toBe('dark');
    expect(updated.wipLimit).toEqual({ foco: 1, ativo: 5 });
    expect(readUserConfig(configDir, {})).toEqual(updated);
  });
});
