import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { _electron as electron, chromium } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlanSummary } from '../../src/dashboard/builderdev';
import type { Project } from '../../src/dashboard/scan';
import {
  buildTimelineModel,
  checkWipMove,
  DEFAULT_WIP_LIMIT,
  groupPortfolioColumns,
  reviewItems,
} from '../../src/dashboard/ui/projects-model';
import { AGENT_ENV } from '../../src/plan/approve';
import { readProjectMeta, type ProjectPriority } from '../../src/project-meta';
import { createTask } from '../../src/tasks/store';
import { git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');
const prototypeDir = join(process.cwd(), 'prototype');

const cleanupPaths: string[] = [];

afterAll(() => {
  for (const dir of cleanupPaths) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch {
      // ignora lock transitório no Windows após encerramento do Electron
    }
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

function makePlan(partial: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id: 'v1',
    title: 'Plano v1',
    created: '2026-11-01',
    priority: 'alta',
    target: '2026-12-10',
    forecast: null,
    deadline: 'sem-historico',
    lastStep: null,
    phases: [
      { id: 'f1', title: 'Fase 1', status: 'concluida', blockedBy: [] },
      { id: 'f2', title: 'Fase 2', status: 'ativa', blockedBy: ['f1'] },
    ],
    done: 1,
    total: 2,
    counts: { concluida: 1, entregue: 0, ativa: 1, pendente: 0, bloqueada: 0 },
    lintErrors: 0,
    error: null,
    ...partial,
  };
}

function makeProject(
  name: string,
  priority: ProjectPriority,
  opts: {
    goal?: string | null;
    apetite?: number | null;
    startedAt?: string | null;
    lastActivity?: string | null;
    plan?: PlanSummary;
  } = {},
): Project {
  const plan = opts.plan ?? makePlan();
  return {
    name,
    path: `C:\\Projetos\\${name}`,
    kind: 'builderdev',
    git: null,
    builderdev: {
      plans: [plan],
      currentPlan: plan.id,
      active: null,
      next: [],
      outOfScope: [],
      note: null,
      lastVerify: null,
      memory: { knowledge: 0, bugs: 0, repeated: 0 },
      sync: { project: null, plugin: '0.2.0', recorded: false },
      pace: null,
      awaiting: [],
      auditGaps: [],
      lostTrailers: [],
    },
    lastActivity: opts.lastActivity ?? '2026-12-03T12:00:00Z',
    alerts: [],
    error: null,
    meta: {
      projectPriority: priority,
      goal: opts.goal ?? `Marco de ${name}`,
      apetite: opts.apetite ?? null,
      startedAt: opts.startedAt ?? null,
    },
  };
}

interface CreateProjectOptions {
  priority: ProjectPriority;
  goal?: string;
  apetite?: number;
  startedAt?: string;
  target?: string;
  phases?: Array<{ id: string; title?: string; deps?: string[] }>;
  allConcluded?: boolean;
  commitDateIso?: string;
}

function createBdProject(root: string, name: string, opts: CreateProjectOptions): string {
  const dir = join(root, name);
  mkdirSync(join(dir, '.dev'), { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(
    join(dir, '.dev', 'builderdev.json'),
    JSON.stringify(
      {
        version: '0.2.0',
        synced: '2026-12-01',
        approval_since: '2026-12-01',
        projectPriority: opts.priority,
        ...(opts.goal ? { goal: opts.goal } : {}),
        ...(opts.apetite ? { apetite: opts.apetite } : {}),
        ...(opts.startedAt ? { startedAt: opts.startedAt } : {}),
        managed: {},
      },
      null,
      2,
    ),
    'utf8',
  );
  const phases = opts.phases ?? [{ id: 'f1' }, { id: 'f2' }];
  const extraFront = opts.target ? `target: ${opts.target}\n` : '';
  const src = planSource('v1', phases).replace(/^phases:/m, `created: 2026-11-01\n${extraFront}phases:`);
  writePlan(dir, 'v1', src);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'chore: init');

  if (opts.allConcluded) {
    for (const ph of phases) {
      git(dir, 'commit', '--allow-empty', '-m', `feat: ${ph.id}\n\nPlan-Step: v1/${ph.id}`);
      git(dir, 'commit', '--allow-empty', '-m', `approve: ${ph.id}\n\nPlan-Approve: v1/${ph.id}`);
    }
  }
  return dir;
}

interface BrowserWin {
  __csp?: string[];
  document: {
    querySelector: (s: string) => {
      getBoundingClientRect: () => { width: number; height: number };
      textContent: string | null;
      className: string;
    } | null;
    querySelectorAll: (s: string) => Array<{
      textContent: string | null;
      getAttribute: (k: string) => string | null;
      dataset: Record<string, string | undefined>;
    }>;
    getElementById: (id: string) => { textContent: string | null; dataset: Record<string, string> } | null;
    documentElement: { dataset: Record<string, string> };
  };
  getComputedStyle: (el: unknown) => { backgroundColor: string; borderTopLeftRadius: string; opacity: string };
}

describe('regras puras do Quadro lado Projetos (f5)', () => {
  const nowMs = Date.parse('2026-12-03T12:00:00Z');

  it('agrupa colunas Agora/Depois, calcula WIP e identifica swap quando cheia', () => {
    const projects = [
      makeProject('p-foco-1', 'foco'),
      makeProject('p-foco-2', 'foco'),
      makeProject('p-ativo-1', 'ativo'),
      makeProject('p-prox-1', 'proximo'),
      makeProject('p-paus-1', 'pausado'),
    ];

    const cols = groupPortfolioColumns(projects, DEFAULT_WIP_LIMIT, '');
    expect(cols.map((c) => [c.key, c.all.length, c.full, c.over])).toEqual([
      ['foco', 2, true, false],
      ['ativo', 1, false, false],
      ['proximo', 1, false, false],
      ['pausado', 1, false, false],
    ]);

    const moveToFullFoco = checkWipMove(projects, 'p-ativo-1', 'foco', DEFAULT_WIP_LIMIT);
    expect(moveToFullFoco.needsSwap).toBe(true);
    expect(moveToFullFoco.occupants.map((p) => p.name)).toEqual(['p-foco-1', 'p-foco-2']);
    expect(moveToFullFoco.fallbackTarget).toBe('ativo');

    const moveToFreeAtivo = checkWipMove(projects, 'p-prox-1', 'ativo', DEFAULT_WIP_LIMIT);
    expect(moveToFreeAtivo.needsSwap).toBe(false);
  });

  it('ordena Revisão semanal por gravidade 1..6 conforme §4.7', () => {
    const projects = [
      // sev 6: no limite (forecast == target)
      makeProject('proj-limite', 'ativo', {
        plan: makePlan({ target: '2026-12-10', forecast: '2026-12-10T12:00:00Z' }),
      }),
      // sev 5: na fila com vaga em ativo
      makeProject('proj-fila', 'proximo'),
      // sev 4: pausado há >= 10 dias
      makeProject('proj-pausado', 'pausado', { lastActivity: '2026-11-15T12:00:00Z' }),
      // sev 3: marco entregue
      makeProject('proj-entregue', 'ativo', {
        plan: makePlan({
          phases: [
            { id: 'f1', title: 'F1', status: 'concluida', blockedBy: [] },
            { id: 'f2', title: 'F2', status: 'concluida', blockedBy: ['f1'] },
          ],
          done: 2,
          total: 2,
        }),
      }),
      // sev 2: parado >= 5 dias ocupando vaga em foco
      makeProject('proj-parado', 'foco', { lastActivity: '2026-11-25T12:00:00Z' }),
      // sev 1: atrasado (forecast > target)
      makeProject('proj-atrasado', 'foco', {
        apetite: 2,
        startedAt: '2026-11-10',
        plan: makePlan({ target: '2026-12-05', forecast: '2026-12-12T12:00:00Z' }),
      }),
    ];

    const items = reviewItems(projects, { foco: 2, ativo: 4 }, new Set(), nowMs);
    expect(items.map((it) => [it.project.name, it.severity])).toEqual([
      ['proj-atrasado', 1],
      ['proj-parado', 2],
      ['proj-entregue', 3],
      ['proj-pausado', 4],
      ['proj-fila', 5],
      ['proj-limite', 6],
    ]);

    const afterKeep = reviewItems(projects, { foco: 2, ativo: 4 }, new Set(['proj-parado']), nowMs);
    expect(afterKeep.some((it) => it.project.name === 'proj-parado')).toBe(false);
  });

  it('calcula geometria da Linha do tempo com meta, apetite e estouro vermelho', () => {
    const atrasado = makeProject('alpha', 'foco', {
      startedAt: '2026-11-10',
      apetite: 2,
      plan: makePlan({ target: '2026-12-01', forecast: '2026-12-10T12:00:00Z' }),
    });
    const fila = makeProject('beta', 'proximo', { apetite: 3 });

    const tl = buildTimelineModel([fila, atrasado], nowMs);
    expect(tl.weeks.length).toBeGreaterThan(2);
    expect(tl.todayPct).toBeGreaterThan(0);
    expect(tl.todayPct).toBeLessThan(100);

    const rowAlpha = tl.rows.find((r) => r.project.name === 'alpha')!;
    expect(rowAlpha.hasTrack).toBe(true);
    expect(rowAlpha.segments.length).toBe(2);
    expect(rowAlpha.metaPct).not.toBeNull();
    expect(rowAlpha.appetitePct).not.toBeNull();
    expect(rowAlpha.appetiteOver).toBe(true);
    expect(rowAlpha.overrun).not.toBeNull();
    expect(rowAlpha.overrun!.deltaDays).toBe(9);

    const rowBeta = tl.rows.find((r) => r.project.name === 'beta')!;
    expect(rowBeta.hasTrack).toBe(false);
    expect(rowBeta.emptyLabel).toContain('Na fila');
  });
});

describe('Quadro lado Projetos E2E no app desktop (f5)', { timeout: 240_000 }, () => {
  it('cobre Portfólio (WIP/quem sai + Entrar mesmo assim), Linha do tempo, Revisão e elo com Tarefas', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f5-e2e-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    // 2 projetos em foco (enche limite WIP foco=2)
    const dirFocoA = createBdProject(rootDir, 'alpha', {
      priority: 'foco',
      goal: 'Fechar v1 com métricas',
      apetite: 2,
      startedAt: '2026-11-01',
      target: '2026-11-20',
    });
    const dirFocoB = createBdProject(rootDir, 'beta', {
      priority: 'foco',
      goal: 'Estabilizar fila local',
      apetite: 4,
      startedAt: '2026-11-25',
      target: '2026-12-28',
    });
    // 1 projeto em ativo com marco entregue (aparece na Revisão)
    const dirAtivo = createBdProject(rootDir, 'gamma', {
      priority: 'ativo',
      goal: 'Entregar MVP',
      apetite: 3,
      startedAt: '2026-11-20',
      allConcluded: true,
    });
    // 1 projeto em próximo
    const dirProx = createBdProject(rootDir, 'delta', {
      priority: 'proximo',
      goal: 'Subir próximo serviço',
      apetite: 2,
    });

    // Tarefas em alpha e beta para verificar o elo ao vivo no Eisenhower e KanBan
    createTask(dirFocoA, {
      id: 't-alpha-q1',
      title: 'Tarefa Q1 de alpha',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
    });
    createTask(dirFocoB, {
      id: 't-beta-q1',
      title: 'Tarefa Q1 de beta',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify(
        {
          rootDir,
          onboardingDone: true,
          theme: 'light',
          railCollapsed: false,
          wipLimit: { foco: 2, ativo: 3 },
        },
        null,
        2,
      ),
      'utf8',
    );

    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir });
    const app = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    try {
      const page = await app.firstWindow();
      await page.bringToFront();
      await page.setViewportSize({ width: 1320, height: 860 });
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.evaluate(() => {
        const w = globalThis as unknown as {
          __csp?: string[];
          document: { addEventListener: (ev: string, fn: (e: { violatedDirective: string }) => void) => void };
        };
        w.__csp = [];
        w.document.addEventListener('securitypolicyviolation', (e) => {
          w.__csp?.push(e.violatedDirective);
        });
      });

      // Abre Quadro -> lado Projetos
      await page.waitForSelector('.nav button[data-go="quadro"]');
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('#v-quadro.on [data-qside="projetos"]');
      await page.click('[data-qside="projetos"]');
      await page.waitForSelector('#v-quadro.side-proj .pboard');

      // 1. Confere grupos Agora/Depois, colunas sem cantos arredondados e faixa #p-sum
      const portMeta = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const focoCol = w.document.querySelector('.pcol.foco');
        const depoisGrp = w.document.querySelector('.pgrp.depois');
        const psum = w.document.querySelector('#p-sum');
        return {
          hasAgora: Boolean(w.document.querySelector('.pgrp.agora')),
          hasDepois: Boolean(depoisGrp),
          hasPsum: Boolean(psum && (psum.textContent ?? '').includes('andando')),
          focoRadius: focoCol ? w.getComputedStyle(focoCol).borderTopLeftRadius : '',
        };
      });
      expect(portMeta.hasAgora).toBe(true);
      expect(portMeta.hasDepois).toBe(true);
      expect(portMeta.hasPsum).toBe(true);
      expect(portMeta.focoRadius).toBe('0px');

      // 2. Arrastar delta (próximo) para Foco (cheio 2/2) -> abre "quem sai?" -> troca com beta
      await page.dragAndDrop('[data-pcard="delta"]', '.pcol.foco');
      await page.waitForSelector('#cmenu.on [data-pswap^="delta|beta|foco|"]');
      await page.click('#cmenu.on [data-pswap^="delta|beta|foco|"]');

      await page.waitForSelector('.pcol.foco [data-pcard="delta"]');
      expect(readProjectMeta(dirProx).projectPriority).toBe('foco');
      expect(readProjectMeta(dirFocoB).projectPriority).toBe('ativo');

      // 3. Arrastar gamma (ativo) para Foco (cheio 2/2) -> escolher "Entrar mesmo assim" -> marca excesso em vermelho
      await page.dragAndDrop('[data-pcard="gamma"]', '.pcol.foco');
      await page.waitForSelector('#cmenu.on [data-pswap-force="gamma|foco"]');
      await page.click('#cmenu.on [data-pswap-force="gamma|foco"]');

      await page.waitForSelector('.pcol.foco .lim.over');
      await page.waitForSelector('.pcol.foco .slots i.x');
      expect(readProjectMeta(dirAtivo).projectPriority).toBe('foco');

      // 4. Clicar no card de alpha abre Tarefas filtrado pelo projeto alpha
      await page.click('[data-pcard="alpha"]');
      await page.waitForSelector('#v-quadro:not(.side-proj) #q-proj');
      const selectedProj = await page.$eval('#q-proj', (el) => (el as unknown as { value: string }).value);
      expect(selectedProj).toBe('alpha');

      // Volta para Projetos
      await page.click('[data-qside="projetos"]');
      await page.waitForSelector('#v-quadro.side-proj .pboard');

      // 5. Linha do tempo: barra, meta ◆, apetite ┊ e estouro vermelho sem inline style
      await page.click('[data-pmode="tempo"]');
      await page.waitForSelector('#v-quadro .tl');
      const tlInfo = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return {
          hasAlphaBar: Boolean(w.document.querySelector('[data-tl-bar="alpha"]')),
          hasAlphaMeta: Boolean(w.document.querySelector('[data-tl-meta="alpha"]')),
          hasAlphaApe: Boolean(w.document.querySelector('[data-tl-ape="alpha"]')),
          inlineStyled: w.document.querySelectorAll('#v-quadro [style]').length,
        };
      });
      expect(tlInfo.hasAlphaBar).toBe(true);
      expect(tlInfo.hasAlphaMeta).toBe(true);
      expect(tlInfo.hasAlphaApe).toBe(true);
      expect(tlInfo.inlineStyled).toBe(0);

      // 6. Revisão: ordenação por gravidade e ações reais
      await page.click('[data-pmode="rev"]');
      await page.waitForSelector('#v-quadro .rv');

      const sevs = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return Array.from(w.document.querySelectorAll('#v-quadro .rv')).map((el) => ({
          name: el.getAttribute('data-rv'),
          sev: Number(el.getAttribute('data-rv-sev')),
        }));
      });
      expect(sevs.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < sevs.length; i++) {
        expect(sevs[i]!.sev).toBeGreaterThanOrEqual(sevs[i - 1]!.sev);
      }

      // Ação: Apostar +1 semana em alpha -> incrementa apetite de 2 para 3 em .dev/builderdev.json
      await page.click('[data-pact="bet|alpha"]');
      await page.waitForSelector('#app.ask-open #ask-ok');
      await page.click('#ask-ok');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as BrowserWin;
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('apetite 3 sem');
      });
      expect(readProjectMeta(dirFocoA).apetite).toBe(3);

      // Ação: Novo marco em gamma (entregue) -> grava goal em .dev/builderdev.json
      await page.click('[data-pact="milestone|gamma"]');
      await page.waitForSelector('#app.ask-open #ask-in');
      await page.fill('#ask-in', 'v2 com relatórios semanais');
      await page.click('#ask-ok');
      await page.waitForFunction(() => {
        const w = globalThis as unknown as BrowserWin;
        return (w.document.getElementById('toast-t')?.textContent ?? '').includes('Marco salvo em gamma');
      });
      expect(readProjectMeta(dirAtivo).goal).toBe('v2 com relatórios semanais');

      // 7. Elo ao vivo com Tarefas: pausar alpha no Portfólio -> tarefas de alpha descem esmaecidas no Eisenhower e KanBan
      await page.click('[data-pmode="port"]');
      await page.waitForSelector('[data-pcard="alpha"]');
      await page.locator('[data-pcard="alpha"]').dragTo(page.locator('.pcol.pausado .pch'));
      await page.waitForSelector('.pcol.pausado [data-pcard="alpha"]');
      expect(readProjectMeta(dirFocoA).projectPriority).toBe('pausado');

      // Promover beta de volta para foco (usando Entrar mesmo assim ou menu) para testar foco vs pausado
      await page.click('[data-cmenu="beta"]');
      await page.waitForSelector('#cmenu.on [data-pmove="beta|foco"]');
      await page.click('#cmenu.on [data-pmove="beta|foco"]');
      // Foco ainda tem 2 (delta, gamma), então abre "quem sai?" -> Entrar mesmo assim
      await page.waitForSelector('#cmenu.on [data-pswap-force="beta|foco"]');
      await page.click('#cmenu.on [data-pswap-force="beta|foco"]');
      await page.waitForSelector('.pcol.foco [data-pcard="beta"]');
      expect(readProjectMeta(dirFocoB).projectPriority).toBe('foco');

      // Volta para Tarefas (todos os projetos) e confere Eisenhower + KanBan
      await page.click('[data-qside="tarefas"]');
      await page.waitForSelector('#v-quadro #q-proj');
      await page.selectOption('#q-proj', 'todos');
      await page.waitForSelector('#v-quadro .board');

      // KanBan: tarefa de alpha (pausado) tem classe .dim e vem depois de beta (foco)
      const kanbanCheck = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const cards = Array.from(w.document.querySelectorAll('[data-drop="pronto|humano"] [data-card]'));
        return cards.map((c) => ({
          id: c.getAttribute('data-card'),
          dim: (c.getAttribute('class') ?? '').includes('dim'),
        }));
      });
      expect(kanbanCheck).toEqual([
        { id: 't-beta-q1', dim: false },
        { id: 't-alpha-q1', dim: true },
      ]);

      // Eisenhower: Q1 traz beta (foco) primeiro e alpha (pausado) por último esmaecido
      await page.click('[data-qmode="eis"]');
      await page.waitForSelector('#v-quadro .eis');
      const eisCheck = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const rows = Array.from(w.document.querySelectorAll('[data-qdrop="1"] [data-card]'));
        return rows.map((r) => ({
          id: r.getAttribute('data-card'),
          dim: (r.getAttribute('class') ?? '').includes('dim'),
        }));
      });
      expect(eisCheck).toEqual([
        { id: 't-beta-q1', dim: false },
        { id: 't-alpha-q1', dim: true },
      ]);

      // Zero erro de console, página ou CSP
      const cspViolations = await page.evaluate(() => (globalThis as unknown as BrowserWin).__csp ?? []);
      expect(cspViolations).toEqual([]);
      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('paridade visual claro e escuro nas 3 visões (port, tempo, rev) contra prototype/torre', async () => {
    const proto = await startPrototypeServer();
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f5-parity-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    createBdProject(rootDir, 'demo-foco', {
      priority: 'foco',
      goal: 'Entregar painel',
      apetite: 3,
      startedAt: '2026-11-15',
      target: '2026-12-20',
    });
    createBdProject(rootDir, 'demo-prox', {
      priority: 'proximo',
      goal: 'Próxima aposta',
      apetite: 2,
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }, null, 2),
      'utf8',
    );

    const browser = await chromium.launch();
    const env = cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir });
    const app = await electron.launch({ executablePath: electronExecutable, args: [mainEntry], env });

    const consoleErrors: string[] = [];

    try {
      const protoPage = await browser.newPage({ viewport: { width: 1280, height: 820 } });
      await protoPage.emulateMedia({ reducedMotion: 'reduce' });
      const appPage = await app.firstWindow();
      await appPage.emulateMedia({ reducedMotion: 'reduce' });
      await appPage.setViewportSize({ width: 1280, height: 820 });
      appPage.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      await appPage.evaluate(() => {
        const w = globalThis as unknown as {
          __csp?: string[];
          document: { addEventListener: (ev: string, fn: (e: { violatedDirective: string }) => void) => void };
        };
        w.__csp = [];
        w.document.addEventListener('securitypolicyviolation', (e) => {
          w.__csp?.push(e.violatedDirective);
        });
      });

      await appPage.waitForSelector('.nav button[data-go="quadro"]');
      await appPage.click('.nav button[data-go="quadro"]');
      await appPage.waitForSelector('#v-quadro.on [data-qside="projetos"]');
      await appPage.click('[data-qside="projetos"]');
      await appPage.waitForSelector('#v-quadro.side-proj #p-sum');

      const modes = ['port', 'tempo', 'rev'] as const;
      const themes = ['light', 'dark'] as const;

      for (const theme of themes) {
        await appPage.evaluate((t) => {
          const w = globalThis as unknown as BrowserWin;
          w.document.documentElement.dataset.theme = t;
          const a = w.document.getElementById('app');
          if (a) a.dataset.theme = t;
        }, theme);
        // Aguarda transição CSS de tema (--dur-med) finalizar antes de medir cores computadas
        await appPage.waitForTimeout(260);

        for (const mode of modes) {
          await protoPage.goto(
            `${proto.url}/torre/index.html?view=quadro&side=projetos&pmode=${mode}&theme=${theme}&study=0`,
            { waitUntil: 'domcontentloaded' },
          );
          await protoPage.waitForSelector('#v-quadro.on #quadro-stage');

          await appPage.click(`[data-pmode="${mode}"]`);
          await appPage.waitForSelector('#v-quadro.side-proj #quadro-stage');

          const probe = (m: string) => {
            const w = globalThis as unknown as BrowserWin;
            const stageSel = m === 'port' ? '#v-quadro .pboard' : m === 'tempo' ? '#v-quadro .tl' : '#v-quadro .legend-row';
            const psum = w.document.querySelector('#v-quadro #p-sum');
            const stage = w.document.querySelector(stageSel);
            const appNode = w.document.querySelector('#app');
            const laterCol = w.document.querySelector('#v-quadro .pcol.proximo');
            return {
              appBg: appNode ? w.getComputedStyle(appNode).backgroundColor : '',
              laterBg: laterCol ? w.getComputedStyle(laterCol).backgroundColor : '',
              hasPsum: Boolean(psum),
              hasStage: Boolean(stage),
              stageWidth: stage ? Math.round(stage.getBoundingClientRect().width) : 0,
            };
          };

          const protoMetrics = await protoPage.evaluate(probe, mode);
          const appMetrics = await appPage.evaluate(probe, mode);

          expect(appMetrics.hasPsum).toBe(true);
          expect(appMetrics.hasStage).toBe(true);
          expect(appMetrics.appBg).toBe(protoMetrics.appBg);
          if (mode === 'port') {
            expect(appMetrics.laterBg).toBe(protoMetrics.laterBg);
          }
          expect(appMetrics.stageWidth).toBeGreaterThan(600);
        }
      }

      const cspViolations = await appPage.evaluate(() => (globalThis as unknown as BrowserWin).__csp ?? []);
      expect(cspViolations).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await browser.close();
      await app.close();
      await new Promise<void>((done) => proto.server.close(() => done()));
    }
  });
});
