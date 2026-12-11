import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import vectorFile from '../../../contracts/golden/analytics/ubo_rule_vectors.json';
import graph from '../fixtures/graph.json';
import ownersOf from '../fixtures/tool_owners_of.json';
import type { GraphData } from '../backend/types';
import { BAND_INTERVALS, bandText, edgeInterval, rangeText } from './bands.mjs';
import { chainEffective, indexGraph, isMajorityHop, isSignificantControl, traceChains, ubos, neighbourhood } from './logic';
import { ownerLabel } from '../genui/psc';
import { chip, edge } from './testing/builders';

const words = {
  '25_50': 'more than 25 up to 50 percent',
  '50_75': 'more than 50 and under 75 percent',
  '75_100': '75 percent or more',
  appoints_directors: 'right to appoint directors',
  significant_influence: 'significant influence',
  other: 'another kind of control',
  range: 'between {lo} and {hi} percent',
};

describe('bands (PSC conditions, DN 17.1.2)', () => {
  it('maps every band of the vocabulary to the table of the design', () => {
    expect(BAND_INTERVALS.shares_25_50).toEqual([2501, 5000]);
    expect(BAND_INTERVALS.votes_50_75).toEqual([5001, 7499]);
    expect(BAND_INTERVALS.shares_75_100).toEqual([7500, 10000]);
    expect(BAND_INTERVALS.appoints_directors).toEqual([5001, 10000]);
    expect(BAND_INTERVALS.significant_influence).toEqual([0, 2500]);
    expect(BAND_INTERVALS.other).toEqual([0, 2500]);
  });

  it('an edge takes the element-wise maximum over its bands; no band gives [0, 2500]', () => {
    expect(edgeInterval(['shares_25_50', 'votes_75_100'])).toEqual([7500, 10000]);
    expect(edgeInterval(['shares_50_75', 'votes_50_75', 'appoints_directors'])).toEqual([5001, 10000]);
    expect(edgeInterval([])).toEqual([0, 2500]);
    expect(edgeInterval(['never_heard_of_it'])).toEqual([0, 2500]);
  });

  it('writes the approved wording for each range, and whole percents for an effective range', () => {
    expect(bandText(7500, 10000, ['shares_75_100'], words)).toBe('75 percent or more');
    expect(bandText(5001, 7499, ['votes_50_75'], words)).toBe('more than 50 and under 75 percent');
    expect(bandText(2501, 5000, ['shares_25_50'], words)).toBe('more than 25 up to 50 percent');
    expect(bandText(5001, 10000, ['appoints_directors'], words)).toBe('right to appoint directors');
    expect(bandText(0, 2500, ['significant_influence'], words)).toBe('significant influence');
    expect(bandText(0, 2500, ['other'], words)).toBe('another kind of control');
    expect(rangeText(1875, 5000, words)).toBe('between 18 and 50 percent');
  });

  it('PSC thresholds: significant control above 25 percent, majority above 50 percent', () => {
    expect(isSignificantControl({ lo: 2501, hi: 5000 })).toBe(true);
    expect(isSignificantControl({ lo: 2500, hi: 2500 })).toBe(false);
    expect(isSignificantControl({ lo: 0, hi: 2500 })).toBe(false);
    expect(isSignificantControl({ lo: null, hi: null })).toBe(false);
    expect(isMajorityHop({ lo: 5001, hi: 7499 })).toBe(true);
    expect(isMajorityHop({ lo: 2501, hi: 5000 })).toBe(false);
    expect(isMajorityHop({ lo: null, hi: null })).toBe(false);
  });
});

