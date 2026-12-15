#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, delimiter, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pkg from '../package.json' with { type: 'json' };
import { prepareCommitMsg, validateDeliveryMessage } from './commit-msg';
import { DEFAULT_PORT, startServer } from './dashboard/server';
import { MISSING_AUDIT_EXIT, installHooks, uninstallHooks } from './git/hooks-install';
import { GitError, lostTrailers } from './git/log';
import type { Action } from './harness/contracts';
import { createPilot } from './harness/pilot';
import { actorFromEnv, assertAllowed } from './harness/policy';
import { T3_VERSION } from './harness/runners/t3';
import { hookProjectRoot, parseHookInput, type HookInput } from './hooks/common';
import { guardHook } from './hooks/guard';
import { postCompact } from './hooks/post-compact';
import { sessionStart } from './hooks/session-start';
import { stopHook } from './hooks/stop';
import { init } from './init';
import { newEntry } from './memory/entry';
import { isEntryPath, lintClaudeMd, lintMemory, trackOfPath } from './memory/lint';
import { formatRecall, parseTerms, recall } from './memory/recall';
import { INDEX_MAX_LINES, reindex } from './memory/reindex';
import { formatSplit, splitFiles } from './migrate/split';
import { brief } from './plan/brief';
import { PLANS_DIR, ProjectError, findPlan, findProjectRoot, listPlans, parsePhaseRef } from './plan/find';
import { suggestGates } from './plan/gates';
import { formatReport, lintPlanFile, type FileReport } from './plan/lint';
import { isNotePath, lintNote, lintNotes } from './plan/notes';
import { formatOutlookLine, outlook } from './plan/pace';
import { approvePhases, rejectPhase } from './plan/approve';
import { formatLostTrailer, recordPhase } from './plan/record';
import { awaitingRefs, formatPlanStatus, pacePlan, planStatusSafe, readPace, readPlanLog } from './plan/status';
import { buildProjectReport, formatProjectReport } from './report';
import { postCommit } from './post-commit';
import { discoverSkills, formatSkills, indexSkills } from './skills/index';
import { readRoles, ROLES_FILE } from './skills/roles';
import { clearState, readState, startPhase } from './state';
import { buildReport, formatReport as formatStats, isIsoDate } from './stats/report';
import { applySync, checkSync, formatCheck } from './sync';
import { defaultProjectsDir } from './stats/transcripts';
import { reindexTasks } from './tasks/index';
import { TASKS_DIR, TASK_LEVELS, TASK_OWNERS, TASK_STATUSES, isTaskIndexPath, isTaskPath, lintTaskFile } from './tasks/schema';
import { createTask, listTasks, moveTask, promoteTask } from './tasks/store';

