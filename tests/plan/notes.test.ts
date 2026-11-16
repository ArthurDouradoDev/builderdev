import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  NOTE_INJECT_MAX,
  NOTE_LINE_MAX,
  NOTES_DIR,
  injectableNote,
  isNotePath,
  lintNote,
  lintNotes,
  mergeNotes,
  noteHeadline,
  notePath,
  notesFor,
  parsePhaseNotes,
  parseResumeNote,
  readResumeNote,
} from '../../src/plan/notes';
import { git, makeRepo, removeRepo, useIsolatedGit } from '../helpers/repo';

useIsolatedGit();

describe('parsePhaseNotes', () => {
  it('lê as três linhas do corpo do commit, antes do trailer', () => {
    const body = [
      'feat: painel',
      '',
      'Feito: varredura e cards com git; cache ficou de fora (580 ms com 14 projetos)',
      'Desvios: gitAsync ganhou env para o teste do upstream',
      'Pendente: tema escuro do grafo com contraste baixo nas arestas',
      'Plan-Step: v2/f1',
    ].join('\n');

    expect(parsePhaseNotes(body)).toEqual({
      done: 'varredura e cards com git; cache ficou de fora (580 ms com 14 projetos)',
      deviations: 'gitAsync ganhou env para o teste do upstream',
      pending: 'tema escuro do grafo com contraste baixo nas arestas',
    });
  });

  it('linha omitida fica de fora do resultado', () => {
    const notes = parsePhaseNotes('feat: x\n\nFeito: só isto\nPlan-Step: a/f1');

    expect(notes).toEqual({ done: 'só isto' });
    expect(Object.keys(notes)).toEqual(['done']);
  });

  it('aceita Desvio no singular e não diferencia maiúsculas', () => {
    expect(parsePhaseNotes('desvio: mudou o nome\nPENDENTE: a doc\nfeito:   o código  ')).toEqual({
      deviations: 'mudou o nome',
      pending: 'a doc',
      done: 'o código',
    });
  });

  it('corpo sem notas devolve vazio, e linha com rótulo mas sem texto não conta', () => {
    expect(parsePhaseNotes('feat: x\n\nSó um corpo qualquer.\nPlan-Step: a/f1')).toEqual({});
    expect(parsePhaseNotes('Feito:\nDesvios:   \n')).toEqual({});
    expect(parsePhaseNotes('')).toEqual({});
  });

  it('só vale a linha que começa pelo rótulo, e a primeira de cada tipo', () => {
    const notes = parsePhaseNotes('texto: Feito: não é nota\n  Pendente: indentada\nFeito: a primeira\nFeito: a segunda');

    expect(notes).toEqual({ done: 'a primeira' });
  });

  it('linha com mais de 200 caracteres é cortada na leitura, com reticências', () => {
    const long = 'x'.repeat(NOTE_LINE_MAX + 50);
    const { done } = parsePhaseNotes(`Feito: ${long}`);

    expect(done).toHaveLength(NOTE_LINE_MAX);
    expect(done!.endsWith('…')).toBe(true);
    expect(parsePhaseNotes(`Feito: ${'y'.repeat(NOTE_LINE_MAX)}`).done).toHaveLength(NOTE_LINE_MAX);
    expect(parsePhaseNotes(`Feito: ${'y'.repeat(NOTE_LINE_MAX)}`).done!.endsWith('…')).toBe(false);
  });

  it('aceita fim de linha CRLF', () => {
    expect(parsePhaseNotes('Feito: a\r\nPendente: b\r\n')).toEqual({ done: 'a', pending: 'b' });
  });

  it('lê a quarta linha, Validado, junto das outras três', () => {
    const body = ['feat: x', '', 'Feito: a', 'Desvios: b', 'Pendente: c', 'Validado: 3/3 auto; 2 para o humano', 'Plan-Step: a/f1'].join('\n');

    expect(parsePhaseNotes(body)).toEqual({ done: 'a', deviations: 'b', pending: 'c', validated: '3/3 auto; 2 para o humano' });
    expect(parsePhaseNotes('VALIDADO: 1/1 auto')).toEqual({ validated: '1/1 auto' });
  });

  it('sem Validado, as outras três continuam lidas', () => {
    expect(parsePhaseNotes('Feito: a\nDesvios: b\nPendente: c')).toEqual({ done: 'a', deviations: 'b', pending: 'c' });
  });

  it('lê Auditoria como quinta linha da nota, também com CRLF', () => {
    const body = ['Feito: a', 'Desvios: b', 'Pendente: c', 'Validado: 2/2 auto', 'Auditoria: seguranca ok · design 2 achados'].join('\r\n');
    expect(parsePhaseNotes(body)).toEqual({
      done: 'a', deviations: 'b', pending: 'c', validated: '2/2 auto', audit: 'seguranca ok · design 2 achados',
    });
    expect(parsePhaseNotes('Auditoria:  \n')).toEqual({});
  });
});

