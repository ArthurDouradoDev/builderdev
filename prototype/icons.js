(function (root) {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';

  function svgEl(tag, attrs) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k) && attrs[k] !== null && attrs[k] !== undefined) {
          el.setAttribute(k, String(attrs[k]));
        }
      }
    }
    return el;
  }

  // Caminhos geométricos no grid 24x24 (stroke=1.75, currentColor)
  var PATHS = {
    check: [
      ['polyline', { points: '5 12.5 9.5 17 19 7.5' }],
    ],
    review: [
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['path', { d: 'M12 3a9 9 0 0 0 0 18z', fill: 'currentColor', stroke: 'none' }],
    ],
    play: [
      ['circle', { cx: 12, cy: 12, r: 4, fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ],
    lock: [
      ['circle', { cx: 12, cy: 12, r: 8.5 }],
      ['line', { x1: 6.5, y1: 17.5, x2: 17.5, y2: 6.5 }],
    ],
    circle: [
      ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ],
    alert: [
      ['path', { d: 'M12 4L21 19.5H3L12 4z' }],
      ['line', { x1: 12, y1: 10, x2: 12, y2: 14 }],
      ['circle', { cx: 12, cy: 16.8, r: 0.6, fill: 'currentColor' }],
    ],
    xCircle: [
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['line', { x1: 9, y1: 9, x2: 15, y2: 15 }],
      ['line', { x1: 15, y1: 9, x2: 9, y2: 15 }],
    ],
    gitBranch: [
      ['line', { x1: 6, y1: 3, x2: 6, y2: 15 }],
      ['circle', { cx: 18, cy: 6, r: 2.5 }],
      ['circle', { cx: 6, cy: 18, r: 2.5 }],
      ['path', { d: 'M18 8.5a9 9 0 0 1-9 9' }],
    ],
    gitCommit: [
      ['circle', { cx: 12, cy: 12, r: 3.5 }],
      ['line', { x1: 3, y1: 12, x2: 8.5, y2: 12 }],
      ['line', { x1: 15.5, y1: 12, x2: 21, y2: 12 }],
    ],
    refresh: [
      ['path', { d: 'M20 11a8 8 0 0 0-14.3-4.7L4 8' }],
      ['polyline', { points: '4 3.5 4 8 8.5 8' }],
      ['path', { d: 'M4 13a8 8 0 0 0 14.3 4.7L20 16' }],
      ['polyline', { points: '20 20.5 20 16 15.5 16' }],
    ],
    search: [
      ['circle', { cx: 11, cy: 11, r: 7 }],
      ['line', { x1: 20, y1: 20, x2: 16, y2: 16 }],
    ],
    sun: [
      ['circle', { cx: 12, cy: 12, r: 4 }],
      ['line', { x1: 12, y1: 2, x2: 12, y2: 4.5 }],
      ['line', { x1: 12, y1: 19.5, x2: 12, y2: 22 }],
      ['line', { x1: 4.9, y1: 4.9, x2: 6.7, y2: 6.7 }],
      ['line', { x1: 17.3, y1: 17.3, x2: 19.1, y2: 19.1 }],
      ['line', { x1: 2, y1: 12, x2: 4.5, y2: 12 }],
      ['line', { x1: 19.5, y1: 12, x2: 22, y2: 12 }],
      ['line', { x1: 4.9, y1: 19.1, x2: 6.7, y2: 17.3 }],
      ['line', { x1: 17.3, y1: 6.7, x2: 19.1, y2: 4.9 }],
    ],
    moon: [
      ['path', { d: 'M20.2 14.8A8.5 8.5 0 0 1 9.2 3.8a8.5 8.5 0 1 0 11 11z' }],
    ],
    arrowRight: [
      ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
      ['polyline', { points: '13 6 19 12 13 18' }],
    ],
    arrowLeft: [
      ['line', { x1: 19, y1: 12, x2: 5, y2: 12 }],
      ['polyline', { points: '11 6 5 12 11 18' }],
    ],
    chevronDown: [
      ['polyline', { points: '6 9 12 15 18 9' }],
    ],
    chevronRight: [
      ['polyline', { points: '9 6 15 12 9 18' }],
    ],
    edit: [
      ['path', { d: 'M12 20h9' }],
      ['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' }],
    ],
    sliders: [
      ['line', { x1: 4, y1: 6, x2: 20, y2: 6 }],
      ['circle', { cx: 9, cy: 6, r: 2, fill: 'var(--bg)' }],
      ['line', { x1: 4, y1: 12, x2: 20, y2: 12 }],
      ['circle', { cx: 15, cy: 12, r: 2, fill: 'var(--bg)' }],
      ['line', { x1: 4, y1: 18, x2: 20, y2: 18 }],
      ['circle', { cx: 10, cy: 18, r: 2, fill: 'var(--bg)' }],
    ],
    rotateCcw: [
      ['path', { d: 'M3 12a9 9 0 1 0 3-6.7L3 8' }],
      ['polyline', { points: '3 3 3 8 8 8' }],
    ],
    file: [
      ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
      ['polyline', { points: '14 2 14 8 20 8' }],
    ],
    terminal: [
      ['polyline', { points: '4 17 10 11 4 5' }],
      ['line', { x1: 12, y1: 19, x2: 20, y2: 19 }],
    ],
    shield: [
      ['path', { d: 'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z' }],
    ],
    clock: [
      ['circle', { cx: 12, cy: 12, r: 9 }],
      ['polyline', { points: '12 7 12 12 15.5 14' }],
    ],
    note: [
      ['path', { d: 'M4 5h16v11H9l-5 4V5z' }],
    ],
    folder: [
      ['path', { d: 'M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z' }],
    ],
    external: [
      ['path', { d: 'M14 5h5v5' }],
      ['line', { x1: 10, y1: 14, x2: 19, y2: 5 }],
      ['path', { d: 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5' }],
    ],
  };

  function icon(name, size) {
    var px = size || 14;
    var svg = svgEl('svg', {
      class: 'icon icon--' + name,
      width: px,
      height: px,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.75,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    });
    var shapes = PATHS[name] || PATHS.circle;
    for (var i = 0; i < shapes.length; i++) {
      svg.appendChild(svgEl(shapes[i][0], shapes[i][1]));
    }
    return svg;
  }

  /** Logomarca geométrica do BuilderDev: quatro segmentos da barra de fases com o checkpoint humano destacado. */
  function logoMark(size) {
    var px = size || 22;
    var svg = svgEl('svg', {
      class: 'brand-mark',
      width: px,
      height: px,
      viewBox: '0 0 24 24',
      fill: 'none',
      'aria-hidden': 'true',
    });
    svg.appendChild(svgEl('rect', { x: 2, y: 4, width: 4, height: 16, rx: 1.2, fill: 'var(--st-concluida)' }));
    svg.appendChild(svgEl('rect', { x: 7.5, y: 4, width: 4, height: 16, rx: 1.2, fill: 'var(--st-concluida)' }));
    svg.appendChild(svgEl('rect', { x: 13, y: 4, width: 4.5, height: 16, rx: 1.2, fill: 'var(--st-entregue)' }));
    svg.appendChild(svgEl('rect', { x: 19, y: 7, width: 3, height: 10, rx: 1, fill: 'var(--ink-3)', opacity: '0.55' }));
    return svg;
  }

  var STATUS_ICON_NAME = {
    concluida: 'check',
    entregue: 'review',
    ativa: 'play',
    bloqueada: 'lock',
    pendente: 'circle',
  };

  root.BDProto = root.BDProto || {};
  root.BDProto.icons = {
    icon: icon,
    logoMark: logoMark,
    STATUS_ICON_NAME: STATUS_ICON_NAME,
    names: Object.keys(PATHS),
  };
})(window);
