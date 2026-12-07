import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { git } from '../git/log';
import { textList } from '../hooks/common';
import { findPlan, listPlans, planPhases } from '../plan/find';
import { missingGateAudits, type Gate } from '../plan/gates';
import type { Priority } from '../plan/lint';
import { type PhaseNotes, mergeNotes, parsePhaseNotes } from '../plan/notes';
import { type DeadlineStatus, outlook } from '../plan/pace';
import { outOfScope } from '../plan/scope';
import { flattenSections, type Plan, type Section } from '../plan/parse';
import { isDelivered, pacePlan, planStatusSafe, readPace, readPlanLog, type PhaseStatus, type PlanLog } from '../plan/status';
import type { PlanType } from '../plan/types';
import { readState } from '../state';
import { resolveConfigDir } from '../user-config';
import { type VerifyRecord, gitRepoStamp, lastVerifyMap } from './builderdev';

interface PlanGitCacheEntry {
  stamp: string;
  log: PlanLog;
  commits: Map<string, CommitRef | null>;
  notes: Map<string, PhaseNotes | null>;
  commitFiles: Map<string, string[]>;
  targetChanges: Map<string, number>;
}

const planGitCache = new Map<string, PlanGitCacheEntry>();
const dirtyCache = new Map<string, { stamp: string; dirty: boolean }>();
let planDiskLoaded = false;
let planDiskTimer: ReturnType<typeof setTimeout> | null = null;

function planCacheFile(): string | null {
  try {
    return join(resolveConfigDir(), 'plan-view-cache-v1.json');
  } catch {
    return null;
  }
}

function ensurePlanDiskLoaded(): void {
  if (planDiskLoaded) return;
  planDiskLoaded = true;
  const file = planCacheFile();
  if (!file || !existsSync(file)) return;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, {
      stamp: string;
      log: {
        steps: Array<[string, string[]]>;
        approvals: Array<[string, string[]]>;
        dates: Array<[string, string]>;
        order: Array<[string, number]>;
        elsewhere: Array<[string, string]>;
        approvalSince: string | null;
      };
      commits: Array<[string, CommitRef | null]>;
      notes: Array<[string, PhaseNotes | null]>;
      commitFiles: Array<[string, string[]]>;
      targetChanges: Array<[string, number]>;
    }>;
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v.stamp !== 'string' || !v.log) continue;
      planGitCache.set(k, {
        stamp: v.stamp,
        log: {
          steps: new Map(v.log.steps),
          approvals: new Map(v.log.approvals),
          dates: new Map(v.log.dates),
          order: new Map(v.log.order),
          elsewhere: new Map(v.log.elsewhere),
          approvalSince: v.log.approvalSince,
        },
        commits: new Map(v.commits ?? []),
        notes: new Map(v.notes ?? []),
        commitFiles: new Map(v.commitFiles ?? []),
        targetChanges: new Map(v.targetChanges ?? []),
      });
    }
  } catch { /* cache opcional */ }
}

function schedulePlanDiskSave(): void {
  if (planDiskTimer) return;
  planDiskTimer = setTimeout(() => {
    planDiskTimer = null;
    const file = planCacheFile();
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true });
      const obj: Record<string, unknown> = {};
      for (const [k, v] of planGitCache) {
        obj[k] = {
          stamp: v.stamp,
          log: {
            steps: [...v.log.steps.entries()],
            approvals: [...v.log.approvals.entries()],
            dates: [...v.log.dates.entries()],
            order: [...v.log.order.entries()],
            elsewhere: [...v.log.elsewhere.entries()],
            approvalSince: v.log.approvalSince,
          },
          commits: [...v.commits.entries()],
          notes: [...v.notes.entries()],
          commitFiles: [...v.commitFiles.entries()],
          targetChanges: [...v.targetChanges.entries()],
        };
      }
      writeFileSync(file, JSON.stringify(obj), 'utf8');
    } catch { /* cache opcional */ }
  }, 400);
  planDiskTimer.unref();
}

export function clearPlanViewCache(): void {
  planGitCache.clear();
  dirtyCache.clear();
}

