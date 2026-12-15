// Validação executável dos contratos. Sem Node, DOM nem dependências: roda no host, no desktop e em clientes futuros.
// Comandos usam `strict` (campo desconhecido é erro, para que ninguém declare o próprio papel no corpo). Respostas
// toleram campos novos e descartam o que não conhecem, o que também impede um campo interno de vazar por engano.

export interface Issue {
  /** Caminho no JSON, por exemplo `meta.requestId` ou `items[0].id`. Nunca um caminho de arquivo. */
  path: string;
  message: string;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

const FAIL: unique symbol = Symbol('falha');
type Fail = typeof FAIL;
const MAX_ISSUES = 20;

export interface Schema<T, O extends boolean = false> {
  readonly optional: O;
  /** Uso interno: devolve o valor validado ou `FAIL` depois de registrar os problemas. */
  readonly run: (input: unknown, path: string, issues: Issue[]) => T | Fail;
}

export type Infer<S> = S extends Schema<infer T, boolean> ? T : never;

type Shape = Record<string, Schema<unknown, boolean>>;
type OptionalKeys<S extends Shape> = { [K in keyof S]: S[K] extends Schema<unknown, true> ? K : never }[keyof S];
type Flatten<T> = { [K in keyof T]: T[K] } & {};
export type ObjectOf<S extends Shape> = Flatten<
  { [K in Exclude<keyof S, OptionalKeys<S>>]: Infer<S[K]> } & { [K in OptionalKeys<S>]?: Infer<S[K]> }
>;

function failWith(issues: Issue[], path: string, message: string): Fail {
  if (issues.length < MAX_ISSUES) issues.push({ path, message });
  return FAIL;
}

const child = (path: string, key: string) => (path ? `${path}.${key}` : key);
const FORBIDDEN_SINGLE = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
const FORBIDDEN_TEXT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/u;

/** Remove o que `str` recusa. O host aplica antes de enviar qualquer texto que veio de arquivo ou de um agente. */
export function cleanText(value: string, { single = false } = {}): string {
  const forbidden = single ? FORBIDDEN_SINGLE : FORBIDDEN_TEXT;
  return Array.from(value).filter((char) => !forbidden.test(char)).join('');
}

/** Corta em `max` unidades UTF-16 sem partir um par substituto. */
export function clip(value: string, max: number): { text: string; truncated: boolean } {
  if (value.length <= max) return { text: value, truncated: false };
  let end = max;
  const last = value.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { text: value.slice(0, end), truncated: true };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function str(options: { max: number; min?: number; pattern?: RegExp; single?: boolean }): Schema<string> {
  const { max, min = 0, pattern, single = false } = options;
  const forbidden = single ? FORBIDDEN_SINGLE : FORBIDDEN_TEXT;
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== 'string') return failWith(issues, path, 'esperado texto');
      if (input.length < min || input.length > max) return failWith(issues, path, `o texto deve ter de ${min} a ${max} caracteres`);
      if (forbidden.test(input)) return failWith(issues, path, 'o texto tem caracteres de controle');
      if (pattern && !pattern.test(input)) return failWith(issues, path, 'formato inválido');
      return input;
    },
  };
}

export function int(options: { min: number; max: number }): Schema<number> {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== 'number' || !Number.isSafeInteger(input)) return failWith(issues, path, 'esperado número inteiro');
      if (input < options.min || input > options.max) return failWith(issues, path, `o valor deve ficar entre ${options.min} e ${options.max}`);
      return input;
    },
  };
}

export function bool(): Schema<boolean> {
  return {
    optional: false,
    run: (input, path, issues) => (typeof input === 'boolean' ? input : failWith(issues, path, 'esperado verdadeiro ou falso')),
  };
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
/** Instante em UTC, `AAAA-MM-DDThh:mm:ss[.mmm]Z`. */
export function iso(): Schema<string> {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input !== 'string' || !ISO_UTC.test(input) || !Number.isFinite(Date.parse(input))) {
        return failWith(issues, path, 'esperado instante UTC no formato ISO 8601');
      }
      return input;
    },
  };
}

export function lit<const V extends string | number | boolean>(expected: V): Schema<V> {
  return {
    optional: false,
    run: (input, path, issues) => (input === expected ? expected : failWith(issues, path, `esperado ${JSON.stringify(expected)}`)),
  };
}

/**
 * Enumeração. Em respostas, `fallback` troca o valor desconhecido (de um host mais novo) por um valor seguro; em
 * comandos, sem `fallback`, o valor desconhecido é erro.
 */
export function oneOf<const V extends string>(values: readonly V[], options: { fallback?: V } = {}): Schema<V> {
  return {
    optional: false,
    run(input, path, issues) {
      if (typeof input === 'string' && (values as readonly string[]).includes(input)) return input as V;
      if (options.fallback !== undefined && typeof input === 'string') return options.fallback;
      return failWith(issues, path, `use um destes valores: ${values.join(', ')}`);
    },
  };
}