const USAGE = `uso: builderdev <comando> [opções]

comandos:
  lint [caminhos...]          valida planos, tarefas, memória, erros, referências, papéis de skills, .dev/CLAUDE.md e notas de retomada
                              (padrão: o projeto inteiro); sai com 1 se houver erro
  init [pasta]                cria a estrutura .dev/ no projeto (padrão: pasta atual)
  sync [--check] [--json]     compara com o plugin instalado o que ele copiou para o projeto e atualiza
                              o que o projeto não editou; --check só compara e sai com 1 se houver pendência
       [--keep <item>]        mantém a versão do projeto de um item em conflito (repetível)
       [--keep-all]           mantém a versão do projeto de todos os itens em conflito
  entry new --track conhecimento|bug --slug <slug>
                              cria a entrada em .dev/memory/ ou .dev/errors/, pronta para preencher
  task add <titulo> [--status <st>] [--owner <o>] [--urgency <u>] [--importance <i>] [--module <m>] [--tags <a,b>] [--skills <a,b>] [--body <texto>] [--json]
                              cria uma tarefa em .dev/tasks/ e atualiza o índice
  task list [--status <st>] [--owner <o>] [--json]
                              lista as tarefas de .dev/tasks/
  task move <slug> --status <st> [--owner <o>] [--motivo <m>] [--json]
                              move a tarefa; concluida e descartada exigem sessão humana
  task promote <slug> [--plan <id>] [--json]
                              promove a tarefa para um plano em .dev/plans/
  pilot start <slug> [--confirm]
                              exibe a prévia do piloto experimental com T3; --confirm pede confirmação no terminal
  pilot status|reconcile <slug>
                              consulta ou reconcilia a tentativa sem reenvio
  pilot deliver <slug> --summary <resumo> --evidence <evidência>
                              registra uma entrega do piloto para conferência humana
  skills [--json]             lista skills instaladas e atualiza .dev/.local/skills.md
  reindex                     gera os índices de .dev/{memory,errors,refs,tasks}/ a partir do frontmatter
  recall <termos...> [--full] [--refs]
                              busca entradas pelo frontmatter; --refs busca só referências; --full imprime até 3 inteiras
  status [plano] [--json]     status de cada fase, derivado dos commits com os trailers Plan-Step (entregue)
                              e Plan-Approve (concluída), com a previsão de entrega pelo ritmo das fases entregues
         [--all]              considera commits de todas as branches, não só de HEAD
  approve <plano>/<fase>      aprova a fase entregue: commit vazio com o trailer Plan-Approve (só fora da sessão
          <plano> --all       do agente); --all aprova todas as fases entregues do plano
  reject <plano>/<fase> "<motivo>"
                              devolve a fase entregue: o motivo vai para a nota de retomada e a fase volta a ativa
  record <plano>/<fase> [--approve]
                              commit vazio que repõe o trailer Plan-Step (ou Plan-Approve) apagado por squash,
                              cherry-pick ou reescrita de histórico
  start <plano>/<fase>        grava a fase ativa em .dev/.local/state.json
        [--force]             ativa mesmo com dependências pendentes
  stop                        limpa a fase ativa
  brief [plano/fase]          imprime a fase ativa (ou a indicada), com contexto e portões de auditoria
  gates <caminhos...>          sugere os portões de auditoria pelos caminhos de files
  report [--json]             estado do projeto em até 4000 caracteres, para o /panorama: planos e previsão,
                              próximo passo, alertas, nota de retomada, notas dos últimos commits de fase
  stats [--project <caminho>] [--split-at <AAAA-MM-DD>] [--json]
                              métricas por sessão dos históricos do Claude Code e medianas antes e depois da data
  migrate split <arquivos...> divide MEMORY.md, ERRORS.md etc. pelos títulos em candidatos em .dev/.local/migration/
  dashboard [--root <pasta>] [--port <n>] [--no-open]
                              painel no navegador com um card por projeto das subpastas da raiz
                              (padrão: pasta atual, porta ${DEFAULT_PORT}; 0 escolhe uma livre)
  hooks install|uninstall     instala ou remove os git hooks prepare-commit-msg, commit-msg e post-commit
  commit-msg <arquivo> [origem]
                              usado pelo git hook: preenche a mensagem e o trailer da fase ativa
  validate-commit <arquivo>   usado pelo git hook: exige os resultados dos portões no commit de entrega
  post-commit                 usado pelo git hook: encerra a fase ativa quando o commit a entrega
  hook session-start|stop|post-compact|guard
                              usado pelos hooks do Claude Code, com o JSON do evento no stdin

opções gerais:
  -h, --help                  mostra esta ajuda
  -v, --version               mostra a versão`;

type Command = (args: string[]) => number | Promise<number>;

/** Mesma política do painel e da API: o ator vem do ambiente do processo, nunca de um argumento. */
function allow(action: Action, label?: string): void {
  assertAllowed(actorFromEnv(), action, { label });
}

const TERMINAL_STATUSES: readonly string[] = ['concluida', 'descartada'];

