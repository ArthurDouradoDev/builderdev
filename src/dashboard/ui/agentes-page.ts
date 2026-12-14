import type { agentsView } from '../agents-view';
import { writeToken } from './api';
import { h } from './dom';

type Data = Awaited<ReturnType<typeof agentsView>>;
const number = new Intl.NumberFormat('pt-BR').format;
const sessionDate = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const eventTime = new Intl.DateTimeFormat('pt-BR', { timeStyle: 'short' });
const key = (s: Data['sessions'][number]) => `${s.project}/${s.id}`;
const eventLabels: Record<string, string> = { user: 'Você', assistant: 'Agente', tool: 'Ferramenta' };

function timestamp(value: string, format = sessionDate): HTMLElement {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? h('span', {}, 'Horário indisponível')
    : h('time', { datetime: value, title: sessionDate.format(date) }, format.format(date));
}

export function createAgentsPage(
  host: HTMLElement,
  active: () => boolean,
  root: () => string,
  onSummary?: (summary: { todayCostUsd: number | null }) => void,
) {
  let data: Data | null = null, lastJson = '', error = '', generation = 0;
  let checkedAt: string | null = null;
  let showAllOpenings = false;
  let listScroll = 0;
  let listProject = '';
  type CostPeriod = 'all' | 'today' | '7d' | '30d';
  let period: CostPeriod = 'all';
  const params = () => new URLSearchParams(location.hash.split('?')[1] || location.search);
  function agentsHash(patch: Record<string, string>) {
    const p = params();
    for (const [name, value] of Object.entries(patch)) {
      if (value) p.set(name, value);
      else p.delete(name);
    }
    const query = p.toString();
    return `#/agentes${query ? `?${query}` : ''}`;
  }

  function render() {
    const p = params(), costs = p.get('ag') === 'costs';
    const restoreTab = host.querySelector('.agent-tabs')?.contains(document.activeElement);
    const head = h('div', { class: 'agent-heading' },
      h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, 'Agentes'), h('p', {}, 'Histórico local do Claude Code. Status ao vivo indisponível.'),
        checkedAt ? h('p', { class: 'muted' }, 'Última leitura · ', timestamp(checkedAt)) : null)),
      h('nav', { class: 'agent-tabs', 'aria-label': 'Seções de Agentes' },
        h('a', { href: agentsHash({ ag: '' }), 'aria-current': costs ? 'false' : 'page' }, 'Sessões'),
        h('a', { href: agentsHash({ ag: 'costs' }), 'aria-current': costs ? 'page' : 'false' }, 'Tokens e custos')),
    );
    function replace(...content: HTMLElement[]) {
      host.replaceChildren(head, ...content);
      if (restoreTab) head.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
    }
    if (!data) {
      replace(h('p', { class: 'empty', role: error ? 'alert' : 'status' }, error || 'Carregando sessões…'));
      return;
    }
    const sessions = data.sessions;
    if (costs) {
      const nowMs = Date.now();
      const todayYmd = new Date(nowMs).toDateString();
      const filteredSessions = sessions.filter((s) => {
        if (period === 'all') return true;
        if (period === 'today') return s.end != null && new Date(s.end).toDateString() === todayYmd;
        const ms = Date.parse(s.end || '');
        if (!Number.isFinite(ms)) return false;
        const days = period === '7d' ? 7 : 30;
        return nowMs - ms <= days * 86_400_000;
      });
      const periodSelect = h(
        'select',
        { class: 'select', 'aria-label': 'Período de custos' },
        h('option', { value: 'all', selected: period === 'all' }, 'Todo o histórico'),
        h('option', { value: 'today', selected: period === 'today' }, 'Hoje'),
        h('option', { value: '7d', selected: period === '7d' }, 'Últimos 7 dias'),
        h('option', { value: '30d', selected: period === '30d' }, 'Últimos 30 dias'),
      ) as HTMLSelectElement;
      periodSelect.addEventListener('change', () => {
        period = periodSelect.value as CostPeriod;
        render();
        host.querySelector<HTMLElement>('.agent-cost-heading select')?.focus();
      });

      const totals = new Map<string, { project: string; model: string; input: number; output: number; cacheRead: number; cacheCreation: number; missingInput: boolean; missingOutput: boolean; cost: number | null }>();
      for (const s of filteredSessions) for (const [model, usage] of Object.entries(s.usageByModel)) {
        const id = JSON.stringify([s.project, model]);
        const sum = totals.get(id) ?? { project: s.project, model, input: 0, output: 0, cacheRead: 0, cacheCreation: 0, missingInput: false, missingOutput: false, cost: 0 };
        sum.input += usage.input; sum.output += usage.output; sum.cacheRead += usage.cacheRead; sum.cacheCreation += usage.cacheCreation;
        sum.missingInput ||= s.usageGapsByModel[model]?.includes('input') ?? false;
        sum.missingOutput ||= s.usageGapsByModel[model]?.includes('output') ?? false;
        const amount = s.costs[model]; sum.cost = amount == null || sum.cost === null ? null : sum.cost + amount;
        totals.set(id, sum);
      }
      const rows = [...totals.values()].map(sum => h('tr', {}, h('td', {}, sum.project), h('td', {}, sum.model), h('td', {}, sum.missingInput ? `${number(sum.input)} (parcial)` : number(sum.input)), h('td', {}, sum.missingOutput ? `${number(sum.output)} (parcial)` : number(sum.output)), h('td', {}, number(sum.cacheRead)), h('td', {}, number(sum.cacheCreation)), h('td', {}, sum.cost === null ? 'indisponível' : `US$ ${sum.cost.toFixed(4)}`)));
      const compactions = filteredSessions.reduce((n, s) => n + s.compactions, 0);
      const amounts = [...totals.values()];
      const tokens = amounts.reduce((n, row) => n + row.input + row.output + row.cacheRead + row.cacheCreation, 0);
      const cost = amounts.reduce((n, row) => n + (row.cost ?? 0), 0), partial = amounts.some(row => row.cost === null);
      const kpis = h('div', { class: 'f7-kpis f7-kpis-four' },
        h('div', { class: 'card f7-kpi' }, h('small', {}, 'Sessões históricas'), h('strong', {}, number(filteredSessions.length)), h('span', {}, 'estado atual indisponível')),
        h('div', { class: 'card f7-kpi' }, h('small', {}, 'Tokens'), h('strong', {}, number(tokens)), h('span', {}, amounts.some(row => row.missingInput || row.missingOutput) ? 'parcial · uso ausente' : 'entrada, saída e cache')),
        h('div', { class: 'card f7-kpi' }, h('small', {}, 'Custo estimado'), h('strong', {}, !amounts.length || amounts.every(row => row.cost === null) ? 'Indisponível' : `US$ ${cost.toFixed(4)}`), h('span', {}, partial ? 'parcial · dados ou preço ausentes' : 'API padrão · sem descontos')),
        h('div', { class: 'card f7-kpi' }, h('small', {}, 'Compactações'), h('strong', {}, `${filteredSessions.some(s => s.compactionsEstimated) ? '~' : ''}${compactions}`), h('span', {}, filteredSessions.some(s => s.compactionsEstimated) ? 'inclui estimativas' : 'registradas')));
      const OPENING_LIMIT = 15;
      const visibleOpenings = showAllOpenings ? filteredSessions : filteredSessions.slice(0, OPENING_LIMIT);
      const toggleOpeningsBtn =
        filteredSessions.length > OPENING_LIMIT
          ? (() => {
              const btn = h(
                'button',
                { type: 'button', class: 'btn sec sm' },
                showAllOpenings ? 'Mostrar menos' : `Ver todas (${filteredSessions.length})`,
              );
              btn.addEventListener('click', () => {
                showAllOpenings = !showAllOpenings;
                render();
              });
              return btn;
            })()
          : null;
      replace(
        h('div', { class: 'agent-cost-heading' }, h('h2', {}, 'Tokens e custos'), periodSelect),
        kpis,
        h('p', { class: 'muted' }, data.note),
        h('div', { class: 'card f7-table' }, h('table', {}, h('thead', {}, h('tr', {}, ...['Projeto', 'Modelo', 'Entrada', 'Saída', 'Cache lido', 'Cache criado', 'Estimativa'].map(x => h('th', {}, x)))), h('tbody', {}, ...rows))),
        h(
          'section',
          { class: 'card memory-reader' },
          h('div', { class: 'card-h' }, h('h2', {}, 'Abertura por sessão'), toggleOpeningsBtn),
          ...visibleOpenings.map(s => h('p', {}, `${s.project} · ${s.id} · ${number(s.openingTokens)} tokens`)),
        ),
        ...(!rows.length ? [h('p', { class: 'empty' }, 'Nenhum consumo disponível para este período.')] : []),
      );
      return;
    }
    if (!sessions.length) {
      replace(h('p', { class: 'card agent-empty' }, 'Nenhum histórico de sessão encontrado nos projetos desta pasta.'));
      return;
    }

    const projects = [...new Set(sessions.map((session) => session.project))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const requestedProject = p.get('project') ?? '';
    const project = projects.includes(requestedProject) ? requestedProject : '';
    const visible = project ? sessions.filter((session) => session.project === project) : sessions;
    const selected = visible.find((session) => key(session) === p.get('session')) ?? visible[0]!;

    const oldList = host.querySelector('.agent-session-list');
    const active = document.activeElement;
    const restoreFilter = active?.id === 'agent-project-filter';
    const restoreSession = oldList?.contains(active);
    if (project !== listProject) listScroll = 0;
    else if (oldList) listScroll = oldList.scrollTop;
    listProject = project;

    const filter = h('select', { class: 'select', id: 'agent-project-filter', 'aria-label': 'Filtrar sessões por projeto' },
      h('option', { value: '' }, 'Todos os projetos'),
      ...projects.map((name) => h('option', { value: name }, name)),
    ) as HTMLSelectElement;
    filter.value = project;
    filter.addEventListener('change', () => { location.hash = agentsHash({ project: filter.value, session: '' }); });

    let currentLink: HTMLElement | undefined;
    const list = h('div', { class: 'agent-session-list' }, ...visible.map((session) => {
      const link = h('a', {
        class: 'agent-session',
        href: agentsHash({ session: key(session) }),
        'aria-current': session === selected ? 'true' : 'false',
      }, h('strong', {}, session.project), h('span', {}, timestamp(session.end), h('span', { class: 'mono' }, ` · ${session.id.slice(0, 8)}`)));
      if (session === selected) currentLink = link;
      return link;
    }));
    list.addEventListener('scroll', () => { listScroll = list.scrollTop; });
    replace(h('div', { class: 'agent-layout' },
      h('section', { class: 'card agent-list', 'aria-labelledby': 'agent-sessions-title' },
        h('div', { class: 'agent-list-header' },
          h('h2', { id: 'agent-sessions-title' }, `Sessões (${number(visible.length)})`), filter),
        list),
      renderSession(selected),
    ));
    list.scrollTop = listScroll;
    if (restoreFilter) filter.focus({ preventScroll: true });
    if (restoreSession) currentLink?.focus({ preventScroll: true });
  }

  function renderSession(session: Data['sessions'][number]): HTMLElement {
    const usage = Object.values(session.usageByModel).reduce((n, item) => n + item.input + item.output + item.cacheRead + item.cacheCreation, 0);
    const partial = Object.values(session.usageGapsByModel).some((gaps) => gaps.includes('input') || gaps.includes('output'));
    const costs = Object.values(session.costs);
    const knownCosts = costs.filter((value): value is number => value !== null);
    const cost = knownCosts.length
      ? `US$ ${knownCosts.reduce((sum, value) => sum + value, 0).toFixed(4)}${knownCosts.length < costs.length ? ' (parcial)' : ''}`
      : 'Indisponível';
    const copyStatus = h('span', { class: 'muted', role: 'status' });
    const copy = h('button', { type: 'button', class: 'btn sec sm' }, 'Copiar ID');
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(session.id);
        copyStatus.textContent = 'ID copiado.';
      } catch {
        copyStatus.textContent = 'Cópia indisponível. Você pode selecionar o ID.';
      }
    });
    const metrics = [
      ['Modelo', Object.keys(session.usageByModel).join(', ') || 'Indisponível'],
      ['Tokens', `${number(usage)}${partial ? ' (parcial)' : ''}`],
      ['Custo estimado', cost],
      ['Tokens na abertura', number(session.openingTokens)],
      ['Compactações', `${session.compactionsEstimated ? '~' : ''}${number(session.compactions)}`],
    ];
    return h('article', { class: 'card agent-detail' },
      h('header', { class: 'agent-detail-header' },
        h('h2', {}, session.project),
        h('p', { class: 'muted' }, 'Última atividade ', timestamp(session.end)),
        h('div', { class: 'agent-session-id' }, h('code', {}, session.id), copy, copyStatus)),
      h('dl', { class: 'agent-metrics' }, ...metrics.map(([label, value]) =>
        h('div', {}, h('dt', {}, label), h('dd', {}, value)))),
      h('section', { class: 'agent-events' },
        h('h3', {}, 'Eventos recentes'),
        session.recentEvents.length
          ? h('ol', {}, ...session.recentEvents.map((event) => h('li', {},
            h('div', {}, h('strong', {}, eventLabels[event.kind] ?? event.kind), timestamp(event.timestamp, eventTime)),
            h('p', {}, event.text))))
          : h('p', { class: 'muted' }, 'Nenhum evento recente registrado.')),
    );
  }
  async function reload() {
    const n = ++generation, currentRoot = root(); error = '';
    let changed = data === null;
    try {
      const res = await fetch('/api/agents', { headers: { 'x-builderdev-token': writeToken() }, cache: 'no-store' });
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      const next = await res.json() as Data;
      if (n === generation && currentRoot === root()) {
        const nextJson = JSON.stringify(next);
        changed = data === null || nextJson !== lastJson;
        lastJson = nextJson;
        data = next;
        checkedAt = new Date().toISOString();
        const todayYmd = new Date(checkedAt).toDateString();
        let todayCostUsd: number | null = null;
        let incomplete = false;
        for (const s of next.sessions) {
          if (!s.end || new Date(s.end).toDateString() !== todayYmd) continue;
          const costs = Object.values(s.costs);
          if (!costs.length || costs.some((cost) => cost == null)) incomplete = true;
          for (const val of costs) if (val != null) todayCostUsd = (todayCostUsd ?? 0) + val;
        }
        onSummary?.({ todayCostUsd: incomplete ? null : todayCostUsd });
      }
    } catch (err) {
      if (n === generation && currentRoot === root()) { error = (err as Error).message; changed = true; onSummary?.({ todayCostUsd: null }); }
    } finally {
      if (n === generation && changed && active()) render();
    }
  }
  function invalidate() { generation++; data = null; checkedAt = null; onSummary?.({ todayCostUsd: null }); lastJson = ''; error = ''; listScroll = 0; listProject = ''; }
  return { render, reload, invalidate };
}
