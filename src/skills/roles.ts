import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LineCounter, isMap, isScalar, parseDocument } from 'yaml';
import type { Problem } from '../plan/lint';

export const ROLES = ['design', 'identidade-visual', 'ux', 'seguranca', 'performance', 'testes', 'docs'] as const;
export type Role = (typeof ROLES)[number];
export const ROLES_FILE = '.dev/skills.yml';

interface Assignment {
  skill: string;
  why: string;
}

export function isRole(value: unknown): value is Role {
  return ROLES.some((role) => role === value);
}

export function readRoles(root: string, installed?: ReadonlySet<string>): { roles: Map<Role, Assignment>; problems: Problem[] } {
  const roles = new Map<Role, Assignment>();
  const problems: Problem[] = [];
  const path = join(root, ROLES_FILE);
  if (!existsSync(path)) return { roles, problems };

  const counter = new LineCounter();
  const doc = parseDocument(readFileSync(path, 'utf8'), { lineCounter: counter });
  const issue = (offset: number, code: string, message: string, severity: Problem['severity'] = 'erro') => {
    problems.push({ line: counter.linePos(offset).line, code, message, severity });
  };
  const firstError = doc.errors[0];
  if (firstError) {
    issue(firstError.pos[0], 'roles-yaml-invalid', firstError.message.split('\n')[0]!);
  } else if (doc.contents && !isMap(doc.contents)) {
    issue(0, 'roles-yaml-invalid', 'skills.yml deve ser um mapa de papéis');
  } else if (isMap(doc.contents)) {
    for (const { key, value } of doc.contents.items) {
      const offset = isScalar(key) ? (key.range?.[0] ?? 0) : 0;
      const role = isScalar(key) ? key.value : undefined;
      if (role === 'disabled') continue;
      if (!isRole(role)) {
        issue(offset, 'role-invalid', `papel "${String(role)}" inválido. Use ${ROLES.join(', ')}`);
        continue;
      }
      const skill: unknown = isMap(value) ? value.get('skill') : undefined;
      const why: unknown = isMap(value) ? value.get('why') : undefined;
      if (typeof skill !== 'string' || !/^\S+$/.test(skill.trim()) || typeof why !== 'string' || !why.trim()) {
        issue(offset, 'role-assignment-invalid', `${role} deve ter "skill" com o nome da skill e "why" com o motivo da escolha`);
        continue;
      }
      const name = skill.trim();
      roles.set(role, { skill: name, why: why.trim() });
      if (installed && !installed.has(name)) {
        issue(offset, 'role-skill-missing', `${role}: skill "${name}" ausente do índice local. Confira com builderdev skills`, 'aviso');
      }
    }
  }
  return { roles, problems };
}
