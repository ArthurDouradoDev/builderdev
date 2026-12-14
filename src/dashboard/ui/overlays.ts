import { positionOverlay } from './position';
import { h } from './dom';
import { createIcon } from './icons';

export type TagTone = '' | 'e' | 'a' | 'r' | 'w' | 'ok';

export interface DrawerOptions {
  tag?: string;
  tagTone?: TagTone;
  metaRight?: string;
  title: string;
  subtitle?: string;
  body: HTMLElement | Node[];
  footer?: HTMLElement | Node[];
  onClose?: () => void;
}

export interface AskOptions {
  title: string;
  body: string;
  okLabel?: string;
  cancelLabel?: string;
  input?: boolean;
  requireInput?: boolean;
  emptyInputMessage?: string;
  placeholder?: string;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel?: () => void;
}

export type ContextMenuItem =
  | { type: 'label'; text: string }
  | { type: 'sep' }
  | { type: 'quadRow'; current: 1 | 2 | 3 | 4; onSelect: (q: 1 | 2 | 3 | 4) => void }
  | {
      type: 'item';
      label: string;
      hint?: string;
      danger?: boolean;
      attrs?: Record<string, string>;
      onSelect: () => void;
    };

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  typeof document !== 'undefined' ? (document.getElementById(id) as T | null) : null;

const appEl = (): HTMLElement | null => byId('app');

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let drawerCloseHook: (() => void) | null = null;
let askState: {
  requireInput: boolean;
  emptyInputMessage: string;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel?: () => void;
} | null = null;
let lastFocusedBeforeOverlay: HTMLElement | null = null;
let lastFocusedBeforeAsk: HTMLElement | null = null;

export function rememberFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement) lastFocusedBeforeOverlay = active;
}

function restoreFocus(): void {
  const target = lastFocusedBeforeOverlay;
  lastFocusedBeforeOverlay = null;
  setTimeout(() => {
    if (target?.isConnected && target.getClientRects().length && !target.closest('[inert]')) target.focus();
    else byId('pal-btn')?.focus();
  }, 0);
}

/** Exibe mensagem temporária no rodapé da Torre. */
export function showToast(message: string, durationMs = 3200): void {
  const toast = byId('toast');
  const text = byId('toast-t');
  if (!toast || !text) return;
  text.textContent = message;
  toast.classList.add('on');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('on');
    toastTimer = null;
  }, durationMs);
}

/** Fecha o menu contextual de card/skill. */
let contextAnchor: HTMLElement | null = null;

export function closeContextMenu(): void {
  const menu = byId('cmenu');
  if (!menu) return;
  const restore = menu.contains(document.activeElement);
  menu.classList.remove('on');
  menu.replaceChildren();
  contextAnchor?.setAttribute('aria-expanded', 'false');
  if (restore && contextAnchor?.isConnected) contextAnchor.focus();
  contextAnchor = null;
}

/** Abre o menu contextual ancorado a um botão ou elemento. */
export function openContextMenu(anchor: HTMLElement, items: ContextMenuItem[]): void {
  const menu = byId('cmenu');
  const app = appEl();
  if (!menu || !app) return;

  menu.replaceChildren(
    ...items.map((entry) => {
      if (entry.type === 'label') return h('div', { class: 'lb' }, entry.text);
      if (entry.type === 'sep') return h('div', { class: 'sep', role: 'separator' });
      if (entry.type === 'quadRow') {
        const quads: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
        return h(
          'div',
          { class: 'qrow', role: 'group', 'aria-label': 'Quadrante' },
          ...quads.map((q) => {
            const btn = h(
              'button',
              { type: 'button', 'data-cm-q': String(q), 'aria-pressed': String(q === entry.current) },
              `Q${q}`,
            );
            btn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              closeContextMenu();
              entry.onSelect(q);
            });
            return btn;
          }),
        );
      }
      const btn = h(
        'button',
        { type: 'button', class: entry.danger ? 'danger' : '', role: 'menuitem', ...(entry.attrs ?? {}) },
        entry.label,
        entry.hint ? h('small', {}, entry.hint) : null,
      );
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeContextMenu();
        entry.onSelect();
      });
      return btn;
    }),
  );

  contextAnchor?.setAttribute('aria-expanded', 'false');
  contextAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  menu.classList.add('on');
  const a = anchor.getBoundingClientRect();
  const r = app.getBoundingClientRect();
  const left = Math.min(a.right - r.left - 250, r.width - 262);
  let top = a.bottom - r.top + 4;
  if (top + menu.offsetHeight > r.height - 8) {
    top = Math.max(8, a.top - r.top - menu.offsetHeight - 4);
  }
  positionOverlay('cmenu', Math.max(8, left), Math.max(8, top));
  menu.querySelector<HTMLElement>('button')?.focus();
  menu.onkeydown = (event) => {
    const buttons = [...menu.querySelectorAll('button')];
    const at = buttons.findIndex((button) => button === document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      buttons[(at + step + buttons.length) % buttons.length]?.focus();
    }
  };
}

