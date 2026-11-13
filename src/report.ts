// `builderdev report`: o estado do projeto em texto curto e determinístico, para o `/panorama` escrever em cima. Junta
// o que já existe (planos, previsão, próximo passo, alertas, notas) sem IA e sem gravar nada.
import { type Alert, alertsFor } from './dashboard/alerts';
import { builderdevInfo, type PlanSummary, type SyncVersions } from './dashboard/builderdev';
import { gitInfo } from './dashboard/git-info';
import { planView } from './dashboard/plan-view';
import { listPlans } from './plan/find';
import { type NextPhase, nextState } from './plan/next';
import { CONFIDENCE_LABEL, NOTE_PREFIXES, type Confidence, type PhaseNotes, hasNotes, noteHeadline, readResumeNote } from './plan/notes';
import { formatOutlookLine, localDay, shortDate } from './plan/pace';
import { PRIORITY_LABEL } from './plan/status';

/** Tamanho máximo do texto do relatório, em caracteres. */
export const REPORT_MAX = 4000;
/** Quantas das últimas fases concluídas entram no relatório. */
export const REPORT_PHASES = 5;
/** Alertas listados no texto; os demais viram "(+N)". */
const REPORT_ALERTS = 8;
/** Arquivos citados por item de "fora do escopo". */
const REPORT_FILES = 5;

export type ReportPlan = Pick<PlanSummary, 'id' | 'title' | 'priority' | 'target' | 'forecast' | 'deadline' | 'done' | 'total' | 'error'>;

export interface ReportNote {
  plan: string;
  phase: string;
  /** Onde parou. */
  headline: string;
  next: string | null;
  blocker: string | null;
  confidence: Confidence | null;
}

export interface ReportPhase {
  plan: string;
  phase: string;
  title: string;
  /** Data (ISO) do commit mais recente da fase; vazio se ele não está mais no repositório. */
  date: string;
  notes: PhaseNotes;
}

export interface ReportScope {
  /** Mudanças sem commit fora dos `files` da fase ativa. */
  changes: string[];
  /** Fases entre as `recent` cujos commits mexeram fora dos `files` declarados. */
  phases: Array<{ plan: string; phase: string; files: string[] }>;
}

export interface ProjectReport {
  plans: ReportPlan[];
  /** Dias por fase; `null` sem histórico suficiente. */
  pace: number | null;
  next: NextPhase[];
  alerts: Alert[];
  /** Nota de retomada da fase ativa; `null` sem fase ativa ou sem nota. */
  note: ReportNote | null;
  /** As `REPORT_PHASES` últimas fases concluídas, da mais recente para a mais antiga. */
  recent: ReportPhase[];
  outOfScope: ReportScope;
  sync: SyncVersions;
}

/** Os dados do relatório de `root`, lidos dos planos, do git e dos arquivos locais no momento `now`. */
export async function buildProjectReport(root: string, now: Date = new Date()): Promise<ProjectReport> {
  const info = builderdevInfo(root, now);
  const git = await gitInfo(root).catch(() => null);
  const alerts = alertsFor({ kind: 'builderdev', git, lastActivity: git?.lastActivity ?? null, builderdev: info }, now);

  const views = listPlans(root).flatMap((entry) => {
    try {
      return [planView(root, entry.id, now)];
    } catch {
      return []; // plano ilegível: o resumo dele já traz o erro
    }
  });
  const time = (iso: string) => Date.parse(iso) || 0;
  const recent = views
    .flatMap((view) =>
      view.phases
        .filter((p) => (p.status === 'concluida' || p.status === 'entregue') && p.commits.length)
        .map((p): ReportPhase => ({ plan: view.id, phase: p.id, title: p.title, date: p.commits[0]!.date, notes: p.notes })),
    )
    .sort((a, b) => time(b.date) - time(a.date))
    .slice(0, REPORT_PHASES);

  const active = info.active?.status === 'ativa' ? info.active : null;
  const resume = active && readResumeNote(root, active.plan, active.phase);
  return {
    plans: info.plans.map(({ id, title, priority, target, forecast, deadline, done, total, error }) => ({ id, title, priority, target, forecast, deadline, done, total, error })),
    pace: info.pace,
    next: info.next,
    alerts,
    note:
      active && resume
        ? { plan: active.plan, phase: active.phase, headline: noteHeadline(resume), next: resume.next, blocker: resume.blocker, confidence: resume.confidence }
        : null,
    recent,
    outOfScope: {
      changes: info.outOfScope,
      // Só as fases recentes: o que fugiu do plano há muitas fases já não ajuda a ler o estado de agora.
      phases: views.flatMap((view) =>
        view.phases
          .filter((p) => p.outOfScope.length && recent.some((r) => r.plan === view.id && r.phase === p.id))
          .map((p) => ({ plan: view.id, phase: p.id, files: p.outOfScope })),
      ),
    },
    sync: info.sync,
  };
}

/**
 * O relatório em texto, com no máximo `REPORT_MAX` caracteres. Passando disso, perde as fases recentes, da mais antiga
 * para a mais nova (com os arquivos fora do escopo delas), e só então é cortado no fim.
 */
