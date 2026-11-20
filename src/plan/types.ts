import { join } from 'node:path';
import { pluginTemplatesDir } from '../init';
import { isRole, type Role } from '../skills/roles';
import { isGate, type Gate } from './gates';
import { readPlan } from './parse';

export const PLAN_TYPES = ['feature', 'bugfix', 'refactor', 'ui', 'performance', 'migracao', 'investigacao'] as const;
export type PlanType = (typeof PLAN_TYPES)[number];

export interface PlanProfile {
  sections: string[];
  gates: Gate[];
  roles: Role[];
  research: boolean;
  guidance: string;
}

/** Ausente vale feature. O lint informa quando o valor foi declarado e é inválido. */
export function planType(value: unknown): PlanType | null {
  if (value === undefined) return 'feature';
  return PLAN_TYPES.find((t) => t === value) ?? null;
}

/** O perfil pertence ao plugin e é lido sob demanda, inclusive no painel. */
export function readPlanProfile(type: PlanType): PlanProfile {
  const path = join(pluginTemplatesDir(), 'types', `${type}.md`);
  const { frontmatter: { sections, gates, roles, research }, lines, bodyStartLine } = readPlan(path);
  if (!isTextList(sections) || !Array.isArray(roles) || !roles.every(isRole) || !Array.isArray(gates) || !gates.every(isGate) || typeof research !== 'boolean') {
    throw new Error(`perfil de plano inválido em ${path}`);
  }
  return { sections, gates, roles, research, guidance: lines.slice(bodyStartLine - 1).join('\n').trim() };
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' && item.trim() !== '');
}

export function closestPlanType(value: string): PlanType {
  const word = value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const prefix = PLAN_TYPES.find((type) => type.startsWith(word));
  return prefix ?? PLAN_TYPES.reduce((best, type) => editDistance(word, type) < editDistance(word, best) ? type : best);
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, char] of [...a].entries()) {
    const previous = row;
    row = [i + 1];
    for (const [j, other] of [...b].entries()) {
      row.push(Math.min(row[j]! + 1, previous[j + 1]! + 1, previous[j]! + Number(char !== other)));
    }
  }
  return row[b.length]!;
}
