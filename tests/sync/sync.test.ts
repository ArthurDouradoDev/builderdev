import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { init, pluginTemplatesDir } from '../../src/init';
import { readProjectMeta, writeProjectMeta } from '../../src/project-meta';
import {
  CLAUDE_FILE,
  SYNC_FILE,
  TEMPLATE_FILE,
  applySync,
  checkSync,
  formatCheck,
  hashText,
  readSyncRecord,
  sectionText,
  type Plugin,
  type SyncState,
} from '../../src/sync';
import { buildCli, runCli, type BuiltCli } from '../helpers/cli';
import { makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

const NOW = new Date('2026-10-22T12:00:00.000Z');

/** `.dev/CLAUDE.md` no formato do template: duas seções do projeto e as quatro gerenciadas. */
function claudeMd(fluxo = '- Uma fase termina em um commit só.', comandos = '- Testes: `npm test`'): string {
  return [
    '# Projeto',
    '',
    '## Comandos',
    '',
    comandos,
    '',
    '## Contexto do projeto',
    '',
    'Contexto.',
    '',
    '## Como trabalhar',
    '',
    '- **Pense antes de codar.**',
    '',
    '## Memória do projeto',
    '',
    '- `.dev/memory/` e `.dev/errors/`.',
    '',
    '## Fluxo de fases',
    '',
    fluxo,
    '',
    '## Ao compactar',
    '',
    'Preserve a fase ativa.',
    '',
  ].join('\n');
}

let pluginRoot: string;
let root: string;

/** Plugin de teste em `pluginRoot`, com a versão e os textos dados. */
function writePlugin(version: string, { plan = 'template v1\n', fluxo = '- Uma fase termina em um commit só.' } = {}): Plugin {
  const templatesDir = join(pluginRoot, 'templates');
  mkdirSync(templatesDir, { recursive: true });
  mkdirSync(join(pluginRoot, '.claude-plugin'), { recursive: true });
  writeFileSync(join(pluginRoot, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'builderdev', version }));
  writeFileSync(join(templatesDir, 'plan.md'), plan);
  writeFileSync(join(templatesDir, 'CLAUDE.md'), claudeMd(fluxo, '- Testes: `<comando>`'));
  return { templatesDir, version };
}

const states = (plugin: Plugin) => Object.fromEntries(checkSync(root, plugin).items.map((i) => [i.key, i.state])) as Record<string, SyncState>;
const FLUXO = `${CLAUDE_FILE}#Fluxo de fases`;

beforeEach(() => {
  pluginRoot = mkdtempSync(join(tmpdir(), 'builderdev-plugin-'));
  root = mkdtempSync(join(tmpdir(), 'builderdev-sync-'));
});

