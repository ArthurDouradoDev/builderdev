import {
  ApiError,
  type ConfigResponse,
  type EditorKind,
  type TerminalKind,
  type ThemeMode,
  type UserConfig,
  type UserConfigPatch,
  desktopBridge,
  saveConfig,
  savePricing,
} from './api';
import { h } from './dom';
import { showToast } from './overlays';
import type { Route } from './router';
import { type ConfigSection, normalizeConfigSection } from './shell-model';

export type { ConfigSection };
export { CONFIG_SECTIONS, normalizeConfigSection } from './shell-model';

export interface ConfigPageContext {
  config: UserConfig;
  defaultRootDir: string;
  activeProjectName: string | null;
  activeSection?: string;
  onThemePreview: (mode: ThemeMode) => void;
  onConfigUpdated: (res: ConfigResponse, rootChanged: boolean) => void | Promise<void>;
  onNavigate: (route: Route) => void;
}

/** Renderiza a página de Configurações fiel ao protótipo Superfície, ligada a `/api/config` e à ponte Electron. */
export function renderConfigPage(ctx: ConfigPageContext): HTMLElement {
  const bridge = desktopBridge();
  let current = ctx.config;
  let activeSection = normalizeConfigSection(ctx.activeSection);

  const navButtons = new Map<ConfigSection, HTMLButtonElement>();
  const sectionEls = new Map<ConfigSection, HTMLElement>();

  const makeNavBtn = (sec: ConfigSection, label: string) => {
    const btn = h(
      'button',
      {
        type: 'button',
        'data-sec': sec,
        'aria-current': sec === activeSection ? 'true' : 'false',
      },
      label,
    );
    btn.addEventListener('click', () => {
      activeSection = sec;
      for (const [key, b] of navButtons) b.setAttribute('aria-current', String(key === sec));
      sectionEls.get(sec)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    navButtons.set(sec, btn);
    return btn;
  };

  const nav = h(
    'nav',
    { class: 'cfg-nav', id: 'cfg-nav', 'aria-label': 'Seções' },
    h('div', { class: 'lbl' }, 'App'),
    makeNavBtn('geral', 'Geral'),
    makeNavBtn('runners', 'Runners e Custos'),
    makeNavBtn('atalhos', 'Atalhos'),
    h('div', { class: 'sep', 'aria-hidden': 'true' }),
    h('div', { class: 'lbl' }, ctx.activeProjectName ? `Projeto · ${ctx.activeProjectName}` : 'Projeto'),
    makeNavBtn('mcp', 'MCP local e Prioridade'),
    makeNavBtn('fluxo', 'Fluxo e verificação'),
  );

  // ---- Seção Geral ----
  const rootInput = h('input', {
    id: 'cfg-root',
    type: 'text',
    class: 'cfg-input',
    value: current.rootDir,
    placeholder: ctx.defaultRootDir,
    'aria-label': 'Caminho da pasta de projetos',
    autocomplete: 'off',
    spellcheck: false,
  }) as HTMLInputElement;
  const rootErr = h('p', { class: 'cfg-error', id: 'cfg-root-err', role: 'alert', hidden: true });
  const rootSaveBtn = h('button', { type: 'submit', class: 'btn sec sm', id: 'cfg-root-save' }, 'Salvar') as HTMLButtonElement;
  const rootPickBtn = bridge
    ? h('button', { type: 'button', class: 'btn sec sm', id: 'cfg-root-pick' }, 'Escolher pasta…')
    : null;

  const persist = async (patch: UserConfigPatch, successMessage?: string, errTarget?: HTMLElement): Promise<boolean> => {
    if (errTarget) errTarget.hidden = true;
    try {
      const rootBefore = current.rootDir;
      const res = await saveConfig(patch);
      current = res.config;
      const rootChanged = patch.rootDir !== undefined && res.config.rootDir !== rootBefore;
      await ctx.onConfigUpdated(res, rootChanged);
      if (successMessage) showToast(successMessage);
      return true;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : (err as Error).message;
      if (errTarget) {
        errTarget.textContent = msg;
        errTarget.hidden = false;
      } else {
        showToast(msg);
      }
      return false;
    }
  };

  const rootForm = h(
    'form',
    { class: 'cfg-path-form' },
    h('div', { class: 'cfg-path-row' }, rootInput, rootSaveBtn, rootPickBtn),
    rootErr,
  );
  rootForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const val = rootInput.value.trim();
    if (!val) {
      rootErr.textContent = 'Informe uma pasta válida.';
      rootErr.hidden = false;
      return;
    }
    rootSaveBtn.disabled = true;
    await persist({ rootDir: val }, 'Pasta de projetos atualizada', rootErr);
    rootInput.value = current.rootDir;
    rootSaveBtn.disabled = false;
  });

  rootPickBtn?.addEventListener('click', async () => {
    const picked = await bridge!.pickFolder();
    if (!picked) return;
    rootInput.value = picked;
    await persist({ rootDir: picked }, `Pasta atualizada: ${picked}`, rootErr);
    rootInput.value = current.rootDir;
  });

  // Tema: Claro · Escuro · Sistema
  const themeButtons: Array<{ mode: ThemeMode; label: string }> = [
    { mode: 'light', label: 'Claro' },
    { mode: 'dark', label: 'Escuro' },
    { mode: 'auto', label: 'Sistema' },
  ];
  const themeGroup = h(
    'div',
    { class: 'theme', role: 'group', 'aria-label': 'Tema' },
    ...themeButtons.map(({ mode, label }) => {
      const btn = h(
        'button',
        {
          type: 'button',
          'data-theme': mode,
          'aria-pressed': current.theme === mode ? 'true' : 'false',
        },
        label,
      );
      btn.addEventListener('click', async () => {
        ctx.onThemePreview(mode);
        await persist({ theme: mode }, `Tema: ${label}`);
      });
      return btn;
    }),
  );

  // Limites de WIP
  const wipFoco = h('input', {
    id: 'cfg-wip-foco',
    type: 'number',
    class: 'cfg-num',
    min: 1,
    max: 20,
    step: 1,
    value: current.wipLimit.foco,
    'aria-label': 'Limite de projetos em Foco',
  }) as HTMLInputElement;
  const wipAtivo = h('input', {
    id: 'cfg-wip-ativo',
    type: 'number',
    class: 'cfg-num',
    min: 1,
    max: 20,
    step: 1,
    value: current.wipLimit.ativo,
    'aria-label': 'Limite de projetos em Ativo',
  }) as HTMLInputElement;
  const wipErr = h('p', { class: 'cfg-error', id: 'cfg-wip-err', role: 'alert', hidden: true });
  const wipSave = async () => {
    const foco = Number(wipFoco.value);
    const ativo = Number(wipAtivo.value);
    if (!Number.isInteger(foco) || foco < 1 || !Number.isInteger(ativo) || ativo < 1) {
      wipErr.textContent = 'Limites de WIP devem ser inteiros maiores ou iguais a 1.';
      wipErr.hidden = false;
      return;
    }
    await persist({ wipLimit: { foco, ativo } }, `Limites de WIP: Foco ${foco}, Ativo ${ativo}`, wipErr);
  };
  const wipBtn = h('button', { type: 'button', class: 'btn sec sm', id: 'cfg-wip-save' }, 'Aplicar');
  wipBtn.addEventListener('click', () => void wipSave());
  for (const inp of [wipFoco, wipAtivo]) {
    inp.addEventListener('change', () => void wipSave());
  }

  // Editor e terminal
  const editorSelect = h(
    'select',
    { class: 'select', id: 'cfg-editor', 'aria-label': 'Editor preferido' },
    h('option', { value: 'code' }, 'VS Code'),
    h('option', { value: 'cursor' }, 'Cursor'),
    h('option', { value: 'zed' }, 'Zed'),
  ) as HTMLSelectElement;
  editorSelect.value = current.editor;
  editorSelect.addEventListener('change', () => {
    void persist({ editor: editorSelect.value as EditorKind }, `Editor: ${editorSelect.selectedOptions[0]?.textContent ?? editorSelect.value}`);
  });

  const terminalSelect = h(
    'select',
    { class: 'select', id: 'cfg-terminal', 'aria-label': 'Terminal preferido' },
    h('option', { value: 'wt' }, 'Windows Terminal'),
    h('option', { value: 'powershell' }, 'PowerShell'),
  ) as HTMLSelectElement;
  terminalSelect.value = current.terminal;
  terminalSelect.addEventListener('change', () => {
    void persist({ terminal: terminalSelect.value as TerminalKind }, `Terminal: ${terminalSelect.selectedOptions[0]?.textContent ?? terminalSelect.value}`);
  });

  const autoLaunchRow = bridge
    ? settingRow(
        'Iniciar com o Windows',
        'Abre a Torre de Controle minimizada/pronta ao entrar no sistema.',
        (() => {
          const sw = h('input', {
            type: 'checkbox',
            class: 'switch',
            id: 'cfg-autolaunch',
            'aria-label': 'Iniciar com o Windows',
          }) as HTMLInputElement;
          sw.checked = current.openAtLogin;
          sw.addEventListener('change', async () => {
            try {
              const res = await bridge.setAutoLaunch(sw.checked);
              current = { ...current, openAtLogin: res.openAtLogin };
              showToast(res.openAtLogin ? 'Início automático ativado' : 'Início automático desativado');
            } catch (err) {
              sw.checked = current.openAtLogin;
              showToast((err as Error).message);
            }
          });
          return sw;
        })(),
      )
    : null;

  const secGeral = h(
    'section',
    { class: 'card cfg-sec', 'data-sec': 'geral' },
    h('h2', {}, 'Geral'),
    h('p', {}, 'Onde o BuilderDev procura repositórios e como o painel se comporta.'),
    settingRow(
      'Pasta de projetos',
      'Repositórios Git dentro desta pasta aparecem automaticamente na Torre.',
      rootForm,
    ),
    settingRow('Tema', 'Sistema acompanha o claro ou escuro do sistema operacional.', themeGroup),
    settingRow(
      'Limites de WIP',
      'Quantos projetos cabem ao mesmo tempo nas colunas Foco e Ativo do Portfólio.',
      h(
        'div',
        { class: 'cfg-wip-wrap' },
        h(
          'div',
          { class: 'cfg-wip-group' },
          h('label', { class: 'cfg-wip-field', for: 'cfg-wip-foco' }, h('span', {}, 'Foco'), wipFoco),
          h('label', { class: 'cfg-wip-field', for: 'cfg-wip-ativo' }, h('span', {}, 'Ativo'), wipAtivo),
          wipBtn,
        ),
        wipErr,
      ),
    ),
    settingRow(
      'Editor e terminal',
      'Atalhos rápidos para abrir repositórios e fases no app desktop.',
      h('div', { class: 'cfg-pair' }, editorSelect, terminalSelect),
    ),
    autoLaunchRow,
  );
  sectionEls.set('geral', secGeral);

  // ---- Seção Runners e Custos (Fase 2) ----
  const disabledBtn = (label: string) =>
    h('button', { type: 'button', class: 'btn sec sm', disabled: true, title: 'Chega na Fase 2' }, label);

  const modelInput = h('input', { type: 'text', required: true, placeholder: 'ID do modelo', 'aria-label': 'ID do modelo' }) as HTMLInputElement;
  const priceInputs = ['Entrada', 'Saída', 'Leitura de cache', 'Criação de cache'].map((label) => h('input', { type: 'number', min: '0', step: 'any', required: true, placeholder: label, 'aria-label': `${label} em US$ por milhão` }) as HTMLInputElement);
  const priceError = h('p', { role: 'alert' });
  const priceForm = h('form', { class: 'cfg-pricing' }, modelInput, ...priceInputs, h('button', { type: 'submit', class: 'btn sec sm' }, 'Salvar preço'), priceError);
  priceForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const [input, output, cacheRead, cacheCreation] = priceInputs.map((field) => Number(field.value));
    if (!modelInput.value.trim() || priceInputs.some((field) => !field.value || !Number.isFinite(Number(field.value)) || Number(field.value) < 0)) { priceError.textContent = 'Informe o modelo e quatro preços não negativos.'; return; }
    void savePricing({ ...current.pricing, [modelInput.value.trim()]: { input: input!, output: output!, cacheRead: cacheRead!, cacheCreation: cacheCreation! } }).then(async (res) => {
      current = res.config; priceError.textContent = ''; await ctx.onConfigUpdated(res, false); showToast('Preço salvo');
    }).catch((err: Error) => { priceError.textContent = err.message; });
  });

  const secRunners = h(
    'section',
    { class: 'card cfg-sec', 'data-sec': 'runners' },
    h('h2', {}, 'Runners e Custos (ACP / OAuth / BYOK)'),
    h('p', {}, 'Conectores de execução pelo painel chegam na Fase 2. Na Fase 1, use seus agentes no terminal com o CLI e hooks.'),
    settingRow(
      'Claude Code via ACP',
      'Adaptador @agentclientprotocol/claude-agent-acp para delegação e retomada pelo painel.',
      h('span', { class: 'tag' }, 'Chega na Fase 2'),
    ),
    settingRow(
      'Codex CLI via ACP / app-server',
      'Adaptador @agentclientprotocol/codex-acp para execução e retomada de threads.',
      h('span', { class: 'tag' }, 'Chega na Fase 2'),
    ),
    settingRow(
      'Gemini CLI',
      'Suporte nativo gemini --acp.',
      h('span', { class: 'tag' }, 'Chega na Fase 2'),
    ),
    settingRow(
      'Sign in with ChatGPT (OAuth oficial)',
      'Usa sua assinatura ChatGPT Plus/Pro em ferramentas locais sem API key.',
      disabledBtn('Conectar conta'),
    ),
    settingRow(
      'Tabela de preços local',
      'US$ por milhão de tokens. Preços locais substituem a tabela padrão; cache criado considera 5 minutos.',
      priceForm,
    ),
  );
  sectionEls.set('runners', secRunners);

  // ---- Seção Atalhos ----
  const secAtalhos = h(
    'section',
    { class: 'card cfg-sec', 'data-sec': 'atalhos' },
    h('h2', {}, 'Atalhos'),
    h('p', {}, 'Funcionam em qualquer tela fora de campos de texto.'),
    settingRow('Recolher ou expandir menu lateral', 'Alterna entre a barra completa (248 px) e o trilho (64 px).', h('span', { class: 'kbd' }, '[')),
    settingRow('Paleta de comandos', 'Busca telas, projetos, planos e ações rápidas.', h('span', { class: 'kbd' }, 'Ctrl K')),
    settingRow('Focar busca da tela atual', 'Vai direto para o campo de filtro.', h('span', { class: 'kbd' }, '/')),
    settingRow('Nova tarefa / ideia rápida', 'Abre o modal de captura rápida.', h('span', { class: 'kbd' }, 'N')),
    settingRow('Abrir próxima entrega para conferência', 'Navega direto para a entrega mais antiga aguardando você.', h('span', { class: 'kbd' }, 'R')),
    settingRow(
      'Navegar (Agora · Quadro · Carteira · Planos · Agentes · Capacidades)',
      'Pressione G e em seguida a letra da tela.',
      h('span', { class: 'mono' }, 'G + A · Q · C · P · E · S'),
    ),
    settingRow('Fechar janelas e painéis', 'Fecha gaveta, paleta, atividade e modais.', h('span', { class: 'kbd' }, 'Esc')),
  );
  sectionEls.set('atalhos', secAtalhos);

  // ---- Seção MCP local e Prioridade ----
  const capBtn = h('button', { type: 'button', class: 'btn sec sm' }, 'Abrir Capacidades →');
  capBtn.addEventListener('click', () => ctx.onNavigate({ view: 'capacidades' }));

  const secMcp = h(
    'section',
    { class: 'card cfg-sec', 'data-sec': 'mcp' },
    h('h2', {}, 'MCP local e Prioridade'),
    h('p', {}, 'Ponte compartilhada entre você e os agentes sobre os arquivos em ', h('span', { class: 'mono' }, '.dev/'), '.'),
    settingRow(
      'Servidor MCP local',
      'Escuta em 127.0.0.1 com aprovação humana bloqueada para agentes.',
      h('span', { class: 'tag' }, 'Chega na Fase 2'),
    ),
    settingRow(
      'Prioridade do projeto (projectPriority)',
      'Gravada em .dev/builderdev.json (foco, ativo, proximo, pausado). Edição no painel entra nas fases f3/f5.',
      h('span', { class: 'tag' }, 'Fase 1 · f3/f5'),
    ),
    settingRow(
      'Skills e papéis',
      'Catálogo unificado de skills e servidores MCP.',
      capBtn,
    ),
  );
  sectionEls.set('mcp', secMcp);

  // ---- Seção Fluxo e verificação ----
  const secFluxo = h(
    'section',
    { class: 'card cfg-sec', 'data-sec': 'fluxo' },
    h('h2', {}, 'Fluxo e verificação'),
    h('p', {}, 'Regras versionadas em ', h('span', { class: 'mono' }, '.dev/builderdev.json'), ' e aplicadas pelos hooks do repositório.'),
    settingRow(
      'Exigir conferência humana',
      'Só o humano conclui: agentes nunca rodam approve, não criam Plan-Approve e não concluem tarefas.',
      h('span', { class: 'tag ok' }, 'Ativo'),
    ),
    settingRow(
      'Exigir portões no commit de entrega',
      'Hook commit-msg confere a nota “Auditoria:” antes de aceitar entregas com gates.',
      h('span', { class: 'tag ok' }, 'Ativo'),
    ),
  );
  sectionEls.set('fluxo', secFluxo);

  const page = h(
    'div',
    { class: 'cfg-view' },
    h(
      'div',
      { class: 'pagehead' },
      h(
        'div',
        {},
        h('h1', {}, 'Configurações'),
        h('p', {}, 'Preferências locais do app, limites de portfólio e regras versionadas em ', h('span', { class: 'mono' }, '.dev/'), '.'),
      ),
    ),
    h('div', { class: 'cfg' }, nav, h('div', { class: 'cfg-body', id: 'cfg-body' }, secGeral, secRunners, secAtalhos, secMcp, secFluxo)),
  );

  if (activeSection !== 'geral') {
    setTimeout(() => sectionEls.get(activeSection)?.scrollIntoView({ behavior: 'auto', block: 'start' }), 0);
  }

  return page;
}

function settingRow(title: string, description: string, control: HTMLElement | null): HTMLElement | null {
  if (!control) return null;
  return h(
    'div',
    { class: 'setting' },
    h('div', {}, h('b', {}, title), description ? h('small', {}, description) : null),
    control,
  );
}
