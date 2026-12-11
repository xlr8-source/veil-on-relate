// GRAPH-ON-RELATE (RELATE-DESIGN sec 3.2): Relate in the tab picks WHICH ids the graph shows; the page shapes and draws them. Pure, no DOM.
// planFocus walks the tab's `nbr_hop` rows with the page's own walk (logic.ts neighbourhoodVia, the same limits as sizes.ts focusNeighbourhood),
// one query per hop. planOrder reads `all_nodes` and `all_links` once per session and runs the page's own clusterOrder on the page's chips
// restricted to what Relate returned: the islands are grouped on this page. relatePlan.equality.test.ts proves both equal the page, id for id.
// This file never starts Relate: it only runs fixed helper queries on a runtime that the caller hands in ready.
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import type { EdgeChip } from '../contracts/ui';
import type { FixedRef, RunResult } from '../core/relate/runner';
import { indexGraph, neighbourhoodVia, type GraphIndex, type HopResult } from './logic';
import { FOCUS_WALK, clusterOrder } from './sizes';

/** The three graph helpers (core/relate/exec.ts HELPER_TEXTS); `ms` is the engine's own elapsed time of that run, never a wall time. */
export type RunFixed = (id: 'nbr_hop' | 'all_links' | 'all_nodes', params: JsonObject) => Promise<{ rows: JsonObject[]; ms: number }>;

/**
 * What Relate picked for one focus: the Focus ids and the order the larger steps take prefixes of (Orbit: a time only if measured for
 * this picture, in this run, in Relate).
 * - `ms`: the sum of the engine ms (RunResult.ms) of the Relate queries that RAN DURING THIS plan() CALL and whose rows built the ids. Never a
 *   wall time, never page compute (restricting the chips, indexGraph, clusterOrder), never a time an earlier call measured.
 * - `queries`: how many such queries ran. A read served from this session's cache adds 0 ms and 0 queries.
 * - Focus: planFocus's nbr_hop runs. 1k/10k/All: planFocus's runs plus, on the call that ran them, the two whole-graph reads (`reads: 'ran'`);
 *   on a later call they come from the session's cache, add nothing, and `reads` is `'cached'`. Absent `reads`: no whole-graph read was used.
 */
export interface ViewPlan { focus: string; focusIds: string[]; order: string[]; ms: number; queries: number; reads?: 'ran' | 'cached'; by: 'relate_tab' }

/**
 * The tab runtime as a RunFixed: the helper ref (never a text), the background lane, the engine ms. A cut result (`truncated`) throws:
 * a plan is whole or it is not used, and the page draws instead.
 */
export function runFixedOn(rt: { fixed(ref: FixedRef, params: JsonObject, opts?: { lane?: 'user' | 'background' }): Promise<RunResult> }): RunFixed {
  return async (id, params) => {
    const r = await rt.fixed({ source: 'helper', id }, params, { lane: 'background' });
    if (r.truncated) throw new Error(`the ${id} rows were cut`);
    return { rows: r.rows, ms: r.ms };
  };
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * `nbr_hop` rows (a, b) as one hop: the others of each `a`, sorted by id, each once. A parallel link gives the same pair more than once
 * (86 repeated pairs on demo, R1-W3-fix1.md:77); it is one neighbour. A row that is not two id strings throws (the plan fails).
 */
export function hopFromRows(rows: readonly JsonObject[]): Map<string, string[]> {
  const sets = new Map<string, Set<string>>();
  for (const r of rows) {
    const a = r['a'];
    const b = r['b'];
    if (!str(a) || !str(b)) throw new Error('an nbr_hop row is not two ids');
    let s = sets.get(a);
    if (!s) sets.set(a, (s = new Set()));
    s.add(b);
  }
  return new Map([...sets].map(([a, s]) => [a, [...s].sort()]));
}

/** The Focus ids for `focus`: the page's Focus walk, each hop one `nbr_hop` query on the current frontier (at most 8, at most 249 ids each). */
export async function planFocus(run: RunFixed, focus: string): Promise<Pick<ViewPlan, 'focusIds' | 'ms' | 'queries'>> {
  let ms = 0;
  let queries = 0;
  const focusIds = await neighbourhoodVia(async (frontier: string[]): Promise<HopResult> => {
    const r = await run('nbr_hop', { ids: frontier });
    ms += r.ms;
    queries++;
    return hopFromRows(r.rows);
  }, focus, FOCUS_WALK);
  return { focusIds, ms, queries };
}

interface World { nodes: ReadonlySet<string>; links: ReadonlyMap<string, readonly [string, string]>; ms: number; queries: number; restricted: WeakMap<GraphIndex, { of: GraphData['nodes']; ix: GraphIndex; nodes: GraphData['nodes'] }> }
/** One session = one RunFixed (one ready runtime). A failed read is dropped, so the next plan asks again. */
const worlds = new WeakMap<RunFixed, Promise<World>>();

/** The session's whole-graph rows. `ran`: THIS call started the reads (their ms are its own); a later or concurrent caller shares them, `ran` false. */
function worldOf(run: RunFixed): Promise<{ world: World; ran: boolean }> {
  const known = worlds.get(run);
  if (known) return known.then((world) => ({ world, ran: false }));
  const p = (async (): Promise<World> => {
    const n = await run('all_nodes', {});
    const l = await run('all_links', {});
    const nodes = new Set<string>();
    for (const r of n.rows) {
      if (!str(r['id'])) throw new Error('an all_nodes row has no id');
      nodes.add(r['id']);
    }
    const links = new Map<string, readonly [string, string]>();
    for (const r of l.rows) {
      const { id, a, b } = r;
      if (!str(id) || !str(a) || !str(b)) throw new Error('an all_links row is not three ids');
      links.set(id, [a, b]);
    }
    return { nodes, links, ms: n.ms + l.ms, queries: 2, restricted: new WeakMap() };
  })();
  worlds.set(run, p);
  p.catch(() => { if (worlds.get(run) === p) worlds.delete(run); });
  return p.then((world) => ({ world, ran: true }));
}

/**
 * The order the 1k, 10k and All steps take prefixes of: the page's clusterOrder over the page's chips restricted to the nodes and links Relate
 * returned (a link is kept only when its id and both ends match the page's), headed by Relate's Focus ids. The two whole-graph reads run once
 * per session: the call that ran them reports their engine ms, 2 queries and `reads: 'ran'`; every other call (later, or waiting on the same
 * first reads) reports 0 ms, 0 queries and `reads: 'cached'` (ViewPlan: never a time an earlier call measured).
 */
export async function planOrder(run: RunFixed, ix: GraphIndex, data: GraphData, focus: string, focusIds: string[]): Promise<Pick<ViewPlan, 'order' | 'ms' | 'queries'> & { reads: 'ran' | 'cached' }> {
  const { world: w, ran } = await worldOf(run);
  let r = w.restricted.get(ix);
  if (!r || r.of !== data.nodes) {
    const nodes = data.nodes.filter((n) => w.nodes.has(n.id));
    const edges: EdgeChip[] = [];
    for (const [id, [a, b]] of w.links) {
      const e = ix.edges.get(id);
      if (e && e.src === a && e.dst === b && w.nodes.has(a) && w.nodes.has(b)) edges.push(e);
    }
    r = { of: data.nodes, ix: indexGraph({ nodes, edges }), nodes };
    w.restricted.set(ix, r);
  }
  const order = clusterOrder(r.ix, { nodes: r.nodes }, focus, focusIds);
  return ran ? { order, ms: w.ms, queries: w.queries, reads: 'ran' } : { order, ms: 0, queries: 0, reads: 'cached' };
}
