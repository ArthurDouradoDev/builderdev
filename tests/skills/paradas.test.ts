import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Regra de autonomia (CONCEPCAO §4.4): a skill só espera o usuário num ponto marcado
// com `**Parada (<motivo>):**`, com um dos quatro motivos aceitos, e dentro do orçamento.

const skillsDir = fileURLToPath(new URL('../../skills/', import.meta.url));
const MOTIVOS = ['irreversivel', 'negocio', 'gosto', 'contradicao'];
const STOP_WORDS = /\b(espere|aguarde|pergunte)\b/i;
const MARKER = '**Parada (';

/** Máximo de paradas por skill, somando os arquivos auxiliares da pasta. */
const BUDGET: Record<string, number> = { setup: 2, sync: 1, plan: 3, wrap: 0, recall: 0, panorama: 0 };

function markdownFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}

/** Parágrafos separados por linha em branco; item de lista conta como parágrafo próprio. */
function paragraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n|\n(?=\s*(?:[-*]|\d+\.) )/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Palavras de espera fora de um parágrafo com o marcador. */
export function looseStops(text: string): string[] {
  return paragraphs(text).filter((p) => STOP_WORDS.test(p) && !p.includes(MARKER));
}

/** Motivos de cada marcador do texto, na ordem. */
export function stopReasons(text: string): string[] {
  return [...text.matchAll(/\*\*Parada \(([^)]*)\):\*\*/g)].map((m) => m[1]!);
}

const files = markdownFiles(skillsDir);
const skillOf = (path: string) => relative(skillsDir, path).split(/[\\/]/)[0]!;

describe('paradas declaradas nas skills', () => {
  it('acha os arquivos das seis skills', () => {
    expect(new Set(files.map(skillOf))).toEqual(new Set(Object.keys(BUDGET)));
  });

  it.each(files.map((f) => [relative(skillsDir, f), f]))('%s: espera só dentro de um marcador de parada', (_, file) => {
    expect(looseStops(readFileSync(file, 'utf8'))).toEqual([]);
  });

  it.each(files.map((f) => [relative(skillsDir, f), f]))('%s: todo marcador usa um dos quatro motivos', (_, file) => {
    const text = readFileSync(file, 'utf8');
    expect(stopReasons(text).filter((r) => !MOTIVOS.includes(r))).toEqual([]);
    // Marcador escrito de outro jeito (sem os dois-pontos, sem negrito) não conta como parada.
    expect(text.split(MARKER).length - 1).toBe(stopReasons(text).length);
  });

  it.each(Object.entries(BUDGET))('%s: no máximo %i parada(s)', (skill, max) => {
    const count = files.filter((f) => skillOf(f) === skill).reduce((n, f) => n + stopReasons(readFileSync(f, 'utf8')).length, 0);
    expect(count).toBeLessThanOrEqual(max);
  });
});

describe('detector de paradas', () => {
  it('acusa "espere a resposta" solto e aceita dentro do marcador', () => {
    expect(looseStops('Mostre a lista.\n\nEspere a resposta.')).toEqual(['Espere a resposta.']);
    expect(looseStops('**Parada (negocio):** pergunte o público. Espere a resposta.')).toEqual([]);
  });

  it('separa itens de lista: o marcador num item não cobre o vizinho', () => {
    const text = '1. **Parada (gosto):** mostre as opções.\n2. Pergunte a cor.';
    expect(looseStops(text)).toEqual(['2. Pergunte a cor.']);
  });

  it('não confunde substantivo e particípio com o verbo', () => {
    expect(looseStops('Aplique a pergunta do critério. O resultado esperado é curto. Responda às perguntas.')).toEqual([]);
  });

  it('lê os motivos dos marcadores', () => {
    expect(stopReasons('**Parada (irreversivel):** a\n\n**Parada (pressa):** b')).toEqual(['irreversivel', 'pressa']);
  });
});
