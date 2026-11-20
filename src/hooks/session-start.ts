import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { STALLED_PHASE_MS, formatAge, stalledFor } from '../dashboard/alerts';
import { MAX_STAT_PATHS } from '../dashboard/git-info';
import { isHookInstalled } from '../git/hooks-install';
import { git, hasCommits } from '../git/log';
import { reindex } from '../memory/reindex';
import { INDEX_FILE, TRACKS, TRACK_DIRS, type Track } from '../memory/schema';
import { findPhase, findPlan, listPlans } from '../plan/find';
import { nextPhases, nextPlans, nextState } from '../plan/next';
import { injectableNote, notePath, readResumeNote } from '../plan/notes';
import { outlook, deadlineText } from '../plan/pace';
import type { Plan } from '../plan/parse';
import { phaseSkillsLine, resolvePhaseSkills } from '../plan/phase-skills';
import { changedFiles } from '../plan/scope';
import { PRIORITY_LABEL, awaitingRefs, pacePlan, planStatusSafe, readPace, readPlanLog } from '../plan/status';
import { readState, releaseStuckState, type StuckState } from '../state';
import { currentPlugin, readSyncRecord } from '../sync';
import { appendMetric, textList, type HookInput } from './common';

/** Teto do contexto injetado, em caracteres. */
export const CONTEXT_MAX = 8000;
export const DIFF_MAX_LINES = 10;

const INDEX_LABELS: Record<Track, string> = { conhecimento: 'Memória', bug: 'Erros' };

export interface SessionStartResult {
  context: string;
  /** JSON que o hook imprime no stdout. */
  output: { hookSpecificOutput: { hookEventName: 'SessionStart'; additionalContext: string } };
}

/**
 * Hook `SessionStart` (início, retomada, `/clear` e compactação): regenera os índices e devolve
 * o estado do projeto para o Claude Code injetar na sessão. Cada injeção vai para `metrics.jsonl`.
 */
export function sessionStart(root: string, input: HookInput, now = new Date()): SessionStartResult {
  try {
    reindex(root, TRACKS);
  } catch {
    // Um índice que não pôde ser regenerado não impede a sessão; o que estiver em disco é injetado.
  }
  let released: StuckState | null = null;
  try {
    released = releaseStuckState(root);
  } catch {
    // Estado que não pôde ser conferido fica como está; o `builderdev status` aponta.
  }
  const context = buildContext(root, now, released);
  appendMetric(root, { evento: 'session-start', source: input.source ?? null, caracteres: context.length, session_id: input.session_id ?? null }, now);
  return { context, output: { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } } };
}

/** Bloco que pode perder linhas do fim para caber no teto; o marcador diz quantas e onde ver. */
interface CuttableBlock {
  title: string;
  lines: string[];
  shown: number;
  source: string;
}

/**
 * Branch, fase ativa (com a nota de retomada), próximo passo e alertas, últimos commits, `git diff --stat` e os dois índices, em até `CONTEXT_MAX`
 * caracteres. Ao passar do teto, corta primeiro o diff e depois o índice mais longo, linha a linha a partir do fim; o
 * cabeçalho (fase, próximo passo, avisos) só perde caracteres se ele sozinho passar do teto.
 */
export function buildContext(root: string, now = new Date(), released: StuckState | null = null): string {
  const [first = '', ...phase] = phaseLines(root);
  const head = [first, ...(released ? [releasedLine(released)] : []), ...phase, ...planningLines(root, now), ...hookWarning(root), ...versionWarning(root)];

  const commits = gitLines(root, ['log', '--oneline', '-5']);
  if (commits.length) head.push('Últimos commits:', ...commits.map((l) => `  ${l}`));

  const diff = diffStat(root);
  const diffBlock: CuttableBlock | null = diff.length
    ? { title: 'Mudanças não commitadas (git diff --stat):', lines: diff, shown: diff.length, source: 'git diff --stat' }
    : null;
  const indexBlocks = TRACKS.flatMap((track) => {
    const block = indexBlock(root, track);
    return block ? [block] : [];
  });

  const blocks = [...(diffBlock ? [diffBlock] : []), ...indexBlocks];
  const render = () => [...head, ...blocks.flatMap(renderBlock)].join('\n');

  // Ordem de corte: o diff; depois os índices, do mais longo ao mais curto.
  const byLength = [...indexBlocks].sort((a, b) => renderBlock(b).join('\n').length - renderBlock(a).join('\n').length);
  for (const block of [...(diffBlock ? [diffBlock] : []), ...byLength]) {
    while (block.shown > 0 && render().length > CONTEXT_MAX) block.shown--;
  }

  const text = render();
  if (text.length <= CONTEXT_MAX) return text;
  // Só o cabeçalho já passa do teto (objetivo ou lista de arquivos enormes).
  const marker = '\n[cortado: builderdev brief]';
  return text.slice(0, CONTEXT_MAX - marker.length) + marker;
}

function renderBlock(block: CuttableBlock): string[] {
  const hidden = block.lines.length - block.shown;
  return [block.title, ...block.lines.slice(0, block.shown), ...(hidden > 0 ? [`  [+${hidden} linhas: ${block.source}]`] : [])];
}

