import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { _electron as electron, chromium } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project, Scan } from '../../src/dashboard/scan';
import {
  computeReorderUpdates,
  filterBoardTasks,
  moveCheck,
  quadOf,
  quadToLevels,
  sortEisenhowerQuadrant,
  sortKanbanCell,
  taskKey,
} from '../../src/dashboard/ui/quadro-model';
import { buildPaletteEntries, filterPaletteEntries, type TaskRecord } from '../../src/dashboard/ui/shell-model';
import { AGENT_ENV } from '../../src/plan/approve';
import { createTask, findTask as readTask } from '../../src/tasks/store';
import { commit, git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');
const prototypeDir = join(process.cwd(), 'prototype');

const cleanupPaths: string[] = [];

afterAll(() => {
  for (const dir of cleanupPaths) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function cleanDesktopEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  delete env.ELECTRON_RUN_AS_NODE;
  for (const key of AGENT_ENV) delete env[key];
  return { ...env, ...extra };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function startPrototypeServer(): Promise<{ server: Server; url: string }> {
  return new Promise((done, fail) => {
    const server = createServer((req, res) => {
      const rawPath = (req.url ?? '/').split('?')[0] ?? '/';
      const file = resolve(prototypeDir, `.${rawPath === '/' ? '/torre/index.html' : rawPath}`);
      if (!file.startsWith(prototypeDir) || !existsSync(file)) {
        res.writeHead(404);
        res.end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') return fail(new Error('invalid address'));
      done({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function makeTask(partial: Partial<TaskRecord> & Pick<TaskRecord, 'id' | 'project' | 'title'>): TaskRecord {
  return {
    status: 'ideia',
    owner: 'humano',
    urgency: 'baixa',
    importance: 'baixa',
    module: null,
    tags: [],
    skills: [],
    plan: null,
    created: '2026-12-01T10:00:00Z',
    updated: '2026-12-01T10:00:00Z',
    body: '',
    ...partial,
  };
}

function makeProject(name: string, priority: 'foco' | 'ativo' | 'proximo' | 'pausado' | 'arquivado'): Project {
  return {
    name,
    path: `C:\\Projetos\\${name}`,
    kind: 'builderdev',
    git: null,
    builderdev: null,
    lastActivity: null,
    alerts: [],
    error: null,
    meta: { projectPriority: priority, goal: null, apetite: null, startedAt: null },
  };
}

function createBdProject(root: string, name: string, priority: 'foco' | 'ativo' | 'pausado'): string {
  const dir = join(root, name);
  mkdirSync(join(dir, '.dev'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(
    join(dir, '.dev', 'builderdev.json'),
    JSON.stringify({
      version: '0.2.0',
      synced: '2026-12-01',
      approval_since: '2026-12-01',
      projectPriority: priority,
      managed: {},
    }),
    'utf8',
  );
  writePlan(dir, 'v1', planSource('v1', [{ id: 'f1' }, { id: 'f2' }]));
  git(dir, 'add', '-A');
  commit(dir, 'chore: init');
  return dir;
}

describe('regras puras do Quadro Tarefas (f4)', () => {
  it('mapeia quadrantes Q1..Q4 corretamente em ambas as direções', () => {
    expect(quadOf({ urgency: 'alta', importance: 'alta' })).toBe(1);
    expect(quadOf({ urgency: 'baixa', importance: 'alta' })).toBe(2);
    expect(quadOf({ urgency: 'alta', importance: 'baixa' })).toBe(3);
    expect(quadOf({ urgency: 'baixa', importance: 'baixa' })).toBe(4);
    expect(quadToLevels(1)).toEqual({ urgency: 'alta', importance: 'alta' });
    expect(quadToLevels(2)).toEqual({ urgency: 'baixa', importance: 'alta' });
    expect(quadToLevels(3)).toEqual({ urgency: 'alta', importance: 'baixa' });
    expect(quadToLevels(4)).toEqual({ urgency: 'baixa', importance: 'baixa' });
  });

  it('aplica todas as regras de movimento §4.3', () => {
    expect(moveCheck({ status: 'pronto', owner: 'humano' }, 'aguardando-validacao', 'humano').ok).toBe(false);
    expect(moveCheck({ status: 'aguardando-validacao', owner: 'agente' }, 'concluida', 'agente').ok).toBe(false);
    expect(moveCheck({ status: 'em-andamento', owner: 'agente' }, 'concluida', 'agente').ok).toBe(false);
    expect(moveCheck({ status: 'em-andamento', owner: 'humano' }, 'concluida', 'humano')).toEqual({
      ok: true,
      start: false,
    });
    expect(moveCheck({ status: 'pronto', owner: 'agente' }, 'em-andamento', 'agente')).toEqual({
      ok: true,
      start: true,
    });
    expect(moveCheck({ status: 'em-andamento', owner: 'humano' }, 'em-andamento', 'agente').ok).toBe(false);
  });

  it('ordena com elo de prioridade (§4.7): foco sobe no Eisenhower e pausado desce em ambos', () => {
    const scan: Scan = {
      root: 'C:\\Projetos',
      scannedAt: '2026-12-03T12:00:00Z',
      durationMs: 1,
      projects: [makeProject('pfoco', 'foco'), makeProject('pativo', 'ativo'), makeProject('ppausado', 'pausado')],
      next: [],
      awaiting: [],
    };
    const tPausado = makeTask({ id: 't1', project: 'ppausado', title: 'Pausada', order: 1 });
    const tAtivo = makeTask({ id: 't2', project: 'pativo', title: 'Ativa', order: 2 });
    const tFoco = makeTask({ id: 't3', project: 'pfoco', title: 'Foco', order: 3 });

    const eisOrder = sortEisenhowerQuadrant([tPausado, tAtivo, tFoco], scan).map((t) => t.id);
    expect(eisOrder).toEqual(['t3', 't2', 't1']);

    const kbOrder = sortKanbanCell([tPausado, tAtivo, tFoco], scan).map((t) => t.id);
    expect(kbOrder).toEqual(['t3', 't2', 't1']);
  });

  it('calcula reordenação na coluna e filtra tarefas + paleta', () => {
    const a = makeTask({ id: 'a', project: 'p1', title: 'Alpha', order: 1, skills: ['design'] });
    const b = makeTask({ id: 'b', project: 'p1', title: 'Beta', order: 2, urgency: 'alta', importance: 'alta' });
    const c = makeTask({ id: 'c', project: 'p1', title: 'Gamma', order: 3, status: 'descartada' });

    const updates = computeReorderUpdates([a, b], b, taskKey(a));
    expect(updates.map((u) => [u.task.id, u.order])).toEqual([
      ['b', 1],
      ['a', 2],
    ]);

    expect(filterBoardTasks([a, b, c], { project: 'todos', quad: 'todos', search: '' }).map((t) => t.id)).toEqual([
      'a',
      'b',
    ]);
    expect(filterBoardTasks([a, b, c], { project: 'todos', quad: '1', search: '' }).map((t) => t.id)).toEqual(['b']);
    expect(filterBoardTasks([a, b, c], { project: 'todos', quad: 'todos', search: 'design' }).map((t) => t.id)).toEqual([
      'a',
    ]);

    const entries = buildPaletteEntries({
      scan: null,
      tasks: [a, b, c],
      rootDir: 'C:\\Projetos',
      theme: 'light',
      railCollapsed: false,
      isDesktop: true,
      onNavigate: () => {},
      onOpenCapture: () => {},
      onToggleRail: () => {},
      onCycleTheme: () => {},
      onRefresh: () => {},
    });
    const matched = filterPaletteEntries(entries, 'alpha');
    expect(matched.some((e) => e.group === 'Tarefas' && e.label === 'Alpha')).toBe(true);
    expect(entries.some((e) => e.label === 'Gamma')).toBe(false);
  });
});

interface BrowserWin {
  document: {
    documentElement: { dataset: Record<string, string> };
    querySelector: (s: string) => {
      getBoundingClientRect: () => { width: number; height: number };
      dispatchEvent: (ev: unknown) => boolean;
    } | null;
    querySelectorAll: (s: string) => ArrayLike<unknown>;
  };
  DataTransfer: new () => unknown;
  DragEvent: new (type: string, init?: { bubbles?: boolean; cancelable?: boolean; dataTransfer?: unknown }) => unknown;
  getComputedStyle: (el: unknown) => { backgroundColor: string; color: string; getPropertyValue: (name: string) => string };
  addEventListener: (ev: string, fn: (e: { violatedDirective: string; blockedURI: string }) => void) => void;
  __csp?: string[];
}

/** Dispara o ciclo HTML5 Drag & Drop (`dragstart -> dragover -> drop -> dragend`) de forma determinística no Electron/Windows. */
async function html5Drag(
  page: { evaluate: <T, A>(fn: (arg: A) => T, arg: A) => Promise<T> },
  srcSel: string,
  dstSel: string,
): Promise<void> {
  const ok = await page.evaluate(
    ({ src, dst }: { src: string; dst: string }) => {
      const w = globalThis as unknown as BrowserWin;
      const source = w.document.querySelector(src);
      const target = w.document.querySelector(dst);
      if (!source || !target) return false;
      const dt = new w.DataTransfer();
      source.dispatchEvent(new w.DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
      target.dispatchEvent(new w.DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      target.dispatchEvent(new w.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      source.dispatchEvent(new w.DragEvent('dragend', { bubbles: true, cancelable: true, dataTransfer: dt }));
      return true;
    },
    { src: srcSel, dst: dstSel },
  );
  expect(ok, `elementos de drag não encontrados: ${srcSel} -> ${dstSel}`).toBe(true);
}

describe('Quadro lado Tarefas no app Electron (E2E f4)', { timeout: 240_000 }, () => {
  it('cobre captura (N), KanBan, Aguardando você (Conferir/Rejeitar/R), Eisenhower, Lista, Gaveta e zero erro CSP/console', async () => {
    expect(existsSync(mainEntry), 'rode npm run build antes do teste').toBe(true);

    const base = mkdtempSync(join(tmpdir(), 'builderdev-f4-ui-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    const dirFoco = createBdProject(rootDir, 'proj-foco', 'foco');
    const dirPausado = createBdProject(rootDir, 'proj-pausado', 'pausado');

    // Entrega fase f1 em proj-foco para testar Revisão em Sequência (R) com tarefa + fase
    commit(dirFoco, 'feat: entrega f1', 'v1/f1');

    // Semear tarefas reais em disco
    createTask(dirFoco, {
      id: 'tarefa-humana-1',
      title: 'Refinar contrato de API',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
      order: 1,
      skills: ['design'],
      body: 'Ajustar schema de entrada.',
    });
    createTask(dirFoco, {
      id: 'tarefa-humana-2',
      title: 'Escrever docs da rota',
      status: 'pronto',
      owner: 'humano',
      urgency: 'baixa',
      importance: 'alta',
      order: 2,
      body: 'Documentar exemplos.',
    });
    createTask(dirFoco, {
      id: 'tarefa-agente-pronta',
      title: 'Gerar testes de fumaça',
      status: 'pronto',
      owner: 'agente',
      urgency: 'alta',
      importance: 'baixa',
    });
    createTask(dirFoco, {
      id: 'tarefa-agente-andamento',
      title: 'Implementar parser',
      status: 'em-andamento',
      owner: 'agente',
      urgency: 'alta',
      importance: 'alta',
    });
    createTask(dirFoco, {
      id: 'tarefa-esperando-aprovar',
      title: 'Validar layout do modal',
      status: 'aguardando-validacao',
      owner: 'agente',
      urgency: 'alta',
      importance: 'alta',
      body: 'Modal ajustado com contraste AA.',
    });
    createTask(dirFoco, {
      id: 'tarefa-esperando-rejeitar',
      title: 'Corrigir filtro de busca',
      status: 'aguardando-validacao',
      owner: 'agente',
      urgency: 'baixa',
      importance: 'alta',
      body: 'Filtro atualizado.',
    });
    createTask(dirFoco, {
      id: 'tarefa-q2-ideia',
      title: 'Planejar telemetria local',
      status: 'ideia',
      owner: 'humano',
      urgency: 'baixa',
      importance: 'alta',
    });
    createTask(dirFoco, {
      id: 'tarefa-q3-humana',
      title: 'Atualizar ícones SVG',
      status: 'ideia',
      owner: 'humano',
      urgency: 'alta',
      importance: 'baixa',
    });
    createTask(dirFoco, {
      id: 'tarefa-q4-descartar',
      title: 'Ideia antiga sem uso',
      status: 'ideia',
      owner: 'humano',
      urgency: 'baixa',
      importance: 'baixa',
    });
    createTask(dirPausado, {
      id: 'tarefa-pausada',
      title: 'Manutenção legado',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
      order: 1,
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }, null, 2),
      'utf8',
    );

    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir });
    const app = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    try {
      const page = await app.firstWindow();
      await page.bringToFront();
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await page.addInitScript(() => {
        const w = globalThis as unknown as BrowserWin;
        w.addEventListener('securitypolicyviolation', (e) => {
          w.__csp ??= [];
          w.__csp.push(`${e.violatedDirective}:${e.blockedURI}`);
        });
      });

      // Contador em Agora soma 1 fase entregue + 2 tarefas aguardando = 3
      await page.waitForSelector('#nav-count:not([hidden])');
      await page.waitForFunction(
        () => (globalThis as unknown as { document: { getElementById: (id: string) => { textContent: string } | null } }).document.getElementById('nav-count')?.textContent === '3',
      );

      // Vai para o Quadro (G Q ou clique)
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('#v-quadro.on #q-band');

      // 1. Captura rápida (N) + Ctrl+Enter grava .dev/tasks/<slug>.md em disco
      await page.keyboard.press('n');
      await page.waitForSelector('.app.cap-open #cap-title');
      await page.fill('#cap-title', 'Criar atalho de exportacao');
      await page.click('#cap-details summary');
      await page.fill('#cap-desc', 'Exportar resumo em markdown.');
      await page.selectOption('#cap-proj', 'proj-foco');
      await page.selectOption('#cap-status', 'pronto');
      await page.selectOption('#cap-quad', 'alta-alta');
      await page.keyboard.press('Control+Enter');
      await page.waitForFunction(() => document.activeElement?.id === 'cap-title');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.app:not(.cap-open)');
      await page.waitForSelector('[data-card="criar-atalho-de-exportacao"]');
      const createdDisk = readTask(dirFoco, 'criar-atalho-de-exportacao');
      expect(createdDisk.title).toBe('Criar atalho de exportacao');
      expect(createdDisk.status).toBe('pronto');
      expect(createdDisk.urgency).toBe('alta');
      expect(createdDisk.importance).toBe('alta');

      // 2. KanBan: elo §4.7 (projeto pausado tem classe .dim e fica abaixo na célula)
      const pausedCard = page.locator('[data-drop="pronto"] [data-card="tarefa-pausada"]');
      expect(await pausedCard.getAttribute('class')).toMatch(/\bdim\b/);
      const prontoOrder = await page
        .locator('[data-drop="pronto"] [data-card]')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-card')));
      expect(prontoOrder[prontoOrder.length - 1]).toBe('tarefa-pausada');

      // 3. KanBan: drag entre colunas (humano pronto -> em-andamento)
      await html5Drag(page, '[data-card="tarefa-humana-1"]', '[data-drop="em-andamento"]');
      await page.waitForSelector('[data-drop="em-andamento"] [data-card="tarefa-humana-1"]');
      expect(readTask(dirFoco, 'tarefa-humana-1').status).toBe('em-andamento');

      // 4. KanBan: reordenação dentro da mesma coluna grava `order` em disco
      await html5Drag(
        page,
        '[data-drop="pronto"] [data-card="tarefa-humana-2"]',
        '[data-drop="pronto"] [data-card="criar-atalho-de-exportacao"]',
      );
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('Posição ajustada');
      });
      const reorderedDisk = readTask(dirFoco, 'tarefa-humana-2');
      expect(typeof reorderedDisk.order).toBe('number');

      // 5. KanBan: bloqueio agente em-andamento -> concluida
      await html5Drag(page, '[data-card="tarefa-agente-andamento"]', '[data-drop="concluida"]');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('conferência');
      });
      expect(await page.textContent('#toast-t')).toContain('conferência');
      expect(readTask(dirFoco, 'tarefa-agente-andamento').status).toBe('em-andamento');

      // 6. KanBan: bloqueio de soltar card na faixa #q-band
      await html5Drag(page, '[data-card="tarefa-humana-1"]', '#q-band');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('Só um agente põe uma tarefa');
      });
      expect(await page.textContent('#toast-t')).toContain('Só um agente põe uma tarefa em Aguardando você');
      expect(readTask(dirFoco, 'tarefa-humana-1').status).toBe('em-andamento');

      // 7. KanBan: mover tarefa de agente para em-andamento pede confirmação (showAsk)
      await html5Drag(page, '[data-card="tarefa-agente-pronta"]', '[data-drop="em-andamento"]');
      await page.waitForSelector('.app.ask-open #ask-ok');
      expect(await page.textContent('#ask-t')).toContain('Marcar como em andamento');
      await page.click('#ask-ok');
      await page.waitForSelector('[data-drop="em-andamento"] [data-card="tarefa-agente-pronta"]');
      expect(await page.textContent('#toast-t')).toContain('Movida para Em andamento');
      expect(readTask(dirFoco, 'tarefa-agente-pronta').status).toBe('em-andamento');

      // 8. Faixa Aguardando você: Conferir -> concluida em disco
      await page.click('[data-review-seq]');
      await page.click('[data-seq-approve="tarefa-esperando-aprovar"]');
      await page.waitForSelector('[data-drop="concluida"] [data-card="tarefa-esperando-aprovar"]');
      expect(readTask(dirFoco, 'tarefa-esperando-aprovar').status).toBe('concluida');

      // 9. Faixa Aguardando você: Rejeitar com motivo -> em-andamento + rejectionReason
      await page.click('[data-seq-reject="tarefa-esperando-rejeitar"]');
      await page.waitForSelector('.app.ask-open #ask-in');
      await page.fill('#ask-in', 'Falta cobrir busca com acentos');
      await page.click('#ask-ok');
      await page.waitForSelector('[data-drop="em-andamento"] [data-card="tarefa-esperando-rejeitar"]');
      const rejectedDisk = readTask(dirFoco, 'tarefa-esperando-rejeitar');
      expect(rejectedDisk.status).toBe('em-andamento');
      expect(rejectedDisk.rejectionReason).toBe('Falta cobrir busca com acentos');

      // 10. Na sequência só resta a fase entregue v1/f1
      await page.waitForSelector('.app.drawer-open [data-seq-approve-phase="v1/f1"]');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.app:not(.drawer-open)');

      // 11. Gaveta de detalhe + Promover para plano
      await page.click('[data-card="tarefa-humana-1"]');
      await page.waitForSelector('.app.drawer-open [data-promote-task="tarefa-humana-1"]');
      await page.click('[data-promote-task="tarefa-humana-1"]');
      await page.waitForSelector('#v-plano.on');
      expect(existsSync(join(dirFoco, '.dev', 'plans', 'tarefa-humana-1.md'))).toBe(true);

      // Volta para o Quadro e testa Paleta Ctrl K com tarefa real
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('#v-quadro.on [data-qmode="eis"]');
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.app.pal-open #pal-q');
      await page.fill('#pal-q', 'Escrever docs da rota');
      await page.waitForSelector('#pal-list button:has-text("Escrever docs da rota")');
      await page.keyboard.press('Escape');

      // 12. Visão Eisenhower: elo foco/pausado, drag entre quadrantes e lotes Q2/Q3/Q4
      await page.click('[data-qmode="eis"]');
      await page.waitForSelector('#v-quadro .eis');

      // Em Q1: proj-foco sobe acima de proj-pausado (que tem .dim)
      const q1Order = await page
        .locator('[data-qdrop="1"] .er[data-card]')
        .evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-card'), dim: e.classList.contains('dim') })));
      const pausedIdx = q1Order.findIndex((x) => x.id === 'tarefa-pausada');
      expect(pausedIdx).toBeGreaterThan(0);
      expect(q1Order[pausedIdx]?.dim).toBe(true);

      // Drag entre quadrantes (Q2 -> Q1) altera urgency/importance sem alterar status
      const statusBeforeEis = readTask(dirFoco, 'tarefa-humana-2').status;
      await html5Drag(page, '[data-qdrop="2"] [data-card="tarefa-humana-2"]', '[data-qdrop="1"]');
      await page.waitForSelector('[data-qdrop="1"] [data-card="tarefa-humana-2"]');
      const movedEis = readTask(dirFoco, 'tarefa-humana-2');
      expect(movedEis.urgency).toBe('alta');
      expect(movedEis.importance).toBe('alta');
      expect(movedEis.status).toBe(statusBeforeEis);

      // Lotes Q2 Planejar, Q3 Delegar, Q4 Arquivar
      await page.click('[data-eis-plan]');
      await page.waitForSelector('[data-eis-plan]', { state: 'detached' });
      expect(readTask(dirFoco, 'tarefa-q2-ideia').status).toBe('pronto');

      await page.click('[data-eis-delegate]');
      await page.click('#ask-ok');
      await page.waitForSelector('[data-eis-delegate]', { state: 'detached' });
      expect(readTask(dirFoco, 'tarefa-q3-humana').owner).toBe('agente');

      await page.click('[data-eis-archive]');
      await page.waitForSelector('[data-eis-archive]', { state: 'detached' });
      expect(readTask(dirFoco, 'tarefa-q4-descartar').status).toBe('descartada');

      // 13. Visão Lista: edição inline de dono/quadrante e ações em lote
      await page.click('[data-qmode="lista"]');
      await page.waitForSelector('#v-quadro table.lt');

      await page.selectOption('select[data-lquad="tarefa-q2-ideia"]', '1');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('Quadrante Q1');
      });
      const q2Inline = readTask(dirFoco, 'tarefa-q2-ideia');
      expect(q2Inline.urgency).toBe('alta');
      expect(q2Inline.importance).toBe('alta');

      await page.selectOption('select[data-lowner="tarefa-q2-ideia"]', 'agente');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('Responsável atualizado para Agente');
      });
      expect(readTask(dirFoco, 'tarefa-q2-ideia').owner).toBe('agente');

      // Seleção em lote -> mudar quadrante para Q3
      await page.check('input[data-lsel="tarefa-q2-ideia"]');
      await page.waitForSelector('#v-quadro .bulk');
      await page.selectOption('[data-bulk="quad"]', '3');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as {
          document: { getElementById: (id: string) => { textContent: string | null } | null };
        };
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('para Q3');
      });
      const q2Bulk = readTask(dirFoco, 'tarefa-q2-ideia');
      expect(q2Bulk.urgency).toBe('alta');
      expect(q2Bulk.importance).toBe('baixa');

      // Sem erros de console, página ou CSP
      const cspViolations = await page.evaluate(() => (globalThis as unknown as BrowserWin).__csp ?? []);
      expect(cspViolations).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('paridade visual claro e escuro nas 3 visões contra prototype/torre/index.html', async () => {
    const proto = await startPrototypeServer();
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f4-parity-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    const dir = createBdProject(rootDir, 'demo', 'foco');
    createTask(dir, { id: 't-wait', title: 'Entrega aguardando', status: 'aguardando-validacao', owner: 'agente' });
    createTask(dir, { id: 't-run', title: 'Tarefa em andamento', status: 'em-andamento', owner: 'humano', urgency: 'alta', importance: 'alta' });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }, null, 2),
      'utf8',
    );

    const browser = await chromium.launch();
    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir });
    const app = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });

    try {
      const protoPage = await browser.newPage({ viewport: { width: 1280, height: 820 } });
      const appPage = await app.firstWindow();
      await appPage.setViewportSize({ width: 1280, height: 820 });
      await appPage.waitForSelector('.nav button[data-go="quadro"]');
      await appPage.click('.nav button[data-go="quadro"]');
      // A janela responde antes da primeira varredura terminar: espera a faixa com a tarefa aguardando da fixture.
      await appPage.waitForSelector('#v-quadro.on #q-band:not(.empty)');

      const modes = ['raias', 'eis', 'lista'] as const;
      const themes = ['light', 'dark'] as const;

      for (const theme of themes) {
        await appPage.evaluate((t) => {
          const w = globalThis as unknown as {
            document: { documentElement: { dataset: Record<string, string> }; getElementById: (id: string) => { dataset: Record<string, string> } | null };
          };
          w.document.documentElement.dataset.theme = t;
          const a = w.document.getElementById('app');
          if (a) a.dataset.theme = t;
        }, theme);

        for (const mode of modes) {
          await protoPage.goto(`${proto.url}/torre/index.html?view=quadro&qmode=${mode}&theme=${theme}&study=0`, {
            waitUntil: 'domcontentloaded',
          });
          await protoPage.waitForSelector('#v-quadro.on #quadro-stage');

          await appPage.click(`[data-qmode="${mode}"]`);
          await appPage.waitForSelector('#v-quadro.on #quadro-stage');

          // O protótipo anima a troca de tema; compare só depois que ambos atingirem o token final.
          const themeSettled = () => {
            const w = globalThis as unknown as BrowserWin;
            const node = w.document.querySelector('#app');
            if (!node) return false;
            const hex = w.getComputedStyle(node).getPropertyValue('--bg').trim();
            const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
            if (!match) return false;
            const expected = `rgb(${parseInt(match[1]!, 16)}, ${parseInt(match[2]!, 16)}, ${parseInt(match[3]!, 16)})`;
            return w.getComputedStyle(node).backgroundColor === expected;
          };
          await protoPage.waitForFunction(themeSettled);
          await appPage.waitForFunction(themeSettled);

          const probe = (m: string) => {
            const w = globalThis as unknown as BrowserWin;
            const stageSel = m === 'raias' ? '#v-quadro .board' : m === 'eis' ? '#v-quadro .eis' : '#v-quadro table.lt';
            const band = w.document.querySelector('#v-quadro #q-band');
            const stage = w.document.querySelector(stageSel);
            const appNode = w.document.querySelector('#app');
            return {
              bandBg: band ? w.getComputedStyle(band).backgroundColor : '',
              appBg: appNode ? w.getComputedStyle(appNode).backgroundColor : '',
              stageWidth: stage ? Math.round(stage.getBoundingClientRect().width) : 0,
              hasBand: Boolean(band),
              hasStage: Boolean(stage),
            };
          };

          const protoMetrics = await protoPage.evaluate(probe, mode);
          const appMetrics = await appPage.evaluate(probe, mode);

          expect(appMetrics.hasBand).toBe(true);
          expect(appMetrics.hasStage).toBe(true);
          expect(appMetrics.appBg).toBe(protoMetrics.appBg);
          expect(appMetrics.bandBg).toBe(protoMetrics.bandBg);
          expect(appMetrics.stageWidth).toBeGreaterThan(600);
        }
      }
    } finally {
      await browser.close();
      await app.close();
      await new Promise<void>((done) => proto.server.close(() => done()));
    }
  });
});