const commands: Record<string, Command> = {
  async pilot(args) {
    const [action, ...rest] = args;
    const usage = 'uso: builderdev pilot start <slug> [--confirm] | status <slug> | reconcile <slug> | deliver <slug> --summary <resumo> --evidence <evidência>';
    const { positionals, values } = parseArgs({
      args: rest,
      allowPositionals: true,
      options: {
        confirm: { type: 'boolean' },
        summary: { type: 'string' },
        evidence: { type: 'string' },
      },
    });
    const [id] = positionals;
    if (!id || positionals.length !== 1 || !['start', 'status', 'reconcile', 'deliver'].includes(action ?? '') ||
        (action !== 'start' && values.confirm) ||
        (action === 'deliver' ? !values.summary || !values.evidence : values.summary !== undefined || values.evidence !== undefined)) {
      throw new UsageError(usage);
    }
    if (action === 'start') allow(values.confirm ? 'attempt.start' : 'attempt.preview', values.confirm ? 'iniciar piloto' : undefined);
    else if (action === 'reconcile') allow('attempt.start', 'reconciliar piloto');
    else if (action === 'deliver') allow('attempt.deliver', 'registrar entrega do piloto');
    else allow('attempt.read');
    const pilot = createPilot(id);
    if (action === 'start') {
      const preview = pilot.preview();
      const { profile } = preview;
      console.log(terminalText([
        `Clone descartável ${profile.root}`,
        `T3 ${T3_VERSION} · perfil ${profile.baseDir} · projeto ${profile.projectId}`,
        `Executável ${profile.executable}`,
        `Provedor ${profile.provider} · modelo ${profile.model}`,
        `Commit de partida ${preview.head}`,
        '',
        'Contexto integral a compartilhar com o T3 e o provedor',
        preview.context,
        '',
        `Consultar com ${preview.statusCommand}.`,
      ].join('\n')));
      if (!values.confirm) return 0;
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        throw new UsageError('--confirm exige um terminal interativo.');
      }
      const prompt = createInterface({ input: process.stdin, output: process.stdout });
      const aborted = new AbortController();
      prompt.once('close', () => aborted.abort());
      prompt.once('SIGINT', () => aborted.abort());
      let answer: string;
      try {
        answer = await prompt.question('Digite ENVIAR para iniciar uma sessão neste clone. ', { signal: aborted.signal });
      } catch (error) {
        if (!aborted.signal.aborted) throw error;
        answer = '';
      } finally {
        prompt.close();
      }
      if (answer !== 'ENVIAR') {
        console.log('Envio cancelado.');
        return 0;
      }
      const { id: attemptId, session } = await pilot.start(preview);
      console.log(`Tentativa ${attemptId} aceita na sessão ${session.threadId} · execução ${session.runId}.`);
      console.log(`Consultar com ${preview.statusCommand}. No T3, procure “BuilderDev piloto ${attemptId}”.`);
      return 0;
    }
    if (action === 'status') {
      const status = await pilot.status();
      console.log(`Tentativa ${status.id} · ${status.state}`);
      console.log(`No T3, procure “${status.title}”.`);
      if ('session' in status) {
        console.log(`Sessão ${status.session.threadId} · execução ${status.session.runId}`);
        if (status.result) console.log(terminalText(status.result));
        return status.state === 'consulta-indisponivel' ? 1 : 0;
      }
      console.log(`Consulte ou vincule com ${status.reconcileCommand}.`);
      return 1;
    }
    if (action === 'reconcile') {
      const result = await pilot.reconcile();
      console.log(`Tentativa ${result.id} vinculada à sessão ${result.session.threadId} · execução ${result.session.runId}.`);
      console.log(`Consultar com builderdev pilot status ${id}.`);
      return 0;
    }
    const task = await pilot.deliver(values.summary!, values.evidence!);
    console.log(`Entrega de ${task.id} registrada para conferência no Quadro (${task.status}).`);
    return 0;
  },
  lint(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    const cwd = process.cwd();
    const root = findProjectRoot(cwd);
    const mdFiles = (dir: string) => readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => join(dir, f));

    // Sem argumentos: planos, tarefas, entradas de memória, orçamento dos índices, .dev/CLAUDE.md e notas de retomada do projeto.
    const plans: string[] = [];
    const tasks: string[] = [];
    const entries: string[] = [];
    const claudeMds: string[] = [];
    const notes: string[] = [];
    const rolesPath = join(root, ROLES_FILE);
    let lintRoles = !positionals.length && existsSync(rolesPath);
    let missing = 0;
    if (!positionals.length && existsSync(join(root, PLANS_DIR))) plans.push(...mdFiles(join(root, PLANS_DIR)));
    if (!positionals.length && existsSync(join(root, TASKS_DIR))) {
      tasks.push(...mdFiles(join(root, TASKS_DIR)).filter((f) => !isTaskIndexPath(f)));
    }
    for (const target of positionals) {
      const abs = resolve(cwd, target);
      if (!existsSync(abs)) {
        console.error(`builderdev lint: caminho não encontrado: ${target}`);
        missing++;
        continue;
      }
      for (const file of statSync(abs).isDirectory() ? mdFiles(abs) : [abs]) {
        if (relative(rolesPath, file) === '') lintRoles = true;
        else if (isTaskIndexPath(file)) continue;
        else if (isTaskPath(file)) tasks.push(file);
        else if (isEntryPath(file)) entries.push(file);
        else if (isNotePath(file)) notes.push(file);
        else if (trackOfPath(file)) continue; // index.md gerado
        else if (basename(file) === 'CLAUDE.md') claudeMds.push(file);
        else plans.push(file);
      }
    }

    const reports: FileReport[] = [
      ...plans.map((file) => ({ file, problems: lintPlanFile(file) })),
      ...tasks.map((file) => ({ file, problems: lintTaskFile(file) })),
      ...(positionals.length ? (entries.length ? lintMemory(root, entries) : []) : lintMemory(root)),
      ...claudeMds.map((file) => ({ file, problems: lintClaudeMd(file) })),
      ...(positionals.length ? notes.map((file) => ({ file, problems: lintNote(readFileSync(file, 'utf8')) })) : lintNotes(root)),
      ...(lintRoles ? [{
        file: rolesPath,
        problems: readRoles(root, new Set(discoverSkills(root).map(({ id }) => id))).problems,
      }] : []),
    ].map((r) => ({ ...r, file: relative(cwd, r.file).split(sep).join('/') }));
    if (!reports.length) {
      if (!missing) console.log('nada a validar: nenhum plano nem entrada de memória encontrado');
      return missing ? 1 : 0;
    }

    console.log(formatReport(reports));
    const failed = reports.some((r) => r.problems.some((p) => p.severity === 'erro'));
    return failed || missing ? 1 : 0;
  },

  init(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    if (positionals.length > 1) throw new UsageError('init aceita no máximo uma pasta');
    const root = resolve(positionals[0] ?? '.');
    const actions = init(root);
    console.log(actions.length ? actions.join('\n') : 'nada a fazer: a estrutura .dev/ já existe');
    return 0;
  },

  sync(args) {
    const { values } = parseArgs({
      args,
      allowPositionals: false,
      options: { check: { type: 'boolean' }, json: { type: 'boolean' }, keep: { type: 'string', multiple: true }, 'keep-all': { type: 'boolean' } },
    });
    const root = findProjectRoot();
    if (!existsSync(join(root, '.dev'))) throw new ProjectError('nenhuma pasta .dev/ encontrada: rode builderdev init antes');
    if (values.check && (values.keep || values['keep-all'])) throw new UsageError('--check só compara: não combina com --keep nem --keep-all');

    if (values.check) {
      const check = checkSync(root);
      console.log(values.json ? JSON.stringify(check, null, 2) : formatCheck(check));
      return check.items.some((i) => i.state !== 'atual' && i.state !== 'editado') ? 1 : 0;
    }
    const result = applySync(root, undefined, { keep: values['keep-all'] ? 'all' : (values.keep ?? []) });
    if (values.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      if (result.actions.length) console.log(`${result.actions.join('\n')}\n`);
      console.log(formatCheck(result.check));
    }
    return 0;
  },

  status(args) {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: 'boolean' }, all: { type: 'boolean' } },
    });
    if (positionals.length > 1) throw new UsageError('status aceita no máximo um plano');
    const root = findProjectRoot();
    const plans = listPlans(root);
    const selected = positionals[0] ? [findPlan(root, positionals[0], plans)] : plans;
    const active = readState(root);
    const log = readPlanLog(root, { all: values.all, elsewhere: true });
    // O ritmo é do projeto: sai de todos os planos, mesmo quando só um é pedido.
    const allStatuses = plans.map((entry) => planStatusSafe(entry, log, active));
    const { pace } = readPace(root, plans.map((entry, i) => pacePlan(entry, allStatuses[i]!)), log.dates);
    const lost = lostTrailers(root, values.all ? undefined : log);
    const now = new Date();
    const views = selected.map((entry) => {
      const status = allStatuses[plans.indexOf(entry)]!;
      const result = outlook(pacePlan(entry, status), pace, active, now);
      return { status, outlook: result, line: formatOutlookLine(status, result, pace, now) };
    });

    if (values.json) {
      const entries = views.map(({ status, outlook: o }) => ({ ...status, forecast: o.forecast, deadline: o.deadline }));
      console.log(JSON.stringify({ active, pace, approvalSince: log.approvalSince, plans: entries, lostTrailers: lost }, null, 2));
    } else if (!views.length) {
      console.log(`nenhum plano em ${PLANS_DIR}/`);
    } else {
      console.log(views.map((v) => formatPlanStatus(v.status, v.line)).join('\n\n'));
      const awaiting = awaitingRefs(views.map((v) => v.status));
      if (awaiting.length) console.log(`\nAguardando validação: ${awaiting.join(', ')} (painel ou builderdev approve, no seu terminal).`);
      for (const item of lost) console.log(`\nAviso: ${formatLostTrailer(item)}`);
      if (active) {
        const ref = `${active.plan}/${active.phase}`;
        const phase = allStatuses.find((s) => s.id === active.plan)?.phases.find((p) => p.id === active.phase);
        if (!phase) console.log(`\nA fase ativa ${ref} não existe mais nos planos: builderdev stop para limpar.`);
        else if (phase.status === 'concluida') console.log(`\nA fase ativa ${ref} já está concluída: builderdev start <plano>/<próxima fase>.`);
        else if (phase.status === 'entregue') console.log(`\nA fase ativa ${ref} já foi entregue: builderdev stop, ou builderdev start <plano>/<próxima fase>.`);
      }
    }
    return views.some((v) => v.status.error) ? 1 : 0;
  },

  approve(args) {
    const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { all: { type: 'boolean' } } });
    if (positionals.length !== 1) throw new UsageError('uso: builderdev approve <plano>/<fase> | <plano> --all');
    if (!values.all && !positionals[0]!.includes('/')) throw new UsageError('uso: builderdev approve <plano>/<fase> | <plano> --all');
    allow('plan.decide', 'aprovar fase');
    const result = approvePhases(findProjectRoot(), positionals[0]!, { all: values.all });
    console.log(`aprovada${result.refs.length > 1 ? 's' : ''}: ${result.refs.join(', ')} (${result.hash.slice(0, 7)})`);
    if (result.clearedActive) console.log(`fase ativa ${result.clearedActive.plan}/${result.clearedActive.phase} encerrada`);
    return 0;
  },

  reject(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    if (positionals.length < 2) throw new UsageError('uso: builderdev reject <plano>/<fase> "<motivo>"');
    allow('plan.decide', 'rejeitar fase');
    const [ref, ...reason] = positionals;
    const result = rejectPhase(findProjectRoot(), ref!, reason.join(' '));
    console.log(`rejeitada: ${result.ref}; motivo gravado em ${result.note}, e a fase está ativa de novo`);
    return 0;
  },

  record(args) {
    const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { approve: { type: 'boolean' } } });
    if (positionals.length !== 1) throw new UsageError('uso: builderdev record <plano>/<fase> [--approve]');
    const result = recordPhase(findProjectRoot(), positionals[0]!, { approve: values.approve });
    console.log(`registrado: ${result.key}: ${result.ref} (${result.hash.slice(0, 7)})`);
    return 0;
  },

  start(args) {
    const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { force: { type: 'boolean' } } });
    if (positionals.length !== 1) throw new UsageError('uso: builderdev start <plano>/<fase> [--force]');
    const result = startPhase(findProjectRoot(), positionals[0]!, { force: values.force });
    for (const warning of result.warnings) console.error(`aviso: ${warning}`);
    const ref = `${result.state.plan}/${result.state.phase}`;
    const previous = result.previous ? `${result.previous.plan}/${result.previous.phase}` : null;
    const title = result.title ? ` · ${result.title}` : '';
    console.log(`fase ativa: ${ref}${title}${previous && previous !== ref ? ` (antes: ${previous})` : ''}`);
    return 0;
  },

  stop(args) {
    parseArgs({ args, allowPositionals: false, options: {} });
    const previous = clearState(findProjectRoot());
    console.log(previous ? `fase ${previous.plan}/${previous.phase} desativada` : 'nenhuma fase ativa');
    return 0;
  },

  gates(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    if (!positionals.length) throw new UsageError('uso: builderdev gates <caminhos...>');
    console.log(JSON.stringify(suggestGates(positionals)));
    return 0;
  },

  brief(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    if (positionals.length > 1) throw new UsageError('uso: builderdev brief [plano/fase]');
    const root = findProjectRoot();
    const ref = positionals[0] ? parsePhaseRef(positionals[0]) : readState(root);
    if (!ref) throw new ProjectError('nenhuma fase ativa: use builderdev start <plano>/<fase> ou builderdev brief <plano>/<fase>');
    process.stdout.write(brief(findPlan(root, ref.plan), ref.phase, root));
    return 0;
  },

  skills(args) {
    const { values } = parseArgs({ args, allowPositionals: false, options: { json: { type: 'boolean' } } });
    const skills = indexSkills(findProjectRoot());
    process.stdout.write(values.json ? `${JSON.stringify(skills, null, 2)}\n` : formatSkills(skills));
    return 0;
  },

  reindex(args) {
    parseArgs({ args, allowPositionals: false, options: {} });
    const root = findProjectRoot();
    const results = reindex(root);
    const taskResult = reindexTasks(root);
    if (!results.length && !taskResult) {
      throw new ProjectError('nenhuma pasta de memória, erros, referências ou tarefas encontrada: rode builderdev init');
    }
    let failed = false;
    for (const r of results) {
      const count = `${r.entries} ${r.entries === 1 ? 'entrada' : 'entradas'}`;
      console.log(`${(r.changed ? 'atualizado' : 'sem mudança').padEnd(12)}${r.path} (${count})`);
      for (const s of r.skipped) console.error(`aviso: ${s.message} em ${relative(process.cwd(), s.path).split(sep).join('/')}:${s.line}; a entrada ficou fora do índice`);
      if (r.overBudget) {
        console.error(`erro: ${r.path} tem ${r.lines} linhas (máximo ${INDEX_MAX_LINES}): funda ou remova entradas`);
        failed = true;
      }
    }
    if (taskResult) {
      const count = `${taskResult.entries} ${taskResult.entries === 1 ? 'tarefa' : 'tarefas'}`;
      console.log(`${(taskResult.changed ? 'atualizado' : 'sem mudança').padEnd(12)}${taskResult.path} (${count})`);
      for (const s of taskResult.skipped) {
        console.error(`aviso: ${s.message} em ${relative(process.cwd(), s.path).split(sep).join('/')}:${s.line}; a tarefa ficou fora do índice`);
      }
    }
    return failed ? 1 : 0;
  },

  task(args) {
    const [sub, ...rest] = args;
    if (sub === 'add') {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          status: { type: 'string' },
          owner: { type: 'string' },
          urgency: { type: 'string' },
          importance: { type: 'string' },
          module: { type: 'string' },
          tags: { type: 'string' },
          skills: { type: 'string' },
          body: { type: 'string' },
          json: { type: 'boolean' },
        },
      });
      const title = positionals.join(' ').trim();
      if (!title) throw new UsageError('uso: builderdev task add <titulo> [--status <st>] [--owner <o>] [--urgency <u>] [--importance <i>] [--module <m>] [--tags <a,b>] [--skills <a,b>] [--body <texto>] [--json]');
      const csv = (raw?: string) => (raw === undefined ? undefined : raw.split(',').map((s) => s.trim()).filter(Boolean));
      if (values.status !== undefined && TERMINAL_STATUSES.includes(values.status)) allow('task.decide', 'concluir/descartar tarefa');
      else allow('task.write');
      const task = createTask(findProjectRoot(), {
        title,
        status: values.status !== undefined ? parseChoice(values.status, TASK_STATUSES, '--status') : undefined,
        owner: values.owner !== undefined ? parseChoice(values.owner, TASK_OWNERS, '--owner') : undefined,
        urgency: values.urgency !== undefined ? parseChoice(values.urgency, TASK_LEVELS, '--urgency') : undefined,
        importance: values.importance !== undefined ? parseChoice(values.importance, TASK_LEVELS, '--importance') : undefined,
        ...(values.module !== undefined ? { module: values.module.trim() || null } : {}),
        ...(values.tags !== undefined ? { tags: csv(values.tags) } : {}),
        ...(values.skills !== undefined ? { skills: csv(values.skills) } : {}),
        ...(values.body !== undefined ? { body: values.body } : {}),
      });
      console.log(values.json ? JSON.stringify(task, null, 2) : `criado      ${task.path}`);
      return 0;
    }

    if (sub === 'list') {
      const { values } = parseArgs({
        args: rest,
        allowPositionals: false,
        options: {
          status: { type: 'string' },
          owner: { type: 'string' },
          json: { type: 'boolean' },
        },
      });
      const status = values.status !== undefined ? parseChoice(values.status, TASK_STATUSES, '--status') : undefined;
      const owner = values.owner !== undefined ? parseChoice(values.owner, TASK_OWNERS, '--owner') : undefined;
      const tasks = listTasks(findProjectRoot(), { status, owner });
      if (values.json) {
        console.log(JSON.stringify(tasks, null, 2));
      } else if (!tasks.length) {
        console.log(`nenhuma tarefa em ${TASKS_DIR}/`);
      } else {
        for (const t of tasks) {
          const extras = [t.module, t.plan ? `plano:${t.plan}` : ''].filter(Boolean).join(' · ');
          console.log(`${t.id} · ${t.status} · ${t.owner} · u:${t.urgency} i:${t.importance}${extras ? ` · ${extras}` : ''} - ${t.title}`);
        }
      }
      return 0;
    }

    if (sub === 'move') {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          status: { type: 'string' },
          owner: { type: 'string' },
          motivo: { type: 'string' },
          json: { type: 'boolean' },
        },
      });
      if (positionals.length !== 1) throw new UsageError('uso: builderdev task move <slug> --status <st> [--owner <o>] [--motivo <m>] [--json]');
      const status = values.status !== undefined ? parseChoice(values.status, TASK_STATUSES, '--status') : undefined;
      const owner = values.owner !== undefined ? parseChoice(values.owner, TASK_OWNERS, '--owner') : undefined;
      if (status === undefined && owner === undefined) {
        throw new UsageError('uso: builderdev task move <slug> --status <st> [--owner <o>] [--motivo <m>] [--json]');
      }
      if (status !== undefined && TERMINAL_STATUSES.includes(status)) allow('task.decide', 'concluir/descartar tarefa');
      else allow('task.write');
      const task = moveTask(findProjectRoot(), positionals[0]!, { status, owner, motivo: values.motivo });
      console.log(values.json ? JSON.stringify(task, null, 2) : `movida      ${task.id} → ${task.status}`);
      return 0;
    }

    if (sub === 'promote') {
      const { positionals, values } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
          plan: { type: 'string' },
          json: { type: 'boolean' },
        },
      });
      if (positionals.length !== 1) throw new UsageError('uso: builderdev task promote <slug> [--plan <id>] [--json]');
      allow('task.write');
      const result = promoteTask(findProjectRoot(), positionals[0]!, { planId: values.plan });
      console.log(values.json ? JSON.stringify(result, null, 2) : `promovida   ${result.task.id} → ${result.planPath}`);
      return 0;
    }

    throw new UsageError('uso: builderdev task <add|list|move|promote> ...');
  },

  entry(args) {
    const [sub, ...rest] = args;
    if (sub !== 'new') throw new UsageError('uso: builderdev entry new --track conhecimento|bug --slug <slug>');
    const { values } = parseArgs({ args: rest, allowPositionals: false, options: { track: { type: 'string' }, slug: { type: 'string' } } });
    if (!values.track || !values.slug) throw new UsageError('uso: builderdev entry new --track conhecimento|bug --slug <slug>');
    console.log(`criado      ${newEntry(findProjectRoot(), values.track, values.slug)}`);
    return 0;
  },

  recall(args) {
    const { positionals, values } = parseArgs({ args, allowPositionals: true, options: { full: { type: 'boolean' }, refs: { type: 'boolean' } } });
    const terms = parseTerms(positionals);
    if (!terms.length) throw new UsageError('uso: builderdev recall <termos...> [--full] [--refs]');
    const root = findProjectRoot();
    const hits = recall(root, terms, undefined, { refs: values.refs });
    console.log(hits.length ? formatRecall(root, hits, { full: values.full }) : `nenhuma entrada coincide com: ${terms.join(' ')}`);
    return 0;
  },

  async report(args) {
    const { values } = parseArgs({ args, allowPositionals: false, options: { json: { type: 'boolean' } } });
    const root = findProjectRoot();
    if (!existsSync(join(root, '.dev'))) throw new ProjectError('nenhuma pasta .dev/ encontrada: rode builderdev init antes');
    const now = new Date();
    const report = await buildProjectReport(root, now);
    console.log(values.json ? JSON.stringify(report, null, 2) : formatProjectReport(report, now));
    return 0;
  },

  stats(args) {
    const { values } = parseArgs({
      args,
      allowPositionals: false,
      options: { project: { type: 'string' }, 'split-at': { type: 'string' }, json: { type: 'boolean' } },
    });
    const splitAt = values['split-at'];
    if (splitAt !== undefined && !isIsoDate(splitAt)) throw new UsageError(`--split-at deve ser uma data AAAA-MM-DD, não "${splitAt}"`);
    const root = values.project ? resolve(values.project) : findProjectRoot();
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new ProjectError(`pasta do projeto não encontrada: ${values.project}`);
    const report = buildReport(root, { splitAt });
    if (!report.transcriptDirs.length) {
      throw new ProjectError(`nenhum histórico do Claude Code para ${root} em ${defaultProjectsDir()}`);
    }
    console.log(values.json ? JSON.stringify(report, null, 2) : formatStats(report));
    return 0;
  },

  migrate(args) {
    const [sub, ...rest] = args;
    if (sub !== 'split') throw new UsageError('uso: builderdev migrate split <arquivos...>');
    const { positionals } = parseArgs({ args: rest, allowPositionals: true, options: {} });
    if (!positionals.length) throw new UsageError('uso: builderdev migrate split <arquivos...>');
    const cwd = process.cwd();
    const root = findProjectRoot(cwd);
    if (!existsSync(join(root, '.dev'))) throw new ProjectError('nenhuma pasta .dev/ encontrada: rode builderdev init antes');
    const files = positionals.map((p) => resolve(cwd, p));
    const missing = positionals.filter((_, i) => !existsSync(files[i]!) || !statSync(files[i]!).isFile());
    if (missing.length) throw new ProjectError(`arquivo não encontrado: ${missing.join(', ')}`);
    console.log(formatSplit(splitFiles(root, files)));
    return 0;
  },

  // Resolve assim que o servidor sobe; o processo continua vivo por ele até o Ctrl+C.
  async dashboard(args) {
    const { values } = parseArgs({
      args,
      allowPositionals: false,
      options: { root: { type: 'string' }, port: { type: 'string' }, 'no-open': { type: 'boolean' } },
    });
    const root = resolve(values.root ?? '.');
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new ProjectError(`pasta não encontrada: ${values.root}`);
    const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
    if (!/^\d+$/.test(values.port ?? '0') || port > 65535) throw new UsageError(`--port deve ser um número de 0 a 65535, não "${values.port}"`);
    const uiDir = fileURLToPath(new URL('./ui/', import.meta.url));
    if (!existsSync(join(uiDir, 'index.html'))) throw new ProjectError(`UI não encontrada em ${uiDir}: rode npm run build`);

    const dashboard = await startServer({ root, port, uiDir }).catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') throw new ProjectError(`a porta ${port} já está em uso: escolha outra com --port <n> (0 pega uma livre)`);
      throw err;
    });
    const { projects } = await dashboard.scan();
    const count = `${projects.length} ${projects.length === 1 ? 'projeto' : 'projetos'}`;
    console.log(`painel em ${dashboard.url} (${count}; Ctrl+C encerra)`);
    if (!values['no-open']) openBrowser(dashboard.url);

    const shutdown = () => {
      void dashboard.close().then(() => process.exit(0));
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return 0;
  },

  hooks(args) {
    const [sub, ...rest] = args;
    if (rest.length || (sub !== 'install' && sub !== 'uninstall')) throw new UsageError('uso: builderdev hooks install | uninstall');
    const cwd = process.cwd();
    if (sub === 'install') {
      for (const r of installHooks(cwd)) {
        const note = r.backup ? ` (hook anterior preservado; cópia em ${r.backup})` : '';
        console.log(`${r.action.padEnd(12)}${r.path}${note}`);
      }
      if (!onPath('builderdev')) {
        console.error('aviso: builderdev não está no PATH, e os hooks ficam inertes até isso mudar (rode npm link no repositório do builderdev)');
      }
    } else {
      for (const r of uninstallHooks(cwd)) {
        const messages: Record<string, string> = {
          removido: `removido    ${r.path}`,
          restaurado: `restaurado  ${r.path} (hook anterior de volta; cópia .bak apagada)`,
          'bloco removido': `bloco do builderdev removido de ${r.path}`,
          ausente: `nada a fazer: ${r.path} não tem o bloco do builderdev`,
        };
        console.log(messages[r.action]);
      }
    }
    return 0;
  },

  // Chamado pelos hooks do Claude Code (hooks/hooks.json), com o JSON do evento no stdin.
  // Nunca sai com 2: no Stop, o código 2 bloquearia o fim do turno. Erro interno sai com 1, que o Claude Code só exibe.
  hook(args) {
    const [event, ...rest] = args;
    const run = event ? HOOKS[event] : undefined;
    if (!run || rest.length) {
      console.error(`builderdev hook: uso: builderdev hook ${Object.keys(HOOKS).join(' | ')}`);
      return 1;
    }
    try {
      const input = parseHookInput(readStdin());
      const root = hookProjectRoot(input);
      if (!root) return 0; // fora de um projeto BuilderDev: sem saída
      const output = run(root, input);
      if (output) process.stdout.write(`${JSON.stringify(output)}\n`);
    } catch (err) {
      console.error(`builderdev hook ${event}: ${(err as Error).message}`);
      return 1;
    }
    return 0;
  },

  // Chamado pelo git hook: avisa no stderr, mas nunca falha e nunca bloqueia o commit.
  'commit-msg'(args) {
    try {
      const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
      const [file, source] = positionals;
      if (!file) throw new UsageError('uso: builderdev commit-msg <arquivo> [origem]');
      prepareCommitMsg(file, source || undefined);
    } catch (err) {
      const hint = err instanceof ProjectError ? ' (fase ativa desatualizada? builderdev stop limpa)' : '';
      console.error(`builderdev commit-msg: ${(err as Error).message}${hint}; o commit segue sem o trailer`);
    }
    return 0;
  },

  'validate-commit'(args) {
    const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
    if (positionals.length !== 1) throw new UsageError('uso: builderdev validate-commit <arquivo>');
    const missing = validateDeliveryMessage(positionals[0]!);
    if (!missing.length) return 0;
    for (const problem of missing) console.error(`builderdev validate-commit: ${problem}`);
    return MISSING_AUDIT_EXIT;
  },

  // Chamado pelo git hook post-commit, com o commit já feito: avisa no stderr e nunca falha.
  'post-commit'(args) {
    try {
      parseArgs({ args, allowPositionals: false, options: {} });
      const result = postCommit();
      if (result.action === 'encerrada') {
        console.error(`builderdev: ${result.state!.plan}/${result.state!.phase} entregue; a fase deixou de estar ativa e espera validação`);
      }
    } catch (err) {
      console.error(`builderdev post-commit: ${(err as Error).message}; a fase ativa continua como estava`);
    }
    return 0;
  },
};