describe('mergeNotes', () => {
  it('só mantém Auditoria da última entrega', () => {
    expect(mergeNotes([{ done: 'ajuste' }, { audit: 'seguranca ok' }])).toEqual({ done: 'ajuste' });
    expect(mergeNotes([{ audit: 'seguranca 1 achado' }, { audit: 'seguranca ok' }])).toEqual({ audit: 'seguranca 1 achado' });
  });
  it('de cada tipo vale a nota do commit mais recente que a tem', () => {
    // O primeiro da lista é o commit mais recente.
    expect(mergeNotes([{ done: 'ajuste' }, { done: 'original', pending: 'a doc' }, {}])).toEqual({ done: 'ajuste', pending: 'a doc' });
    expect(mergeNotes([])).toEqual({});
    expect(mergeNotes([{ done: 'ajuste' }, { validated: '2/2 auto' }])).toEqual({ done: 'ajuste', validated: '2/2 auto' });
  });
});

describe('notesFor', { timeout: 60_000 }, () => {
  // 250 commits de uma vez (um `git commit` por vez levaria minutos no Windows): os pares têm notas e os ímpares, não.
  const COUNT = 250;
  let root: string;
  let hashes: string[];

  beforeAll(() => {
    root = makeRepo('builderdev-notes-');
    let stream = '';
    for (let i = 0; i < COUNT; i++) {
      const message = i % 2 ? `feat: commit ${i}` : `feat: commit ${i}\n\nFeito: entrega ${i}\nPendente: item ${i}\n\nPlan-Step: p/f${i}`;
      stream += `commit refs/heads/main\ncommitter Teste <teste@example.com> ${1_767_225_600 + i * 3600} +0000\ndata ${Buffer.byteLength(message)}\n${message}\n\n`;
    }
    execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input: stream });
    hashes = git(root, 'rev-list', '--reverse', 'main').trim().split('\n');
  }, 60_000);

  afterAll(() => {
    removeRepo(root);
  });

  it('lê os corpos de 250 commits (dois lotes) e só devolve os que têm nota', () => {
    const notes = notesFor(root, hashes);

    expect(notes.size).toBe(COUNT / 2);
    expect(notes.get(hashes[0]!)).toEqual({ done: 'entrega 0', pending: 'item 0' });
    expect(notes.get(hashes[200]!)).toEqual({ done: 'entrega 200', pending: 'item 200' });
    expect(notes.get(hashes[248]!)).toEqual({ done: 'entrega 248', pending: 'item 248' });
    expect(notes.has(hashes[1]!)).toBe(false);
  });

  it('hash inexistente fica de fora, sem erro e sem derrubar os demais', () => {
    const missing = '0123456789abcdef0123456789abcdef01234567';

    expect(notesFor(root, [hashes[2]!, missing, hashes[4]!])).toEqual(
      new Map([
        [hashes[2]!, { done: 'entrega 2', pending: 'item 2' }],
        [hashes[4]!, { done: 'entrega 4', pending: 'item 4' }],
      ]),
    );
    expect(notesFor(root, [missing]).size).toBe(0);
    expect(notesFor(root, []).size).toBe(0);
  });
});

describe('parseResumeNote', () => {
  const FULL = ['Parou: no cálculo de folga', 'Próximo: tratar plano sem meta', 'Trava: não sei se plano sem meta entra na lista', 'Confiança: média'].join('\n');

  it('lê os quatro rótulos', () => {
    expect(parseResumeNote(FULL)).toEqual({
      stopped: 'no cálculo de folga',
      next: 'tratar plano sem meta',
      blocker: 'não sei se plano sem meta entra na lista',
      rejected: null,
      confidence: 'media',
      text: FULL,
    });
  });

  it.each([
    ['Confiança: alta', 'alta'],
    ['confianca: Média, mas falta o verify', 'media'],
    ['CONFIANÇA: baixa', 'baixa'],
    ['Confiança: talvez', null],
  ])('%s -> %s', (line, expected) => {
    expect(parseResumeNote(`Parou: aqui\n${line}`)!.confidence).toBe(expected);
  });

  it('Trava "nada" não é trava, e rótulo ausente vira null', () => {
    for (const none of ['nada', 'Nada.', 'nenhuma', '-', 'sem bloqueio']) {
      expect(parseResumeNote(`Parou: aqui\nTrava: ${none}`)!.blocker).toBeNull();
    }
    expect(parseResumeNote('Parou: aqui')).toMatchObject({ next: null, blocker: null, confidence: null });
  });

  it('nota sem rótulos: a primeira linha é onde parou', () => {
    const note = parseResumeNote('\nEstava no teste do grafo.\nFalta o tema escuro.\n')!;

    expect(note.stopped).toBe('Estava no teste do grafo.');
    expect(noteHeadline(note)).toBe('Estava no teste do grafo.');
  });

  it('sem Parou, o título cai para o próximo passo', () => {
    const note = parseResumeNote('Próximo: rodar o verify')!;

    expect(note.stopped).toBe('');
    expect(noteHeadline(note)).toBe('rodar o verify');
  });

  it('vazio ou só espaço é nenhuma nota', () => {
    expect(parseResumeNote('')).toBeNull();
    expect(parseResumeNote(' \n\t\n')).toBeNull();
  });
});

