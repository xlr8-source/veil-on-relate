// AI-BRAIN B1 on a FAKE runtime (the real-engine parity is wholeTab.equality.test.ts): what the tab whole posts and in which order, the time of
// each call (only that call's engine ms), the failure rule (notice, ranBy relate_tab, ms null), bad_params and the not-ready cases (page words,
// the header told once), refusals that ask nothing of Relate, the plain-fold rule of find_anyone, and the pure shapers on small made-up data.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS } from '../core/relate/exec';
import type { StoreInfo } from '../core/relate/protocol';
import { RelateTabError, type FixedRef, type RunResult, type TabRuntime, type TabState } from '../core/relate/runner';
import graph from '../fixtures/graph.json';
import { indexGraph } from '../graph/logic';
import type { RelateEngine, WholeResult } from './engine';
import { createPageEngine } from './pageEngine';
import { RESULT_TEXT } from './templates';
import { TAB_WAIT_MS, createTabEngine } from './tabEngine';
import { foldsPlainEverywhere } from './wholeTab';
import { PATH_CAP, countryGroups, groupCountries, loopsFromRows, outsideFromRows } from './wholeGraph';

const data = graph as unknown as GraphData;
const SHA = 'a'.repeat(64);
const store = (over: Partial<StoreInfo> = {}): StoreInfo => ({
  dataset: 'demo', mode: 'rw_memory', key: null, relate: '1.0.1', counts: { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } } as StoreInfo['counts'],
  manifest_sha256: SHA, ...over,
});
const READY: TabState = { s: 'ready', store: store(), ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } };

