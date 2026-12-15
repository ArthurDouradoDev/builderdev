// Política de ações do host. Toda entrada (CLI, painel, API v1) consulta `authorize` com um ator que o host resolveu:
// quem escreve o corpo do pedido nunca escolhe o papel. Negar é o padrão: ação desconhecida, ator sem concessão e
// projeto fora do escopo são recusados.
import { AGENT_ENV } from '../plan/approve';
import { ProjectError } from '../plan/find';
import { ACTIONS, type Action, type ActorKind } from './contracts';

/** Do menor ao maior poder. `reply` fica reservado para responder perguntas (f6). */
export const LEVELS = ['read', 'reply', 'control', 'approve'] as const;
export type Level = (typeof LEVELS)[number];

export interface Actor {
  kind: ActorKind;
  /** Identificador opaco, estável por pessoa, dispositivo ou agente. */
  id: string;
  /** O que classificou o ator, por exemplo a variável de ambiente que denuncia uma sessão de agente. */
  via?: string;
  /**
   * Concessões por projeto. Ausente significa o escopo local implícito: a pessoa no terminal ou no painel e o agente
   * na própria sessão. Um dispositivo sempre precisa de concessões, e quem as tem só alcança o que elas listam.
   */
  grants?: Readonly<Record<string, Level>>;
}

interface Rule {
  level: Level;
  /** Só o usuário decide. Agente e dispositivo são recusados, mesmo com concessão (a f16 abrirá a exceção do dispositivo). */
  humanOnly: boolean;
  /** Pode ser concedida a quem tem `grants`. Configuração do host não pode. */
  delegable: boolean;
  label: string;
}

const RULES: Record<Action, Rule> = {
  'project.read': { level: 'read', humanOnly: false, delegable: true, label: 'consultar projeto' },
  'work.read': { level: 'read', humanOnly: false, delegable: true, label: 'consultar trabalho' },
  'attempt.preview': { level: 'read', humanOnly: false, delegable: true, label: 'ver a prévia da tentativa' },
  'attempt.read': { level: 'read', humanOnly: false, delegable: true, label: 'consultar tentativa' },
  'attempt.start': { level: 'control', humanOnly: true, delegable: true, label: 'iniciar tentativa' },
  'attempt.deliver': { level: 'control', humanOnly: true, delegable: true, label: 'registrar entrega' },
  'task.write': { level: 'control', humanOnly: false, delegable: true, label: 'alterar tarefa' },
  'task.decide': { level: 'approve', humanOnly: true, delegable: true, label: 'concluir, descartar ou validar tarefa' },
  'project.write': { level: 'control', humanOnly: false, delegable: true, label: 'alterar projeto' },
  'plan.decide': { level: 'approve', humanOnly: true, delegable: true, label: 'aprovar ou rejeitar fase' },
  'config.write': { level: 'control', humanOnly: false, delegable: false, label: 'alterar a configuração do host' },
};

export type DenyReason =
  | 'unknown_action'
  | 'human_only'
  | 'no_grant'
  | 'no_scope'
  | 'insufficient_level'
  | 'not_delegable';

export type Decision = { allowed: true } | { allowed: false; reason: DenyReason; message: string };

export class PolicyError extends ProjectError {
  constructor(readonly action: string, readonly reason: DenyReason, message: string) {
    super(message);
    this.name = 'PolicyError';
  }
}

/** Ator do processo atual: uma sessão de agente deixa variáveis no ambiente, o terminal da pessoa não. */
export function actorFromEnv(env: NodeJS.ProcessEnv = process.env): Actor {
  const via = AGENT_ENV.find((key) => env[key]);
  return via ? { kind: 'agent', id: 'agent:local', via } : { kind: 'user', id: 'user:local' };
}

export function authorize(
  actor: Actor,
  action: Action,
  options: { projectId?: string; label?: string } = {},
): Decision {
  const rule = Object.hasOwn(RULES, action) ? RULES[action] : undefined;
  const label = options.label ?? rule?.label ?? action;
  const deny = (reason: DenyReason, message: string): Decision => ({ allowed: false, reason, message });
  if (!rule) return deny('unknown_action', `${label}: ação desconhecida`);

  if (rule.humanOnly && actor.kind !== 'user') {
    return deny(
      'human_only',
      actor.via
        ? `${label} é decisão do humano e foi recusado dentro de uma sessão de agente (${actor.via} definido): rode no seu terminal, fora da sessão, ou use o painel`
        : `${label} é decisão do humano e foi recusado: o ator é ${actor.kind}`,
    );
  }

  if (!actor.grants) {
    // Escopo local implícito. Um dispositivo nunca o recebe: ele existe só pelo que lhe foi concedido.
    return actor.kind === 'device' ? deny('no_grant', `${label}: o dispositivo não tem concessões`) : { allowed: true };
  }
  if (!rule.delegable) return deny('not_delegable', `${label}: não pode ser concedido a este ator`);
  if (!options.projectId) return deny('no_scope', `${label}: informe o projeto`);
  const level = Object.hasOwn(actor.grants, options.projectId) ? actor.grants[options.projectId] : undefined;
  if (!level) return deny('no_grant', `${label}: o ator não tem acesso a este projeto`);
  if (LEVELS.indexOf(level) < LEVELS.indexOf(rule.level)) {
    return deny('insufficient_level', `${label}: a concessão neste projeto é só ${level}`);
  }
  return { allowed: true };
}

/** Como `authorize`, mas lança `PolicyError` (um `ProjectError`: a CLI mostra a mensagem e sai com 1). */
export function assertAllowed(
  actor: Actor,
  action: Action,
  options: { projectId?: string; label?: string } = {},
): void {
  const decision = authorize(actor, action, options);
  if (!decision.allowed) throw new PolicyError(action, decision.reason, decision.message);
}

/** Ações de projeto que o ator pode usar. Os clientes só oferecem controles para elas. */
export function allowedActions(actor: Actor, projectId?: string): Action[] {
  return ACTIONS.filter((action) => action !== 'config.write' && authorize(actor, action, { projectId }).allowed);
}

// ---------------------------------------------------------------------------------------------------------------
// Filtro de saída
// ---------------------------------------------------------------------------------------------------------------

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Troca caminhos absolutos do computador por marcadores. `known` são as pastas que o host sabe (projeto, perfil,
 * home); o resto é pego por formato (unidade do Windows, compartilhamento de rede e raízes comuns do Unix). Mensagens
 * de erro, resultado de agente e avisos passam por aqui antes de sair do host.
 */
export function redactPaths(text: string, known: readonly string[] = []): string {
  const insensitive = process.platform === 'win32';
  const roots = new Set<string>();
  for (const root of known) {
    if (root.length < 3) continue;
    roots.add(root);
    roots.add(root.replaceAll('\\', '/'));
    roots.add(root.replaceAll('/', '\\'));
  }
  let out = text;
  for (const root of [...roots].sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(escapeRegExp(root), insensitive ? 'gi' : 'g'), '<local>');
  }
  return out
    .replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'`<>|*?]*/g, '<caminho>')
    .replace(/\\\\[^\s\\"'`<>|]+\\[^\s"'`<>|]*/g, '<caminho>')
    .replace(/(^|[\s"'`(=])\/(?:home|Users|root|var|tmp|etc|opt|mnt|private|srv|usr)\/[^\s"'`<>|)]*/g, '$1<caminho>');
}