function getPlanGitCache(dir: string): PlanGitCacheEntry | null {
  ensurePlanDiskLoaded();
  const stamp = gitRepoStamp(dir, false);
  if (!stamp) return null;
  const existing = planGitCache.get(dir);
  if (existing && existing.stamp === stamp) return existing;
  const entry: PlanGitCacheEntry = {
    stamp,
    log: readPlanLog(dir, { elsewhere: true }),
    commits: new Map(),
    notes: new Map(),
    commitFiles: new Map(),
    targetChanges: new Map(),
  };
  if (planGitCache.size >= 64) planGitCache.delete(planGitCache.keys().next().value!);
  planGitCache.set(dir, entry);
  schedulePlanDiskSave();
  return entry;
}

/** Lê subject, data, notas e arquivos alterados de todos os commits em um único `git show`. */
function fetchCommitDetails(
  dir: string,
  hashes: string[],
  cache: PlanGitCacheEntry | null,
): { commits: Map<string, CommitRef>; notes: Map<string, PhaseNotes>; files: Map<string, string[]> } {
  const unique = [...new Set(hashes)];
  const commits = new Map<string, CommitRef>();
  const notes = new Map<string, PhaseNotes>();
  const files = new Map<string, string[]>();
  if (!unique.length) return { commits, notes, files };

  const missing = cache
    ? unique.filter((h) => !cache.commits.has(h) || !cache.notes.has(h) || !cache.commitFiles.has(h))
    : unique;

  if (missing.length) {
    const parseBatch = (batch: string[]) => {
      const raw = git(['show', '--name-only', '--format=%x1e%H%x1f%s%x1f%aI%x1f%B%x1f', '-z', ...batch, '--'], dir);
      const seen = new Set<string>();
      for (const chunk of raw.split('\x1e')) {
        if (!chunk) continue;
        const p1 = chunk.indexOf('\x1f');
        if (p1 < 0) continue;
        const p2 = chunk.indexOf('\x1f', p1 + 1);
        if (p2 < 0) continue;
        const p3 = chunk.indexOf('\x1f', p2 + 1);
        if (p3 < 0) continue;
        const p4 = chunk.indexOf('\x1f', p3 + 1);
        if (p4 < 0) continue;
        const hash = chunk.slice(0, p1).replace(/^[\0\r\n]+/, '').trim();
        if (!hash) continue;
        seen.add(hash);
        const subject = chunk.slice(p1 + 1, p2);
        const date = chunk.slice(p2 + 1, p3);
        const body = chunk.slice(p3 + 1, p4);
        const rest = chunk.slice(p4 + 1);
        const fileSet = new Set<string>();
        for (const item of rest.split('\0')) {
          const fp = item.replace(/^[\r\n]+/, '').trim();
          if (fp) fileSet.add(fp);
        }
        const ref: CommitRef = { hash, short: hash.slice(0, 7), subject, date };
        const parsedNote = parsePhaseNotes(body);
        const hasNote = Object.keys(parsedNote).length > 0;
        const fileList = [...fileSet];
        if (cache) {
          cache.commits.set(hash, ref);
          cache.notes.set(hash, hasNote ? parsedNote : null);
          cache.commitFiles.set(hash, fileList);
        } else {
          commits.set(hash, ref);
          if (hasNote) notes.set(hash, parsedNote);
          files.set(hash, fileList);
        }
      }
      for (const h of batch) {
        if (seen.has(h)) continue;
        if (cache) {
          if (!cache.commits.has(h)) cache.commits.set(h, null);
          if (!cache.notes.has(h)) cache.notes.set(h, null);
          if (!cache.commitFiles.has(h)) cache.commitFiles.set(h, []);
        } else {
          files.set(h, []);
        }
      }
    };
    try {
      parseBatch(missing);
    } catch {
      for (const h of missing) {
        try {
          parseBatch([h]);
        } catch {
          if (cache) {
            cache.commits.set(h, null);
            cache.notes.set(h, null);
            cache.commitFiles.set(h, []);
          } else {
            files.set(h, []);
          }
        }
      }
    }
    if (cache) schedulePlanDiskSave();
  }

  if (cache) {
    for (const h of unique) {
      const c = cache.commits.get(h);
      if (c) commits.set(h, c);
      const n = cache.notes.get(h);
      if (n) notes.set(h, n);
      files.set(h, cache.commitFiles.get(h) ?? []);
    }
  }
  return { commits, notes, files };
}

