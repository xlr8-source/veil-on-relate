// AI-REACH S1: the four whole-graph questions on the page engine (relate/wholeGraph.ts). Test first (red before green).
// Shapes: reports/AI-REACH-DESIGN.md sec 1. Oracles here are independent of the walkers under test: plain counting over the graph's own
// edges, and the template walkers of walk.ts (loopsWalk, outsideWalk) taken company by company.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import hardJson from '../../../contracts/golden/templates/hard.json';
import metaJson from '../../public/data/demo/meta.json';
import uiText from '../../../contracts/ui_text.json';
import type { Backend, GraphData, Health } from '../backend/types';
import { createFixtureBackend } from '../backend/fixture';
import { parseUiPayload, type CypherBlock, type NodeChip, type Notice, type Table, type TableRow, type UiPayload } from '../contracts/ui';
import { HELPER_TEXTS, fixedTexts, splitStatements } from '../core/relate/exec';
import { planFixed } from '../core/relate/fixed';
import type { RunResult, TabRuntime, TabState } from '../core/relate/runner';
import type { StoreInfo } from '../core/relate/protocol';
import { indexGraph, type GraphIndex } from '../graph/logic';
import { chip, edge } from '../graph/testing/builders';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { engineFor, type RelateEngine, type WholeId, type WholeResult } from './engine';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { fill } from './templates';
import { WHOLE_BOUNDS, WHOLE_IDS } from './wholeGraph';
import { hasBoardRight } from '../genui/psc';
import { MAX_DEPTH, MAX_LOOPS, entityCountry, loopsWalk, outsideUk, outsideWalk } from './walk';

const demo = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const hard = (hardJson as unknown as { graph: GraphData }).graph;
const meta = metaJson as unknown as { counts: { companies: number; persons: number; entities: number; nodes: number; edges: number } };
const T = uiText as unknown as {
  columns: Record<string, string>;
  agent: { whole: { title: Record<string, string>; scope: Record<string, string>; fact: Record<string, string>; reason: Record<string, string>; col: Record<string, string> } };
  bands: Record<string, string>;
};

const graphOf = (nodes: GraphData['nodes'], edges: GraphData['edges']): GraphData => ({ nodes, edges, layout: {} });
const ent = (id: string, country: string | null) => ({ ...chip(id), sub: country === null ? null : `Entity, ${country}` });
const tableOf = (r: WholeResult): Table => r.ui.components.find((c): c is Table => c.kind === 'table')!;
const cypherOf = (r: WholeResult): CypherBlock => r.ui.components.find((c): c is CypherBlock => c.kind === 'cypher_block')!;
const cypherOrNone = (r: WholeResult): CypherBlock | undefined => r.ui.components.find((c): c is CypherBlock => c.kind === 'cypher_block');
const noticeOf = (r: WholeResult): Notice | undefined => r.ui.components.find((c): c is Notice => c.kind === 'notice');
const whole = (e: RelateEngine, id: WholeId, args: Record<string, string | number> = {}): Promise<WholeResult> => e.whole!(id, args);
const idOf = (cell: unknown): string => (cell as { id: string }).id;
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------------------------------- the demo world

describe('dataset_stats: the demo counts equal meta.json', () => {
  const engine = createPageEngine(demo);
  it('490 companies, 240 people, 70 entities, and 491 + 225 links', async () => {
    const r = await whole(engine, 'dataset_stats');
    const t = tableOf(r);
    expect(t.variant).toBe('facts');
    expect(t.columns.map((c) => c.key)).toEqual(['fact', 'value']);
    const by = new Map(t.rows.map((row) => [row.cells.fact as string, row.cells.value as number]));
    expect([...by.keys()].filter((k) => k.startsWith('Countries owners are registered in'))).toHaveLength(1);
    const F = T.agent.whole.fact;
    expect(by.get(F.companies!)).toBe(meta.counts.companies);
    expect(by.get(F.companies!)).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
    expect(by.get(F.people!)).toBe(meta.counts.persons);
    expect(by.get(F.people!)).toBe(243);  // OWNER-998B: the 800-node cut (was 240)
    expect(by.get(F.entities!)).toBe(meta.counts.entities);
    expect(by.get(F.entities!)).toBe(69);  // OWNER-998B: the 800-node cut (was 70)
    expect(by.get(F.control_links!)).toBe(491);
    expect(by.get(F.officer_links!)).toBe(218);  // OWNER-998B: the 800-node cut (was 225)
    expect((by.get(F.control_links!) ?? 0) + (by.get(F.officer_links!) ?? 0)).toBe(meta.counts.edges);
    expect((by.get(F.companies!) ?? 0) + (by.get(F.people!) ?? 0) + (by.get(F.entities!) ?? 0)).toBe(meta.counts.nodes);
  });

  it('the countries fact counts the countries entities are registered in, grouped (S2, Orbit; the grouping is pinned in wholeReach.test.ts)', async () => {
    const spellings = new Set(demo.nodes.flatMap((n) => { const c = entityCountry(n); return c === null ? [] : [c]; }));
    expect(spellings.size).toBe(24);  // OWNER-998B: the 800-node cut (was 24)
    const t = tableOf(await whole(engine, 'dataset_stats'));
    const row = t.rows.find((x) => String(x.cells.fact).startsWith(T.agent.whole.fact.countries!.split(' (')[0]!))!;
    expect(row.cells.value).toBe(20);  // OWNER-998B: the 800-node cut (was 20)
    expect(row.cells.fact).toBe(fill(T.agent.whole.fact.countries!, { n: spellings.size }));
    expect(t.total).toBe(t.rows.length);
    expect(t.truncated).toBe(false);
  });

  it('the total is the number of facts, the scope is the fixed sentence, ms is null and it is the page that ran it', async () => {
    const r = await whole(engine, 'dataset_stats');
    expect(r).toMatchObject({ template: 'dataset_stats', args: {}, ranBy: 'page', ms: null, scope: T.agent.whole.scope.dataset_stats });
    expect(r.total).toBe(tableOf(r).rows.length);
  });
});