/** Abre a gaveta lateral unificada. */
export function openDrawer(opts: DrawerOptions): void {
  const app = appEl();
  const top = byId('d-top');
  const title = byId('d-title');
  const meta = byId('d-meta');
  const body = byId('d-body');
  const foot = byId('d-foot');
  if (!app || !top || !title || !meta || !body || !foot) return;

  closeOverlays();
  rememberFocus();

  const closeBtn = h('button', { type: 'button', class: 'icon-btn x', 'aria-label': 'Fechar gaveta' }, createIcon('close'));
  closeBtn.addEventListener('click', () => closeDrawer());

  const topNodes: Node[] = [];
  if (opts.tag) topNodes.push(h('span', { class: `tag${opts.tagTone ? ` ${opts.tagTone}` : ''}` }, opts.tag));
  if (opts.metaRight) topNodes.push(h('span', { class: 'readout' }, opts.metaRight));
  topNodes.push(closeBtn);
  top.replaceChildren(...topNodes);

  title.textContent = opts.title;
  meta.textContent = opts.subtitle ?? '';
  meta.hidden = !opts.subtitle;

  const bodyNodes = Array.isArray(opts.body) ? opts.body : [opts.body];
  body.replaceChildren(...bodyNodes);

  const footNodes = opts.footer ? (Array.isArray(opts.footer) ? opts.footer : [opts.footer]) : [];
  foot.replaceChildren(...footNodes);
  foot.hidden = footNodes.length === 0;

  drawerCloseHook = opts.onClose ?? null;
  app.classList.add('drawer-open');
  setTimeout(() => closeBtn.focus(), 0);
}

/** Fecha a gaveta lateral se estiver aberta. */
export function closeDrawer(): void {
  const app = appEl();
  if (!app?.classList.contains('drawer-open')) return;
  app.classList.remove('drawer-open');
  const hook = drawerCloseHook;
  drawerCloseHook = null;
  hook?.();
  restoreFocus();
}

/** Abre diálogo curto de confirmação (opcionalmente com campo de motivo). */
export function showAsk(opts: AskOptions): void {
  const app = appEl();
  const box = byId('ask');
  const title = byId('ask-t');
  const body = byId('ask-p');
  const input = byId<HTMLTextAreaElement>('ask-in');
  const okBtn = byId<HTMLButtonElement>('ask-ok');
  const cancelBtn = byId<HTMLButtonElement>('ask-cancel');
  if (!app || !box || !title || !body || !input || !okBtn) return;

  if (!app.classList.contains('drawer-open')) closeOverlays();
  lastFocusedBeforeAsk = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  title.textContent = opts.title;
  body.textContent = opts.body;
  okBtn.textContent = opts.okLabel ?? 'Confirmar';
  if (cancelBtn) cancelBtn.textContent = opts.cancelLabel ?? 'Cancelar';
  input.placeholder = opts.placeholder ?? 'Motivo (vai junto para o agente)';
  input.value = '';
  box.classList.toggle('with-input', Boolean(opts.input));
  askState = {
    requireInput: Boolean(opts.input && opts.requireInput),
    emptyInputMessage: opts.emptyInputMessage ?? 'Informe o motivo para continuar',
    onConfirm: opts.onConfirm,
    onCancel: opts.onCancel,
  };
  app.classList.add('ask-open');

  setTimeout(() => {
    (opts.input ? input : okBtn).focus();
  }, 20);
}

export function closeAsk(): void {
  const app = appEl();
  if (!app?.classList.contains('ask-open')) return;
  app.classList.remove('ask-open');
  const cancel = askState?.onCancel;
  askState = null;
  const target = lastFocusedBeforeAsk;
  lastFocusedBeforeAsk = null;
  setTimeout(() => {
    if (target?.isConnected) target.focus();
    else (byId('drawer')?.querySelector<HTMLElement>('button') ?? byId('act-btn'))?.focus();
  }, 0);
  cancel?.();
}

export function closeCaptureModal(): void {
  const app = appEl();
  if (!app?.classList.contains('cap-open')) return;
  app.classList.remove('cap-open');
  restoreFocus();
}

