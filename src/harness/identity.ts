// Identidade do host e dos projetos. O nome da pasta nunca identifica nada: cada clone recebe um marcador privado dentro
// do próprio diretório `.git` (não vai para o Git, acompanha a pasta quando ela é movida e não é copiado por um
// `git clone`). O host guarda no perfil do usuário o mapa de id para pasta canônica, e os clientes só enxergam o id.
import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { resolveConfigDir } from '../user-config';

export interface ProjectIdentity {
  id: string;
  /** Pasta canônica no host. Nunca sai para um cliente. */
  path: string;
}

export interface IdentityRegistry {
  hostId(): string;
  /** `null` quando a pasta não é um clone com `.git` próprio ou quando o `.git` não aceita o marcador. */
  resolve(dir: string): ProjectIdentity | null;
  /** Uma entrada por pasta, na mesma ordem; `null` onde `resolve` devolveria `null`. */
  resolveAll(dirs: readonly string[]): Array<ProjectIdentity | null>;
  /** A pasta de `id` dentro de `root`. Reexamina as pastas de `root` quando o caminho registrado deixou de valer. */
  locate(id: string, root: string): ProjectIdentity | null;
}

const MARKER = 'builderdev-project.json';
const ID = /^prj_[a-f0-9]{32}$/;
const HOST_ID = /^hst_[a-f0-9]{32}$/;
const win32 = process.platform === 'win32';

interface Registry {
  version: 1;
  hostId: string;
  projects: Record<string, { path: string }>;
}

const mint = (prefix: 'prj' | 'hst') => `${prefix}_${randomBytes(16).toString('hex')}`;
const normalize = (path: string) => (win32 ? resolve(path).toLowerCase() : resolve(path));
const samePath = (a: string, b: string) => normalize(a) === normalize(b);

/** O `.git` da pasta quando é um diretório próprio. Worktrees e submódulos usam um arquivo e ficam de fora. */
function gitDirOf(dir: string): string | null {
  try {
    const dotGit = join(dir, '.git');
    return lstatSync(dotGit).isDirectory() ? dotGit : null;
  } catch {
    return null;
  }
}

