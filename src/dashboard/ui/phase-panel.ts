import { checklistItems } from '../../plan/checklist';
import { auditNoteExample } from '../../plan/gates';
import { formatDuration } from '../../plan/pace';
import type { CommitRef, PhaseNotes, PhaseView, VerifyRecord } from './api';
import { STATUS_LABEL, ago } from './cards';
import { h, markdown } from './dom';
import { STATUS_ICON } from './graph';

type TabKey = 'code' | 'interface' | 'tests';
const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'code', label: 'Código' },
  { key: 'interface', label: 'Interface' },
  { key: 'tests', label: 'Testes' },
];

/** Aba escolhida por último; vale para a próxima fase aberta, se ela tiver a aba. */
let lastTab: TabKey = 'code';

/**
 * Painel lateral da fase, em ordem fixa: Objetivo, abas Código/Interface/Testes (só as que existem), arquivos,
 * verificação, Validação visual (instruções, sem caixas de marcar), outras seções do corpo e commit.
 */
export function renderPhasePanel(plan: string, phase: PhaseView, now: number, actions?: PhaseActions): HTMLElement {
  const titleId = `phase-title-${phase.id}`;
  const deps = phase.dependsOn.length ? `depende de ${phase.dependsOn.join(', ')}` : 'sem dependências';
  const waiting = phase.status !== 'concluida' && phase.status !== 'entregue' && phase.blockedBy.length ? ` · aguarda ${phase.blockedBy.join(', ')}` : '';
  const delivered = phase.status === 'concluida' || phase.status === 'entregue';
  const took = delivered && phase.durationDays !== null ? ` · levou ${formatDuration(phase.durationDays)}` : '';
  const branch = phase.elsewhere ? ` · entregue na branch ${phase.elsewhere}` : '';

  const panel = h(
    'aside',
    { class: 'phase', 'aria-labelledby': titleId, 'data-phase': phase.id },
    h(
      'header',
      { class: 'phase__head' },
      h(
        'p',
        { class: 'phase__meta' },
        h('span', { class: `status status--${phase.status}` }, h('span', { class: 'status__icon', 'aria-hidden': 'true' }, STATUS_ICON[phase.status]), STATUS_LABEL[phase.status]),
        h('span', { class: 'phase__deps' }, `${deps}${waiting}${took}${branch}`),
      ),
      h('h2', { class: 'phase__title', id: titleId, tabindex: -1 }, h('span', { class: 'phase__id' }, phase.id), ` · ${phase.title || 'sem título'}`),
    ),
  );

  if (phase.status === 'entregue') panel.append(validationBlock(plan, phase, now, actions));

  if (phase.missingBody) {
    panel.append(h('p', { class: 'phase__note' }, `O plano não tem o bloco "## ${phase.id} · …" no corpo; só os campos do YAML aparecem aqui.`));
  }

  panel.append(block('Objetivo', phase.sections.objective === null ? missing('Objetivo') : markdown(phase.sections.objective, 'phase__objective')));

  const tabs = TABS.filter((t) => phase.sections[t.key] !== null);
  if (tabs.length) panel.append(tabBlock(phase, tabs));

  panel.append(
    block(
      'Arquivos',
      phase.files.length
        ? h('ul', { class: 'files' }, ...phase.files.map((f) => h('li', {}, h('code', {}, f))))
        : h('p', { class: 'phase__empty' }, 'nenhum arquivo em files'),
    ),
  );

  if (phase.outOfScope.length) panel.append(outOfScopeBlock(phase.outOfScope));

  panel.append(block('Verificação', verifyResult(phase, now), phase.verify.length
    ? h('ol', { class: 'commands' }, ...phase.verify.map((c) => h('li', {}, h('code', {}, c))))
    : h('p', { class: 'phase__empty' }, 'nenhum comando em verify')));

  panel.append(
    block(
      'Validação visual',
      phase.sections.visualValidation === null ? missing('Validação visual') : markdown(phase.sections.visualValidation, 'md--steps'),
    ),
  );

  for (const extra of phase.extraSections) {
    if (extra.markdown.trim()) panel.append(block(extra.title, markdown(extra.markdown)));
  }

  panel.append(block('Commit', commitBlock(plan, phase, now)));
  return panel;
}

