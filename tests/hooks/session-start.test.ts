import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hooksDir, installHook, installHooks, uninstallHook } from '../../src/git/hooks-install';
import { CONTEXT_MAX, awaitingLine, buildContext, sessionStart } from '../../src/hooks/session-start';
import { init } from '../../src/init';
import { NOTES_DIR } from '../../src/plan/notes';
import { startPhase, stuckState } from '../../src/state';
import { SYNC_FILE, currentPlugin } from '../../src/sync';
import { buildCli, runHook, type BuiltCli } from '../helpers/cli';
import { type PhaseSpec, commit, git, makeRepo, planSource, removeRepo, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const fixture = (rel: string) => fileURLToPath(new URL(`../fixtures/memory/projeto/.dev/${rel}`, import.meta.url));

let cliDir: string;
let cli: BuiltCli;
let root: string;

beforeAll(() => {
  cliDir = mkdtempSync(join(tmpdir(), 'builderdev-cli-'));
  cli = buildCli(cliDir);
});

afterAll(() => {
  rmSync(cliDir, { recursive: true, force: true });
});

afterEach(() => {
  removeRepo(root);
});

const PHASES = [
  { id: 'f1', title: 'Primeira' },
  { id: 'f2', title: 'Segunda', files: ['src/f2.ts', 'tests/f2/'], verify: ['npm run typecheck', 'npx vitest run tests/f2'] },
];

/** Projeto BuilderDev com plano, f1 concluída, f2 ativa, 2 entradas em cada trilha e uma mudança não commitada. */
function setupProject(prefix = 'builderdev-session-'): string {
  const dir = makeRepo(prefix);
  init(dir);
  writePlan(dir, 'demo', planSource('demo', PHASES));
  for (const rel of ['errors/viewshed-crs-metrico.md', 'errors/pywebview-thread-ui.md', 'memory/ponte-js-python.md', 'memory/camadas-reprojetadas-na-carga.md']) {
    copyFileSync(fixture(rel), join(dir, '.dev', rel));
  }
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src/f2.ts'), 'export const a = 1;\n');
  git(dir, 'add', '-A');
  commit(dir, 'feat: primeira fase', 'demo/f1');
  // O init grava o approval_since: a f1 só fica concluída com a aprovação.
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'chore: aprova demo/f1', '--trailer', 'Plan-Approve: demo/f1');
  writeFileSync(join(dir, 'src/f2.ts'), 'export const a = 2;\nexport const b = 3;\n');
  startPhase(dir, 'demo/f2');
  return dir;
}