describe('chain tracing on the sample world', () => {
  const data = graph as unknown as GraphData;
  const index = indexGraph(data);

  it('finds exactly the chain the owners_of payload names (no extra node or edge, none missing)', () => {
    const refs = (ownersOf as any).ui.components[0].refs as { nodes: string[]; edges: string[] };
    const chains = traceChains(index, 'c:ZZ000501');
    const jane = chains.find((c) => c.top === 'p:P501');
    expect(jane).toBeDefined();
    expect([...jane!.nodes].sort()).toEqual([...refs.nodes].sort());
    expect([...jane!.edges].sort()).toEqual([...refs.edges].sort());
    expect(jane!.nodes).toEqual(['p:P501', 'c:ZZ000502', 'c:ZZ000501']);
    expect(jane!.layers).toBe(2);
  });

  it('never follows officers, and keeps one best chain per top owner', () => {
    const chains = traceChains(index, 'c:ZZ000501');
    const tops = chains.map((c) => c.top);
    expect(new Set(tops).size).toBe(tops.length);
    expect(tops).not.toContain('p:P503'); // P503 is an officer of c:ZZ000501, not a controller
  });

  it('a majority stake passes control on, a minority multiplies (the sheet example gives 18 to 50 percent)', () => {
    const e = (lo: number, hi: number) => edge('r:x', 'a', 'b', lo, hi);
    expect(chainEffective([e(7500, 10000), e(2501, 5000), e(7500, 10000)])).toEqual([1875, 5000]);
    expect(chainEffective([e(7500, 10000), e(7500, 10000)])).toEqual([7500, 10000]);
    expect(chainEffective([e(5001, 7499), e(2501, 5000)])).toEqual([2501, 5000]);
    expect(chainEffective([])).toEqual([10000, 10000]);
  });

  it('UBOs of a company are the persons reached through significant stakes only', () => {
    const list = ubos(index, 'c:ZZ000501');
    expect(list.map((u) => u.id)).toContain('p:P501');
    for (const u of list) expect(u.eff[1]).toBeGreaterThanOrEqual(2501);
  });
});

describe('chain tracing rules on small invented graphs', () => {
  const mk = (nodes: string[], edges: [string, string, string, number, number][]): GraphData => ({
    nodes: nodes.map((id) => chip(id)),
    edges: edges.map(([id, s, d, lo, hi]) => edge(id, s, d, lo, hi)),
    layout: {},
  });

  it('a loop adds nothing and does not hang', () => {
    const d = mk(['c:A', 'c:B', 'p:X'], [['r:1', 'c:B', 'c:A', 7500, 10000], ['r:2', 'c:A', 'c:B', 7500, 10000], ['r:3', 'p:X', 'c:B', 7500, 10000]]);
    const chains = traceChains(indexGraph(d), 'c:A');
    expect(chains.map((c) => c.top)).toEqual(['p:X']);
    expect(chains[0]!.nodes).toEqual(['p:X', 'c:B', 'c:A']);
  });

  it('keeps the stronger of two routes to the same owner, then the shorter', () => {
    const d = mk(['c:A', 'c:B', 'c:C', 'p:X'], [
      ['r:1', 'c:B', 'c:A', 2501, 5000], ['r:2', 'p:X', 'c:B', 7500, 10000],
      ['r:3', 'c:C', 'c:A', 7500, 10000], ['r:4', 'p:X', 'c:C', 7500, 10000],
    ]);
    const chains = traceChains(indexGraph(d), 'c:A');
    expect(chains).toHaveLength(1);
    expect(chains[0]!.nodes).toEqual(['p:X', 'c:C', 'c:A']);
  });

  it('stops at the depth limit and says so', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `c:N${i}`);
    const d = mk(ids, ids.slice(1).map((id, i) => [`r:${i}`, id, ids[i]!, 7500, 10000] as [string, string, string, number, number]));
    const r = traceChains(indexGraph(d), 'c:N0', { maxDepth: 4 });
    expect(r[0]!.layers).toBe(4);
    expect(r[0]!.cut).toBe(true);
  });

  it('a person in two companies is two separate nodes of two chains and the code does not assume one company', () => {
    const d = mk(['c:A', 'c:B', 'p:X'], [['r:1', 'p:X', 'c:A', 7500, 10000], ['r:2', 'p:X', 'c:B', 2501, 5000]]);
    const ix = indexGraph(d);
    expect(traceChains(ix, 'c:A')[0]!.top).toBe('p:X');
    expect(traceChains(ix, 'c:B')[0]!.top).toBe('p:X');
    expect(ix.outControls.get('p:X')).toHaveLength(2);
  });
});

