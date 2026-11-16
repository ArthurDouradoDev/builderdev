import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HOOK_BLOCK, HOOK_NAMES, hookBlock, hookStatus, hooksDir, installHook, installHooks, uninstallHook, uninstallHooks } from '../../src/git/hooks-install';
import { buildCli, gitWithCli, runCli, type BuiltCli } from '../helpers/cli';
import { git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

let root: string;
let hook: string;

beforeEach(() => {
  root = makeRepo('builderdev-hooks-');
  hook = join(root, '.git/hooks/prepare-commit-msg');
});

afterEach(() => {
  removeRepo(root);
});

const FOREIGN = '#!/bin/sh\n# hook de outra ferramenta\necho "outra ferramenta" >&2\n';

describe('hooks install', { timeout: 30_000 }, () => {
  it('hook ausente: cria um arquivo executável com o bloco', () => {
    expect(installHook(root)).toEqual({ action: 'criado', path: '.git/hooks/prepare-commit-msg' });

    expect(readFileSync(hook, 'utf8')).toBe(`#!/bin/sh\n${HOOK_BLOCK}\n`);
    if (process.platform !== 'win32') expect(statSync(hook).mode & 0o111).toBe(0o111);
    expect(existsSync(`${hook}.bak`)).toBe(false);
  });

  it('hook com o marcador: atualiza só o bloco e não mexe no resto', () => {
    const old = HOOK_BLOCK.replace('commit-msg "$1" "$2"', 'commit-msg "$1"');
    writeFileSync(hook, `#!/bin/sh\necho antes\n\n${old}\necho depois\n`);

    expect(installHook(root).action).toBe('atualizado');
    expect(readFileSync(hook, 'utf8')).toBe(`#!/bin/sh\necho antes\n\n${HOOK_BLOCK}\necho depois\n`);
    expect(existsSync(`${hook}.bak`)).toBe(false);

    expect(installHook(root).action).toBe('inalterado');
  });

  it('hook de outra ferramenta: salva .bak e acrescenta o bloco no final', () => {
    writeFileSync(hook, FOREIGN);

    const result = installHook(root);

    expect(result).toEqual({
      action: 'acrescentado',
      path: '.git/hooks/prepare-commit-msg',
      backup: '.git/hooks/prepare-commit-msg.bak',
    });
    expect(readFileSync(`${hook}.bak`, 'utf8')).toBe(FOREIGN);
    expect(readFileSync(hook, 'utf8')).toBe(`${FOREIGN}\n${HOOK_BLOCK}\n`);
    expect(installHook(root).action).toBe('inalterado');
  });

  it('respeita core.hooksPath, também rodando de uma subpasta', () => {
    git(root, 'config', 'core.hooksPath', '.githooks');
    const sub = join(root, 'src/deep');
    mkdirSync(sub, { recursive: true });

    expect(hooksDir(sub)).toBe(join(root, '.githooks'));
    expect(installHook(sub)).toEqual({ action: 'criado', path: '../../.githooks/prepare-commit-msg' });
    expect(existsSync(join(root, '.githooks/prepare-commit-msg'))).toBe(true);
    expect(existsSync(hook)).toBe(false);

    expect(uninstallHook(root)).toEqual({ action: 'removido', path: '.githooks/prepare-commit-msg' });
    expect(existsSync(join(root, '.githooks/prepare-commit-msg'))).toBe(false);
  });

  it('fora de um repositório git, falha com mensagem clara', () => {
    const outside = mkdtempSync(join(tmpdir(), 'builderdev-nogit-'));
    try {
      expect(() => installHook(outside)).toThrow(/^git rev-parse: not a git repository/);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe('hooks uninstall', { timeout: 30_000 }, () => {
  it('hook criado pelo builderdev: apaga o arquivo', () => {
    installHook(root);

    expect(uninstallHook(root).action).toBe('removido');
    expect(existsSync(hook)).toBe(false);
    expect(uninstallHook(root).action).toBe('ausente');
  });

  it.each([
    ['com quebra de linha final', FOREIGN],
    ['sem quebra de linha final', FOREIGN.trimEnd()],
    ['com linhas em branco no final', `${FOREIGN}\n\n`],
  ])('hook alheio %s: volta byte a byte ao original e apaga o .bak', (_, original) => {
    writeFileSync(hook, original);
    installHook(root);

    expect(uninstallHook(root).action).toBe('restaurado');
    expect(readFileSync(hook, 'utf8')).toBe(original);
    expect(existsSync(`${hook}.bak`)).toBe(false);
  });

  it('hook alheio editado depois do install: remove só o bloco e mantém o .bak', () => {
    writeFileSync(hook, FOREIGN);
    installHook(root);
    writeFileSync(hook, readFileSync(hook, 'utf8').replace('echo "outra', 'echo "nova linha"\necho "outra'));

    expect(uninstallHook(root).action).toBe('bloco removido');
    expect(readFileSync(hook, 'utf8')).toBe(FOREIGN.replace('echo "outra', 'echo "nova linha"\necho "outra'));
    expect(readFileSync(`${hook}.bak`, 'utf8')).toBe(FOREIGN);
  });

  it('hook sem o bloco fica intacto', () => {
    writeFileSync(hook, FOREIGN);

    expect(uninstallHook(root).action).toBe('ausente');
    expect(readFileSync(hook, 'utf8')).toBe(FOREIGN);
  });
});

describe('hooks de entrega de fase', { timeout: 30_000 }, () => {
  const file = (name: string) => join(root, '.git/hooks', name);

  it('o bloco de cada hook chama o comando dele', () => {
    expect(HOOK_NAMES).toEqual(['prepare-commit-msg', 'post-commit', 'commit-msg']);
    expect(hookBlock('prepare-commit-msg')).toBe(HOOK_BLOCK);
    expect(hookBlock('prepare-commit-msg')).toContain('  builderdev commit-msg "$1" "$2" || true');
    expect(hookBlock('post-commit')).toContain('  builderdev post-commit || true');
    expect(hookBlock('commit-msg')).toContain('  builderdev validate-commit "$1"');
  });

  it('cria os hooks ausentes', () => {
    expect(installHooks(root)).toEqual([
      { name: 'prepare-commit-msg', action: 'criado', path: '.git/hooks/prepare-commit-msg' },
      { name: 'post-commit', action: 'criado', path: '.git/hooks/post-commit' },
      { name: 'commit-msg', action: 'criado', path: '.git/hooks/commit-msg' },
    ]);
    for (const name of HOOK_NAMES) {
      expect(readFileSync(file(name), 'utf8')).toBe(`#!/bin/sh\n${hookBlock(name)}\n`);
      expect(hookStatus(root, name)).toBe('atual');
    }
    expect(installHooks(root).map((r) => r.action)).toEqual(['inalterado', 'inalterado', 'inalterado']);
  });

  it('bloco antigo no post-commit: atualiza só ele', () => {
    installHook(root);
    writeFileSync(file('post-commit'), `#!/bin/sh\necho antes\n${hookBlock('post-commit').replace('post-commit ||', 'post-commit --velho ||')}\n`);
    expect(hookStatus(root, 'post-commit')).toBe('desatualizado');

    expect(installHooks(root).map((r) => r.action)).toEqual(['inalterado', 'atualizado', 'criado']);
    expect(readFileSync(file('post-commit'), 'utf8')).toBe(`#!/bin/sh\necho antes\n${hookBlock('post-commit')}\n`);
  });

  it('post-commit de outra ferramenta: salva .bak e acrescenta o bloco', () => {
    writeFileSync(file('post-commit'), FOREIGN);

    const [prepare, post] = installHooks(root);

    expect(prepare!.action).toBe('criado');
    expect(post).toEqual({ name: 'post-commit', action: 'acrescentado', path: '.git/hooks/post-commit', backup: '.git/hooks/post-commit.bak' });
    expect(readFileSync(file('post-commit'), 'utf8')).toBe(`${FOREIGN}\n${hookBlock('post-commit')}\n`);
    expect(existsSync(`${hook}.bak`)).toBe(false);
  });

  it('uninstall remove os blocos do BuilderDev e preserva o hook alheio', () => {
    writeFileSync(file('post-commit'), FOREIGN);
    installHooks(root);

    expect(uninstallHooks(root).map((r) => r.action)).toEqual(['removido', 'restaurado', 'removido']);
    expect(existsSync(hook)).toBe(false);
    expect(readFileSync(file('post-commit'), 'utf8')).toBe(FOREIGN);
    expect(existsSync(`${file('post-commit')}.bak`)).toBe(false);
    expect(uninstallHooks(root).map((r) => r.action)).toEqual(['ausente', 'ausente', 'ausente']);
  });

  it('o comando hooks install instala os três', () => {
    const r = runCli(cli, root, 'hooks', 'install');
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^criado +\.git\/hooks\/prepare-commit-msg\r?\ncriado +\.git\/hooks\/post-commit\r?\ncriado +\.git\/hooks\/commit-msg\r?\n$/);
    const u = runCli(cli, root, 'hooks', 'uninstall');
    expect(u.stdout).toMatch(/^removido +\.git\/hooks\/prepare-commit-msg\r?\nremovido +\.git\/hooks\/post-commit\r?\nremovido +\.git\/hooks\/commit-msg\r?\n$/);
  });

  let cliDir: string;
  let cli: BuiltCli;
  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
  });
  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });
});

describe('os hooks preservam commits sem erro de auditoria', { timeout: 60_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;
  let failing: BuiltCli;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
    // Um builderdev que sempre falha, para provar que a falha dele não chega ao git.
    failing = { script: cli.script, binDir: join(cliDir, 'failing') };
    mkdirSync(failing.binDir);
    writeFileSync(join(failing.binDir, 'builderdev'), '#!/bin/sh\necho "builderdev quebrado" >&2\nexit 7\n', { mode: 0o755 });
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  const commitCount = () => Number(git(root, 'rev-list', '--count', '--all').trim() || 0);

  it('sem builderdev no PATH, com builderdev falhando e com builderdev funcionando', () => {
    installHooks(root);

    expect(gitWithCli(null, root, 'commit', '-q', '--allow-empty', '-m', 'sem cli').status).toBe(0);
    const broken = gitWithCli(failing, root, 'commit', '-q', '--allow-empty', '-m', 'cli quebrado');
    expect(broken.status).toBe(0);
    expect(broken.stderr).toContain('builderdev quebrado');
    expect(gitWithCli(cli, root, 'commit', '-q', '--allow-empty', '-m', 'cli ok').status).toBe(0);
    expect(commitCount()).toBe(3);
  });

  it('preserva o código de saída do hook alheio', () => {
    writeFileSync(hook, '#!/bin/sh\necho "validação da outra ferramenta falhou" >&2\nfalse\n');
    installHook(root);

    const r = gitWithCli(cli, root, 'commit', '-q', '--allow-empty', '-m', 'barrado pela outra ferramenta');
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('validação da outra ferramenta falhou');
    expect(commitCount()).toBe(0);
  });
});
