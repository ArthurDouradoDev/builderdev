import { type PlanSummary, type ProjectPage, createPlanApi } from './api';
import { ago, outlookLine, renderAlerts, renderBar, renderChanges } from './cards';
import { formatDate, h, plural } from './dom';
import { showAsk, showToast } from './overlays';
import { type Route, routeHash } from './router';

/** Página do projeto: cabeçalho com o resumo do git e a lista de planos, do mais recente ao mais antigo. */
export function renderProjectPage(
  { project: p, plans }: ProjectPage,
  now: number,
  onMutated?: () => Promise<void>,
  onNavigate?: (route: Route) => void,
): HTMLElement {
  const g = p.git;
  const where = h('p', { class: 'page__sub' });
  if (g) {
    where.append(h('span', { class: 'mono' }, g.detached ? `destacado em ${g.branch}` : g.branch));
    if (g.lastCommit) {
      where.append(' · ', h('span', { class: 'page__commit', title: `${g.lastCommit.hash} · ${g.lastCommit.author}` }, `“${g.lastCommit.subject}”`));
      where.append(' · ', h('time', { datetime: g.lastCommit.date, title: new Date(g.lastCommit.date).toLocaleString('pt-BR') }, ago(g.lastCommit.date, now)));
    } else {
      where.append(' · nenhum commit ainda');
    }
  } else {
    where.append(p.error ? 'não foi possível ler o git' : 'pasta sem git');
  }

  const head = h('header', { class: 'page__head' }, h('h1', { class: 'page__title' }, p.name), where);
  if (g) {
    const changes = h('p', { class: 'page__sub' });
    renderChanges(changes, p);
    changes.append(` · ${g.commitsLast7Days > 0 ? `${plural(g.commitsLast7Days, 'commit', 'commits')} em 7 dias` : 'nenhum commit em 7 dias'}`);
    head.append(changes);
  }
  if (p.error) head.append(h('p', { class: 'card__error' }, p.error));
  const page = h('div', { class: 'page' }, head);

  if (p.kind !== 'builderdev') {
    page.append(h('p', { class: 'empty' }, 'Este projeto não usa o BuilderDev. Para adotar: ', h('code', {}, '/builderdev:setup')));
    return page;
  }

  const activePlan = p.builderdev?.active?.plan ?? null;
  const currentPlan = plans.find((plan) => plan.id === activePlan) ??
    plans.find((plan) => plan.phases.some((phase) => phase.status === 'entregue' || phase.status === 'pendente' || phase.status === 'bloqueada'));
  const next = currentPlan?.phases.find((phase) => phase.status === 'entregue') ??
    currentPlan?.phases.find((phase) => phase.status === 'ativa') ??
    currentPlan?.phases.find((phase) => phase.status === 'pendente') ??
    currentPlan?.phases.find((phase) => phase.status === 'bloqueada');
  if (currentPlan && next) {
    const label = next.status === 'entregue' ? 'Conferir entrega' :
      next.status === 'bloqueada' ? 'Fase bloqueada' : 'Próximo passo';
    page.append(h('section', { class: 'card agora-col project-next' }, h('h2', {}, label),
      h('a', { href: routeHash({ view: 'plan', name: p.name, plan: currentPlan.id, phase: next.id }) },
        next.title || next.id)));
  }

  const alerts = h('ul', { class: 'card__alerts page__alerts' });
  renderAlerts(alerts, p.alerts.filter((alert) => !alert.plan));
  const byCause = new Map<string, typeof p.alerts>();
  for (const alert of p.alerts) {
    if (alert.plan) byCause.set(alert.code, [...(byCause.get(alert.code) ?? []), alert]);
  }
  const causeLabels = { 'plano-atrasado': 'Planos atrasados', 'plano-em-risco': 'Planos em risco', 'plano-parado': 'Planos parados' };
  for (const [cause, items] of byCause) {
    alerts.append(h('li', {}, h('details', {},
      h('summary', {}, (causeLabels[cause as keyof typeof causeLabels] ?? 'Atenção') + ' · ' + items.length),
      h('ul', {}, ...items.map((alert) => h('li', {}, h('a', {
        href: routeHash({ view: 'plan', name: p.name, plan: alert.plan!, phase: null }),
      }, alert.message)))),
    )));
  }
  if (alerts.childElementCount) page.append(alerts);

  const list = h('ul', { class: 'plans' }, ...plans.map((plan) => planRow(p.name, plan, plan.id === activePlan ? p.builderdev!.active!.phase : null, now)));
  const newPlanBtn = h('button', { type: 'button', class: 'btn pri sm' }, '+ Novo plano');
  newPlanBtn.addEventListener('click', () => {
    showAsk({
      title: `Novo plano em ${p.name}`,
      body: 'Cria um arquivo de plano válido em .dev/plans/<slug>.md com a fase inicial f1.',
      okLabel: 'Criar plano',
      input: true,
      requireInput: true,
      emptyInputMessage: 'Informe o título do plano',
      placeholder: 'Ex.: Refatorar camada de autenticação',
      onConfirm: async (title) => {
        try {
          const res = await createPlanApi(p.name, { title });
          await onMutated?.();
          showToast(`Plano criado em ${res.planPath}`);
          onNavigate?.({ view: 'plan', name: p.name, plan: res.planId, phase: null });
        } catch (err) {
          showToast((err as Error).message || 'Não foi possível criar o plano');
        }
      },
    });
  });

  page.append(
    h(
      'section',
      { class: 'page__section', 'aria-labelledby': 'plans-title' },
      h(
        'div',
        { class: 'pagehead' },
        h('h2', { class: 'section-title', id: 'plans-title' }, 'Planos ', h('span', { class: 'section-title__count' }, String(plans.length))),
        h('div', { class: 'actions' }, newPlanBtn),
      ),
      plans.length ? list : h('p', { class: 'empty' }, 'Nenhum plano em .dev/plans.'),
    ),
  );
  return page;
}

