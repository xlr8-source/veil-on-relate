// The tab engine (RELATE-DESIGN sec 2.2 and 2.3) on a fake runtime: what it posts (only FixedRefs with the R1 params contract: templates take
// their values from the ref and no params; group_edges takes `ids`; find_company takes `q`), its time (the sum of the engine ms of the
// statements of that answer), its failure (the failure notice, ranBy relate_tab, ms null: no time and no Relate words), bad_params (the page
// answers, with the page's words), the 10 s wait while Relate starts, and the store check (a stale store never answers).
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { RelateTabError, type FixedRef, type RunResult, type TabRuntime, type TabState } from '../core/relate/runner';
import type { StoreInfo } from '../core/relate/protocol';
import graph from '../fixtures/graph.json';
import { createPageEngine } from './pageEngine';
import { ranByLine, relateTime } from './strings';
import { RESULT_TEXT } from './templates';
import { TAB_WAIT_MS, createTabEngine } from './tabEngine';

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
  return { rt, calls, set, subs };
}

// the hand fixture: c:ZZ000501 has owners; its rows as the owners Cypher returns them come from the page walk itself
const page = createPageEngine(data);
const ownersRows = (): JsonObject[] => {
  const e = data.edges.find((x) => x.type === 'CONTROLS' && x.dst === 'c:ZZ000501')!;
  return [{ nodes: [e.src, 'c:ZZ000501'], edges: [e.id] }];
};
afterEach(() => { vi.useRealTimers(); });