type Answer = (ref: FixedRef, params: JsonObject) => { rows: JsonObject[]; ms?: number; truncated?: boolean } | Error;
function fakeTab(answer: Answer, first: TabState = READY) {
  let st = first;
  const subs = new Set<(s: TabState) => void>();
  const calls: { ref: FixedRef; params: JsonObject }[] = [];
  const rt: TabRuntime = {
    dataset: 'demo',
    state: () => st,
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    start: vi.fn(),
    async fixed(ref, params): Promise<RunResult> {
      calls.push({ ref: structuredClone(ref), params: structuredClone(params) });
      const a = answer(ref, params);
      if (a instanceof Error) throw a;
      return { columns: Object.keys(a.rows[0] ?? {}), rows: a.rows, truncated: a.truncated ?? false, ms: a.ms ?? 3, wall_ms: 99, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
    },
    free: async () => { throw new Error('no'); },
    runner: () => null,
    close: async () => {},
  };
  const set = (s: TabState) => { st = s; for (const f of [...subs]) f(s); };
  return { rt, calls, set };
}
const page = createPageEngine(data);
const mk = (f: ReturnType<typeof fakeTab>, onGiveUp?: () => void, g: GraphData = data): RelateEngine =>
  createTabEngine(f.rt, g, { sha: SHA, page: g === data ? page : createPageEngine(g), onGiveUp });
afterEach(() => { vi.useRealTimers(); });
const holders = (): JsonObject[] => [{ id: 'p:P501', k: 4 }, { id: 'c:ZZ000501', k: 2 }];
const helperOf = (c: { ref: FixedRef }): string => (c.ref.source === 'helper' || c.ref.source === 'analytics' ? c.ref.id : c.ref.source);

describe('what the tab whole posts, and its time', () => {
  it('top_owners: top_holders then holder_total, no params; ranBy relate_tab; ms is the sum of those two statements only', async () => {
    const f = fakeTab((ref) => (helperOf({ ref }) === 'top_holders' ? { rows: holders(), ms: 5 } : { rows: [{ k: 77 }], ms: 2 }));
    const r = await mk(f).whole!('top_owners', { k: 2 });
    expect(f.calls.map((c) => [helperOf(c), c.params])).toEqual([['top_holders', {}], ['holder_total', {}]]);
    expect([r.ranBy, r.ms, r.total]).toEqual(['relate_tab', 7, 77]);
    expect(r.scope).not.toBe('');
  });
  it('a time is the time of its own call: the second call has its own ms, not the first one\'s', async () => {
    let n = 0;
    const f = fakeTab((ref) => ({ rows: helperOf({ ref }) === 'top_holders' ? holders() : [{ k: 9 }], ms: ++n }));
    const e = mk(f);
    const a = await e.whole!('top_owners', { k: 2 });
    const b = await e.whole!('top_owners', { k: 2 });
    expect([a.ms, b.ms]).toEqual([3, 7]); // (1 + 2), (3 + 4)
    expect(f.calls).toHaveLength(4); // nothing kept between calls
  });
  it('dataset_stats: the three count texts; the country row with no country is left out of the groups', async () => {
    const f = fakeTab((ref) => {
      const id = helperOf({ ref });
      if (id === 'counts_nodes') return { rows: [{ l: ['Company', 'Named'], k: 5 }, { l: ['Person'], k: 3 }, { l: ['Entity', 'Named'], k: 2 }] };
      if (id === 'counts_rels') return { rows: [{ t: 'CONTROLS', k: 4 }, { t: 'OFFICER_OF', k: 1 }, { t: 'MAYBE_SAME', k: 9 }] };
      return { rows: [{ country: 'Jersey', k: 1 }, { country: 'USA', k: 2 }, { country: 'Texas', k: 1 }, { country: null, k: 7 }] };
    });
    const r = await mk(f).whole!('dataset_stats', {});
    expect(f.calls.map(helperOf)).toEqual(['counts_nodes', 'counts_rels', 'entity_countries']);
    const t = r.ui.components[0] as { rows: { cells: Record<string, unknown> }[] };
    expect(t.rows.map((x) => x.cells.value)).toEqual([5, 3, 2, 4, 1, 2]); // MAYBE_SAME is no link on the page; 2 countries: Jersey and the United States
  });
  it('find_anyone posts the one text with the folded needle only; the rank, the cut and the protected persons are the page\'s', async () => {
    const f = fakeTab(() => ({ rows: [{ id: 'c:ZZ000502' }, { id: 'c:ZZ000501' }, { id: 'p:P501' }] }));
    const r = await mk(f).whole!('find_anyone', { q: '  BRINDLE  Mill', k: 5 });
    expect(f.calls.map((c) => [helperOf(c), c.params])).toEqual([['find_anyone', { q: 'brindle mill' }]]);
    expect(r.total).toBe(1); // only the name that holds the needle: Relate's rows are candidates, the page keeps the match
    expect(r.ranBy).toBe('relate_tab');
  });
  it('find_anyone follows Relate\'s rows (B1 FIX-2 S1): the page alone would find three wharf names, Relate returns one, so the answer is that one', async () => {
    const alone = await page.whole!('find_anyone', { q: 'wharf', k: 5 });
    expect(alone.total).toBe(3); // the page's own match set
    const f = fakeTab(() => ({ rows: [{ id: 'c:ZZ000512' }] }));
    const r = await mk(f).whole!('find_anyone', { q: 'wharf', k: 5 });
    expect(f.calls.map((c) => [helperOf(c), c.params])).toEqual([['find_anyone', { q: 'wharf' }]]);
    expect([r.ranBy, r.total]).toEqual(['relate_tab', 1]);
    const shown = JSON.stringify(r.ui);
    expect(shown).toContain('c:ZZ000512');
    expect(shown).not.toContain('c:ZZ000511');
    expect(shown).not.toContain('c:ZZ000513');
  });
  it('neighbours_of: nbr_typed_out and nbr_typed_in with the one id; a link both queries return (a self link) is dropped', async () => {
    const f = fakeTab((ref) => (helperOf({ ref }) === 'nbr_typed_out'
      ? { rows: [{ r: 'r:501', t: 'CONTROLS', a: 'p:P501', b: 'c:ZZ000502' }, { r: 'x:self', t: 'CONTROLS', a: 'p:P501', b: 'p:P501' }], ms: 4 }
      : { rows: [{ r: 'x:self', t: 'CONTROLS', a: 'p:P501', b: 'p:P501' }], ms: 5 }));
    const r = await mk(f).whole!('neighbours_of', { id: 'p:P501', k: 5 });
    expect(f.calls.map((c) => [helperOf(c), c.params])).toEqual([['nbr_typed_out', { ids: ['p:P501'] }], ['nbr_typed_in', { ids: ['p:P501'] }]]);
    expect([r.total, r.ms, r.ranBy]).toEqual([1, 9, 'relate_tab']);
    expect(JSON.stringify(r.ui)).toContain('75 percent or more'); // the band is the page graph's words for the link id
  });
  it('suggest_companies: loops, offshore, board_right, deepest_chain (ids of this graph only)', async () => {
    const f = fakeTab(() => ({ rows: [] }));
    const r = await mk(f).whole!('suggest_companies', { k: 3 });
    expect(f.calls.map(helperOf)).toEqual(['cycles_all', 'offshore_paths', 'board_right', 'deepest_chain']);
    expect(r.ranBy).toBe('relate_tab');
  });
});

describe('the failure and the page fallback rules', () => {
  for (const code of ['engine_error', 'timeout', 'trap', 'too_large', 'busy', 'closed', 'unstable', 'refused'] as const) {
    it(`${code}: the failure notice, ranBy relate_tab, ms null, not re-answered by the walkers`, async () => {
      const f = fakeTab(() => new RelateTabError(code, null, 'x'));
      const r = await mk(f).whole!('top_owners', { k: 2 });
      expect([r.ranBy, r.ms, r.total, r.scope]).toEqual(['relate_tab', null, 0, '']);
      expect(r.ui.components).toHaveLength(1);
      expect(r.ui.components[0]).toMatchObject({ kind: 'notice', level: 'error', code: 'failed', text: RESULT_TEXT.failed });
    });
  }
  it('a cut answer, an id the page graph does not hold and a non-Relate error are failures; the second statement failing fails the whole answer', async () => {
    const answers: Answer[] = [
      () => ({ rows: holders(), truncated: true }),
      (ref) => ({ rows: helperOf({ ref }) === 'top_holders' ? [{ id: 'c:NOT-HERE', k: 1 }] : [{ k: 1 }] }),
      () => new Error('boom'),
      (ref) => (helperOf({ ref }) === 'top_holders' ? { rows: holders() } : new RelateTabError('timeout', null, 'x')),
    ];
    for (const a of answers) {
      const r = await mk(fakeTab(a)).whole!('top_owners', { k: 2 });
      expect([r.ranBy, r.ms, r.ui.components[0]!.kind]).toEqual(['relate_tab', null, 'notice']);
    }
  });
  it('bad_params keeps the page\'s answer: ranBy page, the page payload', async () => {
    const r = await mk(fakeTab(() => new RelateTabError('bad_params', null, 'x'))).whole!('top_owners', { k: 2 });
    expect(r).toEqual(await page.whole!('top_owners', { k: 2 }));
    expect([r.ranBy, r.ms]).toEqual(['page', null]);
  });
  it('Relate failed, or a store that is not the page\'s: the page answers with page words and the header is told once', async () => {
    for (const st of [{ s: 'failed', code: 'engine_error' } as TabState, { s: 'ready', store: store({ manifest_sha256: 'b'.repeat(64) }), ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } } as TabState]) {
      const f = fakeTab(() => ({ rows: [] }), st);
      const give = vi.fn();
      const e = mk(f, give);
      const a = await e.whole!('top_owners', { k: 2 });
      const b = await e.whole!('dataset_stats', {});
      expect(a).toEqual(await page.whole!('top_owners', { k: 2 }));
      expect([a.ranBy, a.ms, b.ranBy, b.ms]).toEqual(['page', null, 'page', null]);
      expect(f.calls).toEqual([]);
      expect(give).toHaveBeenCalledTimes(1);
    }
  });
  it('TAB_WAIT_MS: while Relate starts a call waits; ready in time is Relate\'s, never ready is the page\'s', async () => {
    vi.useFakeTimers();
    const f = fakeTab((ref) => ({ rows: helperOf({ ref }) === 'top_holders' ? holders() : [{ k: 9 }] }), { s: 'loading', phase: 'nodes', done: 1, total: 9 });
    const p = mk(f).whole!('top_owners', { k: 2 });
    await vi.advanceTimersByTimeAsync(4000);
    f.set(READY);
    expect((await p).ranBy).toBe('relate_tab');
    const g = fakeTab(() => ({ rows: [] }), { s: 'loading', phase: 'nodes', done: 1, total: 9 });
    const give = vi.fn();
    const q = mk(g, give).whole!('top_owners', { k: 2 });
    await vi.advanceTimersByTimeAsync(TAB_WAIT_MS + 1);
    const r = await q;
    expect([r.ranBy, r.ms]).toEqual(['page', null]);
    expect(give).toHaveBeenCalledTimes(1);
    expect(g.calls).toEqual([]);
  });
  it('a refused argument, an unknown node and an unknown tool ask nothing of Relate, tell nobody it gave up, even when Relate is not ready', async () => {
    const f = fakeTab(() => ({ rows: [] }), { s: 'failed', code: 'engine_error' });
    const give = vi.fn();
    const e = mk(f, give);
    for (const [id, args] of [['top_owners', { k: 0 }], ['top_owners', { k: 1, z: 1 }], ['find_anyone', { q: '' }], ['neighbours_of', { id: 'c:NOPE' }]] as const) {
      const r = await e.whole!(id, args);
      expect([r.ranBy, r.ms]).toEqual(['page', null]);
      expect(JSON.stringify(r)).toBe(JSON.stringify(await page.whole!(id, args)));
    }
    await expect(e.whole!('nope' as never, {})).rejects.toThrow();
    expect(f.calls).toEqual([]);
    expect(give).not.toHaveBeenCalled();
  });
  it('find_anyone: a needle the door cannot take (folds past 120 characters) reads the store projection', async () => {
    const f = fakeTab(() => ({ rows: [] }));
    const r = await mk(f).whole!('find_anyone', { q: 'ﬃ'.repeat(50), k: 5 }); // 50 characters, each folds to three
    expect([r.ranBy, r.ms, f.calls.map(helperOf)]).toEqual(['relate_tab', 3, ['graph_nodes']]);
  });
  it('find_anyone: names that do not fold plainly match against the store projection', async () => {
    const accented: GraphData = { ...data, nodes: [...data.nodes, { id: 'c:ZZ009999', label: 'Company', text: 'Café Noir Ltd', sub: 'ZZ009999', badge: null }] } as GraphData;
    expect(foldsPlainEverywhere(data)).toBe(true);
    expect(foldsPlainEverywhere(accented)).toBe(false);
    const f = fakeTab(() => ({ rows: [] }));
    const r = await mk(f, undefined, accented).whole!('find_anyone', { q: 'cafe', k: 5 });
    expect([r.ranBy, r.ms, f.calls.map(helperOf), r.total]).toEqual(['relate_tab', 3, ['graph_nodes'], 0]);
  });
});

