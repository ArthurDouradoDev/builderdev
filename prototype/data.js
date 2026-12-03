(function (root) {
  'use strict';

  var DAY_MS = 24 * 60 * 60 * 1000;
  var SIMULATED_NOW = Date.parse('2026-11-20T12:45:00-03:00');

  function isoHoursAgo(h) {
    return new Date(SIMULATED_NOW - h * 3600 * 1000).toISOString();
  }

  function isoDaysAgo(d) {
    return new Date(SIMULATED_NOW - d * DAY_MS).toISOString();
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function formatAge(ms) {
    var mins = Math.max(1, Math.floor(ms / 60000));
    if (mins < 60) return mins + ' min';
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + ' h';
    var days = Math.floor(hrs / 24);
    if (days < 60) return days + (days === 1 ? ' dia' : ' dias');
    var months = Math.floor(days / 30);
    if (months < 24) return months + ' meses';
    return Math.floor(days / 365) + ' anos';
  }

  function ago(iso, now) {
    if (!iso) return '';
    var ms = (now || SIMULATED_NOW) - Date.parse(iso);
    if (!isFinite(ms) || ms < 60000) return 'agora';
    return 'há ' + formatAge(ms);
  }

  function formatDuration(days) {
    if (days === null || days === undefined) return '';
    var hours = Math.round(days * 24);
    if (hours < 24) return hours < 1 ? '< 1 h' : hours + ' h';
    var rounded = Math.round(days * 10) / 10;
    return rounded === 1 ? '1 dia' : rounded.toFixed(1).replace('.', ',') + ' dias';
  }

  function formatPace(days) {
    return formatDuration(days) + '/fase';
  }

  function shortDate(day, nowDate) {
    if (!day) return '';
    var parts = day.split('-');
    if (parts.length !== 3) return day;
    var refYear = String((nowDate || new Date(SIMULATED_NOW)).getFullYear());
    return parts[0] === refYear ? parts[2] + '/' + parts[1] : parts[2] + '/' + parts[1] + '/' + parts[0];
  }

  function formatDateBR(day) {
    if (!day) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : day;
  }

  function localDay(date) {
    var d = date || new Date(SIMULATED_NOW);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function daysBetween(fromDay, toDay) {
    var a = Date.parse(fromDay + 'T00:00:00Z') / DAY_MS;
    var b = Date.parse(toDay + 'T00:00:00Z') / DAY_MS;
    return Math.round(b - a);
  }

  function computeForecast(plan, paceDays, nowMs) {
    if (!paceDays || !plan.phases.length) return null;
    var pending = 0;
    var totalDays = 0;
    for (var i = 0; i < plan.phases.length; i++) {
      var st = plan.phases[i].status;
      if (st === 'concluida' || st === 'entregue') continue;
      pending++;
      totalDays += st === 'ativa' ? paceDays * 0.5 : paceDays;
    }
    if (!pending) return null;
    return new Date(nowMs + totalDays * DAY_MS).toISOString();
  }

  function computeDeadline(plan, forecastIso, nowMs) {
    if (plan.phases.length && plan.phases.every(function (p) { return p.status === 'concluida'; })) return 'concluido';
    if (!plan.target) return 'sem-meta';
    var today = localDay(new Date(nowMs));
    if (today > plan.target) return 'atrasado';
    if (plan.phases.length && plan.phases.every(function (p) { return p.status === 'concluida' || p.status === 'entregue'; })) {
      return 'no-prazo';
    }
    if (!forecastIso) return 'sem-historico';
    return localDay(new Date(forecastIso)) > plan.target ? 'em-risco' : 'no-prazo';
  }

  function deadlineLabel(status) {
    var map = {
      concluido: 'concluído',
      'sem-meta': 'sem meta',
      'no-prazo': 'no prazo',
      'em-risco': 'em risco',
      atrasado: 'atrasado',
      'sem-historico': 'sem histórico',
    };
    return map[status] || status;
  }

  /** Agrupa alertas repetidos (ex.: 7 "plano X parado") para manter linhas compactas e legíveis. */
  function groupAlerts(alerts) {
    var list = alerts || [];
    var groups = [];
    var byGroup = Object.create(null);

    function addToGroup(key, severity, groupLabelFn, item) {
      if (!byGroup[key]) {
        byGroup[key] = {
          key: key,
          severity: severity,
          items: [],
          labelFn: groupLabelFn,
        };
        groups.push(byGroup[key]);
      }
      if (severity === 'atencao') byGroup[key].severity = 'atencao';
      byGroup[key].items.push(item);
    }

    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.code === 'sem-git') continue;
      if (a.code === 'plano-parado') {
        addToGroup('plano-parado', a.severity, function (items) {
          return items.length === 1 ? items[0].short || items[0].message : items.length + ' planos parados';
        }, a);
      } else if (a.code === 'plano-atrasado') {
        addToGroup('plano-atrasado', a.severity, function (items) {
          return items.length === 1 ? items[0].short || items[0].message : items.length + ' planos atrasados';
        }, a);
      } else if (a.code === 'plano-em-risco') {
        addToGroup('plano-em-risco', a.severity, function (items) {
          return items.length === 1 ? items[0].short || items[0].message : items.length + ' planos em risco';
        }, a);
      } else {
        groups.push({
          key: a.code + '-' + i,
          severity: a.severity,
          items: [a],
          label: a.short || a.message,
        });
      }
    }

    return groups
      .map(function (g) {
        return {
          key: g.key,
          severity: g.severity,
          label: g.label || g.labelFn(g.items),
          items: g.items,
        };
      })
      .sort(function (a, b) {
        return (b.severity === 'atencao' ? 1 : 0) - (a.severity === 'atencao' ? 1 : 0);
      });
  }

  /** Recalcula status derivado de fases (bloqueada vs pendente) e métricas do plano após mutação simulada. */
  function recomputePlanDerived(plan, paceDays, nowMs) {
    var byId = Object.create(null);
    for (var i = 0; i < plan.phases.length; i++) {
      byId[plan.phases[i].id] = plan.phases[i];
    }
    var strict = plan.approval === 'estrita';
    for (var j = 0; j < plan.phases.length; j++) {
      var ph = plan.phases[j];
      var deps = ph.dependsOn || [];
      var blocked = [];
      for (var d = 0; d < deps.length; d++) {
        var dep = byId[deps[d]];
        if (!dep) continue;
        var ok = strict ? dep.status === 'concluida' : dep.status === 'concluida' || dep.status === 'entregue';
        if (!ok) blocked.push(dep.id);
      }
      ph.blockedBy = blocked;
      if (ph.status === 'pendente' || ph.status === 'bloqueada') {
        ph.status = blocked.length ? 'bloqueada' : 'pendente';
      }
    }
    plan.done = plan.phases.filter(function (p) { return p.status === 'concluida'; }).length;
    plan.awaiting = plan.phases.filter(function (p) { return p.status === 'entregue'; }).length;
    plan.total = plan.phases.length;
    plan.forecast = computeForecast(plan, paceDays, nowMs);
    plan.deadline = computeDeadline(plan, plan.forecast, nowMs);
  }

  function recomputeProjectDerived(project, nowMs) {
    if (!project.builderdev) return;
    var bd = project.builderdev;
    var active = null;
    for (var i = 0; i < bd.plans.length; i++) {
      var plan = bd.plans[i];
      recomputePlanDerived(plan, bd.pace, nowMs);
      for (var j = 0; j < plan.phases.length; j++) {
        if (plan.phases[j].status === 'ativa') {
          active = {
            plan: plan.id,
            phase: plan.phases[j].id,
            title: plan.phases[j].title,
            startedAt: isoHoursAgo(4),
          };
        }
      }
    }
    bd.active = active;
    if (active) {
      bd.currentPlan = active.plan;
    } else {
      var unfinished = bd.plans.filter(function (p) { return p.done < p.total; });
      bd.currentPlan = (unfinished[0] || bd.plans[0] || {}).id || null;
    }

    // Atualiza alertas ligados a aguardando validação e atraso de planos do projeto em memória
    var kept = (project.alerts || []).filter(function (a) {
      return a.code !== 'aguardando-validacao' && a.code !== 'plano-atrasado' && a.code !== 'plano-em-risco';
    });

    var awaitingCount = 0;
    var awaitingRefs = [];
    for (var pIdx = 0; pIdx < bd.plans.length; pIdx++) {
      var pl = bd.plans[pIdx];
      for (var phIdx = 0; phIdx < pl.phases.length; phIdx++) {
        if (pl.phases[phIdx].status === 'entregue') {
          awaitingCount++;
          awaitingRefs.push(pl.id + '/' + pl.phases[phIdx].id);
        }
      }
      if (pl.deadline === 'atrasado') {
        kept.push({
          code: 'plano-atrasado',
          severity: 'atencao',
          short: pl.id + ' atrasado (meta ' + shortDate(pl.target, new Date(nowMs)) + ')',
          message: 'plano ' + pl.id + ' atrasado: meta ' + shortDate(pl.target, new Date(nowMs)),
        });
      } else if (pl.deadline === 'em-risco') {
        kept.push({
          code: 'plano-em-risco',
          severity: 'atencao',
          short: pl.id + ' em risco (meta ' + shortDate(pl.target, new Date(nowMs)) + ')',
          message: 'plano ' + pl.id + ' em risco: meta ' + shortDate(pl.target, new Date(nowMs)),
        });
      }
    }

    if (awaitingCount > 0) {
      kept.unshift({
        code: 'aguardando-validacao',
        severity: 'atencao',
        short: awaitingCount + (awaitingCount === 1 ? ' entrega pendente' : ' entregas pendentes'),
        message: awaitingCount + (awaitingCount === 1 ? ' fase aguardando validação' : ' fases aguardando validação') + ': ' + awaitingRefs.join(', '),
      });
    }
    project.alerts = kept;
  }

  function deriveAwaitingQueue(projects) {
    var out = [];
    for (var i = 0; i < projects.length; i++) {
      var proj = projects[i];
      if (!proj.builderdev) continue;
      for (var j = 0; j < proj.builderdev.plans.length; j++) {
        var plan = proj.builderdev.plans[j];
        for (var k = 0; k < plan.phases.length; k++) {
          var ph = plan.phases[k];
          if (ph.status !== 'entregue') continue;
          var humanItems = ph.humanChecks || 0;
          out.push({
            project: proj.name,
            plan: plan.id,
            phase: ph.id,
            title: ph.title,
            deliveredAt: ph.deliveredAt,
            humanChecks: humanItems,
            missingAudits: ph.missingAudits || [],
            outOfScopeCount: (ph.outOfScope || []).length,
          });
        }
      }
    }
    return out.sort(function (a, b) {
      return (Date.parse(a.deliveredAt || '') || 0) - (Date.parse(b.deliveredAt || '') || 0);
    });
  }

  function deriveNextQueue(projects, nowMs) {
    var today = localDay(new Date(nowMs));
    var items = [];
    var PRIO_RANK = { alta: 0, media: 1, baixa: 2 };
    var URGENCY = { atrasado: 0, 'em-risco': 1 };

    for (var i = 0; i < projects.length; i++) {
      var proj = projects[i];
      if (!proj.builderdev) continue;
      for (var j = 0; j < proj.builderdev.plans.length; j++) {
        var plan = proj.builderdev.plans[j];
        var nextPhase =
          plan.phases.find(function (p) { return p.status === 'ativa'; }) ||
          plan.phases.find(function (p) { return p.status === 'pendente' && !(p.blockedBy && p.blockedBy.length); });
        if (!nextPhase) continue;
        var slackDays = plan.target
          ? daysBetween(plan.forecast ? localDay(new Date(plan.forecast)) : today, plan.target)
          : null;
        items.push({
          project: proj.name,
          plan: plan.id,
          phase: nextPhase.id,
          title: nextPhase.title,
          priority: plan.priority || null,
          target: plan.target || null,
          deadline: plan.deadline,
          active: nextPhase.status === 'ativa',
          created: plan.created || null,
          slackDays: slackDays,
        });
      }
    }

    items.sort(function (a, b) {
      var uA = URGENCY[a.deadline] !== undefined ? URGENCY[a.deadline] : 2;
      var uB = URGENCY[b.deadline] !== undefined ? URGENCY[b.deadline] : 2;
      var pA = a.priority ? PRIO_RANK[a.priority] : 3;
      var pB = b.priority ? PRIO_RANK[b.priority] : 3;
      var sA = a.slackDays !== null ? a.slackDays : 999999;
      var sB = b.slackDays !== null ? b.slackDays : 999999;
      return (
        (b.active ? 1 : 0) - (a.active ? 1 : 0) ||
        uA - uB ||
        pA - pB ||
        (sA === sB ? 0 : sA < sB ? -1 : 1) ||
        String(a.created || '9999').localeCompare(String(b.created || '9999'))
      );
    });
    return items.slice(0, 8);
  }

  function targetInText(target, nowMs) {
    var diff = daysBetween(localDay(new Date(nowMs)), target);
    if (diff > 1) return 'meta em ' + diff + ' dias';
    if (diff === 1) return 'meta amanhã';
    if (diff === 0) return 'meta hoje';
    return diff === -1 ? 'meta venceu ontem' : 'meta venceu há ' + -diff + ' dias';
  }

  // Conteúdo completo e fiel para os planos de `betterdev` (incluindo tabela Markdown GFM real em v4-autonomia/f5)
  var V4_F5_CODE_MD = [
    '- **`type` no frontmatter** (`src/plan/types.ts`, `src/plan/lint.ts`): enum fechado `feature | bugfix | refactor | ui | performance | migracao | investigacao`. Ausente vale `feature`, mantendo planos legados válidos.',
    '- **Perfis em `templates/types/<tipo>.md`:** frontmatter declara `sections`, `gates`, `roles` e `research` (se o `/plan` pesquisa referências antes de propor fases).',
    '',
    '| Tipo | Seções exigidas | Portões padrão | Particularidade |',
    '|---|---|---|---|',
    '| `feature` | Padrão atual | Pelos arquivos | Mantém formato base |',
    '| `bugfix` | `## Reprodução` | Pelos arquivos | Exige `#### Testes` em alguma fase |',
    '| `refactor` | `## Comportamento preservado` | Nenhum | Aviso se houver `#### Interface` |',
    '| `ui` | `## Referências visuais` | `design`, `ux` | Pesquisa referências antes |',
    '| `performance` | `## Linha de base`, `## Orçamento` | `performance` | Última fase mede no `verify` |',
    '| `migracao` | `## Plano de volta` | `seguranca` | Primeira fase é o backup |',
    '| `investigacao` | `## Pergunta` | Nenhum | Entrega é uma nota ou decisão |',
    '',
    '- **`gates` por fase** (`src/plan/gates.ts`): `suggestGates(files)` sugere `seguranca` para rotas/autenticação/SQL e `design` para estilos/componentes/páginas. `gates: []` explícito silencia.',
    '- **Nota `Auditoria:` e hook `commit-msg`:** exige resultado explícito de cada portão no commit de entrega (`Auditoria: seguranca ok · design 2 achados`).',
  ].join('\n');

  var V4_F5_TESTS_MD = [
    '- `tests/plan/types.test.ts`: fixture válido e ausente por tipo; `type: bug` sugere `bugfix`.',
    '- `tests/plan/gates.test.ts`: caminhos de API/auth, componentes UI e silenciamento via `gates: []`.',
    '- `tests/plan/notes.test.ts`: leitura da quinta linha `Auditoria:` e extração no `planView`.',
    '- `tests/dashboard/alerts.test.ts`: emissão do alerta `portao-sem-auditoria` quando falta evidência.',
  ].join('\n');

  var V4_F5_VISUAL_MD = [
    '- (auto) `builderdev lint` em `.dev/plans/`: os quatro planos existentes continuam com 0 erros.',
    '- (auto) Acrescentar `type: bugfix` numa cópia sem `## Reprodução`: o lint acusa `type-section-missing`.',
    '- (humano) Rodar `/plan` em três conversas curtas (bug, reorganização, tela nova) e conferir o tipo detectado sem perguntas.',
    '- (humano) Ler os sete perfis em `templates/types/` e verificar se cada orientação altera o plano na prática.',
    '- (humano) Conferir a tela de aprovação no painel com a nota `Auditoria:` e os portões destacados no grafo.',
  ].join('\n');

  function makeInitialSeed() {
    var projects = [
      {
        name: 'betterdev',
        kind: 'builderdev',
        lastActivity: isoHoursAgo(0.1),
        git: {
          branch: 'feat/v4-autonomia',
          detached: false,
          lastCommit: {
            hash: '4488ae8f2a',
            short: '4488ae8',
            subject: 'feat: tipos de plano com perfil e portões de auditoria por fase',
            date: isoDaysAgo(3.8),
            author: 'awx1530897',
          },
          changes: { modified: 27, untracked: 14 },
          ahead: null,
          behind: null,
          commitsLast7Days: 8,
        },
        alerts: [
          { code: 'mudancas-paradas', severity: 'atencao', short: '27 mod sem commit há 42 dias', message: 'mudanças sem commit há 42 dias' },
          { code: 'aguardando-validacao', severity: 'atencao', short: '1 entrega pendente', message: '1 fase aguardando validação: v4-autonomia/f5 (há 3 dias)' },
          { code: 'plano-atrasado', severity: 'atencao', short: 'v4-autonomia atrasado (meta 18/11)', message: 'plano v4-autonomia atrasado: previsão 21/11, meta 18/11' },
        ],
        builderdev: {
          pace: 0.346,
          memory: { knowledge: 0, bugs: 0, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'v4-autonomia',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'v4-autonomia',
              title: 'Autonomia da IA, validação humana e tipos de plano',
              path: '.dev/plans/v4-autonomia.md',
              type: 'feature',
              branch: 'feat/v4-autonomia',
              created: '2026-11-11',
              priority: 'alta',
              target: '2026-11-18',
              approval: 'otimista',
              metaDirty: true,
              targetChanges: 2,
              context: 'O fluxo atual deixa com o usuário trabalho que é do modelo: as skills perguntam o que dá para ler nos arquivos, toda fase para à espera de um checklist, a fase ativa é ligada e desligada à mão e quase nenhuma skill pode ser disparada pela IA.\n\nEste plano inverte o padrão: a IA analisa, decide, executa e entrega; o humano fica com a única autoridade que precisa ser dele — dizer que a fase está concluída.',
              outOfScope: '- Auditores e geradores em si (`/security`, `/performance`, `/identidade-visual`, `/stitch`).\n- Views novas de memória/erros navegáveis e mapa do projeto.\n- Banco de ideias e funil derivado (passo 6).\n- Agentes em paralelo por worktree (`builderdev run`) e integração GitHub PR.',
              constraints: '- **Estado derivado, nunca escrito:** "entregue" e "concluída" saem de commits; tipo, portões e meta são intenção no frontmatter (`CONCEPCAO.md#3.1`).\n- **Uma implementação do status:** CLI, hooks e painel partem de `planStatus`.\n- **Texto residente curto:** corpo de skill ≤ 8 KB e `SessionStart` dentro do `CONTEXT_MAX`.',
              later: [
                { phase: 'f1', title: 'Regra de autonomia nas skills e no template', text: 'setup no MDT e numa pasta vazia (itens humanos)' },
                { phase: 'f2', title: 'Fase entregue e fase concluída com aprovação humana', text: 'validação humana (approve/reject no terminal, guarda numa sessão nova)' },
                { phase: 'f3', title: 'Fase ativa automática, checklist dividido e skills disparáveis', text: '.dev/templates/plan.md e .dev/CLAUDE.md ficam atrás até o sync da f7' },
                { phase: 'f4', title: 'Escrita no painel - validar fases e editar a meta', text: 'servidor fora de sessão de agente aceita aprovar; testes de git hook sob carga' },
                { phase: 'f5', title: 'Tipos de plano e portões de auditoria', text: 'rodar /plan nas três conversas e revisar a tela de aprovação no navegador' },
              ],
              phases: [
                {
                  id: 'f1',
                  title: 'Regra de autonomia nas skills e no template',
                  status: 'concluida',
                  dependsOn: [],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 2.6,
                  deliveredAt: '2026-11-13T11:57:53-03:00',
                  humanChecks: 0,
                  objective: 'Definir o protocolo de autonomia nas skills (`/setup`, `/sync`, `/plan`): derivar dos arquivos sem perguntar, registrar premissas inferidas e declarar paradas apenas para risco irreversível, negócio, gosto ou contradição.',
                  code: '- Adicionada seção `## Premissas` em `templates/plan.md`.\n- Adicionado marcador padronizado `**Parada (<motivo>):**` nas skills.\n- Criado teste automatizado `tests/skills/paradas.test.ts` validando orçamento de paradas.',
                  interface: null,
                  tests: '- `tests/skills/paradas.test.ts`: confere motivos permitidos e teto por skill.',
                  visualValidation: '- (humano) Rodar `/setup` no MDT e numa pasta vazia conferindo redução de paradas.',
                  files: ['CONCEPCAO.md', 'templates/CLAUDE.md', 'templates/plan.md', 'skills/setup/', 'skills/plan/SKILL.md', 'tests/skills/'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: regra de autonomia nas skills e no template',
                  lastVerify: { result: 'aprovado', at: '2026-11-13T11:55:00-03:00', command: 'npm test', durationMs: 4200, log: null },
                  outOfScope: [],
                  notes: {
                    done: 'regra de autonomia na CONCEPCAO rev. 4, paradas declaradas e Premissas no template.',
                    pending: 'setup no MDT e numa pasta vazia (itens humanos)',
                    validated: 'typecheck, testes de paradas e build',
                  },
                  commits: [{ hash: 'a110c920', short: 'a110c92', subject: 'feat: regra de autonomia nas skills e no template', date: '2026-11-13T11:57:53-03:00' }],
                  approvals: [{ hash: 'a110f011', short: 'a110f01', subject: 'chore: aprova v4-autonomia/f1', date: '2026-11-13T12:15:00-03:00' }],
                },
                {
                  id: 'f2',
                  title: 'Fase entregue e fase concluída com aprovação humana',
                  status: 'concluida',
                  dependsOn: ['f1'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.16,
                  deliveredAt: '2026-11-13T15:31:40-03:00',
                  humanChecks: 0,
                  objective: 'Separar a entrega pela IA (`Plan-Step`, status `entregue`) da conclusão humana (`Plan-Approve`, status `concluida`), com guarda no `PreToolUse` impedindo o agente de aprovar o próprio trabalho.',
                  code: '- Adicionados status `entregue` e modos `approval: otimista | estrita`.\n- Implementados `builderdev approve`, `reject` e `record` para reparar squash.',
                  interface: '- Nó e segmento `entregue` distintos visualmente no painel.',
                  tests: '- `tests/plan/approve.test.ts` e `tests/hooks/guard.test.ts`.',
                  visualValidation: '- (humano) Testar `approve`/`reject` no terminal e guarda numa sessão nova.',
                  files: ['src/plan/status.ts', 'src/plan/approve.ts', 'src/hooks/guard.ts', 'src/dashboard/alerts.ts'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: fase entregue pela IA e concluída só com aprovação humana',
                  lastVerify: { result: 'aprovado', at: '2026-11-13T15:29:00-03:00', command: 'npm test', durationMs: 4900, log: null },
                  outOfScope: ['src/hooks/common.ts', 'src/plan/notes.ts'],
                  notes: {
                    done: 'status entregue/concluída com Plan-Approve, approval otimista|estrita, approve/reject/record e guarda PreToolUse.',
                    validated: 'suíte completa e hooks isolados',
                  },
                  commits: [{ hash: '8c41b122', short: '8c41b12', subject: 'feat: fase entregue pela IA e concluída só com aprovação humana', date: '2026-11-13T15:31:40-03:00' }],
                  approvals: [{ hash: '8c49d001', short: '8c49d00', subject: 'chore: aprova v4-autonomia/f2', date: '2026-11-13T16:10:00-03:00' }],
                },
                {
                  id: 'f3',
                  title: 'Fase ativa automática, checklist dividido e skills disparáveis',
                  status: 'concluida',
                  dependsOn: ['f2'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.71,
                  deliveredAt: '2026-11-14T09:01:26-03:00',
                  humanChecks: 0,
                  objective: 'Automatizar limpeza da fase ativa no `post-commit`, dividir a Validação visual em itens `(auto)` vs `(humano)` com nota `Validado:`, e permitir que o agente dispare `/plan`, `/panorama`, `/sync` e `/wrap`.',
                  code: '- Hook `post-commit` encerra `.dev/.local/state.json` ao entregar a fase.\n- Parser de checklist em `src/plan/checklist.ts` separa itens automáticos de humanos.',
                  interface: null,
                  tests: '- `tests/plan/checklist.test.ts` e e2e do hook `post-commit`.',
                  visualValidation: '- (humano) Entregar esta fase com fluxo novo sem paradas manuais.',
                  files: ['src/post-commit.ts', 'src/git/hooks-install.ts', 'src/hooks/session-start.ts', 'skills/plan/SKILL.md'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: fase ativa automática, checklist auto/humano e skills disparáveis pela IA',
                  lastVerify: { result: 'aprovado', at: '2026-11-14T08:59:00-03:00', command: 'npm test', durationMs: 5100, log: null },
                  outOfScope: ['src/commit-msg.ts'],
                  notes: {
                    done: 'hook post-commit encerra fase ativa na entrega; checklist (auto)/(humano); nota Validado:; skills disparáveis.',
                    validated: '2/2 auto e teste e2e do state.json',
                  },
                  commits: [{ hash: '076a44cf', short: '076a44c', subject: 'feat: fase ativa automática, checklist auto/humano e skills disparáveis pela IA', date: '2026-11-14T09:01:26-03:00' }],
                  approvals: [{ hash: '3af1a2c9', short: '3af1a2c', subject: 'chore: aprova v4-autonomia/f3', date: '2026-11-14T09:15:00-03:00' }],
                },
                {
                  id: 'f4',
                  title: 'Escrita no painel - validar fases e editar a meta',
                  status: 'concluida',
                  dependsOn: ['f3'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.03,
                  deliveredAt: '2026-11-14T09:49:54-03:00',
                  humanChecks: 0,
                  objective: 'Permitir aprovar e rejeitar fases entregues com evidência à vista e editar `priority` e `target` direto no painel, protegido por `Host`, `Origin` e token por execução.',
                  code: '- Rotas `POST` em `src/dashboard/write.ts` e token `<meta>` em `server.ts`.\n- `setPlanMeta` preservando ordem, comentários e CRLF do YAML.',
                  interface: '- Fila `Aguardando validação` na tela geral e painel de validação na fase entregue.',
                  tests: '- `tests/dashboard/server.test.ts`, `write.test.ts` e `tests/plan/edit.test.ts`.',
                  visualValidation: '- (humano) Aprovar pelo painel e editar meta conferindo recálculo imediato.',
                  files: ['src/dashboard/server.ts', 'src/dashboard/write.ts', 'src/plan/edit.ts', 'src/dashboard/ui/'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: painel aprova e rejeita fases e edita meta e prioridade',
                  lastVerify: { result: 'aprovado', at: '2026-11-14T09:48:00-03:00', command: 'npm test', durationMs: 5300, log: null },
                  outOfScope: ['src/dashboard/builderdev.ts', 'src/hooks/guard.ts', 'src/plan/checklist.ts', 'src/plan/pace.ts'],
                  notes: {
                    done: 'POST protegido por Host, Origin e token; rotas approve/reject/meta/commit; fila Aguardando validação.',
                    validated: '4/4 auto (typecheck, testes e POST sem token 403)',
                  },
                  commits: [{ hash: '1df3b37d', short: '1df3b37', subject: 'feat: painel aprova e rejeita fases e edita meta e prioridade', date: '2026-11-14T09:49:54-03:00' }],
                  approvals: [{ hash: 'd1d2358b', short: 'd1d2358', subject: 'chore: aprova v4-autonomia/f4', date: '2026-11-14T10:12:00-03:00' }],
                },
                {
                  id: 'f5',
                  title: 'Tipos de plano e portões de auditoria',
                  status: 'entregue',
                  dependsOn: ['f1'],
                  blockedBy: [],
                  gates: ['design'],
                  missingAudits: ['design'],
                  durationDays: 2.9,
                  deliveredAt: isoDaysAgo(3),
                  humanChecks: 3,
                  objective: 'O plano passa a declarar o tipo de trabalho (`feature`, `bugfix`, `refactor`, `ui`, `performance`, `migracao` ou `investigacao`). Cada tipo define seções exigidas e portões de auditoria padrão (`seguranca`, `performance`, `design`, `ux`), exigindo nota `Auditoria:` no commit de entrega.',
                  code: V4_F5_CODE_MD,
                  interface: '- Selo do tipo no cabeçalho do plano (`feature`, `ui`, `bugfix`, etc.) e badges dos portões (`gates`) nos nós do grafo e na tela de aprovação.',
                  tests: V4_F5_TESTS_MD,
                  visualValidation: V4_F5_VISUAL_MD,
                  files: [
                    'CONCEPCAO.md',
                    'templates/plan.md',
                    'templates/types/',
                    'templates/gates/',
                    'src/plan/types.ts',
                    'src/plan/gates.ts',
                    'src/plan/lint.ts',
                    'src/plan/notes.ts',
                    'src/plan/brief.ts',
                    'src/plan/status.ts',
                    'src/cli.ts',
                    'src/dashboard/alerts.ts',
                    'src/dashboard/plan-view.ts',
                    'src/dashboard/ui/',
                    'skills/plan/SKILL.md',
                    'dist/',
                    'tests/',
                  ],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: tipos de plano com perfil e portões de auditoria por fase',
                  lastVerify: { result: 'aprovado', at: isoDaysAgo(3), command: 'npm test', durationMs: 5840, log: null },
                  outOfScope: [
                    'skills/sync/SKILL.md',
                    'src/commit-msg.ts',
                    'src/dashboard/builderdev.ts',
                    'src/dashboard/layout.ts',
                    'src/git/hooks-install.ts',
                    'src/sync.ts',
                    'templates/CLAUDE.md',
                  ],
                  notes: {
                    done: 'sete perfis do plugin, lint, sugestões de portões, checklists, nota de auditoria e evidência no CLI e no painel.',
                    deviations: 'incluído o git hook commit-msg para exigir o resultado de cada portão na mensagem final.',
                    pending: 'rodar /plan nas três conversas e revisar a tela de aprovação no navegador.',
                    validated: '2/2 auto · typecheck e build · 708 testes verificados com reexecução do lint · API do painel validada · 3 para o humano.',
                  },
                  commits: [{ hash: '4488ae8f2a', short: '4488ae8', subject: 'feat: tipos de plano com perfil e portões de auditoria por fase', date: isoDaysAgo(3) }],
                  approvals: [],
                },
                {
                  id: 'f6',
                  title: 'Índice de skills, papéis e biblioteca de referências',
                  status: 'pendente',
                  dependsOn: ['f5'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Inventariar skills instaladas (`builderdev skills`), mapear papéis do projeto em `.dev/skills.yml` e criar a biblioteca `.dev/refs/` para reaproveitar pesquisas entre planos.',
                  code: '- **`src/skills/index.ts`:** descobre arquivos `SKILL.md` do projeto, usuário e plugins e gera `.dev/.local/skills.md`.\n- **`src/skills/roles.ts`:** valida `.dev/skills.yml` para os papéis `design`, `identidade-visual`, `ux`, `seguranca`, `performance`, `testes`, `docs`.\n- **`.dev/refs/`:** notas de até 40 linhas indexadas via `builderdev reindex` e buscáveis por `recall --refs`.',
                  interface: null,
                  tests: '- `tests/skills/index.test.ts`, `roles.test.ts`, `tests/memory/reindex.test.ts`.',
                  visualValidation: '- (auto) `builderdev skills` lista as skills da máquina com origem.\n- (humano) Rodar `/setup` num projeto com front e API e revisar `.dev/skills.yml`.',
                  files: ['CONCEPCAO.md', 'src/skills/index.ts', 'src/skills/roles.ts', 'src/memory/reindex.ts', 'src/memory/recall.ts', 'src/plan/brief.ts'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: índice de skills, papéis por projeto e biblioteca de referências',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
                {
                  id: 'f7',
                  title: 'Fases em rascunho e plano do tipo mvp',
                  status: 'bloqueada',
                  dependsOn: ['f3', 'f6'],
                  blockedBy: ['f6'],
                  gates: ['design', 'ux'],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Permitir fases `draft: true` detalhadas somente quando suas dependências são concluídas, e introduzir o perfil `mvp` ligando entrevista, identidade visual, telas paralelas, desenvolvimento e auditoria final.',
                  code: '- **`draft: true` na fase:** dispensa escopo detalhado até a fase anterior ser aprovada.\n- **Perfil `mvp`:** `approval: estrita`, fase 1 `identidade-visual`, fases paralelas de `design`, rascunhos de código e auditoria final (`seguranca`, `ux`, `design`).\n- **Fases removidas (`orphans`):** exibidas no fim do grafo.',
                  interface: '- Nó em rascunho com borda tracejada, rótulo de previsão provisória no cabeçalho e lista de fases removidas.',
                  tests: '- `tests/plan/lint.test.ts`, `tests/plan/next.test.ts` e `tests/plan/check.test.ts`.',
                  visualValidation: '- (auto) `builderdev lint` em plano `mvp` de exemplo.\n- (humano) Rodar `/plan` para MVP pequeno e verificar grafo com rascunhos tracejados.',
                  files: ['templates/types/mvp.md', 'src/plan/check.ts', 'src/plan/lint.ts', 'src/plan/next.ts', 'src/dashboard/ui/'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: fases em rascunho, plano do tipo mvp e versão 0.3.0',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
              ],
            },
            {
              id: 'v3-planejamento',
              title: 'Planejamento derivado - prioridade, meta, previsão e próximo passo',
              path: '.dev/plans/v3-planejamento.md',
              type: 'feature',
              branch: 'feat/v3-planejamento',
              created: '2026-10-22',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Adiciona intenção (`priority`, `target`) no frontmatter, calcula ritmo a partir das últimas 10 fases concluídas no git, projeta previsão de entrega e ordena o próximo passo no painel e no `SessionStart`.',
              outOfScope: '- Estimativa manual por fase.',
              constraints: '- Previsão sai exclusivamente do histórico observado no git.',
              later: [],
              phases: [
                { id: 'f1', title: 'Versão do projeto e /sync', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.4, deliveredAt: '2026-10-22T18:00:00-03:00', humanChecks: 0, objective: 'Registrar hashes em `.dev/builderdev.json` e implementar `builderdev sync`.', code: '- `src/sync.ts` compara três hashes (plugin, registrado, disco).', interface: null, tests: '- `tests/sync/sync.test.ts`.', visualValidation: '- (auto) `builderdev sync --check`.', files: ['src/sync.ts', '.dev/builderdev.json'], verify: ['npm test'], commitMsg: 'feat: versão do BuilderDev no projeto e /sync', lastVerify: { result: 'aprovado', at: '2026-10-22T17:58:00-03:00', command: 'npm test', durationMs: 3800, log: null }, outOfScope: [], notes: { done: 'sync por hash de 3 vias.' }, commits: [{ hash: '991a010', short: '991a010', subject: 'feat: versão do BuilderDev no projeto e /sync', date: '2026-10-22T18:00:00-03:00' }], approvals: [] },
                { id: 'f2', title: 'Prioridade e meta no formato do plano', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.25, deliveredAt: '2026-10-23T08:15:00-03:00', humanChecks: 0, objective: 'Validar `priority` e `target` opcionais no YAML do plano.', code: '- `src/plan/lint.ts` valida enum e data `AAAA-MM-DD`.', interface: null, tests: '- `tests/plan/lint.test.ts`.', visualValidation: null, files: ['src/plan/lint.ts'], verify: ['npm test'], commitMsg: 'feat: prioridade e meta no frontmatter do plano', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '992b211', short: '992b211', subject: 'feat: prioridade e meta no frontmatter do plano', date: '2026-10-23T08:15:00-03:00' }], approvals: [] },
                { id: 'f3', title: 'Ritmo e previsão derivados do git', status: 'concluida', dependsOn: ['f2'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.3, deliveredAt: '2026-10-23T14:20:00-03:00', humanChecks: 0, objective: 'Calcular mediana das durações em `src/plan/pace.ts`.', code: '- `phaseDurations`, `projectPace`, `forecast`, `deadlineStatus`.', interface: '- Linha de prazo e previsão nos cards.', tests: '- `tests/plan/pace.test.ts`.', visualValidation: null, files: ['src/plan/pace.ts'], verify: ['npm test'], commitMsg: 'feat: previsão de entrega pelo ritmo das fases concluídas', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '993c312', short: '993c312', subject: 'feat: previsão de entrega pelo ritmo das fases concluídas', date: '2026-10-23T14:20:00-03:00' }], approvals: [] },
                { id: 'f4', title: 'Próximo passo e alertas de andamento', status: 'concluida', dependsOn: ['f3'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.2, deliveredAt: '2026-10-23T19:00:00-03:00', humanChecks: 0, objective: 'Projetar faixa `Agora` e alertas de fase/plano parado.', code: '- `src/plan/next.ts` e `src/dashboard/alerts.ts`.', interface: '- Faixa Agora no topo da home.', tests: '- `tests/plan/next.test.ts`.', visualValidation: null, files: ['src/plan/next.ts', 'src/dashboard/alerts.ts'], verify: ['npm test'], commitMsg: 'feat: próximo passo sugerido e alertas de andamento', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '994d413', short: '994d413', subject: 'feat: próximo passo sugerido e alertas de andamento', date: '2026-10-23T19:00:00-03:00' }], approvals: [] },
                { id: 'f5', title: 'Notas da IA no commit, nota de retomada e /panorama', status: 'concluida', dependsOn: ['f4'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.5, deliveredAt: '2026-10-24T10:30:00-03:00', humanChecks: 0, objective: 'Extrair `Feito/Desvios/Pendente` dos commits e resumir projeto via `builderdev report`.', code: '- `src/plan/notes.ts` e `src/report.ts`.', interface: '- Seção Ficou para depois no cabeçalho do plano.', tests: '- `tests/report.test.ts`.', visualValidation: null, files: ['src/plan/notes.ts', 'src/report.ts'], verify: ['npm test'], commitMsg: 'feat: notas de commit, retomada e /panorama', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '995e514', short: '995e514', subject: 'feat: notas de commit, retomada e /panorama', date: '2026-10-24T10:30:00-03:00' }], approvals: [] },
              ],
            },
            {
              id: 'v2-dashboard',
              title: 'Painel dos projetos - visão geral, dados do BuilderDev e fluxo do plano',
              path: '.dev/plans/v2-dashboard.md',
              type: 'feature',
              branch: 'feat/v2-dashboard',
              created: '2026-10-08',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Primeira versão do visualizador web local-first em `127.0.0.1:4317`, varrendo a pasta `Desktop/Projetos` e exibindo cards, página de projeto e grafo de fases.',
              outOfScope: '- Escrita pela UI e identidade visual definitiva.',
              constraints: '- Cache puro lido do git e `.dev/` em tempo real.',
              later: [],
              phases: [
                { id: 'f1', title: 'Varredura da pasta e painel geral com git', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.8, deliveredAt: '2026-10-09T08:25:45-03:00', humanChecks: 0, objective: 'Criar servidor HTTP e varredura paralela dos repositórios.', code: '- `src/dashboard/scan.ts`, `git-info.ts` e `server.ts`.', interface: '- Tela geral com cards git.', tests: '- `tests/dashboard/scan.test.ts`.', visualValidation: null, files: ['src/dashboard/scan.ts', 'src/dashboard/server.ts'], verify: ['npm test'], commitMsg: 'feat: painel geral dos projetos com dados do git', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '5c53d0b', short: '5c53d0b', subject: 'feat: painel geral dos projetos com dados do git', date: '2026-10-09T08:25:45-03:00' }], approvals: [] },
                { id: 'f2', title: 'Dados do BuilderDev nos cards', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.0, deliveredAt: '2026-10-10T09:34:46-03:00', humanChecks: 0, objective: 'Integrar planos, barra segmentada de fases e último verify.', code: '- `src/dashboard/builderdev.ts`.', interface: '- Barra de segmentos nos cards.', tests: '- `tests/dashboard/builderdev.test.ts`.', visualValidation: null, files: ['src/dashboard/builderdev.ts'], verify: ['npm test'], commitMsg: 'feat: progresso do plano e verificação nos cards do painel', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '84b599b', short: '84b599b', subject: 'feat: progresso do plano e verificação nos cards do painel', date: '2026-10-10T09:34:46-03:00' }], approvals: [] },
                { id: 'f3', title: 'Página do projeto e fluxo do plano', status: 'concluida', dependsOn: ['f2'], blockedBy: [], gates: [], missingAudits: [], durationDays: 7.5, deliveredAt: '2026-10-17T21:48:44-03:00', humanChecks: 0, objective: 'Implementar grafo SVG determinístico (`layoutGraph`) e painel lateral da fase.', code: '- `src/dashboard/layout.ts` e `plan-view.ts`.', interface: '- Páginas `#/p/<nome>` e `#/p/<nome>/<plano>`.', tests: '- `tests/dashboard/layout.test.ts`.', visualValidation: null, files: ['src/dashboard/layout.ts', 'src/dashboard/plan-view.ts'], verify: ['npm test'], commitMsg: 'feat: página do projeto com grafo de fases do plano', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '3f75aa6', short: '3f75aa6', subject: 'feat: página do projeto com grafo de fases do plano', date: '2026-10-17T21:48:44-03:00' }], approvals: [] },
              ],
            },
            {
              id: 'v1-nucleo',
              title: 'Núcleo do BuilderDev - plano, memória e hooks',
              path: '.dev/plans/v1-nucleo.md',
              type: 'feature',
              branch: 'feat/v1-nucleo',
              created: '2026-09-22',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Implementação dos passos 1 a 3 da ordem de construção do CONCEPCAO.md: formato de plano estruturado, memória por entradas curtas com índice gerado e hooks que mantêm o sistema sem inchar o contexto.',
              outOfScope: '- Visualizador web (`builderdev watch`, UI, SQLite).\n- Auditores e geradores visuais.\n- Hosts além do Claude Code.',
              constraints: '- Nenhum estado mutável no plano: status sai dos trailers no `git log`.\n- Corpo de cada `SKILL.md` <= 8 KB.\n- Hooks rodam em modo exec (`node`) compatível com Windows.',
              later: [],
              phases: [
                {
                  id: 'f1',
                  title: 'Fundação, formato de plano e /plan',
                  status: 'concluida',
                  dependsOn: [],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 7.8,
                  deliveredAt: '2026-09-29T15:46:14-03:00',
                  humanChecks: 0,
                  objective: 'Criar parser YAML + markdown, `builderdev lint`, template de plano e skill `/plan`.',
                  code: '- `src/plan/parse.ts` e `src/plan/lint.ts` garantem correspondência estrita entre frontmatter e cabeçalhos `## fN`.',
                  interface: null,
                  tests: '- `tests/plan/parse.test.ts` e `lint.test.ts`.',
                  visualValidation: null,
                  files: ['src/plan/parse.ts', 'src/plan/lint.ts', 'templates/plan.md', 'skills/plan/SKILL.md'],
                  verify: ['npm run typecheck', 'npx vitest run tests/plan'],
                  commitMsg: 'feat: formato de plano, lint e skill /plan',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [{ hash: '2c383ee', short: '2c383ee', subject: 'feat: formato de plano, lint e skill /plan', date: '2026-09-29T15:46:14-03:00' }],
                  approvals: [],
                },
                {
                  id: 'f2',
                  title: 'Status derivado do git e fase ativa',
                  status: 'concluida',
                  dependsOn: ['f1'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.17,
                  deliveredAt: '2026-09-29T19:35:16-03:00',
                  humanChecks: 0,
                  objective: 'Derivar status de cada fase lendo trailers `Plan-Step` do `git log` e extrair apenas a fase ativa no `builderdev brief`.',
                  code: '- `src/git/log.ts`, `src/plan/status.ts` e `src/state.ts`.',
                  interface: null,
                  tests: '- `tests/status/status.test.ts` e `brief.test.ts`.',
                  visualValidation: null,
                  files: ['src/git/log.ts', 'src/plan/status.ts', 'src/plan/brief.ts', 'src/state.ts'],
                  verify: ['npm run typecheck', 'npx vitest run tests/status'],
                  commitMsg: 'feat: status de fases derivado do git',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [{ hash: '1dc6681', short: '1dc6681', subject: 'feat: status de fases derivado do git', date: '2026-09-29T19:35:16-03:00' }],
                  approvals: [],
                },
                {
                  id: 'f3',
                  title: 'Memória com frontmatter, índice gerado e /recall',
                  status: 'concluida',
                  dependsOn: ['f1'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 7.2,
                  deliveredAt: '2026-10-06T20:19:46-03:00',
                  humanChecks: 0,
                  objective: 'Substituir monólitos `MEMORY.md`/`ERRORS.md` por entradas curtas de até 40 linhas com índice gerado e busca dirigida `/recall`.',
                  code: '- `src/memory/schema.ts`, `reindex.ts`, `recall.ts` e `lint.ts`.',
                  interface: null,
                  tests: '- `tests/memory/*.test.ts`.',
                  visualValidation: null,
                  files: ['src/memory/schema.ts', 'src/memory/reindex.ts', 'src/memory/recall.ts'],
                  verify: ['npm run typecheck', 'npx vitest run tests/memory'],
                  commitMsg: 'feat: memória com frontmatter, índice gerado e /recall',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [{ hash: '91e8ccd', short: '91e8ccd', subject: 'feat: memória com frontmatter, índice gerado e /recall', date: '2026-10-06T20:19:46-03:00' }],
                  approvals: [],
                },
                {
                  id: 'f4',
                  title: 'Hooks de sessão, verificação no Stop e /wrap',
                  status: 'concluida',
                  dependsOn: ['f2', 'f3'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.92,
                  deliveredAt: '2026-10-08T21:31:19-03:00',
                  humanChecks: 0,
                  objective: 'Injetar estado e fase ativa via `SessionStart` (e pós-compactação) e executar `verify` automaticamente no hook `Stop`.',
                  code: '- `src/hooks/session-start.ts`, `stop.ts` e `post-compact.ts`.',
                  interface: null,
                  tests: '- `tests/hooks/*.test.ts`.',
                  visualValidation: null,
                  files: ['hooks/hooks.json', 'src/hooks/session-start.ts', 'src/hooks/stop.ts'],
                  verify: ['npm run typecheck', 'npx vitest run tests/hooks'],
                  commitMsg: 'feat: hooks de sessão, verificação no Stop e /wrap',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [
                    { hash: '526baab', short: '526baab', subject: 'fix: ajusta disparo do hook Stop no Windows', date: '2026-10-08T21:31:19-03:00' },
                    { hash: '0930549', short: '0930549', subject: 'feat: hooks de sessão, verificação no Stop e /wrap', date: '2026-10-08T18:10:00-03:00' },
                  ],
                  approvals: [],
                },
                {
                  id: 'f5',
                  title: 'Medição de sessões e /setup para projetos existentes',
                  status: 'concluida',
                  dependsOn: ['f4'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: 0.02,
                  deliveredAt: '2026-10-07T18:17:56-03:00',
                  humanChecks: 0,
                  objective: 'Medir redução de tokens e tool calls nos históricos do Claude Code (`builderdev stats`) e criar fluxo `/setup` para projetos já em andamento.',
                  code: '- `src/stats/transcripts.ts`, `src/stats/report.ts`, `src/migrate/split.ts` e `skills/setup/SKILL.md`.',
                  interface: null,
                  tests: '- `tests/stats/*.test.ts` e `tests/migrate/*.test.ts`.',
                  visualValidation: null,
                  files: ['src/stats/transcripts.ts', 'src/stats/report.ts', 'src/migrate/split.ts', 'skills/setup/SKILL.md'],
                  verify: ['npm run typecheck', 'npm test', 'npm run build'],
                  commitMsg: 'feat: medição de sessões e /setup para projetos existentes',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [{ hash: 'b7321bb', short: 'b7321bb', subject: 'feat: medição de sessões e /setup para projetos existentes', date: '2026-10-07T18:17:56-03:00' }],
                  approvals: [],
                },
              ],
            },
          ],
        },
      },
      {
        name: 'DT',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(2),
        git: {
          branch: 'feat/pendencias-apresentacao',
          detached: false,
          lastCommit: {
            hash: '71bc4920',
            short: '71bc492',
            subject: 'feat: decode GSM and UMTS Layer3 messages',
            date: isoDaysAgo(2),
            author: 'awx1530897',
          },
          changes: { modified: 6, untracked: 3 },
          ahead: null,
          behind: null,
          commitsLast7Days: 5,
        },
        alerts: [
          { code: 'mudancas-paradas', severity: 'atencao', short: '6 mod sem commit há 19d', message: 'mudanças sem commit há 19 dias' },
          { code: 'plano-invalido', severity: 'atencao', short: 'entrega-phu-vivo: 4 erros lint', message: 'plano entrega-phu-vivo com 4 erros no lint' },
          { code: 'plano-atrasado', severity: 'atencao', short: 'entrega-phu-vivo atrasado (meta 30/10)', message: 'plano entrega-phu-vivo atrasado: previsão 28/11, meta 30/10' },
          { code: 'plano-parado', severity: 'info', short: 'analise-avancada parado (3m)', message: 'plano analise-avancada parado: sem commit de fase há 3 meses' },
          { code: 'plano-parado', severity: 'info', short: 'desempenho-pas parado (3m)', message: 'plano desempenho-pas parado: sem commit de fase há 3 meses' },
          { code: 'plano-parado', severity: 'info', short: 'edicao-pas parado (27d)', message: 'plano edicao-pas parado: sem commit de fase há 27 dias' },
          { code: 'plano-parado', severity: 'info', short: 'engenharia-parametros parado (29d)', message: 'plano engenharia-parametros parado: sem commit de fase há 29 dias' },
          { code: 'plano-parado', severity: 'info', short: 'entrega-phu-vivo parado (27d)', message: 'plano entrega-phu-vivo parado: sem commit de fase há 27 dias' },
          { code: 'plano-parado', severity: 'info', short: 'personalizacao-mapas parado (3m)', message: 'plano personalizacao-mapas parado: sem commit de fase há 3 meses' },
          { code: 'plano-parado', severity: 'info', short: 'voz-phu parado (29d)', message: 'plano voz-phu parado: sem commit de fase há 29 dias' },
          { code: 'erro-repetido', severity: 'info', short: '13 erros repetidos', message: '13 erros registrados voltaram a acontecer' },
        ],
        builderdev: {
          pace: 2.4,
          memory: { knowledge: 39, bugs: 28, repeated: 13 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'voz-phu',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'voz-phu',
              title: 'Voz no PHU — latência, EPS Fallback, VoNR e qualidade MOS',
              path: '.dev/plans/voz-phu.md',
              type: 'feature',
              branch: 'feat/pendencias-apresentacao',
              created: '2026-10-18',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Pipeline de diagnóstico de chamadas de voz no Drive Test: cálculo de latência de setup, eventos EPS Fallback e agregação por célula servidora.',
              outOfScope: '- Gravação de áudio bruto e decodificação AMR.',
              constraints: '- Reaproveitar parser Layer3 existente em `decoders/l3.py`.',
              later: [],
              phases: [
                { id: 'f1', title: 'Latência de procedimento', status: 'pendente', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Extrair timestamps de RRC Setup / SIP Invite e calcular percentis P50/P95.', code: '- Módulo `voice/latency.py`.', interface: null, tests: '- `tests/test_voice_latency.py`.', visualValidation: null, files: ['voice/latency.py', 'tests/test_voice_latency.py'], verify: ['pytest tests/test_voice_latency.py -q'], commitMsg: 'feat: latência de procedimento de voz no PHU', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f2', title: 'Detecção de EPS Fallback e VoNR', status: 'bloqueada', dependsOn: ['f1'], blockedBy: ['f1'], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Classificar quedas 5G->4G durante estabelecimento de chamada.', code: '- `voice/fallback.py`.', interface: null, tests: '- `tests/test_fallback.py`.', visualValidation: null, files: ['voice/fallback.py'], verify: ['pytest -q'], commitMsg: 'feat: detecção de EPS Fallback e VoNR', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f3', title: 'Correlação com MOS e perda RTP', status: 'bloqueada', dependsOn: ['f2'], blockedBy: ['f2'], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Cruzar degradação de áudio com handovers.', code: '- `voice/mos.py`.', interface: null, tests: '- `tests/test_mos.py`.', visualValidation: null, files: ['voice/mos.py'], verify: ['pytest -q'], commitMsg: 'feat: correlação MOS e perda RTP', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f4', title: 'Painel resumo na exportação PHU', status: 'bloqueada', dependsOn: ['f3'], blockedBy: ['f3'], gates: ['design'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Incluir aba de voz no relatório HTML.', code: '- `reports/voice_view.py`.', interface: '- Tabela resumo por tecnologia.', tests: '- `tests/test_voice_report.py`.', visualValidation: null, files: ['reports/voice_view.py'], verify: ['pytest -q'], commitMsg: 'feat: painel de voz no relatório PHU', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
            {
              id: 'entrega-phu-vivo',
              title: 'Entrega PHU Vivo — guia técnico e validação de campos',
              path: '.dev/plans/entrega-phu-vivo.md',
              type: 'feature',
              branch: 'feat/pendencias-apresentacao',
              created: '2026-10-05',
              priority: 'alta',
              target: '2026-10-30',
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              lintErrors: 4,
              context: 'Consolidação da entrega de métricas PHU com dicionário de campos e roteiro de validação junto à operadora.',
              outOfScope: '- Automação de envio por e-mail.',
              constraints: '- Padrão de nomenclatura Vivo v4.',
              later: [],
              phases: [
                { id: 'f1', title: 'Dicionário de colunas PHU', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 2.1, deliveredAt: '2026-10-20T14:00:00-03:00', humanChecks: 0, objective: 'Padronizar nomes e unidades.', code: '- `phu/schema.py`.', interface: null, tests: '- `pytest -q`.', visualValidation: null, files: ['phu/schema.py'], verify: ['pytest -q'], commitMsg: 'feat: dicionário de colunas PHU', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: 'd3310aa', short: 'd3310aa', subject: 'feat: dicionário de colunas PHU', date: '2026-10-20T14:00:00-03:00' }], approvals: [] },
                { id: 'f2', title: 'Guia do projeto PHU', status: 'pendente', dependsOn: ['f1'], blockedBy: [], gates: ['docs'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Escrever guia operacional e exemplos de exportação.', code: '- `docs/guia-phu.md`.', interface: null, tests: null, visualValidation: null, files: ['docs/guia-phu.md'], verify: ['pytest -q'], commitMsg: 'docs: guia do projeto PHU', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f3', title: 'Checklist final de entrega', status: 'bloqueada', dependsOn: ['f2'], blockedBy: ['f2'], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Validar amostras de campo.', code: '- `scripts/validate_phu.py`.', interface: null, tests: null, files: ['scripts/validate_phu.py'], verify: ['pytest -q'], commitMsg: 'feat: validador final PHU', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
            {
              id: 'personalizacao-mapas',
              title: 'Personalização de mapas — legenda e faixas de RF',
              path: '.dev/plans/personalizacao-mapas.md',
              type: 'ui',
              branch: 'feat/pendencias-apresentacao',
              created: '2026-08-20',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Configuração de faixas de RSRP/SINR e exportação de legenda.',
              outOfScope: null,
              constraints: null,
              later: [],
              phases: [
                { id: 'f1', title: 'Pré-requisitos de legenda e nomes de faixa', status: 'pendente', dependsOn: [], blockedBy: [], gates: ['design'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Definir escalas configuráveis por indicador.', code: '- `maps/legend.py`.', interface: null, tests: null, visualValidation: null, files: ['maps/legend.py'], verify: ['pytest -q'], commitMsg: 'feat: legenda configurável', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f2', title: 'Exportação vetorial de camadas', status: 'bloqueada', dependsOn: ['f1'], blockedBy: ['f1'], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Gerar KML e GeoJSON com estilos.', code: '- `maps/export.py`.', interface: null, tests: null, visualValidation: null, files: ['maps/export.py'], verify: ['pytest -q'], commitMsg: 'feat: exportação de camadas', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
            {
              id: 'analise-avancada',
              title: 'Análise avançada de distribuição e perfil da série',
              path: '.dev/plans/analise-avancada.md',
              type: 'feature',
              branch: 'feat/pendencias-apresentacao',
              created: '2026-08-22',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Histogramas, CDF e correlação espacial entre métricas de rádio.',
              outOfScope: null,
              constraints: null,
              later: [],
              phases: [
                { id: 'f1', title: 'Painel de distribuição e perfil da série', status: 'pendente', dependsOn: [], blockedBy: [], gates: ['ux'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Calcular bins e renderizar curva acumulada.', code: '- `analysis/distribution.py`.', interface: null, tests: null, visualValidation: null, files: ['analysis/distribution.py'], verify: ['pytest -q'], commitMsg: 'feat: painel de distribuição', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
          ],
        },
      },
      {
        name: 'nucleo-rf',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(2),
        git: {
          branch: 'feat/rqual-d1-w1',
          detached: false,
          lastCommit: {
            hash: 'a209bc31',
            short: 'a209bc3',
            subject: 'docs: notas da implantação RQUAL no hospedeiro em 16/11',
            date: isoDaysAgo(2),
            author: 'awx1530897',
          },
          changes: { modified: 0, untracked: 12 },
          ahead: 1,
          behind: 0,
          commitsLast7Days: 10,
        },
        alerts: [
          { code: 'aguardando-validacao', severity: 'atencao', short: '1 entrega pendente (3d)', message: '1 fase aguardando validação: rqual-d1-w1/f2 (há 3 dias)' },
        ],
        builderdev: {
          pace: 1.1,
          memory: { knowledge: 6, bugs: 2, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'rqual-d1-w1',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'rqual-d1-w1',
              title: 'Integração RQUAL D-1 e W-1 no relatório consolidado',
              path: '.dev/plans/rqual-d1-w1.md',
              type: 'feature',
              branch: 'feat/rqual-d1-w1',
              created: '2026-11-10',
              priority: 'media',
              target: '2026-11-25',
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Incorpora os blocos regulatórios RQUAL nos cadernos diário (D-1) e semanal (W-1) usando a base PostgreSQL unificada.',
              outOfScope: '- Recálculo retroativo de meses anteriores a outubro.',
              constraints: '- Consultas parametrizadas sem interpolação de SQL.',
              later: [],
              phases: [
                { id: 'f1', title: 'Queries RQUAL e normalização de municípios', status: 'concluida', dependsOn: [], blockedBy: [], gates: ['seguranca'], missingAudits: [], durationDays: 1.2, deliveredAt: isoDaysAgo(5), humanChecks: 0, objective: 'Extrair indicadores RQUAL por UF e município.', code: '- `src/rqual/queries.py` com parâmetros bind.', interface: null, tests: '- `tests/test_rqual_queries.py`.', visualValidation: null, files: ['src/rqual/queries.py'], verify: ['pytest tests/test_rqual_queries.py -q'], commitMsg: 'feat: queries RQUAL parametrizadas', lastVerify: { result: 'aprovado', at: isoDaysAgo(5), command: 'pytest -q', durationMs: 2100, log: null }, outOfScope: [], notes: { done: 'queries e normalização de códigos IBGE.', audit: 'seguranca ok' }, commits: [{ hash: 'f91c201', short: 'f91c201', subject: 'feat: queries RQUAL parametrizadas', date: isoDaysAgo(5) }], approvals: [{ hash: 'f91d002', short: 'f91d002', subject: 'chore: aprova rqual-d1-w1/f1', date: isoDaysAgo(4.5) }] },
                {
                  id: 'f2',
                  title: 'Bloco RQUAL no relatório D-1',
                  status: 'entregue',
                  dependsOn: ['f1'],
                  blockedBy: [],
                  gates: ['seguranca'],
                  missingAudits: [],
                  durationDays: 1.0,
                  deliveredAt: isoDaysAgo(3),
                  humanChecks: 2,
                  objective: 'Gerar tabela e resumo executivo do RQUAL dentro do caderno diário D-1, destacando variações acima de 2 pp.',
                  code: '- `src/reports/d1_rqual.py`: agrega variações D-1 vs média de 7 dias.\n- Escapa strings vindas de observações livres antes de montar o HTML do boletim.',
                  interface: '- Card de destaque D-1 RQUAL com variação percentual por regional.',
                  tests: '- `tests/test_d1_rqual.py` cobrindo janela sem dados e variação negativa.',
                  visualValidation: '- (auto) `pytest tests/test_d1_rqual.py -q`.\n- (humano) Abrir o boletim D-1 gerado em `out/d1_rqual.html` e conferir totais por UF.\n- (humano) Confirmar que observações com `<` e `&` aparecem escapadas na tabela.',
                  files: ['src/reports/d1_rqual.py', 'templates/d1.html', 'tests/test_d1_rqual.py'],
                  verify: ['pytest tests/test_d1_rqual.py -q'],
                  commitMsg: 'feat: bloco RQUAL no relatório D-1',
                  lastVerify: { result: 'aprovado', at: isoDaysAgo(3), command: 'pytest tests/test_d1_rqual.py -q', durationMs: 1450, log: null },
                  outOfScope: [],
                  notes: {
                    done: 'agregação D-1, escape HTML e renderização no template diário.',
                    validated: '1/1 auto (18 testes passando) · 2 para o humano',
                    audit: 'seguranca ok (escape verificado, sem SQL dinâmico)',
                  },
                  commits: [{ hash: 'b82041d', short: 'b82041d', subject: 'feat: bloco RQUAL no relatório D-1', date: isoDaysAgo(3) }],
                  approvals: [],
                },
                {
                  id: 'f3',
                  title: 'Bloco RQUAL no W-1 e implantação da coleta, D-1 e W-1 no hospedeiro',
                  status: 'pendente',
                  dependsOn: ['f2'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Publicar bloco semanal W-1 e agendar execução completa no servidor.',
                  code: '- `src/reports/w1_rqual.py` e unit systemd/cron do hospedeiro.',
                  interface: null,
                  tests: '- `tests/test_w1_rqual.py`.',
                  visualValidation: null,
                  files: ['src/reports/w1_rqual.py', 'deploy/cron.sh'],
                  verify: ['pytest -q'],
                  commitMsg: 'feat: bloco RQUAL W-1 e implantação no hospedeiro',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
              ],
            },
          ],
        },
      },
      {
        name: 'AutomatizarCluster',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(3),
        git: {
          branch: 'feat/fonte-banco',
          detached: false,
          lastCommit: {
            hash: '55e91a04',
            short: '55e91a0',
            subject: 'docs: plano do banco rf como fonte única do W-1',
            date: isoDaysAgo(3),
            author: 'awx1530897',
          },
          changes: { modified: 20, untracked: 8 },
          ahead: null,
          behind: null,
          commitsLast7Days: 3,
        },
        alerts: [
          { code: 'mudancas-paradas', severity: 'atencao', short: '20 mod sem commit há 3d', message: 'mudanças sem commit há 3 dias' },
        ],
        builderdev: {
          pace: 1.5,
          memory: { knowledge: 4, bugs: 1, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'fonte-banco',
          active: {
            plan: 'fonte-banco',
            phase: 'f1',
            title: 'Importação e abertura do app sem planilha na fonte banco',
            startedAt: isoHoursAgo(18),
          },
          lastVerify: {
            result: 'aprovado',
            at: isoHoursAgo(5),
            command: 'pytest tests/test_db_source.py -q',
            durationMs: 2640,
            log: null,
          },
          note: {
            headline: 'Ajustando fallback de colunas opcionais na leitura direta da tabela de clusters',
            confidence: 'alta',
          },
          plans: [
            {
              id: 'fonte-banco',
              title: 'Banco RF como fonte direta do AutomatizarCluster',
              path: '.dev/plans/fonte-banco.md',
              type: 'migracao',
              branch: 'feat/fonte-banco',
              created: '2026-11-15',
              priority: 'media',
              target: '2026-11-26',
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Permite abrir e atualizar o fluxo de clusters lendo diretamente do banco RF sem exigir exportação prévia em planilha XLSX.',
              outOfScope: '- Escrita de volta no banco corporativo.',
              constraints: '- Manter compatibilidade com modo planilha legado.',
              later: [],
              phases: [
                {
                  id: 'f1',
                  title: 'Importação e abertura do app sem planilha na fonte banco',
                  status: 'ativa',
                  dependsOn: [],
                  blockedBy: [],
                  gates: ['seguranca'],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Conectar o carregador inicial à tabela `clusters_rf` e liberar abertura imediata da interface sem selecionar arquivo.',
                  code: '- `src/sources/postgres_loader.py`: leitura em lotes com mapeamento de schema.\n- `src/app/startup.py`: ignora validação de caminho XLSX quando `source == "db"`.',
                  interface: '- Seletor "Fonte de dados: Banco RF / Planilha" no topo da janela.',
                  tests: '- `tests/test_db_source.py` com fixture SQLite em memória.',
                  visualValidation: '- (humano) Abrir o app em modo Banco RF e conferir contagem de clusters.',
                  files: ['src/sources/postgres_loader.py', 'src/app/startup.py', 'tests/test_db_source.py'],
                  verify: ['pytest tests/test_db_source.py -q'],
                  commitMsg: 'feat: importação e abertura direta via fonte banco',
                  lastVerify: { result: 'aprovado', at: isoHoursAgo(5), command: 'pytest tests/test_db_source.py -q', durationMs: 2640, log: null },
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
                {
                  id: 'f2',
                  title: 'Cache local e atualização incremental de clusters',
                  status: 'bloqueada',
                  dependsOn: ['f1'],
                  blockedBy: ['f1'],
                  gates: [],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Evitar reconsulta integral quando apenas uma regional muda.',
                  code: '- `src/sources/cache.py`.',
                  interface: null,
                  tests: '- `tests/test_cache.py`.',
                  visualValidation: null,
                  files: ['src/sources/cache.py'],
                  verify: ['pytest -q'],
                  commitMsg: 'feat: cache incremental da fonte banco',
                  lastVerify: null,
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
              ],
            },
          ],
        },
      },
      {
        name: 'plink',
        kind: 'builderdev',
        lastActivity: isoHoursAgo(4),
        git: {
          branch: 'feat/mvp-tarefas',
          detached: false,
          lastCommit: {
            hash: 'c81f02a4',
            short: 'c81f02a',
            subject: 'feat: filtro e priorização na fila de tarefas',
            date: isoHoursAgo(14),
            author: 'awx1530897',
          },
          changes: { modified: 3, untracked: 1 },
          ahead: 2,
          behind: 0,
          commitsLast7Days: 12,
        },
        alerts: [
          { code: 'verify-falhou', severity: 'atencao', short: 'verify f3 falhou', message: 'verificação da f3 falhou: npx vitest run tests/tasks' },
        ],
        builderdev: {
          pace: 0.85,
          memory: { knowledge: 5, bugs: 1, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'mvp',
          active: {
            plan: 'mvp',
            phase: 'f3',
            title: 'Núcleo de tarefas',
            startedAt: isoHoursAgo(6),
          },
          lastVerify: {
            result: 'falhou',
            at: isoHoursAgo(0.5),
            command: 'npx vitest run tests/tasks',
            durationMs: 1820,
            log: '.dev/.local/verify/2026-11-20T12-15.log',
          },
          note: {
            headline: 'Falha em tests/tasks/recurrence.test.ts ao virar meia-noite UTC',
            confidence: 'media',
          },
          plans: [
            {
              id: 'mvp',
              title: 'MVP do Plink — tarefas rápidas e recorrência local',
              path: '.dev/plans/mvp.md',
              type: 'feature',
              branch: 'feat/mvp-tarefas',
              created: '2026-11-14',
              priority: 'alta',
              target: '2026-11-24',
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Aplicação enxuta de tarefas orientadas a fluxo diário com armazenamento local e zero fricção de entrada.',
              outOfScope: '- Sincronização multi-dispositivo nesta versão.',
              constraints: '- Datas armazenadas em ISO local sem deslocamento de fuso.',
              later: [],
              phases: [
                { id: 'f1', title: 'Estrutura e esquema de armazenamento', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.9, deliveredAt: isoDaysAgo(4), humanChecks: 0, objective: 'Definir modelo de tarefa e persistência.', code: '- `src/store/tasks.ts`.', interface: null, tests: '- `tests/store.test.ts`.', visualValidation: null, files: ['src/store/tasks.ts'], verify: ['npm test'], commitMsg: 'feat: esquema de tarefas local', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '10ab92e', short: '10ab92e', subject: 'feat: esquema de tarefas local', date: isoDaysAgo(4) }], approvals: [] },
                { id: 'f2', title: 'Captura rápida por atalho', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: ['ux'], missingAudits: [], durationDays: 0.8, deliveredAt: isoDaysAgo(2), humanChecks: 0, objective: 'Permitir criar tarefas com parsing natural de data.', code: '- `src/ui/quick-add.ts`.', interface: null, tests: '- `tests/quick-add.test.ts`.', visualValidation: null, files: ['src/ui/quick-add.ts'], verify: ['npm test'], commitMsg: 'feat: captura rápida de tarefas', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '33cd10f', short: '33cd10f', subject: 'feat: captura rápida de tarefas', date: isoDaysAgo(2) }], approvals: [] },
                {
                  id: 'f3',
                  title: 'Núcleo de tarefas',
                  status: 'ativa',
                  dependsOn: ['f2'],
                  blockedBy: [],
                  gates: [],
                  missingAudits: [],
                  durationDays: null,
                  deliveredAt: null,
                  humanChecks: 0,
                  objective: 'Implementar conclusão, adiamento e recorrência diária/semanal preservando histórico local.',
                  code: '- `src/tasks/engine.ts`: transição de estados e cálculo da próxima ocorrência.\n- `src/tasks/recurrence.ts`: regras por dia útil.',
                  interface: '- Lista interativa com atalhos de teclado (`x` conclui, `d` adia).',
                  tests: '- `tests/tasks/recurrence.test.ts` e `tests/tasks/engine.test.ts`.',
                  visualValidation: '- (humano) Concluir tarefa recorrente e verificar próxima data.',
                  files: ['src/tasks/engine.ts', 'src/tasks/recurrence.ts', 'tests/tasks/recurrence.test.ts'],
                  verify: ['npm run typecheck', 'npx vitest run tests/tasks'],
                  commitMsg: 'feat: núcleo de tarefas e recorrência',
                  lastVerify: { result: 'falhou', at: isoHoursAgo(0.5), command: 'npx vitest run tests/tasks', durationMs: 1820, log: '.dev/.local/verify/2026-11-20T12-15.log' },
                  outOfScope: [],
                  notes: {},
                  commits: [],
                  approvals: [],
                },
                { id: 'f4', title: 'Polimento e empacotamento', status: 'bloqueada', dependsOn: ['f3'], blockedBy: ['f3'], gates: ['design'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Ajustes finais de acessibilidade e build.', code: '- `scripts/package.mjs`.', interface: null, tests: null, visualValidation: null, files: ['scripts/package.mjs'], verify: ['npm test'], commitMsg: 'chore: empacotamento MVP', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
          ],
        },
      },
      {
        name: 'rf_store',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(4),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: {
            hash: '61d22ef8',
            short: '61d22ef',
            subject: 'feat: paginação e filtros salvos no catálogo RF',
            date: isoDaysAgo(4),
            author: 'awx1530897',
          },
          changes: { modified: 0, untracked: 0 },
          ahead: 0,
          behind: 0,
          commitsLast7Days: 4,
        },
        alerts: [],
        builderdev: {
          pace: 1.2,
          memory: { knowledge: 8, bugs: 3, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'mvp-fases-5-6',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'mvp-fases-5-6',
              title: 'RF Store — fases finais de catálogo e exportação',
              path: '.dev/plans/mvp-fases-5-6.md',
              type: 'feature',
              branch: 'main',
              created: '2026-11-08',
              priority: 'media',
              target: '2026-11-28',
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Fechamento do MVP do RF Store com paginação, filtros salvos e polimento visual.',
              outOfScope: '- Permissões por equipe.',
              constraints: '- Tempo de resposta < 150ms no catálogo.',
              later: [],
              phases: [
                { id: 'f1', title: 'Modelo de camadas e busca', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.1, deliveredAt: isoDaysAgo(10), humanChecks: 0, objective: 'Base de busca.', code: '- `src/search.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/search.ts'], verify: ['npm test'], commitMsg: 'feat: busca', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '112233a', short: '112233a', subject: 'feat: busca', date: isoDaysAgo(10) }], approvals: [] },
                { id: 'f2', title: 'Visualizador de metadados', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.3, deliveredAt: isoDaysAgo(8), humanChecks: 0, objective: 'Painel lateral.', code: '- `src/meta.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/meta.ts'], verify: ['npm test'], commitMsg: 'feat: metadados', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '223344b', short: '223344b', subject: 'feat: metadados', date: isoDaysAgo(8) }], approvals: [] },
                { id: 'f3', title: 'Exportação CSV/GeoPackage', status: 'concluida', dependsOn: ['f2'], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.0, deliveredAt: isoDaysAgo(6), humanChecks: 0, objective: 'Exportar consultas.', code: '- `src/export.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/export.ts'], verify: ['npm test'], commitMsg: 'feat: exportação', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '334455c', short: '334455c', subject: 'feat: exportação', date: isoDaysAgo(6) }], approvals: [] },
                { id: 'f4', title: 'Paginação e filtros salvos', status: 'concluida', dependsOn: ['f3'], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.4, deliveredAt: isoDaysAgo(4), humanChecks: 0, objective: 'Salvar filtros na URL.', code: '- `src/filters.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/filters.ts'], verify: ['npm test'], commitMsg: 'feat: filtros salvos', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '61d22ef', short: '61d22ef', subject: 'feat: filtros salvos', date: isoDaysAgo(4) }], approvals: [] },
                { id: 'f5', title: 'Polimento geral', status: 'pendente', dependsOn: ['f4'], blockedBy: [], gates: ['design', 'ux'], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Revisar estados vazios, atalhos e contraste antes da entrega.', code: '- Ajustes finos nos componentes de tabela e busca.', interface: '- Skeletons e mensagens de erro acionáveis.', tests: '- `npm run build` e testes de UI.', visualValidation: '- (humano) Conferir nos dois temas.', files: ['src/ui/'], verify: ['npm test', 'npm run build'], commitMsg: 'polish: polimento geral do catálogo RF Store', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
                { id: 'f6', title: 'Publicação e smoke test', status: 'bloqueada', dependsOn: ['f5'], blockedBy: ['f5'], gates: [], missingAudits: [], durationDays: null, deliveredAt: null, humanChecks: 0, objective: 'Tag de release e checagem pós-deploy.', code: '- `scripts/release.sh`.', interface: null, tests: null, visualValidation: null, files: ['scripts/release.sh'], verify: ['npm test'], commitMsg: 'chore: release v1.0', lastVerify: null, outOfScope: [], notes: {}, commits: [], approvals: [] },
              ],
            },
          ],
        },
      },
      {
        name: 'follow_up',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(12),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: {
            hash: '9e82b1c0',
            short: '9e82b1c',
            subject: 'feat: resumo semanal automático de pendências',
            date: isoDaysAgo(12),
            author: 'awx1530897',
          },
          changes: { modified: 0, untracked: 0 },
          ahead: 0,
          behind: 0,
          commitsLast7Days: 0,
        },
        alerts: [],
        builderdev: {
          pace: 0.7,
          memory: { knowledge: 3, bugs: 0, repeated: 0 },
          sync: { project: '0.2.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'rotina-semanal',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'rotina-semanal',
              title: 'Consolidação automática de follow-ups semanais',
              path: '.dev/plans/rotina-semanal.md',
              type: 'feature',
              branch: 'main',
              created: '2026-10-28',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Pipeline enxuto que consolida ações abertas por responsável e gera boletim em Markdown.',
              outOfScope: null,
              constraints: null,
              later: [],
              phases: [
                { id: 'f1', title: 'Coletor de atas', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.7, deliveredAt: isoDaysAgo(16), humanChecks: 0, objective: 'Extrair itens de ata.', code: '- `src/collector.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/collector.ts'], verify: ['npm test'], commitMsg: 'feat: coletor de atas', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '111aaaa', short: '111aaaa', subject: 'feat: coletor de atas', date: isoDaysAgo(16) }], approvals: [] },
                { id: 'f2', title: 'Deduplicação por responsável', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.6, deliveredAt: isoDaysAgo(14), humanChecks: 0, objective: 'Agrupar pendências.', code: '- `src/group.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/group.ts'], verify: ['npm test'], commitMsg: 'feat: agrupamento', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '222bbbb', short: '222bbbb', subject: 'feat: agrupamento', date: isoDaysAgo(14) }], approvals: [] },
                { id: 'f3', title: 'Boletim semanal em Markdown', status: 'concluida', dependsOn: ['f2'], blockedBy: [], gates: [], missingAudits: [], durationDays: 0.8, deliveredAt: isoDaysAgo(12), humanChecks: 0, objective: 'Exportar boletim pronto.', code: '- `src/digest.ts`.', interface: null, tests: null, visualValidation: null, files: ['src/digest.ts'], verify: ['npm test'], commitMsg: 'feat: resumo semanal automático de pendências', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '9e82b1c', short: '9e82b1c', subject: 'feat: resumo semanal automático de pendências', date: isoDaysAgo(12) }], approvals: [] },
              ],
            },
          ],
        },
      },
      {
        name: 'rf_guide',
        kind: 'builderdev',
        lastActivity: isoDaysAgo(41),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: {
            hash: '4d5e6f70',
            short: '4d5e6f7',
            subject: 'docs: guia de referência para análise de interferência',
            date: isoDaysAgo(41),
            author: 'awx1530897',
          },
          changes: { modified: 0, untracked: 0 },
          ahead: 0,
          behind: 0,
          commitsLast7Days: 0,
        },
        alerts: [
          { code: 'parado', severity: 'info', short: 'sem atividade há 41d', message: 'sem atividade há 41 dias' },
        ],
        builderdev: {
          pace: null,
          memory: { knowledge: 2, bugs: 0, repeated: 0 },
          sync: { project: '0.1.0', plugin: '0.2.0', recorded: true },
          currentPlan: 'guia-v1',
          active: null,
          lastVerify: null,
          note: null,
          plans: [
            {
              id: 'guia-v1',
              title: 'Base de conhecimento RF — versão inicial',
              path: '.dev/plans/guia-v1.md',
              type: 'docs',
              branch: 'main',
              created: '2026-09-28',
              priority: null,
              target: null,
              approval: 'otimista',
              metaDirty: false,
              targetChanges: 0,
              context: 'Organização de notas operacionais sobre mitigação de interferência e leitura de mapas de cobertura.',
              outOfScope: null,
              constraints: null,
              later: [],
              phases: [
                { id: 'f1', title: 'Estrutura de capítulos', status: 'concluida', dependsOn: [], blockedBy: [], gates: [], missingAudits: [], durationDays: 1.5, deliveredAt: isoDaysAgo(43), humanChecks: 0, objective: 'Sumário inicial.', code: '- `docs/index.md`.', interface: null, tests: null, visualValidation: null, files: ['docs/index.md'], verify: [], commitMsg: 'docs: sumário inicial', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '3c4d5e6', short: '3c4d5e6', subject: 'docs: sumário inicial', date: isoDaysAgo(43) }], approvals: [] },
                { id: 'f2', title: 'Guias de interferência', status: 'concluida', dependsOn: ['f1'], blockedBy: [], gates: [], missingAudits: [], durationDays: 2.0, deliveredAt: isoDaysAgo(41), humanChecks: 0, objective: 'Publicar guia de campo.', code: '- `docs/interferencia.md`.', interface: null, tests: null, visualValidation: null, files: ['docs/interferencia.md'], verify: [], commitMsg: 'docs: guia de interferência', lastVerify: null, outOfScope: [], notes: {}, commits: [{ hash: '4d5e6f7', short: '4d5e6f7', subject: 'docs: guia de interferência', date: isoDaysAgo(41) }], approvals: [] },
              ],
            },
          ],
        },
      },

      // --- 7 Projetos apenas Git (sem BuilderDev) ---
      {
        name: 'MDT',
        kind: 'git',
        lastActivity: isoDaysAgo(1),
        git: {
          branch: 'master',
          detached: false,
          lastCommit: { hash: '8a112c30', short: '8a112c3', subject: 'chore: report_generator de MARGINAL_PINHEIROS', date: isoDaysAgo(1), author: 'awx1530897' },
          changes: { modified: 15, untracked: 14 },
          ahead: null,
          behind: null,
          commitsLast7Days: 0,
        },
        alerts: [{ code: 'mudancas-paradas', severity: 'atencao', short: '15 mod sem commit há 49d', message: 'mudanças sem commit há 49 dias' }],
        builderdev: null,
      },
      {
        name: 'db_views',
        kind: 'git',
        lastActivity: isoDaysAgo(1),
        git: {
          branch: 'master',
          detached: false,
          lastCommit: { hash: '72f9a01b', short: '72f9a01', subject: 'feat: conclusão por cidade e prioridades com apoio da IA na coleta', date: isoDaysAgo(1), author: 'awx1530897' },
          changes: { modified: 60, untracked: 17 },
          ahead: null,
          behind: null,
          commitsLast7Days: 0,
        },
        alerts: [{ code: 'mudancas-paradas', severity: 'atencao', short: '60 mod sem commit há 7d', message: 'mudanças sem commit há 7 dias' }],
        builderdev: null,
      },
      {
        name: 'AutomatizarD-1',
        kind: 'git',
        lastActivity: isoDaysAgo(5),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: { hash: '551109ac', short: '551109a', subject: 'fix: ajusta janela de corte de KPIs D-1', date: isoDaysAgo(5), author: 'awx1530897' },
          changes: { modified: 1, untracked: 0 },
          ahead: 2,
          behind: 0,
          commitsLast7Days: 2,
        },
        alerts: [{ code: 'sem-push', severity: 'info', short: '2 commits sem push', message: '2 commits sem push' }],
        builderdev: null,
      },
      {
        name: 'rf_store-ci-fix',
        kind: 'git',
        lastActivity: isoDaysAgo(6),
        git: {
          branch: 'fix/ci-timeout',
          detached: false,
          lastCommit: { hash: '3908fe11', short: '3908fe1', subject: 'ci: aumenta cache de dependências no workflow', date: isoDaysAgo(6), author: 'awx1530897' },
          changes: { modified: 0, untracked: 0 },
          ahead: 0,
          behind: 1,
          commitsLast7Days: 1,
        },
        alerts: [{ code: 'atras-do-remoto', severity: 'atencao', short: '1 commit atrás do remoto', message: '1 commit atrás do remoto' }],
        builderdev: null,
      },
      {
        name: 'evidencias',
        kind: 'git',
        lastActivity: isoDaysAgo(35),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: { hash: '8812aa00', short: '8812aa0', subject: 'docs: pacote de evidências outubro', date: isoDaysAgo(35), author: 'awx1530897' },
          changes: { modified: 0, untracked: 0 },
          ahead: 0,
          behind: 0,
          commitsLast7Days: 0,
        },
        alerts: [{ code: 'parado', severity: 'info', short: 'sem atividade há 35d', message: 'sem atividade há 35 dias' }],
        builderdev: null,
      },
      {
        name: 'atlas',
        kind: 'git',
        lastActivity: isoDaysAgo(38),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: { hash: '66001122', short: '6600112', subject: 'feat: legenda 3D de edificações no globo', date: isoDaysAgo(38), author: 'awx1530897' },
          changes: { modified: 2, untracked: 0 },
          ahead: null,
          behind: null,
          commitsLast7Days: 0,
        },
        alerts: [
          { code: 'mudancas-paradas', severity: 'atencao', short: '2 mod sem commit há 38d', message: 'mudanças sem commit há 38 dias' },
          { code: 'parado', severity: 'info', short: 'sem atividade há 38d', message: 'sem atividade há 38 dias' },
        ],
        builderdev: null,
      },
      {
        name: 'smart-events',
        kind: 'git',
        lastActivity: isoDaysAgo(45),
        git: {
          branch: 'main',
          detached: false,
          lastCommit: { hash: '1490cc88', short: '1490cc8', subject: 'refactor: consolidação de alarmes regionais', date: isoDaysAgo(45), author: 'awx1530897' },
          changes: { modified: 0, untracked: 0 },
          ahead: null,
          behind: null,
          commitsLast7Days: 0,
        },
        alerts: [{ code: 'parado', severity: 'info', short: 'sem atividade há 45d', message: 'sem atividade há 45 dias' }],
        builderdev: null,
      },

      // --- 3 Pastas sem git ---
      { name: 'ai', kind: 'sem-git', lastActivity: isoDaysAgo(18), git: null, alerts: [{ code: 'sem-git', severity: 'info', message: 'pasta sem git' }], builderdev: null },
      { name: 'Arquivados', kind: 'sem-git', lastActivity: isoDaysAgo(62), git: null, alerts: [{ code: 'sem-git', severity: 'info', message: 'pasta sem git' }, { code: 'parado', severity: 'info', message: 'sem atividade há 2 meses' }], builderdev: null },
      { name: 'Outros', kind: 'sem-git', lastActivity: isoDaysAgo(50), git: null, alerts: [{ code: 'sem-git', severity: 'info', message: 'pasta sem git' }, { code: 'parado', severity: 'info', message: 'sem atividade há 50 dias' }], builderdev: null },
    ];

    for (var i = 0; i < projects.length; i++) {
      recomputeProjectDerived(projects[i], SIMULATED_NOW);
    }
    return projects;
  }

  function createInitialState() {
    var projects = makeInitialSeed();
    return {
      root: 'C:\\Users\\awx1530897\\Desktop\\Projetos',
      now: SIMULATED_NOW,
      projects: projects,
      mutated: false,
    };
  }

  root.BDProto = root.BDProto || {};
  root.BDProto.data = {
    SIMULATED_NOW: SIMULATED_NOW,
    createInitialState: createInitialState,
    deepClone: deepClone,
    ago: ago,
    formatAge: formatAge,
    formatDuration: formatDuration,
    formatPace: formatPace,
    shortDate: shortDate,
    formatDateBR: formatDateBR,
    localDay: localDay,
    computeForecast: computeForecast,
    computeDeadline: computeDeadline,
    deadlineLabel: deadlineLabel,
    targetInText: targetInText,
    groupAlerts: groupAlerts,
    recomputeProjectDerived: recomputeProjectDerived,
    deriveAwaitingQueue: deriveAwaitingQueue,
    deriveNextQueue: deriveNextQueue,
  };
})(window);