describe('what the tab engine posts, and its time', () => {
  it('ranBy relate_tab; a template goes as a FixedRef with its values and NO params (R1: never runFor().query.params)', async () => {
    const f = fakeTab(() => ({ rows: ownersRows(), ms: 4 }));
    const e = createTabEngine(f.rt, data, { sha: SHA, page });
    expect(e.ranBy).toBe('relate_tab');
    expect(await e.control?.('c:ZZ000501', 'page')).toBe(page.control?.('c:ZZ000501')); // a page answer gets the page sentence
    const r = await e.run('owners', { company: 'c:ZZ000501', n: 3 });
    expect(f.calls).toEqual([{ ref: { source: 'template', id: 'owners', values: { company: 'c:ZZ000501', n: 3 } }, params: {} }]);
    expect(r).toMatchObject({ template: 'owners', ranBy: 'relate_tab', ms: 4 });
    expect(ranByLine(r.ranBy, r.ms)).toBe('Relate ran this in your browser tab in 4 ms');
    // R2 W5b fix1 (Orbit, guard review S-1): an engine time that rounds to 0 reads "<1 ms", never "in 0 ms"
    expect(ranByLine('relate_tab', 0.4)).toBe('Relate ran this in your browser tab in <1 ms');
    expect(ranByLine('relate_tab', 0)).toBe('Relate ran this in your browser tab in <1 ms');
    expect(ranByLine('relate_tab', 0.5)).toBe('Relate ran this in your browser tab in 1 ms');
    expect(ranByLine('relate_tab', 41.2)).toBe('Relate ran this in your browser tab in 41 ms');
  });
  it('group runs the template, then group_edges with `ids` only (the asked company and every member); ms is the sum of the two', async () => {
    const f = fakeTab((ref) => (ref.source === 'template' ? { rows: [{ id: 'c:ZZ000502', hops: 1 }], ms: 5 } : { rows: [], ms: 2 }));
    const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('group', { company: 'c:ZZ000501' });
    expect(f.calls.map((c) => c.ref)).toEqual([{ source: 'template', id: 'group', values: { company: 'c:ZZ000501' } }, { source: 'helper', id: 'group_edges' }]);
    expect(f.calls[0]!.params).toEqual({});
    expect(f.calls[1]!.params).toEqual({ ids: ['c:ZZ000501', 'c:ZZ000502'] });
    expect(r.ms).toBe(7);
  });
  it('an empty group posts no group_edges and its time is the one statement', async () => {
    const f = fakeTab(() => ({ rows: [], ms: 6 }));
    const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('group', { company: 'c:ZZ000501' });
    expect(f.calls).toHaveLength(1);
    expect(r.ms).toBe(6);
  });
  it('the Cypher card: count 1, and none_reason no_rows only when the run found nothing (now a true run claim)', async () => {
    const some = await createTabEngine(fakeTab(() => ({ rows: ownersRows() })).rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
    const none = await createTabEngine(fakeTab(() => ({ rows: [] })).rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
    const cb = (r: typeof some) => r.ui.components.find((c) => c.kind === 'cypher_block') as { queries: { count: number }[]; none_reason: string | null };
    expect(cb(some).queries.map((q) => q.count)).toEqual([1]);
    expect(cb(some).none_reason).toBeNull();
    expect(cb(none).none_reason).toBe('no_rows');
    expect(none.ui.components[0]).toMatchObject({ kind: 'notice', code: 'no_rows' });
  });
  // R2 W5b fix1 (guard review S-2, RELATE-DESIGN sec 2.2): "The query ran and found nothing" is said when RELATE's rows are empty, not when the
  // page's shaping keeps none of them. A made-up graph where the two disagree: Relate's outside query returns an owner the page keeps inside the UK.
  it('none_reason follows Relate\'s own rows: rows the page drops are not "found nothing"', async () => {
    const made: GraphData = {
      nodes: [
        { id: 'c:M1', label: 'Company', text: 'Made Up Ltd', sub: 'M1', badge: null },
        { id: 'e:M2', label: 'Entity', text: 'Home Holdings', sub: 'Entity, England', badge: null },
      ],
      edges: [{ id: 'r:M1', type: 'CONTROLS', src: 'e:M2', dst: 'c:M1', lo: 7500, hi: 10000, text: '75 percent or more' }],
      layout: {},
    } as unknown as GraphData;
    const f = fakeTab(() => ({ rows: [{ nodes: ['e:M2', 'c:M1'], edges: ['r:M1'] }] }));
    const r = await createTabEngine(f.rt, made, { sha: SHA, page: createPageEngine(made) }).run('outside', { company: 'c:M1' });
    const cb = r.ui.components.find((c) => c.kind === 'cypher_block') as { none_reason: string | null };
    expect(r.ranBy).toBe('relate_tab');
    expect(r.ui.components[0]).toMatchObject({ kind: 'notice', code: 'no_rows' }); // the page's shaping keeps no owner
    expect(cb.none_reason).toBeNull(); // but Relate's query did find a row
  });
});

describe('a failed tab run shows no time and no Relate words', () => {
  for (const code of ['engine_error', 'timeout', 'trap', 'too_large', 'busy', 'closed', 'unstable', 'refused'] as const) {
    it(`${code}: the failure notice, ranBy relate_tab, ms null; never the page walkers inside the same result`, async () => {
      const f = fakeTab(() => new RelateTabError(code, null, 'x'));
      const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
      expect(r.ranBy).toBe('relate_tab');
      expect(r.ms).toBeNull();
      expect(r.ui.components).toHaveLength(1);
      expect(r.ui.components[0]).toMatchObject({ kind: 'notice', level: 'error', code: 'failed', text: RESULT_TEXT.failed });
      expect(ranByLine(r.ranBy, r.ms)).toBeNull();
      expect(relateTime(r.ranBy, r.ms)).toBeNull();
    });
  }
  it('a thrown non-Relate error and a truncated answer are failures too (a cut answer is never shown as Relate\'s)', async () => {
    for (const a of [() => new Error('boom'), () => ({ rows: ownersRows(), truncated: true })] as Answer[]) {
      const r = await createTabEngine(fakeTab(a).rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
      expect([r.ranBy, r.ms, r.ui.components[0]!.kind]).toEqual(['relate_tab', null, 'notice']);
    }
  });
  it('a failed group_edges fails the whole answer (no half-Relate result)', async () => {
    const f = fakeTab((ref) => (ref.source === 'template' ? { rows: [{ id: 'c:ZZ000502', hops: 1 }] } : new RelateTabError('timeout', null, 'x')));
    const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('group', { company: 'c:ZZ000501' });
    expect([r.ranBy, r.ms, r.ui.components[0]!.kind]).toEqual(['relate_tab', null, 'notice']);
  });
  it('bad_params keeps the page\'s answer (R1 "What R2 must pass"): ranBy page, the page payload', async () => {
    const f = fakeTab(() => new RelateTabError('bad_params', null, 'x'));
    const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
    expect(r).toEqual(await page.run('owners', { company: 'c:ZZ000501', n: 8 }));
  });
  it('bad input and an unknown company are refused before anything is posted, with no time', async () => {
    const f = fakeTab(() => ({ rows: [] }));
    const e = createTabEngine(f.rt, data, { sha: SHA, page });
    const bad = await e.run('owners', { company: 'nope', n: 8 });
    const missing = await e.run('owners', { company: 'c:ZZ999999', n: 8 });
    expect(f.calls).toEqual([]);
    expect([bad.ms, missing.ms]).toEqual([null, null]);
    expect(bad.ui.components[0]).toMatchObject({ kind: 'notice', level: 'refused' });
    expect(missing.ui.components[0]).toMatchObject({ kind: 'notice', code: 'not_found' });
  });
});

describe('while Relate starts: a Run waits up to 10 s; the store must be the page\'s', () => {
  it('TAB_WAIT_MS is 10 s (RELATE-DESIGN sec 2.3 and 5.2)', () => { expect(TAB_WAIT_MS).toBe(10_000); });
  it('loading, then ready within 10 s: the Run is answered by Relate', async () => {
    vi.useFakeTimers();
    const f = fakeTab(() => ({ rows: ownersRows(), ms: 4 }), { s: 'loading', phase: 'nodes', done: 1, total: 9 });
    const giveUp = vi.fn();
    const p = createTabEngine(f.rt, data, { sha: SHA, page, onGiveUp: giveUp }).run('owners', { company: 'c:ZZ000501', n: 8 });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(f.calls).toEqual([]);
    f.set(READY);
    const r = await p;
    expect([r.ranBy, r.ms]).toEqual(['relate_tab', 4]);
    expect(giveUp).not.toHaveBeenCalled();
    expect(f.subs.size).toBe(0);
  });
  it('not ready after 10 s: the page answers with its own words, and the engine tells Explore once (the header turns to the page words)', async () => {
    vi.useFakeTimers();
    const f = fakeTab(() => ({ rows: ownersRows() }), { s: 'off' });
    const giveUp = vi.fn();
    const e = createTabEngine(f.rt, data, { sha: SHA, page, onGiveUp: giveUp });
    const p = e.run('owners', { company: 'c:ZZ000501', n: 8 });
    await vi.advanceTimersByTimeAsync(TAB_WAIT_MS);
    const r = await p;
    expect(r).toEqual(await page.run('owners', { company: 'c:ZZ000501', n: 8 }));
    expect(giveUp).toHaveBeenCalledTimes(1);
    expect(f.calls).toEqual([]);
    expect(f.rt.start).not.toHaveBeenCalled(); // Explore's auto-start is the one start (DEV-1): the engine never starts it
    expect(f.subs.size).toBe(0);
  });
  it('failed while waiting: the page answers at once, and Explore is told', async () => {
    const f = fakeTab(() => ({ rows: ownersRows() }), { s: 'loading', phase: 'wasm', done: 0, total: 1 });
    const giveUp = vi.fn();
    const p = createTabEngine(f.rt, data, { sha: SHA, page, onGiveUp: giveUp }).run('owners', { company: 'c:ZZ000501', n: 8 });
    f.set({ s: 'failed', code: 'fetch_failed' });
    expect((await p).ranBy).toBe('page');
    expect(giveUp).toHaveBeenCalledTimes(1);
  });
  it('a stale store never answers when the ready snapshot sha differs', async () => {
    for (const s of [store({ manifest_sha256: 'b'.repeat(64) })]) {
      const f = fakeTab(() => ({ rows: ownersRows() }), { s: 'ready', store: s, ms: READY.ms });
      const r = await createTabEngine(f.rt, data, { sha: SHA, page }).run('owners', { company: 'c:ZZ000501', n: 8 });
      expect(r.ranBy).toBe('page');
      expect(f.calls).toEqual([]);
    }
  });
});

// R2 W5b fix1 (guard review MUST-2): a store that gets ready WHILE a Run waits must be the page's snapshot too (whenReady's subscriber path).
describe('a store that gets ready while a Run waits is checked as well', () => {
  for (const [what, s] of [['another sha', store({ manifest_sha256: 'b'.repeat(64) })]] as const) {
    it(`loading, then ready on ${what}: the page answers, nothing is posted, Explore is told once`, async () => {
      const f = fakeTab(() => ({ rows: ownersRows() }), { s: 'loading', phase: 'nodes', done: 1, total: 9 });
      const giveUp = vi.fn();
      const p = createTabEngine(f.rt, data, { sha: SHA, page, onGiveUp: giveUp }).run('owners', { company: 'c:ZZ000501', n: 8 });
      f.set({ s: 'ready', store: s, ms: READY.ms });
      const r = await p;
      expect(r.ranBy).toBe('page');
      expect(r.ms).toBeNull();
      expect(f.calls).toEqual([]);
      expect(giveUp).toHaveBeenCalledTimes(1);
    });
  }
});

describe('search: find_company with the folded needle, then the page\'s own rank', () => {
  it('posts only { q } (the folded needle) and keeps the page order for the ids Relate returned', async () => {
    const f = fakeTab(() => ({ rows: data.nodes.filter((n) => n.label === 'Company').map((n) => ({ id: n.id })) }));
    const e = createTabEngine(f.rt, data, { sha: SHA, page });
    const hits = await e.search('  HOLDINGS ');
    expect(f.calls).toEqual([{ ref: { source: 'helper', id: 'find_company' }, params: { q: 'holdings' } }]);
    expect(hits).toEqual(await page.search('  HOLDINGS '));
  });
  it('only ids Relate returned can be hits (Relate picks the rows)', async () => {
    const one = data.nodes.find((n) => n.label === 'Company')!;
    const f = fakeTab(() => ({ rows: [{ id: one.id }] }));
    const hits = await createTabEngine(f.rt, data, { sha: SHA, page }).search(one.text.slice(0, 3));
    expect(hits.map((h) => h.id)).toEqual([one.id]);
  });
  it('an empty needle asks nothing; a needle over 120 characters uses the store projection', async () => {
    const f = fakeTab(() => ({ rows: [] }));
    const e = createTabEngine(f.rt, data, { sha: SHA, page });
    expect(await e.search('   ')).toEqual([]);
    expect(f.calls).toEqual([]);
    expect(await e.search('x'.repeat(121))).toEqual(await page.search('x'.repeat(121)));
    expect(f.calls).toEqual([{ ref: { source: 'helper', id: 'graph_nodes' }, params: {} }]);
  });
  // R2 W5b fix1 (high review SHOULD-1, RELATE-DESIGN sec 2.2): a Relate error during search gives the page's search, never an empty list
  it('a Relate error gives the page\'s search (search shows no claim)', async () => {
    for (const err of [new RelateTabError('timeout', null, 'x'), new Error('worker gone')]) {
      const f = fakeTab(() => err);
      const hits = await createTabEngine(f.rt, data, { sha: SHA, page }).search('brindle');
      expect(f.calls).toHaveLength(1);
      expect(hits.length).toBeGreaterThan(0);
      expect(hits).toEqual(await page.search('brindle'));
    }
  });
  // R2 W5b fix1 (high review SHOULD-4): search never waits for Relate and never asks a runtime that is not ready on the page's store
  it('while Relate is off, loading, restarting or failed, or on a stale store, search is the page\'s and posts nothing', async () => {
    const states: TabState[] = [
      { s: 'off' }, { s: 'loading', phase: 'wasm', done: 0, total: 1 }, { s: 'failed', code: 'unstable' },
      { s: 'ready', store: store({ manifest_sha256: 'b'.repeat(64) }), ms: READY.ms },
    ];
    for (const st of states) {
      const f = fakeTab(() => ({ rows: [] }), st);
      const hits = await createTabEngine(f.rt, data, { sha: SHA, page }).search('brindle');
      expect(f.calls, st.s).toEqual([]);
      expect(hits.length, st.s).toBeGreaterThan(0);
      expect(hits, st.s).toEqual(await page.search('brindle'));
    }
  });
  it('a dataset whose names do not fold to plain lower case reads the names in Relate', async () => {
    const odd: GraphData = { ...data, nodes: data.nodes.map((n, i) => (i === 0 && n.label === 'Company' ? { ...n, text: `Café ${n.text}` } : n)) };
    const f = fakeTab(() => ({ rows: [] }));
    const e = createTabEngine(f.rt, odd, { sha: SHA, page: createPageEngine(odd) });
    expect(await e.search('cafe')).toEqual([]);
    expect(f.calls).toEqual([{ ref: { source: 'helper', id: 'graph_nodes' }, params: {} }]);
  });
});
