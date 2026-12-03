import { describe, expect, it } from 'vitest';
import type { Project, Scan } from '../../src/dashboard/scan';
import { activeShellView, parseRoute, routeHash } from '../../src/dashboard/ui/router';
import {
  buildBreadcrumbs,
  buildPaletteEntries,
  countDirtyProjects,
  filterPaletteEntries,
  normalizeConfigSection,
  partitionSidebarProjects,
  projectDotState,
  projectInitials,
  resolveTheme,
  shouldShowOnboarding,
  workspaceSubtitle,
} from '../../src/dashboard/ui/shell-model';
import { defaultUserConfig } from '../../src/user-config';

function makeProject(partial: Partial<Project> & Pick<Project, 'name' | 'kind'>): Project {
  return {
    path: `C:\\Projetos\\${partial.name}`,
    git: null,
    builderdev: null,
    lastActivity: null,
    alerts: [],
    error: null,
    ...partial,
  };
}

describe('router da Torre de Controle', () => {
  it('resolve todas as vistas da Torre e mantém compatibilidade com #/p/...', () => {
    expect(parseRoute('')).toEqual({ view: 'agora' });
    expect(parseRoute('#/')).toEqual({ view: 'agora' });
    expect(parseRoute('#/home')).toEqual({ view: 'agora' });
    expect(parseRoute('#/agora')).toEqual({ view: 'agora' });
    expect(parseRoute('#/quadro')).toEqual({ view: 'quadro' });
    expect(parseRoute('#/carteira')).toEqual({ view: 'carteira' });
    expect(parseRoute('#/plano')).toEqual({ view: 'plano' });
    expect(parseRoute('#/planos')).toEqual({ view: 'plano' });
    expect(parseRoute('#/agentes')).toEqual({ view: 'agentes' });
    expect(parseRoute('#/capacidades')).toEqual({ view: 'capacidades' });
    expect(parseRoute('#/memoria')).toEqual({ view: 'memoria' });
    expect(parseRoute('#/config')).toEqual({ view: 'config' });
    expect(parseRoute('#/config/runners')).toEqual({ view: 'config', section: 'runners' });
    expect(parseRoute('#/desconhecida')).toEqual({ view: 'agora' });

    expect(parseRoute('#/p/com%20espaco')).toEqual({ view: 'project', name: 'com espaco' });
    expect(parseRoute('#/p/com%20espaco/meu-plano')).toEqual({
      view: 'plan',
      name: 'com espaco',
      plan: 'meu-plano',
      phase: null,
    });
    expect(parseRoute('#/p/com%20espaco/meu-plano/f2')).toEqual({
      view: 'plan',
      name: 'com espaco',
      plan: 'meu-plano',
      phase: 'f2',
    });
  });

  it('serializa routeHash e calcula activeShellView', () => {
    expect(routeHash({ view: 'agora' })).toBe('#/');
    expect(routeHash({ view: 'config', section: 'atalhos' })).toBe('#/config/atalhos');
    expect(routeHash({ view: 'project', name: 'meu app' })).toBe('#/p/meu%20app');
    expect(routeHash({ view: 'plan', name: 'meu app', plan: 'v5', phase: 'f2' })).toBe('#/p/meu%20app/v5/f2');

    expect(activeShellView({ view: 'project', name: 'x' })).toBe('carteira');
    expect(activeShellView({ view: 'plan', name: 'x', plan: 'p', phase: null })).toBe('plano');
    expect(activeShellView({ view: 'config' })).toBe('config');
  });
});

