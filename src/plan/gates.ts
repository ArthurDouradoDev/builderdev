export const GATES = ['seguranca', 'performance', 'design', 'ux'] as const;
export type Gate = (typeof GATES)[number];

export function isGate(value: unknown): value is Gate {
  return GATES.some((gate) => gate === value);
}

/** Portões declarados. A ordem é a do plano; o lint trata valores inválidos. */
export function phaseGates(value: unknown): Gate[] {
  return Array.isArray(value) ? [...new Set(value.filter(isGate))] : [];
}

const SECURITY_PATH = /(?:^|[\/._\s-])(?:authz?|authentication|authorization|autenticacao|autorizacao|oauth\d*|login|sessions?|sessao|sessoes|tokens?|sql|migrate|migrations?|migracao|migracoes|api)(?=$|[\/._\s-])/;
const DESIGN_PATH = /(?:^|[\/._\s-])(?:components?|componentes?|styles?|estilos?|pages?|paginas?|ui)(?=$|[\/._\s-])|\.(?:css|scss|sass|less|vue|svelte)$/;

/** O resultado é estável mesmo se a ordem dos caminhos mudar. */
export function suggestGates(files: readonly string[]): Gate[] {
  const paths = files.map((file) => file.replace(/\\/g, '/').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().normalize('NFD').replace(/\p{M}/gu, ''));
  const gates: Gate[] = [];
  if (paths.some((path) => SECURITY_PATH.test(path))) gates.push('seguranca');
  if (paths.some((path) => DESIGN_PATH.test(path))) gates.push('design');
  return gates;
}

export function auditNoteExample(gates: Gate[]): string {
  return `Auditoria: ${gates.map((gate) => `${gate} <resultado>`).join(' · ')}`;
}

/** A nota registra resultados por portão, como `seguranca ok · design 2 achados`. */
export function missingGateAudits(gates: Gate[], audit?: string): Gate[] {
  const recorded = new Set(audit?.split('·').flatMap((item) => {
    const match = /^(\w+)(?:\s*:\s*|\s+)([^\s:].*)$/i.exec(item.trim());
    return match && match[2] !== '<resultado>' ? [match[1]!.toLowerCase()] : [];
  }));
  return gates.filter((gate) => !recorded.has(gate));
}
