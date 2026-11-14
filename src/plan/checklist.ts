// Itens da `### Validação visual` de uma fase. Sem nenhum import em tempo de execução: o painel (navegador) usa
// `checklistItems` para separar o que é do humano.
import type { Plan, Section } from './parse';

export type CheckOwner = 'auto' | 'humano';

export interface CheckItem {
  owner: CheckOwner;
  /** Texto do item sem o marcador da lista e sem o `(auto)`/`(humano)`, com as linhas de continuação. */
  text: string;
}

const ITEM = /^ {0,1}[-*+][ \t]+(.*)$/;
const OWNER = /^\((auto|humano)\)[ \t]*/i;

/**
 * Itens de primeiro nível da lista em `md`. Cada item começa por `(auto)` ou `(humano)`; sem marcador, vale como
 * `(humano)`, então os planos antigos continuam válidos. Linhas indentadas seguem com o item anterior.
 */
export function checklistItems(md: string): CheckItem[] {
  const items: CheckItem[] = [];
  for (const line of md.split(/\r?\n/)) {
    const m = ITEM.exec(line);
    if (m) {
      const owner = OWNER.exec(m[1]!);
      items.push({ owner: owner ? (owner[1]!.toLowerCase() as CheckOwner) : 'humano', text: m[1]!.slice(owner?.[0].length ?? 0).trim() });
    } else if (items.length && /^\s+\S/.test(line)) {
      const last = items[items.length - 1]!;
      last.text = `${last.text}\n${line.trim()}`;
    }
  }
  return items;
}

/** Quantos itens da `### Validação visual` da fase `phaseId` ficam para o humano; 0 sem a seção. */
export function humanChecks(plan: Plan, phaseId: string): number {
  const md = visualValidation(plan, phaseId);
  return md === null ? 0 : checklistItems(md).filter((i) => i.owner === 'humano').length;
}

/** Texto cru da `### Validação visual` da fase, sem o título; `null` sem a fase no corpo ou sem a seção. */
export function visualValidation(plan: Plan, phaseId: string): string | null {
  const body = plan.bodyPhases.find((b) => b.id === phaseId);
  const section = body && findSection(body.sections, 'validação visual');
  if (!section) return null;
  return plan.lines.slice(section.line, section.endLine).join('\n').replace(/<!--[\s\S]*?-->/g, '');
}

function findSection(sections: Section[], title: string): Section | undefined {
  for (const s of sections) {
    if (s.title.trim().toLowerCase() === title) return s;
    const child = findSection(s.children, title);
    if (child) return child;
  }
  return undefined;
}
