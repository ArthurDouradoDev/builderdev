import type { Project } from './api';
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
  placeholder?: string;
  onConfirm: (reason: string) => void | Promise<void>;
  onCancel?: () => void;
}

export type ContextMenuItem =
  | { type: 'label'; text: string }
  | { type: 'sep' }
  | { type: 'item'; label: string; hint?: string; danger?: boolean; onSelect: () => void };

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  typeof document !== 'undefined' ? (document.getElementById(id) as T | null) : null;

const appEl = (): HTMLElement | null => byId('app');

let toastTimer: ReturnType<typeof setTimeout> | null = null;
let drawerCloseHook: (() => void) | null = null;
let askState: { onConfirm: (reason: string) => void | Promise<void>; onCancel?: () => void } | null = null;
let lastFocusedBeforeOverlay: HTMLElement | null = null;

function rememberFocus(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement) lastFocusedBeforeOverlay = active;
}

function restoreFocus(): void {
  if (lastFocusedBeforeOverlay && lastFocusedBeforeOverlay.isConnected) {
    lastFocusedBeforeOverlay.focus();
  }
  lastFocusedBeforeOverlay = null;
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
export function closeContextMenu(): void {
  const menu = byId('cmenu');
  if (!menu) return;
  menu.classList.remove('on');
  menu.replaceChildren();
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
      const btn = h(
        'button',
        { type: 'button', class: entry.danger ? 'danger' : '', role: 'menuitem' },
        entry.label,
        entry.hint ? h('small', {}, entry.hint) : null,
      );
      btn.addEventListener('click', () => {
        closeContextMenu();
        entry.onSelect();
      });
      return btn;
    }),
  );

  menu.classList.add('on');
  const a = anchor.getBoundingClientRect();
  const r = app.getBoundingClientRect();
  const left = Math.min(a.right - r.left - 250, r.width - 262);
  let top = a.bottom - r.top + 4;
  if (top + menu.offsetHeight > r.height - 8) {
    top = Math.max(8, a.top - r.top - menu.offsetHeight - 4);
  }
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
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
  closeBtn.focus();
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

  closeOverlays();
  rememberFocus();

  title.textContent = opts.title;
  body.textContent = opts.body;
  okBtn.textContent = opts.okLabel ?? 'Confirmar';
  if (cancelBtn) cancelBtn.textContent = opts.cancelLabel ?? 'Cancelar';
  input.placeholder = opts.placeholder ?? 'Motivo (vai junto para o agente)';
  input.value = '';
  box.classList.toggle('with-input', Boolean(opts.input));
  askState = { onConfirm: opts.onConfirm, onCancel: opts.onCancel };
  app.classList.add('ask-open');

  setTimeout(() => {
    (opts.input ? input : okBtn).focus();
  }, 20);
}

/** Abre o modal base de captura rápida (`N` / `+ Capturar`). */
export function openCaptureModal(projects: Project[], defaultProject?: string): void {
  const app = appEl();
  const title = byId<HTMLInputElement>('cap-title');
  const desc = byId<HTMLTextAreaElement>('cap-desc');
  const proj = byId<HTMLSelectElement>('cap-proj');
  if (!app || !title || !desc || !proj) return;

  closeOverlays();
  rememberFocus();

  const bdProjects = projects.filter((p) => p.kind === 'builderdev');
  const source = bdProjects.length ? bdProjects : projects;
  if (source.length) {
    proj.replaceChildren(...source.map((p) => h('option', { value: p.name }, p.name)));
    proj.disabled = false;
    proj.value = defaultProject && source.some((p) => p.name === defaultProject) ? defaultProject : source[0]!.name;
  } else {
    proj.replaceChildren(h('option', { value: '' }, 'Nenhum projeto na pasta raiz'));
    proj.disabled = true;
  }
  title.value = '';
  desc.value = '';
  app.classList.add('cap-open');
  setTimeout(() => title.focus(), 20);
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
  if (hadAny) restoreFocus();
}

/** Inicializa listeners compartilhados dos overlays (`scrim`, `ask`, `capture-modal`, fechamento por clique fora). */
export function initOverlays(): void {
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
      const reason = byId<HTMLTextAreaElement>('ask-in')?.value.trim() ?? '';
      const current = askState;
      askState = null;
      app?.classList.remove('ask-open');
      restoreFocus();
      if (choice === 'yes') {
        void current.onConfirm(reason);
      } else {
        current.onCancel?.();
      }
    }
  });

  const capSave = byId('cap-save');
  const submitCapture = () => {
    const title = byId<HTMLInputElement>('cap-title');
    const text = title?.value.trim() ?? '';
    if (!text) {
      showToast('Digite um título para salvar');
      title?.focus();
      return;
    }
    closeCaptureModal();
    showToast('Captura de tarefas (.dev/tasks/) entra na fase f4');
  };
  capSave?.addEventListener('click', submitCapture);

  document.addEventListener('keydown', (ev) => {
    const app = appEl();
    if (!app) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') {
      if (app.classList.contains('cap-open')) {
        ev.preventDefault();
        submitCapture();
        return;
      }
      if (app.classList.contains('ask-open')) {
        ev.preventDefault();
        byId<HTMLButtonElement>('ask-ok')?.click();
      }
    }
  });
}