describe('neighbourhood', () => {
  it('is breadth first, deterministic and capped', () => {
    const data = graph as unknown as GraphData;
    const ix = indexGraph(data);
    const a = neighbourhood(ix, 'c:ZZ000501', 2, 100);
    const b = neighbourhood(ix, 'c:ZZ000501', 2, 100);
    expect(a).toEqual(b);
    expect(a[0]).toBe('c:ZZ000501');
    expect(neighbourhood(ix, 'c:ZZ000501', 2, 3)).toHaveLength(3);
    expect(neighbourhood(ix, 'c:ZZ000501', 0, 100)).toEqual(['c:ZZ000501']);
    expect(neighbourhood(ix, 'c:nope', 2, 100)).toEqual([]);
  });
});

// PAGES-P2: ONE beneficial-owner rule in code (Orbit PAGES-ARCH Q2): genui/psc.ts, per chain, eff.lo >= 2501, or a single link that is a
// text band (significant influence, the right to appoint directors). ubos() used eff.hi and differed on 8 of the 35 ranked vector cases.
interface VHop { lo: number | null; hi: number | null; band: string }
interface Vec { id: string; person: 'ranked' | 'not_ranked' | 'protected'; layers: number; hops: VHop[]; eff: [number, number]; expected: string }
const vectors = (vectorFile as unknown as { cases: Vec[] }).cases.filter((v) => v.person === 'ranked');
const words2 = uiText.bands as Record<string, string>;
const hopText = (h: VHop): string =>
  h.band === 'range' ? words2.range!.replace('{lo}', String(Math.floor((h.lo ?? 0) / 100))).replace('{hi}', String(Math.floor((h.hi ?? 0) / 100))) : words2[h.band] ?? '';

function vectorGraph(v: Vec): { data: GraphData; target: string; person: string } {
  const ids = ['p:P1', ...v.hops.map((_, i) => `c:K${i + 1}`)];
  const edges = v.hops.map((h, i) => ({ ...edge(`r:${i + 1}`, ids[i]!, ids[i + 1]!, h.lo, h.hi), text: hopText(h) }));
  return { data: { nodes: ids.map((id) => chip(id)), edges, layout: {} }, target: ids[ids.length - 1]!, person: 'p:P1' };
}

describe('one UBO rule: ubos() runs every vector case through the same rule as the label Explore shows', () => {
  it('there are 35 ranked cases', () => {
    expect(vectors).toHaveLength(35);
  });
  for (const v of vectors) {
    it(`${v.id}: ubos() lists the person exactly when the vector says ubo (${v.expected})`, () => {
      const g = vectorGraph(v);
      const list = ubos(indexGraph(g.data), g.target);
      expect(list.some((u) => u.id === g.person)).toBe(v.expected === 'ubo');
    });
    it(`${v.id}: ubos() and ownerLabel agree on the same chain`, () => {
      const g = vectorGraph(v);
      const ix = indexGraph(g.data);
      const c = traceChains(ix, g.target)[0]!;
      const listed = ubos(ix, g.target).some((u) => u.id === g.person);
      const card = {
        kind: 'chain_card', key: 'c0', title: 't', refs: { nodes: [], edges: [] }, truncated: false, variant: 'owners', reason: null, layers: c.layers,
        hops: c.nodes.map((n, i) => ({ node: ix.nodes.get(n)!, edge: i < c.edges.length ? ix.edges.get(c.edges[i]!)! : null })),
        effective: c.layers === 1 ? null : { lo: c.eff[0], hi: c.eff[1], text: words2.range! },
      } as const;
      expect(ownerLabel(card as never) === 'ubo').toBe(listed);
    });
  }
  it('a person is not listed for a chain whose high end alone passes 25 percent (the old hi rule)', () => {
    const d: GraphData = {
      nodes: [chip('p:A'), chip('c:X'), chip('c:Y')],
      edges: [edge('r:1', 'p:A', 'c:X', 2501, 10000), edge('r:2', 'c:X', 'c:Y', 2501, 10000)],
      layout: {},
    };
    const ix = indexGraph(d);
    const c = traceChains(ix, 'c:Y')[0]!;
    expect(c.eff[1]).toBeGreaterThanOrEqual(2501);
    expect(c.eff[0]).toBeLessThan(2501);
    expect(ubos(ix, 'c:Y')).toEqual([]);
  });
});