/** Fecha todos os overlays transientes (gaveta, paleta, captura, atividade, confirmação, menu). */
export function closeOverlays(): void {
  const app = appEl();
  if (!app) return;

  const hadDrawer = app.classList.contains('drawer-open');
  const hadAsk = app.classList.contains('ask-open');
  const hadAny =
    hadDrawer ||
    hadAsk ||
    app.classList.contains('pal-open') ||
    app.classList.contains('cap-open') ||
    app.classList.contains('act-open');

  app.classList.remove('drawer-open', 'pal-open', 'cap-open', 'act-open', 'ask-open');
  closeContextMenu();
  const actBtn = byId('act-btn');
  actBtn?.setAttribute('aria-expanded', 'false');

  if (hadDrawer) {
    const hook = drawerCloseHook;
    drawerCloseHook = null;
    hook?.();
  }
  if (hadAsk && askState) {
    const cancel = askState.onCancel;
    askState = null;
    cancel?.();
  }
  lastFocusedBeforeAsk = null;
  if (hadAny) restoreFocus();
}

/** Inicializa listeners compartilhados dos overlays (`scrim`, `ask`, fechamento por clique fora). */
export function initOverlays(): void {
  const app = appEl();
  if (app) {
    const syncInert = () => {
      const active = app.classList.contains('onb-open') ? 'onb' : app.classList.contains('ask-open') ? 'ask' : app.classList.contains('cap-open') ? 'capture-modal' : app.classList.contains('pal-open') ? 'palette' : app.classList.contains('drawer-open') ? 'drawer' : null;
      const overlays = new Set(['onb', 'ask', 'capture-modal', 'palette', 'drawer']);
      for (const child of Array.from(app.children)) {
        if (!(child instanceof HTMLElement)) continue;
        const isOverlay = overlays.has(child.id);
        if (isOverlay) child.inert = child.id !== active;
        else if (child.id === 'activity') child.inert = active !== null || !app.classList.contains('act-open');
        else if (!child.classList.contains('scrim')) child.inert = active !== null;
      }
    };
    new MutationObserver(syncInert).observe(app, { attributes: true, attributeFilter: ['class'] });
    syncInert();
  }
  document.addEventListener('click', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    if (!target.closest('#cmenu') && !target.closest('[data-cmenu]')) {
      closeContextMenu();
    }

    const app = appEl();
    if (app?.classList.contains('act-open') && !target.closest('#activity') && !target.closest('#act-btn')) {
      app.classList.remove('act-open');
      byId('act-btn')?.setAttribute('aria-expanded', 'false');
    }

    const closeTrigger = target.closest('[data-close]');
    if (closeTrigger) {
      closeOverlays();
      return;
    }

    const askBtn = target.closest<HTMLElement>('[data-ask]');
    if (askBtn && askState) {
      const choice = askBtn.dataset.ask;
      const input = byId<HTMLTextAreaElement>('ask-in');
      const reason = input?.value.trim() ?? '';
      if (choice === 'yes' && askState.requireInput && !reason) {
        showToast(askState.emptyInputMessage);
        input?.focus();
        return;
      }
      const current = askState;
      askState = null;
      app?.classList.remove('ask-open');
      const target = lastFocusedBeforeAsk;
      lastFocusedBeforeAsk = null;
      setTimeout(() => {
        if (target?.isConnected) target.focus();
        else (byId('drawer')?.querySelector<HTMLElement>('button') ?? byId('act-btn'))?.focus();
      }, 0);
      if (choice === 'yes') {
        void current.onConfirm(reason);
      } else {
        current.onCancel?.();
      }
    }
  });

  document.addEventListener('keydown', (ev) => {
    const app = appEl();
    if (!app) return;
    if (ev.key === 'Tab') {
      const selector = app.classList.contains('onb-open') ? '#onb' : app.classList.contains('ask-open') ? '#ask' : app.classList.contains('cap-open') ? '#capture-modal' : app.classList.contains('pal-open') ? '#palette' : app.classList.contains('drawer-open') ? '#drawer' : null;
      const dialog = selector ? byId(selector.slice(1)) : null;
      if (dialog) {
        const items = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length > 0);
        const index = items.indexOf(document.activeElement as HTMLElement);
        if (!items.length) { ev.preventDefault(); dialog.focus(); }
        else if (index < 0 || (ev.shiftKey && index === 0) || (!ev.shiftKey && index === items.length - 1)) {
          ev.preventDefault(); (ev.shiftKey ? items[items.length - 1] : items[0])!.focus();
        }
      }
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter' && app.classList.contains('ask-open')) {
      ev.preventDefault();
      byId<HTMLButtonElement>('ask-ok')?.click();
    }
  });
}
