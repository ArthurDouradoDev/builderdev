import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APPROVE_KEY, TRAILER_KEY, git } from './git/log';
import { findPhase, findPlan, findProjectRoot } from './plan/find';
import { NOTE_PREFIXES } from './plan/notes';
import { readState } from './state';

export interface CommitMsgResult {
  action: 'ignorado' | 'preenchido' | 'trailer' | 'inalterado';
  reason?: string;
}

/** Estados em que o git reaproveita commits existentes; o trailer da fase ativa não pertence a eles. */
const REPLAY_STATE = ['rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];

/**
 * `builderdev commit-msg <arquivo> [origem]`, chamado pelo `prepare-commit-msg`.
 * Merge comum fica intocado. Squash (`git merge --squash`) recolhe os `Plan-Step` e `Plan-Approve` das mensagens
 * agrupadas, que o git indenta no corpo, e os reescreve como trailers no fim (ver `carrySquashTrailers`). Sem fase
 * ativa, ou reaplicando commits (rebase, cherry-pick), não faz nada. Mensagem vazia recebe o `commit_msg` da fase,
 * seguido das linhas `Feito:`, `Desvios:`, `Pendente:` e `Validado:` como comentário; em todos os casos tratados, o trailer
 * `Plan-Step: <plano>/<fase>` entra uma vez só.
 */
export function prepareCommitMsg(file: string, source?: string, cwd = process.cwd()): CommitMsgResult {
  if (source === 'merge') return { action: 'ignorado', reason: source };

  const gitDir = git(['rev-parse', '--absolute-git-dir'], cwd).trim();
  // Com `-m`, a origem é `message` mesmo depois de um squash; o SQUASH_MSG fica lá até o commit (o git o apaga no
  // commit e no reset, e ele mesmo o trata como sinal de squash em andamento).
  const squashMsg = join(gitDir, 'SQUASH_MSG');
  if (source === 'squash' || existsSync(squashMsg)) return carrySquashTrailers(resolve(cwd, file), squashMsg, cwd);

  const root = findProjectRoot(cwd);
  const state = readState(root);
  if (!state) return { action: 'ignorado', reason: 'nenhuma fase ativa' };

  const replay = REPLAY_STATE.find((name) => existsSync(join(gitDir, name)));
  if (replay) return { action: 'ignorado', reason: replay };

  const entry = findPlan(root, state.plan);
  const phase = findPhase(entry, state.phase);
  const path = resolve(cwd, file);
  const original = readFileSync(path, 'utf8');

  let filled = false;
  const commitMsg = phase.yaml.data.commit_msg;
  const comment = commentPrefix(cwd);
  if (typeof commitMsg === 'string' && commitMsg.trim() && isEmptyMessage(original, comment)) {
    const rest = original.startsWith('\n') || original === '' ? original : `\n${original}`;
    // As notas vão como comentário: quem as quer tira o prefixo, e as que sobrarem somem do commit.
    const notes = NOTE_PREFIXES.map(({ label, hint }) => `${comment} ${label}: <${hint}>\n`).join('');
    writeFileSync(path, `${commitMsg.trim()}\n\n${notes}${rest}`);
    filled = true;
  }

  git(['interpret-trailers', '--in-place', '--if-exists', 'doNothing', '--trailer', `${TRAILER_KEY}: ${entry.id}/${phase.id}`, path], cwd);

  if (filled) return { action: 'preenchido' };
  return readFileSync(path, 'utf8') === original ? { action: 'inalterado' } : { action: 'trailer' };
}

const SQUASHED_TRAILER = /^\s*(plan-step|plan-approve)\s*:\s*(\S+\/\S+)\s*$/i;

/**
 * Trailers das mensagens agrupadas num squash, lidos do arquivo da mensagem e do `SQUASH_MSG` (com `-m`, só ele os
 * tem). Cada `Plan-Step` e `Plan-Approve` entra uma vez como trailer de verdade no fim da mensagem, e o que já está lá
 * não se repete. A fase ativa não entra: o squash traz commits prontos, não trabalho novo dela.
 */
function carrySquashTrailers(path: string, squashMsg: string, cwd: string): CommitMsgResult {
  const original = readFileSync(path, 'utf8');
  const text = `${original}\n${existsSync(squashMsg) ? readFileSync(squashMsg, 'utf8') : ''}`;
  const trailers: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = SQUASHED_TRAILER.exec(line);
    if (!m) continue;
    const trailer = `${m[1]!.toLowerCase() === 'plan-step' ? TRAILER_KEY : APPROVE_KEY}: ${m[2]}`;
    if (!trailers.includes(trailer)) trailers.push(trailer);
  }
  if (!trailers.length) return { action: 'ignorado', reason: 'squash sem trailers' };
  git(['interpret-trailers', '--in-place', '--if-exists', 'addIfDifferent', ...trailers.flatMap((t) => ['--trailer', t]), path], cwd);
  return readFileSync(path, 'utf8') === original ? { action: 'inalterado', reason: 'squash' } : { action: 'trailer', reason: 'squash' };
}

/** Sem nenhuma linha além de brancas e comentários do git, até a linha de tesoura do `commit -v`. */
function isEmptyMessage(text: string, comment: string): boolean {
  const lines = text.split(/\r?\n/);
  const scissors = lines.findIndex((line) => line === `${comment} ------------------------ >8 ------------------------`);
  return lines.slice(0, scissors < 0 ? undefined : scissors).every((line) => line.trim() === '' || line.startsWith(comment));
}

/** Prefixo de comentário das mensagens (`core.commentString`, `core.commentChar`; padrão `#`). */
function commentPrefix(cwd: string): string {
  for (const key of ['core.commentString', 'core.commentChar']) {
    try {
      const value = git(['config', '--get', key], cwd).replace(/\r?\n$/, '');
      if (value && value !== 'auto') return value;
    } catch {
      // chave ausente: git config sai com 1
    }
  }
  return '#';
}
