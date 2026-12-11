// R3a (RELATE-DESIGN sec 3.2): relatePlan on a made-up graph with a fake RunFixed that answers the three helpers as Relate would (nbr_hop
// both ways, one row per link, so a parallel link gives a repeated pair). The real engine on the demo pack is relatePlan.equality.test.ts.
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { indexGraph, neighbourhood, neighbourhoodVia, type HopResult } from './logic';
import { hopFromRows, planFocus, planOrder, runFixedOn, type RunFixed } from './relatePlan';
import { FOCUS_WALK, clusterOrder, focusNeighbourhood } from './sizes';
import { makeSyntheticGraph } from './testing/synthetic';
import { demoGraph } from '../relate/tabEngine.testutil';

const node = (id: string): NodeChip => ({ id, label: id.startsWith('p:') ? 'Person' : 'Company', text: id, sub: null, badge: null });
const link = (id: string, src: string, dst: string, type: EdgeChip['type'] = 'CONTROLS'): EdgeChip => ({ id, type, src, dst, lo: 2501, hi: 5000, text: null });

/** A small world with parallel links (two CONTROLS and an OFFICER_OF between the same pair), a self link, two islands and a lone node. */
function parallelWorld(): GraphData {
  const ids = ['c:A', 'c:B', 'c:C', 'c:D', 'c:E', 'p:F', 'p:G', 'c:H', 'c:I', 'c:J', 'c:K'];
  const edges = [
    link('r1', 'p:F', 'c:A'), link('r2', 'p:F', 'c:A'), link('r3', 'p:F', 'c:A', 'OFFICER_OF'), // three links, one pair
    link('r4', 'c:B', 'c:A'), link('r5', 'c:B', 'c:A'),
    link('r6', 'c:C', 'c:B'), link('r7', 'p:G', 'c:C'), link('r8', 'c:D', 'c:C'), link('r9', 'c:E', 'c:D'),
    link('r10', 'c:C', 'c:C'), // a self link
    link('r11', 'c:H', 'c:I'), link('r12', 'c:H', 'c:I'), link('r13', 'c:I', 'c:J'),
  ];
  return { nodes: ids.map(node), edges, layout: {} };
}

/** A fake Relate over a page graph: nbr_hop returns one (a, b) row per link touching a frontier id, both ways, as the real text does. */
function fakeRelate(data: GraphData, ms = 2) {
  const calls: { id: string; params: JsonObject }[] = [];
  const run: RunFixed = async (id, params) => {
    calls.push({ id, params });
    if (id === 'nbr_hop') {
      const ids = new Set(params['ids'] as string[]);
      const rows: JsonObject[] = [];
      for (const e of data.edges) {
        if (ids.has(e.src)) rows.push({ a: e.src, b: e.dst });
        if (ids.has(e.dst)) rows.push({ a: e.dst, b: e.src });
      }
      return { rows: rows.reverse(), ms }; // an engine owes no order
    }
    if (id === 'all_nodes') return { rows: data.nodes.map((n) => ({ id: n.id })).reverse(), ms };
    return { rows: data.edges.map((e) => ({ id: e.id, a: e.src, b: e.dst })), ms };
  };
  return { run, calls };
}

describe('nbr_hop rows to one hop: parallel links give repeated pairs, deduped (R1-W3-fix1.md:77)', () => {
  it('a pair seen three times is one neighbour; each list is sorted by id', () => {
    const rows = [{ a: 'c:A', b: 'p:F' }, { a: 'c:A', b: 'p:F' }, { a: 'c:A', b: 'c:B' }, { a: 'c:A', b: 'p:F' }, { a: 'c:B', b: 'c:A' }, { a: 'c:A', b: 'c:B' }];
    const hop = hopFromRows(rows);
    expect(hop.get('c:A')).toEqual(['c:B', 'p:F']);
    expect(hop.get('c:B')).toEqual(['c:A']);
  });

  it('a row that is not two id strings is refused (the plan fails, the page draws)', () => {
    expect(() => hopFromRows([{ a: 'c:A', b: 7 }])).toThrow();
    expect(() => hopFromRows([{ a: null, b: 'c:A' }])).toThrow();
  });
});