function planRow(project: string, plan: PlanSummary, activePhase: string | null, now: number): HTMLElement {
  const href = routeHash({ view: 'plan', name: project, plan: plan.id, phase: null });
  const meta = h('p', { class: 'plan-row__meta' }, h('span', { class: 'mono' }, plan.id));
  if (plan.created) meta.append(` · criado em ${formatDate(plan.created)}`);

  const row = h(
    'li',
    { class: `plan-row${activePhase ? ' plan-row--active' : ''}${plan.error ? ' plan-row--erro' : ''}` },
    h('h3', { class: 'plan-row__title' }, plan.error ? h('span', {}, plan.title || plan.id) : h('a', { class: 'plan-row__link', href }, plan.title || plan.id)),
    meta,
  );

  if (plan.error) {
    row.append(h('p', { class: 'card__error' }, plan.error));
    return row;
  }

  const bar = h('span', { class: 'bar', role: 'img' });
  renderBar(bar, plan);
  row.append(
    h(
      'div',
      { class: 'plan-row__progress' },
      bar,
      h('span', { class: 'bd__count' }, plan.total ? `${plan.done}/${plural(plan.total, 'fase', 'fases')}` : 'nenhuma fase no YAML'),
    ),
  );

  const outlook = outlookLine(plan, now, 'plan-row__outlook');
  if (outlook) row.append(outlook);

  const notes = h('p', { class: 'plan-row__notes' });
  if (activePhase) {
    const phase = plan.phases.find((x) => x.id === activePhase);
    notes.append(h('span', { class: 'status status--ativa' }, h('span', { class: 'status__icon', 'aria-hidden': 'true' }, '●'), `ativa: ${activePhase}${phase ? ` · ${phase.title}` : ''}`));
  } else if (plan.total && plan.done === plan.total) {
    notes.append(h('span', { class: 'status status--concluida' }, h('span', { class: 'status__icon', 'aria-hidden': 'true' }, '✓'), 'concluído'));
  } else if (plan.total && plan.done + plan.counts.entregue === plan.total) {
    notes.append(h('span', { class: 'status status--entregue' }, h('span', { class: 'status__icon', 'aria-hidden': 'true' }, '◐'), 'entregue, aguardando validação'));
  } else {
    const next = plan.phases.find((x) => x.status === 'pendente');
    if (next) notes.append(`próxima: ${next.id} · ${next.title}`);
  }
  if (plan.lintErrors) notes.append(h('span', { class: 'plan-row__lint' }, `▲ ${plural(plan.lintErrors, 'erro', 'erros')} no lint`));
  if (notes.childNodes.length) row.append(notes);
  return row;
}

/** Trilha de volta: "← Projetos" ou "← Projetos / betterdev". */
export function crumbs(items: Array<[string, string]>): HTMLElement {
  const nav = h('nav', { class: 'crumbs', 'aria-label': 'Navegação' });
  items.forEach(([label, href], i) => {
    if (i) nav.append(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true' }, '/'));
    nav.append(h('a', { href, class: 'crumbs__link' }, i === 0 ? `← ${label}` : label));
  });
  return nav;
}