describe('injectableNote', () => {
  it('numa linha só, com as linhas da nota separadas por " · "', () => {
    expect(injectableNote({ text: 'Parou: a\nPróximo: b\n\nConfiança: alta\n' }, notePath('p', 'f1'))).toBe('Parou: a · Próximo: b · Confiança: alta');
  });

  it('nota de 2000 caracteres é cortada em 600, contando o marcador', () => {
    const path = notePath('plano', 'f2');
    const out = injectableNote({ text: `Parou: ${'a'.repeat(2000)}` }, path);

    expect(out).toHaveLength(NOTE_INJECT_MAX);
    expect(out.endsWith(` [cortado: ${path}]`)).toBe(true);
    expect(out).not.toContain('\n');
  });

  it('nota de exatamente 600 caracteres passa inteira', () => {
    const text = `Parou: ${'a'.repeat(NOTE_INJECT_MAX - 7)}`;

    expect(injectableNote({ text }, 'x.md')).toBe(text);
  });
});

describe('arquivos da nota de retomada', () => {
  let root: string;
  const write = (name: string, text: string) => {
    mkdirSync(join(root, NOTES_DIR), { recursive: true });
    writeFileSync(join(root, NOTES_DIR, name), text);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'builderdev notas '));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('o caminho é .dev/.local/notes/<plano>--<fase>.md', () => {
    expect(notePath('v3-planejamento', 'f5')).toBe('.dev/.local/notes/v3-planejamento--f5.md');
  });

  it('readResumeNote lê o arquivo da fase; sem arquivo ou vazio, null', () => {
    expect(readResumeNote(root, 'p', 'f1')).toBeNull();
    write('p--f1.md', 'Parou: no teste\nConfiança: alta\n');
    write('p--f2.md', '\n');

    expect(readResumeNote(root, 'p', 'f1')).toMatchObject({ stopped: 'no teste', confidence: 'alta' });
    expect(readResumeNote(root, 'p', 'f2')).toBeNull();
    expect(readResumeNote(root, 'p', 'f3')).toBeNull();
  });

  it('lint: até 8 linhas passa; 9 dá o aviso note-too-long; linhas vazias no fim não contam', () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Linha ${i + 1}`).join('\n');

    expect(lintNote(`${lines(8)}\n\n\n`)).toEqual([]);
    expect(lintNote(lines(9))).toEqual([expect.objectContaining({ line: 9, severity: 'aviso', code: 'note-too-long' })]);
  });

  it('lintNotes percorre a pasta e devolve um relatório por arquivo, só com .md', () => {
    write('p--f1.md', 'Parou: ok\n');
    write('p--f9.md', Array.from({ length: 12 }, (_, i) => `L${i}`).join('\n'));
    write('rascunho.txt', 'x\n'.repeat(30));

    const reports = lintNotes(root);

    expect(reports.map((r) => [r.file.replace(/\\/g, '/').split('/').pop(), r.problems.map((p) => p.code)])).toEqual([
      ['p--f1.md', []],
      ['p--f2.md', []],
      ['p--f9.md', ['note-too-long']],
    ]);
    expect(lintNotes(join(root, 'sem-notas'))).toEqual([]);
  });

  it('isNotePath reconhece o arquivo pela pasta, com / ou \\', () => {
    expect(isNotePath('C:\\proj\\.dev\\.local\\notes\\p--f1.md')).toBe(true);
    expect(isNotePath('/proj/.dev/.local/notes/p--f1.md')).toBe(true);
    expect(isNotePath('.dev/.local/notes/p--f1.md')).toBe(true);
    expect(isNotePath('/proj/.dev/plans/p.md')).toBe(false);
    expect(isNotePath('/proj/.dev/.local/notes/p--f1.txt')).toBe(false);
  });
});