function cachedTargetChanges(dir: string, path: string, cache: PlanGitCacheEntry | null): number {
  if (!cache) return targetChanges(dir, path);
  const hit = cache.targetChanges.get(path);
  if (hit !== undefined) return hit;
  const count = targetChanges(dir, path);
  cache.targetChanges.set(path, count);
  schedulePlanDiskSave();
  return count;
}

function cachedIsDirty(dir: string, path: string): boolean {
  const indexStamp = gitRepoStamp(dir, true);
  if (!indexStamp) return isDirty(dir, path);
  let fileStamp = 'missing';
  try {
    const st = statSync(join(dir, path));
    fileStamp = `${st.mtimeMs}:${st.size}`;
  } catch { /* arquivo ausente */ }
  const key = `${dir}\0${path}`;
  const stamp = `${indexStamp}|${fileStamp}`;
  const hit = dirtyCache.get(key);
  if (hit && hit.stamp === stamp) return hit.dirty;
  const dirty = isDirty(dir, path);
  if (dirtyCache.size >= 128) dirtyCache.delete(dirtyCache.keys().next().value!);
  dirtyCache.set(key, { stamp, dirty });
  return dirty;
}

export interface CommitRef {
  hash: string;
  short: string;
  subject: string;
  /** Data do commit (ISO), ou vazio quando o hash não está mais no repositório. */
  date: string;
}

export interface PhaseSections {
  objective: string | null;
  code: string | null;
  interface: string | null;
  tests: string | null;
  visualValidation: string | null;
}

export interface PhaseView {
  id: string;
  title: string;
  status: PhaseStatus;
  dependsOn: string[];
  blockedBy: string[];
  gates: Gate[];
  missingAudits: Gate[];
  files: string[];
  verify: string[];
  commitMsg: string | null;
  /** Markdown cru de cada seção fixa; `null` quando a seção não existe no corpo. */
  sections: PhaseSections;
  /** Seções do corpo da fase fora das fixas (ex.: um `#### Dados` em Escopo), para nada sumir da view. */
  extraSections: Array<{ title: string; markdown: string }>;
  /** Falta o bloco `## fN · ...` no corpo do plano. */
  missingBody: boolean;
  lastVerify: VerifyRecord | null;
  /** Dias corridos que a fase levou até a entrega, com fração; `null` em fase não entregue ou sem início conhecido. */
  durationDays: number | null;
  /** Fase entregue: arquivos dos commits dela fora dos `files` declarados (`.dev/` e `dist/` não contam). */
  outOfScope: string[];
  /** Notas dos commits de entrega; a auditoria vem da entrega mais recente. */
  notes: PhaseNotes;
  /** Commits de entrega, do mais recente ao mais antigo. */
  commits: CommitRef[];
  /** Commits de aprovação que valem para a última entrega, do mais recente ao mais antigo. */
  approvals: CommitRef[];
  /** Data (ISO) da entrega mais recente; `null` sem entrega. */
  deliveredAt: string | null;
  /** Fase sem entrega nesta branch cujo trailer está em outra: o nome dela. */
  elsewhere: string | null;
}

/** O que uma fase concluída deixou pendente, segundo o commit dela. */
export interface LaterItem {
  phase: string;
  title: string;
  text: string;
}

export interface OrphanPhase {
  /** `id` da fase que está no trailer mas não no YAML. */
  phase: string;
  commits: CommitRef[];
}