export function arr<T>(item: Schema<T, boolean>, options: { max: number }): Schema<T[]> {
  return {
    optional: false,
    run(input, path, issues) {
      if (!Array.isArray(input)) return failWith(issues, path, 'esperada lista');
      if (input.length > options.max) return failWith(issues, path, `a lista aceita no máximo ${options.max} itens`);
      const out: T[] = [];
      let bad = false;
      input.forEach((value: unknown, index) => {
        const parsed = item.run(value, `${path}[${index}]`, issues);
        if (parsed === FAIL) bad = true;
        else out.push(parsed);
      });
      return bad ? FAIL : out;
    },
  };
}

export function dict<T>(item: Schema<T, boolean>, options: { max: number; keys: RegExp }): Schema<Record<string, T>> {
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, 'esperado objeto');
      const keys = Object.keys(input);
      if (keys.length > options.max) return failWith(issues, path, `o objeto aceita no máximo ${options.max} chaves`);
      const out: Record<string, T> = Object.create(null) as Record<string, T>;
      let bad = false;
      for (const key of keys) {
        if (!options.keys.test(key)) {
          bad = true;
          failWith(issues, child(path, key), 'chave inválida');
          continue;
        }
        const parsed = item.run(input[key], child(path, key), issues);
        if (parsed === FAIL) bad = true;
        else out[key] = parsed;
      }
      return bad ? FAIL : out;
    },
  };
}

export function nullable<T>(inner: Schema<T, boolean>): Schema<T | null> {
  return { optional: false, run: (input, path, issues) => (input === null ? null : inner.run(input, path, issues)) };
}

export function opt<T>(inner: Schema<T, boolean>): Schema<T | undefined, true> {
  return { optional: true, run: (input, path, issues) => (input === undefined ? undefined : inner.run(input, path, issues)) };
}

/** Primeiro esquema que aceita o valor. */
export function anyOf<T extends readonly Schema<unknown, boolean>[]>(...schemas: T): Schema<Infer<T[number]>> {
  return {
    optional: false,
    run(input, path, issues) {
      for (const schema of schemas) {
        const attempt: Issue[] = [];
        const parsed = schema.run(input, path, attempt);
        if (parsed !== FAIL) return parsed as Infer<T[number]>;
      }
      return failWith(issues, path, 'valor inválido');
    },
  };
}

export function obj<S extends Shape>(shape: S, options: { strict?: boolean } = {}): Schema<ObjectOf<S>> {
  const keys = Object.keys(shape);
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, 'esperado objeto');
      const out: Record<string, unknown> = {};
      let bad = false;
      for (const key of keys) {
        const schema = shape[key]!;
        const value = Object.hasOwn(input, key) ? input[key] : undefined;
        if (value === undefined) {
          if (!schema.optional) {
            bad = true;
            failWith(issues, child(path, key), 'campo obrigatório');
          }
          continue;
        }
        const parsed = schema.run(value, child(path, key), issues);
        if (parsed === FAIL) bad = true;
        else if (parsed !== undefined) out[key] = parsed;
      }
      if (options.strict) {
        for (const key of Object.keys(input)) {
          if (!Object.hasOwn(shape, key)) {
            bad = true;
            failWith(issues, child(path, key), 'campo desconhecido');
          }
        }
      }
      return bad ? FAIL : (out as ObjectOf<S>);
    },
  };
}

/** União discriminada por `tag`: cada caso é um objeto que já inclui a própria etiqueta. */
export function variant<const K extends string, C extends Record<string, Shape>>(
  tag: K,
  cases: C,
  options: { strict?: boolean } = {},
): Schema<{ [N in keyof C & string]: Flatten<{ [P in K]: N } & ObjectOf<C[N]>> }[keyof C & string]> {
  const parsers = Object.fromEntries(
    Object.entries(cases).map(([name, shape]) => [name, obj({ ...shape, [tag]: lit(name) }, options)]),
  );
  return {
    optional: false,
    run(input, path, issues) {
      if (!isPlainRecord(input)) return failWith(issues, path, 'esperado objeto');
      const name = input[tag];
      const parser = typeof name === 'string' && Object.hasOwn(parsers, name) ? parsers[name] : undefined;
      if (!parser) return failWith(issues, child(path, tag), `use um destes valores: ${Object.keys(cases).join(', ')}`);
      return parser.run(input, path, issues) as never;
    },
  };
}

export function parse<T>(schema: Schema<T, boolean>, input: unknown): Parsed<T> {
  const issues: Issue[] = [];
  const value = schema.run(input, '', issues);
  if (value === FAIL) return { ok: false, issues: issues.length ? issues : [{ path: '', message: 'valor inválido' }] };
  return { ok: true, value };
}
