import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { changedFiles, outOfScope } from '../../src/plan/scope';
import { commit, git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

const FILES = ['src/plan/next.ts', 'src/dashboard/', 'tests/plan/'];
const cs = { ignoreCase: false };

describe('outOfScope', () => {
  it('item com / no fim cobre a pasta inteira, inclusive arquivos aninhados', () => {
    expect(outOfScope(FILES, ['src/dashboard/x.ts', 'src/dashboard/ui/cards.ts', 'tests/plan/deep/a/b.test.ts'], cs)).toEqual([]);
  });

  it('item sem / no fim cobre só o caminho exato', () => {
    expect(outOfScope(FILES, ['src/plan/next.ts'], cs)).toEqual([]);
    expect(outOfScope(FILES, ['src/plan/next.ts.bak', 'src/plan/next.tsx', 'src/plan/next.ts/x'], cs)).toEqual([
      'src/plan/next.ts.bak',
      'src/plan/next.tsx',
      'src/plan/next.ts/x',
    ]);
    // Pasta declarada sem a barra final não vale para o que está dentro dela.
    expect(outOfScope(['src/dashboard'], ['src/dashboard/x.ts'], cs)).toEqual(['src/dashboard/x.ts']);
  });

  it('devolve só o que não bate, na ordem recebida e sem repetir', () => {
    expect(outOfScope(FILES, ['README.md', 'src/dashboard/a.ts', 'src/cli.ts', 'README.md'], cs)).toEqual(['README.md', 'src/cli.ts']);
  });

  it('caminho com barra invertida bate com o item de pasta', () => {
    expect(outOfScope(FILES, ['src\\dashboard\\x.ts'], cs)).toEqual([]);
    expect(outOfScope(['src\\dashboard\\'], ['src/dashboard/x.ts'], cs)).toEqual([]);
    expect(outOfScope(FILES, ['src\\cli.ts'], cs)).toEqual(['src/cli.ts']);
  });

  it('./ no começo é ignorado nos dois lados', () => {
    expect(outOfScope(['./src/dashboard/'], ['./src/dashboard/x.ts', 'src/outro.ts'], cs)).toEqual(['src/outro.ts']);
  });

  it('maiúsculas só contam quando ignoreCase está desligado (o padrão no Windows é ligado)', () => {
    expect(outOfScope(FILES, ['SRC/Dashboard/X.ts'], { ignoreCase: true })).toEqual([]);
    expect(outOfScope(FILES, ['SRC/Dashboard/X.ts'], { ignoreCase: false })).toEqual(['SRC/Dashboard/X.ts']);
    expect(outOfScope(FILES, ['SRC/Dashboard/X.ts'])).toEqual(process.platform === 'win32' ? [] : ['SRC/Dashboard/X.ts']);
  });

  it('o caminho devolvido mantém a grafia original', () => {
    expect(outOfScope(FILES, ['Docs\\Guia.md'], { ignoreCase: true })).toEqual(['Docs/Guia.md']);
  });

  it('.dev/ e dist/ ficam sempre de fora da conta', () => {
    expect(outOfScope(FILES, ['.dev/plans/x.md', '.dev/builderdev.json', 'dist/cli.js', 'dist/ui/app.js'], cs)).toEqual([]);
    // Só os da raiz: um `dist/` aninhado é código do projeto como outro qualquer.
    expect(outOfScope(FILES, ['pacote/dist/a.js', 'tests/dist/b.js'], cs)).toEqual(['pacote/dist/a.js', 'tests/dist/b.js']);
  });

  it('sem files não há escopo declarado: nada fica de fora', () => {
    expect(outOfScope([], ['README.md'], cs)).toEqual([]);
    expect(outOfScope(['', '  '], ['README.md'], cs)).toEqual([]);
  });
});

describe('changedFiles', { timeout: 30_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = makeRepo('builderdev scope ');
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src/a.ts'), 'a\n');
    writeFileSync(join(root, 'src/b.ts'), 'b\n');
    writeFileSync(join(root, 'src/c.ts'), 'c\n');
    git(root, 'add', '-A');
    commit(root, 'feat: base');
  });
  afterAll(() => removeRepo(root));

  it('lista modificados, novos (um por arquivo, mesmo em pasta nova), removidos e renomeados', () => {
    writeFileSync(join(root, 'src/a.ts'), 'a2\n');
    renameSync(join(root, 'src/b.ts'), join(root, 'src/b2.ts'));
    git(root, 'add', 'src/b2.ts');
    git(root, 'rm', '-q', '--cached', 'src/b.ts');
    rmSync(join(root, 'src/c.ts'));
    mkdirSync(join(root, 'nova/pasta'), { recursive: true });
    writeFileSync(join(root, 'nova/pasta/x.ts'), 'x\n');
    writeFileSync(join(root, 'nova/y.ts'), 'y\n');
    writeFileSync(join(root, 'nome com espaço.md'), 'z\n');

    // O renomeado conta pelo caminho novo; o de origem não aparece.
    expect(changedFiles(root).sort()).toEqual(['nome com espaço.md', 'nova/pasta/x.ts', 'nova/y.ts', 'src/a.ts', 'src/b2.ts', 'src/c.ts']);
  });

  it('fora de um repositório, devolve lista vazia', () => {
    const plain = mkdtempSync(join(tmpdir(), 'builderdev sem git '));
    try {
      expect(changedFiles(plain)).toEqual([]);
    } finally {
      removeRepo(plain);
    }
  });
});
