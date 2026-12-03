
(() => {
'use strict';
const { data, graph, markdown } = window.BDProto;
const { escapeHtml: esc, renderMarkdown: md } = markdown;
const main = document.querySelector('main');
const topbar = document.querySelector('#topbar');
const dialog = document.querySelector('dialog');
const seed = data.createInitialState();
const storageKey = 'builderdev-atlas-v1';
const emptyStore = () => ({decisions:{}, checks:{}, targets:{}});
let saved = emptyStore();
try {
  const previous = JSON.parse(localStorage.getItem(storageKey));
  if (previous && typeof previous === 'object') saved = {...saved, ...previous};
} catch {}
let projects, records;
let portfolio = {query:'', kind:'all'};
let library = {query:'', track:'all', project:'all', module:'all', type:'all', tag:'all'};
let phaseSection = 'code';
let lastHash = '';
let dialogTrigger;


const icons = {
  desk:'M4 4.5h16v10H4z M8 19.5h8m-4-5v5',
  folder:'M3 7V5h6l2 2h10v12H3V7Z',
  book:'M3 5h5c2 0 4 1 4 3v12c0-2-2-3-4-3H3z M21 5h-5c-2 0-4 1-4 3v12c0-2 2-3 4-3h5z',
  arrow:'M4 12h15m-6-6 6 6-6 6',
  back:'M20 12H5m6-6-6 6 6 6',
  chevron:'m9 6 6 6-6 6',
  branch:'M6 8v8m2-3c5 0 9-1 9-5 M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  layers:'m12 3 9 5-9 5-9-5zm9 9-9 5-9-5m18 4-9 5-9-5',
  compass:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm3.5-13.5-2 5-5 2 2-5z',
  search:'M15.5 15.5 21 21M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Z',
  x:'m6 6 12 12M18 6 6 18',
  check:'m5 12 4 4 10-10',
  map:'m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3Zm6-3v15m6-12v15',
  edit:'m4 20 1-5L16 4l4 4L9 19zm10-14 4 4',
};
const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`;
const mark = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="5" fill="#214332"/><path d="M6 20.5c4.5 0 5.6-9 10-9s5.5 9 10 9m-20 3.5c4.5 0 5.6-8.1 10-8.1s5.5 8.1 10 8.1m-20-7c4.5 0 5.6-9.8 10-9.8s5.5 9.8 10 9.8" fill="none" stroke="#dbe9ae" stroke-width="1.35" stroke-linecap="round"/></svg>';
const labels = {entregue:'Em revisão', concluida:'Concluída', ativa:'Em execução', pendente:'Pendente', bloqueada:'Bloqueada', devolvida:'Ajustes solicitados', aprovado:'Aprovado', risco:'Atenção'};
const byName = name => projects.find(project => project.name === name);
const currentPlan = project => project.builderdev?.plans.find(plan => plan.id === project.builderdev.currentPlan);
const phaseKey = (project, plan, phase) => [project.name, plan.id, phase.id].join('/');
const planKey = (project, plan) => [project.name, plan.id].join('/');
const stateOf = phase => phase.returnDecision ? 'devolvida' : phase.status;
const status = (key, title) => `<span class="status ${key}">${esc(title || labels[key] || key)}</span>`;
const url = (...segments) => '#/' + segments.map(encodeURIComponent).join('/');
const projectLink = project => url('projeto', project.name);
const planLink = (project, plan, phase) => url('plano', project.name, plan.id, ...(phase ? [phase.id] : []));
const reviewLink = (project, plan, phase) => url('revisao', project.name, plan.id, phase.id);
const current = selected => selected ? ' aria-current="page"' : '';
const pad = n => String(n).padStart(2, '0');
const count = (n, single, plural) => `${n} ${n === 1 ? single : plural}`;
const matchText = input => String(input).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR');
const text = value => `<p>${esc(value)}</p>`;
const rich = value => value ? `<div class="markdown">${md(value)}</div>` : '';
const fileList = values => `<ul class="files">${values.map(value=>`<li><code>${esc(value)}</code></li>`).join('')}</ul>`;
const empty = (title, body, action = '') => `<div class="empty"><strong>${title}</strong><p>${body}</p>${action}</div>`;
const buttonLink = (href,label,kind='',glyph='arrow') => `<a class="btn ${kind}" href="${href}">${label} ${glyph ? icon(glyph) : ''}</a>`;
const textLink = (href,label) => `<a class="text-link" href="${href}">${label} ${icon('arrow')}</a>`;
const rowArrow = icon('arrow').replace('class="icon"', 'class="icon row-arrow"');
const date = value => data.formatDateBR(value);
const stamp = (value, mode) => new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo', ...(mode==='hour' ? {hour:'2-digit',minute:'2-digit'} : {day:'2-digit',month:'short'})}).format(new Date(value)).replace(/\.$/, '');
const verifyPassed = verify => verify?.result === 'aprovado';

function rebuild() {
  projects = data.deepClone(seed.projects);
  records = [];
  for (const project of projects) {
    for (const plan of project.builderdev?.plans || []) {
      const updatedPlan = saved.targets[planKey(project,plan)];
      if (updatedPlan) Object.assign(plan,updatedPlan);
      for (const phase of plan.phases) {
        const decision = saved.decisions[phaseKey(project,plan,phase)];
        if (decision) {
          records.push({project,plan,phase,...decision});
          if (decision.action === 'approve') phase.status = 'concluida';
          if (decision.action === 'return') {
            phase.status = 'ativa';
            phase.returnDecision = decision;
          }
        }
      }
    }
    data.recomputeProjectDerived(project, seed.now);
  }
  records.sort((a,b) => b.at.localeCompare(a.at));
}

function save() {
  try { localStorage.setItem(storageKey, JSON.stringify(saved)); }
  catch { announce('O navegador permite manter esta decisão durante a sessão.'); }
}

function announce(message) {
  document.querySelector('#announcement').textContent = message;
}

function queue() {
  const items = data.deriveAwaitingQueue(projects);
  return items.sort((a,b) => (b.missingAudits.length > 0) - (a.missingAudits.length > 0));
}

function fromQueue(item) {
  const project = byName(item.project);
  const plan = project.builderdev.plans.find(candidate => candidate.id === item.plan);
  const phase = plan.phases.find(candidate => candidate.id === item.phase);
  return {project, plan, phase};
}

function renderHeader(route) {
  const selected = route === 'mesa' || route === 'atividade' || route === 'revisao' ? 'mesa'
    : route === 'memoria' || route === 'registro' ? 'memoria' : 'carteira';
  const navigation = [['mesa','desk','Mesa'],['carteira','folder','Projetos'],['memoria','book','Memória e erros']];
  topbar.innerHTML=`<div class="topbar-inner wrap">
    <a class="brand" href="#/" aria-label="BuilderDev · Mesa de revisão">${mark}BuilderDev</a>
    <nav class="nav" aria-label="Navegação principal">${navigation.map(([id,glyph,title])=>`<a href="${id==='mesa'?'#/':url(id)}"${current(id===selected)}>${icon(glyph)}${title}</a>`).join('')}</nav>
    <div class="demo-label"><i class="dot" aria-hidden="true"></i>Workspace local</div>
  </div>`;
}

function breadcrumb(...trail) {
  return `<nav class="breadcrumb" aria-label="Caminho atual"><a href="#/">Mesa</a>${trail.map(([title,href])=>icon('chevron')+(href?`<a href="${href}">${esc(title)}</a>`:`<span aria-current="page">${esc(title)}</span>`)).join('')}</nav>`;
}

function header(kicker,title,desc='',glyph='layers',extra='') {
  return `<header class="pagehead">
    <div class="headline-meta"><div class="label">${icon(glyph)}${kicker}</div>${extra}</div>
    <h1>${esc(title)}</h1>${desc?`<p class="lede">${esc(desc)}</p>`:''}
  </header>`;
}

const sectionHead = (title, subtitle='') => `<div class="sectionhead"><h2>${title}</h2>${subtitle ? `<span class="mono">${subtitle}</span>` : ''}</div>`;
const strip = items => `<dl class="summary-strip">${items.map(([label,value])=>`<div><dt class="label">${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
const search = (name,value,placeholder) => `<label class="search">${icon('search')}<span class="sr">${placeholder}</span><input id="${name}" type="search" value="${esc(value)}" placeholder="${placeholder}" autocomplete="off"><kbd aria-hidden="true">/</kbd></label>`;

function phaseBars(plan) {
  return `<span class="bars" role="img" aria-label="${plan.done} de ${plan.total} fases concluídas">${plan.phases.map(phase=>`<i class="${stateOf(phase)}"></i>`).join('')}</span>`;
}

function planStatus(plan) {
  if (plan.done === plan.total) return status('concluida','Concluído');
  if (plan.awaiting) return status('entregue',count(plan.awaiting,'em revisão','em revisão'));
  if (plan.phases.some(phase=>phase.returnDecision)) return status('devolvida');
  if (plan.phases.some(phase=>phase.status==='ativa')) return status('ativa');
  if (['atrasado','em-risco'].includes(plan.deadline)) return status('risco',data.deadlineLabel(plan.deadline));
  return status('pendente','Em planejamento');
}

function repoRow(project, full=false) {
  const plan = currentPlan(project);
  const team = project.builderdev ? 'BuilderDev' : project.git ? 'Somente Git' : 'Pasta local';
  const meta = [plan?.id || project.git?.branch || team, plan ? `${plan.done}/${plan.total} fases${plan.awaiting ? ' · Em revisão' : plan.phases.some(phase=>phase.returnDecision) ? ' · Ajustes solicitados' : plan.phases.some(phase=>phase.status==='ativa') ? ' · Em execução' : ''}` : data.ago(project.lastActivity)].filter(Boolean).join(' · ');
  return `<a class="repo-row" href="${projectLink(project)}">
    <span class="repo-glyph">${icon(project.builderdev?'layers':project.git?'branch':'folder')}</span>
    <span><strong>${esc(project.name)}</strong><small class="mono">${esc(meta)}</small></span>
    ${plan?phaseBars(plan):(full?`<span class="chip">${team}</span>`:'<span></span>')}
    ${rowArrow}</a>`;
}

function feed() {
  const events = [];
  for (const project of projects) {
    for (const plan of project.builderdev?.plans || []) {
      for (const phase of plan.phases) {
        if (phase.deliveredAt) events.push({at:phase.deliveredAt,title:'Fase entregue',detail:`${project.name} · ${plan.id} / ${phase.id}`,href:planLink(project,plan,phase)});
        if (phase.lastVerify?.at && verifyPassed(phase.lastVerify)) events.push({at:phase.lastVerify.at,title:'Verificação aprovada',detail:`${project.name} · ${phase.lastVerify.command}`,href:planLink(project,plan,phase)});
      }
    }
  }
  const recent = events.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return records.map(({project,plan,phase,action,at})=>({at,title:action==='approve'?'Fase aprovada':'Entrega devolvida',detail:`${project.name} · ${plan.id} / ${phase.id}`,href:reviewLink(project,plan,phase)})).concat(recent);
}

function feedRow(event, full=false) {
  const eventDay=stamp(event.at,'day');
  const when=full || eventDay!==stamp(seed.now,'day') ? eventDay : stamp(event.at,'hour');
  return `<a class="feed-row" href="${event.href}"><time class="mono" datetime="${event.at}">${when}</time><span><strong>${esc(event.title)}</strong><small class="mono">${esc(event.detail)}</small></span>${rowArrow}</a>`;
}

const lenses = [
  ['audits','Auditorias','Evidências por fase'],
  ['pace','Ritmo','Duração registrada'],
  ['impact','Impacto','Dependências diretas']
];
let lens = 'audits';
const dependents = (plan,phase) => plan.phases.filter(next=>next.dependsOn.includes(phase.id));
function duration(days) {
  const minutes = Math.round(days*1440);
  if (minutes < 60) return minutes+' min';
  const number = days < 1 ? days*24 : days;
  return number.toLocaleString('pt-BR',{maximumFractionDigits:1})+(days < 1 ? ' h' : ' d');
}
function signalText(plan, phase, mode) {
  if (mode==='pace') return Number.isFinite(phase.durationDays) ? 'Duração registrada: '+duration(phase.durationDays)+'.' : 'Duração ainda indisponível.';
  if (mode==='impact') {
    const next=dependents(plan,phase);
    return next.length ? 'Pré-requisito de '+next.map(p=>p.id.toUpperCase()).join(', ')+'.' : 'Nenhuma fase depende diretamente desta.';
  }
  const missing=phase.missingAudits||[];
  if (missing.length) return 'Sem evidência de '+missing.join(', ')+'.';
  if (!phase.gates.length) return 'Sem auditoria prevista para esta fase.';
  return (phase.deliveredAt || phase.commits.length ? 'Com evidência: ' : 'Auditoria prevista: ')+phase.gates.join(', ')+'.';
}
function signalDetail(plan,p,mode) {
  return '<strong>'+esc(p.id.toUpperCase()+' · '+p.title)+'</strong><span>'+esc(signalText(plan,p,mode))+'</span>';
}
function signalPlot(plan,selected) {
  const gates=[...new Set(plan.phases.flatMap(p=>p.gates))];
  const hasGates=gates.length>0;
  const maximum=Math.max(0,...plan.phases.map(p=>p.durationDays||0));
  const scale=lens==='audits' && hasGates?'<div class="matrix-labels">'+gates.map(g=>'<span>'+esc(g)+'</span>').join('')+'</div>':'';
  const marks=plan.phases.map(p=>{
    let ink='';
    if (lens==='audits') {
      ink=hasGates ? gates.map(g=>{
        const applies=p.gates.includes(g);
        const missing=(p.missingAudits||[]).includes(g);
        const evidenced=applies && !missing && (p.deliveredAt || p.commits.length);
        return '<i class="cell '+(missing?'missing':evidenced?'covered':applies?'planned':'')+'">'+(missing?'!':evidenced?'✓':applies?'○':'·')+'</i>';
      }).join('') : '<i class="cell">—</i>';
    } else if (lens==='pace') {
      const known=Number.isFinite(p.durationDays);
      ink='<span class="meter"><i style="height:'+(known?Math.max(3,100*p.durationDays/(maximum||1)):0)+'%"></i></span><small>'+(known?duration(p.durationDays):'—')+'</small>';
    } else {
      const next=dependents(plan,p);
      ink='<span class="next-phases">'+(next.map(n=>'<i>'+esc(n.id.toUpperCase())+'</i>').join('')||'—')+'</span>';
    }
    return '<button type="button" class="measure" data-point="'+esc(p.id)+'" aria-pressed="'+(selected.id===p.id)+'" aria-label="'+esc(p.id.toUpperCase()+': '+p.title+'. '+signalText(plan,p,lens))+'">'+ink+'<b>'+esc(p.id.toUpperCase())+'</b></button>';
  }).join('');
  const legend=lens==='audits'?(hasGates?'✓ Registrada　 ! Ausente　 ○ Prevista　 · Não exigida':'Nenhuma auditoria prevista neste plano.'):lens==='pace'?'Tempo por fase · traço indica ausência de medição':'Cada coluna mostra as fases que dependem dela.';
  return '<div class="plot-scroll"><div class="signal-plot '+lens+'">'+scale+marks+'</div></div><small class="signal-key">'+legend+'</small><div class="signal-detail">'+signalDetail(plan,selected,lens)+'</div>';
}
function signals(project,plan,phase) {
  return '<section class="signals" aria-label="Leituras interativas do plano" data-project="'+esc(project.name)+'" data-plan="'+esc(plan.id)+'" data-pin="'+esc(phase.id)+'"><div class="signal-top"><span class="label">'+esc(plan.id)+'</span><span class="mono">'+pad(plan.total)+' fases</span></div><h2 class="signal-title">'+lenses.find(v=>v[0]===lens)[2]+'</h2><div class="lens-options" role="group" aria-label="Leitura do plano">'+lenses.map(([id,label])=>'<button type="button" data-lens="'+id+'" aria-pressed="'+(id===lens)+'">'+label+'</button>').join('')+'</div><div class="signal-body">'+signalPlot(plan,phase)+'</div></section>';
}
function updateSignals(panel, id) {
  const plan=byName(panel.dataset.project).builderdev.plans.find(p=>p.id===panel.dataset.plan);
  const p=plan.phases.find(candidate=>candidate.id===id);
  panel.querySelector('.signal-detail').innerHTML=signalDetail(plan,p,lens);
  panel.querySelectorAll('[data-point]').forEach(btn=>btn.classList.toggle('inspected',btn.dataset.point===id));
}
for (const event of ['pointerover','focusin','click']) main.addEventListener(event,e=>{
  const point=e.target.closest('[data-point]');
  if (!point) return;
  const panel=point.closest('.signals');
  if (event==='click') {
    panel.dataset.pin=point.dataset.point;
    panel.querySelectorAll('[data-point]').forEach(b=>b.setAttribute('aria-pressed',String(b===point)));
  }
  updateSignals(panel,point.dataset.point);
});
for (const event of ['pointerout','focusout']) main.addEventListener(event,e=>{
  const p=e.target.closest('[data-point]');
  if (!p || p.contains(e.relatedTarget)) return;
  const panel=p.closest('.signals');
  updateSignals(panel,panel.dataset.pin);
});
main.addEventListener('click',e=>{
  const btn=e.target.closest('[data-lens]');
  if (!btn) return;
  lens=btn.dataset.lens;
  const panel=btn.closest('.signals');
  const plan=byName(panel.dataset.project).builderdev.plans.find(p=>p.id===panel.dataset.plan);
  panel.querySelectorAll('[data-lens]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
  panel.querySelector('.signal-title').textContent=lenses.find(v=>v[0]===lens)[2];
  panel.querySelector('.signal-body').innerHTML=signalPlot(plan,plan.phases.find(p=>p.id===panel.dataset.pin));
});

function deskPage() {
  const waiting=queue();
  const focus=waiting[0] ? fromQueue(waiting[0]) : records[0];
  const heading=waiting[0]
    ? focus.phase.title
    : focus ? 'Fila de revisão em dia.' : 'Nenhuma entrega em revisão.';
  const highlight=waiting[0] ? status('entregue','Aguardando sua revisão') : status('concluida','Revisões em dia');
  const message=waiting[0]
    ? (focus.project.name === 'betterdev' ? 'Sete tipos de plano e seus portões de auditoria chegaram ao painel. Três pontos pedem sua conferência.' : focus.phase.objective)
    : 'As decisões registradas estão no histórico das fases.';
  const fallbackProject=byName('betterdev');
  const fallbackPlan=currentPlan(fallbackProject);
  const lead=focus || {project:fallbackProject,plan:fallbackPlan,phase:fallbackPlan.phases[0]};
  const otherReviews=waiting.slice(1).map(item => {
    const {project,plan,phase}=fromQueue(item);
    return `<a class="feed-row" href="${reviewLink(project,plan,phase)}"><span class="mono">${phase.id.toUpperCase()}</span><span><strong>${esc(phase.title)}</strong><small class="mono">${esc(project.name)} · Aguardando revisão</small></span>${rowArrow}</a>`;
  });
  const preview = [...projects.filter(project => project.builderdev)].sort((a,b) => {
    const score = project => project.name === 'betterdev' ? 2 : currentPlan(project)?.awaiting ? 1 : 0;
    return score(b)-score(a);
  }).slice(0,4);
  return `<section class="mast">
      <div><div class="label">${icon('compass')}Supervisão de projetos</div><h1>Mesa de revisão</h1></div>
      <div class="mast-meta mono"><span>${count(waiting.length,'entrega aguardando','entregas aguardando')}</span><span>20 nov. 2026</span></div>
    </section>
    <section class="hero" aria-label="Destaque da fila de revisão">
      <div class="hero-copy">${highlight}<h2>${esc(heading)}</h2><p>${esc(message)}</p>
        <div class="actions">${waiting[0]?buttonLink(reviewLink(lead.project,lead.plan,lead.phase),'Revisar entrega','primary'):focus?buttonLink(reviewLink(lead.project,lead.plan,lead.phase),'Ver última decisão','primary'):buttonLink(url('carteira'),'Abrir projetos','primary')}</div>
        <div class="hero-meta mono">${esc(lead.project.name)} <span class="faded">/</span> ${esc(lead.plan.id)}</div>
      </div>${signals(lead.project,lead.plan,lead.phase)}
    </section>
    <div class="below">
      <section>${sectionHead('Carteira de projetos',count(projects.length,'local','locais'))}
        <div class="rows">${preview.map(project=>repoRow(project)).join('')}</div>
        <div class="after-list">${textLink(url('carteira'),'Ver todos os projetos')}</div>
      </section>
      <section>
        ${otherReviews.length?`<div class="secondary-queue">${sectionHead('Ainda em revisão',count(otherReviews.length,'outra entrega','outras entregas'))}<div class="rows">${otherReviews.join('')}</div></div>`:''}
        ${sectionHead('Atividade recente')}
        <div class="rows">${feed().slice(0,otherReviews.length?2:3).map(event=>feedRow(event)).join('')}</div>
        <div class="after-list">${textLink(url('atividade'),'Ver registro de atividade')}</div>
      </section>
    </div>`;
}

function portfolioRows() {
  const query=matchText(portfolio.query.trim());
  const shown=projects.filter(project=>{
    if (portfolio.kind==='review' && !project.builderdev?.plans.some(plan=>plan.awaiting)) return false;
    if (portfolio.kind==='builderdev' && !project.builderdev) return false;
    if (portfolio.kind==='git' && project.kind!=='git') return false;
    if (portfolio.kind==='local' && project.kind!=='sem-git') return false;
    return matchText([project.name,project.git?.branch,...(project.builderdev?.plans.map(plan=>plan.id)||[])].join(' ')).includes(query);
  });
  return `<p class="label" role="status">${count(shown.length,'projeto','projetos')}</p>${shown.length ? shown.map(project=>repoRow(project,true)).join('') : empty('Nenhum projeto encontrado','Tente outro termo ou selecione um filtro diferente.','<button class="btn" data-reset-portfolio>Limpar filtros</button>')}`;
}
function portfolioPage() {
  const filters=[['all','Todos'],['review','Em revisão'],['builderdev','BuilderDev'],['git','Somente Git'],['local','Pastas']];
  return `${breadcrumb(['Projetos'])}${header('Workspace local','Carteira de projetos','Repositórios, planos e entregas do workspace.','folder')}
    <div class="filterbar"><div class="filters" aria-label="Filtrar projetos">${filters.map(([id,title])=>`<button type="button" class="filter" data-project-filter="${id}" aria-pressed="${portfolio.kind===id}">${title}</button>`).join('')}</div>
    ${search('portfolio-search',portfolio.query,'Buscar projetos')}</div>
    <div id="portfolio-results" class="rows">${portfolioRows()}</div>`;
}

function projectPage(project) {
  const bd=project.builderdev;
  const git=project.git;
  const active=currentPlan(project);
  const awaiting=active?.phases.find(phase=>phase.status==='entregue');
  const checks=entryData.filter(entry=>entry.project===project.name);
  const stateMeta=active ? planStatus(active) : status('pendente',git?'Somente Git':'Pasta local');
  return `${breadcrumb(['Projetos',url('carteira')],[project.name])}${header(bd?'Projeto BuilderDev':git?'Repositório Git':'Pasta local',project.name,active?.title || '',git?'branch':'folder',stateMeta)}
    ${strip([['Branch',git?`<code>${esc(git.branch)}</code>`:'Sem Git'],['Atividade',data.ago(project.lastActivity)],['Ritmo observado',bd?.pace?data.formatPace(bd.pace):'—'],['Entregas em revisão',String(bd?.plans.reduce((sum,plan)=>sum+plan.awaiting,0)||0)]])}
    <div class="project-layout"><section>
      ${sectionHead('Planos',bd?count(bd.plans.length,'plano','planos'):'')}
      ${bd?.plans.length?bd.plans.map(plan=>`<a class="plan-row" href="${planLink(project,plan)}"><span><strong>${esc(plan.title)}</strong><small class="mono">${esc(plan.id)} · ${plan.done}/${plan.total} fases</small></span>${phaseBars(plan)}${planStatus(plan)}${rowArrow}</a>`).join(''):empty('Nenhum plano indexado',git?'Este repositório tem apenas dados do Git.':'Nenhum repositório Git foi detectado nesta pasta.')}
    </section><aside class="panel-stack">
      ${awaiting?`<div class="panel panel-pad check-panel"><div class="label">Revisão em aberto</div><h3 class="info-line">${esc(awaiting.title)}</h3><div class="after-list">${textLink(reviewLink(project,active,awaiting),'Revisar entrega')}</div></div>`:''}
      ${git?`<div class="panel panel-pad"><h2>Git</h2><div class="info-line"><span class="label">Último commit</span>${git.lastCommit?`<p><code class="hash">${esc(git.lastCommit.short)}</code> ${esc(git.lastCommit.subject)}</p>`:text('Nenhum commit registrado.')}</div><div class="info-line"><span class="label">Árvore de trabalho</span><p>${count(git.changes.modified,'modificado','modificados')} · ${count(git.changes.untracked,'novo','novos')}</p></div></div>`:''}
      ${project.alerts.length?`<div class="panel panel-pad"><h2>Atenção</h2>${data.groupAlerts(project.alerts).map(alert=>`<p class="info-line">${esc(alert.label)}</p>`).join('')||'<p class="info-line">Pasta sem Git.</p>'}</div>`:''}
      ${bd?`<div class="panel panel-pad"><h2>Documentação</h2><p class="info-line">${count(checks.length,'registro disponível','registros disponíveis')} nesta demonstração.</p><div class="actions after-list">${textLink(url('memoria',project.name),'Memória e erros')}${project.name==='betterdev'?textLink(url('mapa',project.name),'Mapa do projeto'):''}</div></div>`:''}
    </aside></div>`;
}


function defaultPhase(plan) {
  return plan.phases.find(phase=>phase.status==='entregue') ||
    plan.phases.find(phase=>phase.status==='ativa') ||
    plan.phases.find(phase=>phase.status==='pendente') || plan.phases.at(-1);
}

function humanChecks(phase) {
  return (phase.visualValidation || '').split('\n')
    .filter(line=>/^\s*-\s+\(humano\)/i.test(line))
    .map(line=>line.replace(/^\s*-\s+\(humano\)\s*/i,''));
}

function phaseScope(phase) {
  if (phaseSection === 'files') return phase.files.length ? fileList(phase.files) : empty('Nenhum arquivo listado','O plano ainda pode receber detalhes de escopo.');
  if (phaseSection === 'validation') return rich(phase.visualValidation) || empty('Sem checklist para esta fase','O plano não registra uma conferência para esta fase.');
  return rich(phase[phaseSection]) || empty('Sem conteúdo nesta seção','Consulte o objetivo ou as outras seções da fase.');
}

function dependencies(project,plan,phase) {
  const layout=graph.layoutGraph(plan.phases);
  const height=152;
  const first=layout.nodes[0];
  const sy=first ? (height+22)/(first.height+16) : 1;
  const nodes=layout.nodes.map(n=>({...n,y:12+(n.y-10)*sy,height}));
  const positions=new Map(nodes.map(n=>[n.id,n]));
  const edges=layout.edges.map(edge=>{
    const from=positions.get(edge.from),to=positions.get(edge.to);
    const x=from.x+from.width,y=from.y+height/2,tx=to.x-2,ty=to.y+height/2,bend=Math.min(52,(tx-x)/2);
    const active=edge.from===phase.id||edge.to===phase.id;
    return '<path data-from="'+esc(edge.from)+'" data-to="'+esc(edge.to)+'" class="wire'+(edge.pending?' pending':'')+(active?' related':'')+'" d="M '+x+' '+y+' C '+(x+bend)+' '+y+', '+(tx-bend)+' '+ty+', '+tx+' '+ty+'" marker-end="url(#'+(active?'arrow-focus':'arrow-muted')+')"/>';
  }).join('');
  const cards=nodes.map(n=>{
    const p=plan.phases.find(item=>item.id===n.id);
    return '<a class="flow-card" data-node="'+esc(p.id)+'" href="'+planLink(project,plan,p)+'" '+current(p.id===phase.id)+' style="left:'+n.x+'px;top:'+n.y+'px;width:'+n.width+'px;height:'+height+'px"><small>'+esc(p.id.toUpperCase())+'</small><strong>'+esc(p.title)+'</strong><span>'+status(stateOf(p))+'</span>'+(p.gates.length?'<small class="gate-line">'+esc(p.gates.join(' · '))+'</small>':'')+'</a>';
  }).join('');
  const h=Math.max(0,...nodes.map(n=>n.y+n.height))+12;
  return '<section class="flow"><div class="flow-head"><h2>Fluxo de fases</h2><button class="flow-jump text-link" type="button" data-jump>Ir à fase selecionada ↓</button></div><nav class="flow-scroll" aria-label="Fluxograma das fases"><div class="flow-sheet" style="width:'+layout.width+'px;height:'+h+'px"><svg width="'+layout.width+'" height="'+h+'" aria-hidden="true"><defs>'+[['arrow-muted','#768b76'],['arrow-focus','#98512b']].map(([id,color])=>'<marker id="'+id+'" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0 1.2 9.5 5 0 8.8Z" fill="'+color+'"/></marker>').join('')+'</defs>'+edges+'</svg>'+cards+'</div></nav></section>';
}
main.addEventListener('click',e=>{
  if (!e.target.closest('[data-jump]')) return;
  e.preventDefault();main.querySelector('#phase-detail').focus();
});

function planPage(project,plan,phase) {
  const sections=[['code','Código'],['interface','Interface'],['tests','Testes'],['files','Arquivos'],['validation','Validação']];
  const phaseIndex=plan.phases.indexOf(phase);
  const prior=phase.approvals?.at(-1);
  const [contextLead,...contextDetails]=(plan.context||'').split('\n\n');
  return `${breadcrumb(['Projetos',url('carteira')],[project.name,projectLink(project)],[plan.id])}
  ${header(esc(plan.id)+' · '+esc(plan.type || 'feature'),plan.title,'','layers',planStatus(plan))}
  ${strip([['Progresso',`${plan.done} / ${plan.total} fases concluídas`],['Aprovação',plan.approval==='estrita'?'Estrita':'Otimista'],['Meta',date(plan.target)||'Sem meta'],['Previsão',plan.forecast?date(plan.forecast):'—'],['Prioridade',esc(plan.priority||'Não definida')]])}
  <section class="plan-terrain">
    ${signals(project,plan,phase)}
    <div class="plan-context"><h2>Contexto do plano</h2>${contextLead?rich(contextLead):text('O plano não tem contexto adicional.')}
      ${contextDetails.length?`<details><summary>Contexto completo</summary>${rich(contextDetails.join('\n\n'))}</details>`:''}
      ${plan.outOfScope?`<details><summary>Fora do escopo</summary>${rich(plan.outOfScope)}</details>`:''}
      ${plan.constraints?`<details><summary>Restrições herdadas</summary>${rich(plan.constraints)}${textLink(url('memoria',project.name),'Consultar memória e erros')}</details>`:''}
      ${plan.later?.length?`<details><summary>Ficou para depois</summary><ul>${plan.later.map(item=>`<li><a class="text-link" href="${planLink(project,plan,plan.phases.find(candidate=>candidate.id===item.phase))}">${esc(item.phase)}</a> · ${esc(item.text)}</li>`).join('')}</ul></details>`:''}
      <div class="after-list"><button class="btn small" data-edit-plan>${icon('edit')} Editar meta e prioridade</button></div>
    </div>
  </section>
  ${dependencies(project,plan,phase)}
  <div class="detail-layout">
    <section id="phase-detail" tabindex="-1" class="phase-detail" aria-label="Especificação">
      <div class="label">Fase ${pad(phaseIndex+1)}</div><h2>${esc(phase.title)}</h2>${phase.objective?rich(phase.objective):''}
      <div class="tabs" aria-label="Seções da fase">${sections.map(([id,label])=>`<button class="filter" type="button" data-section="${id}" aria-controls="phase-scope" aria-pressed="${id===phaseSection}">${label}</button>`).join('')}</div>
      <div id="phase-scope">${phaseScope(phase)}</div>
    </section>
    <aside class="panel-stack">
      <div class="panel panel-pad ${phase.status==='entregue'?'check-panel':''}"><h2>Situação da fase</h2>
        <div class="info-line">${status(stateOf(phase))}</div>
        ${phase.returnDecision?`<p class="info-line reason">${esc(phase.returnDecision.reason)}</p>`:''}
        ${phase.blockedBy?.length?`<div class="info-line"><span class="label">Espera por</span> <div class="actions">${phase.blockedBy.map(id=>textLink(planLink(project,plan,plan.phases.find(candidate=>candidate.id===id)),id.toUpperCase())).join('')}</div></div>`:''}
        ${phase.dependsOn?.length?`<div class="info-line"><span class="label">Dependências</span> <div class="actions">${phase.dependsOn.map(id=>textLink(planLink(project,plan,plan.phases.find(candidate=>candidate.id===id)),id.toUpperCase())).join('')}</div></div>`:''}
        ${phase.gates.length?`<div class="info-line"><span class="label">Portões</span><p>${esc(phase.gates.join(' · '))}</p></div>`:''}
        ${phase.deliveredAt||phase.commits.length?`<div class="after-list">${buttonLink(reviewLink(project,plan,phase),phase.status==='entregue'?'Revisar entrega':'Ver evidências',phase.status==='entregue'?'primary':'')}</div>`:''}
      </div>
      ${phase.lastVerify?`<div class="panel panel-pad"><h3>Última verificação</h3><p class="info-line"><code>${esc(phase.lastVerify.command)}</code> · ${verifyPassed(phase.lastVerify)?'Aprovado':'Falhou'}</p>${prior?`<p class="info-line">Aprovação histórica <code>${esc(prior.short)}</code></p>`:''}</div>`:''}
    </aside>
  </div>`;
}

function evidence(project,plan,phase) {
  const commit=phase.commits.at(-1);
  const verify=phase.lastVerify;
  const audits=`<div class="evidence-block"><h3>Portões de auditoria</h3>
      ${phase.missingAudits.length?`<p class="notice"><strong>Sem evidência registrada</strong>${esc(phase.missingAudits.join(' · '))}</p>`:phase.gates.length?`<p>${esc(phase.gates.join(' · '))}</p>`:text('Nenhum portão indicado no plano.')}
      ${phase.notes?.audit?rich(phase.notes.audit):''}</div>`;
  return `${sectionHead('Evidências da entrega',esc(phase.id.toUpperCase()))}
    ${phase.missingAudits.length?audits:''}
    <div class="evidence-block"><h3>Resumo do agente</h3>${phase.notes?.done?rich(phase.notes.done):text('Nenhuma nota de execução registrada.')}
      ${phase.notes?.deviations?`<p><strong>Desvios</strong> ${esc(phase.notes.deviations)}</p>`:''}
      ${phase.notes?.pending?`<p><strong>Pendências</strong> ${esc(phase.notes.pending)}</p>`:''}</div>
    <div class="evidence-block"><h3>Commit de entrega</h3>
      ${commit?`<p class="commit-summary"><code class="hash">${esc(commit.short)}</code><span>${esc(commit.subject)}</span></p><p class="mono">${date(commit.date)} · Plan-Step: ${esc(plan.id)}/${esc(phase.id)}</p>`:text('Nenhum commit de entrega registrado.')}</div>
    <div class="evidence-block"><h3>Verificação automática</h3>
      ${verify?`<p class="commit-summary">${status(verifyPassed(verify)?'aprovado':'risco',verifyPassed(verify)?'Aprovada':'Falhou')} <code>${esc(verify.command)}</code>${verify.durationMs?`<span class="mono">${(verify.durationMs/1000).toLocaleString('pt-BR')} s</span>`:''}</p>`:text('Nenhuma execução automática registrada.')}
      ${phase.notes?.validated?rich(phase.notes.validated):''}
      ${verify?.log?`<details><summary>Log de execução</summary><pre>${esc(verify.log)}</pre></details>`:''}
      ${phase.verify.length ? `<details><summary>Comandos previstos</summary>${fileList(phase.verify)}</details>`:''}
    </div>
    ${phase.missingAudits.length?'':audits}
    <details><summary>Arquivos fora do escopo · ${phase.outOfScope.length}</summary>
      ${phase.outOfScope.length?fileList(phase.outOfScope):text('Nenhum arquivo fora do escopo registrado.')}</details>
    <details><summary>Arquivos previstos · ${phase.files.length}</summary>${phase.files.length?fileList(phase.files):text('Nenhum arquivo previsto para esta fase.')}</details>`;
}

function decisionPanel(project,plan,phase) {
  const key=phaseKey(project,plan,phase);
  const checks=humanChecks(phase);
  const checked=(saved.checks[key] || []).filter(index=>index<checks.length);
  const decision=saved.decisions[key];
  const historical=phase.approvals?.at(-1);
  if (decision || phase.status!=='entregue') {
    const label=decision?.action==='approve'?'Fase aprovada':decision?.action==='return'?'Entrega devolvida':historical?'Fase aprovada':'Histórico da fase';
    return `<aside class="panel panel-pad review-state" aria-label="Decisão humana"><div class="label">Decisão humana</div><h2>${label}</h2>
      ${decision?.action==='return'?`<p class="notice reason"><strong>Motivo registrado</strong>${esc(decision.reason)}</p>`:''}
      ${decision?.action==='approve'?`<p class="notice ok"><strong>Aprovação registrada</strong><code>Plan-Approve: ${esc(plan.id)}/${esc(phase.id)}</code></p>`:''}
      ${decision?`<p class="mono">${date(decision.at)} · Decisão local simulada</p>`:historical?`<p><code class="hash">${esc(historical.short)}</code> · ${date(historical.date)}</p>`:text('Não há uma decisão humana registrada para esta fase.')}
      <div class="actions">${buttonLink(planLink(project,plan,phase),'Voltar à fase','', 'back')}${textLink('#/','Ir para a mesa')}</div>
    </aside>`;
  }
  return `<aside class="panel panel-pad check-panel" aria-labelledby="decision-heading">
    <div class="label">Decisão humana</div><h2 id="decision-heading">Conferência da entrega</h2>
    <p class="info-line">${checks.length ? 'Avalie os pontos abaixo antes de aprovar.' : 'Revise as evidências para decidir sobre a fase.'}</p>
    ${checks.length?`<div class="checklist">${checks.map((check,index)=>`<label class="checkline"><input type="checkbox" data-check="${index}" ${checked.includes(index)?'checked':''}><span>${md(check).replace(/^<p>|<\/p>$/g,'')}</span></label>`).join('')}</div>`:''}
    <p class="mono" id="checked-count" aria-live="polite">${checked.length} / ${checks.length} conferidos</p>
    <div class="actions"><button class="btn primary" data-approve ${checked.length!==checks.length?'disabled':''}>${icon('check')} Aprovar fase</button><button class="btn danger" data-return>Devolver para ajustes</button></div>
  </aside>`;
}

function reviewPage(project,plan,phase) {
  const stage=stateOf(phase);
  return `${breadcrumb([project.name,projectLink(project)],[plan.id,planLink(project,plan,phase)],['Revisão'])}
  ${header('Fase '+pad(plan.phases.indexOf(phase)+1)+' / '+pad(plan.total)+' · Revisão da entrega',phase.title,markdown.plainInline(phase.objective),'check',status(stage))}
  <div class="review-grid"><section class="evidence">${evidence(project,plan,phase)}</section>${decisionPanel(project,plan,phase)}</div>`;
}

const entryData = [
  {id:'decisao-humana',project:'betterdev',track:'conhecimento',type:'decisao',module:'plan/status',title:'Conclusão exige aprovação humana',summary:'O commit de entrega e o commit de aprovação registram eventos distintos.',tags:['git','aprovacao','planos'],date:'2026-11-13',body:'O agente registra a entrega com `Plan-Step`. Uma aprovação humana registra `Plan-Approve`. A interface deriva a situação da fase desses eventos para manter o painel coerente com o CLI.',applies:'Use ao alterar leitura de status, hooks de commit ou a fila de revisão.',source:'CONCEPCAO.md / §3.3'},
  {id:'estado-derivado',project:'betterdev',track:'conhecimento',type:'padrao',module:'dashboard',title:'O painel deriva o estado dos arquivos',summary:'Planos, memória e histórico Git são as fontes da visualização local.',tags:['painel','git','arquitetura'],date:'2026-11-20',body:'Leia as fases do plano e reconcilie com os trailers Git. O estado ativo e as notas de retomada ficam em `.dev/.local`. Qualquer índice ou cache pode ser reconstruído.',applies:'Ao adicionar visualizações, manter uma única fonte para dados de planejamento.',source:'CONCEPCAO.md / §6.1'},
  {id:'trailer-squash',project:'betterdev',track:'bug',type:'integracao',module:'git/log',title:'Squash perde o trailer da fase',summary:'Uma fase entregue reaparece como pendente após a integração da branch.',tags:['git','squash','planos'],date:'2026-11-13',symptoms:'O código está integrado, mas o painel não encontra a entrega.',cause:'A mensagem do squash foi reconstruída sem o trailer `Plan-Step`.',body:'Confirme a alteração no histórico. Registre a entrega com `builderdev record <plano>/<fase>` para recompor o evento de fase.',applies:'Após squash ou rebase que altere mensagens de commit.',source:'src/plan/record.ts'},
  {id:'escopo-parametros',project:'nucleo-rf',track:'conhecimento',type:'convencao',module:'rqual/queries',title:'Consulta RQUAL recebe parâmetros bind',summary:'Centralize os filtros regionais na camada de consultas.',tags:['rqual','sql','relatorios'],date:'2026-11-15',body:'O extrator recebe janela, UF e códigos de município como parâmetros tipados. A normalização ocorre antes da agregação por regional.',applies:'Ao ampliar os blocos do relatório diário ou semanal.',source:'src/rqual/queries.py'},
  {id:'janela-d1',project:'nucleo-rf',track:'bug',type:'dados',module:'reports/d1',title:'Janela vazia aparece como variação negativa',summary:'Ausência de dados deve aparecer como indisponibilidade no boletim D-1.',tags:['rqual','dados','relatorios'],date:'2026-11-17',symptoms:'Boletim indica queda de 100% quando a coleta fica vazia.',cause:'A janela ausente foi tratada como conjunto válido com total zero.',body:'Preserve a distinção entre zero medido e coleta ausente. Use um estado indisponível e cubra o cenário na geração do boletim.',applies:'Ao calcular comparação com a média móvel.',source:'tests/test_d1_rqual.py'},
  {id:'janela-lote',project:'DT',track:'conhecimento',type:'fluxo',module:'etl',title:'Valide a janela antes de recalcular o lote',summary:'O intervalo de processamento acompanha a data da fonte de dados.',tags:['etl','dados'],date:'2026-11-12',body:'Ler a data de referência da fonte e validar a janela antes de calcular indicadores. Registrar a data no sumário do lote.',applies:'Em reexecuções e controles de qualidade do pipeline.',source:'Registro de referência simulado'},
  {id:'layout-antigo',project:'betterdev',track:'conhecimento',type:'fluxo',module:'dashboard',title:'Distribuição de colunas do painel inicial',summary:'Nota do painel anterior que precisa de atualização.',tags:['painel','interface'],date:'2026-10-08',body:'O visualizador inicial organiza metadados e alertas em cards. A anotação corresponde à versão v2 do painel.',applies:'Consulte somente ao investigar mudanças de layout da v2.',source:'Plano v2-dashboard',obsolete:true},
];

const tracks = {conhecimento:'Memória',bug:'Erro'};
const typeLabels={decisao:'Decisão',padrao:'Padrão',convencao:'Convenção',integracao:'Integração',dados:'Dados',fluxo:'Fluxo'};
const filterSelect = (id,label,values) => `<label><span class="sr">${label}</span><select data-library="${id}"><option value="all">${label}</option>${values.map(([value,title])=>`<option value="${esc(value)}" ${library[id]===value?'selected':''}>${esc(title)}</option>`).join('')}</select></label>`;
const options = values => [...new Set(values)].sort().map(value=>[value,typeLabels[value]||value]);

function libraryRows(project) {
  const query=matchText(library.query.trim());
  const shown=entryData.filter(entry=>{
    const scope=project?.name || library.project;
    if (scope!=='all' && scope!==entry.project) return false;
    if (library.track==='refresh' && !entry.obsolete) return false;
    if (library.track!=='all' && library.track!=='refresh' && library.track!==entry.track) return false;
    if (library.module!=='all' && library.module!==entry.module) return false;
    if (library.type!=='all' && library.type!==entry.type) return false;
    if (library.tag!=='all' && !entry.tags.includes(library.tag)) return false;
    return matchText([entry.title,entry.summary,entry.module,entry.project,entry.tags.join(' '),entry.symptoms].join(' ')).includes(query);
  });
  return `<p class="label" role="status">${count(shown.length,'registro','registros')}</p>${shown.length ? shown.map(entry=>`<a class="entry-row" href="${url('registro',entry.id,...(project?[project.name]:[]))}">
    <span class="entry-index"><span class="label">${tracks[entry.track]}</span><span class="mono">${date(entry.date).slice(0,5)}</span></span>
    <span><strong>${esc(entry.title)}</strong><small>${esc(entry.summary)}</small><small class="mono">${esc(entry.project)} / ${esc(entry.module)}</small></span>
    <span class="chip">${entry.obsolete?'Obsoleto':typeLabels[entry.type]}</span>${rowArrow}</a>`).join('') : empty('Nenhum registro encontrado',project?'Tente outros filtros ou consulte a biblioteca do workspace.':'Tente outro termo ou limpe os filtros.','<button class="btn" data-reset-library>Limpar filtros</button>')}`;
}

function libraryPage(project) {
  const scoped=project ? entryData.filter(entry=>entry.project===project.name) : entryData;
  const filters=[['all','Todos'],['conhecimento','Memória'],['bug','Erros'],['refresh','Relatório de atualização']];
  return `${project?breadcrumb(['Projetos',url('carteira')],[project.name,projectLink(project)],['Memória e erros']):breadcrumb(['Memória e erros'])}
    ${header(project?esc(project.name):'Biblioteca do workspace','Memória e erros','Busque decisões, práticas e erros conhecidos nos registros de exemplo.','book')}
    <div class="filterbar"><div class="filters" aria-label="Filtrar por trilha">${filters.map(([id,title])=>`<button class="filter" type="button" data-track="${id}" aria-pressed="${library.track===id}">${title}</button>`).join('')}</div>${search('library-search',library.query,'Buscar registros')}</div>
    <div class="filterbar"><div class="library-controls">
      ${project?'':filterSelect('project','Todos os projetos',options(scoped.map(entry=>entry.project)))}
      ${filterSelect('module','Todos os módulos',options(scoped.map(entry=>entry.module)))}
      ${filterSelect('type','Todos os tipos',options(scoped.map(entry=>entry.type)))}
      ${filterSelect('tag','Todas as etiquetas',options(scoped.flatMap(entry=>entry.tags)))}
      </div>${project?textLink(url('memoria'),'Abrir biblioteca do workspace'):''}</div>
    <div id="library-results">${libraryRows(project)}</div>`;
}

function entryPage(entry,project) {
  const libraryHref=project?url('memoria',project.name):url('memoria');
  return `${breadcrumb(['Memória e erros',libraryHref],[entry.title])}
  ${header(tracks[entry.track]+' · '+typeLabels[entry.type],entry.title,entry.summary,'book',entry.obsolete?status('risco','Obsoleto'):'')}
  ${strip([['Projeto',`<a class="text-link" href="${projectLink(byName(entry.project))}">${esc(entry.project)}</a>`],['Módulo',`<code>${esc(entry.module)}</code>`],['Atualização',date(entry.date)]])}
  <div class="detail-layout entry-detail">
    <article>
      ${entry.obsolete?`<p class="notice">Entrada sinalizada para revisão no relatório de atualização.</p>`:''}
      ${entry.symptoms?`<h2>Sintoma</h2>${rich(entry.symptoms)}<h2>Causa</h2>${rich(entry.cause)}`:''}
      <h2>${entry.track==='bug'?'Como resolver':'Registro'}</h2>${rich(entry.body)}
      <h2>Quando consultar</h2>${rich(entry.applies)}
      ${buttonLink(libraryHref,'Voltar à biblioteca','','back')}
    </article>
    <aside class="panel panel-pad"><h2>Referência</h2><div class="info-line"><code>${esc(entry.source)}</code></div><div class="tag-list after-list">${entry.tags.map(tag=>`<span class="chip">${esc(tag)}</span>`).join('')}</div></aside>
  </div>`;
}

const mapNodes = [
  ['server','src/dashboard/server.ts','Recebe as requisições do painel local e encaminha a leitura ou a escrita.',34,135],
  ['scan','src/dashboard/scan.ts','Enumera o workspace e reúne os dados de cada projeto.',244,37],
  ['plan-view','src/dashboard/plan-view.ts','Compõe a visão de um plano com fases, evidências e histórico Git.',244,135],
  ['write','src/dashboard/write.ts','Valida e encaminha as ações de escrita permitidas no painel.',244,233],
  ['git-log','src/git/log.ts','Lê commits e trailers usados para reconstruir o andamento das fases.',465,91],
  ['notes','src/plan/notes.ts','Extrai as notas de entrega dos commits e recupera a nota de retomada.',465,179],
];
const mapEdges = [['server','scan'],['server','plan-view'],['server','write'],['plan-view','git-log'],['plan-view','notes'],['write','git-log'],['write','scan'],['notes','git-log']];
const mapName = node => node[1].split('/').at(-1);
const getNode = id => mapNodes.find(node=>node[0]===id);

function mapPage(project,selectedId) {
  const node=getNode(selectedId) || mapNodes[0];
  const href=id=>url('mapa',project.name,id);
  const targets=mapEdges.filter(([from])=>from===node[0]).map(([,to])=>getNode(to));
  const parents=mapEdges.filter(([,to])=>to===node[0]).map(([from])=>getNode(from));
  return `${breadcrumb(['Projetos',url('carteira')],[project.name,projectLink(project)],['Mapa'])}
    ${header(project.name+' · Código-fonte','Mapa do projeto','Imports locais do painel e do núcleo, em um recorte dos arquivos do projeto.','map')}
    <div class="map-grid"><section class="map-stage"><span class="label">Grafo de imports · ${mapNodes.length} módulos</span>
    <svg viewBox="0 0 634 300" aria-label="Grafo interativo de módulos. A seta aponta para o módulo importado.">
      <defs><marker id="edge-arrow" markerWidth="7" markerHeight="7" refX="5.5" refY="3" orient="auto"><path d="M0 0 6 3 0 6" fill="none" stroke="#b0c19a"/></marker></defs>
      ${mapEdges.map(([from,to])=>{
        const a=getNode(from), b=getNode(to), y1=a[4]+19, y2=b[4]+19;
        const sameColumn=a[3]===b[3];
        const x1=sameColumn?a[3]:a[3]+140, x2=b[3];
        const bend=sameColumn?x1-20:(x1+x2)/2;
        return `<path d="M ${x1} ${y1} C ${bend} ${y1}, ${bend} ${y2}, ${x2-2} ${y2}" stroke="${from===node[0]||to===node[0]?'#f3cf9f':'#91a790'}" stroke-width="1.2" fill="none" marker-end="url(#edge-arrow)"/>`;
      }).join('')}
      ${mapNodes.map(item=>`<a href="${href(item[0])}" aria-label="Inspecionar ${esc(item[1])}"${current(item[0]===node[0])} tabindex="-1">
        <rect x="${item[3]}" y="${item[4]}" width="140" height="38" rx="2" stroke="#8aa98c" fill="#254633"/><text x="${item[3]+13}" y="${item[4]+23}" fill="#e0edda" font-family="IBM Plex Mono,Consolas,monospace" font-size="13">${esc(mapName(item))}</text></a>`).join('')}
    </svg><nav class="map-node-list" aria-label="Selecionar módulo">${mapNodes.map(item=>`<a href="${href(item[0])}"${current(item[0]===node[0])}>${esc(mapName(item))}</a>`).join('')}</nav>
    </section><aside class="panel panel-pad"><div class="label">Módulo selecionado</div><h2>${esc(mapName(node))}</h2>
      <div class="info-line"><code>${esc(node[1])}</code><p>${esc(node[2])}</p></div>
      <div class="info-line"><span class="label">Importa neste recorte</span><div class="actions">${targets.map(item=>textLink(href(item[0]),esc(mapName(item)))).join('')||'<span>—</span>'}</div></div>
      <div class="info-line"><span class="label">Importado por</span><div class="actions">${parents.map(item=>textLink(href(item[0]),esc(mapName(item)))).join('')||'<span>—</span>'}</div></div>
    </aside></div>`;
}


function activityPage() {
  const items=feed();
  return `${breadcrumb(['Registro de atividade'])}${header('Workspace local','Registro de atividade','Entregas, verificações e decisões humanas registradas nesta demonstração.','desk')}
  <section class="feed-list">${sectionHead('Linha do tempo',count(items.length,'evento','eventos'))}${items.map(event=>feedRow(event,true)).join('')||empty('Atividade em branco','Os eventos aparecerão quando houver registros de execução.')}</section>`;
}

function readRoute() {
  const hash=location.hash.startsWith('#/')?location.hash.slice(2):'';
  try { return hash.split('/').map(decodeURIComponent); }
  catch { return ['invalido']; }
}

function phaseContext(route=readRoute()) {
  const [,name,id,phaseId]=route;
  const project=byName(name);
  const plan=project?.builderdev?.plans.find(item=>item.id===id);
  const phase=phaseId?plan?.phases.find(item=>item.id===phaseId):plan&&defaultPhase(plan);
  return {project,plan,phase};
}

function notFound() {
  return `${breadcrumb(['Página indisponível'])}${header('Navegação','Página indisponível','O endereço pode apontar para uma fase ou projeto que não existe.','compass')}${buttonLink('#/','Voltar à mesa','','back')}`;
}

function render({restoreFocus=true, scroll=true}={}) {
  const route=readRoute();
  const [page,arg1,arg2]=route;
  const hash=location.hash;
  if (hash!==lastHash) {
    phaseSection='code';
    lastHash=hash;
  }
  renderHeader(page||'mesa');
  let markup,title;
  switch (page) {
    case '':
    case 'mesa':
      markup=deskPage();
      title='Mesa de revisão';
      break;
    case 'carteira':
      markup=portfolioPage();
      title='Carteira de projetos';
      break;
    case 'projeto': {
      const project=byName(arg1);
      if (project) {
        markup=projectPage(project);
        title=project.name;
      }
      break;
    }
    case 'plano':
    case 'revisao': {
      const {project,plan,phase}=phaseContext(route);
      if (phase) {
        markup=page==='plano'?planPage(project,plan,phase):reviewPage(project,plan,phase);
        title=page==='plano'?plan.title:phase.title;
      }
      break;
    }
    case 'memoria': {
      const project=arg1?byName(arg1):null;
      if (!arg1 || project) {
        markup=libraryPage(project);
        title='Memória e erros';
      }
      break;
    }
    case 'registro': {
      const entry=entryData.find(item=>item.id===arg1);
      if (entry) {
        markup=entryPage(entry,byName(arg2));
        title=entry.title;
      }
      break;
    }
    case 'mapa': {
      const project=byName(arg1);
      if (project?.name==='betterdev') {
        markup=mapPage(project,arg2);
        title='Mapa do projeto';
      }
      break;
    }
    case 'atividade':
      markup=activityPage();
      title='Registro de atividade';
      break;
  }
  document.title=(title || 'Página indisponível')+' · BuilderDev';
  const previousFlow=main.querySelector('.flow-scroll');
  const samePlan=previousFlow && previousFlow.querySelector('a')?.hash.split('/').slice(0,4).join('/')===hash.split('/').slice(0,4).join('/') && page==='plano';
  main.innerHTML=markup || notFound();
  const flow=main.querySelector('.flow-scroll');
  if (flow) {
    const card=flow.querySelector('[aria-current]');
    if (card) {
      flow.scrollLeft=Math.max(0,card.offsetLeft-(flow.clientWidth-card.offsetWidth)/2);
      if (samePlan && restoreFocus) card.focus({preventScroll:true});
    }
  }
  if (scroll && !samePlan) window.scrollTo(0,0);
  if (restoreFocus && !samePlan) main.focus({preventScroll:true});
}

function showDialog(title,body) {
  dialogTrigger=document.activeElement;
  dialog.innerHTML=`<div class="modal-inner">
    <div class="modal-top"><span class="label">BuilderDev · Atlas</span><button class="icon-btn" type="button" data-close aria-label="Fechar">${icon('x')}</button></div>
    <h2 id="modal-title">${title}</h2>${body}</div>`;
  dialog.showModal();
  (dialog.querySelector('[autofocus]') || dialog.querySelector('button[data-close]')).focus();
}
dialog.addEventListener('close',()=>{dialogTrigger?.isConnected && dialogTrigger.focus();});

function updateCheck(project,plan,phase,input) {
  const key=phaseKey(project,plan,phase);
  const checked=new Set(saved.checks[key] || []);
  const index=Number(input.dataset.check);
  if (input.checked) checked.add(index); else checked.delete(index);
  saved.checks[key]=[...checked];
  const total=humanChecks(phase).length;
  main.querySelector('#checked-count').textContent=`${checked.size} / ${total} conferidos`;
  main.querySelector('[data-approve]').disabled=checked.size!==total;
  save();
}

function decide(action,reason='') {
  const {project,plan,phase}=phaseContext();
  if (phase?.status!=='entregue') return;
  const key=phaseKey(project,plan,phase);
  if (action==='approve' && humanChecks(phase).length !== (saved.checks[key]||[]).length) return;
  const latestEvent = records.length ? Date.parse(records[0].at) : seed.now;
  const at = new Date(Math.max(seed.now, latestEvent) + 60000).toISOString();
  saved.decisions[key]={action,reason,at};
  save();
  rebuild();
  if (dialog.open) dialog.close();
  render({scroll:false});
  main.querySelector('.review-state h2')?.setAttribute('tabindex','-1');
  main.querySelector('.review-state h2')?.focus({preventScroll:true});
  announce(action==='approve'?'Fase aprovada e removida da fila de revisão.':'Entrega devolvida para ajustes. O motivo foi registrado.');
}

function refreshPortfolio() {
  main.querySelector('#portfolio-results').innerHTML=portfolioRows();
  main.querySelectorAll('[data-project-filter]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.projectFilter===portfolio.kind));
}
function refreshLibrary() {
  main.querySelector('#library-results').innerHTML=libraryRows(byName(readRoute()[1]));
  main.querySelectorAll('[data-track]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.track===library.track));
}

main.addEventListener('click',event=>{
  const control=event.target.closest('button');
  if (!control) return;
  if (control.matches('[data-project-filter]')) {
    portfolio.kind=control.dataset.projectFilter;
    refreshPortfolio();
  }
  if (control.matches('[data-reset-portfolio]')) {
    portfolio={query:'',kind:'all'};
    main.querySelector('#portfolio-search').value='';
    refreshPortfolio();
    main.querySelector('#portfolio-search').focus();
  }
  if (control.matches('[data-track]')) {
    library.track=control.dataset.track;
    refreshLibrary();
  }
  if (control.matches('[data-reset-library]')) {
    library={query:'',track:'all',project:'all',module:'all',type:'all',tag:'all'};
    main.querySelector('#library-search').value='';
    main.querySelectorAll('[data-library]').forEach(select=>{select.value='all';});
    refreshLibrary();
    main.querySelector('#library-search').focus();
  }
  if (control.matches('[data-section]')) {
    phaseSection=control.dataset.section;
    const {phase}=phaseContext();
    main.querySelector('#phase-scope').innerHTML=phaseScope(phase);
    main.querySelectorAll('[data-section]').forEach(button=>button.setAttribute('aria-pressed',button===control));
  }
  if (control.matches('[data-approve]')) {
    showDialog('Aprovar esta fase?',`<form id="approve" class="form-gap"><p>A aprovação conclui a fase e registra sua decisão no histórico desta demonstração.</p><div class="actions"><button class="btn primary" type="submit">${icon('check')} Confirmar aprovação</button><button type="button" class="btn" data-close>Cancelar</button></div></form>`);
  }
  if (control.matches('[data-return]')) {
    showDialog('Devolver para ajustes',`<form id="return" class="form-gap"><p>A fase volta à execução e seu motivo fica na nota de retomada.</p><div class="field-row"><label for="reason">Motivo da devolução</label><textarea id="reason" name="reason" rows="4" required maxlength="1000" autofocus placeholder="Indique o que o agente precisa ajustar."></textarea></div><div class="actions"><button class="btn danger" type="submit">Registrar devolução</button><button type="button" class="btn" data-close>Cancelar</button></div></form>`);
  }
  if (control.matches('[data-edit-plan]')) {
    const {plan}=phaseContext();
    const priorities=[['','Sem prioridade'],['alta','Alta'],['media','Média'],['baixa','Baixa']];
    showDialog('Editar meta e prioridade',`<form id="edit-plan" class="form-gap">
      <div class="field-row"><label for="target">Meta do plano</label><input type="date" name="target" id="target" value="${esc(plan.target || '')}" autofocus></div>
      <div class="field-row"><label for="priority">Prioridade</label><select name="priority" id="priority">${priorities.map(([key,label])=>`<option value="${key}" ${key===(plan.priority||'')?'selected':''}>${label}</option>`).join('')}</select></div>
      <div class="actions"><button type="submit" class="btn primary">Salvar alterações</button><button type="button" class="btn" data-close>Cancelar</button></div></form>`);
  }
});

main.addEventListener('input',event=>{
  if (event.target.id==='portfolio-search') {
    portfolio.query=event.target.value;
    refreshPortfolio();
  }
  if (event.target.id==='library-search') {
    library.query=event.target.value;
    refreshLibrary();
  }
});

main.addEventListener('change',event=>{
  const input=event.target;
  if (input.matches('select[data-library]')) {
    library[input.dataset.library]=input.value;
    refreshLibrary();
  }
  if (input.matches('[data-check]')) {
    const {project,plan,phase}=phaseContext();
    updateCheck(project,plan,phase,input);
  }
});

dialog.addEventListener('click',event=>{
  if (event.target.closest('[data-close]') || event.target===dialog) dialog.close();
});
dialog.addEventListener('input', event=>{
  if (event.target.id==='reason') event.target.setCustomValidity('');
});
dialog.addEventListener('submit',event=>{
  event.preventDefault();
  if (event.target.id==='approve') decide('approve');
  if (event.target.id==='return') {
    const input=dialog.querySelector('#reason');
    const reason=input.value.trim();
    if (!reason) {
      input.setCustomValidity('Escreva o motivo para registrar a devolução.');
      input.reportValidity();
      return;
    }
    decide('return',reason);
  }
  if (event.target.id==='edit-plan') {
    const {project,plan}=phaseContext();
    const values=new FormData(event.target);
    saved.targets[planKey(project,plan)]={target:values.get('target') || null,priority:values.get('priority') || null};
    save();
    rebuild();
    dialog.close();
    render({scroll:false});
    main.querySelector('[data-edit-plan]').focus({preventScroll:true});
    announce('Meta e prioridade atualizadas.');
  }
});

document.querySelector('#restart-demo').addEventListener('click',()=>{
  showDialog('Reiniciar a demonstração?', `<form id="reset-demo"><p>As decisões, conferências e metas salvas neste protótipo voltarão ao exemplo inicial.</p><div class="actions"><button type="button" class="btn" data-close autofocus>Cancelar</button><button type="submit" class="btn primary">Reiniciar demonstração</button></div></form>`);
});
dialog.addEventListener('submit',event=>{
  if (event.target.id!=='reset-demo') return;
  saved=emptyStore();
  portfolio={query:'',kind:'all'};
  library={query:'',track:'all',project:'all',module:'all',type:'all',tag:'all'};
  phaseSection='code';
  save();
  rebuild();
  dialog.close();
  if (location.hash==='#/') render(); else location.hash='#/';
  announce('Demonstração reiniciada. As entregas estão disponíveis para revisão.');
});
document.querySelector('.skip').addEventListener('click',event=>{
  event.preventDefault();
  main.focus();
});
document.addEventListener('keydown',event=>{
  if (event.key==='/' && !dialog.open && !event.target.matches('input,textarea,select,[contenteditable]')) {
    const field=main.querySelector('input[type=search]');
    if (field) {
      event.preventDefault();
      field.focus();
    }
  }
});
window.addEventListener('hashchange',()=>{
  if (dialog.open) dialog.close();
  render();
});
window.addEventListener('storage',event=>{
  if (event.key!==storageKey) return;
  try { saved={...emptyStore(),...JSON.parse(event.newValue)}; } catch { saved=emptyStore(); }
  rebuild();
  render({restoreFocus:false,scroll:false});
});
rebuild();
render({restoreFocus:false,scroll:false});
})();