describe('one walk for the page and for Relate (neighbourhoodVia)', () => {
  it('the page neighbourhood and focusNeighbourhood are the walk with a sync fetch; the same walk with an async fetch gives the same ids', async () => {
    const data = makeSyntheticGraph(2000, 3);
    const ix = indexGraph(data);
    const hop = (frontier: string[]): HopResult => new Map(frontier.map((n) => [n, (ix.incident.get(n) ?? []).map((e) => (e.src === n ? e.dst : e.src))]));
    for (const id of [...ix.nodes.keys()].filter((_, i) => i % 97 === 0)) {
      const sync = neighbourhoodVia(hop, id, FOCUS_WALK);
      expect(sync).toEqual(focusNeighbourhood(ix, id));
      expect(await neighbourhoodVia(async (f: string[]) => hop(f), id, FOCUS_WALK)).toEqual(sync);
      expect(neighbourhoodVia(hop, id, { hops: 2, cap: 40 })).toEqual(neighbourhood(ix, id, 2, 40));
    }
  });
});

describe('the one-walk refactor changes nothing on the page (reference: the walk as it was before the refactor)', () => {
  type Ix = ReturnType<typeof indexGraph>;
  /** logic.ts neighbourhood as it was before R3a, copied as the reference. */
  function oldNeighbourhood(index: Ix, id: string, hops: number, cap: number): string[] {
    if (!index.nodes.has(id) || cap < 1) return [];
    const seen = new Set<string>([id]);
    const out: string[] = [id];
    let frontier = [id];
    for (let depth = 0; depth < hops && out.length < cap; depth++) {
      const next: string[] = [];
      for (const n of frontier) {
        const others = (index.incident.get(n) ?? []).map((e) => (e.src === n ? e.dst : e.src)).sort();
        for (const o of others) {
          if (seen.has(o) || !index.nodes.has(o)) continue;
          seen.add(o);
          out.push(o);
          next.push(o);
          if (out.length >= cap) return out;
        }
      }
      frontier = next;
    }
    return out;
  }
  /** sizes.ts focusNeighbourhood as it was before R3a. */
  function oldFocus(ix: Ix, focus: string): string[] {
    let hops = 1;
    let ids = oldNeighbourhood(ix, focus, hops, 250);
    while (ids.length < 30 && hops < 8) {
      hops++;
      const wider = oldNeighbourhood(ix, focus, hops, 250);
      if (wider.length === ids.length) break;
      ids = wider;
    }
    return ids;
  }

  it('focusNeighbourhood and neighbourhood equal the old walk on every node of a synthetic world, the parallel world and a hub', () => {
    const leaves = Array.from({ length: 300 }, (_, i) => `p:H${String(i).padStart(3, '0')}`);
    const hub: GraphData = { nodes: [node('c:HUB'), ...leaves.map(node)], edges: leaves.map((id, i) => link(`h${i}`, id, 'c:HUB')), layout: {} };
    for (const data of [makeSyntheticGraph(3000, 5), makeSyntheticGraph(1200, 11), parallelWorld(), hub]) {
      const ix = indexGraph(data);
      for (const n of data.nodes) {
        expect(focusNeighbourhood(ix, n.id), n.id).toEqual(oldFocus(ix, n.id));
        expect(neighbourhood(ix, n.id, 3, 60)).toEqual(oldNeighbourhood(ix, n.id, 3, 60));
      }
      expect(focusNeighbourhood(ix, 'c:NOPE')).toEqual([]);
    }
  });

  it('the same on every node of the demo graph', () => {
    const data = demoGraph();
    const ix = indexGraph(data);
    for (const n of data.nodes) expect(focusNeighbourhood(ix, n.id), n.id).toEqual(oldFocus(ix, n.id));
  });
});