describe('helpers da casca Superfície', () => {
  it('resolveTheme respeita claro, escuro e sistema', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('auto', true)).toBe('dark');
    expect(resolveTheme('auto', false)).toBe('light');
  });

  it('gera breadcrumbs dinâmicos por rota', () => {
    expect(buildBreadcrumbs({ view: 'agora' })).toEqual([{ label: 'Agora', current: true }]);
    expect(buildBreadcrumbs({ view: 'config' })).toEqual([{ label: 'Configurações', current: true }]);
    expect(buildBreadcrumbs({ view: 'project', name: 'betterdev' })).toEqual([
      { label: 'Carteira', route: { view: 'carteira' } },
      { label: 'betterdev', current: true },
    ]);
    expect(buildBreadcrumbs({ view: 'plan', name: 'betterdev', plan: 'v5', phase: 'f2' })).toEqual([
      { label: 'Carteira', route: { view: 'carteira' } },
      { label: 'betterdev', route: { view: 'project', name: 'betterdev' } },
      { label: 'v5', mono: true, current: true },
    ]);
  });

  it('classifica projetos na barra lateral, iniciais, pontos de estado e sujeira git', () => {
    const waiting = makeProject({
      name: 'betterdev',
      kind: 'builderdev',
      git: {
        branch: 'main',
        detached: false,
        lastCommit: null,
        changes: { modified: 2, untracked: 1, oldestMtime: null, newestMtime: null },
        ahead: 0,
        behind: 0,
        commitsLast7Days: 3,
        lastActivity: null,
      },
      builderdev: {
        plans: [],
        currentPlan: 'v5',
        active: null,
        next: [],
        outOfScope: [],
        note: null,
        lastVerify: null,
        memory: { knowledge: 0, bugs: 0, repeated: 0 },
        sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
        pace: null,
        awaiting: [{ plan: 'v5', phase: 'f1', title: 'Casca', deliveredAt: '2026-12-03T10:00:00Z', humanChecks: 1 }],
        auditGaps: [],
        lostTrailers: [],
      },
    });
    const paused = makeProject({
      name: 'antigo-repo',
      kind: 'builderdev',
      alerts: [{ severity: 'info', code: 'parado', message: 'parado há 20 dias' }],
    });
    const onlyGit = makeProject({ name: 'somente-git', kind: 'git' });

    expect(projectDotState(waiting)).toBe('e');
    expect(projectDotState(paused)).toBe('');
    expect(projectInitials('betterdev')).toBe('Be');
    expect(projectInitials('nucleo-rf')).toBe('Nu');
    expect(workspaceSubtitle('C:\\Users\\dev\\Desktop\\Projetos')).toBe('Projetos · local');
    expect(countDirtyProjects([waiting, paused, onlyGit])).toBe(1);
    expect(partitionSidebarProjects([waiting, paused, onlyGit])).toEqual({
      primary: [waiting],
      paused: [paused],
    });
  });

  it('paleta pesquisa telas, projetos e planos reais sem acentos', () => {
    const scan: Scan = {
      root: 'C:\\Projetos',
      scannedAt: '2026-12-03T12:00:00Z',
      durationMs: 10,
      next: [],
      awaiting: [],
      projects: [
        makeProject({
          name: 'nucleo-rf',
          kind: 'builderdev',
          builderdev: {
            plans: [
              {
                id: 'v2-rqual',
                title: 'Importação de medições',
                created: '2026-12-01',
                priority: 'alta',
                target: null,
                forecast: null,
                deadline: 'sem-meta',
                lastStep: null,
                phases: [],
                done: 1,
                total: 3,
                counts: { concluida: 1, ativa: 1, entregue: 0, bloqueada: 0, pendente: 1 },
                lintErrors: 0,
                error: null,
              },
            ],
            currentPlan: 'v2-rqual',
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
        }),
      ],
    };

    const entries = buildPaletteEntries({
      scan,
      rootDir: 'C:\\Projetos',
      theme: 'light',
      railCollapsed: false,
      isDesktop: false,
      onNavigate: () => {},
      onOpenCapture: () => {},
      onToggleRail: () => {},
      onCycleTheme: () => {},
      onRefresh: () => {},
    });

    expect(entries.some((e) => e.label === 'Ir para Configurações')).toBe(true);
    expect(entries.some((e) => e.label.includes('nucleo-rf'))).toBe(true);
    expect(entries.some((e) => e.label.includes('v2-rqual'))).toBe(true);

    const byAccent = filterPaletteEntries(entries, 'medicoes');
    expect(byAccent.some((e) => e.id === 'plan-nucleo-rf-v2-rqual')).toBe(true);

    const byConfig = filterPaletteEntries(entries, 'configuracoes');
    expect(byConfig.some((e) => e.id === 'view-config')).toBe(true);
  });

  it('shouldShowOnboarding e normalizeConfigSection tratam bordas', () => {
    const cfg = defaultUserConfig();
    expect(shouldShowOnboarding(cfg, '')).toBe(true);
    expect(shouldShowOnboarding({ ...cfg, onboardingDone: true }, '')).toBe(false);
    expect(shouldShowOnboarding({ ...cfg, onboardingDone: true }, '?onboarding=1')).toBe(true);
    expect(normalizeConfigSection('runners')).toBe('runners');
    expect(normalizeConfigSection('inexistente')).toBe('geral');
  });
});
