// Small checking helpers shared by the contract parsers. A parser takes unknown data and returns it typed,
// or throws a ContractError that names the path of the first problem. The JSON schemas stay the full check
// (the tests run them with a strict validator); a parser is the guard at the edge of the app.

export class ContractError extends Error {
  constructor(path: string, problem: string) {
    super(`${path}: ${problem}`);
    this.name = 'ContractError';
  }
}

export type JsonValue = null | boolean | string | number | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export function obj(x: unknown, path: string, keys?: readonly string[]): Record<string, unknown> {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) throw new ContractError(path, 'must be an object');
  const o = x as Record<string, unknown>;
  for (const k of keys ?? []) if (!Object.hasOwn(o, k)) throw new ContractError(`${path}.${k}`, 'is required');
  return o;
}

export function str(x: unknown, path: string): string {
  if (typeof x !== 'string') throw new ContractError(path, 'must be a string');
  return x;
}

export function int(x: unknown, path: string, min?: number, max?: number): number {
  if (typeof x !== 'number' || !Number.isInteger(x)) throw new ContractError(path, 'must be an integer');
  if (min !== undefined && x < min) throw new ContractError(path, `must be at least ${min}`);
  if (max !== undefined && x > max) throw new ContractError(path, `must be at most ${max}`);
  return x;
}

export function bool(x: unknown, path: string): boolean {
  if (typeof x !== 'boolean') throw new ContractError(path, 'must be true or false');
  return x;
}

export function arr<T>(x: unknown, path: string, item: (v: unknown, p: string) => T, max?: number): T[] {
  if (!Array.isArray(x)) throw new ContractError(path, 'must be an array');
  if (max !== undefined && x.length > max) throw new ContractError(path, `has more than ${max} items`);
  return x.map((v, i) => item(v, `${path}[${i}]`));
}

export function oneOf<const T extends readonly string[]>(x: unknown, path: string, allowed: T): T[number] {
  if (typeof x !== 'string' || !allowed.includes(x)) throw new ContractError(path, `must be one of ${allowed.join(', ')}`);
  return x;
}

export function nullable<T>(x: unknown, path: string, inner: (v: unknown, p: string) => T): T | null {
  return x === null ? null : inner(x, path);
}

export function pattern(x: unknown, path: string, re: RegExp, what: string): string {
  const s = str(x, path);
  if (!re.test(s)) throw new ContractError(path, `must be ${what}`);
  return s;
}

export function jsonValue(x: unknown, path: string): JsonValue {
  if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
  if (typeof x === 'number') return int(x, path);
  if (Array.isArray(x)) return x.map((v, i) => jsonValue(v, `${path}[${i}]`));
  if (typeof x === 'object') {
    return Object.fromEntries(Object.entries(x as object).map(([k, v]) => [k, jsonValue(v, `${path}.${k}`)]));
  }
  throw new ContractError(path, 'is not a JSON value');
}