export interface PlanView {
  id: string;
  title: string;
  /** Caminho do plano relativo à raiz do projeto. */
  path: string;
  type: PlanType | null;
  branch: string | null;
  created: string | null;
  priority: Priority | null;
  /** Meta de entrega (AAAA-MM-DD); `null` quando ausente ou inválida. */
  target: string | null;
  /** Quando o plano termina no ritmo do projeto (ISO); `null` sem ritmo ou sem fase por fazer. */
  forecast: string | null;
  /** Mediana de dias por fase entregue no projeto; null sem histórico suficiente. */
  paceDays?: number | null;
  deadline: DeadlineStatus;
  /** Markdown cru das seções do plano, com links relativos já resolvidos para a raiz do projeto. */
  context: string | null;
  outOfScope: string | null;
  constraints: string | null;
  /** Fase ativa deste clone, quando é deste plano. */
  activePhase: string | null;
  /** "Ficou para depois": o `Pendente:` de cada fase entregue que tem um, na ordem das fases. */
  later: LaterItem[];
  /** Fases concluídas (aprovadas). */
  done: number;
  /** Fases entregues esperando validação. */
  awaiting: number;
  total: number;
  phases: PhaseView[];
  orphans: OrphanPhase[];
  /** O arquivo do plano tem mudança sem commit (ex.: a meta editada no painel e ainda não commitada). */
  metaDirty: boolean;
  /** Quantos commits mudaram a linha `target` do plano; mais de 1 quer dizer meta adiada ou trocada. */
  targetChanges: number;
}

/**
 * Dados da view de fluxo do plano `planId` em `dir`, lidos do arquivo, do git e do `metrics.jsonl` no momento.
 * Plano inexistente ou ilegível lança `ProjectError`. `now` é o instante da previsão de entrega.
 */
export function planView(dir: string, planId: string, now: Date = new Date()): PlanView {
  const plans = listPlans(dir);
  const entry = findPlan(dir, planId, plans);
  const { plan } = entry;
  const gitCache = getPlanGitCache(dir);
  const log = gitCache ? gitCache.log : readPlanLog(dir, { elsewhere: true });
  const { steps, dates } = log;
  const state = readState(dir);
  // O ritmo é do projeto inteiro, não só deste plano.
  const statuses = plans.map((p) => planStatusSafe(p, log, state));
  const pacePlans = plans.map((p, i) => pacePlan(p, statuses[i]!));
  const { pace, durations } = readPace(dir, pacePlans, dates);
  const status = statuses[plans.indexOf(entry)]!;
  const { forecast, deadline } = outlook(pacePlans[plans.indexOf(entry)]!, pace, state, now);
  const durationOf = new Map(durations.filter((d) => d.plan === entry.id).map((d) => [d.phase, d.days]));
  const yaml = new Map(planPhases(plan).map((p) => [p.id, p.yaml.data]));
  const resolve = (md: string | null) => (md === null ? null : resolveLinks(md, posix.dirname(entry.path)));

  const known = new Set(status.phases.map((p) => p.id));
  const orphanRefs = [...steps.keys()]
    .filter((ref) => ref.startsWith(`${entry.id}/`) && !known.has(ref.slice(entry.id.length + 1)))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const hashes = [...status.phases.flatMap((p) => [...p.commits, ...p.approvals]), ...orphanRefs.flatMap((ref) => steps.get(ref)!)];
  const { commits, notes, files: filesByCommit } = fetchCommitDetails(dir, hashes, gitCache);
  const refs = (list: string[]) => list.map((h) => commits.get(h) ?? { hash: h, short: h.slice(0, 7), subject: '', date: '' });
  const verifyByRef = lastVerifyMap(dir);

  const level2 = flattenSections(plan.sections).filter((s) => s.level === 2);
  const planSection = (name: string) => resolve(sectionText(plan, level2.find((s) => sameTitle(s.title, name))));

  const phases = status.phases.map((p): PhaseView => {
    const data = yaml.get(p.id) ?? {};
    const body = plan.bodyPhases.find((b) => b.id === p.id);
    const { sections, extras } = phaseSections(plan, body?.sections ?? []);
    const files = textList(data.files);
    const evidence = isDelivered(p) ? mergeNotes(p.commits.map((hash) => notes.get(hash) ?? {})) : {};
    const phaseFiles = isDelivered(p)
      ? [...new Set(p.commits.flatMap((hash) => filesByCommit.get(hash) ?? []))]
      : [];
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      dependsOn: p.dependsOn,
      blockedBy: p.blockedBy,
      gates: p.gates,
      missingAudits: isDelivered(p) ? missingGateAudits(p.gates, evidence.audit) : [],
      files,
      verify: textList(data.verify),
      commitMsg: typeof data.commit_msg === 'string' && data.commit_msg.trim() ? data.commit_msg.trim() : null,
      sections: {
        objective: resolve(sections.objective),
        code: resolve(sections.code),
        interface: resolve(sections.interface),
        tests: resolve(sections.tests),
        visualValidation: resolve(sections.visualValidation),
      },
      extraSections: extras.map((x) => ({ title: x.title, markdown: resolve(x.markdown)! })),
      missingBody: !body,
      lastVerify: verifyByRef.get(`${entry.id}/${p.id}`) ?? null,
      durationDays: isDelivered(p) ? (durationOf.get(p.id) ?? null) : null,
      outOfScope: isDelivered(p) ? outOfScope(files, phaseFiles) : [],
      notes: evidence,
      commits: refs(p.commits),
      approvals: refs(p.approvals),
      deliveredAt: p.deliveredAt,
      elsewhere: p.elsewhere,
    };
  });

  return {
    id: entry.id,
    title: status.title,
    path: entry.path,
    type: status.type,
    branch: stringField(plan.frontmatter.branch),
    created: dateField(plan.frontmatter.created),
    priority: status.priority,
    target: status.target,
    forecast,
    paceDays: pace,
    deadline,
    context: planSection('Contexto'),
    outOfScope: planSection('Fora do escopo'),
    constraints: planSection('Restrições herdadas'),
    activePhase: state?.plan === entry.id && known.has(state.phase) ? state.phase : null,
    later: phases.flatMap((p) => (p.notes.pending ? [{ phase: p.id, title: p.title, text: p.notes.pending }] : [])),
    done: phases.filter((p) => p.status === 'concluida').length,
    awaiting: phases.filter((p) => p.status === 'entregue').length,
    total: phases.length,
    phases,
    orphans: orphanRefs.map((ref) => ({ phase: ref.slice(entry.id.length + 1), commits: refs(steps.get(ref)!) })),
    metaDirty: cachedIsDirty(dir, entry.path),
    targetChanges: cachedTargetChanges(dir, entry.path, gitCache),
  };
}

