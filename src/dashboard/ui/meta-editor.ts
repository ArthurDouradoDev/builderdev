import { deadlineStatus } from '../../plan/pace';
import { type PlanView, type Priority, commitMeta, saveMeta } from './api';
import { PRIORITY_LABEL, outlookLine } from './cards';
import { h, plural } from './dom';

const PRIORITIES: Priority[] = ['alta', 'media', 'baixa'];

/**
 * Meta e prioridade do plano no cabeçalho: a linha de sempre, um botão que troca a linha por um formulário no lugar e,
 * quando o arquivo do plano tem mudança sem commit, o aviso com o botão de commit. Ao mudar a data no formulário, o
 * estado (no prazo, em risco, atrasado) é recalculado na hora, antes de salvar.
 */
export function renderMetaEditor(project: string, view: PlanView, now: number, onChanged: () => Promise<void>): HTMLElement {
  const wrap = h('div', { class: 'meta' });
  const line = outlookLine(view, now, 'page__sub plan-head__outlook') ?? h('p', { class: 'page__sub plan-head__outlook' }, 'sem prioridade nem meta');
  const edit = h('button', { type: 'button', class: 'link-button', 'aria-expanded': 'false' }, 'editar meta e prioridade');
  const view_ = h('div', { class: 'meta__view' }, line, edit);
  wrap.append(view_);

  if (view.targetChanges > 1) {
    const times = view.targetChanges - 1;
    wrap.append(h('p', { class: 'meta__postponed' }, h('span', { 'aria-hidden': 'true' }, '▲ '), `meta adiada ${plural(times, 'vez', 'vezes')}`));
  }

  // Formulário, montado escondido.
  const priority = h('select', { id: 'meta-priority', class: 'meta__input' }, h('option', { value: '' }, 'sem prioridade'), ...PRIORITIES.map((p) => h('option', { value: p }, PRIORITY_LABEL[p])));
  priority.value = view.priority ?? '';
  const target = h('input', { id: 'meta-target', class: 'meta__input', type: 'date' });
  target.value = view.target ?? '';
  const preview = h('div', { class: 'meta__preview', 'aria-live': 'polite' });
  const error = h('p', { class: 'validate__error', role: 'alert', hidden: true });
  const save = h('button', { type: 'submit', class: 'button' }, 'Salvar');
  const cancel = h('button', { type: 'button', class: 'button button--secondary' }, 'Cancelar');
  const form = h(
    'form',
    { class: 'meta__form', hidden: true, 'aria-label': 'Meta e prioridade do plano' },
    h('label', { class: 'meta__field', for: 'meta-priority' }, h('span', { class: 'meta__label' }, 'Prioridade'), priority),
    h('label', { class: 'meta__field', for: 'meta-target' }, h('span', { class: 'meta__label' }, 'Meta de entrega'), target),
    h('div', { class: 'meta__actions' }, save, cancel),
    preview,
    error,
  );
  wrap.append(form);

  const updatePreview = () => {
    const goal = target.value || null;
    const prio = (priority.value || null) as Priority | null;
    const deadline = deadlineStatus({ target: goal, phases: view.phases }, view.forecast, new Date(now));
    const next = outlookLine({ target: goal, forecast: view.forecast, deadline, priority: prio }, now, 'meta__preview-line');
    preview.replaceChildren(h('span', { class: 'meta__label' }, 'Fica assim: '), next ?? h('span', {}, 'sem prioridade nem meta'));
  };
  priority.addEventListener('change', updatePreview);
  target.addEventListener('input', updatePreview);

  const open = (on: boolean) => {
    form.hidden = !on;
    view_.hidden = on;
    edit.setAttribute('aria-expanded', String(on));
    if (on) {
      form.dataset.editing = 'true';
      updatePreview();
      priority.focus();
    } else {
      delete form.dataset.editing;
      error.hidden = true;
      priority.value = view.priority ?? '';
      target.value = view.target ?? '';
      edit.focus();
    }
  };
  edit.addEventListener('click', () => open(true));
  cancel.addEventListener('click', () => open(false));
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') open(false);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.hidden = true;
    if (target.value && !/^\d{4}-\d{2}-\d{2}$/.test(target.value)) {
      error.textContent = 'Data inválida: use o seletor de data.';
      error.hidden = false;
      return;
    }
    save.disabled = cancel.disabled = true;
    save.textContent = 'Salvando…';
    try {
      await saveMeta(project, view.id, { priority: priority.value || null, target: target.value || null });
      delete form.dataset.editing;
      await onChanged();
    } catch (err) {
      save.disabled = cancel.disabled = false;
      save.textContent = 'Salvar';
      error.textContent = (err as Error).message;
      error.hidden = false;
    }
  });

  if (view.metaDirty) wrap.append(dirtyNotice(project, view, onChanged));
  return wrap;
}

/** "alteração não commitada" e o botão que commita só o arquivo do plano. */
function dirtyNotice(project: string, view: PlanView, onChanged: () => Promise<void>): HTMLElement {
  const button = h('button', { type: 'button', class: 'button button--secondary button--small' }, 'Commitar');
  const error = h('span', { class: 'validate__error', role: 'alert', hidden: true });
  button.addEventListener('click', async () => {
    error.hidden = true;
    button.disabled = true;
    button.textContent = 'Commitando…';
    try {
      await commitMeta(project, view.id);
      await onChanged();
    } catch (err) {
      button.disabled = false;
      button.textContent = 'Commitar';
      error.textContent = (err as Error).message;
      error.hidden = false;
    }
  });
  return h(
    'p',
    { class: 'meta__dirty' },
    h('span', { 'aria-hidden': 'true' }, '● '),
    h('span', {}, 'alteração não commitada em ', h('code', {}, view.path), ' '),
    button,
    ' ',
    error,
  );
}