describe('planFocus: the same ids as focusNeighbourhood, one nbr_hop per hop', () => {
  it('on a world with parallel links and a self link, every node: equal id for id, in order, no repeats', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run } = fakeRelate(data);
    for (const n of data.nodes) {
      const got = await planFocus(run, n.id);
      expect(got.focusIds, n.id).toEqual(focusNeighbourhood(ix, n.id));
      expect(new Set(got.focusIds).size).toBe(got.focusIds.length);
    }
  });

  it('counts its queries and adds up their engine ms; never more than 8 hops, never more than 300 ids in one query', async () => {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const { run, calls } = fakeRelate(data, 3);
    for (const id of [...ix.nodes.keys()].filter((_, i) => i % 211 === 0)) {
      calls.length = 0;
      const got = await planFocus(run, id);
      expect(got.focusIds).toEqual(focusNeighbourhood(ix, id));
      expect(got.queries).toBe(calls.length);
      expect(got.ms).toBe(3 * calls.length);
      expect(calls.length).toBeLessThanOrEqual(8);
      for (const c of calls) {
        expect(c.id).toBe('nbr_hop');
        expect(Object.keys(c.params)).toEqual(['ids']);
        expect((c.params['ids'] as string[]).length).toBeLessThanOrEqual(300);
      }
    }
  });

  it('a chain longer than 8 hops with fewer than 30 nodes stops at 8 queries (the page widens to 8 hops at most)', async () => {
    const ids = Array.from({ length: 12 }, (_, i) => `c:L${String(i).padStart(2, '0')}`);
    const data: GraphData = { nodes: ids.map(node), edges: ids.slice(1).map((id, i) => link(`l${i}`, id, ids[i]!)), layout: {} };
    const { run, calls } = fakeRelate(data);
    const got = await planFocus(run, ids[0]!);
    expect(got.focusIds).toEqual(focusNeighbourhood(indexGraph(data), ids[0]!));
    expect(got.focusIds).toHaveLength(9);
    expect(calls).toHaveLength(8);
  });

  it('the cap: a hub with 300 links stops at 250 ids mid-hop, as the page does (no demo company reaches it: the biggest Focus is 162)', async () => {
    const leaves = Array.from({ length: 300 }, (_, i) => `p:H${String(299 - i).padStart(3, '0')}`);
    const data: GraphData = { nodes: [node('c:HUB'), ...leaves.map(node)], edges: leaves.map((id, i) => link(`h${i}`, id, 'c:HUB')), layout: {} };
    const ix = indexGraph(data);
    const { run, calls } = fakeRelate(data);
    const got = await planFocus(run, 'c:HUB');
    expect(got.focusIds).toEqual(focusNeighbourhood(ix, 'c:HUB'));
    expect(got.focusIds).toHaveLength(250);
    expect(got.focusIds.slice(1, 3)).toEqual(['p:H000', 'p:H001']); // others sorted by id
    expect(calls).toHaveLength(1);
    // capped in the second hop: from a leaf, hop 1 is the hub, hop 2 its other leaves up to the cap
    const fromLeaf = await planFocus(run, 'p:H150');
    expect(fromLeaf.focusIds).toEqual(focusNeighbourhood(ix, 'p:H150'));
    expect(fromLeaf.focusIds).toHaveLength(250);
  });

  it('a failed query fails the plan (no part plan)', async () => {
    const run: RunFixed = async () => { throw new Error('busy'); };
    await expect(planFocus(run, 'c:A')).rejects.toThrow('busy');
  });
});