/** Ações de escrita da fase entregue; sem elas, o painel mostra só os comandos do terminal. */
export interface PhaseActions {
  approve(phase: string): Promise<void>;
  reject(phase: string, motivo: string): Promise<void>;
}

/**
 * Tela de aprovação da fase entregue: as notas do commit (com `Validado:`), os arquivos fora do escopo, os itens do
 * checklist que ficam para o humano e os botões Aprovar e Rejeitar. Rejeitar pede o motivo antes de enviar. O erro do
 * servidor aparece junto dos botões.
 */
function validationBlock(plan: string, phase: PhaseView, now: number, actions: PhaseActions | undefined): HTMLElement {
  const when = phase.deliveredAt ? ` ${ago(phase.deliveredAt, now)}` : '';
  const human = phase.sections.visualValidation === null ? [] : checklistItems(phase.sections.visualValidation).filter((i) => i.owner === 'humano');
  const block = h(
    'section',
    { class: 'validate', 'aria-labelledby': `validate-title-${phase.id}` },
    h('h3', { class: 'validate__title', id: `validate-title-${phase.id}` }, `Entregue${when}, aguardando a sua validação`),
  );

  if (phase.missingAudits.length) {
    block.append(h('p', { class: 'validate__audit-warning' }, `Falta resultado de auditoria para ${phase.missingAudits.join(', ')} no commit de entrega.`));
  }
  const notes = notesList(phase.notes);
  block.append(notes ?? h('p', { class: 'phase__empty' }, 'O commit de entrega não traz notas.'));
  if (phase.notes.validated === undefined && notes) block.append(h('p', { class: 'phase__empty' }, 'sem a linha Validado: no commit'));

  if (phase.outOfScope.length) {
    block.append(
      h('p', { class: 'validate__label' }, 'Fora do escopo declarado'),
      h('ul', { class: 'files' }, ...phase.outOfScope.map((f) => h('li', {}, h('code', {}, f)))),
    );
  }

  block.append(h('p', { class: 'validate__label' }, human.length ? `Para você conferir (${human.length})` : 'Para você conferir'));
  block.append(
    human.length
      ? h('ol', { class: 'validate__checks' }, ...human.map((item) => h('li', {}, markdown(item.text, 'validate__check'))))
      : h('p', { class: 'phase__empty' }, 'Nenhum item (humano) na Validação visual.'),
  );

  if (!actions) {
    block.append(
      h('p', { class: 'phase__hint' }, 'Aprove no seu terminal: ', h('code', {}, `builderdev approve ${plan}/${phase.id}`), ' (ou reject com o motivo).'),
    );
    return block;
  }

  const error = h('p', { class: 'validate__error', role: 'alert', hidden: true });
  const approve = h('button', { type: 'button', class: 'button' }, 'Aprovar');
  const reject = h('button', { type: 'button', class: 'button button--secondary' }, 'Rejeitar');
  const buttons = h('div', { class: 'validate__actions' }, approve, reject);

  const motivoId = `reject-motivo-${phase.id}`;
  const motivo = h('textarea', { id: motivoId, class: 'validate__motivo', rows: 3, 'aria-required': 'true', maxlength: 2000 });
  const send = h('button', { type: 'submit', class: 'button button--danger' }, 'Rejeitar com este motivo');
  const cancel = h('button', { type: 'button', class: 'button button--secondary' }, 'Cancelar');
  const form = h(
    'form',
    { class: 'validate__reject', hidden: true },
    h('label', { for: motivoId, class: 'validate__label' }, 'Motivo da rejeição (vai para a nota de retomada da IA)'),
    motivo,
    h('div', { class: 'validate__actions' }, send, cancel),
  );

  const busy = (on: boolean, label?: HTMLButtonElement, text?: string) => {
    for (const b of [approve, reject, send, cancel]) b.disabled = on;
    if (label && text) label.textContent = text;
  };
  const fail = (err: unknown) => {
    error.textContent = (err as Error).message || 'o servidor recusou';
    error.hidden = false;
  };

  approve.addEventListener('click', async () => {
    error.hidden = true;
    busy(true, approve, 'Aprovando…');
    try {
      await actions.approve(phase.id);
    } catch (err) {
      busy(false, approve, 'Aprovar');
      fail(err);
    }
  });
  reject.addEventListener('click', () => {
    error.hidden = true;
    form.hidden = false;
    buttons.hidden = true;
    form.dataset.editing = 'true';
    motivo.focus();
  });
  cancel.addEventListener('click', () => {
    form.hidden = true;
    buttons.hidden = false;
    delete form.dataset.editing;
    reject.focus();
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    error.hidden = true;
    if (!motivo.value.trim()) {
      fail(new Error('Diga o motivo: a IA lê isto ao retomar a fase.'));
      motivo.focus();
      return;
    }
    busy(true, send, 'Rejeitando…');
    try {
      delete form.dataset.editing;
      await actions.reject(phase.id, motivo.value);
    } catch (err) {
      form.dataset.editing = 'true';
      busy(false, send, 'Rejeitar com este motivo');
      fail(err);
    }
  });

  block.append(buttons, form, error);
  return block;
}

