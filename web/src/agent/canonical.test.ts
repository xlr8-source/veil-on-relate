// Canonical JSON and its sha256 in the tab must equal Python's byte for byte (contracts/canonical_vectors.json, src/ubograph/canonical.py).
import { describe, expect, it } from 'vitest';
import vectors from '../../../contracts/canonical_vectors.json';
import { canonical, canonicalSha256, sha256Hex } from './canonical';

const cases = (vectors as { cases: { name: string; input: unknown; canonical: string; sha256: string }[] }).cases;

describe('canonical JSON (shared vectors)', () => {
  it('reads the vectors (it is not testing nothing)', () => {
    expect(cases.length).toBeGreaterThan(15);
  });
  for (const c of cases) {
    it(`${c.name}: canonical text and sha256`, async () => {
      expect(canonical(c.input)).toBe(c.canonical);
      expect(await sha256Hex(c.canonical)).toBe(c.sha256);
      expect(await canonicalSha256(c.input)).toBe(c.sha256);
    });
  }
});

describe('canonical JSON refusals (the Python rules)', () => {
  it('refuses a float', () => {
    expect(() => canonical({ a: 1.5 })).toThrow();
  });
  it('refuses an integer outside +/- 2^53-1', () => {
    expect(() => canonical(2 ** 53)).toThrow();
    expect(() => canonical(-(2 ** 53))).toThrow();
    expect(canonical(2 ** 53 - 1)).toBe('9007199254740991');
  });
  it('refuses a lone surrogate, in a value or in a key', () => {
    expect(() => canonical('a\ud800b')).toThrow();
    expect(() => canonical({ ['\udc00']: 1 })).toThrow();
    expect(canonical('\u{1F600}')).toBe('"\u{1F600}"');
  });
  it('refuses NaN, Infinity, undefined, functions and non-plain values', () => {
    for (const bad of [NaN, Infinity, undefined, () => 1, new Date(0), new Map(), Symbol('x'), BigInt(1)]) {
      expect(() => canonical(bad as unknown)).toThrow();
    }
    expect(() => canonical({ a: undefined })).toThrow();
  });
});
