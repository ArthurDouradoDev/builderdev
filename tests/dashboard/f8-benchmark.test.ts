import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { scanRoot } from '../../src/dashboard/scan';
import { scanCacheStats } from '../../src/dashboard/builderdev';
import { git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

describe('cache de histórico em worktrees', { timeout: 60_000 }, () => {
  it('isola HEADs e invalida apenas a worktree que recebeu commit', async () => {
    const root = makeRepo('builderdev-cache-worktree-');
    try {
      const project = join(root, 'projeto');
      cpSync(fileURLToPath(new URL('../fixtures/dashboard/projeto', import.meta.url)), project, { recursive: true });
      git(project, 'init', '-q', '-b', 'main');
      git(project, 'add', '.dev/plans'); git(project, 'commit', '-q', '-m', 'feat: fixture');
      const worktree = join(root, 'worktree');
      git(project, 'worktree', 'add', '-q', '-b', 'fixture-worktree', worktree);
      await scanRoot(root);
      const before = scanCacheStats();
      await scanRoot(root);
      expect(scanCacheStats().history - before.history).toBe(2);
      git(worktree, 'commit', '-q', '--allow-empty', '-m', 'feat: worktree');
      const beforeChange = scanCacheStats();
      const scan = await scanRoot(root);
      expect(scanCacheStats().history - beforeChange.history).toBe(1);
      expect(scan.projects.find((p) => p.name === 'worktree')!.git!.lastCommit!.subject).toBe('feat: worktree');
      expect(scan.projects.find((p) => p.name === 'projeto')!.git!.lastCommit!.subject).toBe('feat: fixture');
    } finally { removeRepo(root); }
  });
});

describe('cache do scan de 25 projetos', { timeout: 180_000 }, () => {
  it('mede frio/quente e invalida mudanças, renomeações e exclusões sem ocultar dirty', async () => {
    const root = makeRepo('builderdev-bench-');
    const template = join(root, '.template');
    try {
      cpSync(fileURLToPath(new URL('../fixtures/dashboard/projeto', import.meta.url)), template, { recursive: true });
      git(template, 'init', '-q', '-b', 'main');
      git(template, 'add', '.dev/plans');
      git(template, 'commit', '-q', '-m', 'feat: fixture');
      for (let i = 0; i < 25; i++) cpSync(template, join(root, `projeto-${String(i).padStart(2, '0')}`), { recursive: true });
      const cold = await scanRoot(root);
      const beforeWarm = scanCacheStats();
      const warm = await scanRoot(root);
      const afterWarm = scanCacheStats();
      expect(afterWarm.plans - beforeWarm.plans).toBeGreaterThanOrEqual(25);
      expect(afterWarm.history - beforeWarm.history).toBeGreaterThanOrEqual(25);
      expect(afterWarm.lint - beforeWarm.lint).toBeGreaterThanOrEqual(25);
      expect(cold.projects).toHaveLength(25);
      expect(warm.projects).toHaveLength(25);
      const target = join(root, 'projeto-00', '.dev', 'plans');
      const name = cold.projects.find((p) => p.name === 'projeto-00')!.builderdev!.plans[0]!.id;
      const path = join(target, `${name}.md`);
      writeFileSync(path, readFileSync(path, 'utf8').replace(/^title:.*$/m, 'title: Mudança do benchmark'));
      const changed = await scanRoot(root);
      expect(changed.projects.find((p) => p.name === 'projeto-00')!.git!.changes.modified).toBeGreaterThan(0);
      expect(changed.projects.find((p) => p.name === 'projeto-00')!.builderdev!.plans.find((p) => p.id === name)!.title).toBe('Mudança do benchmark');
      const renamed = join(target, 'renomeado.md');
      renameSync(path, renamed);
      expect((await scanRoot(root)).projects.find((p) => p.name === 'projeto-00')!.builderdev!.plans.some((p) => p.id === name)).toBe(true);
      rmSync(renamed);
      expect((await scanRoot(root)).projects.find((p) => p.name === 'projeto-00')!.builderdev!.plans.some((p) => p.id === name)).toBe(false);
      const project = join(root, 'projeto-00');
      git(project, 'add', '-A');
      git(project, 'commit', '-q', '-m', 'feat: fixture alterada');
      const beforeCommitScan = scanCacheStats();
      const afterCommit = await scanRoot(root);
      const commitHits = scanCacheStats().history - beforeCommitScan.history;
      expect(commitHits).toBe(24);
      expect(afterCommit.projects.find((p) => p.name === 'projeto-00')!.git!.lastCommit!.subject).toBe('feat: fixture alterada');
      process.stdout.write(`benchmark 25 projetos: frio=${cold.durationMs}ms quente=${warm.durationMs}ms alterado=${changed.durationMs}ms\n`);
      expect(cold.durationMs).toBeLessThan(60_000);
      expect(warm.durationMs).toBeLessThan(60_000);
      expect(changed.durationMs).toBeLessThan(60_000);
    } finally { removeRepo(root); }
  });
});
