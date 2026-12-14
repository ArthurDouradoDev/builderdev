import type { PhaseStatus } from '../../plan/status';
import type { ProjectPriority } from '../../project-meta';
import type { WipLimit } from '../../user-config';
import type { PlanSummary } from '../builderdev';
import type { ProjectAppetite, ProjectHealth } from '../portfolio';
import type { Project, Scan } from '../scan';
import { quadOf } from './quadro-model';
import { type TaskRecord, foldText } from './shell-model';

export type ProjectViewMode = 'port' | 'tempo' | 'rev';
export type PortfolioColumn = 'foco' | 'ativo' | 'proximo' | 'pausado';

export const PORTFOLIO_COLUMNS: readonly PortfolioColumn[] = ['foco', 'ativo', 'proximo', 'pausado'];

export const DEFAULT_WIP_LIMIT: WipLimit = { foco: 2, ativo: 3 };

export const PROJECT_COL_INFO: Record<ProjectPriority, { label: string; sub: string }> = {
  foco: { label: 'Foco', sub: 'onde vai sua atenção agora' },
  ativo: { label: 'Ativo', sub: 'andando, sem ser o centro' },
  proximo: { label: 'Próximo', sub: 'entra quando abrir vaga' },
  pausado: { label: 'Pausado', sub: 'fora da cabeça, sem culpa' },
  arquivado: { label: 'Arquivado', sub: '' },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const PARADO_DIAS = 5;
const PAUSADO_LONGO_DIAS = 10;

export function localYmd(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseYmdUtc(ymd: string | null | undefined): number | null {
  if (!ymd) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

export function parseIsoToYmdUtc(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const direct = parseYmdUtc(iso);
  if (direct !== null && /^\d{4}-\d{2}-\d{2}$/.test(iso.trim())) return direct;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return parseYmdUtc(localYmd(ms));
}

export function diffDaysUtc(fromMs: number, toMs: number): number {
  return Math.round((toMs - fromMs) / DAY_MS);
}

export function formatShortDayUtc(utcMs: number): string {
  const d = new Date(utcMs);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function formatShortDate(raw: string | null | undefined): string {
  const ms = parseIsoToYmdUtc(raw);
  return ms === null ? '—' : formatShortDayUtc(ms);
}

export function formatWeeks(n: number): string {
  return n.toFixed(1).replace('.', ',').replace(',0', '');
}

export function formatIdleLabel(lastActivity: string | null, nowMs: number): string {
  if (!lastActivity) return 'sem registro';
  const ms = Date.parse(lastActivity);
  if (!Number.isFinite(ms)) return 'sem registro';
  const diffMin = Math.max(0, Math.round((nowMs - ms) / 60_000));
  if (diffMin < 2) return 'agora';
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `há ${diffH} h`;
  const diffD = Math.floor((nowMs - ms) / DAY_MS);
  return diffD === 1 ? 'há 1 dia' : `há ${diffD} dias`;
}

export function priorityOf(p: Pick<Project, 'meta'>): ProjectPriority {
  return p.meta?.projectPriority ?? 'ativo';
}

export function liveBuilderdevProjects(scan: Scan | null): Project[] {
  return (scan?.projects ?? []).filter((p) => p.kind === 'builderdev' && priorityOf(p) !== 'arquivado');
}

export function archivedBuilderdevCount(scan: Scan | null): number {
  return (scan?.projects ?? []).filter((p) => p.kind === 'builderdev' && priorityOf(p) === 'arquivado').length;
}

export function pickCurrentPlan(p: Project): PlanSummary | null {
  const bd = p.builderdev;
  if (!bd || !bd.plans.length) return null;
  if (bd.currentPlan) {
    const found = bd.plans.find((pl) => pl.id === bd.currentPlan);
    if (found) return found;
  }
  return bd.plans.find((pl) => !pl.error && pl.total > 0) ?? bd.plans[0] ?? null;
}

export function idleDaysOf(p: Pick<Project, 'lastActivity'>, nowMs: number): number {
  if (!p.lastActivity) return 0;
  const ms = Date.parse(p.lastActivity);
  if (!Number.isFinite(ms)) return 0;
  return Math.max(0, Math.floor((nowMs - ms) / DAY_MS));
}

export function forecastDeltaDays(plan: PlanSummary | null, nowMs: number): number | null {
  if (!plan || plan.error || !plan.target) return null;
  const targetMs = parseYmdUtc(plan.target);
  if (targetMs === null) return null;

  if (plan.forecast) {
    const forecastMs = parseIsoToYmdUtc(plan.forecast);
    if (forecastMs !== null) {
      return diffDaysUtc(targetMs, forecastMs);
    }
  }
  const todayMs = parseYmdUtc(localYmd(nowMs))!;
  if (plan.deadline === 'atrasado' || todayMs > targetMs) {
    return diffDaysUtc(targetMs, todayMs);
  }
  return null;
}

/** Saúde derivada do projeto (usa `p.health` vindo do backend ou deriva localmente em testes/fallback). */
export function healthOfProject(p: Project, nowMs: number): ProjectHealth {
  if (p.health) return p.health;
  const prio = priorityOf(p);
  if (prio === 'arquivado') {
    return { kind: 'arquivado', label: 'Arquivado', tone: '', days: null };
  }
  const plan = pickCurrentPlan(p);
  const allConcluded =
    plan !== null &&
    !plan.error &&
    ((plan.phases.length > 0 && plan.phases.every((ph) => ph.status === 'concluida')) ||
      (plan.total > 0 && plan.done === plan.total));
  if (allConcluded) {
    return { kind: 'entregue', label: 'Marco entregue', tone: 'ok', days: null };
  }
  const idle = idleDaysOf(p, nowMs);
  if (prio === 'pausado') {
    return { kind: 'pausado', label: `Pausado há ${idle} d`, tone: '', days: idle };
  }
  if (prio === 'proximo') {
    return { kind: 'fila', label: 'Na fila', tone: '', days: null };
  }
  const delta = forecastDeltaDays(plan, nowMs);
  if (delta !== null && delta > 0) {
    return { kind: 'atrasado', label: `Atrasado +${delta} d`, tone: 'r', days: delta };
  }
  if (idle >= PARADO_DIAS) {
    return { kind: 'parado', label: `Parado há ${idle} d`, tone: 'w', days: idle };
  }
  if (delta === 0) {
    return { kind: 'limite', label: 'No limite', tone: 'w', days: 0 };
  }
  if (delta !== null && delta < 0) {
    return { kind: 'prazo', label: 'No prazo', tone: 'ok', days: delta };
  }
  return { kind: 'semmeta', label: 'Sem meta', tone: '', days: null };
}

/** Consumo de apetite derivado (usa `p.appetite` do backend quando presente ou deriva localmente). */
export function appetiteOfProject(p: Project, nowMs: number): ProjectAppetite | null {
  if (p.appetite !== undefined) return p.appetite;
  const prio = priorityOf(p);
  if (prio === 'pausado' || prio === 'arquivado') return null;
  const started = p.meta?.startedAt ?? null;
  const apetite = p.meta?.apetite ?? null;
  if (!started || !apetite || apetite <= 0) return null;
  const startMs = parseYmdUtc(started);
  const todayMs = parseYmdUtc(localYmd(nowMs));
  if (startMs === null || todayMs === null) return null;
  const usedWeeks = Math.max(0, diffDaysUtc(startMs, todayMs) / 7);
  return { usedWeeks, totalWeeks: apetite, over: usedWeeks > apetite };
}

export function matchesProjectSearch(p: Project, search: string): boolean {
  const q = foldText(search.trim());
  if (!q) return true;
  const plan = pickCurrentPlan(p);
  const hay = foldText(`${p.name} ${p.meta?.goal ?? ''} ${plan?.id ?? ''} ${plan?.title ?? ''}`);
  return hay.includes(q);
}

export interface PortfolioColumnGroup {
  key: PortfolioColumn;
  label: string;
  sub: string;
  all: Project[];
  shown: Project[];
  limit: number | null;
  full: boolean;
  over: boolean;
}

export function groupPortfolioColumns(
  projects: readonly Project[],
  wipLimit: WipLimit,
  search: string,
): PortfolioColumnGroup[] {
  return PORTFOLIO_COLUMNS.map((key) => {
    const all = projects.filter((p) => priorityOf(p) === key);
    const shown = all.filter((p) => matchesProjectSearch(p, search));
    const limit = key === 'foco' ? wipLimit.foco : key === 'ativo' ? wipLimit.ativo : null;
    const full = limit !== null && all.length >= limit;
    const over = limit !== null && all.length > limit;
    return {
      key,
      label: PROJECT_COL_INFO[key].label,
      sub: PROJECT_COL_INFO[key].sub,
      all,
      shown,
      limit,
      full,
      over,
    };
  });
}

export interface WipMoveCheck {
  needsSwap: boolean;
  limit: number | null;
  occupants: Project[];
  fallbackTarget: PortfolioColumn;
}

/** Verifica se mover `movingName` para `target` estoura o limite WIP configurado. */
export function checkWipMove(
  projects: readonly Project[],
  movingName: string,
  target: PortfolioColumn,
  wipLimit: WipLimit,
): WipMoveCheck {
  const limit = target === 'foco' ? wipLimit.foco : target === 'ativo' ? wipLimit.ativo : null;
  const occupants = projects.filter((p) => priorityOf(p) === target && p.name !== movingName);
  const ativoCount = projects.filter((p) => priorityOf(p) === 'ativo' && p.name !== movingName).length;
  const fallbackTarget: PortfolioColumn =
    target === 'foco' ? (ativoCount < wipLimit.ativo ? 'ativo' : 'proximo') : 'proximo';
  return {
    needsSwap: limit !== null && occupants.length >= limit,
    limit,
    occupants,
    fallbackTarget,
  };
}

export interface ProjectOpenStats {
  open: number;
  q1: number;
  waiting: number;
}

export function projectOpenStats(project: Project, tasks: readonly TaskRecord[]): ProjectOpenStats {
  const openTasks = tasks.filter(
    (t) => t.project === project.name && t.status !== 'concluida' && t.status !== 'descartada',
  );
  const q1 = openTasks.filter((t) => quadOf(t) === 1).length;
  const waitingTasks = openTasks.filter((t) => t.status === 'aguardando-validacao').length;
  const waitingPhases = project.builderdev?.awaiting.length ?? 0;
  return {
    open: openTasks.length,
    q1,
    waiting: waitingTasks + waitingPhases,
  };
}

export type ReviewActionKind = 'bet' | 'cut' | 'pause' | 'keep' | 'milestone' | 'archive' | 'queue' | 'activate';

export interface ReviewAction {
  kind: ReviewActionKind;
  label: string;
  tone: 'sec' | 'ghost';
}

export interface ReviewItem {
  project: Project;
  health: ProjectHealth;
  appetite: ProjectAppetite | null;
  severity: 1 | 2 | 3 | 4 | 5 | 6;
  why: string;
  actions: ReviewAction[];
}

/**
 * Calcula a lista da Revisão semanal em ordem de gravidade (§4.7):
 * 1. atrasado ou apetite estourado
 * 2. parado (>= 5d) ocupando vaga em foco/ativo
 * 3. marco entregue (todas as fases concluídas)
 * 4. pausado há >= 10d
 * 5. na fila (proximo) com vaga em ativo
 * 6. no limite (delta === 0)
 */
export function reviewItems(
  projects: readonly Project[],
  wipLimit: WipLimit,
  reviewed: ReadonlySet<string>,
  nowMs: number,
): ReviewItem[] {
  const vagaAtivo = projects.filter((x) => priorityOf(x) === 'ativo').length < wipLimit.ativo;
  const out: ReviewItem[] = [];

  for (const p of projects) {
    if (reviewed.has(p.name)) continue;
    const h = healthOfProject(p, nowMs);
    const ap = appetiteOfProject(p, nowMs);
    const prio = priorityOf(p);
    const plan = pickCurrentPlan(p);
    const idle = idleDaysOf(p, nowMs);

    if (h.kind === 'atrasado' || (h.kind !== 'entregue' && ap?.over)) {
      const parts: string[] = [];
      if (h.kind === 'atrasado') {
        const meta = formatShortDate(plan?.target);
        const delta = h.days ?? forecastDeltaDays(plan, nowMs) ?? 0;
        const unit = delta === 1 ? 'dia' : 'dias';
        if (plan?.forecast) {
          const prev = formatShortDate(plan.forecast);
          parts.push(`a previsão do ritmo (${prev}) passou da meta (${meta}) em ${delta} ${unit}`);
        } else {
          parts.push(`a meta (${meta}) já venceu há ${delta} ${unit}`);
        }
      }
      if (ap && ap.over) {
        parts.push(`já consumiu ${formatWeeks(ap.usedWeeks)} das ${ap.totalWeeks} semanas de apetite`);
      }
      const joined = parts.join(' e ');
      const why = `${joined.charAt(0).toUpperCase()}${joined.slice(1)}. Aposta de novo, corta escopo ou pausa?`;
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 1,
        why,
        actions: [
          { kind: 'bet', label: 'Apostar +1 semana', tone: 'sec' },
          { kind: 'cut', label: 'Cortar escopo', tone: 'ghost' },
          { kind: 'pause', label: 'Pausar', tone: 'ghost' },
        ],
      });
    } else if (h.kind === 'parado') {
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 2,
        why: `Sem commit há ${idle} dias, mas ocupa uma vaga em ${PROJECT_COL_INFO[prio].label}. Volta a andar ou libera a vaga.`,
        actions: [
          { kind: 'pause', label: 'Pausar', tone: 'sec' },
          { kind: 'keep', label: 'Manter', tone: 'ghost' },
        ],
      });
    } else if (h.kind === 'entregue') {
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 3,
        why: 'Todas as fases do plano foram concluídas. Defina o próximo marco ou arquive.',
        actions: [
          { kind: 'milestone', label: 'Novo marco', tone: 'sec' },
          { kind: 'archive', label: 'Arquivar', tone: 'ghost' },
        ],
      });
    } else if (prio === 'pausado' && idle >= PAUSADO_LONGO_DIAS) {
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 4,
        why: `Pausado há ${idle} dias. Pausa longa costuma ser uma decisão adiada.`,
        actions: [
          { kind: 'queue', label: 'Pôr em Próximo', tone: 'sec' },
          { kind: 'archive', label: 'Arquivar', tone: 'ghost' },
        ],
      });
    } else if (prio === 'proximo' && vagaAtivo) {
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 5,
        why: 'Há vaga em Ativo. É o próximo da fila.',
        actions: [
          { kind: 'activate', label: 'Ativar', tone: 'sec' },
          { kind: 'keep', label: 'Deixar na fila', tone: 'ghost' },
        ],
      });
    } else if (h.kind === 'limite') {
      const meta = formatShortDate(plan?.target);
      out.push({
        project: p,
        health: h,
        appetite: ap,
        severity: 6,
        why: `A previsão é exatamente a meta (${meta}): qualquer atraso estoura.`,
        actions: [{ kind: 'keep', label: 'Ciente', tone: 'ghost' }],
      });
    }
  }

  return out.sort((a, b) => a.severity - b.severity || a.project.name.localeCompare(b.project.name));
}

