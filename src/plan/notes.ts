// Notas que a IA escreve: as linhas do commit que fecha uma fase (Feito, Desvios, Pendente, Validado, Auditoria) e a nota local de
// retomada da fase ativa. O texto é da IA; aqui ficam só o formato, o tamanho e onde ler e gravar.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { git, gitAsync } from '../git/log';
import type { FileReport, Problem } from './lint';

/** Caracteres de cada linha de nota do commit; o que passar disso é cortado na leitura. */
export const NOTE_LINE_MAX = 200;
/** Linhas da nota de retomada; o `lint` avisa de nota maior. */
export const NOTE_MAX_LINES = 8;
/** Caracteres da nota de retomada que o `SessionStart` injeta. */
export const NOTE_INJECT_MAX = 600;
/** Notas de retomada ficam fora do git, ao lado do estado da fase ativa. */
export const NOTES_DIR = '.dev/.local/notes';

export interface PhaseNotes {
  /** `Feito:` o que foi feito. */
  done?: string;
  /** `Desvios:` (ou `Desvio:`) o que mudou em relação ao plano. */
  deviations?: string;
  /** `Pendente:` o que ficou para depois. */
  pending?: string;
  /** `Validado:` o que a IA conferiu do checklist e o que ficou para o humano, por exemplo `3/3 auto; 2 para o humano`. */
  validated?: string;
  /** `Auditoria:` resultado dos portões da fase, um por portão. */
  audit?: string;
}

/** Prefixos das linhas de nota no corpo do commit, na ordem em que aparecem. */
export const NOTE_PREFIXES = [
  { key: 'done', label: 'Feito', hint: 'o que foi feito' },
  { key: 'deviations', label: 'Desvios', hint: 'o que mudou em relação ao plano' },
  { key: 'pending', label: 'Pendente', hint: 'o que ficou para depois' },
  { key: 'validated', label: 'Validado', hint: 'itens (auto) conferidos; quantos ficam para o humano' },
  { key: 'audit', label: 'Auditoria', hint: 'resultado de cada portão, ex.: seguranca ok · design 2 achados' },
] as const satisfies ReadonlyArray<{ key: keyof PhaseNotes; label: string; hint: string }>;

const NOTE_LINE = /^(feito|desvios?|pendente|validado|auditoria):[ \t]*(.*\S)[ \t]*$/i;
const NOTE_KEY: Record<string, keyof PhaseNotes> = {
  feito: 'done',
  desvio: 'deviations',
  desvios: 'deviations',
  pendente: 'pending',
  validado: 'validated',
  auditoria: 'audit',
};

/** Uma linha só e no máximo `NOTE_LINE_MAX` caracteres, com reticências no corte. */
function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > NOTE_LINE_MAX ? `${line.slice(0, NOTE_LINE_MAX - 1).trimEnd()}…` : line;
}

/**
 * As linhas de nota do corpo de um commit, sem diferenciar maiúsculas. Vale a
 * primeira de cada tipo; cada uma é cortada em `NOTE_LINE_MAX`. Corpo sem nenhuma devolve `{}`.
 */
export function parsePhaseNotes(body: string): PhaseNotes {
  const notes: PhaseNotes = {};
  for (const line of body.split(/\r?\n/)) {
    const m = NOTE_LINE.exec(line);
    const key = m && NOTE_KEY[m[1]!.toLowerCase()];
    if (key && notes[key] === undefined) notes[key] = clip(m[2]!);
  }
  return notes;
}

