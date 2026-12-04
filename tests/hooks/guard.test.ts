import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guardHook } from '../../src/hooks/guard';
import { init } from '../../src/init';
import { buildCli, runHook, type BuiltCli } from '../helpers/cli';
import { makeRepo, removeRepo } from '../helpers/repo';

const bash = (command: string) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });

describe('guardHook', () => {
  it.each([
    'builderdev approve v4-autonomia/f1',
    'npx builderdev approve demo --all',
    'cd projeto && builderdev reject demo/f1 "não gostei"',
    'node dist/cli.js approve demo/f1',
    'builderdev.cmd approve demo/f1',
    'builderdev record demo/f1 --approve',
    'git commit --allow-empty -m "chore: aprova" --trailer "Plan-Approve: demo/f1"',
    'git commit -m "x" -m "plan-approve: demo/f1"',
    'curl -X POST http://127.0.0.1:4317/api/projects/betterdev/plans/v4/phases/f2/approve -H "x-builderdev-token: abc"',
    'Invoke-WebRequest -Method Post -Uri "http://localhost:4317/api/projects/a%20b/plans/v4/phases/f2/reject"',
    'builderdev task move minha-tarefa --status concluida',
    'npx builderdev task move minha-tarefa --status=descartada',
    'node dist/cli.js task move minha-tarefa --owner humano --status "concluida"',
    'builderdev task add "Falsa" --status concluida',
    'curl -X POST http://127.0.0.1:4317/api/projects/betterdev/tasks/minha-tarefa/review -H "x-builderdev-token: abc"',
    'Invoke-WebRequest -Method Post -Uri "http://localhost:4317/api/projects/a%20b/tasks/minha-tarefa/review"',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/batch -d \'{"ids":["t1"],"action":"archive"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/batch -d \'{"ids":["t1"],"action":"discard"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/batch -d \'{"ids":["t1"],"status":"concluida"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/t1 -d \'{"status":"concluida"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/t1 -d \'{"status":"descartada"}\'',
  ])('nega %s', (command) => {
    const result = guardHook(bash(command));
    expect(result.denied).toContain('decisão do humano');
    expect(result.output).toEqual({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: result.denied },
    });
  });

  it.each([
    'git commit -m "feat: f1"',
    'builderdev status',
    'builderdev record demo/f1',
    'grep -rn Plan-Approve src',
    'builderdev start demo/f2',
    'curl http://127.0.0.1:4317/api/projects/betterdev/plans/v4',
    'curl -X POST http://127.0.0.1:4317/api/projects/betterdev/plans/v4/meta',
    'builderdev task add "Nova ideia" --urgency alta --importance alta',
    'builderdev task list --status pronto --json',
    'builderdev task move minha-tarefa --status em-andamento',
    'builderdev task move minha-tarefa --status aguardando-validacao',
    'builderdev task promote minha-tarefa',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks -d \'{"title":"Nova","status":"pronto"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/t1 -d \'{"status":"aguardando-validacao"}\'',
    'curl -X POST http://127.0.0.1:4317/api/projects/p/tasks/batch -d \'{"ids":["t1"],"status":"pronto"}\'',
    '',
  ])('deixa passar %j', (command) => {
    expect(guardHook(bash(command))).toEqual({ denied: null });
  });

  it('entrada sem command passa', () => {
    expect(guardHook({ tool_name: 'Bash' })).toEqual({ denied: null });
  });
});

describe('builderdev hook guard', { timeout: 60_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  it('num projeto com .dev/, imprime a negação; comando comum não imprime nada', () => {
    const root = makeRepo('builderdev-guard-');
    try {
      init(root);
      const denied = runHook(cli, root, 'guard', { ...bash('builderdev approve demo/f1'), cwd: root });
      expect(denied.status).toBe(0);
      expect(JSON.parse(denied.stdout).hookSpecificOutput.permissionDecision).toBe('deny');

      const allowed = runHook(cli, root, 'guard', { ...bash('builderdev status'), cwd: root });
      expect(allowed).toMatchObject({ status: 0, stdout: '' });
    } finally {
      removeRepo(root);
    }
  });

  it('inerte fora de um projeto com .dev/', () => {
    const dir = makeRepo('builderdev-guard-fora-');
    try {
      expect(runHook(cli, dir, 'guard', { ...bash('builderdev approve demo/f1'), cwd: dir })).toMatchObject({ status: 0, stdout: '' });
    } finally {
      removeRepo(dir);
    }
  });
});