describe('top_owners on the demo: every holder of any kind, by companies held directly', () => {
  const engine = createPageEngine(demo);
  const held = new Map<string, Set<string>>();
  const companies = new Set(demo.nodes.filter((n) => n.label === 'Company').map((n) => n.id));
  for (const e of demo.edges) if (e.type === 'CONTROLS' && companies.has(e.dst)) held.set(e.src, (held.get(e.src) ?? new Set()).add(e.dst));
  const ranked = [...held].map(([id, s]) => [id, s.size] as const).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));

  it('the first 10 by default are the independent count, in order; total is the number of holders', async () => {
    const r = await whole(engine, 'top_owners');
    const t = tableOf(r);
    expect(r.total).toBe(ranked.length);
    expect(t.rows.map((row) => [row.node, row.cells.held])).toEqual(ranked.slice(0, 10));
    expect(t.rows.map((row) => idOf(row.cells.name))).toEqual(ranked.slice(0, 10).map(([id]) => id));
    expect(t.total).toBe(ranked.length);
    expect(t.truncated).toBe(true);
    expect(r.args).toEqual({ k: 10 });
  });

  it('k 100 gives 100 rows or every holder if fewer; k 1 gives the top one', async () => {
    expect(tableOf(await whole(engine, 'top_owners', { k: 100 })).rows).toHaveLength(Math.min(100, ranked.length));
    expect(tableOf(await whole(engine, 'top_owners', { k: 1 })).rows.map((row) => row.node)).toEqual([ranked[0]![0]]);
  });
});

describe('loops_anywhere on the demo: the union of loopsWalk, each loop once', () => {
  const engine = createPageEngine(demo);
  const index = indexGraph(demo);
  const key = (edges: string[]) => [...edges].sort().join(',');
  const union = new Map<string, number>();
  for (const n of demo.nodes) if (n.label === 'Company') for (const l of loopsWalk(index, n.id).items) union.set(key(l.edges), l.layers);

  it('the same set of loops as the walk company by company, and the total is its size', async () => {
    const r = await whole(engine, 'loops_anywhere', { n: 20 });
    expect(union.size).toBeGreaterThan(0);
    expect(r.total).toBe(union.size);
    const t = tableOf(r);
    expect(t.rows).toHaveLength(Math.min(20, union.size));
    // every row is one of the loops, once; the rows come fewest layers first
    const seen = t.rows.map((row) => key(row.on_hover && row.on_hover.do === 'highlight' ? row.on_hover.edges : []));
    expect(new Set(seen).size).toBe(seen.length);
    for (const k of seen) expect(union.has(k)).toBe(true);
    const layers = t.rows.map((row) => row.cells.layers as number);
    expect(layers).toEqual([...layers].sort((a, b) => a - b));
    const wantLayers = [...union.values()].sort((a, b) => a - b).slice(0, 20);
    expect(layers).toEqual(wantLayers);
  });
});

describe('held_outside_uk on the demo: the union of outsideWalk, with the nearest owner for each company', () => {
  const engine = createPageEngine(demo);
  const index = indexGraph(demo);
  const nearest = nearestOutside(index);

  it('the same companies as the walk company by company; each row is its nearest owner and layers', async () => {
    const r = await whole(engine, 'held_outside_uk', { n: 50 });
    expect(nearest.size).toBeGreaterThan(0);
    expect(r.total).toBe(nearest.size);
    const t = tableOf(r);
    expect(t.rows).toHaveLength(Math.min(50, nearest.size));
    for (const row of t.rows) {
      const want = nearest.get(idOf(row.cells.company))!;
      expect(want).toBeDefined();
      expect([idOf(row.cells.who), row.cells.layers]).toEqual([want.who, want.layers]);
      expect(row.cells.country).toBe(entityCountry(index.nodes.get(want.who)!));
    }
  });
});

/** The oracle: for each company that outsideWalk names an outside owner for, the nearest of those owners by a plain upward walk. */
function nearestOutside(index: GraphIndex): Map<string, { who: string; layers: number }> {
  const out = new Map<string, { who: string; layers: number }>();
  for (const n of index.nodes.values()) {
    if (n.label !== 'Company') continue;
    const tops = new Set(outsideWalk(index, n.id).items.map((i) => i.top));
    if (tops.size === 0) continue;
    let best: { who: string; layers: number } | null = null;
    let level = [n.id];
    const seen = new Set(level);
    for (let layers = 1; layers <= MAX_DEPTH && level.length > 0; layers++) {
      const next: string[] = [];
      for (const at of level) for (const e of index.inControls.get(at) ?? []) if (!seen.has(e.src)) { seen.add(e.src); next.push(e.src); }
      const hit = next.filter((id) => tops.has(id)).sort(cmp)[0];
      if (hit !== undefined) { best = { who: hit, layers }; break; }
      level = next;
    }
    expect(best, `${n.id} has an outside owner by outsideWalk`).not.toBeNull();
    out.set(n.id, best!);
  }
  return out;
}