/** Arquivos que os commits da fase mexeram e que o plano não lista em `files`. */
function outOfScopeBlock(files: string[]): HTMLElement {
  return block(
    'Fora do escopo',
    h('p', { class: 'phase__hint' }, 'Mexidos pelos commits desta fase, mas fora dos arquivos que o plano declara.'),
    h('ul', { class: 'files' }, ...files.map((f) => h('li', {}, h('code', {}, f)))),
  );
}

function block(title: string, ...content: Node[]): HTMLElement {
  return h('section', { class: 'phase__block' }, h('h3', { class: 'phase__label' }, title), ...content);
}

function missing(section: string): HTMLElement {
  return h('p', { class: 'phase__empty' }, `sem "${section}" no plano`);
}

/** Abas no padrão WAI-ARIA: setas trocam de aba, Tab vai para o conteúdo. */
function tabBlock(phase: PhaseView, tabs: typeof TABS): HTMLElement {
  const initial = tabs.find((t) => t.key === lastTab) ?? tabs[0]!;
  const list = h('div', { class: 'tabs__list', role: 'tablist', 'aria-label': 'Escopo da fase' });
  const panels: HTMLElement[] = [];
  const buttons: HTMLButtonElement[] = [];

  const activate = (index: number, focus: boolean) => {
    buttons.forEach((b, i) => {
      const on = i === index;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      panels[i]!.hidden = !on;
    });
    lastTab = tabs[index]!.key;
    if (focus) buttons[index]!.focus();
  };

  tabs.forEach((tab, i) => {
    const tabId = `tab-${phase.id}-${tab.key}`;
    const panelId = `tabpanel-${phase.id}-${tab.key}`;
    const button = h('button', { type: 'button', class: 'tabs__tab', role: 'tab', id: tabId, 'aria-controls': panelId }, tab.label);
    button.addEventListener('click', () => activate(i, false));
    button.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        activate(e.key === 'Home' ? 0 : tabs.length - 1, true);
      } else if (step) {
        e.preventDefault();
        activate((i + step + tabs.length) % tabs.length, true);
      }
    });
    buttons.push(button);
    list.append(button);
    const content = markdown(phase.sections[tab.key]!);
    panels.push(h('div', { class: 'tabs__panel', role: 'tabpanel', id: panelId, 'aria-labelledby': tabId, tabindex: 0 }, content));
  });

  const el = h('section', { class: 'phase__block tabs' }, list, ...panels);
  activate(tabs.indexOf(initial), false);
  return el;
}

