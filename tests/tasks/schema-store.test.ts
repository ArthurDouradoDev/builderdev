import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { init } from '../../src/init';
import { AGENT_ENV } from '../../src/plan/approve';
import { lintPlanFile } from '../../src/plan/lint';
import { TASKS_INDEX_HEADER, formatTasksIndex, reindexTasks } from '../../src/tasks/index';
import {
  TASKS_DIR,
  TaskConflictError,
  TaskParseError,
  TaskValidationError,
  lintTaskFile,
  lintTaskSource,
  parseTaskSource,
  serializeTask,
  validateTaskMove,
} from '../../src/tasks/schema';
import {
  batchUpdateTasks,
  createTask,
  findTask,
  listTasks,
  moveTask,
  promoteTask,
  reviewTask,
  updateTask,
} from '../../src/tasks/store';

const HUMAN = {} as NodeJS.ProcessEnv;
const NOW = new Date('2026-12-03T15:00:00.000Z');

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'builderdev-tasks-'));
  init(root);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('tasks schema e store', () => {
  it('cria tarefa com slug único sem colidir e atualiza índice', () => {
    const a = createTask(
      root,
      {
        title: 'Filtrar sessões por custo!',
        status: 'pronto',
        owner: 'agente',
        urgency: 'alta',
        importance: 'alta',
        module: 'dashboard',
        tags: ['ui', 'stats'],
        skills: ['frontend-design'],
        body: 'Permitir filtro por faixa de custo.\nExibir valor total em USD.',
      },
      { env: HUMAN, now: NOW },
    );
    expect(a.id).toBe('filtrar-sessoes-por-custo');
    expect(a.path).toBe('.dev/tasks/filtrar-sessoes-por-custo.md');
    expect(lintTaskFile(join(root, a.path))).toEqual([]);

    const b = createTask(root, { title: 'Filtrar sessões por custo!' }, { env: HUMAN, now: NOW });
    const c = createTask(root, { title: 'Filtrar sessões por custo!' }, { env: HUMAN, now: NOW });
    expect(b.id).toBe('filtrar-sessoes-por-custo-2');
    expect(c.id).toBe('filtrar-sessoes-por-custo-3');

    const index = readFileSync(join(root, TASKS_DIR, 'index.md'), 'utf8');
    expect(index.startsWith(`${TASKS_INDEX_HEADER}\n`)).toBe(true);
    expect(index).toContain('- [filtrar-sessoes-por-custo](filtrar-sessoes-por-custo.md) · pronto · agente · u:alta i:alta · dashboard - Filtrar sessões por custo!');
  });

  it('preserva CRLF e LF e comentários YAML ao atualizar tarefa existente', () => {
    const crlfPath = join(root, TASKS_DIR, 'crlf-task.md');
    const crlfRaw = [
      '---',
      'id: crlf-task',
      'title: Tarefa CRLF',
      'status: pronto # comentário mantido',
      'owner: agente',
      'urgency: alta',
      'importance: baixa',
      'tags: [api]',
      'skills: []',
      'plan: null',
      'created: 2026-12-01',
      '---',
      '',
      'Linha 1 do corpo.',
      'Linha 2 do corpo.',
      '',
    ].join('\r\n');
    writeFileSync(crlfPath, crlfRaw, 'utf8');

    const updated = updateTask(root, 'crlf-task', { status: 'em-andamento', order: 2 }, { env: HUMAN, now: NOW });
    expect(updated.status).toBe('em-andamento');
    expect(updated.order).toBe(2);
    const afterCrlf = readFileSync(crlfPath, 'utf8');
    expect(afterCrlf).toContain('\r\n');
    expect(afterCrlf.replace(/\r\n/g, '')).not.toContain('\n');
    expect(afterCrlf).toContain('# comentário mantido');
    expect(afterCrlf).toContain('Linha 1 do corpo.\r\nLinha 2 do corpo.\r\n');

    const lfPath = join(root, TASKS_DIR, 'lf-task.md');
    writeFileSync(
      lfPath,
      serializeTask(
        {
          id: 'lf-task',
          title: 'Tarefa LF',
          status: 'ideia',
          owner: 'humano',
          urgency: 'baixa',
          importance: 'baixa',
          created: '2026-12-01',
        },
        'Texto em LF.',
        '\n',
      ),
      'utf8',
    );
    updateTask(root, 'lf-task', { status: 'pronto' }, { env: HUMAN, now: NOW });
    const afterLf = readFileSync(lfPath, 'utf8');
    expect(afterLf).not.toContain('\r\n');
    expect(afterLf).toContain('Texto em LF.\n');
  });

  it('valida schema no lintTaskSource e rejeita frontmatter inválido', () => {
    const valid = serializeTask(
      {
        id: 'ok-task',
        title: 'Tarefa válida',
        status: 'ideia',
        owner: 'humano',
        urgency: 'baixa',
        importance: 'alta',
        created: '2026-12-03',
      },
      'Linha 1\nLinha 2',
    );
    expect(lintTaskSource(valid, '.dev/tasks/ok-task.md')).toEqual([]);

    const broken = [
      '---',
      'id: SlugInvalido',
      'title: ""',
      'status: desconhecido',
      'owner: robo',
      'urgency: maxima',
      'importance: media',
      'created: 2026-02-30',
      'updated: nao-data',
      'order: 1.5',
      'extraCampo: 1',
      '---',
      '',
    ].join('\n');
    const problems = lintTaskSource(broken, '.dev/tasks/outro.md');
    expect(problems.filter((p) => p.severity === 'erro').map((p) => p.code)).toEqual([
      'task-id-invalid',
      'task-field-missing',
      'task-status-invalid',
      'task-owner-invalid',
      'task-urgency-invalid',
      'task-importance-invalid',
      'task-date-invalid',
      'task-date-invalid',
      'task-order-invalid',
    ]);
    expect(problems.some((p) => p.severity === 'aviso' && p.code === 'task-field-unknown')).toBe(true);

    expect(() => parseTaskSource('sem frontmatter', 'x.md')).toThrow(TaskParseError);
  });

  it('aplica regras de validateTaskMove, trava AGENT_ENV e review approve/reject', () => {
    const agentTask = createTask(
      root,
      { title: 'Tarefa do agente', status: 'em-andamento', owner: 'agente' },
      { env: HUMAN, now: NOW },
    );
    const humanTask = createTask(
      root,
      { title: 'Tarefa humana', status: 'em-andamento', owner: 'humano' },
      { env: HUMAN, now: NOW },
    );

    // Agente em em-andamento não pode pular direto para concluida (nem por humano)
    expect(() =>
      validateTaskMove({ status: 'em-andamento', owner: 'agente' }, { status: 'concluida' }, { env: HUMAN }),
    ).toThrow(TaskConflictError);
    expect(() => moveTask(root, agentTask.id, { status: 'concluida' }, { env: HUMAN })).toThrow(TaskConflictError);

    // Tarefa humana em em-andamento pode ir direto para concluida quando humano
    expect(moveTask(root, humanTask.id, { status: 'concluida' }, { env: HUMAN, now: NOW }).status).toBe('concluida');

    // AGENT_ENV (CLAUDECODE e ANTIGRAVITY_AGENT) nunca podem concluir/descartar nem criar concluida
    for (const key of AGENT_ENV) {
      const agentEnv = { [key]: '1' } as NodeJS.ProcessEnv;
      expect(() => createTask(root, { title: 'Falsa', status: 'concluida' }, { env: agentEnv }), key).toThrow(/decisão do humano/);
      expect(() => moveTask(root, agentTask.id, { status: 'descartada' }, { env: agentEnv }), key).toThrow(/decisão do humano/);
      // Mas agente pode mover para aguardando-validacao!
    }

    // Painel (fromBoard) recusa entrada manual em aguardando-validacao
    expect(() =>
      moveTask(root, agentTask.id, { status: 'aguardando-validacao' }, { fromBoard: true, env: HUMAN }),
    ).toThrow(TaskConflictError);

    // CLI/agente (fromBoard: false) pode mover para aguardando-validacao
    const delivered = moveTask(
      root,
      agentTask.id,
      { status: 'aguardando-validacao' },
      { env: { ANTIGRAVITY_AGENT: '1' } as NodeJS.ProcessEnv, now: NOW },
    );
    expect(delivered.status).toBe('aguardando-validacao');

    // Painel (fromBoard) recusa saída de aguardando-validacao fora de review
    expect(() =>
      moveTask(root, agentTask.id, { status: 'em-andamento', motivo: 'x' }, { fromBoard: true, env: HUMAN }),
    ).toThrow(TaskConflictError);

    // Review dentro de sessão de agente é bloqueado
    for (const key of AGENT_ENV) {
      const agentEnv = { [key]: '1' } as NodeJS.ProcessEnv;
      expect(() => reviewTask(root, agentTask.id, { action: 'approve' }, { env: agentEnv }), key).toThrow(/decisão do humano/);
      expect(() =>
        reviewTask(root, agentTask.id, { action: 'reject', motivo: 'x' }, { env: agentEnv }),
        key,
      ).toThrow(/decisão do humano/);
    }

    // Rejeitar exige motivo não vazio e grava rejectionReason
    expect(() =>
      reviewTask(root, agentTask.id, { action: 'reject', motivo: '   ' }, { env: HUMAN }),
    ).toThrow(TaskValidationError);

    const rejected = reviewTask(
      root,
      agentTask.id,
      { action: 'reject', motivo: 'Faltou cobrir caso de borda' },
      { env: HUMAN, now: NOW },
    );
    expect(rejected.status).toBe('em-andamento');
    expect(rejected.rejectionReason).toBe('Faltou cobrir caso de borda');

    // Reenvia para aguardando-validacao e aprova -> conclui e limpa rejectionReason
    moveTask(root, agentTask.id, { status: 'aguardando-validacao' }, { env: { CLAUDECODE: '1' } as NodeJS.ProcessEnv, now: NOW });
    const approved = reviewTask(root, agentTask.id, { action: 'approve' }, { env: HUMAN, now: NOW });
    expect(approved.status).toBe('concluida');
    expect(approved.rejectionReason).toBeUndefined();
  });

  it('batchUpdateTasks valida todos os itens antes de gravar', () => {
    const t1 = createTask(root, { title: 'Item 1', status: 'ideia', owner: 'humano' }, { env: HUMAN, now: NOW });
    const t2 = createTask(root, { title: 'Item 2', status: 'aguardando-validacao', owner: 'agente' }, { env: HUMAN, now: NOW });

    expect(() =>
      batchUpdateTasks(root, [t1.id, t2.id], { status: 'pronto' }, { fromBoard: true, env: HUMAN }),
    ).toThrow(TaskConflictError);
    // t1 permanece intacta (não houve gravação parcial)
    expect(findTask(root, t1.id).status).toBe('ideia');

    const ok = batchUpdateTasks(root, [t1.id], { owner: 'agente', status: 'pronto' }, { fromBoard: true, env: HUMAN, now: NOW });
    expect(ok[0]).toMatchObject({ id: t1.id, owner: 'agente', status: 'pronto' });
  });

  it('promoteTask gera plano válido para lintPlanFile com from_task e vincula plan na tarefa', () => {
    const task = createTask(
      root,
      {
        title: 'Refatorar camada de autenticação',
        status: 'em-andamento',
        owner: 'agente',
        module: 'auth',
        body: 'Extrair validação de tokens.\nCobrir erros 401 e 403.',
      },
      { env: HUMAN, now: NOW },
    );

    const promoted = promoteTask(root, task.id, { now: NOW });
    expect(promoted.planId).toBe(task.id);
    expect(promoted.planPath).toBe(`.dev/plans/${task.id}.md`);
    expect(promoted.task.plan).toBe(task.id);

    const planFile = join(root, promoted.planPath);
    const problems = lintPlanFile(planFile);
    expect(problems.filter((p) => p.severity === 'erro')).toEqual([]);

    const planContent = readFileSync(planFile, 'utf8');
    expect(planContent).toContain(`from_task: ${task.id}`);
    expect(planContent).toContain(`# ${task.title}`);
    expect(planContent).toContain('## Contexto');
    expect(planContent).toContain(`## f1 · ${task.title}`);
    expect(planContent).toContain('### Objetivo');
    expect(planContent).toContain('#### Código');
    expect(planContent).toContain('### Validação visual');

    // Promover novamente a mesma tarefa falha com conflito
    expect(() => promoteTask(root, task.id, { now: NOW })).toThrow(TaskConflictError);

    // Tarefa com outro nome quando já existe plano com mesmo slug escolhe próximo sufixo livre
    const task2 = createTask(root, { title: 'Outro plano', id: 'outro-plano' }, { env: HUMAN, now: NOW });
    mkdirSync(join(root, '.dev/plans'), { recursive: true });
    writeFileSync(join(root, '.dev/plans/outro-plano.md'), '# existente\n');
    const promoted2 = promoteTask(root, task2.id, { now: NOW });
    expect(promoted2.planId).toBe('outro-plano-2');
    expect(lintPlanFile(join(root, promoted2.planPath)).filter((p) => p.severity === 'erro')).toEqual([]);
  });

  it('formatTasksIndex e reindexTasks são determinísticos e resumem encerradas', () => {
    const t1 = createTask(root, { title: 'A', status: 'pronto', urgency: 'alta', importance: 'alta' }, { env: HUMAN, now: NOW });
    const t2 = createTask(root, { title: 'B', status: 'concluida' }, { env: HUMAN, now: NOW });
    const t3 = createTask(root, { title: 'C', status: 'descartada' }, { env: HUMAN, now: NOW });

    const rendered = formatTasksIndex(listTasks(root));
    expect(rendered).toContain('<!-- GERADO por builderdev; não editar -->');
    expect(rendered).toContain('# Tarefas · 1 aberta · 1 concluída · 1 descartada');
    expect(rendered).toContain(`- [${t1.id}](${t1.id}.md)`);
    expect(rendered).not.toContain(`- [${t2.id}]`);
    expect(rendered).not.toContain(`- [${t3.id}]`);

    const r1 = reindexTasks(root)!;
    const r2 = reindexTasks(root)!;
    expect(r1.changed).toBe(false);
    expect(r2.changed).toBe(false);
  });
});
