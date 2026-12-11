import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB, readJson } from '../testing/contracts';

// Owner rules: no birth, title or middle-name field, and no UK register officer id or officer path in any public output.
// Mirrors ch_officer_leaks in tests/test_ui_schema.py: every string value and every key name is scanned.
const FIXTURES = join(WEB, 'src', 'fixtures');
const OFFICER_PATH = /officers?\/|appointments/i;
const OFFICER_ID_SHAPE = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{27}(?![A-Za-z0-9_-])/; // the 27-character key CH publishes
const PRIVATE_KEY = /^(birth|dob|date_of_birth|born|middle|title_of|honorific|officer_id)/i;

function* walk(node: unknown): Generator<{ keys: string[]; strings: string[] }> {
  if (Array.isArray(node)) for (const v of node) yield* walk(v);
  else if (node && typeof node === 'object') {
    const o = node as Record<string, unknown>;
    yield { keys: Object.keys(o), strings: Object.values(o).filter((v): v is string => typeof v === 'string') };
    for (const v of Object.values(o)) yield* walk(v);
  } else if (typeof node === 'string') yield { keys: [], strings: [node] };
}

export function privacyLeaks(doc: unknown): string[] {
  const out: string[] = [];
  for (const { keys, strings } of walk(doc)) {
    for (const k of keys) if (PRIVATE_KEY.test(k) || OFFICER_PATH.test(k) || OFFICER_ID_SHAPE.test(k)) out.push(`key ${k}`);
    for (const s of strings) {
      if (OFFICER_PATH.test(s) || OFFICER_ID_SHAPE.test(s)) out.push(`string ${s}`);
      else if (s.startsWith('p:') && !/^p:[A-Za-z0-9]{1,24}$/.test(s)) out.push(`person id ${s}`);
    }
  }
  return out;
}

describe('fixture privacy', () => {
  it('the guard catches planted values', () => {
    const key = 'abcdefghijklmnopqrstuvwxyz0';
    expect(key).toHaveLength(27);
    expect(privacyLeaks({ id: `p:${key}` })).not.toEqual([]);
    expect(privacyLeaks({ text: 'https://api.example/officers/x/appointments' })).not.toEqual([]);
    expect(privacyLeaks({ text: 'see appointments' })).not.toEqual([]);
    expect(privacyLeaks({ officer_id: 'x' })).not.toEqual([]);
    expect(privacyLeaks({ deep: [{ date_of_birth: '1980' }] })).not.toEqual([]);
    expect(privacyLeaks({ rows: [{ 'x/officers/y': 2 }] })).not.toEqual([]);
    expect(privacyLeaks({ id: 'p:a-b' })).not.toEqual([]);
    expect(privacyLeaks({ id: 'p:P501', text: 'Jane D. of Hollow Oak Group Ltd', sub: 'British, lives in Leeds' })).toEqual([]);
  });

  const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.json')).sort();

  it('sees every fixture file', () => {
    expect(files.length).toBeGreaterThanOrEqual(9);
    expect(readdirSync(FIXTURES).filter((f) => !f.endsWith('.json'))).toEqual([]);
  });

  it.each(files)('%s holds no birth, title, officer id or officer path', (f) => {
    expect(privacyLeaks(readJson(join(FIXTURES, f)))).toEqual([]);
  });
});