/** Cada evento devolve o JSON a imprimir no stdout, ou nada. */
const HOOKS: Record<string, (root: string, input: HookInput) => object | undefined> = {
  'session-start': (root, input) => sessionStart(root, input).output,
  stop: (root, input) => stopHook(root, input).output,
  'post-compact': (root, input) => {
    postCompact(root, input);
    return undefined;
  },
  guard: (_root, input) => guardHook(input).output,
};

/** Todo o stdin; vazio quando é um terminal ou não pôde ser lido. */
function readStdin(): string {
  if (process.stdin.isTTY) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

/** Executável `name` em alguma pasta do PATH, como o `sh` do git hook procuraria. */
function onPath(name: string): boolean {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .some((dir) => existsSync(join(dir, name)) || existsSync(join(dir, `${name}.exe`)));
}

/** Abre `url` no navegador padrão, sem esperar e sem falhar: a URL já foi impressa. */
function openBrowser(url: string): void {
  // No Windows, `start` é interno do cmd; o "" é o título da janela, que senão seria a URL.
  const [cmd, args, verbatim] =
    process.platform === 'win32'
      ? ['cmd', ['/d', '/c', 'start', '""', url], true]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url], false];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, windowsVerbatimArguments: verbatim });
  child.on('error', () => console.error('aviso: não deu para abrir o navegador; abra a URL acima'));
  child.unref();
}

