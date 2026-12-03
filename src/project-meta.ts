import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProjectError } from './plan/find';
import { planDate } from './plan/lint';

export const PROJECT_PRIORITIES = ['foco', 'ativo', 'proximo', 'pausado', 'arquivado'] as const;
export type ProjectPriority = (typeof PROJECT_PRIORITIES)[number];

export const APETITE_MIN = 1;
export const APETITE_MAX = 52;

export interface ProjectMeta {
  projectPriority: ProjectPriority;
  goal: string | null;
  apetite: number | null;
  startedAt: string | null;
}

export type ProjectMetaPatch = Partial<ProjectMeta>;

export class ProjectMetaError extends ProjectError {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectMetaError';
  }
}

export function defaultProjectMeta(): ProjectMeta {
  return {
    projectPriority: 'ativo',
    goal: null,
    apetite: null,
    startedAt: null,
  };
}

function isProjectPriority(value: unknown): value is ProjectPriority {
  return typeof value === 'string' && (PROJECT_PRIORITIES as readonly string[]).includes(value);
}

function isValidApetite(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= APETITE_MIN && value <= APETITE_MAX;
}

/** Normaliza um objeto JSON lido para `ProjectMeta` com fallback seguro por campo. */
export function normalizeProjectMeta(raw: unknown): ProjectMeta {
  const meta = defaultProjectMeta();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return meta;
  const data = raw as Record<string, unknown>;

  if (isProjectPriority(data.projectPriority)) meta.projectPriority = data.projectPriority;
  if (typeof data.goal === 'string' && data.goal.trim()) meta.goal = data.goal.trim();
  if (isValidApetite(data.apetite)) meta.apetite = data.apetite;
  const started = planDate(data.startedAt);
  if (started !== null) meta.startedAt = started;

  return meta;
}

/** Lê os metadados de portfólio de `.dev/builderdev.json` (retorna defaults se ausente/inválido). */
export function readProjectMeta(root: string): ProjectMeta {
  const file = join(root, '.dev', 'builderdev.json');
  if (!existsSync(file)) return defaultProjectMeta();
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    return normalizeProjectMeta(raw);
  } catch {
    return defaultProjectMeta();
  }
}

/** Valida e aplica alterações parciais em `.dev/builderdev.json`, preservando campos do sync e extras. */
export function writeProjectMeta(root: string, patch: ProjectMetaPatch): ProjectMeta {
  const validated: ProjectMetaPatch = {};

  if ('projectPriority' in patch && patch.projectPriority !== undefined) {
    if (!isProjectPriority(patch.projectPriority)) {
      throw new ProjectMetaError(`projectPriority inválido: use ${PROJECT_PRIORITIES.join(', ')}`);
    }
    validated.projectPriority = patch.projectPriority;
  }

  if ('goal' in patch && patch.goal !== undefined) {
    if (patch.goal === null) {
      validated.goal = null;
    } else if (typeof patch.goal === 'string') {
      validated.goal = patch.goal.trim() || null;
    } else {
      throw new ProjectMetaError('goal deve ser texto ou null');
    }
  }

  if ('apetite' in patch && patch.apetite !== undefined) {
    if (patch.apetite === null) {
      validated.apetite = null;
    } else if (isValidApetite(patch.apetite)) {
      validated.apetite = patch.apetite;
    } else {
      throw new ProjectMetaError(`apetite deve ser um inteiro entre ${APETITE_MIN} e ${APETITE_MAX}, ou null`);
    }
  }

  if ('startedAt' in patch && patch.startedAt !== undefined) {
    if (patch.startedAt === null) {
      validated.startedAt = null;
    } else if (typeof patch.startedAt === 'string') {
      const valid = planDate(patch.startedAt);
      if (valid === null || patch.startedAt.trim() !== valid) {
        throw new ProjectMetaError('startedAt deve ser uma data válida AAAA-MM-DD ou null');
      }
      validated.startedAt = valid;
    } else {
      throw new ProjectMetaError('startedAt deve ser texto AAAA-MM-DD ou null');
    }
  }

  const file = join(root, '.dev', 'builderdev.json');
  let base: Record<string, unknown>;
  if (existsSync(file)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
    } catch {
      throw new ProjectMetaError('.dev/builderdev.json contém JSON inválido');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ProjectMetaError('.dev/builderdev.json deve ser um objeto JSON');
    }
    base = { ...(parsed as Record<string, unknown>) };
  } else {
    base = { version: null, synced: '', managed: {} };
  }

  const next: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(validated)) {
    if (value !== undefined) next[key] = value;
  }

  // Mantém `managed` por último para o diff do arquivo versionado ficar limpo.
  const ordered: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (key !== 'managed') ordered[key] = next[key];
  }
  if ('managed' in next) ordered.managed = next.managed;

  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.builderdev-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(ordered, null, 2)}\n`, 'utf8');
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }

  return normalizeProjectMeta(ordered);
}
