import type { HookInput } from './common';

/**
 * O que a IA não pode rodar: aprovar ou rejeitar fase, ou escrever o trailer de aprovação à mão. `builderdev record
 * --approve` também aprova. Casa no texto inteiro do comando, com ou sem `npx`, `node dist/cli.js` ou extensão. O
 * trailer só é negado junto de um comando `git`: ler ou buscar o texto (`grep Plan-Approve`) continua livre.
 */
const DENIED: Array<{ pattern: RegExp; what: string }> = [
  { pattern: /\b(builderdev(\.cmd|\.exe|\.ps1)?|cli\.m?js)["']?\s+(approve|reject)\b/i, what: 'aprovar ou rejeitar fase' },
  { pattern: /\b(builderdev(\.cmd|\.exe|\.ps1)?|cli\.m?js)["']?\s+record\b[^\n]*--approve\b/i, what: 'registrar aprovação de fase' },
  { pattern: /\b(builderdev(\.cmd|\.exe|\.ps1)?|cli\.m?js)["']?\s+task\s+(move|add)\b[^\n]*--status(?:\s+|=)["']?(concluida|descartada)\b/i, what: 'concluir ou descartar tarefa' },
  { pattern: /^(?=[\s\S]*\bgit(\.exe)?\s)[\s\S]*Plan-Approve/i, what: 'escrever o trailer Plan-Approve' },
  // As rotas de escrita do painel (curl, Invoke-WebRequest, fetch num script): a página traz o token, então só o
  // servidor não basta para separar o humano da IA.
  { pattern: /\/phases\/[^\s/"'?]+\/(approve|reject)\b/i, what: 'aprovar ou rejeitar fase pelo painel' },
  { pattern: /\/tasks\/[^\s/"'?]+\/review\b/i, what: 'validar ou rejeitar tarefa pelo painel' },
  {
    pattern: /^(?=[\s\S]*\/tasks(?:\/[^\s/"'?]+)?\b)[\s\S]*(?:\\?["'])?status(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?(concluida|descartada)\b/i,
    what: 'concluir ou descartar tarefa pelo painel',
  },
  {
    pattern: /^(?=[\s\S]*\/tasks\/batch\b)[\s\S]*(?:(?:\\?["'])?action(?:\\?["'])?\s*[:=]\s*(?:\\?["'])?(?:archive|discard)\b|(?:\\?["'])?(?:archive|discard)(?:\\?["'])?\s*[:=]\s*true\b)/i,
    what: 'descartar tarefas em lote pelo painel',
  },
];

export interface GuardResult {
  /** O motivo da negação; `null` quando o comando passa. */
  denied: string | null;
  /** JSON que o hook imprime no stdout; ausente quando o comando passa. */
  output?: {
    hookSpecificOutput: { hookEventName: 'PreToolUse'; permissionDecision: 'deny'; permissionDecisionReason: string };
  };
}

/**
 * Hook `PreToolUse` das ferramentas de shell (Bash e PowerShell): nega o comando que aprova ou rejeita uma fase. A fase
 * só fica concluída com aprovação humana, e a IA não aprova o próprio trabalho. Fora de um projeto com `.dev/`, o CLI
 * nem chama este hook.
 */
export function guardHook(input: HookInput): GuardResult {
  const command = typeof input.tool_input?.command === 'string' ? input.tool_input.command : '';
  const hit = command && DENIED.find(({ pattern }) => pattern.test(command));
  if (!hit) return { denied: null };
  const reason =
    `builderdev: ${hit.what} é decisão do humano, não da IA. Termine dizendo que a fase está entregue e o que conferir; ` +
    'quem valida roda builderdev approve ou builderdev reject no próprio terminal, fora da sessão, ou usa o painel.';
  return {
    denied: reason,
    output: { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } },
  };
}
