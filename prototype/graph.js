(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var NODE_WIDTH = 220;
  var NODE_HEIGHT = 86;
  var LAYER_GAP = 52;
  var ROW_GAP = 16;
  var PADDING = 10;

  function svg(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== null && attrs[k] !== undefined) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    for (var i = 2; i < arguments.length; i++) {
      if (arguments[i]) el.appendChild(arguments[i]);
    }
    return el;
  }

  function layoutGraph(phases) {
    var hasGates = phases.some(function (p) { return p.gates && p.gates.length > 0; });
    var nodeHeight = hasGates ? NODE_HEIGHT + 24 : NODE_HEIGHT;
    var byId = Object.create(null);
    for (var i = 0; i < phases.length; i++) byId[phases[i].id] = phases[i];

    var layerOf = Object.create(null);
    var visiting = Object.create(null);

    function layer(id) {
      if (layerOf[id] !== undefined) return layerOf[id];
      visiting[id] = true;
      var result = 0;
      var deps = (byId[id] && byId[id].dependsOn) || [];
      for (var d = 0; d < deps.length; d++) {
        var dep = deps[d];
        if (!byId[dep] || visiting[dep]) continue;
        result = Math.max(result, layer(dep) + 1);
      }
      delete visiting[id];
      layerOf[id] = result;
      return result;
    }
    for (var j = 0; j < phases.length; j++) layer(phases[j].id);

    var columns = [];
    for (var k = 0; k < phases.length; k++) {
      var id = phases[k].id;
      var l = layerOf[id];
      columns[l] = columns[l] || [];
      if (columns[l].indexOf(id) === -1) columns[l].push(id);
    }

    var tallest = 0;
    for (var c = 0; c < columns.length; c++) {
      tallest = Math.max(tallest, (columns[c] || []).length);
    }
    function columnHeight(rows) {
      return rows * nodeHeight + Math.max(0, rows - 1) * ROW_GAP;
    }

    var nodes = [];
    var nodeById = Object.create(null);
    for (var colIdx = 0; colIdx < columns.length; colIdx++) {
      var col = columns[colIdx];
      if (!col) continue;
      var offset = (columnHeight(tallest) - columnHeight(col.length)) / 2;
      for (var row = 0; row < col.length; row++) {
        var nodeId = col[row];
        var node = {
          id: nodeId,
          layer: colIdx,
          row: row,
          x: PADDING + colIdx * (NODE_WIDTH + LAYER_GAP),
          y: PADDING + offset + row * (nodeHeight + ROW_GAP),
          width: NODE_WIDTH,
          height: nodeHeight,
        };
        nodes.push(node);
        nodeById[nodeId] = node;
      }
    }

    var edges = [];
    var seen = Object.create(null);
    for (var pIdx = 0; pIdx < phases.length; pIdx++) {
      var p = phases[pIdx];
      var target = nodeById[p.id];
      var pDeps = p.dependsOn || [];
      for (var depIdx = 0; depIdx < pDeps.length; depIdx++) {
        var depId = pDeps[depIdx];
        var source = nodeById[depId];
        var edgeKey = depId + '\0' + p.id;
        if (!source || source.layer >= target.layer || seen[edgeKey]) continue;
        seen[edgeKey] = true;
        edges.push({
          from: depId,
          to: p.id,
          pending: (p.blockedBy || []).indexOf(depId) !== -1,
          path: curve(source, target),
        });
      }
    }

    return {
      nodes: nodes,
      edges: edges,
      width: nodes.length ? PADDING * 2 + columns.length * NODE_WIDTH + (columns.length - 1) * LAYER_GAP : 0,
      height: nodes.length ? PADDING * 2 + columnHeight(tallest) : 0,
      layers: columns.length,
    };
  }

  function curve(from, to) {
    var x1 = from.x + from.width;
    var y1 = from.y + from.height / 2;
    var x2 = to.x;
    var y2 = to.y + to.height / 2;
    var bend = Math.min(LAYER_GAP, (x2 - x1) / 2);
    var r = function (n) { return Math.round(n * 10) / 10; };
    return 'M ' + r(x1) + ' ' + r(y1) + ' C ' + r(x1 + bend) + ' ' + r(y1) + ', ' + r(x2 - bend) + ' ' + r(y2) + ', ' + r(x2) + ' ' + r(y2);
  }

  var STATUS_LABEL = {
    concluida: 'concluída',
    entregue: 'entregue',
    ativa: 'ativa',
    bloqueada: 'bloqueada',
    pendente: 'pendente',
  };

  function arrowMarker(id, className) {
    return svg(
      'marker',
      { id: id, class: className, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6.5, markerHeight: 6.5, orient: 'auto-start-reverse' },
      svg('path', { d: 'M 0 1.2 L 9.5 5 L 0 8.8 z' }),
    );
  }

  function neighbor(nodes, from, key) {
    function center(n) { return n.y + n.height / 2; }
    function inLayer(l) {
      return nodes
        .filter(function (n) { return n.layer === l; })
        .sort(function (a, b) { return a.row - b.row; });
    }
    function closest(list) {
      return list.reduce(function (best, n) {
        if (!best) return n;
        return Math.abs(center(n) - center(from)) < Math.abs(center(best) - center(from)) ? n : best;
      }, null);
    }
    switch (key) {
      case 'ArrowRight': return closest(inLayer(from.layer + 1));
      case 'ArrowLeft': return closest(inLayer(from.layer - 1));
      case 'ArrowDown': return inLayer(from.layer).find(function (n) { return n.row === from.row + 1; }) || null;
      case 'ArrowUp': return inLayer(from.layer).find(function (n) { return n.row === from.row - 1; }) || null;
      case 'Home': return nodes[0] || null;
      case 'End': return nodes[nodes.length - 1] || null;
      default: return null;
    }
  }

  function renderGraph(phases, selected, onSelect) {
    var icons = root.BDProto.icons;
    var data = root.BDProto.data;
    var layout = layoutGraph(phases);
    var byId = Object.create(null);
    for (var i = 0; i < phases.length; i++) byId[phases[i].id] = phases[i];
    var nodeById = Object.create(null);
    for (var j = 0; j < layout.nodes.length; j++) nodeById[layout.nodes[j].id] = layout.nodes[j];

    var svgRoot = svg('svg', {
      class: 'graph__svg',
      width: layout.width,
      height: layout.height,
      viewBox: '0 0 ' + layout.width + ' ' + layout.height,
      role: 'presentation',
    });

    svgRoot.appendChild(
      svg(
        'defs',
        {},
        arrowMarker('bd-arrow', 'graph__arrow'),
        arrowMarker('bd-arrow-related', 'graph__arrow graph__arrow--related'),
      ),
    );

    var edgesGroup = svg('g', { class: 'graph__edges', 'aria-hidden': 'true' });
    for (var eIdx = 0; eIdx < layout.edges.length; eIdx++) {
      var edge = layout.edges[eIdx];
      var done = byId[edge.from] && byId[edge.from].status === 'concluida';
      edgesGroup.appendChild(
        svg('path', {
          class: 'graph__edge' + (edge.pending ? ' graph__edge--pending' : '') + (done ? ' graph__edge--done' : ''),
          d: edge.path,
          'marker-end': 'url(#bd-arrow)',
          'data-from': edge.from,
          'data-to': edge.to,
        }),
      );
    }
    svgRoot.appendChild(edgesGroup);

    var buttons = Object.create(null);
    var nodesGroup = svg('g', { class: 'graph__nodes' });

    function setTabStop(id) {
      for (var k in buttons) {
        buttons[k].tabIndex = k === id ? 0 : -1;
      }
    }

    for (var nIdx = 0; nIdx < layout.nodes.length; nIdx++) {
      var node = layout.nodes[nIdx];
      var phase = byId[node.id];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gnode gnode--' + phase.status;
      btn.setAttribute('data-phase', phase.id);

      var stText = phase.status === 'concluida' && phase.durationDays !== null
        ? data.formatDuration(phase.durationDays)
        : STATUS_LABEL[phase.status];

      btn.setAttribute('aria-label', phase.id + ' · ' + phase.title + ' — ' + STATUS_LABEL[phase.status]);

      var head = document.createElement('span');
      head.className = 'gnode__head';
      head.setAttribute('aria-hidden', 'true');

      var idSpan = document.createElement('span');
      idSpan.className = 'gnode__id';
      idSpan.textContent = phase.id;

      var stSpan = document.createElement('span');
      stSpan.className = 'gnode__status';
      stSpan.appendChild(icons.icon(icons.STATUS_ICON_NAME[phase.status] || 'circle', 12));
      var stLabel = document.createElement('span');
      stLabel.textContent = stText;
      stSpan.appendChild(stLabel);

      head.appendChild(idSpan);
      head.appendChild(stSpan);
      btn.appendChild(head);

      var titleSpan = document.createElement('span');
      titleSpan.className = 'gnode__title';
      titleSpan.setAttribute('aria-hidden', 'true');
      titleSpan.textContent = phase.title;
      btn.appendChild(titleSpan);

      if (phase.gates && phase.gates.length) {
        var gatesWrap = document.createElement('span');
        gatesWrap.className = 'gnode__gates';
        gatesWrap.setAttribute('aria-hidden', 'true');
        for (var g = 0; g < phase.gates.length; g++) {
          var chip = document.createElement('span');
          chip.className = 'gnode__gate';
          chip.textContent = phase.gates[g];
          gatesWrap.appendChild(chip);
        }
        btn.appendChild(gatesWrap);
      }

      (function (phaseId, buttonEl) {
        buttonEl.addEventListener('click', function () { onSelect(phaseId); });
        buttonEl.addEventListener('focus', function () { setTabStop(phaseId); });
      })(phase.id, btn);

      buttons[phase.id] = btn;
      var fo = svg('foreignObject', { x: node.x, y: node.y, width: node.width, height: node.height });
      fo.appendChild(btn);
      nodesGroup.appendChild(fo);
    }
    svgRoot.appendChild(nodesGroup);

    var container = document.createElement('div');
    container.className = 'graph';
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', 'Fases do plano: ' + phases.length + '. Use as setas para navegar e Enter para selecionar.');
    container.appendChild(svgRoot);

    function select(id) {
      for (var k in buttons) {
        var on = k === id;
        buttons[k].setAttribute('aria-pressed', String(on));
        buttons[k].classList.toggle('gnode--selected', on);
      }
      var paths = edgesGroup.querySelectorAll('.graph__edge');
      for (var p = 0; p < paths.length; p++) {
        var path = paths[p];
        var related = path.getAttribute('data-from') === id || path.getAttribute('data-to') === id;
        path.classList.toggle('graph__edge--related', related);
        path.setAttribute('marker-end', related ? 'url(#bd-arrow-related)' : 'url(#bd-arrow)');
      }
      setTabStop(id);
    }

    container.addEventListener('keydown', function (e) {
      var active = document.activeElement && document.activeElement.getAttribute('data-phase');
      var from = active ? nodeById[active] : null;
      if (!from) return;
      var target = neighbor(layout.nodes, from, e.key);
      if (!target) return;
      e.preventDefault();
      var b = buttons[target.id];
      setTabStop(target.id);
      b.focus();
      var foParent = b.parentNode;
      if (foParent && foParent.scrollIntoView) {
        foParent.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });

    select(selected);

    return {
      el: container,
      select: select,
      focusPhase: function (id) {
        if (buttons[id]) buttons[id].focus();
      },
    };
  }

  root.BDProto = root.BDProto || {};
  root.BDProto.graph = {
    layoutGraph: layoutGraph,
    renderGraph: renderGraph,
    STATUS_LABEL: STATUS_LABEL,
  };
})(window);