/** Notas do commit mais recente que traz cada linha. A auditoria só vale para a última entrega. */
export function mergeNotes(list: PhaseNotes[]): PhaseNotes {
  const merged: PhaseNotes = {};
  for (const { key } of NOTE_PREFIXES) {
    const value = key === 'audit' ? list[0]?.audit : list.find((notes) => notes[key] !== undefined)?.[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}

export function hasNotes(notes: PhaseNotes): boolean {
  return NOTE_PREFIXES.some(({ key }) => notes[key] !== undefined);
}

/** Hashes por chamada do `git log`, para não estourar o limite da linha de comando do Windows. */
const HASHES_PER_CALL = 200;

/**
 * Notas do corpo (`%B`) de cada commit de `hashes`, lidas com um `git log --no-walk` por lote. Só entram no mapa os
 * commits que têm alguma nota. Se algum hash do lote sumiu (rebase, gc), o lote é refeito um a um: o que sumiu fica de
 * fora, sem erro.
 */
export function notesFor(cwd: string, hashes: string[]): Map<string, PhaseNotes> {
  const out = new Map<string, PhaseNotes>();
  const unique = [...new Set(hashes)];
  for (let i = 0; i < unique.length; i += HASHES_PER_CALL) {
    const batch = unique.slice(i, i + HASHES_PER_CALL);
    const read = (list: string[]) => git(['log', '--no-walk=unsorted', '--format=%H%x1f%B%x1e', ...list, '--'], cwd);
    let text: string;
    try {
      text = read(batch);
    } catch {
      text = batch
        .map((hash) => {
          try {
            return read([hash]);
          } catch {
            return '';
          }
        })
        .join('');
    }
    for (const [hash, notes] of parseNoteRecords(text)) if (notes) out.set(hash, notes);
  }
  return out;
}

/** Hash e notas (`null` sem nota) de cada registro `%H%x1f%B%x1e`. */
function parseNoteRecords(text: string): Array<[string, PhaseNotes | null]> {
  const out: Array<[string, PhaseNotes | null]> = [];
  for (const record of text.split('\x1e')) {
    const at = record.indexOf('\x1f');
    if (at < 0) continue;
    const notes = parsePhaseNotes(record.slice(at + 1));
    out.push([record.slice(0, at).trim(), hasNotes(notes) ? notes : null]);
  }
  return out;
}

// O corpo de um commit não muda com o hash: o que já foi lido vale para sempre. Chave: repositório + hash.
const notesCache = new Map<string, PhaseNotes | null>();
const NOTES_CACHE_MAX = 8192;

/**
 * Como `notesFor`, sem bloquear, para o painel: os commits já lidos antes vêm de um cache em memória (o corpo de um
 * commit não muda), e os outros saem de um `git log --no-walk` por lote. Hash que sumiu fica de fora, sem erro.
 */
export async function notesForAsync(
  cwd: string,
  hashes: string[],
): Promise<Map<string, PhaseNotes>> {
  const key = (hash: string) => `${cwd}\0${hash}`;
  const missing = [...new Set(hashes)].filter((hash) => !notesCache.has(key(hash)));
  for (let i = 0; i < missing.length; i += HASHES_PER_CALL) {
    const batch = missing.slice(i, i + HASHES_PER_CALL);
    const read = (list: string[]) => gitAsync(['log', '--no-walk=unsorted', '--format=%H%x1f%B%x1e', ...list, '--'], cwd);
    const text = await read(batch).catch(async () => (await Promise.all(batch.map((hash) => read([hash]).catch(() => '')))).join(''));
    for (const [hash, notes] of parseNoteRecords(text)) {
      if (notesCache.size >= NOTES_CACHE_MAX) notesCache.delete(notesCache.keys().next().value!);
      notesCache.set(key(hash), notes);
    }
  }
  const out = new Map<string, PhaseNotes>();
  for (const hash of hashes) {
    const notes = notesCache.get(key(hash));
    if (notes) out.set(hash, notes);
  }
  return out;
}

export type Confidence = 'alta' | 'media' | 'baixa';

export const CONFIDENCE_LABEL: Record<Confidence, string> = { alta: 'alta', media: 'média', baixa: 'baixa' };

export interface ResumeNote {
  /** Onde parou: o valor de `Parou:` ou, sem o rótulo, a primeira linha. */
  stopped: string;
  /** O primeiro passo ao retomar (`Próximo:`). */
  next: string | null;
  /** O que impede de avançar (`Trava:`); `null` quando a nota diz que nada ou não diz. */
  blocker: string | null;
  /** Confiança de que a fase fecha como está no plano (`Confiança:`). */
  confidence: Confidence | null;
  /** Motivo da rejeição (`Rejeitada:`), que o `builderdev reject` põe no topo da nota; `null` sem rejeição. */
  rejected: string | null;
  /** O texto inteiro, como está no arquivo. */
  text: string;
}

const RESUME_LINE = /^\s*(parou|pr[óo]ximo|trava|confian[çc]a|rejeitada)\s*:[ \t]*(.*?)\s*$/i;
const NOTHING = /^(nada|nenhum[a]?|n\/a|-|—|não há|sem [a-z]+)\.?$/i;

/** Caminho da nota de retomada da fase, relativo à raiz do projeto. */
export function notePath(plan: string, phase: string): string {
  return `${NOTES_DIR}/${plan}--${phase}.md`;
}

/** Lê a nota de retomada: rótulo `Parou:`, `Próximo:`, `Trava:` e `Confiança: alta|média|baixa`, um por linha. */
export function parseResumeNote(source: string): ResumeNote | null {
  const text = source.replace(/^﻿/, '').trim();
  if (!text) return null;
  const labeled: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = RESUME_LINE.exec(line);
    const label = m?.[1]?.toLowerCase().replace(/ó/, 'o').replace(/ç/, 'c');
    if (m && label && labeled[label] === undefined) labeled[label] = m[2]!;
  }
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const stopped = clip(labeled.parou || (RESUME_LINE.test(first) ? '' : first));
  const blocker = labeled.trava && !NOTHING.test(labeled.trava) ? clip(labeled.trava) : null;
  const level = /^(alta|m[eé]dia|baixa)\b/i.exec(labeled.confianca ?? '')?.[1]?.toLowerCase();
  return {
    stopped,
    next: labeled.proximo ? clip(labeled.proximo) : null,
    blocker,
    rejected: labeled.rejeitada ? clip(labeled.rejeitada) : null,
    confidence: level ? (level === 'alta' ? 'alta' : level === 'baixa' ? 'baixa' : 'media') : null,
    text,
  };
}

/** A linha que resume a nota: a rejeição, onde parou ou, sem isso, o próximo passo. */
export function noteHeadline(note: Pick<ResumeNote, 'stopped' | 'next'> & { rejected?: string | null }): string {
  return note.rejected ? `rejeitada: ${note.rejected}` : note.stopped || note.next || '';
}

/** Nota de retomada da fase, ou `null` sem o arquivo, ilegível ou vazio. */
export function readResumeNote(root: string, plan: string, phase: string): ResumeNote | null {
  const file = join(root, notePath(plan, phase));
  if (!existsSync(file)) return null;
  try {
    return parseResumeNote(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * A nota para o contexto da sessão, numa linha só (as linhas da nota separadas por " · "): a sessão ganha uma linha, não
 * até oito. No máximo `max` caracteres, com `[cortado: <arquivo>]` no fim quando passou disso; o marcador conta no limite.
 */
export function injectableNote(note: Pick<ResumeNote, 'text'>, path: string, max = NOTE_INJECT_MAX): string {
  const text = note.text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' · ');
  if (text.length <= max) return text;
  const marker = ` [cortado: ${path}]`;
  return text.slice(0, max - marker.length).trimEnd() + marker;
}

/** `note-too-long` (aviso) para cada nota de retomada com mais de `NOTE_MAX_LINES` linhas. Sem a pasta, nada. */
export function lintNotes(root: string): FileReport[] {
  const dir = join(root, NOTES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => join(dir, f))
    .map((file) => ({ file, problems: lintNote(readFileSync(file, 'utf8')) }));
}

export function lintNote(source: string): Problem[] {
  const lines = source.replace(/\s+$/, '').split(/\r?\n/);
  return lines.length > NOTE_MAX_LINES
    ? [{ line: NOTE_MAX_LINES + 1, severity: 'aviso', code: 'note-too-long', message: `nota com ${lines.length} linhas (máximo ${NOTE_MAX_LINES}): o /wrap reescreve a nota inteira` }]
    : [];
}

/** O arquivo está em `.dev/.local/notes/`. */
export function isNotePath(path: string): boolean {
  return /(^|[\\/])\.dev[\\/]\.local[\\/]notes[\\/][^\\/]+\.md$/.test(path);
}