export function formatProjectReport(report: ProjectReport, now: Date = new Date(), max = REPORT_MAX): string {
  let text = '';
  for (let shown = report.recent.length; shown >= 0; shown--) {
    text = renderReport(report, now, shown);
    if (text.length <= max) return text;
  }
  const marker = '\n[cortado: builderdev report --json]';
  return text.slice(0, max - marker.length).trimEnd() + marker;
}

function renderReport(report: ProjectReport, now: Date, shown: number): string {
  const recent = report.recent.slice(0, shown);
  return [
    ...planLines(report, now),
    ...nextLines(report, now),
    ...alertLines(report.alerts),
    ...noteLines(report),
    ...recentLines(recent, now),
    ...scopeLines(report.outOfScope, recent),
    syncLine(report.sync),
  ].join('\n');
}

function planLines({ plans, pace }: ProjectReport, now: Date): string[] {
  if (!plans.length) return ['planos: nenhum em .dev/plans/'];
  const lines: string[] = [];
  const finished: string[] = [];
  for (const plan of plans) {
    if (plan.error) {
      lines.push(`${plan.id} · plano ilegível: ${plan.error.length > 120 ? `${plan.error.slice(0, 119)}…` : plan.error}`);
    } else if (plan.total > 0 && plan.done === plan.total) {
      finished.push(plan.id);
    } else {
      const parts = [plan.id, ...(plan.priority ? [PRIORITY_LABEL[plan.priority]] : []), `${plan.done}/${plan.total} fases`];
      const outlook = formatOutlookLine(plan, { forecast: plan.forecast, deadline: plan.deadline }, pace, now);
      lines.push([...parts, ...(outlook ? [outlook] : [])].join(' · '));
    }
  }
  if (finished.length) lines.push(`concluídos: ${finished.join(', ')}`);
  return lines;
}

function nextLines({ next }: ProjectReport, now: Date): string[] {
  if (!next.length) return ['próximo: nenhuma fase liberada'];
  return next.map((item, i) => {
    const tags = [item.active ? 'ativa' : null, item.priority ? PRIORITY_LABEL[item.priority] : null, nextState(item, now)].filter(Boolean);
    return `${i ? 'depois' : 'próximo'}: ${item.plan}/${item.phase} · ${item.title}${tags.length ? ` (${tags.join(' · ')})` : ''}`;
  });
}

function alertLines(alerts: Alert[]): string[] {
  if (!alerts.length) return ['alertas: nenhum'];
  const lines = alerts.slice(0, REPORT_ALERTS).map((a) => `alerta${a.severity === 'atencao' ? ' (atenção)' : ''}: ${a.message} [${a.code}]`);
  if (alerts.length > REPORT_ALERTS) lines.push(`alertas: +${alerts.length - REPORT_ALERTS} (ver o painel)`);
  return lines;
}

function noteLines({ note }: ProjectReport): string[] {
  if (!note) return [];
  const parts = [`parou: ${note.headline}`, ...(note.blocker ? [`travado em ${note.blocker}`] : [])];
  const confidence = note.confidence ? ` · confiança ${CONFIDENCE_LABEL[note.confidence]}` : '';
  return [`nota (${note.phase}): ${parts.join('; ')}${confidence}`, ...(note.next ? [`  próximo passo da nota: ${note.next}`] : [])];
}

function recentLines(recent: ReportPhase[], now: Date): string[] {
  if (!recent.length) return [];
  return [
    'últimas fases:',
    ...recent.map((p) => {
      const when = Date.parse(p.date) ? ` (${shortDate(localDay(new Date(p.date)), now)})` : '';
      const notes = hasNotes(p.notes) ? NOTE_PREFIXES.flatMap(({ key, label }) => (p.notes[key] ? [`${label}: ${p.notes[key]}`] : [])).join(' · ') : 'sem notas no commit';
      return `  ${p.plan}/${p.phase}${when} ${notes}`;
    }),
  ];
}

/** Os arquivos sem commit fora do escopo e os das fases de `shown`, as que aparecem em "últimas fases". */
function scopeLines({ changes, phases }: ReportScope, shown: ReportPhase[]): string[] {
  const files = (list: string[]) => `${list.slice(0, REPORT_FILES).join(', ')}${list.length > REPORT_FILES ? ` (+${list.length - REPORT_FILES})` : ''}`;
  return [
    ...(changes.length ? [`fora do escopo, sem commit: ${files(changes)}`] : []),
    ...phases
      .filter((p) => shown.some((s) => s.plan === p.plan && s.phase === p.phase))
      .map((p) => `fora do escopo em ${p.plan}/${p.phase}: ${files(p.files)}`),
  ];
}

function syncLine({ project, plugin, recorded }: SyncVersions): string {
  const mine = project ?? (recorded ? 'com sincronização pendente' : 'sem registro');
  return `builderdev: projeto ${mine} · plugin ${plugin}${project === plugin ? '' : ' (builderdev sync --check)'}`;
}
