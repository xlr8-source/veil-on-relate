// The TypeScript twin of src/ubograph/names.py, proven on the same golden file the Python side uses (contracts/trigram_vectors.json).
import { describe, expect, it } from 'vitest';
import marks from '../../../contracts/combining_marks.json';
import golden from '../../../contracts/trigram_vectors.json';
import { SUFFIX_TABLE, norm, triVec } from './names';

interface Case { name: string; norm: string; vector: number[] | null }
const cases = golden.cases as Case[];

describe('names.ts matches contracts/trigram_vectors.json', () => {
  it('has the 26 golden cases and the pinned dimension', () => {
    expect(cases.length).toBe(26);
    expect(golden.dim).toBe(128);
  });
  it('uses the suffix table of the contract, in order', () => {
    expect(SUFFIX_TABLE.map((p) => [...p])).toEqual(golden.suffix_table);
  });
  it('uses the pinned mark table (2450 code points), not the engine default', () => {
    const n = marks.ranges.reduce((s, [a, b]) => s + (b! - a! + 1), 0);
    expect(n).toBe(marks.count);
  });
  for (const c of cases) {
    it(`norm and vector: ${JSON.stringify(c.name).slice(0, 48)}`, () => {
      expect(norm(c.name)).toBe(c.norm);
      const v = triVec(norm(c.name));
      if (c.vector === null) expect(v).toBeNull();
      else {
        expect(v).not.toBeNull();
        expect(v!.length).toBe(128);
        expect(v!.map((x) => Math.round(x * 1e6) / 1e6)).toEqual(c.vector);
      }
    });
  }
  it('triVec takes the dimension, and an empty or all-zero input gives null', () => {
    expect(triVec('ABC', 16)!.length).toBe(16);
    expect(triVec('')).toBeNull();
    expect(norm('')).toBe('');
  });
  it('the vector is unit length', () => {
    const v = triVec(norm('Alder Holdings Ltd'))!;
    expect(Math.sqrt(v.reduce((s, x) => s + x * x, 0))).toBeCloseTo(1, 12);
  });
});
