import type { agentsView } from '../agents-view';
import { writeToken } from './api';
import { h } from './dom';

type Data = Awaited<ReturnType<typeof agentsView>>;
const number = (n: number) => new Intl.NumberFormat('pt-BR').format(n);
const key = (s: Data['sessions'][number]) => `${s.project}/${s.id}`;
const disabled = (label: string) => h('button', { class: 'btn sec sm', type: 'button', disabled: true, title: 'chega na Fase 2' }, label);

export function createAgentsPage(
  host: HTMLElement,
  active: () => boolean,
  root: () => string,
  onSummary?: (summary: { todayCostUsd: number }) => void,
) {
  let data: Data | null = null, lastJson = '', error = '', generation = 0;
  let showAllOpenings = false;
  type CostPeriod = 'all' | 'today' | '7d' | '30d';
  let period: CostPeriod = 'all';
  const params = () => new URLSearchParams(location.hash.split('?')[1] || location.search);
  const change = (patch: Record<string, string>) => { const p = params(); for (const [k, v] of Object.entries(patch)) p.set(k, v); location.hash = `#/agentes?${p}`; };
  function render() {
    const p = params(), costs = p.get('ag') === 'costs';
    const head = h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, costs ? 'Tokens e custos' : 'Agentes'), h('p', {}, costs ? 'Consumo estimado a partir dos históricos locais.' : 'Históricos locais de sessões; estado em tempo real indisponível.')));
    const nav = h('button', { type: 'button', class: 'btn sec sm' }, costs ? '← Agentes' : 'Tokens e custos →');
    nav.addEventListener('click', () => change({ ag: costs ? 'sessions' : 'costs' })); head.append(h('div', { class: 'f7-actions' }, nav, costs ? null : disabled('Delegar tarefa')));
    if (!data) { host.replaceChildren(head, h('p', { role: error ? 'alert' : 'status' }, error || 'Carregando sessões…')); return; }
    const sessions = data.sessions;
    if (costs) {
      const nowMs = Date.now();
      const todayYmd = new Date(nowMs).toISOString().slice(0, 10);
      const filteredSessions = sessions.filter((s) => {
        if (period === 'all') return true;
        if (period === 'today') return s.end?.slice(0, 10) === todayYmd;
        const ms = Date.parse(s.end || '');
        if (!Number.isFinite(ms)) return false;
        const days = period === '7d' ? 7 : 30;
        return nowMs - ms <= days * 86_400_000;
      });
      const periodSelect = h(
        'select',
        { class: 'select f7-select', 'aria-label': 'Período de custos' },
        h('option', { value: 'all', selected: period === 'all' }, 'Todo o histórico'),
        h('option', { value: 'today', selected: period === 'today' }, 'Hoje'),
        h('option', { value: '7d', selected: period === '7d' }, 'Últimos 7 dias'),
        h('option', { value: '30d', selected: period === '30d' }, 'Últimos 30 dias'),
      ) as HTMLSelectElement;
      periodSelect.addEventListener('change', () => {
        period = periodSelect.value as CostPeriod;
        render();
      });
      head.querySelector('.f7-actions')?.prepend(periodSelect);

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
      host.replaceChildren(
        head,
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
    const selected = sessions.find(s => key(s) === p.get('session')) ?? sessions[0];
    const list = h('div', { class: 'card memory-list' }, h('h2', {}, `Históricos · ${sessions.length}`), ...sessions.map(s => {
      const b = h('button', { type: 'button', class: 'memory-item', 'aria-pressed': String(s === selected) }, h('strong', {}, s.project), h('span', {}, `${s.id} · última atividade ${s.end}`));
      b.addEventListener('click', () => change({ session: key(s) })); return b;
    }));
    const usage = selected && Object.values(selected.usageByModel).reduce((n, item) => n + item.input + item.output + item.cacheRead + item.cacheCreation, 0);
    const partialUsage = selected && Object.values(selected.usageGapsByModel).some(gaps => gaps.includes('input') || gaps.includes('output'));
    const estimates = selected && Object.values(selected.costs);
    const sessionCost = estimates && estimates.some(value => value === null) ? 'indisponível ou parcial' : `US$ ${(estimates ?? []).reduce<number>((n, value) => n + (value ?? 0), 0).toFixed(4)}`;
    const detail = selected ? h('article', { class: 'card memory-reader' }, h('h2', {}, selected.project), h('p', {}, `${selected.id} · última atividade ${selected.end}`), h('p', {}, `Modelo: ${Object.keys(selected.usageByModel).join(', ') || 'indisponível'} · tokens: ${number(usage ?? 0)}${partialUsage ? ' (parcial)' : ''} · custo estimado: ${sessionCost}`), h('p', {}, `Abertura: ${number(selected.openingTokens)} tokens · compactações: ${selected.compactionsEstimated ? '~' : ''}${selected.compactions}`), disabled('Orientar'), disabled('Retomar'), h('h3', {}, 'Eventos recentes'), ...selected.recentEvents.map(e => h('p', {}, h('strong', {}, `${e.timestamp} · ${e.kind}: `), e.text))) : h('article', { class: 'card memory-reader' }, 'Nenhuma sessão disponível.');
    host.replaceChildren(head, h('div', { class: 'memory-layout f7-agent-layout' }, list, detail));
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
        const todayYmd = new Date().toISOString().slice(0, 10);
        let todayCostUsd = 0;
        for (const s of next.sessions) {
          if (s.end?.slice(0, 10) !== todayYmd) continue;
          for (const val of Object.values(s.costs)) {
            if (typeof val === 'number') todayCostUsd += val;
          }
        }
        onSummary?.({ todayCostUsd });
      }
    } catch (err) {
      if (n === generation && currentRoot === root()) { error = (err as Error).message; changed = true; }
    } finally {
      if (n === generation && changed && active()) render();
    }
  }
  function invalidate() { generation++; data = null; lastJson = ''; error = ''; }
  return { render, reload, invalidate };
}