export interface TimelineSegment {
  status: PhaseStatus;
  xPct: number;
  widthPct: number;
}

export interface TimelineRowModel {
  project: Project;
  priority: PortfolioColumn;
  health: ProjectHealth;
  hasTrack: boolean;
  emptyLabel: string;
  startPct: number;
  endPct: number;
  segments: TimelineSegment[];
  metaPct: number | null;
  metaLabel: string | null;
  appetitePct: number | null;
  appetiteLabel: string | null;
  appetiteOver: boolean;
  overrun: { startPct: number; widthPct: number; deltaDays: number } | null;
  labelPct: number;
  labelText: string;
}

export interface TimelineModel {
  todayPct: number;
  todayLabel: string;
  weeks: Array<{ pct: number; label: string }>;
  rows: TimelineRowModel[];
}

function clampPct(v: number): number {
  return Math.max(0, Math.min(100, Number(v.toFixed(2))));
}

/** Constrói o modelo geométrico percentual da Linha do tempo (livre de DOM e inline style). */
export function buildTimelineModel(projects: readonly Project[], nowMs: number): TimelineModel {
  const todayMs = parseYmdUtc(localYmd(nowMs))!;
  const sorted = [...projects].sort((a, b) => {
    const ai = PORTFOLIO_COLUMNS.indexOf(priorityOf(a) as PortfolioColumn);
    const bi = PORTFOLIO_COLUMNS.indexOf(priorityOf(b) as PortfolioColumn);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi) || a.name.localeCompare(b.name);
  });

  const dates: number[] = [todayMs - 21 * DAY_MS, todayMs + 28 * DAY_MS];

  const resolved = sorted.map((p) => {
    const prio = (priorityOf(p) === 'arquivado' ? 'pausado' : priorityOf(p)) as PortfolioColumn;
    const plan = pickCurrentPlan(p);
    const startMs =
      parseYmdUtc(p.meta?.startedAt) ??
      (prio === 'foco' || prio === 'ativo' ? parseYmdUtc(plan?.created) : null);
    const metaMs = parseYmdUtc(plan?.target);
    const prevMs = parseIsoToYmdUtc(plan?.forecast);
    const appetiteWeeks = p.meta?.apetite ?? null;
    const appetiteEndMs = startMs !== null && appetiteWeeks && appetiteWeeks > 0 ? startMs + appetiteWeeks * 7 * DAY_MS : null;

    if (startMs !== null) dates.push(startMs);
    if (metaMs !== null) dates.push(metaMs);
    if (prevMs !== null) dates.push(prevMs);
    if (appetiteEndMs !== null) dates.push(appetiteEndMs);

    return { p, prio, plan, startMs, metaMs, prevMs, appetiteWeeks, appetiteEndMs };
  });

  const minDate = Math.min(...dates) - 4 * DAY_MS;
  const maxDate = Math.max(...dates) + 7 * DAY_MS;
  const span = Math.max(14 * DAY_MS, maxDate - minDate);
  const toPct = (ms: number): number => clampPct(((ms - minDate) / span) * 100);

  const weeks: Array<{ pct: number; label: string }> = [];
  const stepDays = span > 120 * DAY_MS ? 14 : 7;
  for (let ms = minDate; ms <= maxDate; ms += stepDays * DAY_MS) {
    const pct = toPct(ms);
    if (pct >= 2 && pct <= 98) {
      weeks.push({ pct, label: formatShortDayUtc(ms) });
    }
  }

  const rows: TimelineRowModel[] = resolved.map(({ p, prio, plan, startMs, metaMs, prevMs, appetiteWeeks, appetiteEndMs }) => {
    const health = healthOfProject(p, nowMs);
    if (startMs === null) {
      const base =
        prio === 'proximo' ? 'Na fila · começa quando abrir vaga em Ativo' : 'Não começou · pausado';
      return {
        project: p,
        priority: prio,
        health,
        hasTrack: false,
        emptyLabel: appetiteWeeks ? `${base} · apetite ${appetiteWeeks} sem` : base,
        startPct: 0,
        endPct: 0,
        segments: [],
        metaPct: null,
        metaLabel: null,
        appetitePct: null,
        appetiteLabel: null,
        appetiteOver: false,
        overrun: null,
        labelPct: 0,
        labelText: '',
      };
    }

    const rawEnd = prevMs ?? (metaMs !== null && todayMs > metaMs ? todayMs : metaMs) ?? todayMs;
    const endMs = Math.max(rawEnd, startMs + 2 * DAY_MS);
    const startPct = toPct(startMs);
    const endPct = Math.max(startPct + 1.5, toPct(endMs));
    const totalW = endPct - startPct;

    const phases: PhaseStatus[] = plan?.phases.length ? plan.phases.map((ph) => ph.status) : ['ativa'];
    const gap = phases.length > 1 ? Math.min(0.4, totalW / (phases.length * 6)) : 0;
    const segW = Math.max(0.5, (totalW - gap * (phases.length - 1)) / phases.length);
    const segments: TimelineSegment[] = phases.map((status, idx) => ({
      status,
      xPct: Number((startPct + idx * (segW + gap)).toFixed(2)),
      widthPct: Number(segW.toFixed(2)),
    }));

    const metaPct = metaMs !== null ? toPct(metaMs) : null;
    const metaLabel = metaMs !== null ? formatShortDayUtc(metaMs) : null;

    const appetitePct = appetiteEndMs !== null ? toPct(appetiteEndMs) : null;
    const appetiteLabel = appetiteEndMs !== null ? formatShortDayUtc(appetiteEndMs) : null;
    const appetiteOver = appetiteEndMs !== null && appetiteEndMs < endMs;

    const overrunEndMs = prevMs ?? (metaMs !== null && todayMs > metaMs ? todayMs : null);
    const overrun =
      metaMs !== null && overrunEndMs !== null && overrunEndMs > metaMs
        ? {
            startPct: toPct(metaMs),
            widthPct: Math.max(1, Number((toPct(overrunEndMs) - toPct(metaMs)).toFixed(2))),
            deltaDays: diffDaysUtc(metaMs, overrunEndMs),
          }
        : null;

    const labelAnchorMs = metaMs !== null && metaMs > endMs ? metaMs : endMs;
    const labelPct = Math.min(92, toPct(labelAnchorMs));
    const labelText = prevMs !== null ? `prev. ${formatShortDayUtc(prevMs)}` : metaMs !== null ? `meta ${formatShortDayUtc(metaMs)}` : '';

    return {
      project: p,
      priority: prio,
      health,
      hasTrack: true,
      emptyLabel: '',
      startPct,
      endPct,
      segments,
      metaPct,
      metaLabel,
      appetitePct,
      appetiteLabel,
      appetiteOver,
      overrun,
      labelPct,
      labelText,
    };
  });

  return {
    todayPct: toPct(todayMs),
    todayLabel: formatShortDayUtc(todayMs),
    weeks,
    rows,
  };
}