afterEach(() => {
  rmSync(pluginRoot, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

/** Projeto montado com o plugin v1: `init`, `.dev/CLAUDE.md` igual ao template e um sync que registra tudo. */
function projectOnV1(): Plugin {
  const v1 = writePlugin('0.2.0');
  init(root, v1.templatesDir);
  writeFileSync(join(root, CLAUDE_FILE), claudeMd());
  applySync(root, v1, { now: NOW });
  return v1;
}

describe('checkSync', { timeout: 30_000 }, () => {
  it('cinco estados pelos três hashes: plugin, registrado e disco', () => {
    projectOnV1();
    const v2 = writePlugin('0.3.0', { plan: 'template v2\n', fluxo: '- Uma fase termina em um commit só, com notas.' });
    // atual: Como trabalhar. desatualizado: template e Fluxo. editado: Ao compactar. ausente: Memória.
    const claude = readFileSync(join(root, CLAUDE_FILE), 'utf8')
      .replace('Preserve a fase ativa.', 'Preserve a fase ativa e o branch.')
      .replace('## Memória do projeto\n\n- `.dev/memory/` e `.dev/errors/`.\n\n', '');
    writeFileSync(join(root, CLAUDE_FILE), claude);

    expect(states(v2)).toEqual({
      [TEMPLATE_FILE]: 'desatualizado',
      [`${CLAUDE_FILE}#Como trabalhar`]: 'atual',
      [`${CLAUDE_FILE}#Memória do projeto`]: 'ausente',
      [FLUXO]: 'desatualizado',
      [`${CLAUDE_FILE}#Ao compactar`]: 'editado',
      '.gitignore': 'atual',
    });

    // conflito: o projeto e o plugin mexeram no Fluxo.
    writeFileSync(join(root, CLAUDE_FILE), claude.replace('- Uma fase termina em um commit só.', '- Regra do projeto.'));
    expect(states(v2)[FLUXO]).toBe('conflito');
  });

  it('sem builderdev.json: igual ao plugin é atual, qualquer diferença é conflito', () => {
    const v1 = writePlugin('0.2.0');
    init(root, v1.templatesDir);
    rmSync(join(root, SYNC_FILE));
    writeFileSync(join(root, CLAUDE_FILE), claudeMd('- Regra adaptada pelo setup.'));

    const check = checkSync(root, v1);
    expect(check.hasRecord).toBe(false);
    expect(states(v1)[TEMPLATE_FILE]).toBe('atual');
    expect(states(v1)[FLUXO]).toBe('conflito');
    expect(formatCheck(check)).toContain('difere do plugin, sem registro anterior: /builderdev:sync');

    // O sync não toca no conflito e deixa a versão pendente.
    applySync(root, v1, { now: NOW });
    expect(sectionText(readFileSync(join(root, CLAUDE_FILE), 'utf8'), 'Fluxo de fases')).toContain('Regra adaptada pelo setup.');
    expect(readSyncRecord(root)?.version).toBeNull();
  });

  it('diferença só de CRLF, de espaço no fim da linha ou de linha vazia no fim não conta como edição', () => {
    projectOnV1();
    const v1 = writePlugin('0.2.0');
    writeFileSync(join(root, CLAUDE_FILE), `${claudeMd().replace(/\n/g, '\r\n').replace('commit só.', 'commit só.   ')}\r\n\r\n`);
    writeFileSync(join(root, TEMPLATE_FILE), 'template v1\r\n\r\n');

    expect(Object.values(states(v1)).every((s) => s === 'atual')).toBe(true);
    expect(hashText('a\r\nb  \n\n')).toBe(hashText('a\nb'));
  });

  it('as seções do projeto (Comandos, Contexto) nunca entram na conta', () => {
    projectOnV1();
    writeFileSync(join(root, CLAUDE_FILE), claudeMd(undefined, '- Testes: `pytest -q`\n- Build: `make`'));

    const check = checkSync(root, writePlugin('0.2.0'));
    expect(check.items.map((i) => i.key)).not.toContain(`${CLAUDE_FILE}#Comandos`);
    expect(check.items.every((i) => i.state === 'atual')).toBe(true);
  });

  it('sem .dev/CLAUDE.md, só o template entra, e a tabela aponta o /setup', () => {
    const v1 = writePlugin('0.2.0');
    init(root, v1.templatesDir);

    const check = checkSync(root, v1);
    expect(check.claudeMd).toBe(false);
    expect(check.items.map((i) => i.key)).toEqual([TEMPLATE_FILE, '.gitignore']);
    expect(formatCheck(check)).toContain('o /builderdev:setup monta');
  });

  it('título de seção dentro de bloco de código não abre seção', () => {
    const md = '## Fluxo de fases\n\n```\n## Ao compactar\n```\n\n## Ao compactar\n\nTexto.\n';
    expect(sectionText(md, 'Fluxo de fases')).toBe('## Fluxo de fases\n\n```\n## Ao compactar\n```');
    expect(sectionText(md, 'Ao compactar')).toBe('## Ao compactar\n\nTexto.');
  });
});

describe('applySync', { timeout: 30_000 }, () => {
  it('substitui o desatualizado, mantém editado e conflito e grava os hashes do plugin', () => {
    projectOnV1();
    const v2 = writePlugin('0.3.0', { plan: 'template v2\n', fluxo: '- Fluxo v2.' });
    const edited = readFileSync(join(root, CLAUDE_FILE), 'utf8').replace('Preserve a fase ativa.', 'Preserve o branch.');
    writeFileSync(join(root, CLAUDE_FILE), edited.replace(/\n/g, '\r\n'));

    const { actions, check } = applySync(root, v2, { now: NOW });

    expect(actions).toEqual([
      `substituído ${TEMPLATE_FILE}`,
      `substituído ${FLUXO}`,
      `atualizado  ${SYNC_FILE} (0.3.0)`,
    ]);
    expect(readFileSync(join(root, TEMPLATE_FILE), 'utf8')).toBe('template v2\n');
    const claude = readFileSync(join(root, CLAUDE_FILE), 'utf8');
    expect(claude).toContain('- Fluxo v2.\r\n');
    expect(claude).toContain('Preserve o branch.');
    expect(claude).not.toMatch(/[^\r]\n/); // o fim de linha do arquivo foi mantido
    expect(check.items.every((i) => i.state === 'atual' || i.state === 'editado')).toBe(true);

    const record = readSyncRecord(root)!;
    expect(record.version).toBe('0.3.0');
    expect(record.synced).toBe('2026-10-22');
    expect(record.managed[TEMPLATE_FILE]).toBe(hashText('template v2\n'));
  });

  it('com conflito, mantém a versão anterior; uma segunda chamada não muda nada', () => {
    projectOnV1();
    const v2 = writePlugin('0.3.0', { fluxo: '- Fluxo v2.' });
    writeFileSync(join(root, CLAUDE_FILE), claudeMd('- Regra do projeto.'));

    applySync(root, v2, { now: NOW });
    expect(states(v2)[FLUXO]).toBe('conflito');
    expect(readSyncRecord(root)?.version).toBe('0.2.0');

    const before = statSync(join(root, SYNC_FILE)).mtimeMs;
    const content = readFileSync(join(root, SYNC_FILE), 'utf8');
    expect(applySync(root, v2, { now: new Date('2026-11-01T00:00:00Z') }).actions).toEqual([]);
    expect(readFileSync(join(root, SYNC_FILE), 'utf8')).toBe(content);
    expect(statSync(join(root, SYNC_FILE)).mtimeMs).toBe(before);
  });

  it('--keep marca o conflito como edição do projeto e libera a versão', () => {
    projectOnV1();
    const v2 = writePlugin('0.3.0', { fluxo: '- Fluxo v2.' });
    writeFileSync(join(root, CLAUDE_FILE), claudeMd('- Regra do projeto.'));

    expect(() => applySync(root, v2, { keep: [`${CLAUDE_FILE}#Ao compactar`] })).toThrow(/só vale para itens pendentes/);
    const { actions } = applySync(root, v2, { keep: [FLUXO], now: NOW });

    expect(actions).toContain(`mantido     ${FLUXO} (versão do projeto)`);
    expect(states(v2)[FLUXO]).toBe('editado');
    expect(readSyncRecord(root)?.version).toBe('0.3.0');
    expect(readFileSync(join(root, CLAUDE_FILE), 'utf8')).toContain('- Regra do projeto.');

    // Quando o plugin muda de novo, o item volta a pedir atenção.
    expect(states(writePlugin('0.4.0', { fluxo: '- Fluxo v3.' }))[FLUXO]).toBe('conflito');
  });

  it('--keep-all numa seção ausente a deixa de fora sem voltar a pedir', () => {
    projectOnV1();
    const v1 = writePlugin('0.2.0');
    writeFileSync(join(root, CLAUDE_FILE), claudeMd().replace('## Ao compactar\n\nPreserve a fase ativa.\n', ''));
    expect(states(v1)[`${CLAUDE_FILE}#Ao compactar`]).toBe('ausente');

    applySync(root, v1, { keep: 'all', now: NOW });

    expect(states(v1)[`${CLAUDE_FILE}#Ao compactar`]).toBe('editado');
    expect(formatCheck(checkSync(root, v1))).toContain('retirado do projeto de propósito');
  });

  it('cria o template apagado e completa o .gitignore', () => {
    const v1 = projectOnV1();
    unlinkSync(join(root, TEMPLATE_FILE));
    writeFileSync(join(root, '.gitignore'), '.dev/.local/\n');

    const { actions } = applySync(root, v1, { now: NOW });

    expect(actions).toEqual([
      `criado      ${TEMPLATE_FILE}`,
      'atualizado  .gitignore (.dev/memory/index.md, .dev/errors/index.md, .dev/refs/index.md, .dev/tasks/index.md)',
    ]);
    expect(readFileSync(join(root, TEMPLATE_FILE), 'utf8')).toBe('template v1\n');
  });

  it('projeto sem approval_since passa a exigir aprovação a partir do dia do sync, e avisa uma vez', () => {
    const v1 = projectOnV1();
    // Projeto de antes da aprovação: o registro não tem o campo.
    const old = readSyncRecord(root)!;
    writeFileSync(join(root, SYNC_FILE), JSON.stringify({ version: old.version, synced: '2026-10-01', managed: old.managed }));
    expect(readSyncRecord(root)?.approval_since).toBeUndefined();

    const later = new Date(2026, 10, 13, 12);
    const { actions } = applySync(root, v1, { now: later });

    expect(actions).toEqual(['aprovação   fases entregues a partir de 13/11/2026 só ficam concluídas com builderdev approve (approval_since)']);
    // Só o campo novo: a versão e a data da última sincronização ficam como estavam.
    expect(JSON.parse(readFileSync(join(root, SYNC_FILE), 'utf8'))).toEqual({ version: '0.2.0', synced: '2026-10-01', approval_since: '2026-11-13', managed: old.managed });
    expect(applySync(root, v1, { now: new Date(2026, 10, 20, 12) }).actions).toEqual([]);
    expect(readSyncRecord(root)?.approval_since).toBe('2026-11-13');
  });

  it('o init já grava o approval_since: projeto novo exige aprovação desde o começo', () => {
    const v1 = writePlugin('0.2.0');
    init(root, v1.templatesDir);
    expect(readSyncRecord(root)?.approval_since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('preserva projectPriority, goal, apetite, startedAt e campos extras durante applySync', () => {
    projectOnV1();
    const saved = writeProjectMeta(root, {
      projectPriority: 'foco',
      goal: 'Fechar v5',
      apetite: 6,
      startedAt: '2026-11-20',
    });
    expect(saved).toEqual({
      projectPriority: 'foco',
      goal: 'Fechar v5',
      apetite: 6,
      startedAt: '2026-11-20',
    });
    const raw = JSON.parse(readFileSync(join(root, SYNC_FILE), 'utf8')) as Record<string, unknown>;
    raw.customNote = 'mantido';
    writeFileSync(join(root, SYNC_FILE), `${JSON.stringify(raw, null, 2)}\n`);

    const v2 = writePlugin('0.3.0', { plan: 'template v2\n' });
    applySync(root, v2, { now: NOW });

    const after = JSON.parse(readFileSync(join(root, SYNC_FILE), 'utf8')) as Record<string, unknown>;
    expect(after.version).toBe('0.3.0');
    expect(after.projectPriority).toBe('foco');
    expect(after.goal).toBe('Fechar v5');
    expect(after.apetite).toBe(6);
    expect(after.startedAt).toBe('2026-11-20');
    expect(after.customNote).toBe('mantido');
    expect(readProjectMeta(root)).toEqual(saved);
  });

  it('writeProjectMeta valida campos estritamente e readProjectMeta aplica padrões', () => {
    expect(readProjectMeta(root)).toEqual({
      projectPriority: 'ativo',
      goal: null,
      apetite: null,
      startedAt: null,
    });
    expect(() => writeProjectMeta(root, { projectPriority: 'urgente' as never })).toThrow(/projectPriority inválido/);
    expect(() => writeProjectMeta(root, { apetite: 0 })).toThrow(/apetite/);
    expect(() => writeProjectMeta(root, { apetite: 53 })).toThrow(/apetite/);
    expect(() => writeProjectMeta(root, { apetite: 2.5 })).toThrow(/apetite/);
    expect(() => writeProjectMeta(root, { startedAt: '2026-02-30' })).toThrow(/startedAt/);
  });
});

describe('applySync com git', { timeout: 30_000 }, () => {
  let repo: string;
  afterEach(() => removeRepo(repo));

  it('instala o git hook ausente, de cada clone, sem registrá-lo no builderdev.json', () => {
    repo = makeRepo('builderdev-sync-git-');
    const v1 = writePlugin('0.2.0');
    init(repo, v1.templatesDir);
    root = repo;
    expect(states(v1)['prepare-commit-msg']).toBe('ausente');

    const { actions } = applySync(repo, v1, { now: NOW });

    expect(actions).toContainEqual(expect.stringMatching(/^criado +git hook prepare-commit-msg$/));
    expect(actions).toContainEqual(expect.stringMatching(/^criado +git hook commit-msg$/));
    expect(states(v1)['prepare-commit-msg']).toBe('atual');
    expect(states(v1)['commit-msg']).toBe('atual');
    expect(Object.keys(readSyncRecord(repo)!.managed)).toEqual([TEMPLATE_FILE]);
  });
});

describe('builderdev sync pelo CLI', { timeout: 30_000 }, () => {
  let cliDir: string;
  let cli: BuiltCli;

  // O CLI acha templates/ e .claude-plugin/ um nível acima de onde está, como o dist/ do plugin.
  beforeAll(() => {
    cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
    cli = buildCli(cliDir);
    cpSync(join(pluginTemplatesDir(), '..', '.claude-plugin'), join(cliDir, '.claude-plugin'), { recursive: true });
  });

  afterAll(() => {
    rmSync(cliDir, { recursive: true, force: true });
  });

  it('--check sai com 0 só com atual e editado, e com 1 quando há o que atualizar', () => {
    init(root);
    writeFileSync(join(root, TEMPLATE_FILE), 'template do projeto\n');

    const edited = runCli(cli, root, 'sync', '--check');
    expect(edited.status).toBe(0);
    expect(edited.stdout).toMatch(/\.dev\/templates\/plan\.md +editado +mantido: a edição é do projeto/);
    expect(edited.stdout.trim().split('\n').at(-1)).toBe('tudo em dia');

    writeFileSync(join(root, '.gitignore'), '');
    const missing = runCli(cli, root, 'sync', '--check', '--json');
    expect(missing.status).toBe(1);
    expect(JSON.parse(missing.stdout).items).toContainEqual(expect.objectContaining({ key: '.gitignore', state: 'ausente' }));

    expect(runCli(cli, root, 'sync').status).toBe(0);
    expect(runCli(cli, root, 'sync', '--check').status).toBe(0);
  });

  it('sem .dev/ pede o init; --check com --keep é erro de uso', () => {
    expect(runCli(cli, root, 'sync')).toMatchObject({ status: 1, stderr: expect.stringContaining('rode builderdev init') });
    init(root);
    expect(runCli(cli, root, 'sync', '--check', '--keep-all').status).toBe(2);
  });
});
