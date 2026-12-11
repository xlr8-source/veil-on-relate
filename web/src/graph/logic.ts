// Graph logic: pure functions over GraphData. No DOM, no WebGL, no randomness: the same data always gives the same answer.
// Chains follow CONTROLS edges only (officers never count, DN 17.1.3). A person id is per company, but nothing here assumes a
// person has one company: indexes are keyed by node id and hold lists.
import type { EdgeChip } from '../contracts/ui';
import type { GraphData, GraphEdgeChip } from '../backend/types';
import { meetsPsc, type FiledBand } from '../genui/psc';
import { MAJORITY_MIN_BP } from './bands.mjs';

export type Range = { lo: number | null; hi: number | null };

/** Significant control on a range alone: the one rule (genui/psc.ts meetsPsc) with no words. This file holds no threshold of its own. */
export const isSignificantControl = (r: Range): boolean => meetsPsc({ lo: r.lo, hi: r.hi, text: null });
/** A majority hop: the holder certainly has more than 50 percent. */
export const isMajorityHop = (r: Range): boolean => r.lo !== null && r.lo >= MAJORITY_MIN_BP;

export interface GraphIndex {
  nodes: Map<string, GraphData['nodes'][number]>;
  edges: Map<string, GraphEdgeChip>;
  /** CONTROLS edges into a company, sorted by edge id. */
  inControls: Map<string, EdgeChip[]>;
  /** CONTROLS edges out of a node, sorted by edge id. */
  outControls: Map<string, EdgeChip[]>;
  /** Every edge touching a node (any type), sorted by edge id. */
  incident: Map<string, EdgeChip[]>;
}

const byId = (a: EdgeChip, b: EdgeChip) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const push = (m: Map<string, EdgeChip[]>, k: string, e: EdgeChip) => {
  const l = m.get(k);
  if (l) l.push(e);
  else m.set(k, [e]);
};

export function indexGraph(data: Pick<GraphData, 'nodes' | 'edges'>): GraphIndex {
  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  const edges = new Map<string, GraphEdgeChip>();
  const inControls = new Map<string, EdgeChip[]>();
  const outControls = new Map<string, EdgeChip[]>();
  const incident = new Map<string, EdgeChip[]>();
  for (const e of data.edges) {
    edges.set(e.id, e);
    push(incident, e.src, e);
    push(incident, e.dst, e);
    if (e.type === 'CONTROLS') {
      push(inControls, e.dst, e);
      push(outControls, e.src, e);
    }
  }
  for (const m of [inControls, outControls, incident]) for (const l of m.values()) l.sort(byId);
  return { nodes, edges, inControls, outControls, incident };
}

/**
 * Effective control along one chain, top first. Majority passes, minority multiplies (DN 17.1.3): a holder with a certain
 * majority passes everything on; a holder with a possible majority passes the upper bound on. Integer maths only.
 */
export function chainEffective(chain: readonly Range[]): [number, number] {
  let lo = 10000;
  let hi = 10000;
  for (const hop of chain) {
    const passLo = lo >= MAJORITY_MIN_BP ? 10000 : lo;
    const passHi = hi >= MAJORITY_MIN_BP ? 10000 : hi;
    lo = Math.floor((passLo * (hop.lo ?? 0)) / 10000);
    hi = Math.floor((passHi * (hop.hi ?? 0) + 9999) / 10000);
  }
  return [Math.min(lo, 10000), Math.min(hi, 10000)];
}

export interface Chain {
  /** The owner at the top of the chain. */
  top: string;
  /** Top first, the traced company last. */
  nodes: string[];
  /** Same direction: edges[i] joins nodes[i] to nodes[i + 1]. */
  edges: string[];
  layers: number;
  /** Effective control of the top owner over the company, in basis points. */
  eff: [number, number];
  /** The smallest lo on the path (its weakest link). */
  weakest: number;
  /** True when the chain stopped at the depth limit and has owners further up. */
  cut: boolean;
}

export interface TraceOptions {
  maxDepth?: number;
  maxPaths?: number;
}

/**
 * Every owner above `companyId` with the best chain to it: the largest weakest link first, then the fewest layers, then the
 * smallest edge ids (DN 17.1.3). A back edge (a loop) is dropped. Sorted by effective control, then top id.
 */
export function traceChains(index: GraphIndex, companyId: string, opts: TraceOptions = {}): Chain[] {
  const maxDepth = opts.maxDepth ?? 8;
  const maxPaths = opts.maxPaths ?? 20000;
  if (!index.nodes.has(companyId)) return [];
  const best = new Map<string, Chain>();
  const stack: string[] = [companyId]; // company first while walking up
  const edgeStack: EdgeChip[] = [];
  let paths = 0;

  const emit = (top: string, cut: boolean) => {
    paths++;
    const edgesTopFirst = [...edgeStack].reverse();
    const nodesTopFirst = [...stack].reverse();
    const weakest = edgesTopFirst.reduce((m, e) => Math.min(m, e.lo ?? 0), 10000);
    const cand: Chain = {
      top, nodes: nodesTopFirst, edges: edgesTopFirst.map((e) => e.id), layers: edgesTopFirst.length,
      eff: chainEffective(edgesTopFirst), weakest, cut,
    };
    const cur = best.get(top);
    if (!cur || better(cand, cur)) best.set(top, cand);
  };

  const walk = (node: string): void => {
    if (paths >= maxPaths) return;
    const ins = (index.inControls.get(node) ?? []).filter((e) => !stack.includes(e.src));
    if (ins.length === 0) {
      if (stack.length > 1) emit(node, false);
      return;
    }
    if (edgeStack.length >= maxDepth) {
      emit(node, true);
      return;
    }
    for (const e of ins) {
      stack.push(e.src);
      edgeStack.push(e);
      walk(e.src);
      edgeStack.pop();
      stack.pop();
    }
  };
  walk(companyId);
  return [...best.values()].sort((a, b) => b.eff[0] - a.eff[0] || b.eff[1] - a.eff[1] || (a.top < b.top ? -1 : a.top > b.top ? 1 : 0));
}

