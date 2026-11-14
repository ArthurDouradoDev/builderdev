// Edição da meta do plano (`priority` e `target`): intenção que o humano muda pelo painel. Mexe só nas linhas dos dois
// campos, preservando o resto do arquivo byte a byte (comentários, ordem, BOM e fim de linha).
import { readFileSync, writeFileSync } from 'node:fs';
import { ProjectError } from './find';
import { PRIORITIES, lintPlanSource, planDate, type Problem } from './lint';

export type MetaField = 'priority' | 'target';

/** `undefined` deixa o campo como está; `null` ou texto vazio remove a linha. */
export type MetaPatch = Partial<Record<MetaField, string | null>>;

export interface MetaResult {
  /** O arquivo mudou. */
  changed: boolean;
  priority: string | null;
  target: string | null;
}

const FIELDS: MetaField[] = ['priority', 'target'];

/**
 * Grava `priority` e `target` no frontmatter do plano em `path`. Campo presente tem só o valor trocado (o comentário
 * no fim da linha fica); campo comentado, como no template (`# target: AAAA-MM-DD`), ganha a linha de verdade logo
 * abaixo do comentário; campo ausente entra antes de `phases:`. Valor inválido, ou resultado com erro de lint que o
 * arquivo não tinha, lança `ProjectError` sem gravar.
 */
export function setPlanMeta(path: string, patch: MetaPatch): MetaResult {
  const original = readFileSync(path, 'utf8');
  const next = applyMeta(original, patch);
  const changed = next !== original;
  if (changed) {
    const before = errorKeys(lintPlanSource(original));
    const added = lintPlanSource(next).filter((p) => p.severity === 'erro' && !before.has(key(p)));
    if (added.length) throw new ProjectError(`a meta não foi gravada: ${added.map((p) => p.message).join('; ')}`);
    writeFileSync(path, next);
  }
  return { changed, ...readMeta(next) };
}

/** O texto de `source` com o `patch` aplicado; lança `ProjectError` com valor inválido ou sem frontmatter. */
export function applyMeta(source: string, patch: MetaPatch): string {
  const bom = source.startsWith('﻿') ? '﻿' : '';
  const text = source.slice(bom.length);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') throw new ProjectError('o plano não começa com o frontmatter (---)');
  let close = lines.findIndex((l, i) => i > 0 && (l.trim() === '---' || l.trim() === '...'));
  if (close < 0) throw new ProjectError('o frontmatter do plano não fecha (---)');

  for (const field of FIELDS) {
    if (!(field in patch) || patch[field] === undefined) continue;
    const value = normalize(field, patch[field]);
    const active = new RegExp(`^${field}[ \\t]*:`);
    const at = lines.findIndex((l, i) => i > 0 && i < close && active.test(l));
    if (at >= 0) {
      if (value === null) {
        lines.splice(at, 1);
        close--;
      } else {
        // Troca só o valor; um comentário no fim da linha (` # ...`) fica.
        const comment = /\s+#.*$/.exec(lines[at]!.slice(lines[at]!.indexOf(':') + 1))?.[0] ?? '';
        lines[at] = `${field}: ${value}${comment}`;
      }
      continue;
    }
    if (value === null) continue;
    const commented = lines.findIndex((l, i) => i > 0 && i < close && new RegExp(`^#[ \\t]*${field}[ \\t]*:`).test(l));
    const phases = lines.findIndex((l, i) => i > 0 && i < close && /^phases[ \t]*:/.test(l));
    const insertAt = commented >= 0 ? commented + 1 : phases >= 0 ? phases : close;
    lines.splice(insertAt, 0, `${field}: ${value}`);
    close++;
  }
  return bom + lines.join(eol);
}

/** Valor validado do campo; `null` para remover. */
function normalize(field: MetaField, raw: string | null | undefined): string | null {
  const value = typeof raw === 'string' ? raw.trim() : raw;
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new ProjectError(`${field} deve ser texto`);
  if (field === 'priority') {
    if (!(PRIORITIES as readonly string[]).includes(value)) throw new ProjectError(`priority "${value}" fora dos valores aceitos: ${PRIORITIES.join(', ')}`);
    return value;
  }
  if (planDate(value) === null) throw new ProjectError(`target "${value}" não é uma data válida: use AAAA-MM-DD`);
  return value;
}

/** `priority` e `target` como estão no texto (só as linhas de primeiro nível do frontmatter). */
function readMeta(source: string): Pick<MetaResult, 'priority' | 'target'> {
  const lines = source.replace(/^﻿/, '').split(/\r?\n/);
  const close = lines.findIndex((l, i) => i > 0 && (l.trim() === '---' || l.trim() === '...'));
  const read = (field: MetaField) => {
    const line = lines.slice(1, close).find((l) => new RegExp(`^${field}[ \\t]*:`).test(l));
    const value = line?.slice(line.indexOf(':') + 1).replace(/\s+#.*$/, '').trim().replace(/^["']|["']$/g, '');
    return value || null;
  };
  return { priority: read('priority'), target: read('target') };
}

const key = (p: Problem) => `${p.code}\0${p.message}`;
const errorKeys = (problems: Problem[]) => new Set(problems.filter((p) => p.severity === 'erro').map(key));
