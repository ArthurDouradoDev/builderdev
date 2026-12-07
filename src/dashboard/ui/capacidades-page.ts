import type { capabilitiesView } from '../capabilities-view';
import { writeToken } from './api';
import { h } from './dom';
import { openContextMenu, showAsk, showToast } from './overlays';

type Data = Awaited<ReturnType<typeof capabilitiesView>>;
export function createCapabilitiesPage(
  host: HTMLElement,
  active: () => boolean,
  root: () => string,
  onSummary?: (summary: { mcpCount: number }) => void,
) {
  let data: Data | null = null, lastJson = '', error = '', query = '', generation = 0;
  async function changeSkill(action: 'type' | 'active' | 'resolve-type' | 'resolve-active' | 'promote' | 'add', payload: Record<string, unknown>) {
    try {
      const response = await fetch(`/api/capabilities/skills/${action}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-builderdev-token': writeToken() }, body: JSON.stringify(payload) });
      if (!response.ok) throw new Error(`Erro ${response.status} ao atualizar skill`);
      await reload();
    } catch (err) { error = (err as Error).message; render(); }
  }
  const params = () => new URLSearchParams(location.hash.split('?')[1] || location.search);
  const change = (patch: Record<string, string>) => { const p = params(); for (const [k, v] of Object.entries(patch)) p.set(k, v); location.hash = `#/capacidades?${p}`; };
  function render() {
    const p = params(), tab = p.get('cap') || 'skills';
    const actions = h('div', { class: 'f7-actions' });
    const head = h('div', { class: 'pagehead' }, h('div', {}, h('h1', {}, 'Capacidades'), h('p', {}, 'Skills e MCPs encontrados nos projetos locais.')), actions);
    for (const [label, hint] of [['Importar skill', 'Para importar, instale uma pasta com SKILL.md no projeto ou no perfil do Claude.'], ['Nova skill', 'Crie uma pasta com SKILL.md no projeto ou no perfil do Claude; a criação pelo painel ainda não está disponível.']] as const) {
      const button = h('button', { type: 'button', class: 'btn sec sm' }, label); button.addEventListener('click', () => showToast(hint)); actions.append(button);
    }
    if (!data) { host.replaceChildren(head, h('p', { role: error ? 'alert' : 'status' }, error || 'Carregando capacidades…')); return; }
    const tabs = h('div', { class: 'memory-tabs' });
    for (const [id, label] of [['skills', 'Skills'], ['mcps', 'MCPs'], ['projeto', 'Por projeto']] as const) {
      const b = h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': String(tab === id) }, label); b.addEventListener('click', () => change({ cap: id })); tabs.append(b);
    }
    const projects = data.projects;
    const allSkills = projects.flatMap(project => project.skills.map(skill => ({ ...skill, project: project.name, selection: JSON.stringify([project.name, skill.key]) })));
    let requested = allSkills.find(s => s.selection === p.get('skill'));
    if (!requested && p.get('skill')) {
      try {
        const [project, key]: unknown[] = JSON.parse(p.get('skill')!);
        const matches = allSkills.filter(s => s.project === project && `${s.origin}:${s.id}` === key);
        if (matches.length === 1) requested = matches[0];
      } catch { /* rota antiga inválida */ }
      if (!requested) {
        const matches = allSkills.filter(s => s.key === p.get('skill') || `${s.origin}:${s.id}` === p.get('skill'));
        if (matches.length === 1) requested = matches[0];
      }
    }
    const skillGroups = new Map<string, typeof allSkills>();
    for (const skill of allSkills) { const group = skillGroups.get(skill.key) ?? []; group.push(skill); skillGroups.set(skill.key, group); }
    const skills = [...skillGroups.values()].map(group => group.find(skill => skill === requested) ?? group[0]!);
    const mcps = projects.flatMap(project => project.mcps.map(mcp => ({ ...mcp, project: project.name })))
      .filter((mcp, index, all) => mcp.origin !== 'usuario' || all.findIndex(other => other.origin === 'usuario' && other.name === mcp.name) === index);
    const knownTools = mcps.filter(m => m.tools !== undefined);
    const openings = projects.map(project => project.openingTokens).filter((value): value is number => value !== null);
    const kpis = h('div', { class: 'f7-kpis' },
      h('div', { class: 'card f7-kpi' }, h('small', {}, 'Skills instaladas'), h('strong', {}, String(skills.length)), h('span', {}, 'inventário local')),
      h('div', { class: 'card f7-kpi' }, h('small', {}, 'MCPs encontrados'), h('strong', {}, String(mcps.length)), h('span', {}, knownTools.length ? `${knownTools.reduce((sum, m) => sum + m.tools!, 0)} ferramentas em metadados locais${knownTools.length < mcps.length ? ' · contagem parcial' : ''}` : 'ferramentas indisponíveis')),
      h('div', { class: 'card f7-kpi' }, h('small', {}, 'Abertura por sessão'), h('strong', {}, openings.length ? `${Math.min(...openings).toLocaleString('pt-BR')}–${Math.max(...openings).toLocaleString('pt-BR')}` : 'Indisponível'), h('span', {}, 'última sessão disponível por projeto')));
    if (tab === 'mcps') {
      host.replaceChildren(head, kpis, tabs, h('section', { class: 'card memory-reader' }, h('h2', {}, 'Servidores MCP descobertos'), h('p', {}, 'Somente leitura. Configurações de conexão não são exibidas.'), ...mcps.map(m => h('div', { class: 'f7-mcp-row' }, h('div', {}, h('strong', {}, m.name), h('p', {}, `${m.origin} · ${m.transport}`), m.origin === 'projeto' ? h('span', {}, m.project) : null), h('span', {}, m.tools === undefined ? 'ferramentas e peso indisponíveis' : `${m.tools} ferramentas · ~${m.estimatedTokens} tokens estimados`), h('button', { type: 'button', class: 'btn sec sm', disabled: true, title: 'chega na Fase 2' }, 'Alterar'))), ...(!mcps.length ? [h('p', {}, 'Nenhum MCP encontrado.')] : [])));
      return;
    }
    if (tab === 'projeto') {
      const project = projects.find(x => x.name === p.get('project')) ?? projects[0];
      const candidates = project ? projects.filter(x => x.name !== project.name).flatMap(source => source.skills.filter(s => s.origin === 'projeto' && !project.skills.some(existing => existing.id === s.id)).map(s => ({ source: source.name, skill: s }))) : [];
      const picker = h('div', { class: 'memory-tabs f7-project-tabs', 'aria-label': 'Projeto', role: 'group' }, ...projects.map(x => {
        const button = h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': String(x === project) }, x.name);
        button.addEventListener('click', () => change({ project: x.name }));
        return button;
      }));
      const section = project ? h('div', { class: 'f7-project-layout' },
        h('section', { class: 'card memory-reader' }, h('h2', {}, project.name), h('p', {}, `Última abertura: ${project.openingTokens === null ? 'indisponível' : `${project.openingTokens.toLocaleString('pt-BR')} tokens`} · peso estimado das skills ativas: ~${Math.ceil(project.skills.filter(s => s.active).reduce((sum, s) => sum + s.bytes, 0) / 4)} tokens; MCPs não incluídos.`), h('p', {}, 'Ativação registrada no catálogo BuilderDev deste projeto.'),
          ...(['projeto', 'usuario', 'plugin'] as const).flatMap(origin => [h('h3', {}, origin === 'projeto' ? 'Do projeto' : origin === 'usuario' ? 'Do usuário' : 'Plugins'), ...project.skills.filter(s => s.active && s.origin === origin).map(s => { const disable = h('button', { class: 'btn sec sm', type: 'button' }, 'Desativar'); disable.addEventListener('click', () => void changeSkill('active', { project: project.name, key: s.key, active: false })); const promote = s.origin === 'projeto' ? h('button', { class: 'btn sec sm', type: 'button' }, 'Promover para usuário') : null; promote?.addEventListener('click', () => { showAsk({ title: `Promover ${s.name}?`, body: `Promover ${s.name} para suas skills de usuário? Ela ficará disponível em outros projetos.`, okLabel: 'Promover', onConfirm: () => changeSkill('promote', { project: project.name, key: s.key, confirmed: true }) }); }); return h('div', { class: 'f7-skill-actions' }, h('span', {}, `${s.name} · ${s.type}`), h('details', {}, h('summary', { 'aria-label': `Ações de ${s.name}` }, '⋮'), h('div', { class: 'f7-skill-menu' }, disable, promote))); })]),
          h('h3', {}, 'MCPs'), ...project.mcps.map(m => h('p', {}, `${m.name} · ${m.transport} · ${m.tools === undefined ? 'peso indisponível' : `~${m.estimatedTokens} tokens estimados`}`))),
        h('aside', { class: 'card memory-reader' }, h('h2', {}, `Adicionar ao ${project.name}`), h('p', {}, 'Skills desativadas ou disponíveis em outros projetos.'), ...project.skills.filter(s => !s.active).map(s => { const add = h('button', { class: 'btn sec sm', type: 'button' }, s.legacyDisabled ? 'Associar desativação' : 'Adicionar'); add.addEventListener('click', () => { if (s.legacyDisabled) { showAsk({ title: 'Associar desativação legada?', body: `Associar a desativação legada a ${s.name} (${s.description})? As outras instalações homônimas deixarão de ser desativadas por esse registro; desativações próprias serão mantidas.`, okLabel: 'Associar', onConfirm: () => changeSkill('resolve-active', { project: project.name, key: s.key, confirmed: true }) }); } else void changeSkill('active', { project: project.name, key: s.key, active: true }); }); return h('p', {}, `${s.name} · ${s.origin} · ${s.description} · instalação ${s.key.split('#')[1]?.slice(0, 12)}${s.legacyDisabled ? ' · desativação legada ambígua' : ''} `, add); }), ...candidates.map(({ source, skill }) => { const add = h('button', { class: 'btn sec sm', type: 'button' }, 'Adicionar'); add.addEventListener('click', () => void changeSkill('add', { project: project.name, sourceProject: source, key: skill.key })); return h('p', {}, `${skill.name} · ${source} `, add); }), ...(!project.skills.some(s => !s.active) && !candidates.length ? [h('p', {}, 'Nenhuma skill disponível para adicionar.')] : []))) : h('p', {}, 'Nenhum projeto encontrado.');
      host.replaceChildren(head, kpis, tabs, picker, ...(error ? [h('p', { role: 'alert' }, error)] : []), section);
      return;
    }
    const selected = (requested && skills.find(s => s.key === requested!.key)) ?? skills.at(-1);
    const groups = [['sem', 'Sem tipo'], ['fluxo', 'Fluxo BuilderDev'], ['portao', 'Portões de auditoria'], ['especialidade', 'Especialidades']] as const;
    const byOrigin = p.get('group') === 'origem';
    const grouping: ReadonlyArray<readonly [string, string]> = byOrigin ? [['projeto', 'Projeto'], ['usuario', 'Usuário'], ['plugin', 'Plugin']] : groups;
    const search = h('input', { class: 'f7-select', type: 'search', placeholder: 'Buscar skills ou papéis', 'aria-label': 'Buscar skills', value: query });
    const toggle = h('div', { class: 'memory-tabs f7-group-tabs', role: 'group', 'aria-label': 'Agrupar skills' }, ...[['tipo', 'Tipo'], ['origem', 'Origem']].map(([id, label]) => {
      const button = h('button', { type: 'button', class: 'btn sec sm', 'aria-pressed': String((byOrigin ? 'origem' : 'tipo') === id) }, label);
      button.addEventListener('click', () => change({ group: id! }));
      return button;
    }));
    const listBody = h('div', {});
    const drawList = () => {
      const term = query.trim().toLocaleLowerCase();
      listBody.replaceChildren(...grouping.flatMap(([type, label]) => {
        const items = skills.filter(s => (byOrigin ? s.origin : s.type) === type && (!term || `${s.name} ${s.id} ${s.description} ${s.origin} ${s.role ?? ''}`.toLocaleLowerCase().includes(term)));
        const roles = type === 'portao' ? h('p', {}, `Papéis cobertos: ${['design', 'identidade-visual', 'ux', 'seguranca', 'performance', 'testes', 'docs'].map(role => `${role} ${items.some(s => s.role === role) ? '✓' : '· sem skill'}`).join(' · ')}`) : null;
        return [h('h2', {}, `${label} · ${items.length} · ~${Math.ceil(items.reduce((sum, s) => sum + s.bytes, 0) / 4)} tokens`), ...(roles ? [roles] : []), ...items.map(s => { const b = h('button', { class: 'memory-item', type: 'button', 'aria-pressed': String(s === selected) }, h('strong', {}, s.name, s.role ? h('span', { class: 'tag' }, s.role) : null), h('span', {}, `${s.origin} · ${s.project} · ${(s.bytes / 1024).toFixed(1)} KB`), h('span', {}, s.description)); b.addEventListener('click', () => change({ skill: s.selection })); return b; })];
      }));
    };
    search.addEventListener('input', () => { query = search.value; drawList(); });
    drawList();
    const list = h('section', { class: 'card memory-list f7-skill-list' }, search, toggle, listBody);
    const project = selected && projects.find(x => x.name === selected.project);
    const select = selected && project ? h('select', { class: 'f7-select', 'aria-label': 'Tipo da skill' }, ...groups.map(([value, label]) => h('option', { value, selected: selected.type === value }, label))) : null;
    if (select && selected && project) select.addEventListener('change', () => void changeSkill('type', { project: project.name, key: selected.key, type: select.value }));
    const apply = selected && project && selected.type === 'sem' ? h('button', { type: 'button', class: 'btn sec sm' }, `Aplicar sugestão: ${selected.suggestion}`) : null;
    if (apply && selected && project) apply.addEventListener('click', () => void changeSkill('type', { project: project.name, key: selected.key, type: selected.suggestion }));
    const contexts = selected ? skillGroups.get(selected.key) ?? [] : [];
    const contextPicker = contexts.length > 1 ? h('select', { class: 'f7-select', 'aria-label': 'Projeto da skill' }, ...contexts.map(context => h('option', { value: context.project, selected: context.project === selected?.project }, context.project))) : null;
    contextPicker?.addEventListener('change', () => { const context = contexts.find(item => item.project === contextPicker.value); if (context) change({ skill: context.selection }); });
    const resolveType = selected?.legacyType && !selected.typeExplicit ? h('button', { type: 'button', class: 'btn sec sm' }, 'Associar tipo legado') : null;
    resolveType?.addEventListener('click', () => { if (selected) showAsk({ title: 'Associar tipo legado?', body: `Associar o tipo legado ${selected.legacyType} a ${selected.name} (${selected.description}) no projeto ${selected.project}? O registro legado será removido e as outras instalações deixarão de ter esse tipo disponível.`, okLabel: 'Associar', onConfirm: () => changeSkill('resolve-type', { project: selected.project, key: selected.key, confirmed: true }) }); });
    const detail = h('article', { class: 'card memory-reader' }, selected ? h('div', {}, h('h2', {}, selected.name), h('p', {}, selected.description), h('p', {}, `Vem de: ${selected.origin} · Projeto: ${selected.project} · Instalação: ${selected.key.split('#')[1]?.slice(0, 12)} · Papel: ${selected.role ?? 'não informado'}`), contextPicker ? h('label', {}, 'Editar no projeto ', contextPicker) : null, selected.legacyType ? h('p', {}, selected.typeExplicit ? `Tipo legado ambíguo ${selected.legacyType} disponível para outra instalação; esta já possui classificação própria.` : `Tipo legado ambíguo disponível: ${selected.legacyType}. Não atribuído a nenhuma instalação.`, resolveType) : null, h('label', {}, 'Tipo ', select), apply, h('p', {}, h('button', { type: 'button', class: 'btn sec sm', disabled: true, title: 'chega na Fase 2' }, 'Permitir escolha autônoma'))) : 'Nenhuma skill encontrada.');
    host.replaceChildren(head, kpis, tabs, ...(error ? [h('p', { role: 'alert' }, error)] : []), h('div', { class: 'memory-layout' }, list, detail));
  }
  async function reload() {
    const n = ++generation, currentRoot = root(); error = '';
    let changed = data === null;
    try {
      const res = await fetch('/api/capabilities', { headers: { 'x-builderdev-token': writeToken() }, cache: 'no-store' });
      if (!res.ok) throw new Error(`Erro ${res.status}`);
      const next = await res.json() as Data;
      if (n === generation && currentRoot === root()) {
        const nextJson = JSON.stringify(next);
        changed = data === null || nextJson !== lastJson;
        lastJson = nextJson;
        data = next;
        const uniqueMcps = next.projects
          .flatMap((proj) => proj.mcps.map((m) => `${m.origin === 'usuario' ? 'u' : proj.name}:${m.name}`))
          .filter((v, idx, arr) => arr.indexOf(v) === idx);
        onSummary?.({ mcpCount: uniqueMcps.length });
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