describe('planOrder: all_nodes and all_links once per session, then the page clusterOrder on what Relate returned', () => {
  it('equals clusterOrder for every node of the world with parallel links, and the two whole-graph queries run once', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run, calls } = fakeRelate(data, 5);
    let first = true;
    for (const n of data.nodes) {
      const { focusIds } = await planFocus(run, n.id);
      const got = await planOrder(run, ix, data, n.id, focusIds);
      expect(got.order, n.id).toEqual(clusterOrder(ix, data, n.id));
      // the two reads are this call's only on the call that ran them; later calls ran no query (Orbit)
      expect(got).toMatchObject(first ? { queries: 2, ms: 10, reads: 'ran' } : { queries: 0, ms: 0, reads: 'cached' });
      first = false;
    }
    expect(calls.filter((c) => c.id === 'all_nodes')).toHaveLength(1);
    expect(calls.filter((c) => c.id === 'all_links')).toHaveLength(1);
    for (const c of calls.filter((x) => x.id !== 'nbr_hop')) expect(c.params).toEqual({});
  });

  it('a warm call reports only the queries that ran in THIS call: 0 ms, 0 queries, reads cached; never the first call\'s 150 ms (Orbit)', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run: full } = fakeRelate(data);
    const run: RunFixed = async (id, params) => ({ ...(await full(id, params)), ms: id === 'all_nodes' ? 100 : id === 'all_links' ? 50 : 3 });
    const cold = await planOrder(run, ix, data, 'c:A', focusNeighbourhood(ix, 'c:A'));
    expect(cold).toMatchObject({ ms: 150, queries: 2, reads: 'ran' });
    for (const f of ['c:A', 'c:H', 'p:F']) {
      const warm = await planOrder(run, ix, data, f, focusNeighbourhood(ix, f));
      expect(warm).toMatchObject({ ms: 0, queries: 0, reads: 'cached' });
      expect(warm.order).toEqual(clusterOrder(ix, data, f));
    }
  });

  it('two first callers share one read: only the caller that started it gets its ms; the other reports 0, 0, cached', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run: full, calls } = fakeRelate(data, 7);
    const run: RunFixed = async (id, params) => { await new Promise((r) => setTimeout(r, 5)); return full(id, params); };
    const [a, b] = await Promise.all([planOrder(run, ix, data, 'c:A', ['c:A']), planOrder(run, ix, data, 'c:H', ['c:H'])]);
    expect(a).toMatchObject({ ms: 14, queries: 2, reads: 'ran' });
    expect(b).toMatchObject({ ms: 0, queries: 0, reads: 'cached' });
    expect(calls.filter((c) => c.id === 'all_nodes')).toHaveLength(1);
  });

  it('the islands come from Relate rows: a node or link Relate did not return is not in the order', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run: full } = fakeRelate(data);
    const run: RunFixed = async (id, params) => {
      const r = await full(id, params);
      if (id === 'all_nodes') return { ...r, rows: r.rows.filter((x) => x['id'] !== 'c:K') };
      if (id === 'all_links') return { ...r, rows: r.rows.filter((x) => x['id'] !== 'r13') };
      return r;
    };
    const got = await planOrder(run, ix, data, 'c:A', focusNeighbourhood(ix, 'c:A'));
    expect(got.order).not.toContain('c:K');
    // without r13, c:J is its own island, after the H-I island
    expect(got.order.slice(-3)).toEqual(['c:H', 'c:I', 'c:J']);
    const page = clusterOrder(ix, data, 'c:A');
    expect(page.slice(-4)).toEqual(['c:I', 'c:H', 'c:J', 'c:K']); // with r13, c:I has the most links and leads its island
  });

  it('a link whose ends differ from the page chip is not used', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run: full } = fakeRelate(data);
    const run: RunFixed = async (id, params) => {
      const r = await full(id, params);
      return id === 'all_links' ? { ...r, rows: r.rows.map((x) => (x['id'] === 'r13' ? { ...x, b: 'c:K' } : x)) } : r;
    };
    const got = await planOrder(run, ix, data, 'c:A', focusNeighbourhood(ix, 'c:A'));
    expect(got.order.slice(-4)).toEqual(['c:H', 'c:I', 'c:J', 'c:K']);
  });

  it('the head of the order is the focus ids it was given (Relate\'s), not a page walk', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run } = fakeRelate(data);
    const got = await planOrder(run, ix, data, 'c:A', ['c:A', 'c:E']);
    expect(got.order.slice(0, 2)).toEqual(['c:A', 'c:E']);
  });

  it('a failed whole-graph query is not cached: the next call asks again', async () => {
    const data = parallelWorld();
    const ix = indexGraph(data);
    const { run: full } = fakeRelate(data);
    let fail = true;
    let asked = 0;
    const run: RunFixed = async (id, params) => {
      if (id === 'all_nodes') { asked++; if (fail) throw new Error('timeout'); }
      return full(id, params);
    };
    await expect(planOrder(run, ix, data, 'c:A', ['c:A'])).rejects.toThrow('timeout');
    fail = false;
    const got = await planOrder(run, ix, data, 'c:A', focusNeighbourhood(ix, 'c:A'));
    expect(got.order).toEqual(clusterOrder(ix, data, 'c:A'));
    expect(got).toMatchObject({ queries: 2, reads: 'ran' }); // the call that read again owns those reads
    expect(asked).toBe(2);
  });
});

describe('runFixedOn: the tab runtime as a RunFixed', () => {
  const result = (truncated: boolean) => ({ columns: ['id'], rows: [{ id: 'c:A' }], truncated, ms: 4, wall_ms: 9, where: 'tab' as const, relate: '1.0.1', dataset: 'demo' as const, mode: 'rw_memory' as const, text: '', params: {} });

  it('asks the helper ref on the background lane and returns the rows and the engine ms (never the wall time)', async () => {
    const seen: unknown[] = [];
    const run = runFixedOn({ fixed: async (ref, params, opts) => { seen.push([ref, params, opts]); return result(false); } });
    expect(await run('all_nodes', {})).toEqual({ rows: [{ id: 'c:A' }], ms: 4 });
    expect(seen).toEqual([[{ source: 'helper', id: 'all_nodes' }, {}, { lane: 'background' }]]);
  });

  it('a cut result (truncated) is a failure, never a part answer', async () => {
    const run = runFixedOn({ fixed: async () => result(true) });
    await expect(run('all_links', {})).rejects.toThrow();
  });
});