function verifyResult(phase: PhaseView, now: number): HTMLElement {
  const v: VerifyRecord | null = phase.lastVerify;
  if (!v) {
    return h('p', { class: 'verify verify--none' }, phase.status === 'concluida' ? 'nenhum resultado registrado' : 'ainda não rodou nesta fase');
  }
  const failed = v.result === 'falhou';
  const what = failed ? 'falhou' : v.result === 'sem-mudanca' ? 'aprovado, sem mudança desde então' : 'aprovado';
  const when = v.at ? new Date(v.at) : null;
  const el = h(
    'p',
    { class: `verify ${failed ? 'verify--falhou' : 'verify--ok'}` },
    h('span', { class: 'verify__icon', 'aria-hidden': 'true' }, failed ? '✕' : '✓'),
    h('span', {}, `último verify: ${what}`),
    when ? h('time', { class: 'verify__when', datetime: v.at, title: when.toLocaleString('pt-BR') }, ` · ${ago(v.at, now)} (${when.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })})`) : null,
  );
  const details = [
    failed && v.command ? `comando que falhou: ${v.command}` : '',
    v.durationMs !== null ? `duração: ${(v.durationMs / 1000).toFixed(1)} s` : '',
    v.log ? `log: ${v.log}` : '',
  ].filter(Boolean);
  if (!details.length) return el;
  return h('div', {}, el, h('p', { class: 'verify__details' }, details.join(' · ')));
}

/** Rótulos das notas do commit (NOTE_PREFIXES em src/plan/notes.ts, que lê arquivos e não entra no bundle). */
const NOTE_LABELS: Array<{ key: keyof PhaseNotes; label: string }> = [
  { key: 'done', label: 'Feito' },
  { key: 'deviations', label: 'Desvios' },
  { key: 'pending', label: 'Pendente' },
  { key: 'validated', label: 'Validado' },
  { key: 'audit', label: 'Auditoria' },
];

/** Notas da fase; `null` quando não há nenhuma. */
function notesList(notes: PhaseNotes): HTMLElement | null {
  const rows = NOTE_LABELS.filter(({ key }) => notes[key]);
  if (!rows.length) return null;
  return h(
    'dl',
    { class: 'notes' },
    ...rows.flatMap(({ key, label }) => [h('dt', { class: `notes__label notes__label--${key}` }, label), h('dd', { class: 'notes__text' }, notes[key])]),
  );
}

function commitBlock(plan: string, phase: PhaseView, now: number): HTMLElement {
  if (phase.commits.length) {
    const approvals = phase.approvals.length
      ? [h('p', { class: 'phase__hint' }, 'Aprovação'), h('ul', { class: 'commits' }, ...phase.approvals.map((c) => commitItem(c, now)))]
      : [];
    // Na fase entregue, as notas já estão na tela de aprovação, no topo do painel.
    return h('div', {}, phase.status === 'entregue' ? null : notesList(phase.notes), h('ul', { class: 'commits' }, ...phase.commits.map((c) => commitItem(c, now))), ...approvals);
  }
  const audit = phase.gates.length ? `${auditNoteExample(phase.gates)}\n\n` : '';
  const message = `${phase.commitMsg ?? '(sem commit_msg no YAML)'}\n\n${audit}Plan-Step: ${plan}/${phase.id}`;
  return h('div', {}, h('p', { class: 'phase__hint' }, 'Mensagem sugerida'), h('pre', { class: 'commit-msg' }, h('code', {}, message)));
}

export function commitItem(c: CommitRef, now: number): HTMLElement {
  const date = c.date ? new Date(c.date) : null;
  return h(
    'li',
    { class: 'commit' },
    h('code', { class: 'commit__hash', title: c.hash }, c.short),
    h('span', { class: 'commit__subject' }, c.subject || '(commit não encontrado no repositório)'),
    date ? h('time', { class: 'commit__date', datetime: c.date, title: date.toLocaleString('pt-BR') }, ago(c.date, now)) : null,
  );
}
