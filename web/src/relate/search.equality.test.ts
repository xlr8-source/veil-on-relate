// Company search on Relate in the tab equals the page's search (RELATE-DESIGN sec 2.4, Orbit Q7): in node, on the REAL engine holding the demo
// pack, through the REAL runtime, for a fixed list of needles (every first word of a name, every 3-letter prefix of a sample of names, company
// numbers whole and in part, mixed case and extra spaces, and needles that match nothing), the tab engine's hits equal the page's hits.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { buildGraphWorld } from '../core/relate/nodeEngine.testutil';
import type { RelateEngine } from './engine';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, realTab, type RealTab } from './tabEngine.testutil';

describe('tab search = page search on the demo world (real engine)', () => {
  let page: RelateEngine;
  let tab: RelateEngine;
  let real: RealTab;
  let needles: string[] = [];
  beforeAll(async () => {
    const graph = demoGraph();
    page = createPageEngine(graph);
    real = await realTab();
    tab = createTabEngine(real.rt, graph, { sha: demoMetaSha(), page });
    const cs = graph.nodes.filter((n) => n.label === 'Company');
    const firstWords = [...new Set(cs.map((c) => c.text.split(' ')[0]!))].sort();
    const prefixes = [...new Set(cs.filter((_, i) => i % 50 === 0).map((c) => c.text.slice(0, 3)))].sort();
    const numbers = cs.filter((_, i) => i % 250 === 0).flatMap((c) => [c.sub!, c.sub!.slice(2, 6), c.sub!.toLowerCase()]);
    needles = [...firstWords, ...prefixes, ...numbers, 'HOLDINGS', '  marlow   group ', 'ltd', 'plc', 'a', 'zzzzqq', 'Café', '030'];
  }, 120_000);

  it('the same hits, in the same order, for every needle (at the default k and at k = 50)', async () => {
    const diffs: string[] = [];
    let some = 0;
    for (const q of needles) {
      for (const k of [8, 50]) {
        const [p, t] = [await page.search(q, k), await tab.search(q, k)];
        if (JSON.stringify(p) !== JSON.stringify(t)) diffs.push(`${q} k=${k}`);
        if (t.length) some += 1;
      }
    }
    expect(diffs).toEqual([]);
    expect(needles.length).toBeGreaterThan(100);
    expect(some).toBeGreaterThan(needles.length);
  }, 300_000);

  it('the tab search really asked Relate: one find_company per needle, with the folded needle', async () => {
    real.posted.length = 0;
    await tab.search('  HOLDINGS ');
    expect(real.posted).toHaveLength(1);
    expect(real.posted[0]!.params).toEqual({ q: 'holdings' });
    expect(real.posted[0]!.text).toContain('toLower(c.name) CONTAINS $q');
  });
});

it('matches non-plain and expanded needles against the names in Relate, including misses', async () => {
  const long = 'ﬃ'.repeat(50);
  const nodes = [{ id: 'c:ZZ000001', label: 'Company' as const, text: 'Café  ' + long, sub: 'ZZ000001', badge: null }];
  const db = buildGraphWorld({ nodes, edges: [] });
  try {
    const { rt, posted } = await realTab({}, db);
    const graph = { nodes: [{ ...nodes[0]!, text: 'Papèr' }], edges: [], layout: {} };
    const tab = createTabEngine(rt, graph, { sha: demoMetaSha(), page: createPageEngine(graph) });
    for (const [q, found] of [['cafe', true], [long, true], ['paper', false]] as const) {
      const ran = vi.fn();
      const before = posted.length;
      const hits = await tab.search(q, 8, ran);
      expect(ran).toHaveBeenCalledOnce();
      expect(hits.map(h => h.text)).toEqual(found ? [nodes[0]!.text] : []);
      const anyone = await tab.whole!('find_anyone', { q });
      expect(anyone).toMatchObject({ ranBy: 'relate_tab', total: found ? 1 : 0 });
      expect(posted.slice(before)).toHaveLength(2);
      expect(posted.slice(before).every(query => query.text.includes('n.name AS name'))).toBe(true);
    }
  } finally {
    db.free();
  }
}, 60_000);