const metrics = (dir: string) =>
  readFileSync(join(dir, '.dev/.local/metrics.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe('hook SessionStart', { timeout: 30_000 }, () => {
  beforeEach(() => {
    root = setupProject();
  });

  it('entrada JSON via stdin produz o additionalContext com o estado do projeto', () => {
    installHooks(root);
    const input = { session_id: 'sessao-1', cwd: root, hook_event_name: 'SessionStart', source: 'startup', transcript_path: join(root, 't.jsonl') };

    const result = runHook(cli, root, 'session-start', input);

    expect(result).toMatchObject({ status: 0, stderr: '' });
    const output = JSON.parse(result.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(Object.keys(output)).toEqual(['hookSpecificOutput']);
    expect(output.hookSpecificOutput.hookEventName).toBe('SessionStart');

    const lines = output.hookSpecificOutput.additionalContext.split('\n');
    expect(lines.slice(0, 6)).toEqual([
      '[builderdev] branch main · fase ativa demo/f2 - Segunda',
      'Skills da fase: testes → checklist (testes.md)',
      'Objetivo: Texto exclusivo da f2.',
      'Arquivos: src/f2.ts, tests/f2/',
      'Verificação: npm run typecheck · npx vitest run tests/f2',
      'Detalhes da fase: builderdev brief',
    ]);
    expect(lines[6]).toBe('Últimos commits:');
    expect(lines[7]).toMatch(/^ {2}[0-9a-f]{7,} chore: aprova demo\/f1$/);
    expect(lines[8]).toMatch(/^ {2}[0-9a-f]{7,} feat: primeira fase$/);
    expect(lines[9]).toBe('Mudanças não commitadas (git diff --stat):');
    expect(lines[10]).toMatch(/src\/f2\.ts \| 3 /);
    expect(lines).toContain('Memória (2 entradas, .dev/memory/index.md):');
    expect(lines).toContain('Erros (2 entradas, .dev/errors/index.md):');
    expect(lines).toContain(
      '- [viewshed-crs-metrico](viewshed-crs-metrico.md) · bug/dados · geom · crs, viewshed - Viewshed exige CRS métrico; em graus a máscara sai deslocada',
    );
    // O texto das outras fases e o resto do plano ficam de fora.
    expect(output.hookSpecificOutput.additionalContext).not.toContain('exclusivo da f1');

    // Índices regenerados pelo hook e injeção registrada.
    expect(existsSync(join(root, '.dev/memory/index.md'))).toBe(true);
    expect(metrics(root)).toEqual([
      { evento: 'session-start', source: 'startup', caracteres: output.hookSpecificOutput.additionalContext.length, session_id: 'sessao-1', ts: expect.any(String) },
    ]);
  });

  it('source compact gera o mesmo contexto', () => {
    const startup = sessionStart(root, { source: 'startup' }).context;
    const compact = sessionStart(root, { source: 'compact' }).context;

    expect(compact).toBe(startup);
    expect(metrics(root).map((m) => m.source)).toEqual(['startup', 'compact']);
  });

  it('inclui os papéis da fase ativa sem trazer os índices de skills e referências', () => {
    writePlan(root, 'demo', planSource('demo', [PHASES[0]!, { ...PHASES[1]!, skills: ['design'], gates: ['ux'] }]));
    writeFileSync(join(root, '.dev/skills.yml'), 'design:\n  skill: frontend-design\n  why: front em React\n');
    writeFileSync(join(root, '.dev/.local/skills.md'), '- OUTRA-SKILL\n');
    writeFileSync(join(root, '.dev/refs/index.md'), '- OUTRA-REFERÊNCIA\n');
    const context = sessionStart(root, { source: 'startup' }).context;
    expect(context).toContain('Skills da fase: design → frontend-design · ux → checklist (ux.md)');
    expect(context).not.toMatch(/OUTRA-SKILL|OUTRA-REFERÊNCIA/);
    expect(context.length).toBeLessThanOrEqual(CONTEXT_MAX);
  });

  it('sem fase ativa, diz isso e ainda injeta commits e índices', () => {
    rmSync(join(root, '.dev/.local/state.json'));

    const context = sessionStart(root, { source: 'clear' }).context;

    expect(context.split('\n')[0]).toBe('[builderdev] branch main · nenhuma fase ativa (planos: builderdev status)');
    expect(context).not.toContain('Objetivo:');
    expect(context).toContain('Últimos commits:');
    expect(context).toContain('Erros (2 entradas, .dev/errors/index.md):');
  });

  it('sem o git hook prepare-commit-msg, avisa logo depois da fase ativa', () => {
    installHooks(root);
    expect(buildContext(root)).not.toContain('prepare-commit-msg');

    uninstallHook(root);
    const lines = buildContext(root).split('\n');

    expect(lines.slice(5, 7)).toEqual([
      'Detalhes da fase: builderdev brief',
      'Aviso: git hook prepare-commit-msg ausente; os commits saem sem o trailer Plan-Step (builderdev hooks install)',
    ]);
  });

  it('avisa quando a versão do projeto difere da do plugin, ou não está registrada', () => {
    installHooks(root);
    const versionLine = () => buildContext(root).split('\n').find((l) => l.includes('/builderdev:sync'));
    const plugin = currentPlugin().version;
    expect(versionLine()).toBeUndefined();

    writeFileSync(join(root, SYNC_FILE), JSON.stringify({ version: '0.0.1', synced: '2026-01-01', managed: {} }));
    expect(versionLine()).toBe(`Aviso: projeto no builderdev 0.0.1, plugin ${plugin}; /builderdev:sync compara e atualiza`);
    // Logo depois das linhas da fase.
    expect(buildContext(root).split('\n')[6]).toBe(versionLine());

    writeFileSync(join(root, SYNC_FILE), JSON.stringify({ version: null, synced: '2026-01-01', managed: {} }));
    expect(versionLine()).toContain('projeto com sincronização pendente');

    rmSync(join(root, SYNC_FILE));
    expect(versionLine()).toBe(`Aviso: projeto sem registro de versão, plugin ${plugin}; /builderdev:sync compara e atualiza`);
  });

  describe('nota de retomada', () => {
    const PREFIX = 'Nota de retomada: ';
    const writeNote = (text: string, name = 'demo--f2.md') => {
      mkdirSync(join(root, NOTES_DIR), { recursive: true });
      writeFileSync(join(root, NOTES_DIR, name), text);
    };

    it('com fase ativa, a nota entra numa linha, logo depois da verificação', () => {
      writeNote('Parou: no cálculo de folga\nPróximo: tratar plano sem meta\nTrava: nada\nConfiança: média\n');

      const lines = buildContext(root).split('\n');

      expect(lines.slice(4, 7)).toEqual([
        'Verificação: npm run typecheck · npx vitest run tests/f2',
        `${PREFIX}Parou: no cálculo de folga · Próximo: tratar plano sem meta · Trava: nada · Confiança: média`,
        'Detalhes da fase: builderdev brief',
      ]);
    });

    it('nota de 2000 caracteres é cortada em 600, com o marcador do arquivo', () => {
      writeNote(`Parou: ${'x'.repeat(2000)}\n`);

      const line = buildContext(root).split('\n').find((l) => l.startsWith(PREFIX))!;
      const note = line.slice(PREFIX.length);

      expect(note).toHaveLength(600);
      expect(note.endsWith(' [cortado: .dev/.local/notes/demo--f2.md]')).toBe(true);
    });

    it('sem fase ativa a nota é ignorada, e a de outra fase também', () => {
      writeNote('Parou: na f1\n', 'demo--f1.md');
      expect(buildContext(root)).not.toContain(PREFIX);

      writeNote('Parou: na f2\n');
      rmSync(join(root, '.dev/.local/state.json'));
      expect(buildContext(root)).not.toContain(PREFIX);
    });

    it('nota vazia não deixa linha', () => {
      writeNote('\n  \n');

      expect(buildContext(root)).not.toContain(PREFIX);
    });

    it('com índice enorme, a nota sobrevive ao corte e o total cabe no teto', () => {
      writeNote(`Parou: ${'y'.repeat(2000)}\n`);
      for (let i = 0; i < 80; i++) {
        const slug = 'entrada-' + String(i).padStart(3, '0');
        writeFileSync(
          join(root, '.dev/memory/' + slug + '.md'),
          ['---', 'track: conhecimento', 'type: padrao', 'module: modulo-' + (i % 4), 'summary: ' + 'Resumo longo da entrada para encher o índice '.repeat(2).trim() + ' ' + i, 'tags: [enchimento]', 'created: 2026-01-01', '---', '', '# ' + slug, ''].join('\n'),
        );
      }
      sessionStart(root, { source: 'startup' }); // regenera os índices

      const context = buildContext(root);

      expect(context.length).toBeLessThanOrEqual(CONTEXT_MAX);
      expect(context.split('\n').filter((l) => l.startsWith(PREFIX))).toHaveLength(1);
      expect(context.split('\n').some((l) => /^ {2}\[\+\d+ linhas: builderdev reindex\]$/.test(l))).toBe(true);
    });
  });

  describe('próximo passo e alertas de planejamento', () => {
    // Meio-dia em UTC: o mesmo dia local em qualquer fuso do Brasil à Europa.
    const NOW = new Date('2026-10-10T12:00:00Z');
    const DAY = 24 * 60 * 60 * 1000;
    const lines = (at = NOW) => buildContext(root, at).split('\n');

    /** Reescreve o plano com campos extras do frontmatter (priority, target, created). */
    function setMeta(meta: string, id = 'demo', phases: PhaseSpec[] = PHASES) {
      writePlan(root, id, planSource(id, phases).replace(/^title: .*$/m, (title) => title + '\n' + meta));
    }

    it('sem fase ativa, a segunda linha é o Próximo, com prioridade e meta', () => {
      rmSync(join(root, '.dev/.local/state.json'));
      expect(lines()[1]).toBe('Próximo: demo/f2 - Segunda');

      setMeta('priority: alta\ntarget: 2026-10-14');
      expect(lines()[1]).toBe('Próximo: demo/f2 - Segunda (alta · meta em 4 dias)');
      expect(lines().some((l) => l.startsWith('Atenção:'))).toBe(false);
    });

    it('com fase ativa, não há linha Próximo', () => {
      setMeta('priority: alta\ntarget: 2026-10-14');
      expect(buildContext(root, NOW)).not.toContain('Próximo:');
    });

    it('sem fase liberada, não há linha Próximo', () => {
      rmSync(join(root, '.dev/.local/state.json'));
      commit(root, 'feat: segunda fase', 'demo/f2');
      expect(buildContext(root, NOW)).not.toContain('Próximo:');
    });

    it('plano atrasado gera a linha Atenção, logo depois das linhas da fase', () => {
      setMeta('target: 2026-10-01');
      expect(lines().slice(5, 7)).toEqual(['Detalhes da fase: builderdev brief', 'Atenção: demo atrasado: meta 01/10']);

      rmSync(join(root, '.dev/.local/state.json'));
      expect(lines().slice(1, 3)).toEqual(['Próximo: demo/f2 - Segunda (atrasado)', 'Atenção: demo atrasado: meta 01/10']);
    });

    it('plano em risco cita previsão e meta', () => {
      // Criado em 01/10, f1 em 04/10, f2 em 07/10 e f3 em 10/10: ritmo de 3 dias por fase. A f4, a única por fazer,
      // termina em 13/10, depois da meta de 12/10.
      setMeta('created: 2026-10-01\ntarget: 2026-10-12', 'ritmo', [{ id: 'f1' }, { id: 'f2' }, { id: 'f3' }, { id: 'f4' }]);
      for (const [date, phase] of [['2026-10-04T00:00:00Z', 'f1'], ['2026-10-07T00:00:00Z', 'f2'], ['2026-10-10T00:00:00Z', 'f3']] as const) {
        process.env.GIT_COMMITTER_DATE = date;
        try {
          commit(root, 'feat: ' + phase, 'ritmo/' + phase);
        } finally {
          delete process.env.GIT_COMMITTER_DATE;
        }
      }
      expect(lines().filter((l) => l.startsWith('Atenção:'))).toEqual(['Atenção: ritmo em risco: previsão 13/10, meta 12/10']);
    });

    it('fase ativa parada: projeto sem atividade há mais de 3 dias', () => {
      const later = new Date(Date.now() + 5 * DAY + 60_000); // margem: o mtime do arquivo pode vir milissegundos à frente do relógio
      expect(lines(later)).toContain('Atenção: fase demo/f2 parada: projeto sem atividade há 5 dias');
      // Com a atividade de agora, ou com menos de 3 dias, não alerta.
      expect(buildContext(root)).not.toContain('Atenção:');
      expect(buildContext(root, new Date(Date.now() + 2 * DAY))).not.toContain('Atenção:');
    });

    it('no máximo dois alertas, na ordem atrasado, em risco, fase parada', () => {
      setMeta('target: 2026-10-01');
      setMeta('target: 2026-10-02', 'outro', [{ id: 'f1' }]);
      setMeta('target: 2026-10-03', 'terceiro', [{ id: 'f1' }]);
      const later = new Date(Date.now() + 5 * DAY + 60_000); // margem: o mtime do arquivo pode vir milissegundos à frente do relógio
      expect(lines(later).filter((l) => l.startsWith('Atenção:'))).toEqual(['Atenção: demo atrasado: meta 01/10 · outro atrasado: meta 02/10']);
    });

    it('a fase parada entra quando sobra lugar depois dos planos', () => {
      setMeta('target: 2026-10-01', 'outro', [{ id: 'f1' }]);
      const later = new Date(Date.now() + 5 * DAY + 60_000); // margem: o mtime do arquivo pode vir milissegundos à frente do relógio
      // demo não tem meta; só o plano "outro" está atrasado.
      expect(lines(later).filter((l) => l.startsWith('Atenção:'))).toEqual([
        'Atenção: outro atrasado: meta 01/10 · fase demo/f2 parada: projeto sem atividade há 5 dias',
      ]);
    });

    it('plano ilegível não tira nada da sessão', () => {
      writePlan(root, 'quebrado', '---\nid: [quebrado\n---\n# Quebrado\n');
      setMeta('target: 2026-10-01');
      expect(lines()).toContain('Atenção: demo atrasado: meta 01/10');
    });

    it('com índice enorme, o Próximo, o Atenção e o aviso de versão sobrevivem ao corte e o total cabe no teto', () => {
      rmSync(join(root, '.dev/.local/state.json'));
      setMeta('priority: alta\ntarget: 2026-10-01');
      writeFileSync(join(root, SYNC_FILE), JSON.stringify({ version: '0.0.1', synced: '2026-01-01', managed: {} }));
      for (let i = 0; i < 80; i++) {
        const slug = 'entrada-' + String(i).padStart(3, '0');
        writeFileSync(
          join(root, '.dev/memory/' + slug + '.md'),
          ['---', 'track: conhecimento', 'type: padrao', 'module: modulo-' + (i % 4), 'summary: ' + 'Resumo longo da entrada para encher o índice '.repeat(2).trim() + ' ' + i, 'tags: [enchimento]', 'created: 2026-01-01', '---', '', '# ' + slug, ''].join('\n'),
        );
      }
      sessionStart(root, { source: 'startup' }, NOW); // regenera os índices

      const context = buildContext(root, NOW);
      const out = context.split('\n');

      expect(context.length).toBeLessThanOrEqual(CONTEXT_MAX);
      expect(out[1]).toBe('Próximo: demo/f2 - Segunda (alta · atrasado)');
      expect(out[2]).toBe('Atenção: demo atrasado: meta 01/10');
      expect(out.some((l) => l.startsWith('Aviso: projeto no builderdev 0.0.1'))).toBe(true);
      // Houve corte: o índice de memória perdeu linhas.
      expect(out.some((l) => /^ {2}\[\+\d+ linhas: builderdev reindex\]$/.test(l))).toBe(true);
    });
  });

  it('hook alheio sem o bloco do builderdev também conta como ausente', () => {
    mkdirSync(hooksDir(root), { recursive: true });
    writeFileSync(join(hooksDir(root), 'prepare-commit-msg'), '#!/bin/sh\necho outro\n');

    expect(buildContext(root)).toContain('Aviso: git hook prepare-commit-msg ausente');
  });

  it('com só o prepare-commit-msg, avisa do post-commit', () => {
    installHook(root);

    const context = buildContext(root);

    expect(context).toContain('Aviso: git hook post-commit ausente; a fase entregue só deixa de estar ativa na próxima sessão (builderdev hooks install)');
    expect(context).not.toContain('prepare-commit-msg');
  });

  // Sem os git hooks instalados: é o caso que o SessionStart cobre (clone sem o hook), e os commits do teste não passam
  // pelo post-commit, que limparia o estado antes da sessão.
  describe('estado preso', { timeout: 90_000 }, () => {
    it('fase ativa já entregue: o SessionStart limpa o estado e diz isso logo na segunda linha', () => {
      const hash = commit(root, 'feat: segunda fase', 'demo/f2');

      const lines = sessionStart(root, { source: 'startup' }).context.split('\n');

      expect(existsSync(join(root, '.dev/.local/state.json'))).toBe(false);
      expect(lines.slice(0, 2)).toEqual([
        '[builderdev] branch main · nenhuma fase ativa (planos: builderdev status)',
        `Fase ativa demo/f2 encerrada: já entregue (${hash.slice(0, 7)})`,
      ]);
      expect(lines).toContain('Aguardando validação: demo/f2 (painel ou builderdev approve)');
      // Na sessão seguinte, nada mais a limpar.
      expect(stuckState(root)).toBeNull();
    });

    it('fase ativa já concluída também é limpa', () => {
      commit(root, 'feat: segunda fase', 'demo/f2');
      git(root, 'commit', '-q', '--allow-empty', '-m', 'chore: aprova demo/f2', '--trailer', 'Plan-Approve: demo/f2');

      expect(sessionStart(root, { source: 'startup' }).context).toContain('Fase ativa demo/f2 encerrada: já concluída');
      expect(existsSync(join(root, '.dev/.local/state.json'))).toBe(false);
    });

    it('com nota de rejeição, o estado permanece', () => {
      commit(root, 'feat: segunda fase', 'demo/f2');
      mkdirSync(join(root, NOTES_DIR), { recursive: true });
      writeFileSync(join(root, NOTES_DIR, 'demo--f2.md'), 'Rejeitada: o gráfico não aparece\n');

      const context = sessionStart(root, { source: 'startup' }).context;

      expect(existsSync(join(root, '.dev/.local/state.json'))).toBe(true);
      expect(context).not.toContain('encerrada');
    });

    it('fase ativa sem entrega, ou reaberta depois da entrega, permanece', () => {
      expect(stuckState(root)).toBeNull();

      commit(root, 'feat: segunda fase', 'demo/f2');
      // Correção: a fase é ativada de novo depois da entrega (data do commit em segundos; o start vem depois).
      startPhase(root, 'demo/f2', { now: new Date(Date.now() + 2000) });
      expect(sessionStart(root, { source: 'startup' }).context).not.toContain('encerrada');
      expect(existsSync(join(root, '.dev/.local/state.json'))).toBe(true);
    });
  });

  it('teto de 8.000 caracteres: corta o diff primeiro e depois o índice mais longo', () => {
    // 15 arquivos alterados: o diff --stat já vem resumido a 10 linhas.
    for (let i = 0; i < 15; i++) writeFileSync(join(root, `src/arquivo-${String(i).padStart(2, '0')}.ts`), 'x\n');
    git(root, 'add', '-A');
    commit(root, 'chore: arquivos');
    for (let i = 0; i < 15; i++) writeFileSync(join(root, `src/arquivo-${String(i).padStart(2, '0')}.ts`), 'y\n');
    // 80 entradas de memória com summary longo: o índice sozinho passa de 8.000 caracteres.
    for (let i = 0; i < 80; i++) {
      const slug = `entrada-${String(i).padStart(3, '0')}`;
      writeFileSync(
        join(root, `.dev/memory/${slug}.md`),
        ['---', 'track: conhecimento', 'type: padrao', `module: modulo-${i % 4}`, `summary: ${'Resumo longo da entrada para encher o índice '.repeat(2).trim()} ${i}`, 'tags: [enchimento]', 'created: 2026-01-01', '---', '', `# ${slug}`, ''].join('\n'),
      );
    }
    sessionStart(root, { source: 'startup' }); // regenera os índices

    const context = buildContext(root);
    const lines = context.split('\n');

    expect(context.length).toBeLessThanOrEqual(CONTEXT_MAX);
    // Diff cortado por inteiro: o título fica, seguido só do marcador.
    const diffAt = lines.indexOf('Mudanças não commitadas (git diff --stat):');
    expect(lines[diffAt + 1]).toBe('  [+10 linhas: git diff --stat]');
    // Índice de memória (o mais longo) cortado com marcador; o de erros, inteiro.
    const memoryAt = lines.indexOf('Memória (82 entradas, .dev/memory/index.md):');
    const marker = lines.findIndex((l) => /^ {2}\[\+\d+ linhas: builderdev reindex\]$/.test(l));
    expect(marker).toBeGreaterThan(memoryAt + 1);
    const shown = marker - memoryAt - 1;
    expect(lines[marker]).toBe(`  [+${82 - shown} linhas: builderdev reindex]`);
    const errorsAt = lines.indexOf('Erros (2 entradas, .dev/errors/index.md):');
    expect(lines.slice(errorsAt + 1)).toHaveLength(2);
    // O corte para assim que cabe: uma linha a mais passaria do teto.
    expect(context.length + 200).toBeGreaterThan(CONTEXT_MAX);
  });
});

describe('hook SessionStart fora de projeto BuilderDev e com espaço no caminho', { timeout: 30_000 }, () => {
  it('projeto sem .dev/ não produz saída nem arquivos', () => {
    root = makeRepo('builderdev-sem-dev-');
    commit(root, 'chore: inicial');

    const result = runHook(cli, root, 'session-start', { cwd: root, hook_event_name: 'SessionStart', source: 'startup' });

    expect(result).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(existsSync(join(root, '.dev'))).toBe(false);
  });

  it('caminho com espaço funciona de ponta a ponta', () => {
    root = setupProject('builderdev com espaço-');

    const result = runHook(cli, join(root, 'src'), 'session-start', { cwd: join(root, 'src'), hook_event_name: 'SessionStart', source: 'resume' });

    expect(result.status).toBe(0);
    const context = (JSON.parse(result.stdout) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;
    expect(context.split('\n')[0]).toBe('[builderdev] branch main · fase ativa demo/f2 - Segunda');
    expect(metrics(root)).toHaveLength(1);
  });

  it('entrada vazia ou inválida no stdin não quebra o hook', () => {
    root = setupProject();

    const result = runHook(cli, root, 'session-start', 'não é json');

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toHaveProperty('hookSpecificOutput.additionalContext');
  });
});

describe('fases aguardando validação', { timeout: 30_000 }, () => {
  beforeEach(() => {
    root = setupProject('builderdev-session-awaiting-');
  });

  it('a fase entregue aparece numa linha, com onde validar', () => {
    commit(root, 'feat: segunda fase', 'demo/f2');
    expect(buildContext(root).split('\n')).toContain('Aguardando validação: demo/f2 (painel ou builderdev approve)');
  });

  it('awaitingLine agrupa por plano sem repetir o nome', () => {
    expect(awaitingLine([])).toBeNull();
    expect(awaitingLine(['v4-autonomia/f1', 'v4-autonomia/f2', 'outro/f3'])).toBe(
      'Aguardando validação: v4-autonomia/f1, f2 · outro/f3 (painel ou builderdev approve)',
    );
  });
});
