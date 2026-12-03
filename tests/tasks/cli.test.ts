import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { init } from '../../src/init';
import { AGENT_ENV } from '../../src/plan/approve';
import { lintPlanFile } from '../../src/plan/lint';
import type { Task } from '../../src/tasks/schema';
import { buildCli, runCli, type BuiltCli, type RunResult } from '../helpers/cli';

let cliDir: string;
let cli: BuiltCli;
let root: string;

function humanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !(AGENT_ENV as readonly string[]).includes(k)) env[k] = v;
  }
  return env;
}

function runEnv(env: Record<string, string>, ...args: string[]): RunResult {
  const r = spawnSync(process.execPath, [cli.script, ...args], { cwd: root, encoding: 'utf8', env });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

beforeAll(() => {
  cliDir = mkdtempSync(join(tmpdir(), 'builderdev-task-cli-'));
  cli = buildCli(cliDir);
});

afterAll(() => {
  rmSync(cliDir, { recursive: true, force: true });
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'builderdev-task-proj-'));
  init(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('CLI builderdev task, lint e reindex', { timeout: 30_000 }, () => {
  it('task add, list, move, promote, reindex e lint no ciclo completo', () => {
    const env = humanEnv();

    const added = runCli(
      cli,
      root,
      'task',
      'add',
      'Configurar alerta de custo',
      '--status',
      'pronto',
      '--owner',
      'agente',
      '--urgency',
      'alta',
      '--importance',
      'alta',
      '--module',
      'stats',
      '--tags',
      'ui,custos',
      '--skills',
      'frontend-design',
      '--body',
      'Mostrar aviso ao ultrapassar orçamento.',
      '--json',
    );
    expect(added.status).toBe(0);
    const task = JSON.parse(added.stdout) as Task;
    expect(task).toMatchObject({
      id: 'configurar-alerta-de-custo',
      status: 'pronto',
      owner: 'agente',
      urgency: 'alta',
      importance: 'alta',
      module: 'stats',
      tags: ['ui', 'custos'],
      skills: ['frontend-design'],
      plan: null,
    });
    expect(readFileSync(join(root, '.dev/tasks/index.md'), 'utf8')).toContain('configurar-alerta-de-custo');

    // lint valida tarefas sem reclamar do index.md gerado
    expect(runCli(cli, root, 'lint')).toMatchObject({ status: 0, stdout: '0 erros, 0 avisos\n' });
    expect(runCli(cli, root, 'lint', '.dev/tasks')).toMatchObject({ status: 0, stdout: '0 erros, 0 avisos\n' });

    const listed = runCli(cli, root, 'task', 'list', '--status', 'pronto', '--owner', 'agente', '--json');
    expect(listed.status).toBe(0);
    expect(JSON.parse(listed.stdout)).toHaveLength(1);

    // Agente pode mover para em-andamento e aguardando-validacao, mas NÃO pode concluir ou descartar
    for (const agentKey of AGENT_ENV) {
      const agentEnv = { ...env, [agentKey]: '1' };
      expect(
        runEnv(agentEnv, 'task', 'move', task.id, '--status', 'em-andamento').status,
        `${agentKey} -> em-andamento`,
      ).toBe(0);
      expect(
        runEnv(agentEnv, 'task', 'move', task.id, '--status', 'concluida'),
        `${agentKey} -> concluida`,
      ).toMatchObject({ status: 1, stderr: expect.stringMatching(/decisão do humano/) });
      expect(
        runEnv(agentEnv, 'task', 'move', task.id, '--status', 'descartada'),
        `${agentKey} -> descartada`,
      ).toMatchObject({ status: 1, stderr: expect.stringMatching(/decisão do humano/) });
      expect(
        runEnv(agentEnv, 'task', 'move', task.id, '--status', 'aguardando-validacao').status,
        `${agentKey} -> aguardando-validacao`,
      ).toBe(0);
      // Humano devolve para pronto antes de testar a próxima variável AGENT_ENV
      expect(runEnv(env, 'task', 'move', task.id, '--status', 'pronto').status).toBe(0);
    }

    // Coloca novamente em aguardando-validacao para testar rejeição com --motivo
    expect(runEnv({ ...env, CLAUDECODE: '1' }, 'task', 'move', task.id, '--status', 'aguardando-validacao').status).toBe(0);

    // Humano rejeita com --motivo
    expect(runEnv(env, 'task', 'move', task.id, '--status', 'em-andamento').status).toBe(1);
    const rejected = runEnv(
      env,
      'task',
      'move',
      task.id,
      '--status',
      'em-andamento',
      '--motivo',
      'Faltou unidade no rótulo',
      '--json',
    );
    expect(rejected.status).toBe(0);
    expect((JSON.parse(rejected.stdout) as Task).rejectionReason).toBe('Faltou unidade no rótulo');

    // Promover gera plano válido para o lint
    const promoted = runEnv(env, 'task', 'promote', task.id, '--plan', 'alerta-custo', '--json');
    expect(promoted.status).toBe(0);
    const promData = JSON.parse(promoted.stdout) as { planId: string; planPath: string; task: Task };
    expect(promData.planId).toBe('alerta-custo');
    expect(promData.task.plan).toBe('alerta-custo');
    expect(lintPlanFile(join(root, promData.planPath)).filter((p) => p.severity === 'erro')).toEqual([]);
    expect(runCli(cli, root, 'lint')).toMatchObject({ status: 0, stdout: '0 erros, 0 avisos\n' });

    // Reindex inclui .dev/tasks/index.md
    const reindexOut = runCli(cli, root, 'reindex');
    expect(reindexOut.status).toBe(0);
    expect(reindexOut.stdout).toContain('.dev/tasks/index.md (1 tarefa)');
  });

  it('lint acusa erro em arquivo .dev/tasks/*.md inválido e sai com 1', () => {
    writeFileSync(join(root, '.dev/tasks/quebrada.md'), '---\nid: quebrada\nstatus: invalido\n---\n', 'utf8');
    const res = runCli(cli, root, 'lint');
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('.dev/tasks/quebrada.md');
    expect(res.stdout).toContain('task-status-invalid');
  });
});