describe('no second UBO rule remains in web/src', () => {
  const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
  const files: string[] = [];
  const walkDir = (d: string): void => {
    for (const n of readdirSync(d)) {
      const f = join(d, n);
      if (statSync(f).isDirectory()) walkDir(f);
      else if (/\.(ts|tsx|mjs)$/.test(n) && !/\.test\.|\.d\.mts$/.test(n)) files.push(f);
    }
  };
  walkDir(SRC);
  // genui/psc.ts is the rule. graph/bands.mjs holds the band table and picks the WORDS of a band: only the lines of bandText that pick a
  // wording from a range alone ("if (lo >= 5001 ...) return words...") are let through, so a rule added anywhere else in that file fails.
  const RULE_FILE = 'genui/psc.ts';
  const BAND_FILE = 'graph/bands.mjs';
  const BAND_WORDING_LINE = /^\s*if \(lo >= \d+( && hi <= \d+)?\) return words(\.\w+|\['\w+'\]);\s*$/;
  const THRESHOLD = new RegExp([
    'PSC_MIN_BP', 'PSC_MORE_THAN_25',
    '[<>]=?\\s*(2501|2500)\\b', '\\b(2501|2500)\\s*[<>]=?',
    // the same number written as a sum: 25 * 100, 100 * 25 (and 25_01 style digits)
    '[<>]=?\\s*(25\\s*\\*\\s*100|100\\s*\\*\\s*25)\\b', '\\b(25\\s*\\*\\s*100|100\\s*\\*\\s*25)\\s*[<>]=?',
    '[<>]=?\\s*25_?01\\b',
  ].join('|'));
  /** The lines of one file's text that compare the threshold and are not allowed to. */
  const rulesIn = (rel: string, text: string): string[] =>
    rel === RULE_FILE ? [] : text.split('\n').map((line, i) => ({ line, i: i + 1 }))
      .filter((x) => THRESHOLD.test(x.line.replace(/\/\/.*$/, '')) && !(rel === BAND_FILE && BAND_WORDING_LINE.test(x.line)))
      .map((x) => `${rel}:${x.i} ${x.line.trim()}`);

  it('scans the source files', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map((f) => relative(SRC, f))).toContain(RULE_FILE);
    expect(files.map((f) => relative(SRC, f))).toContain(BAND_FILE);
  });
  it('the 25 percent threshold is compared in genui/psc.ts only (and bands.mjs only to pick a wording)', () => {
    const hits = files.flatMap((f) => rulesIn(relative(SRC, f), readFileSync(f, 'utf-8')));
    expect(hits).toEqual([]);
  });
  it('the scan itself bites: a rule planted in any file, bands.mjs included, is a hit, and a wording line is not', () => {
    const planted = [
      'export const isOwner = (lo) => lo >= 2501;', 'const big = (b) => b.lo > 25 * 100;', 'if (hi > 100 * 25) return true;',
      'export const PSC_MIN_BP = 2501;', 'return lo >= 2501 && lo < 5000;',
    ];
    for (const line of planted) {
      expect(rulesIn(BAND_FILE, line), `bands.mjs: ${line}`).toHaveLength(1);
      expect(rulesIn('relate/walk.ts', line), `walk.ts: ${line}`).toHaveLength(1);
      expect(rulesIn(RULE_FILE, line)).toEqual([]);
    }
    const bands = readFileSync(join(SRC, BAND_FILE), 'utf-8');
    expect(rulesIn(BAND_FILE, bands)).toEqual([]);
    expect(rulesIn(BAND_FILE, `${bands}\nexport const isUbo = (e) => e.lo >= 2501;`)).toHaveLength(1);
    expect(rulesIn(BAND_FILE, bands.replace("if (lo >= 2501) return words['25_50'];", "if (lo >= 2501) return true;"))).toHaveLength(1);
    expect(bands.split('\n').filter((l) => BAND_WORDING_LINE.test(l))).toHaveLength(4);
  });
  it('the allowed files hold the threshold in one place each: psc.ts compares it, bands.mjs only words a range', () => {
    const psc = readFileSync(join(SRC, 'genui/psc.ts'), 'utf-8');
    expect(psc.match(/>= PSC_MORE_THAN_25/g)).toHaveLength(1);
  });
});