function parseChoice<T extends string>(value: string, allowed: readonly T[], flag: string): T {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new UsageError(`${flag} inválido "${value}": use ${allowed.join(' | ')}`);
  }
  return value as T;
}

class UsageError extends Error {}

/** Texto do projeto ou do executor não controla o terminal. */
function terminalText(text: string): string {
  return text.replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/gu, '');
}

async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === '-h' || name === '--help' || name === 'help') {
    console.log(USAGE);
    return name ? 0 : 2;
  }
  if (name === '-v' || name === '--version') {
    console.log(pkg.version);
    return 0;
  }
  const command = commands[name];
  if (!command) {
    console.error(`builderdev: comando desconhecido "${name}"\n\n${USAGE}`);
    return 2;
  }
  try {
    return await command(rest);
  } catch (err) {
    // parseArgs lança TypeError com code ERR_PARSE_ARGS_* para opções inválidas.
    const code = (err as { code?: string }).code ?? '';
    if (err instanceof UsageError || code.startsWith('ERR_PARSE_ARGS')) {
      console.error(`builderdev ${name}: ${(err as Error).message}`);
      return 2;
    }
    if (err instanceof ProjectError || err instanceof GitError) {
      console.error(`builderdev ${name}: ${err.message}`);
      return 1;
    }
    throw err;
  }
}

process.exitCode = await main(process.argv.slice(2));
