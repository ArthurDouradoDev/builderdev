import { ApiError, type ConfigResponse, type UserConfig, desktopBridge, previewRootProjects, saveConfig } from './api';
import { h } from './dom';
import { createLogo } from './icons';
import { showToast } from './overlays';

export interface OnboardingContext {
  config: UserConfig | null;
  defaultRootDir: string;
  onComplete: (updated: ConfigResponse) => void | Promise<void>;
}

export { shouldShowOnboarding } from './shell-model';

/** Remove `?onboarding=1` da barra de endereço sem recarregar a página. */
export function stripOnboardingQuery(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('onboarding')) return;
  url.searchParams.delete('onboarding');
  const next = `${url.pathname}${url.search}${url.hash}`;
  history.replaceState(null, '', next);
}

/** Monta e exibe o modal de primeira abertura para escolha da pasta raiz. */
export function openOnboarding(ctx: OnboardingContext): void {
  const app = document.getElementById('app');
  const host = document.getElementById('onb');
  if (!app || !host) return;

  const bridge = desktopBridge();
  const initialRoot = ctx.config?.rootDir || ctx.defaultRootDir || '~/Desktop/Projetos';

  const input = h('input', {
    id: 'onb-root',
    type: 'text',
    class: 'cfg-input',
    value: initialRoot,
    placeholder: ctx.defaultRootDir || '~/Desktop/Projetos',
    'aria-label': 'Pasta raiz de projetos',
    autocomplete: 'off',
    spellcheck: false,
  }) as HTMLInputElement;

  const errorEl = h('p', { class: 'cfg-error', id: 'onb-error', role: 'alert', hidden: true });
  const pickBtn = bridge
    ? h('button', { type: 'button', class: 'btn sec', id: 'onb-pick' }, 'Escolher pasta…')
    : null;
  const submitBtn = h('button', { type: 'submit', class: 'btn pri', id: 'onb-done' }, 'Abrir Torre de Controle') as HTMLButtonElement;

  const preview = h('div', { class: 'onb-projects', 'aria-live': 'polite' });
  const previewBtn = h('button', { type: 'button', class: 'btn sec' }, 'Prévia dos projetos') as HTMLButtonElement;
  let previewRevision = 0;
  const resetPreview = () => {
    ++previewRevision;
    previewBtn.disabled = false;
    preview.replaceChildren();
  };
  input.addEventListener('input', resetPreview);
  previewBtn.addEventListener('click', async () => {
    const revision = ++previewRevision;
    previewBtn.disabled = true;
    preview.textContent = 'Buscando projetos BuilderDev…';
    try {
      const { projects } = await previewRootProjects(input.value.trim());
      if (revision !== previewRevision) return;
      preview.replaceChildren(h('p', {}, projects.length ? projects.length + ' projetos BuilderDev encontrados' : 'Nenhum projeto BuilderDev encontrado'));
      if (projects.length) preview.append(h('ul', {}, ...projects.map((name) => h('li', {}, name))));
    } catch (err) {
      if (revision === previewRevision) preview.textContent = (err as Error).message;
    } finally {
      if (revision === previewRevision) previewBtn.disabled = false;
    }
  });

  pickBtn?.addEventListener('click', async () => {
    errorEl.hidden = true;
    const chosen = await bridge!.pickFolder();
    if (chosen) { input.value = chosen; resetPreview(); }
  });

  const form = h(
    'form',
    { class: 'onb-form' },
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'onb-root' }, 'Pasta raiz dos projetos'),
      h('div', { class: 'cfg-path-row' }, input, pickBtn),
    ),
    errorEl,
    h('p', { class: 'muted' }, 'Após abrir, confira os repositórios em Projetos e pressione N para capturar sua primeira ideia.'),
    preview,
    h('div', { class: 'onb-foot' }, previewBtn, submitBtn),
  );

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (submitBtn.disabled) return;
    const target = input.value.trim();
    if (!target) {
      errorEl.textContent = 'Informe o caminho da pasta onde ficam os projetos.';
      errorEl.hidden = false;
      input.focus();
      return;
    }

    errorEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Abrindo…';
    let updated: ConfigResponse;
    try {
      updated = await saveConfig({ rootDir: target, onboardingDone: true });
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Abrir Torre de Controle';
      errorEl.textContent = err instanceof ApiError ? err.message : (err as Error).message;
      errorEl.hidden = false;
      input.focus();
      return;
    }
    // A pasta já está salva: fecha o modal agora e deixa a primeira varredura (que pode levar dezenas de
    // segundos com muitos repositórios) carregar o painel em segundo plano, em vez de prender o botão em "Abrindo…".
    stripOnboardingQuery();
    closeOnboarding();
    showToast(`Pasta configurada: ${updated.config.rootDir}`);
    void Promise.resolve(ctx.onComplete(updated)).catch(() => {
      // refreshHome já mostra o aviso de offline quando a varredura falha.
    });
  });

  const card = h(
    'div',
    { class: 'onb-card' },
    h(
      'div',
      { class: 'onb-side' },
      createLogo('logo onb-logo', 'var(--panel2)'),
      h(
        'div',
        { class: 'onb-side-copy' },
        h('b', {}, 'Torre de Controle local'),
        h('p', {}, 'Planos, tarefas, skills e verificações sobre arquivos simples em ', h('span', { class: 'mono' }, '.dev/'), '.'),
      ),
      h('div', { class: 'onb-privacy' }, 'O painel é servido localmente em 127.0.0.1.'),
    ),
    h(
      'div',
      { class: 'onb-main' },
      h('h2', { class: 'onb-title' }, 'Escolha sua pasta de projetos'),
      h(
        'p',
        { class: 'onb-desc' },
        'O BuilderDev lê os repositórios desta pasta para acompanhar entregas, planos e progresso sem alterar seu código.',
      ),
      form,
    ),
  );

  host.replaceChildren(card);
  app.classList.add('onb-open');
  setTimeout(() => input.focus(), 20);
}

/** Fecha o modal de primeira abertura. */
export function closeOnboarding(): void {
  const app = document.getElementById('app');
  app?.classList.remove('onb-open');
  setTimeout(() => document.getElementById('pal-btn')?.focus(), 0);
}
