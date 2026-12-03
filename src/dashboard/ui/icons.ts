import { svg } from './dom';

export type IconName =
  | 'agora'
  | 'quadro'
  | 'carteira'
  | 'plano'
  | 'agentes'
  | 'capacidades'
  | 'memoria'
  | 'config'
  | 'sidebar'
  | 'search'
  | 'bell'
  | 'plus'
  | 'user'
  | 'bot'
  | 'arrow'
  | 'chev'
  | 'check'
  | 'pause'
  | 'plan'
  | 'term'
  | 'spark'
  | 'more'
  | 'close'
  | 'folder';

type ShapeSpec =
  | ['path', Record<string, string | number>]
  | ['rect', Record<string, string | number>]
  | ['circle', Record<string, string | number>];

const SHAPES: Record<IconName, ShapeSpec[]> = {
  agora: [['path', { d: 'M2.5 8.5 6 12l7.5-8' }]],
  quadro: [
    ['rect', { x: 2, y: 2.5, width: 3.3, height: 11, rx: 1 }],
    ['rect', { x: 6.35, y: 2.5, width: 3.3, height: 7.5, rx: 1 }],
    ['rect', { x: 10.7, y: 2.5, width: 3.3, height: 9.5, rx: 1 }],
  ],
  carteira: [
    ['rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 2.5 }],
    ['path', { d: 'M2 6.5h12M6 6.5v7' }],
  ],
  plano: [
    ['circle', { cx: 4, cy: 4, r: 1.7 }],
    ['circle', { cx: 12, cy: 4, r: 1.7 }],
    ['circle', { cx: 8, cy: 12, r: 1.7 }],
    ['path', { d: 'M5.2 5.3 7 10.5M10.8 5.3 9 10.5' }],
  ],
  agentes: [
    ['circle', { cx: 8, cy: 8, r: 5.5 }],
    ['path', { d: 'M8 5v3l2 1.5' }],
  ],
  capacidades: [
    ['path', { d: 'M8 2 13 5v6l-5 3-5-3V5z' }],
    ['path', { d: 'M8 8v6M13 5 8 8 3 5' }],
  ],
  memoria: [
    ['path', { d: 'M3.5 2.5h6l3 3v8h-9z' }],
    ['path', { d: 'M6 8.5h4M6 11h3' }],
  ],
  config: [],
  sidebar: [
    ['rect', { x: 2, y: 3, width: 12, height: 10, rx: 2 }],
    ['path', { d: 'M6 3v10' }],
  ],
  search: [
    ['circle', { cx: 7, cy: 7, r: 4.5 }],
    ['path', { d: 'm10.5 10.5 3 3' }],
  ],
  bell: [
    ['path', { d: 'M4 11V7a4 4 0 0 1 8 0v4l1 1.5H3z' }],
    ['path', { d: 'M6.5 14h3' }],
  ],
  plus: [['path', { d: 'M8 3.5v9M3.5 8h9' }]],
  user: [
    ['circle', { cx: 8, cy: 5.5, r: 2.5 }],
    ['path', { d: 'M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5' }],
  ],
  bot: [
    ['rect', { x: 3, y: 5, width: 10, height: 8, rx: 2.5 }],
    ['path', { d: 'M8 2.5V5M6 9h.01M10 9h.01' }],
  ],
  arrow: [['path', { d: 'M3.5 8h9M9 4.5 12.5 8 9 11.5' }]],
  chev: [['path', { d: 'm6 4 4 4-4 4' }]],
  check: [['path', { d: 'm3.5 8.5 3 3 6-7' }]],
  pause: [['path', { d: 'M5.5 3.5v9M10.5 3.5v9' }]],
  plan: [['path', { d: 'M3 4h10M3 8h7M3 12h4' }]],
  term: [
    ['rect', { x: 2, y: 3, width: 12, height: 10, rx: 2 }],
    ['path', { d: 'm5 7 2 1.5L5 10M8.5 10.5H11' }],
  ],
  spark: [['path', { d: 'M8 2v3M8 11v3M2 8h3M11 8h3M4 4l2 2M10 10l2 2M12 4l-2 2M6 10l-2 2' }]],
  more: [
    ['circle', { cx: 4, cy: 8, r: 0.8 }],
    ['circle', { cx: 8, cy: 8, r: 0.8 }],
    ['circle', { cx: 12, cy: 8, r: 0.8 }],
  ],
  close: [['path', { d: 'm4 4 8 8M12 4l-8 8' }]],
  folder: [['path', { d: 'M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.3 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z' }]],
};

const GEAR_PATH =
  'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z';

/** Cria um ícone SVG inline 16x16 sem usar innerHTML. */
export function createIcon(name: IconName, className = ''): SVGSVGElement {
  const cls = className ? `ic ${className}` : 'ic';
  const root = svg('svg', {
    class: cls,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': 1.6,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': 'true',
  });

  if (name === 'config') {
    root.append(
      svg(
        'g',
        { transform: 'scale(.6667)', 'stroke-width': 2.3 },
        svg('path', { d: GEAR_PATH }),
        svg('circle', { cx: 12, cy: 12, r: 3 }),
      ),
    );
    return root;
  }

  for (const [tag, attrs] of SHAPES[name]) {
    root.append(svg(tag, attrs));
  }
  return root;
}

/** Logomarca BuilderDev (barra segmentada em 3 alturas). */
export function createLogo(className = 'logo', barFill = 'var(--bg)'): SVGSVGElement {
  return svg(
    'svg',
    { class: className, viewBox: '0 0 28 28', 'aria-hidden': 'true' },
    svg('rect', { width: 28, height: 28, rx: 8, fill: 'var(--ink)' }),
    svg('rect', { x: 7, y: 14.5, width: 3.4, height: 6.5, rx: 1.7, fill: barFill }),
    svg('rect', { x: 12.3, y: 10.5, width: 3.4, height: 10.5, rx: 1.7, fill: barFill }),
    svg('rect', { x: 17.6, y: 6.5, width: 3.4, height: 14.5, rx: 1.7, fill: 'var(--human)' }),
  );
}