/** `path` (relativo à raiz) tem mudança sem commit, no index ou na working tree, ou ainda não está no git. */
export function isDirty(dir: string, path: string): boolean {
  try {
    return git(['status', '--porcelain', '--', path], dir).trim() !== '';
  } catch {
    return false;
  }
}

/**
 * Commits que mudaram a linha `target:` de primeiro nível do plano (`git log -G`), contando a que a pôs pela primeira
 * vez. Linha `target:` no corpo do plano também casaria, mas o corpo não usa essa forma. 0 sem commits.
 */
export function targetChanges(dir: string, path: string): number {
  try {
    return git(['log', '--format=%H', '-G', '^target *:', '--', path], dir).split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
}

/**
 * Arquivos alterados pelos commits `hashes` (`git show --name-only`), sem repetir. Se algum hash sumiu (rebase, gc), os
 * outros são lidos um a um; o que sumiu fica de fora, sem erro.
 */
export function commitFiles(dir: string, hashes: string[]): string[] {
  const names = new Set<string>();
  // Sem commits, o `git show` mostraria o HEAD.
  if (!hashes.length) return [];
  const read = (batch: string[]) => {
    for (const name of git(['show', '--name-only', '--format=', '-z', ...batch, '--'], dir).split('\0')) {
      const path = name.replace(/^\n+/, '');
      if (path) names.add(path);
    }
  };
  try {
    read(hashes);
  } catch {
    for (const hash of hashes) {
      try {
        read([hash]);
      } catch {
        // commit que não está mais no repositório
      }
    }
  }
  return [...names];
}

// Títulos das seções fixas de uma fase (CONCEPCAO §6.3). `Código`, `Interface` e `Testes` ficam em `### Escopo`.
const PHASE_SECTIONS = { objective: 'Objetivo', visualValidation: 'Validação visual' } as const;
const SCOPE_SECTIONS = { code: 'Código', interface: 'Interface', tests: 'Testes' } as const;
const SCOPE = 'Escopo';

function phaseSections(plan: Plan, children: Section[]) {
  const sections: PhaseSections = { objective: null, code: null, interface: null, tests: null, visualValidation: null };
  const extras: Array<{ title: string; markdown: string }> = [];
  const take = (table: Record<string, string>, s: Section): boolean => {
    const key = Object.keys(table).find((k) => sameTitle(s.title, table[k]!)) as keyof PhaseSections | undefined;
    if (!key || sections[key] !== null) return false;
    sections[key] = sectionText(plan, s);
    return true;
  };

  for (const s of children) {
    if (sameTitle(s.title, SCOPE)) {
      // Texto solto logo abaixo de "### Escopo", antes do primeiro "####".
      const intro = textBetween(plan, s.line, s.children[0] ? s.children[0].line - 1 : s.endLine);
      if (intro) extras.push({ title: SCOPE, markdown: intro });
      for (const c of s.children) {
        if (!take(SCOPE_SECTIONS, c)) extras.push({ title: c.title, markdown: sectionText(plan, c) ?? '' });
      }
      continue;
    }
    // Aceita `### Testes` (e afins) fora de Escopo também: o plano às vezes sobe o nível.
    if (take(PHASE_SECTIONS, s) || take(SCOPE_SECTIONS, s)) continue;
    extras.push({ title: s.title, markdown: sectionText(plan, s) ?? '' });
  }
  return { sections, extras };
}

/** Corpo da seção, sem o título; `null` para seção ausente. Seção presente e vazia vira texto vazio. */
function sectionText(plan: Plan, section: Section | undefined): string | null {
  if (!section) return null;
  return textBetween(plan, section.line, section.endLine);
}

/** Linhas depois de `afterLine` até `endLine` (1-based, inclusivas), sem comentários HTML nem linhas vazias nas pontas. */
function textBetween(plan: Plan, afterLine: number, endLine: number): string {
  return plan.lines
    .slice(afterLine, endLine)
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\n/, '')
    .trimEnd();
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LINK = /(!?)\[([^\]\n]*)\]\(\s*((?:[^()\s]|\([^()\s]*\))+)(\s+"[^"]*")?\s*\)/g;

/**
 * Reescreve os links relativos de `md`, escritos a partir de `base` (a pasta do plano), como caminhos a partir da raiz
 * do projeto: `../../CONCEPCAO.md#62` em `.dev/plans` vira `CONCEPCAO.md#62`. Links externos, âncoras, links que
 * saem do projeto e o que está em código ficam como estão.
 */
export function resolveLinks(md: string, base: string): string {
  let fence: string | null = null;
  return md
    .split('\n')
    .map((line) => {
      const m = FENCE.exec(line);
      if (fence) {
        if (m?.[1] && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
        return line;
      }
      if (m?.[1]) {
        fence = m[1];
        return line;
      }
      // Partes pares ficam fora de código inline.
      return line
        .split(/(`+[^`]*`+)/)
        .map((part, i) => (i % 2 ? part : part.replace(LINK, (all, bang: string, text: string, target: string, title = '') => {
          const resolved = resolveTarget(target, base);
          return resolved === null ? all : `${bang}[${text}](${resolved}${title})`;
        })))
        .join('');
    })
    .join('\n');
}

function resolveTarget(target: string, base: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('/')) return null;
  const hashAt = target.indexOf('#');
  const path = hashAt < 0 ? target : target.slice(0, hashAt);
  const hash = hashAt < 0 ? '' : target.slice(hashAt);
  if (!path) return null;
  const joined = posix.normalize(posix.join(base, path));
  if (joined === '..' || joined.startsWith('../')) return null;
  return `${joined}${hash}`;
}

function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/** O `yaml` deixa datas como texto, mas aceita também `Date` e corta para AAAA-MM-DD. */
function dateField(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString().slice(0, 10);
  return stringField(value);
}