describe('the pure shapers', () => {
  it('groupCountries equals countryGroups: trimmed spellings, aliases merged, case merged, no country is no group', () => {
    const idx = indexGraph({ nodes: [
      { id: 'e:1', label: 'Entity', text: 'A', sub: 'Entity, Jersey', badge: null }, { id: 'e:2', label: 'Entity', text: 'B', sub: 'Entity, USA', badge: null },
      { id: 'e:3', label: 'Entity', text: 'C', sub: 'Entity, Texas', badge: null }, { id: 'e:4', label: 'Entity', text: 'D', sub: 'Entity', badge: null },
      { id: 'e:5', label: 'Entity', text: 'E', sub: 'Entity, jersey', badge: null },
    ], edges: [], layout: {} } as unknown as GraphData);
    const rows: [string | null, number][] = [['Jersey', 1], ['USA', 1], ['Texas', 1], [null, 1], ['jersey', 1], ['  ', 3]];
    expect(groupCountries(rows)).toEqual(countryGroups(idx));
  });
  it('loopsFromRows: a loop seen from each of its companies is one loop that starts at its smallest company id; an unclosed or malformed row is dropped', () => {
    const rows = [
      { nodes: ['c:B', 'c:C', 'c:A', 'c:B'], edges: ['r2', 'r3', 'r1'] },
      { nodes: ['c:A', 'c:B', 'c:C', 'c:A'], edges: ['r1', 'r2', 'r3'] },
      { nodes: ['c:C', 'c:A', 'c:B', 'c:C'], edges: ['r3', 'r1', 'r2'] },
      { nodes: ['c:X', 'c:Y', 'c:X'], edges: ['q1', 'q2'] },
      { nodes: ['c:A', 'c:B'], edges: ['r1'] }, { nodes: ['c:A'], edges: [] }, { nodes: 'x', edges: 'y' },
    ];
    const l = loopsFromRows(rows);
    expect(l.items.map((i) => [i.top, i.nodes.join('>'), i.edges.join(','), i.layers])).toEqual([
      ['c:X', 'c:X>c:Y>c:X', 'q1,q2', 2], ['c:A', 'c:A>c:B>c:C>c:A', 'r1,r2,r3', 3],
    ]);
    expect([l.total, l.truncated]).toEqual([2, false]);
    expect(loopsFromRows(Array.from({ length: PATH_CAP }, (_, i) => ({ nodes: [`c:${i}`, `c:z${i}`, `c:${i}`], edges: [`a${i}`, `b${i}`] }))).truncated).toBe(true);
  });
  it('outsideFromRows: each company keeps its nearest owner (fewest layers, then the lowest entity id, then the lowest edge ids), in the page\'s order', () => {
    const idx = indexGraph(data);
    const rows = [
      { entity: 'e:E2', company: 'c:ZZ000502', nodes: ['e:E2', 'c:ZZ000502'], edges: ['r:9'] },
      { entity: 'e:E1', company: 'c:ZZ000502', nodes: ['e:E1', 'c:ZZ000502'], edges: ['r:8'] },
      { entity: 'e:E1', company: 'c:ZZ000502', nodes: ['e:E1', 'c:ZZ000502'], edges: ['r:7'] },
      { entity: 'e:E0', company: 'c:ZZ000502', nodes: ['e:E0', 'c:ZZ000501', 'c:ZZ000502'], edges: ['r:1', 'r:2'] },
      { entity: 'e:E3', company: 'c:ZZ000501', nodes: ['e:E3', 'c:ZZ000501'], edges: ['r:5'] },
      { entity: 'e:E4', company: 'c:ZZ000503', nodes: [], edges: [] },
    ];
    expect(outsideFromRows(idx, rows).map((r) => [r.company, r.who, r.edges.join(',')])).toEqual([
      ['c:ZZ000501', 'e:E3', 'r:5'], ['c:ZZ000502', 'e:E1', 'r:7'], // Brindle Mill, then Hollow Oak (name order within one layer)
    ]);
  });
  it('the ten new helper texts are in the fixed list and read-only', () => {
    for (const k of ['entity_countries', 'top_holders', 'holder_total', 'officer_counts', 'officer_total', 'board_right', 'deepest_chain', 'find_anyone', 'nbr_typed_out', 'nbr_typed_in'] as const) {
      expect(HELPER_TEXTS[k].startsWith('MATCH ')).toBe(true);
      expect(/\b(CREATE|MERGE|DELETE|SET|REMOVE|CALL|LOAD|FOREACH)\b/.test(HELPER_TEXTS[k]), k).toBe(false);
    }
  });
  it('deepest_chain is written from the company end: no var-length segment starts at an unbound node (B0-3)', () => {
    expect(HELPER_TEXTS.deepest_chain).toContain('MATCH p = (c)<-[:CONTROLS*1..8]-(h)');
    expect(HELPER_TEXTS.deepest_chain).not.toContain('(h)-[:CONTROLS*');
  });
  void ((): WholeResult | null => null);
});
