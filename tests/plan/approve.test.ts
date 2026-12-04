import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AGENT_ENV, approvePhases, assertHuman, rejectPhase } from '../../src/plan/approve';
import { findPlan } from '../../src/plan/find';
import { readResumeNote } from '../../src/plan/notes';
import { planStatus, readPlanLog } from '../../src/plan/status';
import { STATE_FILE, readState, startPhase } from '../../src/state';
import { buildCli, runCli, type BuiltCli } from '../helpers/cli';
import { commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

let root: string;
/** Ambiente do humano: sem nenhuma das variáveis de sessão de agente (CLAUDECODE, ANTIGRAVITY_AGENT, ...). */
const HUMAN = {} as NodeJS.ProcessEnv;

it('reconhece explicitamente sessões Codex sem executar aprovação', () => {
  expect(AGENT_ENV).toContain('CODEX_THREAD_ID');
  expect(() => assertHuman('aprovar fase', { CODEX_THREAD_ID: 'fixture' })).toThrow('CODEX_THREAD_ID');
  expect(() => assertHuman('aprovar fase', HUMAN)).not.toThrow();
});

function withCleanAgentEnv<T>(fn: () => T): T {
  const saved = new Map(AGENT_ENV.map((key) => [key, process.env[key]]));
  for (const key of AGENT_ENV) delete process.env[key];
  try {
    return fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

beforeEach(() => {
  root = makeRepo('builderdev-approve-');
  mkdirSync(join(root, '.dev'), { recursive: true });
  writeFileSync(join(root, '.dev/builderdev.json'), JSON.stringify({ version: '0.2.0', synced: '2000-01-01', approval_since: '2000-01-01', managed: {} }));
  writePlan(root, 'demo', planSource('demo', [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }]));
  git(root, 'add', '-A');
  commit(root, 'chore: base');
});

afterEach(() => {
  removeRepo(root);
});

const statusOf = (id: string) => planStatus(findPlan(root, 'demo'), readPlanLog(root), readState(root)).phases.find((p) => p.id === id)!.status;

describe('builderdev approve', { timeout: 30_000 }, () => {
  it('cria um commit vazio com o trailer, mesmo com arquivos no index, e a fase fica concluída', () => {
    commit(root, 'feat: f1', 'demo/f1');
    writeFileSync(join(root, 'preparado.txt'), 'no index\n');
    git(root, 'add', 'preparado.txt');

    const result = approvePhases(root, 'demo/f1', { env: HUMAN });

    expect(result.refs).toEqual(['demo/f1']);
    expect(git(root, 'rev-parse', 'HEAD').trim()).toBe(result.hash);
    expect(git(root, 'log', '-1', '--format=%s%n%(trailers:key=Plan-Approve,valueonly)').trim()).toBe('chore: aprova demo/f1\ndemo/f1');
    // Commit vazio: a árvore é a do pai, e o arquivo preparado continua só no index.
    expect(git(root, 'diff-tree', '--no-commit-id', '--name-only', '-r', 'HEAD').trim()).toBe('');
    expect(git(root, 'diff', '--cached', '--name-only').trim()).toBe('preparado.txt');
    expect(statusOf('f1')).toBe('concluida');
  });

  it('recusa fase pendente, já concluída ou de projeto que não exige aprovação', () => {
    expect(() => approvePhases(root, 'demo/f1', { env: HUMAN })).toThrow('demo/f1 está pendente: só fase entregue espera validação');

    commit(root, 'feat: f1', 'demo/f1');
    approvePhases(root, 'demo/f1', { env: HUMAN });
    expect(() => approvePhases(root, 'demo/f1', { env: HUMAN })).toThrow('demo/f1 já está concluída');

    rmSync(join(root, '.dev/builderdev.json'));
    commit(root, 'feat: f2', 'demo/f2');
    expect(() => approvePhases(root, 'demo/f2', { env: HUMAN })).toThrow('o projeto não exige aprovação');
  });

  it('recusa rodar com variável de ambiente de agente (CLAUDECODE e ANTIGRAVITY_AGENT), sem criar commit', () => {
    commit(root, 'feat: f1', 'demo/f1');
    const head = git(root, 'rev-parse', 'HEAD').trim();

    for (const key of AGENT_ENV) {
      expect(() => approvePhases(root, 'demo/f1', { env: { [key]: '1' } })).toThrow(`sessão de agente (${key} definido)`);
      expect(git(root, 'rev-parse', 'HEAD').trim(), key).toBe(head);
    }
  });

  it('--all aprova todas as fases entregues do plano num commit só e encerra a fase ativa aprovada', () => {
    commit(root, 'feat: f1', 'demo/f1');
    startPhase(root, 'demo/f2');
    commit(root, 'feat: f2', 'demo/f2');

    const result = approvePhases(root, 'demo', { all: true, env: HUMAN });

    expect(result.refs).toEqual(['demo/f1', 'demo/f2']);
    expect(git(root, 'log', '-1', '--format=%s').trim()).toBe('chore: aprova demo/f1, f2');
    expect(result.clearedActive).toMatchObject({ plan: 'demo', phase: 'f2' });
    expect(existsSync(join(root, STATE_FILE))).toBe(false);
    expect([statusOf('f1'), statusOf('f2')]).toEqual(['concluida', 'concluida']);
    expect(() => approvePhases(root, 'demo', { all: true, env: HUMAN })).toThrow('nenhuma fase de demo esperando validação');
  });
});

describe('builderdev reject', { timeout: 30_000 }, () => {
  it('grava o motivo no topo da nota de retomada e reativa a fase', () => {
    commit(root, 'feat: f1', 'demo/f1');
    mkdirSync(join(root, '.dev/.local/notes'), { recursive: true });
    writeFileSync(join(root, '.dev/.local/notes/demo--f1.md'), 'Parou: no fim\nConfiança: alta\n');

    const result = rejectPhase(root, 'demo/f1', 'o botão  some no tema escuro', { env: HUMAN, now: new Date(Date.now() + 1000) });

    expect(result.note).toBe('.dev/.local/notes/demo--f1.md');
    expect(readFileSync(join(root, result.note), 'utf8')).toBe('Rejeitada: o botão some no tema escuro\nParou: no fim\nConfiança: alta\n');
    expect(readResumeNote(root, 'demo', 'f1')).toMatchObject({ rejected: 'o botão some no tema escuro', stopped: 'no fim' });
    expect(readState(root)).toMatchObject({ plan: 'demo', phase: 'f1' });
    expect(statusOf('f1')).toBe('ativa');
  });

  it('recusa sem motivo, fase não entregue e sessão de agente', () => {
    expect(() => rejectPhase(root, 'demo/f1', 'motivo', { env: HUMAN })).toThrow('está pendente');
    commit(root, 'feat: f1', 'demo/f1');
    expect(() => rejectPhase(root, 'demo/f1', '  ', { env: HUMAN })).toThrow('diga o motivo');
    for (const key of AGENT_ENV) {
      expect(() => rejectPhase(root, 'demo/f1', 'motivo', { env: { [key]: '1' } })).toThrow(`sessão de agente (${key} definido)`);
    }
    expect(readState(root)).toBeNull();
  });
});

describe('approve e reject pelo CLI', { timeout: 60_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;

  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  it('o status mostra a fase aguardando validação; o approve no terminal do humano a conclui', () => {
    commit(root, 'feat: f1', 'demo/f1');
    expect(runCli(cli, root, 'status').stdout).toContain('Aguardando validação: demo/f1');

    // O processo dos testes pode rodar dentro do Claude Code ou do Antigravity: o CLI herda o ambiente.
    withCleanAgentEnv(() => {
      const r = runCli(cli, root, 'approve', 'demo/f1');
      expect(r.stdout).toContain('aprovada: demo/f1');
      expect(r.status).toBe(0);
    });
    expect(runCli(cli, root, 'status').stdout).toMatch(/f1 {2}concluída .* · aprovada [0-9a-f]{7}/);
  });

  it('dentro de uma sessão de agente, sai com 1 e explica', () => {
    commit(root, 'feat: f1', 'demo/f1');
    for (const key of AGENT_ENV) {
      withCleanAgentEnv(() => {
        process.env[key] = '1';
        const r = runCli(cli, root, 'approve', 'demo/f1');
        expect(r.status, key).toBe(1);
        expect(r.stderr, key).toContain('decisão do humano');
        expect(r.stderr, key).toContain(`${key} definido`);
      });
    }
  });
});
