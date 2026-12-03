(function (root) {
  'use strict';

  var icons = root.BDProto.icons;
  var md = root.BDProto.markdown;
  var data = root.BDProto.data;
  var graphMod = root.BDProto.graph;

  var appState = data.createInitialState();

  var uiState = {
    filter: 'todos',
    query: '',
    showAllNext: false,
    nonGitOpen: false,
    openAlertProject: null,
    scopeDrawerOpen: false,
    laterDrawerOpen: false,
    selectedTab: 'code',
    showAllFiles: false,
    localChecks: Object.create(null),
    lastSyncSec: 0,
  };

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var val = attrs[k];
        if (val === null || val === undefined || val === false) continue;
        if (k === 'class') el.className = val;
        else if (k === 'text') el.textContent = val;
        else el.setAttribute(k, val === true ? '' : String(val));
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      appendChild(el, arguments[i]);
    }
    return el;
  }

  function appendChild(parent, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) {
      for (var i = 0; i < child.length; i++) appendChild(parent, child[i]);
      return;
    }
    if (typeof child === 'string' || typeof child === 'number') {
      parent.appendChild(document.createTextNode(String(child)));
      return;
    }
    parent.appendChild(child);
  }

  function setChildren(el) {
    var args = [];
    for (var i = 1; i < arguments.length; i++) {
      var c = arguments[i];
      if (Array.isArray(c)) {
        for (var j = 0; j < c.length; j++) {
          if (c[j] !== null && c[j] !== undefined && c[j] !== false) args.push(c[j]);
        }
      } else if (c !== null && c !== undefined && c !== false) {
        args.push(c);
      }
    }
    el.replaceChildren.apply(el, args);
  }

  function mdBox(source, className) {
    var div = h('div', { class: ('md ' + (className || '')).trim() });
    div.innerHTML = md.renderMarkdown(source, 3);
    return div;
  }

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many);
  }

  function fold(s) {
    return String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function showToast(msg) {
    var region = document.getElementById('toast-region');
    if (!region) return;
    var toast = h('div', { class: 'toast' }, icons.icon('check', 14), h('span', { text: msg }));
    region.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3400);
  }

  /* ==========================================================================
   * Roteador por Hash
   * ========================================================================== */
  function parseRoute() {
    var raw = (location.hash || '').replace(/^#/, '').split('?')[0] || '';
    var parts = raw.split('/').filter(Boolean);
    if (parts[0] === 'design') return { view: 'design' };
    if (parts[0] === 'p' && parts[1]) {
      var name = decodeURIComponent(parts[1]);
      var plan = parts[2] ? decodeURIComponent(parts[2]) : null;
      var phase = parts[3] ? decodeURIComponent(parts[3]) : null;
      if (plan) return { view: 'plan', name: name, plan: plan, phase: phase };
      return { view: 'project', name: name };
    }
    return { view: 'home' };
  }

  function routeHash(r) {
    var enc = encodeURIComponent;
    if (r.view === 'design') return '#/design';
    if (r.view === 'project') return '#/p/' + enc(r.name);
    if (r.view === 'plan') return '#/p/' + enc(r.name) + '/' + enc(r.plan) + (r.phase ? '/' + enc(r.phase) : '');
    return '#/';
  }

  function navigate(hash) {
    if (location.hash !== hash) location.hash = hash;
    else render();
  }

  /* ==========================================================================
   * Topbar Global
   * ========================================================================== */
  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }

  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('bdproto-theme', next);
    } catch (_e) {}
    renderTopbar(parseRoute());
    if (parseRoute().view === 'design') render();
  }

  function renderTopbar(route) {
    var topbar = document.getElementById('topbar');
    var crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Navegação' });

    if (route.view === 'home') {
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('span', { class: 'crumbs__path', title: appState.root, text: 'Projetos' }));
    } else if (route.view === 'design') {
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('a', { class: 'crumbs__link', href: '#/', text: 'Projetos' }));
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('span', { class: 'crumbs__current', text: 'Identidade visual' }));
    } else if (route.view === 'project') {
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('a', { class: 'crumbs__link', href: '#/', text: 'Projetos' }));
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('span', { class: 'crumbs__current', text: route.name }));
    } else if (route.view === 'plan') {
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('a', { class: 'crumbs__link', href: '#/', text: 'Projetos' }));
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('a', { class: 'crumbs__link', href: routeHash({ view: 'project', name: route.name }), text: route.name }));
      crumbs.appendChild(h('span', { class: 'crumbs__sep', 'aria-hidden': 'true', text: '/' }));
      crumbs.appendChild(h('span', { class: 'crumbs__current mono', text: route.plan }));
    }

    var themeIsDark = currentTheme() === 'dark';
    var themeBtn = h(
      'button',
      { type: 'button', class: 'btn btn--ghost', title: 'Alternar tema claro/escuro' },
      icons.icon(themeIsDark ? 'sun' : 'moon', 14),
      h('span', { text: themeIsDark ? 'Claro' : 'Escuro' }),
    );
    themeBtn.addEventListener('click', toggleTheme);

    var refreshBtn = h(
      'button',
      { type: 'button', class: 'btn btn--ghost', id: 'btn-refresh' },
      icons.icon('refresh', 14),
      h('span', { text: 'Atualizar' }),
    );
    refreshBtn.addEventListener('click', function () {
      uiState.lastSyncSec = 0;
      showToast('Leitura sincronizada com git e .dev/');
      render();
    });

    var designLink = h(
      'a',
      {
        class: 'btn btn--ghost',
        href: '#/design',
        'aria-current': route.view === 'design' ? 'page' : null,
      },
      icons.icon('sliders', 14),
      h('span', { text: 'Identidade' }),
    );

    var resetBtn = appState.mutated
      ? h(
          'button',
          { type: 'button', class: 'btn btn--warn-outline btn--sm', title: 'Restaurar dados originais da demonstração' },
          icons.icon('rotateCcw', 12),
          h('span', { text: 'Resetar demo' }),
        )
      : null;

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        appState = data.createInitialState();
        uiState.localChecks = Object.create(null);
        uiState.openAlertProject = null;
        showToast('Estado original da demonstração restaurado.');
        render();
      });
    }

    var syncText = uiState.lastSyncSec < 5 ? 'atualizado agora' : 'atualizado há ' + uiState.lastSyncSec + 's';

    var inner = h(
      'div',
      { class: 'topbar__inner' },
      h(
        'div',
        { class: 'topbar__left' },
        h('a', { class: 'brand', href: '#/' }, icons.logoMark(20), h('span', { text: 'BuilderDev' })),
        crumbs,
      ),
      h(
        'div',
        { class: 'topbar__right' },
        h('span', { class: 'topbar__sync num', id: 'topbar-sync', text: syncText }),
        resetBtn,
        refreshBtn,
        designLink,
        themeBtn,
      ),
    );

    topbar.replaceChildren(inner);
  }

  /* ==========================================================================
   * Helpers visuais compartilhados
   * ========================================================================== */
  function renderPhaseBar(plan, wide) {
    var wrap = h('div', { class: 'phase-bar-wrap' });
    var bar = h('span', { class: 'phase-bar' + (wide ? ' phase-bar--wide' : ''), role: 'img' });
    for (var i = 0; i < plan.phases.length; i++) {
      var ph = plan.phases[i];
      bar.appendChild(
        h('span', {
          class: 'phase-bar__seg phase-bar__seg--' + ph.status,
          title: ph.id + ' · ' + ph.title + ' — ' + graphMod.STATUS_LABEL[ph.status],
        }),
      );
    }
    bar.setAttribute('aria-label', plan.done + ' de ' + plan.total + ' fases concluídas');
    wrap.appendChild(bar);
    wrap.appendChild(h('span', { class: 'phase-bar__count', text: plan.done + '/' + plan.total }));
    return wrap;
  }

  function statusChip(status, labelOverride) {
    var toneMap = {
      concluida: 'ok',
      entregue: 'review',
      ativa: 'active',
      bloqueada: '',
      pendente: '',
    };
    var cls = 'chip' + (toneMap[status] ? ' chip--' + toneMap[status] : '');
    return h(
      'span',
      { class: cls },
      icons.icon(icons.STATUS_ICON_NAME[status] || 'circle', 12),
      h('span', { text: labelOverride || graphMod.STATUS_LABEL[status] }),
    );
  }

  function deadlineChip(plan, compact) {
    if (!plan || !plan.deadline || plan.deadline === 'concluido' || plan.deadline === 'sem-meta') return null;
    var targetStr = plan.target ? data.shortDate(plan.target, new Date(appState.now)) : '';
    if (plan.deadline === 'atrasado') {
      return h(
        'span',
        { class: 'chip chip--danger' },
        icons.icon('alert', 11),
        h('span', { text: compact ? 'atrasado · meta ' + targetStr : 'atrasado · meta ' + targetStr }),
      );
    }
    if (plan.deadline === 'em-risco') {
      return h(
        'span',
        { class: 'chip chip--warn' },
        icons.icon('alert', 11),
        h('span', { text: 'em risco · meta ' + targetStr }),
      );
    }
    if (plan.deadline === 'no-prazo') {
      return h(
        'span',
        { class: 'chip chip--ok' },
        icons.icon('check', 11),
        h('span', { text: 'no prazo · meta ' + targetStr }),
      );
    }
    return h('span', { class: 'chip', text: 'meta ' + targetStr });
  }

  /* ==========================================================================
   * Tela 1: Cockpit Geral (#/)
   * ========================================================================== */
  function hasAttention(p) {
    return (p.alerts || []).some(function (a) { return a.severity === 'atencao'; });
  }

  function hasChanges(p) {
    return !!(p.git && p.git.changes.modified + p.git.changes.untracked > 0);
  }

  function isIdle(p) {
    return (p.alerts || []).some(function (a) { return a.code === 'parado'; });
  }

  var FILTERS = [
    { key: 'todos', label: 'Todos', fn: function () { return true; } },
    { key: 'builderdev', label: 'BuilderDev', fn: function (p) { return p.kind === 'builderdev'; } },
    { key: 'atencao', label: 'Atenção', fn: hasAttention },
    { key: 'mudancas', label: 'Com mudanças', fn: hasChanges },
    { key: 'parados', label: 'Parados', fn: isIdle },
  ];

  function renderHome() {
    document.title = 'BuilderDev — Bancada de Decisão e Planejamento';
    var shell = document.getElementById('app');
    var projects = appState.projects;
    var awaiting = data.deriveAwaitingQueue(projects);
    var nextAll = data.deriveNextQueue(projects, appState.now);

    // 1. Cockpit de Decisão (Aguardando validação + Próximo passo)
    var awaitingPane = h('section', { class: 'pane pane--decision', 'aria-labelledby': 'awaiting-heading' });
    awaitingPane.appendChild(
      h(
        'header',
        { class: 'pane__head' },
        h(
          'div',
          { class: 'pane__title-wrap' },
          h('h2', { class: 'pane__title', id: 'awaiting-heading', text: 'Aguardando sua decisão' }),
          h('span', { class: 'count-pill' + (awaiting.length ? ' count-pill--review' : ''), text: String(awaiting.length) }),
        ),
        h('span', { class: 'pane__sub', text: 'revisão humana acoplada à evidência' }),
      ),
    );

    if (!awaiting.length) {
      awaitingPane.appendChild(
        h('p', { class: 'pane__empty' }, icons.icon('check', 14), h('span', { text: 'Nenhuma entrega aguardando validação — o caminho está livre.' })),
      );
    } else {
      var awList = h('ul', { class: 'pane__list' });
      for (var a = 0; a < awaiting.length; a++) {
        (function (item) {
          var href = routeHash({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
          var checksTxt = item.humanChecks ? plural(item.humanChecks, 'item para conferir', 'itens para conferir') : 'conferência rápida';
          var metaNodes = [
            h('span', { text: 'entregue ' + data.ago(item.deliveredAt, appState.now) }),
            h('span', { text: '·' }),
            h('span', { text: checksTxt }),
          ];
          if (item.missingAudits && item.missingAudits.length) {
            metaNodes.push(h('span', { class: 'chip chip--warn', text: 'sem auditoria: ' + item.missingAudits.join(', ') }));
          }
          if (item.outOfScopeCount) {
            metaNodes.push(h('span', { class: 'chip', text: item.outOfScopeCount + ' fora de files' }));
          }
          awList.appendChild(
            h(
              'li',
              { class: 'pane__item' },
              h(
                'div',
                { class: 'queue-row' },
                h(
                  'div',
                  { class: 'queue-row__main' },
                  h(
                    'div',
                    { class: 'queue-row__top' },
                    h('span', { class: 'queue-row__proj', text: item.project }),
                    h('span', { class: 'queue-row__ref', text: item.plan + '/' + item.phase }),
                    h('span', { class: 'queue-row__title', text: item.title }),
                  ),
                  h('div', { class: 'queue-row__meta' }, metaNodes),
                ),
                h(
                  'a',
                  { class: 'btn btn--sm queue-row__action', href: href },
                  h('span', { text: 'Revisar' }),
                  icons.icon('arrowRight', 12),
                ),
              ),
            ),
          );
        })(awaiting[a]);
      }
      awaitingPane.appendChild(awList);
    }

    var nextPane = h('section', { class: 'pane', 'aria-labelledby': 'next-heading' });
    nextPane.appendChild(
      h(
        'header',
        { class: 'pane__head' },
        h(
          'div',
          { class: 'pane__title-wrap' },
          h('h2', { class: 'pane__title', id: 'next-heading', text: 'Próximo passo' }),
          h('span', { class: 'count-pill', text: String(nextAll.length) }),
        ),
        h('span', { class: 'pane__sub', text: 'por prazo, prioridade e ritmo' }),
      ),
    );

    if (!nextAll.length) {
      nextPane.appendChild(h('p', { class: 'pane__empty', text: 'Nenhuma fase liberada no momento.' }));
    } else {
      var visibleNext = uiState.showAllNext ? nextAll : nextAll.slice(0, 5);
      var nxList = h('ul', { class: 'pane__list' });
      for (var n = 0; n < visibleNext.length; n++) {
        (function (item) {
          var href = routeHash({ view: 'plan', name: item.project, plan: item.plan, phase: item.phase });
          var tags = [];
          if (item.active) tags.push(h('span', { class: 'chip chip--active', text: 'ativa' }));
          if (item.priority) tags.push(h('span', { class: 'chip' + (item.priority === 'alta' ? ' chip--prio-alta' : ''), text: item.priority === 'media' ? 'média' : item.priority }));
          if (item.deadline === 'atrasado') {
            tags.push(h('span', { class: 'chip chip--danger', text: 'atrasado' }));
          } else if (item.deadline === 'em-risco') {
            tags.push(h('span', { class: 'chip chip--warn', text: 'em risco' }));
          } else if (item.target) {
            tags.push(h('span', { class: 'chip', text: data.targetInText(item.target, appState.now) }));
          }

          nxList.appendChild(
            h(
              'li',
              { class: 'pane__item' },
              h(
                'a',
                { class: 'next-link', href: href },
                h(
                  'div',
                  { class: 'next-link__left' },
                  h('span', { class: 'next-link__dot' + (item.active ? ' next-link__dot--active' : '') }, icons.icon(item.active ? 'play' : 'circle', 12)),
                  h(
                    'div',
                    { class: 'next-link__text' },
                    h('span', { class: 'queue-row__proj', text: item.project }),
                    h('span', { class: 'queue-row__ref', text: item.plan + '/' + item.phase }),
                    h('span', { class: 'queue-row__title', text: item.title }),
                  ),
                ),
                h('div', { class: 'next-link__tags' }, tags),
              ),
            ),
          );
        })(visibleNext[n]);
      }
      nextPane.appendChild(nxList);
      if (nextAll.length > 5) {
        var moreBtn = h('button', {
          type: 'button',
          class: 'link-inline',
          text: uiState.showAllNext ? 'Mostrar menos' : 'Mostrar mais (+' + (nextAll.length - 5) + ')',
        });
        moreBtn.addEventListener('click', function () {
          uiState.showAllNext = !uiState.showAllNext;
          renderHome();
        });
        nextPane.appendChild(h('div', { class: 'pane__foot' }, moreBtn));
      }
    }

    var cockpit = h('section', { class: 'cockpit', 'aria-label': 'Painel de decisão imediata' }, awaitingPane, nextPane);

    // 2. Barra de Comando (sem KPI cards duplicados!)
    var segWrap = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Filtrar carteira' });
    for (var f = 0; f < FILTERS.length; f++) {
      (function (flt) {
        var count = projects.filter(flt.fn).length;
        var btn = h(
          'button',
          {
            type: 'button',
            class: 'seg-btn',
            'aria-pressed': String(uiState.filter === flt.key),
          },
          h('span', { text: flt.label }),
          h('span', { class: 'seg-btn__n', text: String(count) }),
        );
        btn.addEventListener('click', function () {
          uiState.filter = flt.key;
          uiState.openAlertProject = null;
          renderHome();
        });
        segWrap.appendChild(btn);
      })(FILTERS[f]);
    }

    var searchInput = h('input', {
      id: 'proto-search',
      class: 'search-box__input',
      type: 'search',
      placeholder: 'Buscar projeto ou plano…',
      value: uiState.query,
      autocomplete: 'off',
    });
    searchInput.addEventListener('input', function (e) {
      uiState.query = e.target.value;
      renderPortfolioOnly();
    });

    var searchBox = h(
      'label',
      { class: 'search-box' },
      h('span', { class: 'sr-only', text: 'Buscar projeto ou plano' }),
      h('span', { class: 'search-box__icon' }, icons.icon('search', 14)),
      searchInput,
      h('kbd', { class: 'search-box__kbd', text: '/' }),
    );

    var commandBar = h('div', { class: 'command-bar' }, segWrap, searchBox);
    var portfolioSlot = h('div', { id: 'portfolio-slot', style: 'display:flex;flex-direction:column;gap:24px;' });

    shell.replaceChildren(cockpit, commandBar, portfolioSlot);
    renderPortfolioOnly();
  }

  function matchesProject(p, activeFn, term) {
    if (!activeFn(p)) return false;
    if (!term) return true;
    if (fold(p.name).indexOf(term) !== -1) return true;
    if (p.builderdev && p.builderdev.plans) {
      return p.builderdev.plans.some(function (pl) {
        return fold(pl.id).indexOf(term) !== -1 || fold(pl.title).indexOf(term) !== -1;
      });
    }
    return false;
  }

  function renderPortfolioOnly() {
    var slot = document.getElementById('portfolio-slot');
    if (!slot) return;
    var activeFilter = FILTERS.find(function (f) { return f.key === uiState.filter; }) || FILTERS[0];
    var term = fold(uiState.query.trim());

    var filtered = appState.projects.filter(function (p) {
      return matchesProject(p, activeFilter.fn, term);
    });

    var bdProjects = filtered.filter(function (p) { return p.kind === 'builderdev'; });
    var gitProjects = filtered.filter(function (p) { return p.kind === 'git'; });
    var nonGitProjects = filtered.filter(function (p) { return p.kind === 'sem-git'; });

    var children = [];

    if (!filtered.length) {
      children.push(
        h('div', { class: 'empty-box', text: 'Nenhum projeto encontrado para “' + uiState.query.trim() + '” neste filtro.' }),
      );
      slot.replaceChildren.apply(slot, children);
      return;
    }

    // Grupo 1: Projetos com BuilderDev
    if (bdProjects.length) {
      var bdMatrix = h('div', { class: 'matrix' });
      bdMatrix.appendChild(
        h(
          'div',
          { class: 'matrix__head', 'aria-hidden': 'true' },
          h('span', { text: 'Projeto' }),
          h('span', { text: 'Plano e fases' }),
          h('span', { text: 'Meta e ritmo' }),
          h('span', { text: 'Saúde' }),
        ),
      );

      for (var i = 0; i < bdProjects.length; i++) {
        bdMatrix.appendChild(renderBuilderdevRow(bdProjects[i]));
      }

      children.push(
        h(
          'section',
          { class: 'matrix-section', 'aria-labelledby': 'sec-bd' },
          h(
            'div',
            { class: 'section-bar' },
            h('h2', { class: 'section-bar__title', id: 'sec-bd', text: 'Projetos BuilderDev' }),
            h('span', { class: 'section-bar__meta num', text: plural(bdProjects.length, 'projeto', 'projetos') }),
          ),
          bdMatrix,
        ),
      );
    }

    // Grupo 2: Repositórios só Git
    if (gitProjects.length) {
      var gitBox = h('div', { class: 'matrix' });
      gitBox.appendChild(
        h(
          'div',
          { class: 'git-table__head', 'aria-hidden': 'true' },
          h('span', { text: 'Repositório' }),
          h('span', { text: 'Branch e último commit' }),
          h('span', { text: 'Working tree' }),
          h('span', { text: 'Saúde e adoção' }),
        ),
      );
      for (var g = 0; g < gitProjects.length; g++) {
        gitBox.appendChild(renderGitRow(gitProjects[g]));
      }
      children.push(
        h(
          'section',
          { class: 'matrix-section', 'aria-labelledby': 'sec-git' },
          h(
            'div',
            { class: 'section-bar' },
            h('h2', { class: 'section-bar__title', id: 'sec-git', text: 'Repositórios Git' }),
            h('span', { class: 'section-bar__meta', text: plural(gitProjects.length, 'repositório sem .dev/', 'repositórios sem .dev/') }),
          ),
          gitBox,
        ),
      );
    }

    // Grupo 3: Pastas sem git (recolhidas por padrão)
    if (nonGitProjects.length) {
      var open = uiState.nonGitOpen || uiState.filter === 'parados' || !!term;
      var disc = h('div', { class: 'nongit-disclosure' });
      var namesPreview = nonGitProjects.map(function (p) { return p.name; }).join(', ');
      var trigger = h(
        'button',
        { type: 'button', class: 'nongit-disclosure__trigger', 'aria-expanded': String(open) },
        h(
          'span',
          { style: 'display:inline-flex;align-items:center;gap:8px;' },
          icons.icon('folder', 14),
          h('span', { text: plural(nonGitProjects.length, 'pasta sem git', 'pastas sem git') + ' — ' + namesPreview }),
        ),
        icons.icon(open ? 'chevronDown' : 'chevronRight', 14),
      );
      trigger.addEventListener('click', function () {
        uiState.nonGitOpen = !uiState.nonGitOpen;
        renderPortfolioOnly();
      });
      disc.appendChild(trigger);
      if (open) {
        var list = h('div', { class: 'nongit-disclosure__list' });
        for (var ng = 0; ng < nonGitProjects.length; ng++) {
          var folder = nonGitProjects[ng];
          list.appendChild(
            h(
              'span',
              { class: 'nongit-item' },
              icons.icon('folder', 12),
              h('strong', { text: folder.name }),
              h('span', { text: '· ' + data.ago(folder.lastActivity, appState.now) }),
            ),
          );
        }
        disc.appendChild(list);
      }
      children.push(disc);
    }

    slot.replaceChildren.apply(slot, children);
  }

  function renderBuilderdevRow(p) {
    var bd = p.builderdev;
    var current = bd.plans.find(function (pl) { return pl.id === bd.currentPlan; }) || bd.plans[0];
    var g = p.git;

    // Coluna 1: Projeto, branch, alterações reais (sem ruído "sem upstream" ou "0 commits")
    var wtParts = [];
    if (g.changes.modified) wtParts.push(g.changes.modified + ' mod');
    if (g.changes.untracked) wtParts.push(g.changes.untracked + ' novos');
    if (g.ahead) wtParts.push('↑' + g.ahead);
    if (g.behind) wtParts.push('↓' + g.behind);

    var colProject = h(
      'div',
      { class: 'matrix__cell' },
      h(
        'div',
        { class: 'proj-name-row' },
        h('a', { class: 'proj-name', href: routeHash({ view: 'project', name: p.name }), text: p.name }),
        p.alerts.some(function (a) { return a.code === 'aguardando-validacao'; })
          ? h('span', { class: 'chip chip--review', text: 'decisão' })
          : null,
      ),
      h(
        'div',
        { class: 'proj-branch' },
        icons.icon('gitBranch', 11),
        h('code', { text: g.branch }),
        h('span', { class: 'num', text: '· ' + data.ago(p.lastActivity, appState.now) }),
      ),
      wtParts.length ? h('div', { class: 'proj-wt', text: wtParts.join(' · ') }) : null,
    );

    // Coluna 2: Plano, Barra de Fases e Sublinha (ativa / nota / verify falho / próxima)
    var planSub = [];
    if (bd.active) {
      planSub.push(h('span', { class: 'plan-subline__active', text: 'ativa: ' + bd.active.phase + ' · ' + bd.active.title }));
    } else if (current) {
      var awaitingPh = current.phases.find(function (ph) { return ph.status === 'entregue'; });
      var nextPh = current.phases.find(function (ph) { return ph.status === 'pendente'; });
      if (awaitingPh) {
        planSub.push(h('span', { style: 'color:var(--review);font-weight:500;', text: 'aguarda validação: ' + awaitingPh.id + ' · ' + awaitingPh.title }));
      } else if (nextPh) {
        planSub.push(h('span', { text: 'próxima: ' + nextPh.id + ' · ' + nextPh.title }));
      } else if (current.done === current.total) {
        planSub.push(h('span', { style: 'color:var(--ok);', text: 'plano concluído' }));
      }
    }

    var verifyFailLine = null;
    if (bd.lastVerify && bd.lastVerify.result === 'falhou') {
      var dur = bd.lastVerify.durationMs ? ' (' + (bd.lastVerify.durationMs / 1000).toFixed(1).replace('.', ',') + 's)' : '';
      verifyFailLine = h(
        'div',
        { class: 'plan-subline plan-subline__verify-fail' },
        icons.icon('xCircle', 12),
        h('span', { text: 'verify falhou · ' + bd.lastVerify.command + dur }),
      );
    }

    var noteLine = null;
    if (bd.note && bd.note.headline) {
      noteLine = h(
        'div',
        { class: 'plan-subline' },
        h('span', { class: 'plan-subline__note', title: bd.note.headline }, icons.icon('note', 11), h('span', { text: bd.note.headline })),
      );
    }

    var colPlan = h(
      'div',
      { class: 'matrix__cell' },
      current
        ? h(
            'a',
            { class: 'plan-link', href: routeHash({ view: 'plan', name: p.name, plan: current.id }) },
            h('span', { class: 'plan-link__id', text: current.id }),
            h('span', { class: 'plan-link__title', text: '· ' + current.title }),
          )
        : h('span', { style: 'color:var(--ink-3)', text: 'sem plano ativo' }),
      current ? renderPhaseBar(current, false) : null,
      planSub.length ? h('div', { class: 'plan-subline' }, planSub) : null,
      verifyFailLine,
      noteLine,
    );

    // Coluna 3: Meta e Ritmo (sem esconder em title!)
    var metaNodes = [];
    if (current && current.priority) {
      metaNodes.push(h('span', { class: 'chip' + (current.priority === 'alta' ? ' chip--prio-alta' : ''), text: 'prio ' + (current.priority === 'media' ? 'média' : current.priority) }));
    }
    var dlChip = deadlineChip(current, true);
    if (dlChip) metaNodes.push(dlChip);
    if (current && current.forecast && (current.deadline === 'atrasado' || current.deadline === 'em-risco')) {
      metaNodes.push(h('span', { class: 'meta-col__pace', text: 'prev. ' + data.shortDate(data.localDay(new Date(current.forecast)), new Date(appState.now)) }));
    }
    metaNodes.push(
      h('span', {
        class: 'meta-col__pace',
        text: bd.pace !== null ? 'ritmo ' + data.formatPace(bd.pace) : 'sem histórico de ritmo',
      }),
    );
    var colMeta = h('div', { class: 'meta-col' }, metaNodes);

    // Coluna 4: Saúde (Alertas agrupados, máximo 2 chips + popover +N)
    var groups = data.groupAlerts(p.alerts);
    var colHealth = h('div', { class: 'health-col' });
    if (!groups.length) {
      colHealth.appendChild(h('span', { class: 'health-ok' }, icons.icon('check', 13), h('span', { text: 'Em dia' })));
    } else {
      var shown = groups.slice(0, 2);
      for (var s = 0; s < shown.length; s++) {
        var grp = shown[s];
        var cls = 'chip';
        var ico = 'clock';
        if (grp.items.some(function (it) { return it.code === 'verify-falhou' || it.code === 'plano-atrasado'; })) {
          cls += ' chip--danger';
          ico = 'xCircle';
        } else if (grp.items.some(function (it) { return it.code === 'aguardando-validacao'; })) {
          cls += ' chip--review';
          ico = 'review';
        } else if (grp.severity === 'atencao') {
          cls += ' chip--warn';
          ico = 'alert';
        }
        colHealth.appendChild(h('span', { class: cls }, icons.icon(ico, 11), h('span', { text: grp.label })));
      }

      if (groups.length > 2 || groups.some(function (gItem) { return gItem.items.length > 1; })) {
        var extraCount = Math.max(0, groups.length - 2);
        var btnText = extraCount > 0 ? '+' + extraCount : 'detalhes';
        var moreBtn = h('button', {
          type: 'button',
          class: 'alert-more-btn',
          'aria-expanded': String(uiState.openAlertProject === p.name),
          text: btnText,
        });
        moreBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          uiState.openAlertProject = uiState.openAlertProject === p.name ? null : p.name;
          renderPortfolioOnly();
        });
        colHealth.appendChild(moreBtn);
      }

      if (uiState.openAlertProject === p.name) {
        colHealth.appendChild(renderAlertsPopover(p.name, groups));
      }
    }

    var row = h('div', { class: 'matrix__row', 'data-project': p.name }, colProject, colPlan, colMeta, colHealth);
    row.addEventListener('click', function (e) {
      if (e.target.closest('a, button, .alerts-popover') || (window.getSelection && window.getSelection().toString())) return;
      navigate(routeHash({ view: 'project', name: p.name }));
    });
    return row;
  }

  function renderAlertsPopover(projectName, groups) {
    var list = h('ul', { class: 'alerts-popover__list' });
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      for (var j = 0; j < g.items.length; j++) {
        var item = g.items[j];
        var isWarn = item.severity === 'atencao';
        list.appendChild(
          h(
            'li',
            { class: 'alerts-popover__item' + (isWarn ? ' alerts-popover__item--atencao' : '') },
            icons.icon(isWarn ? 'alert' : 'circle', 12),
            h('span', { text: item.message }),
          ),
        );
      }
    }
    var closeBtn = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', text: 'Fechar' });
    closeBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      uiState.openAlertProject = null;
      renderPortfolioOnly();
    });
    return h(
      'div',
      { class: 'alerts-popover', role: 'dialog', 'aria-label': 'Alertas de ' + projectName },
      h('div', { class: 'alerts-popover__head' }, h('span', { text: projectName + ' · sinais agrupados' }), closeBtn),
      list,
    );
  }

  function renderGitRow(p) {
    var g = p.git;
    var wtParts = [];
    if (g.changes.modified) wtParts.push(g.changes.modified + ' mod');
    if (g.changes.untracked) wtParts.push(g.changes.untracked + ' novos');
    if (g.ahead) wtParts.push('↑' + g.ahead);
    if (g.behind) wtParts.push('↓' + g.behind);

    var groups = data.groupAlerts(p.alerts);
    var healthNode = groups.length
      ? h('span', { class: 'chip' + (groups[0].severity === 'atencao' ? ' chip--warn' : ''), text: groups[0].label })
      : h('span', { class: 'health-ok', text: 'Limpo' });

    return h(
      'div',
      { class: 'git-table__row' },
      h(
        'div',
        { class: 'matrix__cell' },
        h('strong', { style: 'font-size:var(--text-sm);font-weight:600;', text: p.name }),
        h('span', { class: 'proj-wt', text: data.ago(p.lastActivity, appState.now) }),
      ),
      h(
        'div',
        { class: 'matrix__cell' },
        h('div', { class: 'proj-branch' }, icons.icon('gitBranch', 11), h('code', { text: g.branch })),
        h('span', { class: 'git-table__commit', text: g.lastCommit ? '“' + g.lastCommit.subject + '”' : 'sem commits' }),
      ),
      h('div', { class: 'matrix__cell' }, h('span', { class: 'proj-wt', text: wtParts.length ? wtParts.join(' · ') : 'working tree limpo' })),
      h(
        'div',
        { class: 'matrix__cell', style: 'align-items:flex-start;' },
        healthNode,
        h('span', { class: 'git-table__setup', text: '/builderdev:setup' }),
      ),
    );
  }

  /* ==========================================================================
   * Tela 2: Página do Projeto (#/p/<nome>)
   * ========================================================================== */
  function renderProject(name) {
    var shell = document.getElementById('app');
    var p = appState.projects.find(function (pr) { return pr.name === name; });
    if (!p || p.kind !== 'builderdev') {
      document.title = name + ' · BuilderDev';
      shell.replaceChildren(
        h('div', { class: 'empty-box' }, h('p', { text: 'Projeto “' + name + '” não encontrado ou sem .dev/.' }), h('a', { class: 'btn', href: '#/', style: 'margin-top:12px;', text: 'Voltar ao painel' })),
      );
      return;
    }

    document.title = p.name + ' · BuilderDev';
    var bd = p.builderdev;
    var g = p.git;

    var wt = [];
    if (g.changes.modified) wt.push(g.changes.modified + ' mod');
    if (g.changes.untracked) wt.push(g.changes.untracked + ' novos');
    if (g.commitsLast7Days) wt.push(plural(g.commitsLast7Days, 'commit', 'commits') + ' em 7d');
    if (bd.pace !== null) wt.push('ritmo ' + data.formatPace(bd.pace));

    var awaiting = bd.plans.reduce(function (acc, pl) {
      var f = pl.phases.find(function (ph) { return ph.status === 'entregue'; });
      return f ? { plan: pl.id, phase: f.id } : acc;
    }, null);

    var groups = data.groupAlerts(p.alerts);
    var alertChips = groups.map(function (gr) {
      var cls = 'chip';
      if (gr.items.some(function (it) { return it.code === 'plano-atrasado' || it.code === 'verify-falhou'; })) cls += ' chip--danger';
      else if (gr.items.some(function (it) { return it.code === 'aguardando-validacao'; })) cls += ' chip--review';
      else if (gr.severity === 'atencao') cls += ' chip--warn';
      return h('span', { class: cls, text: gr.label });
    });

    var head = h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        { class: 'page-head__top' },
        h('h1', { class: 'page-title', text: p.name }),
        awaiting
          ? h(
              'a',
              { class: 'btn btn--primary', href: routeHash({ view: 'plan', name: p.name, plan: awaiting.plan, phase: awaiting.phase }) },
              h('span', { text: 'Revisar ' + awaiting.plan + '/' + awaiting.phase }),
              icons.icon('arrowRight', 13),
            )
          : null,
      ),
      h(
        'div',
        { class: 'page-sub' },
        icons.icon('gitBranch', 12),
        h('code', { text: g.branch }),
        g.lastCommit ? h('span', { text: '· “' + g.lastCommit.subject + '”' }) : null,
        h('span', { text: '· ' + data.ago(p.lastActivity, appState.now) }),
        wt.length ? h('span', { class: 'num', text: '· ' + wt.join(' · ') }) : null,
      ),
      alertChips.length ? h('div', { class: 'alert-strip' }, alertChips) : null,
    );

    var activePlans = bd.plans.filter(function (pl) { return pl.done < pl.total; });
    var donePlans = bd.plans.filter(function (pl) { return pl.done === pl.total; });

    function planListSection(title, list) {
      var ul = h('ul', { class: 'plan-list' });
      for (var i = 0; i < list.length; i++) {
        (function (pl) {
          var href = routeHash({ view: 'plan', name: p.name, plan: pl.id });
          var activePh = pl.phases.find(function (ph) { return ph.status === 'ativa'; });
          var awaitingPh = pl.phases.find(function (ph) { return ph.status === 'entregue'; });
          var nextPh = pl.phases.find(function (ph) { return ph.status === 'pendente'; });

          var statusBadge;
          if (activePh) statusBadge = statusChip('ativa', 'ativa: ' + activePh.id);
          else if (awaitingPh) statusBadge = statusChip('entregue', 'validar ' + awaitingPh.id);
          else if (pl.done === pl.total) statusBadge = statusChip('concluida', 'concluído');
          else if (nextPh) statusBadge = h('span', { class: 'chip', text: 'próxima: ' + nextPh.id });

          ul.appendChild(
            h(
              'li',
              { class: 'plan-item' },
              h(
                'div',
                { style: 'min-width:0;' },
                h('a', { class: 'plan-item__title', href: href, text: pl.title }),
                h(
                  'div',
                  { class: 'plan-item__meta' },
                  h('span', { class: 'chip chip--mono', text: pl.type || 'feature' }),
                  h('span', { class: 'mono', text: pl.id }),
                  pl.created ? h('span', { text: '· criado em ' + data.formatDateBR(pl.created) }) : null,
                  pl.priority ? h('span', { class: 'chip' + (pl.priority === 'alta' ? ' chip--prio-alta' : ''), text: pl.priority === 'media' ? 'média' : pl.priority }) : null,
                  deadlineChip(pl, true),
                  pl.lintErrors ? h('span', { class: 'chip chip--warn', text: plural(pl.lintErrors, 'erro no lint', 'erros no lint') }) : null,
                ),
              ),
              renderPhaseBar(pl, true),
              h('div', { style: 'display:flex;align-items:center;gap:8px;' }, statusBadge, h('a', { class: 'btn btn--sm', href: href, text: 'Abrir' })),
            ),
          );
        })(list[i]);
      }
      return h(
        'section',
        { class: 'matrix-section' },
        h('div', { class: 'section-bar' }, h('h2', { class: 'section-bar__title', text: title }), h('span', { class: 'section-bar__meta num', text: String(list.length) })),
        ul,
      );
    }

    var blocks = [head];
    if (activePlans.length) blocks.push(planListSection('Planos em andamento', activePlans));
    if (donePlans.length) blocks.push(planListSection('Planos concluídos', donePlans));

    shell.replaceChildren.apply(shell, blocks);
  }

  /* ==========================================================================
   * Tela 3: Workspace do Plano & Decisão (#/p/<nome>/<plano>[/<fase>])
   * ========================================================================== */
  function defaultPhaseId(plan) {
    var ph =
      plan.phases.find(function (x) { return x.status === 'entregue'; }) ||
      plan.phases.find(function (x) { return x.status === 'ativa'; }) ||
      plan.phases.find(function (x) { return x.status !== 'concluida'; }) ||
      plan.phases[plan.phases.length - 1];
    return ph ? ph.id : null;
  }

  function renderPlan(name, planId, requestedPhase) {
    var shell = document.getElementById('app');
    var proj = appState.projects.find(function (pr) { return pr.name === name; });
    var plan = proj && proj.builderdev && proj.builderdev.plans.find(function (pl) { return pl.id === planId; });
    if (!proj || !plan) {
      document.title = 'Plano não encontrado · BuilderDev';
      shell.replaceChildren(h('div', { class: 'empty-box' }, h('p', { text: 'Plano não encontrado.' }), h('a', { class: 'btn', href: '#/', text: 'Voltar' })));
      return;
    }

    var selectedId = plan.phases.some(function (ph) { return ph.id === requestedPhase; }) ? requestedPhase : defaultPhaseId(plan);
    document.title = plan.id + ' · ' + proj.name + ' · BuilderDev';

    // Cabeçalho com Meta Editável inline
    var metaEditing = false;
    var metaSlot = h('div');

    function renderMetaBar() {
      var dl = deadlineChip(plan, false);
      var forecastText =
        plan.forecast && plan.deadline !== 'concluido'
          ? 'previsão ' + data.shortDate(data.localDay(new Date(plan.forecast)), new Date(appState.now))
          : proj.builderdev.pace === null
            ? 'sem ritmo histórico'
            : null;

      var editBtn = h('button', { type: 'button', class: 'link-inline' }, icons.icon('edit', 12), h('span', { text: 'Editar meta' }));
      editBtn.addEventListener('click', function () {
        metaEditing = true;
        renderMetaForm();
      });

      var items = [
        plan.priority ? h('span', { class: 'chip' + (plan.priority === 'alta' ? ' chip--prio-alta' : ''), text: 'prioridade ' + (plan.priority === 'media' ? 'média' : plan.priority) }) : h('span', { text: 'sem prioridade' }),
        dl || h('span', { text: plan.target ? 'meta ' + data.shortDate(plan.target, new Date(appState.now)) : 'sem meta' }),
        forecastText ? h('span', { class: 'num', text: forecastText }) : null,
        proj.builderdev.pace !== null ? h('span', { class: 'num', text: 'ritmo ' + data.formatPace(proj.builderdev.pace) }) : null,
        plan.targetChanges > 1 ? h('span', { class: 'chip chip--warn', text: 'meta adiada ' + plural(plan.targetChanges - 1, 'vez', 'vezes') }) : null,
        editBtn,
      ];

      var dirtyBar = null;
      if (plan.metaDirty) {
        var commitBtn = h('button', { type: 'button', class: 'btn btn--sm', text: 'Commitar meta' });
        commitBtn.addEventListener('click', function () {
          plan.metaDirty = false;
          appState.mutated = true;
          showToast('Commit “docs: meta do plano ' + plan.id + '” simulado.');
          renderTopbar(parseRoute());
          renderMetaBar();
        });
        dirtyBar = h(
          'div',
          { class: 'meta-toolbar', style: 'margin-top:4px;color:var(--warn);' },
          h('span', { style: 'display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;' }, icons.icon('gitCommit', 13), 'Alteração sem commit em ', h('code', { text: plan.path })),
          commitBtn,
        );
      }

      setChildren(metaSlot, h('div', { class: 'meta-toolbar' }, items), dirtyBar);
    }

    function renderMetaForm() {
      var prioSelect = h(
        'select',
        { class: 'meta-field__input', id: 'edit-prio' },
        h('option', { value: '', text: 'sem prioridade' }),
        h('option', { value: 'alta', text: 'alta' }),
        h('option', { value: 'media', text: 'média' }),
        h('option', { value: 'baixa', text: 'baixa' }),
      );
      prioSelect.value = plan.priority || '';

      var targetInput = h('input', { class: 'meta-field__input', id: 'edit-target', type: 'date', value: plan.target || '' });
      var preview = h('div', { class: 'meta-form__preview' });

      function updatePreview() {
        var goal = targetInput.value || null;
        var st = data.computeDeadline({ target: goal, phases: plan.phases }, plan.forecast, appState.now);
        preview.textContent = 'Prévia: ' + (prioSelect.value ? 'prioridade ' + prioSelect.value : 'sem prioridade') + ' · ' + (goal ? 'meta ' + data.shortDate(goal, new Date(appState.now)) + ' (' + data.deadlineLabel(st) + ')' : 'sem meta');
      }
      prioSelect.addEventListener('change', updatePreview);
      targetInput.addEventListener('input', updatePreview);
      updatePreview();

      var saveBtn = h('button', { type: 'submit', class: 'btn btn--primary btn--sm', text: 'Salvar meta' });
      var cancelBtn = h('button', { type: 'button', class: 'btn btn--sm', text: 'Cancelar' });
      cancelBtn.addEventListener('click', function () {
        metaEditing = false;
        renderMetaBar();
      });

      var form = h(
        'form',
        { class: 'meta-form' },
        h('label', { class: 'meta-field', for: 'edit-prio' }, h('span', { class: 'meta-field__label', text: 'Prioridade' }), prioSelect),
        h('label', { class: 'meta-field', for: 'edit-target' }, h('span', { class: 'meta-field__label', text: 'Meta de entrega' }), targetInput),
        h('div', { style: 'display:flex;gap:8px;' }, saveBtn, cancelBtn),
        preview,
      );

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var oldTarget = plan.target;
        plan.priority = prioSelect.value || null;
        plan.target = targetInput.value || null;
        if (plan.target && plan.target !== oldTarget) plan.targetChanges = (plan.targetChanges || 0) + 1;
        plan.metaDirty = true;
        appState.mutated = true;
        data.recomputeProjectDerived(proj, appState.now);
        metaEditing = false;
        showToast('Meta do plano atualizada no frontmatter.');
        renderTopbar(parseRoute());
        renderMetaBar();
      });

      metaSlot.replaceChildren(form);
      prioSelect.focus();
    }

    if (metaEditing) renderMetaForm();
    else renderMetaBar();

    var header = h(
      'header',
      { class: 'plan-ws-head' },
      h(
        'div',
        { class: 'plan-ws-head__eyebrow' },
        h('span', { class: 'chip chip--mono', text: plan.type || 'feature' }),
        h('code', { text: plan.id }),
        plan.branch ? h('span', { text: plan.branch }) : null,
        plan.created ? h('span', { text: 'criado em ' + data.formatDateBR(plan.created) }) : null,
        h('span', { class: 'num', text: plan.done + '/' + plan.total + ' concluídas' }),
        plan.awaiting ? h('span', { class: 'chip chip--review', text: plan.awaiting + ' aguardando validação' }) : null,
      ),
      h('h1', { class: 'page-title', text: plan.title }),
      metaSlot,
    );

    // Gavetas colapsáveis compactas (Contexto/Escopo + Ficou para depois)
    var drawersWrap = h('div', { class: 'drawers' });
    var drawerBar = h('div', { class: 'drawer-bar' });
    var drawerContent = h('div');

    var hasContext = !!(plan.context || plan.outOfScope || plan.constraints);
    if (hasContext) {
      var scopeBtn = h(
        'button',
        { type: 'button', class: 'drawer-btn', 'aria-expanded': String(uiState.scopeDrawerOpen) },
        icons.icon(uiState.scopeDrawerOpen ? 'chevronDown' : 'chevronRight', 13),
        h('span', { text: 'Contexto, fora do escopo e restrições' }),
      );
      scopeBtn.addEventListener('click', function () {
        uiState.scopeDrawerOpen = !uiState.scopeDrawerOpen;
        if (uiState.scopeDrawerOpen) uiState.laterDrawerOpen = false;
        renderPlan(name, planId, selectedId);
      });
      drawerBar.appendChild(scopeBtn);
    }

    if (plan.later && plan.later.length) {
      var laterBtn = h(
        'button',
        { type: 'button', class: 'drawer-btn', 'aria-expanded': String(uiState.laterDrawerOpen) },
        icons.icon(uiState.laterDrawerOpen ? 'chevronDown' : 'chevronRight', 13),
        h('span', { text: 'Ficou para depois' }),
        h('span', { class: 'count-pill', text: String(plan.later.length) }),
      );
      laterBtn.addEventListener('click', function () {
        uiState.laterDrawerOpen = !uiState.laterDrawerOpen;
        if (uiState.laterDrawerOpen) uiState.scopeDrawerOpen = false;
        renderPlan(name, planId, selectedId);
      });
      drawerBar.appendChild(laterBtn);
    }

    if (uiState.scopeDrawerOpen && hasContext) {
      drawerContent.appendChild(
        h(
          'div',
          { class: 'drawer-panel' },
          h(
            'div',
            { class: 'drawer-grid' },
            plan.context
              ? h('div', { class: 'drawer-block prose-measure' }, h('h3', { text: 'Contexto' }), mdBox(plan.context))
              : null,
            h(
              'div',
              { class: 'drawer-block', style: 'display:flex;flex-direction:column;gap:16px;' },
              plan.outOfScope ? h('div', {}, h('h3', { text: 'Fora do escopo' }), mdBox(plan.outOfScope)) : null,
              plan.constraints ? h('div', {}, h('h3', { text: 'Restrições herdadas' }), mdBox(plan.constraints)) : null,
            ),
          ),
        ),
      );
    } else if (uiState.laterDrawerOpen && plan.later && plan.later.length) {
      var lList = h('ul', { class: 'later-list' });
      for (var l = 0; l < plan.later.length; l++) {
        (function (item) {
          var a = h('a', { class: 'link-inline mono', href: routeHash({ view: 'plan', name: proj.name, plan: plan.id, phase: item.phase }), text: item.phase });
          a.addEventListener('click', function (e) {
            e.preventDefault();
            selectPhase(item.phase);
          });
          lList.appendChild(h('li', {}, a, h('span', { text: item.text })));
        })(plan.later[l]);
      }
      drawerContent.appendChild(h('div', { class: 'drawer-panel' }, lList));
    }

    if (drawerBar.childNodes.length) {
      drawersWrap.appendChild(drawerBar);
      if (drawerContent.childNodes.length) drawersWrap.appendChild(drawerContent);
    }

    // Grafo de Fases em largura total + Split Leitura x Decisão
    var phaseSlot = h('div', { class: 'phase-workspace', id: 'phase-workspace' });

    function selectPhase(phId) {
      selectedId = phId;
      graph.select(phId);
      var targetHash = routeHash({ view: 'plan', name: proj.name, plan: plan.id, phase: phId });
      if (location.hash !== targetHash) history.replaceState(null, '', targetHash);
      renderPhaseWorkspace(proj, plan, phId, phaseSlot);
    }

    var graph = graphMod.renderGraph(plan.phases, selectedId, selectPhase);

    var legend = h(
      'div',
      { class: 'legend', 'aria-hidden': 'true' },
      ['concluida', 'entregue', 'ativa', 'bloqueada', 'pendente'].map(function (st) {
        return h(
          'span',
          { class: 'legend__item' },
          h('span', { class: 'legend__swatch legend__swatch--' + st }),
          h('span', { text: graphMod.STATUS_LABEL[st] }),
        );
      }),
      h('span', { class: 'legend__item' }, h('span', { class: 'legend__dash' }), h('span', { text: 'dependência pendente' })),
    );

    var graphSection = h(
      'section',
      { class: 'graph-section', 'aria-label': 'Grafo de fases' },
      h(
        'div',
        { class: 'graph-section__head' },
        h('h2', { class: 'graph-section__title', text: 'Fluxo de fases (' + plan.phases.length + ')' }),
        legend,
      ),
      h('div', { class: 'graph-canvas' }, graph.el),
    );

    renderPhaseWorkspace(proj, plan, selectedId, phaseSlot);

    setChildren(shell, header, drawersWrap.childNodes.length ? drawersWrap : null, graphSection, phaseSlot);
  }

  function renderPhaseWorkspace(proj, plan, phaseId, container) {
    var phase = plan.phases.find(function (ph) { return ph.id === phaseId; });
    if (!phase) return;

    // --- Coluna Esquerda: Especificação & Leitura (≤ 68ch) ---
    var deps = phase.dependsOn && phase.dependsOn.length ? 'depende de ' + phase.dependsOn.join(', ') : 'sem dependências';
    var waiting = phase.status !== 'concluida' && phase.status !== 'entregue' && phase.blockedBy && phase.blockedBy.length
      ? ' · aguarda ' + phase.blockedBy.join(', ')
      : '';
    var took = (phase.status === 'concluida' || phase.status === 'entregue') && phase.durationDays !== null
      ? ' · levou ' + data.formatDuration(phase.durationDays)
      : '';

    var specHead = h(
      'header',
      { class: 'phase-spec__head' },
      h(
        'div',
        { class: 'phase-spec__meta' },
        statusChip(phase.status),
        h('span', { text: deps + waiting + took }),
        phase.gates && phase.gates.length
          ? phase.gates.map(function (gt) {
              return h('span', { class: 'chip chip--mono' }, icons.icon('shield', 11), h('span', { text: 'portão: ' + gt }));
            })
          : null,
      ),
      h('h2', { class: 'phase-spec__title' }, h('span', { class: 'mono', text: phase.id }), h('span', { text: ' · ' + phase.title })),
    );

    var specBody = h('div', { class: 'phase-spec__body' });
    specBody.appendChild(
      h(
        'section',
        { class: 'prose-measure' },
        h('h3', { class: 'spec-label', text: 'Objetivo' }),
        mdBox(phase.objective || '_Sem objetivo declarado._'),
      ),
    );

    var availableTabs = [
      { key: 'code', label: 'Código', content: phase.code },
      { key: 'interface', label: 'Interface', content: phase.interface },
      { key: 'tests', label: 'Testes', content: phase.tests },
      { key: 'visual', label: 'Validação visual', content: phase.visualValidation },
    ].filter(function (t) { return !!t.content; });

    if (availableTabs.length) {
      var activeTab = availableTabs.find(function (t) { return t.key === uiState.selectedTab; }) || availableTabs[0];
      uiState.selectedTab = activeTab.key;

      var tabList = h('div', { class: 'tabs__list', role: 'tablist', 'aria-label': 'Escopo da fase' });
      var panelsSlot = h('div');

      function activateTab(tabKey) {
        uiState.selectedTab = tabKey;
        var tabBtns = tabList.querySelectorAll('.tabs__tab');
        for (var i = 0; i < tabBtns.length; i++) {
          var on = tabBtns[i].getAttribute('data-tab') === tabKey;
          tabBtns[i].setAttribute('aria-selected', String(on));
          tabBtns[i].tabIndex = on ? 0 : -1;
        }
        var current = availableTabs.find(function (t) { return t.key === tabKey; });
        panelsSlot.replaceChildren(
          h('div', { class: 'prose-measure', role: 'tabpanel' }, mdBox(current.content)),
        );
      }

      for (var tIdx = 0; tIdx < availableTabs.length; tIdx++) {
        (function (tab, index) {
          var btn = h('button', {
            type: 'button',
            class: 'tabs__tab',
            role: 'tab',
            'data-tab': tab.key,
            'aria-selected': String(tab.key === activeTab.key),
            text: tab.label,
          });
          btn.addEventListener('click', function () { activateTab(tab.key); });
          btn.addEventListener('keydown', function (e) {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              var nextTab = availableTabs[(index + 1) % availableTabs.length];
              activateTab(nextTab.key);
              tabList.querySelector('[data-tab="' + nextTab.key + '"]').focus();
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              var prevTab = availableTabs[(index - 1 + availableTabs.length) % availableTabs.length];
              activateTab(prevTab.key);
              tabList.querySelector('[data-tab="' + prevTab.key + '"]').focus();
            }
          });
          tabList.appendChild(btn);
        })(availableTabs[tIdx], tIdx);
      }

      activateTab(activeTab.key);
      specBody.appendChild(h('section', {}, tabList, panelsSlot));
    }

    var specCol = h('div', { class: 'phase-spec' }, specHead, specBody);

    // --- Coluna Direita: Decisão Humana & Evidência Técnica ---
    var rail = h('aside', { class: 'phase-rail' });

    if (phase.status === 'entregue') {
      rail.appendChild(renderDecisionCard(proj, plan, phase));
    } else if (
      phase.status === 'ativa' &&
      proj.builderdev &&
      proj.builderdev.active &&
      proj.builderdev.active.plan === plan.id &&
      proj.builderdev.active.phase === phase.id &&
      proj.builderdev.note
    ) {
      rail.appendChild(
        h(
          'section',
          { class: 'evidence-card', style: 'border-top:2px solid var(--accent);' },
          h(
            'div',
            { class: 'evidence-block' },
            h(
              'h3',
              { class: 'evidence-block__title' },
              h('span', { style: 'display:inline-flex;align-items:center;gap:6px;color:var(--accent);' }, icons.icon('note', 13), h('span', { text: 'Nota de retomada da fase ativa' })),
              proj.builderdev.note.confidence ? h('span', { class: 'chip', text: 'conf. ' + proj.builderdev.note.confidence }) : null,
            ),
            h('p', { style: 'font-size:var(--text-xs);color:var(--ink);line-height:1.45;', text: proj.builderdev.note.headline }),
          ),
        ),
      );
    }

    var evCard = h('div', { class: 'evidence-card' });

    // Bloco 1: Verify
    var verifyNodes = [];
    if (phase.lastVerify) {
      var v = phase.lastVerify;
      var ok = v.result !== 'falhou';
      var durTxt = v.durationMs ? ' · ' + (v.durationMs / 1000).toFixed(1).replace('.', ',') + 's' : '';
      verifyNodes.push(
        h(
          'div',
          { style: 'display:flex;align-items:center;gap:6px;font-size:var(--text-xs);font-weight:500;color:' + (ok ? 'var(--ok)' : 'var(--danger)') },
          icons.icon(ok ? 'check' : 'xCircle', 13),
          h('span', { text: (ok ? 'aprovado ' : 'falhou ') + data.ago(v.at, appState.now) + durTxt }),
        ),
      );
      if (v.command) verifyNodes.push(h('code', { style: 'font-size:var(--text-2xs);color:var(--ink-2);', text: '$ ' + v.command }));
    } else {
      verifyNodes.push(h('span', { style: 'font-size:var(--text-xs);color:var(--ink-3);', text: 'Nenhum registro recente de verify nesta fase.' }));
    }
    if (phase.verify && phase.verify.length) {
      verifyNodes.push(h('ul', { class: 'cmd-list' }, phase.verify.map(function (c) { return h('li', { text: c }); })));
    }
    evCard.appendChild(
      h(
        'section',
        { class: 'evidence-block' },
        h('h3', { class: 'evidence-block__title' }, h('span', { style: 'display:inline-flex;align-items:center;gap:6px;' }, icons.icon('terminal', 13), h('span', { text: 'Verificação' }))),
        verifyNodes,
      ),
    );

    // Bloco 2: Files
    var filesList = phase.files || [];
    var filesShown = uiState.showAllFiles || filesList.length <= 8 ? filesList : filesList.slice(0, 8);
    var toggleFilesBtn = filesList.length > 8
      ? h('button', {
          type: 'button',
          class: 'link-inline',
          text: uiState.showAllFiles ? 'Recolher' : 'Mostrar todos (' + filesList.length + ')',
        })
      : null;
    if (toggleFilesBtn) {
      toggleFilesBtn.addEventListener('click', function () {
        uiState.showAllFiles = !uiState.showAllFiles;
        renderPhaseWorkspace(proj, plan, phaseId, container);
      });
    }

    evCard.appendChild(
      h(
        'section',
        { class: 'evidence-block' },
        h(
          'h3',
          { class: 'evidence-block__title' },
          h('span', { style: 'display:inline-flex;align-items:center;gap:6px;' }, icons.icon('file', 13), h('span', { text: 'Arquivos declarados (' + filesList.length + ')' })),
          toggleFilesBtn,
        ),
        filesShown.length ? h('ul', { class: 'mono-list' }, filesShown.map(function (f) { return h('li', { text: f }); })) : h('span', { style: 'font-size:var(--text-xs);color:var(--ink-3);', text: 'Nenhum arquivo declarado.' }),
      ),
    );

    // Bloco 3: Commits ou sugestão
    var commitNodes = [];
    if (phase.commits && phase.commits.length) {
      if (phase.status !== 'entregue' && phase.notes && Object.keys(phase.notes).length) {
        commitNodes.push(renderNotesDl(phase.notes));
      }
      commitNodes.push(
        h(
          'ul',
          { class: 'mono-list', style: 'gap:6px;' },
          phase.commits.map(function (c) {
            return h(
              'li',
              { class: 'commit-row' },
              h('span', { class: 'commit-row__hash', text: c.short }),
              h('span', { class: 'commit-row__msg', text: c.subject }),
              h('span', { class: 'commit-row__date', text: data.ago(c.date, appState.now) }),
            );
          }),
        ),
      );
      if (phase.approvals && phase.approvals.length) {
        commitNodes.push(
          h('span', { style: 'font-size:var(--text-2xs);color:var(--ok);margin-top:4px;', text: 'Aprovação registrada:' }),
          h(
            'ul',
            { class: 'mono-list' },
            phase.approvals.map(function (c) {
              return h('li', { class: 'commit-row' }, h('span', { class: 'commit-row__hash', text: c.short }), h('span', { class: 'commit-row__msg', text: c.subject }));
            }),
          ),
        );
      }
    } else {
      commitNodes.push(
        h('span', { style: 'font-size:var(--text-xs);color:var(--ink-3);', text: 'Mensagem sugerida para entrega:' }),
        h('pre', { class: 'md-code', style: 'margin:0;padding:8px 10px;border-radius:4px;background:var(--surface-subtle);font-size:var(--text-2xs);white-space:pre-wrap;' }, h('code', { text: (phase.commitMsg || 'feat: ...') + '\n\nPlan-Step: ' + plan.id + '/' + phase.id })),
      );
    }

    evCard.appendChild(
      h(
        'section',
        { class: 'evidence-block' },
        h('h3', { class: 'evidence-block__title' }, h('span', { style: 'display:inline-flex;align-items:center;gap:6px;' }, icons.icon('gitCommit', 13), h('span', { text: phase.commits && phase.commits.length ? 'Commits da fase' : 'Entrega prevista' }))),
        commitNodes,
      ),
    );

    rail.appendChild(evCard);
    container.replaceChildren(specCol, rail);
  }

  function renderNotesDl(notes) {
    var rows = [
      ['done', 'Feito', false],
      ['deviations', 'Desvios', false],
      ['pending', 'Pendente', true],
      ['validated', 'Validado', false],
      ['audit', 'Auditoria', false],
    ].filter(function (r) { return !!notes[r[0]]; });
    if (!rows.length) return null;
    var dl = h('dl', { class: 'notes-dl' });
    for (var i = 0; i < rows.length; i++) {
      dl.appendChild(h('dt', { class: rows[i][2] ? 'is-pending' : '', text: rows[i][1] }));
      dl.appendChild(h('dd', { text: notes[rows[i][0]] }));
    }
    return dl;
  }

  function renderDecisionCard(proj, plan, phase) {
    var card = h('section', { class: 'decision-card', 'aria-labelledby': 'decision-title' });
    card.appendChild(
      h(
        'div',
        { class: 'decision-card__head' },
        h('h3', { class: 'decision-card__title', id: 'decision-title' }, icons.icon('review', 15), h('span', { text: 'Decisão humana' })),
        h('span', { class: 'decision-card__when', text: 'entregue ' + data.ago(phase.deliveredAt, appState.now) }),
      ),
    );

    if (phase.missingAudits && phase.missingAudits.length) {
      card.appendChild(
        h(
          'div',
          { class: 'audit-warning' },
          icons.icon('alert', 14),
          h('span', { text: 'Portão sem resultado no commit de entrega: ' + phase.missingAudits.join(', ') + '.' }),
        ),
      );
    }

    if (phase.notes && Object.keys(phase.notes).length) {
      card.appendChild(renderNotesDl(phase.notes));
    }

    if (phase.outOfScope && phase.outOfScope.length) {
      card.appendChild(
        h(
          'div',
          { style: 'display:flex;flex-direction:column;gap:4px;' },
          h('span', { style: 'font-size:var(--text-xs);font-weight:600;color:var(--warn);', text: 'Fora de files (' + phase.outOfScope.length + ' arquivos)' }),
          h('ul', { class: 'mono-list' }, phase.outOfScope.map(function (f) { return h('li', { text: f }); })),
        ),
      );
    }

    // Extrai itens (humano) de visualValidation para conferência local
    var humanItems = (phase.visualValidation || '')
      .split('\n')
      .map(function (l) { return /^-\s*(?:\(humano\)\s*)?(.*)$/.exec(l); })
      .filter(function (m, idx, arr) { return m && /- \(humano\)/.test(arr[idx].input); })
      .map(function (m) { return md.plainInline(m[1]); });

    if (humanItems.length) {
      var cList = h('ul', { class: 'check-list' });
      for (var i = 0; i < humanItems.length; i++) {
        (function (txt, idx) {
          var key = proj.name + '/' + plan.id + '/' + phase.id + '/' + idx;
          var checked = !!uiState.localChecks[key];
          var cb = h('input', { type: 'checkbox' });
          cb.checked = checked;
          var lbl = h('label', { class: 'check-item' + (checked ? ' check-item--done' : '') }, cb, h('span', { text: txt }));
          cb.addEventListener('change', function () {
            uiState.localChecks[key] = cb.checked;
            lbl.classList.toggle('check-item--done', cb.checked);
          });
          cList.appendChild(h('li', {}, lbl));
        })(humanItems[i], i);
      }
      card.appendChild(
        h(
          'div',
          { style: 'display:flex;flex-direction:column;gap:6px;' },
          h('span', { style: 'font-size:var(--text-xs);font-weight:600;color:var(--ink);', text: 'Para você conferir (' + humanItems.length + ')' }),
          cList,
          h('span', { style: 'font-size:var(--text-2xs);color:var(--ink-3);', text: 'Conferência local de apoio — aprovação continua sendo gravada via commit no git.' }),
        ),
      );
    }

    var approveBtn = h('button', { type: 'button', class: 'btn btn--primary' }, icons.icon('check', 13), h('span', { text: 'Aprovar fase' }));
    var rejectBtn = h('button', { type: 'button', class: 'btn' }, h('span', { text: 'Devolver com motivo' }));
    var actionsBar = h('div', { class: 'decision-actions' }, approveBtn, rejectBtn);

    var motivoInput = h('textarea', { id: 'reject-motivo', placeholder: 'Descreva o ajuste esperado; a IA recebe este texto na retomada.' });
    var formError = h('p', { class: 'form-error', role: 'alert', hidden: true });
    var sendRejectBtn = h('button', { type: 'submit', class: 'btn btn--danger btn--sm', text: 'Devolver para a IA' });
    var cancelRejectBtn = h('button', { type: 'button', class: 'btn btn--sm', text: 'Cancelar' });
    var rejectForm = h(
      'form',
      { class: 'reject-form', hidden: true },
      h('label', { for: 'reject-motivo', style: 'font-size:var(--text-xs);font-weight:600;color:var(--ink);', text: 'Motivo da devolução' }),
      motivoInput,
      formError,
      h('div', { style: 'display:flex;gap:8px;' }, sendRejectBtn, cancelRejectBtn),
    );

    approveBtn.addEventListener('click', function () {
      phase.status = 'concluida';
      phase.approvals = phase.approvals || [];
      phase.approvals.unshift({
        hash: 'sim' + Math.random().toString(16).slice(2, 6),
        short: 'sim' + Math.random().toString(16).slice(2, 6),
        subject: 'chore: aprova ' + plan.id + '/' + phase.id,
        date: new Date(appState.now).toISOString(),
      });
      appState.mutated = true;
      data.recomputeProjectDerived(proj, appState.now);
      showToast('Plan-Approve registrado para ' + plan.id + '/' + phase.id + '.');
      renderTopbar(parseRoute());
      renderPlan(proj.name, plan.id, phase.id);
    });

    rejectBtn.addEventListener('click', function () {
      actionsBar.hidden = true;
      rejectForm.hidden = false;
      motivoInput.focus();
    });

    cancelRejectBtn.addEventListener('click', function () {
      rejectForm.hidden = true;
      actionsBar.hidden = false;
      formError.hidden = true;
    });

    rejectForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var reason = motivoInput.value.trim();
      if (!reason) {
        formError.textContent = 'Informe o motivo: a IA lê isto ao retomar a fase.';
        formError.hidden = false;
        motivoInput.focus();
        return;
      }
      phase.status = 'ativa';
      proj.builderdev.note = { headline: 'Devolvida: ' + reason, confidence: 'alta' };
      appState.mutated = true;
      data.recomputeProjectDerived(proj, appState.now);
      showToast('Fase ' + plan.id + '/' + phase.id + ' reativada com nota de retomada.');
      renderTopbar(parseRoute());
      renderPlan(proj.name, plan.id, phase.id);
    });

    card.appendChild(actionsBar);
    card.appendChild(rejectForm);
    return card;
  }

  /* ==========================================================================
   * Tela 4: Guia Vivo da Identidade Visual (#/design)
   * ========================================================================== */
  function renderDesignGuide() {
    document.title = 'Identidade Visual · BuilderDev';
    var shell = document.getElementById('app');

    var isDark = currentTheme() === 'dark';
    var tokens = isDark
      ? [
          { name: 'Obsidiana Neutra (--bg)', hex: '#111110', role: 'Fundo global da bancada' },
          { name: 'Grafite de Bancada (--surface)', hex: '#181816', role: 'Matriz, painéis e nós do grafo' },
          { name: 'Ardósia Neutra (--surface-subtle)', hex: '#20201D', role: 'Canvas do grafo, blocos de código e chips' },
          { name: 'Giz Técnico (--ink)', hex: '#F2F0EA', role: 'Texto primário e CTA sólido de decisão' },
          { name: 'Petróleo Técnico (--accent)', hex: '#33C2C6', role: 'Seleção, foco, links e fase ativa da IA' },
          { name: 'Ouro-Sinal (--review)', hex: '#F0B429', role: 'Exclusivo de entregas esperando decisão humana' },
          { name: 'Verde Técnico (--ok)', hex: '#3FC285', role: 'Concluída, no prazo e verify aprovado' },
          { name: 'Âmbar Queimado (--warn)', hex: '#EC9A3E', role: 'Em risco, lint e mudanças sem commit' },
          { name: 'Vermelho Tijolo (--danger)', hex: '#F06458', role: 'Atrasado, verify falhou e devolução' },
        ]
      : [
          { name: 'Papel Linho Técnico (--bg)', hex: '#F6F5F1', role: 'Fundo global da bancada' },
          { name: 'Folha Branca (--surface)', hex: '#FFFFFF', role: 'Matriz, painéis e nós do grafo' },
          { name: 'Pedra Suave (--surface-subtle)', hex: '#ECEAE3', role: 'Canvas do grafo, blocos de código e chips' },
          { name: 'Tinta Carvão (--ink)', hex: '#161614', role: 'Texto primário e CTA sólido de decisão' },
          { name: 'Petróleo Técnico (--accent)', hex: '#0D6E72', role: 'Seleção, foco, links e fase ativa da IA' },
          { name: 'Ouro-Sinal (--review)', hex: '#A45E08', role: 'Exclusivo de entregas esperando decisão humana' },
          { name: 'Verde Técnico (--ok)', hex: '#1B7A4E', role: 'Concluída, no prazo e verify aprovado' },
          { name: 'Âmbar Queimado (--warn)', hex: '#AD4E07', role: 'Em risco, lint e mudanças sem commit' },
          { name: 'Vermelho Tijolo (--danger)', hex: '#B83227', role: 'Atrasado, verify falhou e devolução' },
        ];

    var swatches = h(
      'div',
      { class: 'design-grid' },
      tokens.map(function (t) {
        return h(
          'div',
          { class: 'swatch-card' },
          h('div', { class: 'swatch-card__color', style: 'background:' + t.hex }),
          h('div', { class: 'swatch-card__body' }, h('span', { class: 'swatch-card__name', text: t.name }), h('span', { class: 'swatch-card__hex', text: t.hex }), h('span', { class: 'swatch-card__role', text: t.role })),
        );
      }),
    );

    var samplePlan = {
      done: 2,
      total: 6,
      phases: [
        { id: 'f1', title: 'Base concluída', status: 'concluida' },
        { id: 'f2', title: 'Contrato validado', status: 'concluida' },
        { id: 'f3', title: 'Entregue para validação', status: 'entregue' },
        { id: 'f4', title: 'IA executando agora', status: 'ativa' },
        { id: 'f5', title: 'Aguarda f4', status: 'bloqueada' },
        { id: 'f6', title: 'Futura', status: 'pendente' },
      ],
    };

    var signatureCard = h(
      'section',
      { class: 'drawer-panel', style: 'display:flex;flex-direction:column;gap:14px;' },
      h('h2', { class: 'section-bar__title', text: 'Assinatura visual — Barra Segmentada de Fases' }),
      renderPhaseBar(samplePlan, true),
      h(
        'div',
        { style: 'display:flex;flex-wrap:wrap;gap:8px;' },
        ['concluida', 'entregue', 'ativa', 'bloqueada', 'pendente'].map(function (st) { return statusChip(st); }),
      ),
    );

    var iconGallery = h(
      'section',
      { class: 'drawer-panel', style: 'display:flex;flex-direction:column;gap:12px;' },
      h('h2', { class: 'section-bar__title', text: 'Conjunto único de ícones SVG (currentColor)' }),
      h(
        'div',
        { class: 'icon-gallery' },
        icons.names.map(function (n) {
          return h('span', { class: 'icon-tile' }, icons.icon(n, 14), h('span', { text: n }));
        }),
      ),
    );

    var compareMd = [
      '| Aspecto | Antes (Protótipo / Slop) | Nova Identidade (Bancada de Decisão) |',
      '|---|---|---|',
      '| **Paleta & Papéis** | Azul `#2563eb` como acento, link, botão `Atualizar` e fase ativa; roxo `#7c3aed` para entregas | Neutros quentes Papel/Grafite; CTA sólido `--ink`; Petróleo Técnico para foco/ativa; **Ouro-Sinal** exclusivo de validação humana |',
      '| **Hierarquia na Home** | 4 KPI cards duplicando filtros + cards variando de `72px` a `704px` (`DT`) | Cockpit com **Aguardando sua decisão** no topo + Matriz operacional uniforme com alertas agrupados (`7 planos parados`) + popover `+N` |',
      '| **Página do Plano** | Coluna estreita (`799px`) deixando 42% da tela vazia + grafo cortado + dot-grid + tabelas quebradas | Grafo em **100% da largura** sem dot-grid + Split Leitura (`≤ 68ch` com tabelas GFM) × Card sticky de **Decisão Humana** |',
      '| **Tipografia & Ícones** | `system-ui` (Segoe UI) com pesos inválidos `550`/`650` + glifos Unicode + 17 eyebrows UPPERCASE | `IBM Plex Sans` + `IBM Plex Mono` (`400/500/600`), `tabular-nums`, títulos sentence-case e biblioteca SVG unificada |',
    ].join('\n');

    shell.replaceChildren(
      h(
        'header',
        { class: 'page-head' },
        h('div', { class: 'page-head__top' }, h('div', { style: 'display:flex;align-items:center;gap:12px;' }, icons.logoMark(28), h('h1', { class: 'page-title', text: 'Identidade Visual — BuilderDev' })), h('a', { class: 'btn', href: '#/', text: 'Voltar à bancada' })),
        h('p', { class: 'page-sub', text: 'Direção Precision Technical Editorial · Dials: Variância 4/10 · Densidade 7/10 · Movimento 3/10 · Use o botão Claro/Escuro no topo para inspecionar os dois temas.' }),
      ),
      swatches,
      signatureCard,
      iconGallery,
      h('section', { class: 'drawer-panel' }, h('h2', { class: 'section-bar__title', style: 'margin-bottom:12px;', text: 'Comparativo direto: Antes vs. Depois' }), mdBox(compareMd)),
    );
  }

  /* ==========================================================================
   * Renderizador raiz e atalhos de teclado
   * ========================================================================== */
  function render() {
    var route = parseRoute();
    renderTopbar(route);
    if (route.view === 'home') renderHome();
    else if (route.view === 'project') renderProject(route.name);
    else if (route.view === 'plan') renderPlan(route.name, route.plan, route.phase);
    else if (route.view === 'design') renderDesignGuide();
  }

  document.addEventListener('click', function (e) {
    if (uiState.openAlertProject && !e.target.closest('.alerts-popover, .alert-more-btn')) {
      uiState.openAlertProject = null;
      renderPortfolioOnly();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === '/' && document.activeElement && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      var input = document.getElementById('proto-search');
      if (input) {
        e.preventDefault();
        input.focus();
      }
    } else if (e.key === 'Escape' && uiState.openAlertProject) {
      uiState.openAlertProject = null;
      renderPortfolioOnly();
    }
  });

  setInterval(function () {
    uiState.lastSyncSec++;
    var el = document.getElementById('topbar-sync');
    if (el) el.textContent = uiState.lastSyncSec < 5 ? 'atualizado agora' : 'atualizado há ' + uiState.lastSyncSec + 's';
  }, 1000);

  window.addEventListener('hashchange', function () {
    window.scrollTo(0, 0);
    render();
  });

  render();
})(window);
