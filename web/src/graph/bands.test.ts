// The band table has to cover every band the snapshot contract can carry, give each a range and a label, and agree with the
// Python table (BAND_BASIS_POINTS) on the 8 share and vote bands. B1 and S9 of the S3b review.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONTRACTS, REPO, contractJson } from '../testing/contracts';
import { BAND_INTERVALS, bandText, edgeInterval, rangeText } from './bands.mjs';
import { indexGraph, isSignificantControl, ubos } from './logic';
import { chip, edge } from './testing/builders';

const uiText = contractJson('ui_text.json') as { bands: Record<string, string> };
const words = uiText.bands;

/** The band enum of contracts/snapshot.schema.json, wherever it sits in the file. */
function schemaBands(): string[] {
  const schema = JSON.parse(readFileSync(join(CONTRACTS, 'snapshot.schema.json'), 'utf-8'));
  let found: string[] | null = null;
  const walk = (node: unknown) => {
    if (found || node === null || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const items = o['items'] as { enum?: string[] } | undefined;
    if (typeof o['description'] === 'string' && o['description'].includes('BAND_BASIS_POINTS') && items?.enum) found = items.enum;
    for (const v of Object.values(o)) walk(v);
  };
  walk(schema);
  return found ?? [];
}

describe('every band of the snapshot contract has a range and a label', () => {
  const bands = schemaBands();

  it('reads the band enum (11 bands)', () => {
    expect(bands).toHaveLength(11);
    expect(bands).toContain('shares_more_than_25');
    expect(bands).toContain('votes_more_than_25');
  });

  it('every band has its own interval (none falls through to "other" by accident)', () => {
    for (const b of bands) {
      expect(BAND_INTERVALS[b], `interval for ${b}`).toBeDefined();
      const [lo, hi] = edgeInterval([b]);
      expect([lo, hi], `edgeInterval(${b})`).toEqual(BAND_INTERVALS[b]);
      if (b !== 'other' && b !== 'significant_influence') expect(lo, `${b} lo`).toBeGreaterThanOrEqual(2501);
    }
  });

  it('every band has a label that is a real word of ui_text.json, and only "other" says "another kind of control"', () => {
    for (const b of bands) {
      const [lo, hi] = edgeInterval([b]);
      const text = bandText(lo, hi, [b], words);
      expect(text, `label for ${b}`).toBeTruthy();
      expect(Object.values(words)).toContain(text);
      if (b !== 'other') expect(text, `${b} must not read as other`).not.toBe(words['other']);
    }
  });

  it('the 8 share and vote bands equal BAND_BASIS_POINTS of src/ubograph/snapshot.py', () => {
    const py = readFileSync(join(REPO, 'src', 'ubograph', 'snapshot.py'), 'utf-8');
    const block = /BAND_BASIS_POINTS = \{([\s\S]*?)\n\}/.exec(py)?.[1] ?? '';
    const pairs = [...block.matchAll(/"([a-z0-9_]+)": \((\d+), (\d+)\)/g)];
    expect(pairs).toHaveLength(8);
    for (const [, name, lo, hi] of pairs) expect(BAND_INTERVALS[name!], name).toEqual([Number(lo), Number(hi)]);
  });
});

describe('more than 25 percent (overseas entities)', () => {
  it('is 2501..10000 for shares and for votes, and reads "more than 25 percent"', () => {
    for (const b of ['shares_more_than_25', 'votes_more_than_25']) {
      expect(edgeInterval([b])).toEqual([2501, 10000]);
      expect(bandText(2501, 10000, [b], words)).toBe('more than 25 percent');
    }
    expect(bandText(2501, 10000, ['shares_more_than_25', 'votes_more_than_25'], words)).toBe('more than 25 percent');
  });

  it('a person behind a more-than-25 edge is still a person with significant control', () => {
    const [lo, hi] = edgeInterval(['shares_more_than_25']);
    expect(isSignificantControl({ lo, hi })).toBe(true);
    const ix = indexGraph({ nodes: [chip('p:A'), chip('c:X')], edges: [edge('r:1', 'p:A', 'c:X', lo, hi)] });
    expect(ubos(ix, 'c:X').map((u) => u.id)).toEqual(['p:A']);
  });
});

describe('edge text keeps the share band when a right is held too (S9)', () => {
  it('shows the share band first and the right after it', () => {
    const bands = ['appoints_directors', 'shares_50_75', 'votes_50_75'];
    const [lo, hi] = edgeInterval(bands);
    expect([lo, hi]).toEqual([5001, 10000]); // the range rule (element-wise maximum) is unchanged
    const text = bandText(lo, hi, bands, words);
    expect(text).toContain('more than 50 and under 75 percent');
    expect(text).toContain('right to appoint directors');
    expect(text.indexOf('more than 50')).toBeLessThan(text.indexOf('right to appoint'));
  });

  it('a right alone, and a share band alone, read as before', () => {
    expect(bandText(5001, 10000, ['appoints_directors'], words)).toBe('right to appoint directors');
    expect(bandText(7500, 10000, ['shares_75_100', 'votes_75_100'], words)).toBe('75 percent or more');
    expect(bandText(2501, 5000, ['shares_25_50'], words)).toBe('more than 25 up to 50 percent');
  });

  it('shares 25-50 with votes 75-100 reads by the stronger band, and a mix with more-than-25 reads as more than 25', () => {
    expect(bandText(7500, 10000, ['shares_25_50', 'votes_75_100'], words)).toBe('75 percent or more');
    expect(bandText(5001, 10000, ['shares_50_75', 'votes_more_than_25'], words)).toBe('more than 25 percent');
  });

  it('the range text is unchanged', () => {
    expect(rangeText(1875, 5000, words)).toBe('between 18 and 50 percent');
  });
});