/** Primeira linha (branch e fase ativa) e, com fase ativa, objetivo, arquivos e verificação. */
function phaseLines(root: string): string[] {
  const branch = currentBranch(root);
  const prefix = `[builderdev] ${branch ? `branch ${branch} · ` : ''}`;
  const state = readState(root);
  if (!state) return [`${prefix}nenhuma fase ativa (planos: builderdev status)`];

  const ref = `${state.plan}/${state.phase}`;
  try {
    const entry = findPlan(root, state.plan);
    const phase = findPhase(entry, state.phase);
    const lines = [`${prefix}fase ativa ${ref} - ${phase.title}`];
    const skills = phaseSkillsLine(resolvePhaseSkills(root, entry.plan, phase.yaml));
    if (skills) lines.push(skills);
    const objective = phaseObjective(entry.plan, phase.id);
    if (objective) lines.push(`Objetivo: ${objective}`);
    const files = textList(phase.yaml.data.files);
    if (files.length) lines.push(`Arquivos: ${files.join(', ')}`);
    const verify = textList(phase.yaml.data.verify);
    if (verify.length) lines.push(`Verificação: ${verify.join(' · ')}`);
    lines.push(...resumeNoteLines(root, state.plan, state.phase));
    lines.push('Detalhes da fase: builderdev brief');
    return lines;
  } catch (err) {
    return [`${prefix}fase ativa ${ref} não pôde ser lida: ${(err as Error).message} (builderdev stop limpa)`];
  }
}

/**
 * A nota de retomada que o `/wrap` deixou para a fase ativa, numa linha e com até `NOTE_INJECT_MAX` caracteres. Sem
 * nota (ou sem conseguir lê-la), nada.
 */
function resumeNoteLines(root: string, plan: string, phase: string): string[] {
  const note = readResumeNote(root, plan, phase);
  return note ? [`Nota de retomada: ${injectableNote(note, notePath(plan, phase))}`] : [];
}

/** Alertas de planejamento que a sessão mostra, no máximo. */
const ATTENTION_MAX = 2;

/**
 * No máximo três linhas: `Aguardando validação:` com as fases entregues, `Próximo:` (só sem fase ativa, e nada com a lista vazia) e `Atenção:` com até
 * `ATTENTION_MAX` alertas de planejamento de atenção, na ordem plano atrasado, plano em risco, fase parada. Usa o
 * cálculo de `src/plan/`, o mesmo do painel, sem passar por ele. Qualquer falha de leitura não tira nada da sessão.
 */
function planningLines(root: string, now: Date): string[] {
  try {
    const entries = listPlans(root);
    if (!entries.length) return [];
    const log = readPlanLog(root);
    const state = readState(root);
    const statuses = entries.map((entry) => planStatusSafe(entry, log, state));
    const plans = entries.map((entry, i) => pacePlan(entry, statuses[i]!));
    const { pace } = readPace(root, plans, log.dates);

    const lines: string[] = [];
    const awaiting = awaitingLine(awaitingRefs(statuses));
    if (awaiting) lines.push(awaiting);
    if (!state) {
      const next = nextPhases(nextPlans(plans, statuses), pace, null, now)[0];
      if (next) {
        const tags = [next.priority ? PRIORITY_LABEL[next.priority] : null, nextState(next, now)].filter(Boolean);
        lines.push(`Próximo: ${next.plan}/${next.phase} - ${next.title}${tags.length ? ` (${tags.join(' · ')})` : ''}`);
      }
    }

    const results = plans.map((plan) => ({ plan, ...outlook(plan, pace, state, now) }));
    const late = (deadline: string) =>
      results.filter((r) => r.deadline === deadline).map((r) => `${r.plan.id} ${deadlineText({ ...r, target: r.plan.target }, now)}`);
    const alerts = [...late('atrasado'), ...late('em-risco')];
    const active = state && statuses.find((s) => s.id === state.plan)?.phases.find((p) => p.id === state.phase);
    // O git só é consultado (último commit e mtimes) quando a fase já está ativa há mais que o limite.
    if (state && active?.status === 'ativa' && now.getTime() - Date.parse(state.startedAt) > STALLED_PHASE_MS) {
      const idle = stalledFor(state.startedAt, projectActivity(root), now);
      if (idle !== null) alerts.push(`fase ${state.plan}/${state.phase} parada: projeto sem atividade há ${formatAge(idle)}`);
    }
    if (alerts.length) lines.push(`Atenção: ${alerts.slice(0, ATTENTION_MAX).join(' · ')}`);
    return lines;
  } catch {
    return [];
  }
}

/**
 * "Aguardando validação: v4-autonomia/f1, f2 · outro/f3 (painel ou builderdev approve)": as fases entregues agrupadas
 * por plano, sem repetir o nome do plano. `null` sem nenhuma.
 */