function readMarker(gitDir: string | null): string | null {
  if (!gitDir) return null;
  try {
    const file = join(gitDir, MARKER);
    const entry = lstatSync(file);
    if (!entry.isFile() || entry.size > 1024) return null;
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
    const id = data && typeof data === 'object' ? (data as { id?: unknown }).id : undefined;
    return typeof id === 'string' && ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Grava o marcador. Sem `replace`, uma pasta que ganhou o marcador no meio do caminho vence e o id dela é lido. */
function writeMarker(gitDir: string, id: string, replace: boolean): string | null {
  const content = `${JSON.stringify({ version: 1, id, createdAt: new Date().toISOString() })}\n`;
  const file = join(gitDir, MARKER);
  try {
    if (!replace) {
      writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
      return id;
    }
    const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
    return id;
  } catch (error) {
    if (!replace && (error as NodeJS.ErrnoException).code === 'EEXIST') return readMarker(gitDir);
    return null;
  }
}

export function createIdentityRegistry({ configDir, env = process.env }: { configDir?: string; env?: NodeJS.ProcessEnv } = {}): IdentityRegistry {
  const file = () => join(resolveConfigDir(configDir, env), 'harness', 'identity.json');

  function load(): Registry {
    let raw: string;
    try {
      raw = readFileSync(file(), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, hostId: mint('hst'), projects: {} };
      throw error;
    }
    try {
      const data: unknown = JSON.parse(raw.replace(/^\uFEFF/u, ''));
      const record = data as { version?: unknown; hostId?: unknown; projects?: unknown };
      if (record.version !== 1 || typeof record.hostId !== 'string' || !HOST_ID.test(record.hostId) ||
          !record.projects || typeof record.projects !== 'object' || Array.isArray(record.projects)) throw new Error();
      const projects: Registry['projects'] = {};
      for (const [id, entry] of Object.entries(record.projects)) {
        const path = (entry as { path?: unknown } | null)?.path;
        if (ID.test(id) && typeof path === 'string') projects[id] = { path };
      }
      return { version: 1, hostId: record.hostId, projects };
    } catch {
      // Preserva o arquivo ilegível para investigação e recomeça: os ids dos projetos continuam nos marcadores.
      renameSync(file(), `${file()}.ilegivel-${Date.now()}`);
      return { version: 1, hostId: mint('hst'), projects: {} };
    }
  }

  function save(registry: Registry): void {
    const target = file();
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    const temp = `${target}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(temp, `${JSON.stringify(registry, null, 2)}\n`, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temp, target);
    } finally {
      rmSync(temp, { force: true });
    }
  }

  /** Resolve uma pasta sobre o registro em memória. Devolve `changed` quando o registro precisa ser regravado. */
  function resolveIn(registry: Registry, rawDir: string): { identity: ProjectIdentity | null; changed: boolean } {
    let dir: string;
    try {
      dir = realpathSync.native(rawDir);
    } catch {
      return { identity: null, changed: false };
    }
    const gitDir = gitDirOf(dir);
    if (!gitDir) return { identity: null, changed: false };
    let id = readMarker(gitDir);
    let changed = false;
    if (id) {
      const entry = registry.projects[id];
      if (!entry) {
        registry.projects[id] = { path: dir };
        changed = true;
      } else if (!samePath(entry.path, dir)) {
        // Outro caminho já é dono deste id. Se ele ainda existe com o mesmo marcador, esta pasta é uma cópia e ganha
        // identidade própria; senão a pasta foi movida e o registro a acompanha.
        let registeredAlive = false;
        try {
          registeredAlive = readMarker(gitDirOf(realpathSync.native(entry.path))) === id;
        } catch { /* a pasta registrada sumiu */ }
        if (registeredAlive) {
          const fresh = mint('prj');
          if (!writeMarker(gitDir, fresh, true)) return { identity: null, changed: false };
          id = fresh;
          registry.projects[id] = { path: dir };
        } else {
          entry.path = dir;
        }
        changed = true;
      }
    } else {
      const fresh = writeMarker(gitDir, mint('prj'), false);
      if (!fresh) return { identity: null, changed: false };
      id = fresh;
      registry.projects[id] = { path: dir };
      changed = true;
    }
    return { identity: { id, path: dir }, changed };
  }

  function resolveMany(dirs: readonly string[]): Array<ProjectIdentity | null> {
    const registry = load();
    let changed = !existsRegistry();
    const found: Array<ProjectIdentity | null> = [];
    for (const dir of dirs) {
      const result = resolveIn(registry, dir);
      found.push(result.identity);
      changed ||= result.changed;
    }
    if (changed) save(registry);
    return found;
  }

  function existsRegistry(): boolean {
    try {
      lstatSync(file());
      return true;
    } catch {
      return false;
    }
  }

  return {
    hostId() {
      const registry = load();
      if (!existsRegistry()) save(registry);
      return registry.hostId;
    },
    resolve: (dir) => resolveMany([dir])[0] ?? null,
    resolveAll: resolveMany,
    locate(id, root) {
      if (!ID.test(id)) return null;
      let canonicalRoot: string;
      try {
        canonicalRoot = realpathSync.native(root);
      } catch {
        return null;
      }
      const inRoot = (path: string) => samePath(dirname(path), canonicalRoot);
      const registered = load().projects[id];
      if (registered) {
        try {
          const path = realpathSync.native(registered.path);
          if (inRoot(path) && readMarker(gitDirOf(path)) === id) return { id, path };
        } catch { /* o caminho registrado deixou de valer: reexamina abaixo */ }
      }
      const dirs = readdirSync(canonicalRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
        .map((entry) => join(canonicalRoot, entry.name));
      return resolveMany(dirs).find((identity) => identity?.id === id && inRoot(identity.path)) ?? null;
    },
  };
}
