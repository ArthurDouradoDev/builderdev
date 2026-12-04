import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from 'playwright';
import { afterAll, describe, expect, it } from 'vitest';
import type { PlanSummary } from '../../src/dashboard/builderdev';
import type { Project } from '../../src/dashboard/scan';
import { buildTimelineModel, reviewItems } from '../../src/dashboard/ui/projects-model';
import { AGENT_ENV } from '../../src/plan/approve';
import { createTask } from '../../src/tasks/store';
import { git, planSource, useIsolatedGit, writePlan } from '../helpers/repo';

useIsolatedGit();

const require = createRequire(import.meta.url);
const electronExecutable = require('electron') as string;
const mainEntry = join(process.cwd(), 'dist', 'desktop', 'main.cjs');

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

function makePlan(partial: Partial<PlanSummary> = {}): PlanSummary {
  return {
    id: 'v1',
    title: 'Plano v1',
    created: '2026-11-01',
    priority: 'alta',
    target: '2026-11-28',
    forecast: null,
    deadline: 'atrasado',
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

function makeLateProjectWithoutForecast(): Project {
  const plan = makePlan();
  return {
    name: 'torre-app',
    path: 'C:\\Projetos\\torre-app',
    kind: 'builderdev',
    git: null,
    builderdev: {
      plans: [plan],
      currentPlan: 'v1',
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
    lastActivity: '2026-12-03T10:00:00Z',
    alerts: [],
    error: null,
    meta: {
      projectPriority: 'foco',
      goal: 'Fechar f5',
      apetite: 2,
      startedAt: '2026-11-05',
    },
  };
}

interface BrowserWin {
  location: { origin: string };
  fetch: (
    url: string,
    init?: { method?: string; headers?: Record<string, string>; body?: string },
  ) => Promise<{ status: number; json: () => Promise<unknown> }>;
  document: {
    querySelector: (s: string) => {
      getAttribute: (k: string) => string | null;
      getBoundingClientRect: () => { top: number; height: number; width: number };
    } | null;
    querySelectorAll: (s: string) => unknown[];
    getElementById: (id: string) => { value?: string } | null;
  };
  getComputedStyle: (el: unknown) => { borderTopLeftRadius: string; marginTop: string };
}

describe('QA f5 · regressões e caminhos negativos do Quadro lado Projetos', () => {
  const nowMs = Date.parse('2026-12-03T12:00:00Z');

  it('regressão: projeto atrasado sem forecast exibe overrun vermelho até hoje na Linha do tempo e sem "(—)" na Revisão', () => {
    const proj = makeLateProjectWithoutForecast();

    const tl = buildTimelineModel([proj], nowMs);
    const row = tl.rows[0]!;
    expect(row.overrun).not.toBeNull();
    expect(row.overrun?.deltaDays).toBe(5);

    const rev = reviewItems([proj], { foco: 2, ativo: 3 }, new Set(), nowMs);
    expect(rev).toHaveLength(1);
    expect(rev[0]!.why).not.toContain('(—)');
  });

  it('regressão UI + segurança: grupo Depois sem colisão de .later, busca limpa ao abrir Tarefas, e API /meta bloqueia sem token e não persiste health', async () => {
    const base = mkdtempSync(join(tmpdir(), 'builderdev-f5-qa-'));
    cleanupPaths.push(base);
    const configDir = join(base, 'config');
    const rootDir = join(base, 'projetos');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(rootDir, { recursive: true });

    const dir = join(rootDir, 'torre-app');
    mkdirSync(join(dir, '.dev'), { recursive: true });
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(
      join(dir, '.dev', 'builderdev.json'),
      JSON.stringify(
        {
          version: '0.2.0',
          synced: '2026-12-01',
          approval_since: '2026-12-01',
          projectPriority: 'foco',
          goal: 'Fechar f5',
          apetite: 2,
          startedAt: '2026-11-20',
          managed: {},
        },
        null,
        2,
      ),
      'utf8',
    );
    writePlan(dir, 'v1', planSource('v1', [{ id: 'f1' }, { id: 'f2' }]));
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'chore: init');

    createTask(dir, {
      id: 't-1',
      title: 'Revisar contraste',
      status: 'pronto',
      owner: 'humano',
      urgency: 'alta',
      importance: 'alta',
    });

    writeFileSync(
      join(configDir, 'config.json'),
      JSON.stringify({ rootDir, onboardingDone: true, theme: 'light', railCollapsed: false }, null, 2),
      'utf8',
    );

    const app = await electron.launch({
      executablePath: electronExecutable,
      args: [mainEntry],
      env: cleanDesktopEnv({ BUILDERDEV_CONFIG_DIR: configDir }),
    });

    try {
      const page = await app.firstWindow();
      await page.setViewportSize({ width: 1320, height: 860 });

      await page.waitForSelector('.nav button[data-go="quadro"]');
      await page.click('.nav button[data-go="quadro"]');
      await page.waitForSelector('#v-quadro.on [data-qside="projetos"]');
      await page.click('[data-qside="projetos"]');
      await page.waitForSelector('#v-quadro.side-proj .pboard');

      // 1. Segurança: POST /api/projects/:name/meta sem token é recusado (403) e health nunca é escrito em .dev/builderdev.json
      const sec = await page.evaluate(async () => {
        const w = globalThis as unknown as BrowserWin;
        const origin = w.location.origin;
        const noTok = await w.fetch(`${origin}/api/projects/torre-app/meta`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectPriority: 'pausado' }),
        });
        const tok = w.document.querySelector('meta[name="builderdev-token"]')?.getAttribute('content') ?? '';
        const withHealth = await w.fetch(`${origin}/api/projects/torre-app/meta`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-BuilderDev-Token': tok },
          body: JSON.stringify({ projectPriority: 'foco', health: { kind: 'fake', label: 'Fake' } }),
        });
        return { noTokStatus: noTok.status, withHealthStatus: withHealth.status };
      });
      expect(sec.noTokStatus).toBe(403);
      expect(sec.withHealthStatus).toBe(200);
      const savedJson = JSON.parse(readFileSync(join(dir, '.dev', 'builderdev.json'), 'utf8')) as Record<string, unknown>;
      expect('health' in savedJson).toBe(false);

      // 2. Regressão visual (§4.7): cabeçalho do grupo Depois não pode herdar border-radius/margin-top da classe global .later
      const grpGeom = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        const agora = w.document.querySelector('.pgrp.agora');
        const depois = w.document.querySelector('.pgrp.depois');
        const ds = depois ? w.getComputedStyle(depois) : null;
        return {
          agoraTop: agora ? Math.round(agora.getBoundingClientRect().top) : -1,
          depoisTop: depois ? Math.round(depois.getBoundingClientRect().top) : -1,
          depoisRadius: ds?.borderTopLeftRadius ?? '',
          depoisMarginTop: ds?.marginTop ?? '',
        };
      });
      expect(grpGeom.depoisRadius).toBe('0px');
      expect(grpGeom.depoisMarginTop).toBe('0px');
      expect(grpGeom.depoisTop).toBe(grpGeom.agoraTop);

      // 3. Regressão UX: filtrar por nome do projeto no lado Projetos e clicar no card abre Tarefas sem vazar o filtro de busca
      await page.fill('#q-search', 'torre-app');
      await page.click('[data-pcard="torre-app"]');
      await page.waitForSelector('#v-quadro:not(.side-proj) #q-proj');
      const tasksState = await page.evaluate(() => {
        const w = globalThis as unknown as BrowserWin;
        return {
          searchValue: w.document.getElementById('q-search')?.value ?? '',
          visibleCards: w.document.querySelectorAll('#v-quadro [data-card]').length,
        };
      });
      expect(tasksState.searchValue).toBe('');
      expect(tasksState.visibleCards).toBe(1);
    } finally {
      await app.close();
    }
  }, 45_000);
});
