import type { MemoryEntry, MemoryKind } from '../memory-view';
import { writeToken } from './api';
import { h, markdown } from './dom';
import { routeHash } from './router';

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const foldedText = new WeakMap<MemoryEntry, string>();
const searchHaystack = (e: MemoryEntry): string => {
  let cached = foldedText.get(e);
  if (cached === undefined) {
    cached = fold(`${e.project} ${e.name} ${e.content}`);
    foldedText.set(e, cached);
  }
  return cached;
};
const keyOf = (e: MemoryEntry) => `${e.project}/${e.kind}/${e.name}`;

export function createMemoryPage(host: HTMLElement, isActive: () => boolean, getRoot: () => string) {
  let entries: MemoryEntry[] | null = null;
  let lastJson = '';
  let loading = false, error = '', generation = 0;
  let kind: MemoryKind | 'all' = 'memory', project = '', query = '', selected = '';

  const render = () => {
    const head = h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, 'Memória e erros'), h('p', {}, 'Conhecimento, erros e referências dos projetos.')));
    const refresh = h('button', { class: 'btn sec sm', type: 'button', disabled: loading }, loading ? 'Atualizando…' : 'Atualizar');
    refresh.addEventListener('click', () => void reload());
    head.append(refresh);
    if (!entries) {
      host.replaceChildren(head, h('p', { class: 'empty', role: 'status' }, error || 'Carregando memória…'));
      return;
    }
    const tabs = h('div', { class: 'memory-tabs' });
    for (const [id, label] of [['memory', 'Conhecimento'], ['errors', 'Erros'], ['refs', 'Referências'], ['all', 'Tudo']] as const) {
      const button = h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': String(kind === id) }, label);
      button.addEventListener('click', () => { kind = id; render(); }); tabs.append(button);
    }
    const picker = h('select', { 'aria-label': 'Filtrar por projeto' }, h('option', { value: '' }, 'Todos os projetos'),
      ...Array.from(new Set(entries.map(e => e.project))).sort().map(name => h('option', { value: name, selected: project === name }, name)));
    picker.addEventListener('change', () => { project = picker.value; render(); });
    const search = h('input', { id: 'memory-q', type: 'search', placeholder: 'Buscar na memória', 'aria-label': 'Buscar na memória', value: query });
    const list = h('div', { class: 'memory-list' });
    const reader = h('article', { class: 'card memory-reader' });
    const update = () => {
      const term = fold(query.trim());
      const items = entries!.filter(e => (kind === 'all' || e.kind === kind) && (!project || e.project === project) && (!term || searchHaystack(e).includes(term)));
      const current = items.find(e => keyOf(e) === selected) ?? items[0];
      selected = current ? keyOf(current) : '';
      list.replaceChildren(...items.map(e => {
        const b = h('button', { type: 'button', class: 'memory-item', 'aria-pressed': String(selected === keyOf(e)) },
          h('span', {}, `${e.project} · ${e.kind}${e.date ? ` · ${e.date}` : ''}`), h('strong', {}, e.title || e.name), e.summary ? h('span', {}, e.summary) : null);
        b.addEventListener('click', () => { selected = keyOf(e); update(); }); return b;
      }));
      if (!items.length) list.append(h('p', { class: 'empty' }, 'Nenhum documento encontrado.'));
      reader.replaceChildren(current ? h('div', {}, h('h2', {}, current.title || current.name), h('p', {}, h('a', { href: routeHash({ view: 'project', name: current.project }) }, current.project),
        current.date ? ' · ' + current.date : ''),
        current.summary ? h('p', {}, current.summary) : null, markdown(current.body ?? current.content),
        current.tags?.length ? h('p', { class: 'memory-tags' }, ...current.tags.map(tag => h('span', {}, '#' + tag))) : null,
        h('details', {}, h('summary', {}, 'Dados do arquivo'), h('p', {}, current.name + ' · ' + current.size + ' bytes'))) : h('p', {}, 'Selecione um documento.'));
    };
    search.addEventListener('input', () => { query = search.value; update(); }); update();
    const indexEntries = entries.filter(e => e.kind === 'memory' && e.name === 'index.md');
    const indexBytes = indexEntries.reduce((sum, e) => sum + e.size, 0);
    const indexLines = indexEntries.reduce((sum, e) => sum + e.content.split(/\r?\n/).filter(Boolean).length, 0);
    const indexTokens = Math.ceil(indexBytes / 4);
    host.replaceChildren(
      head,
      ...(error ? [h('p', { role: 'alert' }, error)] : []),
      h(
        'div',
        { class: 'memory-filters' },
        picker,
        h('details', { class: 'memory-index' }, h('summary', {}, 'Métricas do índice'), h('span', {}, `index.md · ${indexLines} linhas · ~${indexTokens.toLocaleString('pt-BR')} tok (${indexBytes} bytes)`)),
      ),
      tabs,
      h('div', { class: 'memory-layout' }, h('div', { class: 'memory-list-wrap' }, search, list), reader),
    );
  };
  async function reload(): Promise<void> {
    const current = ++generation, root = getRoot();
    const hadEntries = entries !== null;
    loading = true; error = '';
    if (!hadEntries && isActive()) render();
    let changed = !hadEntries;
    try {
      const response = await fetch('/api/memory', { headers: { 'x-builderdev-token': writeToken() }, cache: 'no-store' });
      if (!response.ok) throw new Error(`Erro ${response.status} ao ler memória`);
      const data = await response.json() as { entries: MemoryEntry[] };
      if (current !== generation || root !== getRoot()) return;
      const nextJson = JSON.stringify(data.entries);
      changed = !hadEntries || nextJson !== lastJson;
      lastJson = nextJson;
      entries = data.entries;
      if (project && !entries.some(e => e.project === project)) project = '';
    } catch (err) {
      if (current !== generation || root !== getRoot()) return;
      error = (err as Error).message;
      changed = true;
    } finally {
      if (current === generation) { loading = false; if (changed && isActive()) render(); }
    }
  }
  function invalidate(): void { generation++; entries = null; lastJson = ''; loading = false; error = ''; selected = ''; }
  return { render, reload, invalidate };
}