export function awaitingLine(refs: string[]): string | null {
  if (!refs.length) return null;
  const byPlan = new Map<string, string[]>();
  for (const ref of refs) {
    const at = ref.lastIndexOf('/');
    const plan = ref.slice(0, at);
    byPlan.set(plan, [...(byPlan.get(plan) ?? []), ref.slice(at + 1)]);
  }
  const groups = [...byPlan].map(([plan, phases]) => `${plan}/${phases.join(', ')}`);
  return `Aguardando validação: ${groups.join(' · ')} (painel ou builderdev approve)`;
}

/** O mais recente entre o último commit e a mudança sem commit mais nova (o `lastActivity` do painel), em ISO. */
function projectActivity(root: string): string | null {
  const times = gitLines(root, ['log', '-1', '--format=%cI']).map((d) => Date.parse(d));
  for (const path of changedFiles(root).slice(0, MAX_STAT_PATHS)) {
    try {
      times.push(statSync(join(root, path)).mtimeMs);
    } catch {
      // arquivo removido: sem mtime
    }
  }
  const valid = times.filter(Number.isFinite);
  return valid.length ? new Date(Math.max(...valid)).toISOString() : null;
}

/** "Fase ativa demo/f2 encerrada: já entregue (abc1234)": o estado preso que o `SessionStart` acabou de limpar. */
export function releasedLine({ state, status, commit }: StuckState): string {
  return `Fase ativa ${state.plan}/${state.phase} encerrada: já ${status === 'concluida' ? 'concluída' : 'entregue'} (${commit.slice(0, 7)})`;
}

/**
 * Aviso quando um git hook não tem o bloco do builderdev (clone novo: o git não copia hooks). Sem o
 * `prepare-commit-msg`, os commits saem sem `Plan-Step` e as fases nunca aparecem como entregues; esse aviso basta,
 * porque sem trailer o `post-commit` não tem o que encerrar. Sem só o `post-commit`, a fase entregue continua ativa até
 * a próxima sessão. Fora do git, nada.
 */
function hookWarning(root: string): string[] {
  try {
    if (!isHookInstalled(root, 'prepare-commit-msg')) {
      return ['Aviso: git hook prepare-commit-msg ausente; os commits saem sem o trailer Plan-Step (builderdev hooks install)'];
    }
    if (!isHookInstalled(root, 'post-commit')) {
      return ['Aviso: git hook post-commit ausente; a fase entregue só deixa de estar ativa na próxima sessão (builderdev hooks install)'];
    }
  } catch {
    // fora do git
  }
  return [];
}

/**
 * Aviso quando o projeto não está na versão do plugin instalado: as cópias em `.dev/` podem ter ficado para trás.
 * Só compara versões, sem hash, para não pesar na abertura de toda sessão.
 */
function versionWarning(root: string, plugin = currentPlugin()): string[] {
  const record = readSyncRecord(root);
  if (record?.version === plugin.version) return [];
  const project = !record ? 'sem registro de versão' : record.version ? `no builderdev ${record.version}` : 'com sincronização pendente';
  return [`Aviso: projeto ${project}, plugin ${plugin.version}; /builderdev:sync compara e atualiza`];
}

/** Texto da seção `### Objetivo` da fase, em uma linha. */
export function phaseObjective(plan: Plan, phaseId: string): string {
  const body = plan.bodyPhases.find((b) => b.id === phaseId);
  const section = body?.sections.find((s) => s.level === 3 && s.title.trim().toLowerCase() === 'objetivo');
  if (!section) return '';
  return plan.lines
    .slice(section.line, section.endLine)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ');
}

function currentBranch(root: string): string | null {
  const branch = gitLines(root, ['branch', '--show-current'])[0];
  if (branch) return branch;
  const head = gitLines(root, ['rev-parse', '--short', 'HEAD'])[0];
  return head ? `(HEAD destacado em ${head})` : null;
}

/** `git diff --stat` contra HEAD (preparado e não preparado), resumido a `DIFF_MAX_LINES` linhas. */
function diffStat(root: string): string[] {
  if (!hasCommits(root)) return [];
  const lines = gitLines(root, ['diff', 'HEAD', '--stat=100', '--stat-graph-width=20']);
  if (lines.length <= DIFF_MAX_LINES) return lines;
  // Os primeiros arquivos e a linha de totais ("N files changed, ...").
  return [...lines.slice(0, DIFF_MAX_LINES - 1), lines[lines.length - 1]!];
}

/** Linhas de entrada do `index.md` da trilha, sob um título com a contagem. `null` sem índice. */
function indexBlock(root: string, track: Track): CuttableBlock | null {
  const path = `${TRACK_DIRS[track]}/${INDEX_FILE}`;
  const file = join(root, path);
  if (!existsSync(file)) return null;
  const lines = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.startsWith('- '));
  const count = `${lines.length} ${lines.length === 1 ? 'entrada' : 'entradas'}`;
  return { title: `${INDEX_LABELS[track]} (${count}, ${path}):`, lines, shown: lines.length, source: 'builderdev reindex' };
}

/** Linhas não vazias do stdout do git; vazio fora de um repositório ou se o comando falhar. */
function gitLines(root: string, args: string[]): string[] {
  try {
    return git(args, root)
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter(Boolean);
  } catch {
    return [];
  }
}
