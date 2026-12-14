import {
  type Project,
  type TaskLevel,
  type TaskOwner,
  type TaskRecord,
  type TaskStatus,
  createTaskApi,
} from './api';
import { h } from './dom';
import { closeOverlays, rememberFocus, showToast } from './overlays';

export interface CaptureContext {
  projects: Project[];
  onCreated: (task: TaskRecord) => void | Promise<void>;
}

let captureContextGetter: (() => CaptureContext) | null = null;
let saving = false;

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  typeof document !== 'undefined' ? (document.getElementById(id) as T | null) : null;

/** Abre o modal de captura rápida (`N` / `+ Capturar`) preenchendo projetos BuilderDev reais. */
export function openCaptureModal(projects: Project[], defaultProject?: string): void {
  if (saving) return;
  const app = byId('app');
  const title = byId<HTMLInputElement>('cap-title');
  const desc = byId<HTMLTextAreaElement>('cap-desc');
  const proj = byId<HTMLSelectElement>('cap-proj');
  const status = byId<HTMLSelectElement>('cap-status');
  const owner = byId<HTMLSelectElement>('cap-owner');
  const quad = byId<HTMLSelectElement>('cap-quad');
  const saveBtn = byId<HTMLButtonElement>('cap-save');
  if (!app || !title || !desc || !proj) return;

  closeOverlays();
  rememberFocus();

  const bdProjects = projects.filter((p) => p.kind === 'builderdev').sort((a, b) => a.name.localeCompare(b.name));
  if (bdProjects.length) {
    proj.replaceChildren(h('option', { value: '', disabled: true }, 'Escolha o projeto'),
      ...bdProjects.map((p) => h('option', { value: p.name }, p.name)));
    proj.disabled = false;
    proj.value =
      defaultProject && bdProjects.some((p) => p.name === defaultProject)
        ? defaultProject : bdProjects.length === 1 ? bdProjects[0]!.name : '';
    if (saveBtn) saveBtn.disabled = false;
  } else {
    proj.replaceChildren(h('option', { value: '' }, 'Nenhum projeto BuilderDev encontrado'));
    proj.disabled = true;
    if (saveBtn) saveBtn.disabled = true;
  }

  title.value = '';
  desc.value = '';
  if (status) status.value = 'ideia';
  if (owner) owner.value = 'humano';
  if (quad) quad.value = 'baixa-baixa';
  const details = byId<HTMLDetailsElement>('cap-details');
  if (details) details.open = false;

  app.classList.add('cap-open');
  setTimeout(() => title.focus(), 20);
}

async function submitCapture(): Promise<void> {
  if (saving) return;
  const titleEl = byId<HTMLInputElement>('cap-title');
  const descEl = byId<HTMLTextAreaElement>('cap-desc');
  const projEl = byId<HTMLSelectElement>('cap-proj');
  const statusEl = byId<HTMLSelectElement>('cap-status');
  const ownerEl = byId<HTMLSelectElement>('cap-owner');
  const quadEl = byId<HTMLSelectElement>('cap-quad');
  const saveBtn = byId<HTMLButtonElement>('cap-save');

  const title = titleEl?.value.trim() ?? '';
  if (!title) {
    showToast('Digite um título para salvar');
    titleEl?.focus();
    return;
  }

  const project = projEl?.value ?? '';
  if (!project) {
    showToast('Selecione o projeto onde deseja salvar');
    projEl?.focus();
    return;
  }

  const rawStatus = statusEl?.value === 'pronto' ? 'pronto' : 'ideia';
  const rawOwner: TaskOwner = ownerEl?.value === 'agente' ? 'agente' : 'humano';
  const [rawUrg, rawImp] = (quadEl?.value ?? 'baixa-baixa').split('-');
  const urgency: TaskLevel = rawUrg === 'alta' ? 'alta' : 'baixa';
  const importance: TaskLevel = rawImp === 'alta' ? 'alta' : 'baixa';
  const body = descEl?.value.trim() ?? '';

  saving = true;
  if (saveBtn) saveBtn.disabled = true;
  const modal = byId('capture-modal');
  const fields = modal?.querySelectorAll<HTMLInputElement>('input, textarea, select');
  fields?.forEach((field) => { field.disabled = true; });

  try {
    const res = await createTaskApi(project, {
      title,
      status: rawStatus as TaskStatus,
      owner: rawOwner,
      urgency,
      importance,
      body: body || undefined,
    });
    if (titleEl) titleEl.value = '';
    if (descEl) descEl.value = '';
    if (statusEl) statusEl.value = 'ideia';
    if (ownerEl) ownerEl.value = 'humano';
    if (quadEl) quadEl.value = 'baixa-baixa';
    await captureContextGetter?.().onCreated(res.task);
    showToast(`Salvo em ${project} · .dev/tasks/${res.task.id}.md`);
  } catch (err) {
    showToast((err as Error).message || 'Não foi possível salvar a tarefa');
  } finally {
    saving = false;
    if (saveBtn) saveBtn.disabled = false;
    fields?.forEach((field) => { field.disabled = false; });
    if (byId('app')?.classList.contains('cap-open')) titleEl?.focus();
  }
}

/** Liga o botão `#cap-save` e o atalho `Ctrl+Enter` quando o modal de captura estiver aberto. */
export function initCaptureModal(getContext: () => CaptureContext): void {
  captureContextGetter = getContext;

  byId('cap-save')?.addEventListener('click', () => {
    void submitCapture();
  });

  document.addEventListener('keydown', (ev) => {
    const app = byId('app');
    if (!app?.classList.contains('cap-open')) return;
    if (ev.key === 'Enter' && !ev.isComposing &&
        (ev.target === byId('cap-title') || ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      void submitCapture();
    }
  });
}