function better(a: Chain, b: Chain): boolean {
  if (a.weakest !== b.weakest) return a.weakest > b.weakest;
  if (a.layers !== b.layers) return a.layers < b.layers;
  return a.edges.join(',') < b.edges.join(',');
}

export interface Ubo { id: string; chain: Chain; eff: [number, number]; certain: boolean }

/**
 * The band the ONE beneficial-owner rule reads for a chain (genui/psc.ts, Orbit PAGES-ARCH Q2): a single link is judged on its own filed
 * band and words (a text band such as significant influence counts); a longer chain on its effective range. Each chain is judged on its own:
 * stakes held through separate routes are not added up.
 */
export function ruleBand(index: Pick<GraphIndex, 'edges'>, chain: Pick<Chain, 'layers' | 'edges' | 'eff'>): FiledBand {
  const only = chain.layers === 1 ? index.edges.get(chain.edges[0]!) : undefined;
  if (only) return { lo: only.lo, hi: only.hi, text: only.text };
  return { lo: chain.eff[0], hi: chain.eff[1], text: null };
}

/** True when the top owner of this chain is a beneficial owner by the one rule. The caller checks the top is a ranked person. */
export const chainMeetsRule = (index: Pick<GraphIndex, 'edges'>, chain: Pick<Chain, 'layers' | 'edges' | 'eff'>): boolean => meetsPsc(ruleBand(index, chain));

/**
 * The persons who are beneficial owners of a company by the one rule (genui/psc.ts), directly or through companies: the top owner is a
 * person and its chain meets the rule. `certain` is true when even the lower bound of the effective range meets it.
 */
export function ubos(index: GraphIndex, companyId: string, opts: TraceOptions = {}): Ubo[] {
  return traceChains(index, companyId, opts)
    .filter((c) => index.nodes.get(c.top)?.label === 'Person' && chainMeetsRule(index, c))
    .map((c) => ({ id: c.top, chain: c, eff: c.eff, certain: meetsPsc({ lo: c.eff[0], hi: c.eff[1], text: null }) }));
}

/** The neighbours of each frontier node, in any order; a list may repeat an id (a parallel link) and the walk sorts and skips repeats. */
export type HopResult = ReadonlyMap<string, readonly string[]>;
/** How far a walk goes: `hops` at most, never past `cap` nodes, and (when `min` is set) no further hop once it holds `min` nodes. */
export interface WalkLimits { hops: number; cap: number; min?: number }

/**
 * THE breadth-first walk, written once (RELATE-DESIGN sec 3.2): the page walks its own index with it, and the graph's Relate plan walks the
 * tab's `nbr_hop` rows with it, so both use one tie-break: the frontier in order, each node's others sorted by id, nearest first, stop at
 * the cap mid-hop. It yields each frontier and is handed that hop's neighbours back.
 */
function* walk(id: string, lim: WalkLimits): Generator<string[], string[], HopResult> {
  const seen = new Set<string>([id]);
  const out: string[] = [id];
  let frontier = [id];
  for (let depth = 0; depth < lim.hops && out.length < lim.cap; depth++) {
    if (depth > 0 && out.length >= (lim.min ?? Number.POSITIVE_INFINITY)) break;
    const hop = yield frontier;
    const next: string[] = [];
    for (const n of frontier) {
      for (const o of [...(hop.get(n) ?? [])].sort()) {
        if (seen.has(o)) continue;
        seen.add(o);
        out.push(o);
        next.push(o);
        if (out.length >= lim.cap) return out;
      }
    }
    if (next.length === 0) break;
    frontier = next;
  }
  return out;
}

const thenable = <T>(x: T | Promise<T>): x is Promise<T> => typeof (x as { then?: unknown } | null)?.then === 'function';

/** The walk over any hop fetch: a sync fetch gives the ids at once (the page), an async one a promise of the same ids (Relate in the tab). */
export function neighbourhoodVia(fetchHop: (frontier: string[]) => HopResult, id: string, lim: WalkLimits): string[];
export function neighbourhoodVia(fetchHop: (frontier: string[]) => Promise<HopResult>, id: string, lim: WalkLimits): Promise<string[]>;
export function neighbourhoodVia(fetchHop: (frontier: string[]) => HopResult | Promise<HopResult>, id: string, lim: WalkLimits): string[] | Promise<string[]> {
  const it = walk(id, lim);
  const drive = (r: IteratorResult<string[], string[]>): string[] | Promise<string[]> => {
    while (!r.done) {
      const got = fetchHop(r.value);
      if (thenable(got)) return got.then((hop) => drive(it.next(hop)));
      r = it.next(got);
    }
    return r.value;
  };
  return drive(it.next());
}

/** One hop on the page's own index: every link of each frontier node, any type, to a node the index holds. */
export const pageHop = (index: GraphIndex) => (frontier: string[]): HopResult =>
  new Map(frontier.map((n) => [n, (index.incident.get(n) ?? []).map((e) => (e.src === n ? e.dst : e.src)).filter((o) => index.nodes.has(o))]));

/** Breadth first from `id` over any edge, nearest first, ties by node id; stops at `hops` and at `cap` nodes. */
export function neighbourhood(index: GraphIndex, id: string, hops: number, cap: number): string[] {
  if (!index.nodes.has(id) || cap < 1) return [];
  return neighbourhoodVia(pageHop(index), id, { hops, cap });
}
