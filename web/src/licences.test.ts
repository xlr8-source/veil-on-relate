import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB, readJson } from './testing/contracts';

type Json = Record<string, any>;
const lock = readJson(join(WEB, 'package-lock.json')) as Json;
const ALLOWED = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC']);

/**
 * A licence passes when its SPDX expression evaluates to true with every allowed id true and every other id false.
 * Recursive descent: or := and (OR and)*, and := atom (AND atom)*, atom := id | "(" or ")". AND binds tighter than OR.
 * Anything it cannot parse (unbalanced parentheses, a dangling operator, two ids in a row) fails closed.
 */
export function licenceAllowed(expr: string | undefined): boolean {
  if (!expr) return false;
  const tokens = expr.match(/\(|\)|[^\s()]+/g) ?? [];
  let pos = 0;
  const atom = (): boolean => {
    const t = tokens[pos++];
    if (t === undefined || t === ')' || t === 'AND' || t === 'OR') throw new Error('bad expression');
    if (t === '(') {
      const v = or();
      if (tokens[pos++] !== ')') throw new Error('unbalanced');
      return v;
    }
    return ALLOWED.has(t);
  };
  const and = (): boolean => {
    let v = atom();
    while (tokens[pos] === 'AND') (pos++, (v = atom() && v));
    return v;
  };
  const or = (): boolean => {
    let v = and();
    while (tokens[pos] === 'OR') (pos++, (v = and() || v));
    return v;
  };
  try {
    const v = or();
    return pos === tokens.length && v;
  } catch {
    return false;
  }
}

type Row = { name: string; version: string; licence: string };
const entries: Row[] = Object.entries(lock.packages as Record<string, Json>)
  .filter(([path]) => path !== '')
  .map(([path, p]) => ({
    name: path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length),
    version: p.version,
    licence: p.license ?? '',
  }));

const doc = readFileSync(join(WEB, 'THIRD-PARTY.md'), 'utf-8');
const rows = new Map<string, Row>();
for (const line of doc.split('\n')) {
  const m = /^\|\s*([^|\s]+)\s*\|\s*([^|\s]+)\s*\|\s*([^|]+?)\s*\|/.exec(line);
  if (m && m[1] !== 'Package' && !/^-+$/.test(m[1]!)) rows.set(m[1]!, { name: m[1]!, version: m[2]!, licence: m[3]! });
}
const row = (r: Row) => `| ${r.name} | ${r.version} | ${r.licence} |`;

describe('dependency licences', () => {
  it('the check itself: allowed ids, OR and AND choices, and refusals', () => {
    for (const ok of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', '(MIT OR GPL-3.0)', 'MIT AND ISC', '(MIT AND ISC) OR GPL-3.0', 'GPL-3.0 OR MIT AND ISC', 'MIT OR GPL-3.0 AND ISC', '((MIT))', 'MIT OR (GPL-3.0 AND ISC)', '(MIT OR GPL-3.0) AND (ISC OR MPL-2.0)']) {
      expect(licenceAllowed(ok), ok).toBe(true);
    }
    for (const no of ['MPL-2.0', 'GPL-3.0', 'CC-BY-NC-4.0', 'CC-BY-4.0', '0BSD', 'UNLICENSED', '', undefined, 'MIT AND MPL-2.0',
      'GPL-3.0 AND (MIT OR ISC)', 'MPL-2.0 AND (MIT OR Apache-2.0)', '(MIT OR ISC) AND GPL-3.0', 'MIT AND GPL-3.0 OR MPL-2.0', '(MIT', 'MIT)', 'MIT OR', 'AND MIT', 'MIT ISC', '()']) {
      expect(licenceAllowed(no as string | undefined), String(no)).toBe(false);
    }
  });

  it('the lockfile lists packages', () => {
    expect(entries.length).toBeGreaterThan(20);
  });

  it('every package in the lockfile (direct and transitive) is MIT, Apache-2.0, BSD or ISC', () => {
    const bad = entries.filter((e) => !licenceAllowed(e.licence)).map((e) => `${e.name}@${e.version} ${e.licence || 'no licence'}`);
    expect(bad).toEqual([]);
  });

  it('every package in the lockfile is listed in THIRD-PARTY.md with its version and licence', () => {
    const missing = entries.filter((e) => {
      const r = rows.get(e.name);
      return !r || r.version !== e.version || r.licence !== e.licence;
    });
    expect(missing.map(row), 'add or fix these rows in web/THIRD-PARTY.md').toEqual([]);
  });

  it('THIRD-PARTY.md lists nothing that is no longer installed', () => {
    const names = new Set(entries.map((e) => e.name));
    expect([...rows.keys()].filter((n) => !names.has(n))).toEqual([]);
  });
});
