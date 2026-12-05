import { type Scan, type TaskRecord, type ThemeMode, desktopBridge } from './api';
import { h } from './dom';
import { closeOverlays, rememberFocus, showToast } from './overlays';
import type { Route } from './router';
import { type PaletteEntry, buildPaletteEntries, filterPaletteEntries } from './shell-model';

export interface PaletteContext {
  scan: Scan | null;
  tasks: TaskRecord[];
  rootDir: string;
  theme: ThemeMode;
  railCollapsed: boolean;
  onNavigate: (route: Route) => void;
  onOpenCapture: () => void;
  onOpenTask: (task: TaskRecord) => void;
  onToggleRail: () => void;
  onCycleTheme: () => void;
  onRefresh: () => void;
}

let currentEntries: PaletteEntry[] = [];
let selectedIndex = 0;

function renderPaletteList(query: string, ctx: PaletteContext): void {
  const list = document.getElementById('pal-list');
  if (!list) return;

  const bridge = desktopBridge();
  const entries = buildPaletteEntries({
    ...ctx,
    isDesktop: Boolean(bridge),
    onOpenRootExplorer: bridge && ctx.rootDir
      ? () => {
          void bridge.showInExplorer(ctx.rootDir).then((res) => {
            if (!res.ok) showToast(res.error ?? 'Não foi possível abrir a pasta');
          });
        }
      : undefined,
  });

  currentEntries = filterPaletteEntries(entries, query);
  selectedIndex = currentEntries.length ? Math.min(selectedIndex, currentEntries.length - 1) : 0;

  if (!currentEntries.length) {
    list.replaceChildren(h('div', { class: 'g' }, 'Nenhum resultado'));
    return;
  }

  const nodes: HTMLElement[] = [];
  let lastGroup = '';
  currentEntries.forEach((entry, idx) => {
    if (entry.group !== lastGroup) {
      nodes.push(h('div', { class: 'g' }, entry.group));
      lastGroup = entry.group;
    }
    const btn = h(
      'button',
      {
        type: 'button',
        role: 'option',
        'data-pal-idx': String(idx),
        class: entry.id === 'act-explorer' ? 'pal-root' : '',
        'aria-selected': idx === selectedIndex ? 'true' : 'false',
      },
      entry.label,
      entry.sub ? h('small', { title: entry.sub }, entry.sub) : null,
    );
    btn.addEventListener('click', () => runEntry(idx));
    nodes.push(btn);
  });

  list.replaceChildren(...nodes);
}

function updateSelectedVisual(): void {
  const list = document.getElementById('pal-list');
  if (!list) return;
  for (const btn of list.querySelectorAll<HTMLButtonElement>('button[data-pal-idx]')) {
    const idx = Number(btn.dataset.palIdx);
    const active = idx === selectedIndex;
    btn.setAttribute('aria-selected', String(active));
    if (active) btn.scrollIntoView({ block: 'nearest' });
  }
}

function runEntry(idx: number): void {
  const entry = currentEntries[idx];
  closeOverlays();
  entry?.run();
}

/** Abre a paleta de comandos e foca o campo de busca. */
export function openPalette(ctx: PaletteContext): void {
  const app = document.getElementById('app');
  const input = document.getElementById('pal-q') as HTMLInputElement | null;
  if (!app || !input) return;

  closeOverlays();
  rememberFocus();
  selectedIndex = 0;
  input.value = '';
  renderPaletteList('', ctx);
  app.classList.add('pal-open');
  setTimeout(() => input.focus(), 20);
}

/** Inicializa eventos do campo de busca da paleta. */
export function initPalette(getContext: () => PaletteContext): void {
  const input = document.getElementById('pal-q') as HTMLInputElement | null;
  if (!input) return;

  input.addEventListener('input', () => {
    selectedIndex = 0;
    renderPaletteList(input.value, getContext());
  });

  input.addEventListener('keydown', (ev) => {
    if (!currentEntries.length) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      selectedIndex = (selectedIndex + 1) % currentEntries.length;
      updateSelectedVisual();
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      selectedIndex = (selectedIndex - 1 + currentEntries.length) % currentEntries.length;
      updateSelectedVisual();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      runEntry(selectedIndex);
    }
  });
}
