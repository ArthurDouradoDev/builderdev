import { join } from 'node:path';
import { pluginTemplatesDir } from '../init';
import { isRole, readRoles, type Role } from '../skills/roles';
import { phaseGates } from './gates';
import type { Plan, YamlPhase } from './parse';
import { planType, readPlanProfile } from './types';

export function resolvePhaseSkills(root: string, plan: Plan, phase: YamlPhase) {
  const type = planType(plan.frontmatter.type);
  const configured = phase.data.skills;
  const roles = configured === undefined && type ? readPlanProfile(type).roles : configured;
  const declared = Array.isArray(roles) ? roles.filter(isRole) : [];
  const effective = [...new Set<Role>([...declared, ...phaseGates(phase.data.gates)])];
  if (!effective.length) return [];

  const { roles: assignments } = readRoles(root);
  return effective.map((role) => ({
    role,
    skill: assignments.get(role)?.skill,
    checklist: join(pluginTemplatesDir(), 'gates', `${role}.md`),
  }));
}

export function phaseSkillsLine(skills: ReturnType<typeof resolvePhaseSkills>): string | null {
  if (!skills.length) return null;
  return `Skills da fase: ${skills.map(({ role, skill }) => `${role} → ${skill ?? `checklist (${role}.md)`}`).join(' · ')}`;
}