describe('held_outside_uk equals the union of outsideWalk over all companies on the hard graph too', () => {
  it('company set, nearest owner and nearest layers', async () => {
    const index = indexGraph(hard);
    const r = await whole(createPageEngine(hard), 'held_outside_uk', { n: 50 });
    const want = nearestOutside(index);
    expect(r.total).toBe(want.size);
    const rows = tableOf(r).rows;
    expect(rows.length).toBe(Math.min(50, want.size));
    for (const row of rows) expect(want.get(idOf(row.cells.company))).toEqual({ who: idOf(row.cells.who), layers: row.cells.layers });
  });

  it('loops_anywhere on the hard graph: each loop once, the same set as loopsWalk from every company', async () => {
    const index = indexGraph(hard);
    const key = (edges: string[]) => [...edges].sort().join(',');
    const union = new Set<string>();
    for (const n of hard.nodes) if (n.label === 'Company') for (const l of loopsWalk(index, n.id).items) union.add(key(l.edges));
    const r = await whole(createPageEngine(hard), 'loops_anywhere', { n: 20 });
    expect(r.total).toBe(union.size);
    const got = new Set(tableOf(r).rows.map((row) => key(row.on_hover && row.on_hover.do === 'highlight' ? row.on_hover.edges : [])));
    for (const k of got) expect(union.has(k)).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------ hand graphs

describe('top_owners on a hand graph: distinct companies, ties by id, bounds', () => {
  const nodes = [
    chip('c:A'), chip('c:B'), chip('c:C'), chip('c:D'), chip('c:E'), chip('c:F'), chip('p:P1'), chip('p:P2'), chip('p:P3'), ent('e:E1', 'Jersey'),
  ];
  const edges = [
    edge('r:01', 'p:P1', 'c:A'), edge('r:02', 'p:P1', 'c:B'),
    edge('r:03', 'e:E1', 'c:A'), edge('r:04', 'e:E1', 'c:B'), edge('r:05', 'e:E1', 'c:A'), // two links to c:A count c:A once
    edge('r:06', 'c:C', 'c:D'), edge('r:07', 'c:C', 'c:E'),
    edge('r:08', 'p:P2', 'c:F'),
    edge('o:01', 'p:P3', 'c:A'), // an officer is no holder
  ];
  const engine = createPageEngine(graphOf(nodes, edges));

  it('counts each company once, ranks by count then id, and leaves officers out', async () => {
    const r = await whole(engine, 'top_owners', { k: 10 });
    const t = tableOf(r);
    expect(t.rows.map((row) => [row.node, row.cells.held, row.cells.rank])).toEqual([['c:C', 2, 1], ['e:E1', 2, 2], ['p:P1', 2, 3], ['p:P2', 1, 4]]);
    expect(r.total).toBe(4);
    expect(t.truncated).toBe(false);
    expect(t.columns.map((c) => [c.key, c.label, c.type])).toEqual([
      ['rank', T.columns.rank, 'rank'], ['name', T.columns.name, 'node'], ['held', T.columns.held, 'int'],
    ]);
    expect(T.columns.held).toBe('Companies held directly');
    expect(t.sort).toEqual({ key: 'held', order: 'desc' });
  });

  it('k cuts the rows but not the total; the cut table says so; a hover is the owner node only', async () => {
    const r = await whole(engine, 'top_owners', { k: 2 });
    const t = tableOf(r);
    expect(t.rows).toHaveLength(2);
    expect(r.total).toBe(4);
    expect(t.total).toBe(4);
    expect(t.truncated).toBe(true);
    expect(t.rows[0]!.on_hover).toEqual({ do: 'highlight', nodes: ['c:C'], edges: [] });
    expect(t.rows[0]!.on_click).toEqual({ do: 'zoom', node: 'c:C' });
  });

  it('the scope is the fixed sentence; the Cypher card is the fixed text and its first shaping line is the scope', async () => {
    const r = await whole(engine, 'top_owners');
    expect(r.scope).toBe('Ranked by companies held directly, over the whole graph this page shows.');
    const cb = cypherOf(r);
    expect(cb.shaping[0]).toBe(r.scope);
    expect(cb.queries).toHaveLength(1);
    expect(cb.queries[0]).toMatchObject({ name: 'top_holders', origin: 'typed', count: 1, params: {}, params_cut: [] });
    expect(cb.none_reason).toBeNull();
  });
});

describe('loops_anywhere on a hand graph: each loop once, shortest first, ties by edge ids, start at the smallest company id', () => {
  const nodes = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((x) => chip(`c:${x}`)).concat([chip('p:X')]);
  const edges = [
    edge('r:01', 'c:A', 'c:B'), edge('r:02', 'c:B', 'c:C'), edge('r:03', 'c:C', 'c:A'), // a three loop, seen from three starts
    edge('r:04', 'c:D', 'c:E'), edge('r:05', 'c:E', 'c:D'),                              // a two loop
    edge('r:09', 'c:H', 'c:I'), edge('r:08', 'c:I', 'c:H'),                              // another two loop, edge ids read after r:04
    edge('r:06', 'c:G', 'c:G'),                                                          // a company that holds itself: one layer
    edge('r:07', 'c:F', 'c:A'),                                                          // a tail into the loop, not on it
    edge('r:10', 'p:X', 'c:A'),                                                          // a person holder is on no loop
  ];
  const engine = createPageEngine(graphOf(nodes, edges));

  it('a 3-loop seen from 3 starts is 1: four loops in all, in order', async () => {
    const r = await whole(engine, 'loops_anywhere', { n: 20 });
    const t = tableOf(r);
    expect(r.total).toBe(4);
    expect(t.rows.map((row) => row.cells.layers)).toEqual([1, 2, 2, 3]);
    expect(t.rows.map((row) => (row.on_hover && row.on_hover.do === 'highlight' ? row.on_hover.edges.join(',') : ''))).toEqual([
      'r:06', 'r:04,r:05', 'r:09,r:08', 'r:01,r:02,r:03',
    ]);
    // each loop starts at its smallest company id and names the companies in the order round the loop
    expect(t.rows.map((row) => row.cells.loop)).toEqual(['c:G → c:G', 'c:D → c:E → c:D', 'c:H → c:I → c:H', 'c:A → c:B → c:C → c:A']);
  });

  it('n cuts the rows, never the total', async () => {
    const r = await whole(engine, 'loops_anywhere', { n: 2 });
    expect(tableOf(r).rows).toHaveLength(2);
    expect(r.total).toBe(4);
    expect(tableOf(r).total).toBe(4);
    expect(tableOf(r).truncated).toBe(true);
    expect(r.scope).toBe('4 ownership loops in the whole graph this page shows, shortest first.');
    expect(cypherOf(r).shaping[0]).toBe(r.scope);
    expect(cypherOf(r).queries[0]).toMatchObject({ name: 'cycles_all', params: { path_cap: 200000 }, origin: 'typed', count: 1 });
  });

  it('a graph with no loop gives the empty notice and the Cypher card, and a total of 0', async () => {
    const r = await whole(createPageEngine(graphOf([chip('c:A'), chip('c:B')], [edge('r:01', 'c:A', 'c:B')])), 'loops_anywhere');
    expect(r.total).toBe(0);
    expect(noticeOf(r)).toMatchObject({ level: 'info', code: 'no_rows' });
    expect(cypherOf(r).queries).toHaveLength(1);
  });

  it('one loop is "1 ownership loop"', async () => {
    const r = await whole(createPageEngine(graphOf([chip('c:A'), chip('c:B')], [edge('r:01', 'c:A', 'c:B'), edge('r:02', 'c:B', 'c:A')])), 'loops_anywhere');
    expect(r.total).toBe(1);
    expect(r.scope).toBe('1 ownership loop in the whole graph this page shows, shortest first.');
  });
});

describe('loops_anywhere is cut at MAX_LOOPS and says "at least"', () => {
  const ids = Array.from({ length: MAX_LOOPS + 50 }, (_, i) => String(i + 1).padStart(4, '0'));
  const nodes = ids.flatMap((i) => [chip(`c:L${i}a`), chip(`c:L${i}b`)]);
  const edges = ids.flatMap((i) => [edge(`r:L${i}a`, `c:L${i}a`, `c:L${i}b`), edge(`r:L${i}b`, `c:L${i}b`, `c:L${i}a`)]);
  // and a three loop after the two loops: it is never reached, the layers before it already fill the cap
  const three = [chip('c:T1'), chip('c:T2'), chip('c:T3')];
  const threeEdges = [edge('r:T1', 'c:T1', 'c:T2'), edge('r:T2', 'c:T2', 'c:T3'), edge('r:T3', 'c:T3', 'c:T1')];
  const engine = createPageEngine(graphOf([...nodes, ...three], [...edges, ...threeEdges]));

  it('250 two loops: truncated, total 250 (a floor), the scope says at least, the rows are the first by edge ids', async () => {
    const r = await whole(engine, 'loops_anywhere', { n: 3 });
    expect(r.total).toBe(MAX_LOOPS + 50);
    expect(tableOf(r).truncated).toBe(true);
    expect(r.scope).toBe(`At least ${MAX_LOOPS + 50} ownership loops in the whole graph this page shows, shortest first.`);
    expect(tableOf(r).rows.map((row) => row.cells.layers)).toEqual([2, 2, 2]);
    expect(tableOf(r).rows.map((row) => (row.on_hover && row.on_hover.do === 'highlight' ? row.on_hover.edges.join(',') : ''))).toEqual([
      'r:L0001a,r:L0001b', 'r:L0002a,r:L0002b', 'r:L0003a,r:L0003b',
    ]);
  });
});

describe('held_outside_uk on a hand graph: nearest owner per company, ties by entity id, UK and unstated countries left out, 8 layers', () => {
  const comp = (id: string, name: string) => ({ ...chip(id), text: name });
  const nodes = [
    comp('c:A', 'Alpha Ltd'), comp('c:B', 'Beta Ltd'), comp('c:C', 'Gamma Ltd'), comp('c:D', 'Delta Ltd'), comp('c:E', 'Epsilon Ltd'), comp('c:F', 'Phi Ltd'),
    ent('e:O1', 'Jersey'), ent('e:O2', 'Cayman Islands'), ent('e:U1', 'England'), ent('e:N1', null),
    ...Array.from({ length: 9 }, (_, i) => comp(`c:X${i + 1}`, `Chain ${i + 1} Ltd`)),
  ];
  const edges = [
    edge('r:01', 'e:O1', 'c:A'), edge('r:02', 'e:O1', 'c:B'),
    edge('r:03', 'c:A', 'c:C'), edge('r:04', 'e:O2', 'c:C'),   // c:C: e:O1 is 2 layers away and e:O2 is 1: the nearer wins
    edge('r:05', 'e:O1', 'c:D'), edge('r:06', 'e:O2', 'c:D'),  // c:D: both 1 layer: the lower entity id wins
    edge('r:07', 'c:A', 'c:E'), edge('r:08', 'e:O2', 'c:E'), edge('r:09', 'c:B', 'c:E'), // c:E: 1 by e:O2, so not e:O1 at 2
    edge('r:10', 'e:U1', 'c:F'), edge('r:11', 'e:N1', 'c:F'), // c:F: a UK entity and one with no country: not outside
    edge('r:20', 'e:O1', 'c:X1'),
    ...Array.from({ length: 8 }, (_, i) => edge(`r:${30 + i}`, `c:X${i + 1}`, `c:X${i + 2}`)), // X9 is 9 layers from e:O1
  ];
  const engine = createPageEngine(graphOf(nodes, edges));

  it('the rows: layers, then company name, then id; X9 is past 8 layers and F has no outside owner', async () => {
    const r = await whole(engine, 'held_outside_uk', { n: 50 });
    const t = tableOf(r);
    expect(t.rows.map((row) => [row.cells.rank, idOf(row.cells.company), idOf(row.cells.who), row.cells.country, row.cells.layers])).toEqual([
      // one layer, by company name: Alpha, Beta, Chain 1, Delta (a tie between e:O1 and e:O2 goes to e:O1), Epsilon, Gamma (e:O2 is nearer than e:O1)
      [1, 'c:A', 'e:O1', 'Jersey', 1], [2, 'c:B', 'e:O1', 'Jersey', 1], [3, 'c:X1', 'e:O1', 'Jersey', 1], [4, 'c:D', 'e:O1', 'Jersey', 1],
      [5, 'c:E', 'e:O2', 'Cayman Islands', 1], [6, 'c:C', 'e:O2', 'Cayman Islands', 1],
      [7, 'c:X2', 'e:O1', 'Jersey', 2], [8, 'c:X3', 'e:O1', 'Jersey', 3], [9, 'c:X4', 'e:O1', 'Jersey', 4],
      [10, 'c:X5', 'e:O1', 'Jersey', 5], [11, 'c:X6', 'e:O1', 'Jersey', 6], [12, 'c:X7', 'e:O1', 'Jersey', 7], [13, 'c:X8', 'e:O1', 'Jersey', 8],
    ]);
    expect(r.total).toBe(13);
  });

  it('n cuts the rows, not the total; a hover is the whole chain; the scope and the Cypher card are the fixed ones', async () => {
    const r = await whole(engine, 'held_outside_uk', { n: 2 });
    const t = tableOf(r);
    expect(t.rows).toHaveLength(2);
    expect(r.total).toBe(13);
    expect(t.total).toBe(13);
    expect(t.truncated).toBe(true);
    expect(r.scope).toBe('13 companies in the whole graph this page shows have an owner registered outside the UK, nearest first.');
    const far = tableOf(await whole(engine, 'held_outside_uk', { n: 50 })).rows.find((row) => idOf(row.cells.company) === 'c:X3')!;
    expect(far.on_hover).toEqual({ do: 'highlight', nodes: ['e:O1', 'c:X1', 'c:X2', 'c:X3'], edges: ['r:20', 'r:30', 'r:31'] });
    expect(far.on_click).toEqual({ do: 'zoom', node: 'c:X3' });
    expect(cypherOf(r).shaping[0]).toBe(r.scope);
    expect(cypherOf(r).queries[0]).toMatchObject({ name: 'offshore_paths', params: { path_cap: 200000 }, origin: 'typed', count: 1 });
  });

  it('the page and outsideUk agree on which entities are outside', () => {
    expect(nodes.filter((n) => outsideUk(n)).map((n) => n.id)).toEqual(['e:O1', 'e:O2']);
  });
});

// ------------------------------------------------------------------------------------------------------ suggest_companies

describe('suggest_companies on a hand graph: a fixed mix, one company in turn from four lists, none twice', () => {
  const B = T.bands;
  const comp = (id: string, name: string) => ({ ...chip(id), text: name });
  const nodes = [
    chip('p:T'), comp('c:Z1', 'Zed 1 Ltd'), comp('c:Z2', 'Zed 2 Ltd'), comp('c:Z3', 'Zed 3 Ltd'), comp('c:Z4', 'Zed 4 Ltd'),
    comp('c:L1', 'Loop One Ltd'), comp('c:L2', 'Loop Two Ltd'), ent('e:O1', 'Jersey'), comp('c:A', 'Alpha Ltd'), chip('p:B'), comp('c:C', 'Board Ltd'),
  ];
  const board = { ...edge('r:08', 'p:B', 'c:C', 2501, 5000), text: `${B['25_50']}; ${B.appoints_directors}` };
  const edges = [
    edge('r:01', 'p:T', 'c:Z1'), edge('r:02', 'c:Z1', 'c:Z2'), edge('r:03', 'c:Z2', 'c:Z3'), edge('r:04', 'c:Z3', 'c:Z4'), // Z4 is 4 layers down
    edge('r:05', 'c:L1', 'c:L2'), edge('r:06', 'c:L2', 'c:L1'),
    edge('r:07', 'e:O1', 'c:A'), edge('r:09', 'e:O1', 'c:Z4'),
    board,
  ];
  const engine = createPageEngine(graphOf(nodes, edges));
  const R = T.agent.whole.reason;
  const rowsOf = (r: WholeResult) => tableOf(r).rows.map((row) => [idOf(row.cells.company), row.cells.reason]);

  it('deepest chain, a loop, an owner abroad, board-right control, then the next of each; Z4 is shown once (its owner abroad is skipped)', async () => {
    const r = await whole(engine, 'suggest_companies', { k: 10 });
    expect(rowsOf(r)).toEqual([
      ['c:Z4', fill(R.deepest!, { n: 4 })],
      ['c:L1', fill(R.loop!, { n: 2 })],
      ['c:A', fill(R.abroad!, { country: 'Jersey' })],
      ['c:C', `${engine.control!('c:C')}.`],
      ['c:Z3', fill(R.deepest!, { n: 3 })],
      ['c:Z2', fill(R.deepest!, { n: 2 })],
    ]);
    expect(r.total).toBe(6);
    expect(r.args).toEqual({ k: 10 });
    expect(r.scope).toBe(T.agent.whole.scope.suggest_companies);
    expect(tableOf(r).columns.map((c) => [c.key, c.label, c.type])).toEqual([
      ['rank', T.columns.rank, 'rank'], ['company', uiText.relate.result.col.company, 'node'], ['reason', T.agent.whole.col.reason, 'text'],
    ]);
  });
  it('k cuts the rows, never the total; the default is 5; the same ids every run', async () => {
    const r = await whole(engine, 'suggest_companies', { k: 2 });
    expect(rowsOf(r).map(([id]) => id)).toEqual(['c:Z4', 'c:L1']);
    expect(r.total).toBe(6);
    expect(tableOf(r).total).toBe(6);
    expect(tableOf(r).truncated).toBe(true);
    const d = await whole(engine, 'suggest_companies');
    expect(d.args).toEqual({ k: 5 });
    expect(rowsOf(d).map(([id]) => id)).toEqual(['c:Z4', 'c:L1', 'c:A', 'c:C', 'c:Z3']);
    const again = await whole(createPageEngine(graphOf(nodes, edges)), 'suggest_companies');
    expect(JSON.stringify(again)).toBe(JSON.stringify(d));
  });
  it('the board-right reason is the control sentence the engine already says, and nothing is said of control beyond it', async () => {
    const sentence = engine.control!('c:C')!;
    expect(sentence).toContain('Board Ltd');
    expect(hasBoardRight(board)).toBe(true);
    const rows = rowsOf(await whole(engine, 'suggest_companies', { k: 10 }));
    for (const [, reason] of rows) if (reason !== `${sentence}.`) expect(String(reason)).not.toMatch(/control/i);
  });
  it('a graph with nothing to suggest gives the empty notice and a total of 0', async () => {
    const r = await whole(createPageEngine(graphOf([chip('c:A'), chip('c:B')], [])), 'suggest_companies');
    expect(r.total).toBe(0);
    expect(noticeOf(r)).toMatchObject({ level: 'info', code: 'no_rows' });
  });
});

describe('suggest_companies on the demo: each of the four reasons is true, and the ids are the same every run', () => {
  const index = indexGraph(demo);
  const R = T.agent.whole.reason;
  // an independent reading of "deepest": the longest simple chain of owners above the company, up to 8 links
  const deepest = (id: string): number => {
    let best = 0;
    const stack = [id];
    const up = (at: string, n: number): void => {
      best = Math.max(best, n);
      if (n >= MAX_DEPTH) return;
      for (const e of index.inControls.get(at) ?? []) if (!stack.includes(e.src)) { stack.push(e.src); up(e.src, n + 1); stack.pop(); }
    };
    up(id, 0);
    return best;
  };
  it('the first four rows are the four lists in turn, and each reason holds', async () => {
    const r = await whole(createPageEngine(demo), 'suggest_companies', { k: 10 });
    const rows = tableOf(r).rows;
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((x) => x.node)).size).toBe(10);
    expect(r.total).toBeGreaterThanOrEqual(10);
    const [a, b, c, d] = rows as [TableRow, TableRow, TableRow, TableRow];
    const n = deepest(a.node!);
    expect(a.cells.reason).toBe(fill(R.deepest!, { n }));
    expect(n).toBeGreaterThanOrEqual(3);
    // no company has a longer chain than the first one named
    const best = Math.max(...demo.nodes.filter((x) => x.label === 'Company').map((x) => deepest(x.id)));
    expect(n).toBe(best);
    expect(loopsWalk(index, b.node!).items.length).toBeGreaterThan(0);
    expect(loopsWalk(index, b.node!).items.map((l) => fill(R.loop!, { n: l.layers }))).toContain(b.cells.reason);
    expect(nearestOutside(index).has(c.node!)).toBe(true);
    expect(c.cells.reason).toBe(fill(R.abroad!, { country: entityCountry(chipOf(index, nearestOutside(index).get(c.node!)!.who))! }));
    expect((index.inControls.get(d.node!) ?? []).some((e) => hasBoardRight(e))).toBe(true);
    expect(d.cells.reason).toBe(`${createPageEngine(demo).control!(d.node!)}.`);
  });
  it('the same ids and reasons on a second engine; every row is a Company on the page graph', async () => {
    const x = await whole(createPageEngine(demo), 'suggest_companies', { k: 10 });
    const y = await whole(createPageEngine(demo), 'suggest_companies', { k: 10 });
    expect(JSON.stringify(x)).toBe(JSON.stringify(y));
    for (const row of tableOf(x).rows) expect(index.nodes.get(row.node!)?.label).toBe('Company');
  });
});
const chipOf = (index: GraphIndex, id: string): NodeChip => index.nodes.get(id)!;

// ------------------------------------------------------------------------------------------------------------ bounds

describe('bounds are refused, not clamped', () => {
  const engine = createPageEngine(demo);
  const refused = async (id: WholeId, args: Record<string, string | number>) => {
    const r = await whole(engine, id, args);
    expect(r.total).toBe(0);
    expect(r.scope).toBe('');
    expect(r.ranBy).toBe('page');
    expect(r.ms).toBeNull();
    const n = noticeOf(r)!;
    expect(n).toMatchObject({ level: 'refused', code: 'bad_args' });
    expect(r.ui.components.every((c) => c.kind === 'notice')).toBe(true);
    parseUiPayload(JSON.parse(JSON.stringify(r.ui)));
  };
  it('top_owners k: 0, 101, 1.5, "5", -1, NaN', async () => {
    for (const k of [0, 101, 1.5, '5', -1, Number.NaN, 1e9]) await refused('top_owners', { k });
  });
  it('loops_anywhere n: 0, 21; held_outside_uk n: 0, 51', async () => {
    for (const n of [0, 21, 2.5, '3']) await refused('loops_anywhere', { n });
    for (const n of [0, 51, 2.5, '3']) await refused('held_outside_uk', { n });
  });
  it('suggest_companies k: 0, 11, 1.5, "3"', async () => {
    for (const k of [0, 11, 1.5, '3', -1]) await refused('suggest_companies', { k });
  });
  it('any key on dataset_stats, and a key a question does not take', async () => {
    await refused('suggest_companies', { n: 3 });
    await refused('dataset_stats', { k: 1 });
    await refused('dataset_stats', { x: 'y' });
    await refused('top_owners', { n: 5 });
    await refused('loops_anywhere', { k: 5 });
    await refused('held_outside_uk', { company: 'c:ZZ000501' });
  });
  it('the edges of each bound are allowed: k 1 and 100; n 1 and 20; n 1 and 50', async () => {
    for (const [id, args] of [['top_owners', { k: 1 }], ['top_owners', { k: 100 }], ['loops_anywhere', { n: 1 }], ['loops_anywhere', { n: 20 }], ['held_outside_uk', { n: 1 }], ['held_outside_uk', { n: 50 }], ['suggest_companies', { k: 1 }], ['suggest_companies', { k: 10 }]] as const) {
      const r = await whole(engine, id, args);
      expect(noticeOf(r)?.level ?? 'ok').not.toBe('refused');
    }
    expect(WHOLE_BOUNDS).toMatchObject({
      top_owners: { key: 'k', min: 1, max: 100, default: 10 }, loops_anywhere: { key: 'n', min: 1, max: 20, default: 5 }, held_outside_uk: { key: 'n', min: 1, max: 50, default: 10 },
      suggest_companies: { key: 'k', min: 1, max: 10, default: 5 },
    });
  });
  it('an id that is not a whole question is a programming error and throws', async () => {
    await expect(engine.whole!('owners' as WholeId, {})).rejects.toThrow();
  });
});

// ------------------------------------------------------------------------------------------- one payload, one order

describe('every result is a valid ubograph-ui/1 payload, the same every time, kept once per engine', () => {
  const ARGS: [WholeId, Record<string, number>][] = [['dataset_stats', {}], ['top_owners', { k: 7 }], ['loops_anywhere', { n: 4 }], ['held_outside_uk', { n: 9 }], ['suggest_companies', { k: 6 }]];
  it('parses, names its tool, is deterministic across engines, and is the same object for the same question', async () => {
    const a = createPageEngine(demo);
    const b = createPageEngine(demo);
    for (const [id, args] of ARGS) {
      const ra = await whole(a, id, args);
      const rb = await whole(b, id, args);
      expect(JSON.stringify(ra)).toBe(JSON.stringify(rb));
      const ui = parseUiPayload(JSON.parse(JSON.stringify(ra.ui)));
      expect(ui.source).toEqual({ kind: 'tool', tools: [id], digests: [] });
      // every whole answer has a Cypher card except the suggestions: they come from four walks, and no one fixed text stands for them
      // dataset_stats adds a second table, the countries with their spellings (S2)
      expect(ui.components.map((c) => c.kind)).toEqual(id === 'suggest_companies' ? ['table'] : id === 'dataset_stats' ? ['table', 'table', 'cypher_block'] : ['table', 'cypher_block']);
      expect(ra.template).toBe(id);
      expect(ra.scope).not.toBe('');
      expect(tableOf(ra).title).toBe(T.agent.whole.title[id]);
      expect(await whole(a, id, args)).toBe(ra);
    }
  });
  it('the scope sentences come from ui_text and the table title is the whole-graph title, never the template one', async () => {
    expect(T.agent.whole.title.loops_anywhere).not.toBe(uiText.relate.result.title.loops);
    expect(Object.keys(T.agent.whole.title).sort()).toEqual([...WHOLE_IDS, 'countries'].sort()); // countries titles dataset_stats' second table
  });
});

// ---------------------------------------------------------------------------------------------- which texts are shown

describe('every shown Cypher text is a fixed text (AI-BRAIN B1, Orbit ruling (a))', () => {
  it('each statement of each whole result is in fixedTexts()', async () => {
    const engine = createPageEngine(demo);
    const fixed = fixedTexts();
    const shown = new Set<string>();
    for (const id of WHOLE_IDS) for (const q of cypherOrNone(await whole(engine, id))?.queries ?? []) for (const s of splitStatements(q.text)) shown.add(s);
    expect(shown.size).toBeGreaterThanOrEqual(5);
    expect(cypherOrNone(await whole(engine, 'suggest_companies'))).toBeUndefined();
    for (const s of shown) expect(fixed.has(s), s).toBe(true);
    // the two texts that used to be pending are fixed texts now, and still shown
    expect([...shown].filter((s) => s === HELPER_TEXTS.entity_countries || s === HELPER_TEXTS.top_holders)).toHaveLength(2);
  });
  it('nothing here is free Cypher: every helper text is read-only MATCH ... RETURN', () => {
    for (const s of Object.values(HELPER_TEXTS)) { expect(s.startsWith('MATCH ')).toBe(true); expect(/\b(CREATE|MERGE|DELETE|SET|REMOVE|CALL)\b/i.test(s)).toBe(false); }
  });
});

// ----------------------------------------------------------------------------------------------- which engine owns it

/** Every whole question with the arguments it needs (find_anyone needs a name, neighbours_of an id). */
const CASES: [WholeId, Record<string, string | number>][] = WHOLE_IDS.map((id): [WholeId, Record<string, string | number>] => [id, id === 'find_anyone' ? { q: 'harlow' } : id === 'neighbours_of' || id === 'owner_view' ? { id: 'e:W0500' } : id === 'company_view' ? { id: 'c:ZZ030047' } : {}]);

describe('whole answers identify the engine that ran their queries', () => {
  const SHA = 'a'.repeat(64);
  const STORE: StoreInfo = {
    dataset: 'demo', mode: 'rw_memory', key: null, relate: '1.0.1', counts: { nodes: {}, rels: {} } as StoreInfo['counts'], manifest_sha256: SHA,
  };
  const READY: TabState = { s: 'ready', store: STORE, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } };
  // AI-BRAIN B1: while Relate is ready the tab engine ASKS Relate for every whole question (the rows are Relate's, shaped by the page); the
  // real-engine parity is wholeTab.equality.test.ts, the failure and fallback rules wholeTab.test.ts.
  const fixed = vi.fn(async (): Promise<RunResult> => ({ columns: [], rows: [], truncated: false, ms: 2, wall_ms: 9, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'rw_memory', text: 'x', params: {} }));
  const rt = {
    dataset: 'demo' as const, state: () => READY, subscribe: () => () => {}, start: vi.fn(), fixed, free: vi.fn(), runner: () => null, close: async () => {},
  } as unknown as TabRuntime;

  it('the tab engine asks Relate: ranBy relate_tab and the engine time of that call (what the page walkers answer is not claimed as Relate\'s)', async () => {
    const page = createPageEngine(demo);
    const tab = createTabEngine(rt, demo, { sha: SHA, page });
    expect(tab.ranBy).toBe('relate_tab');
    expect(tab.whole).toBeDefined();
    for (const [id, args] of CASES) {
      const before = fixed.mock.calls.length;
      const r = await whole(tab, id, args);
      expect(fixed.mock.calls.length, id).toBeGreaterThan(before);
      expect(r.ranBy, id).toBe('relate_tab');
      expect(r.ms, id).toBe(2 * (fixed.mock.calls.length - before));
    }
  });

  it('a failed local read returns an untimed error; refusals and the page fallback keep their own source', async () => {
    const health: Health = { door: 'local', store: { sha: 'x'.repeat(64), counts: {} }, agent: 'replay_only', relate: '1.0.1' };
    const tool = vi.fn(createFixtureBackend().tool);
    const b = { ...createFixtureBackend(), tool } as Backend;
    const local = engineFor(health, b, demo)!;
    expect(local.ranBy).toBe('relate_local');
    for (const [id, args] of CASES) {
      const r = await whole(local, id, args);
      expect(r).toMatchObject({ ranBy: 'relate_local', ms: null, total: 0 });
      expect(r.ui.components[0]).toMatchObject({ kind: 'notice', code: 'failed' });
    }
    expect(tool).toHaveBeenCalledTimes(CASES.length);
    tool.mockClear();
    const refused = await whole(local, 'top_owners', { k: 0 });
    expect(refused).toMatchObject({ ranBy: 'page', ms: null });
    expect(refused.ui.components[0]).toMatchObject({ kind: 'notice', level: 'refused' });
    expect(tool).not.toHaveBeenCalled();
    // with no graph to read, the local door says nothing: no whole
    expect(engineFor(health, b, null)!.whole).toBeUndefined();
    const sitePage = engineFor({ ...health, door: 'site' }, b, demo, false)!;
    expect(sitePage.ranBy).toBe('page');
    expect((await whole(sitePage, 'dataset_stats')).ranBy).toBe('page');
  });
});

// -------------------------------------------------------------------------------------------- time (reported, not pinned)

describe('time on the demo graph (reported, not asserted)', () => {
  it('each walk, from a fresh engine, in ms', async () => {
    const out: string[] = [];
    for (const id of WHOLE_IDS) {
      const e = createPageEngine(demo);
      const t0 = performance.now();
      const r = await whole(e, id, id === 'top_owners' ? { k: 100 } : id === 'suggest_companies' ? { k: 10 } : id === 'dataset_stats' ? {} : id === 'owner_view' ? { id: 'p:W0009', k: 50 } : id === 'company_view' ? { id: 'c:ZZ030047' } : id === 'neighbours_of' ? { id: 'p:W0009' } : id === 'find_anyone' ? { q: 'harlow' } : { n: id === 'loops_anywhere' ? 20 : 50 });
      out.push(`${id} ${Math.round(performance.now() - t0)} ms total ${r.total}`);
    }
    console.info(`whole walks on demo: ${out.join('; ')}`);
    expect(out).toHaveLength(WHOLE_IDS.length);
  });
});

export type { UiPayload };

describe('M1 (B1 FIX-2): a Cypher card shows the params the run used, from the one source', () => {
  it.each([['loops_anywhere', 'cycles_all'], ['held_outside_uk', 'offshore_paths']] as const)('%s: the card of %s equals the params planFixed runs with, and the copy text says so', async (id, query) => {
    const r = await whole(createPageEngine(graphOf([chip('c:A'), chip('c:B')], [edge('r:01', 'c:A', 'c:B')])), id);
    const q = cypherOf(r).queries[0]!;
    const ran = planFixed({ source: 'analytics', id: query }, {}).steps[0]!.params;
    expect(q.name).toBe(query);
    expect(q.params).toEqual(ran);
    expect(ran).toEqual({ path_cap: 200000 });
    expect(cypherOf(r).copy_text).toContain(`// params: ${JSON.stringify(ran)}`);
  });
});
