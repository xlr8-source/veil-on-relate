// R3b GRAPH (RELATE-DESIGN sec 3.2; Orbit Q4, Q5, Q13): Explore's one hook for the graph. It hands the graph view a source while
// Relate is ready in this tab (Relate picks the ids, the page draws them), the phase of Relate in this tab (graph/runLine.ts), and, where Relate
// did not start by itself (Save-Data or low memory), the starter for the graph's "Start Relate in this tab" button. The graph prints no caption
// about any of it (OWNER-963).
// Rules kept here (the R3a review NIT-2 and the R3a re-check NIT-3):
//  - ONE RunFixed (runFixedOn) per ready runtime: relatePlan.ts caches the whole-graph rows per RunFixed, so a new one per plan would read the
//    whole graph on every step. A runtime that restarts and gets ready again is a new session, with a new RunFixed.
//  - planOrder is warmed once per source, after the plans already asked (the check of the picture on screen), so a cold 1k does not pass 300 ms.
//  - No plan is cached: each plan's ms and queries are those of the queries that ran during that call (relatePlan.ts ViewPlan).
//  - The graph never starts Relate. startRelateInTab, below, is the only starter here, and only the visitor's press of the button calls it.
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { GraphData } from '../../backend/types';
import type { JsonObject } from '../../contracts/common';
import { autoStartsHere, tabRuntime, type TabRuntime, type TabState } from '../../core/relate';
import { indexGraph } from '../../graph/logic';
import { planFocus, planOrder, runFixedOn, type RunFixed, type ViewPlan } from '../../graph/relatePlan';
import type { GraphPhase } from '../../graph/runLine';
import { defaultFocus, focusNeighbourhood, type SizeStep } from '../../graph/sizes';
import type { CardRead, GraphRelate, ViewSource } from '../../graph/types';
import { readTabProjection, sameGraph, type RelateRead } from '../../graph/tabData';
import type { TabHead } from './modeHead';

export interface GraphPhaseInput {
  /** The tab row Explore already works out for the Trace header (modeHead.ts tabHead). */
  tab: TabHead;
  state: TabState;
  /** Relate did not start by itself here only because of Save-Data or memory (it could start: a module Worker and WebAssembly are there). */
  declined: boolean;
  /** Explore's auto-start runs here (core/relate autoStartsHere). */
  allowed: boolean;
}

/**
 * What Relate in this tab means for the graph line. It follows the tab row, with two additions: where auto-start was declined and Relate is
 * off, the line offers to start it; and once the visitor started it that way, a loading or restarting runtime IS starting in this tab (the
 * tab row stays on the page words until Relate is ready, since auto-start is not allowed there).
 */
export function graphPhase({ tab, state, declined, allowed }: GraphPhaseInput): GraphPhase {
  if (tab.kind === 'none') return 'off';
  if (tab.kind === 'ready') return 'ready';
  if (tab.kind === 'starting') return 'starting';
  if (state.s === 'off' && declined) return 'declined';
  if ((state.s === 'loading' || state.s === 'restarting') && !allowed) return 'starting';
  return 'failed';
}

/** The ViewSource over one RunFixed and the page data, plus `warm` (reads the whole graph once, after the plans already asked). */
export interface GraphSource extends ViewSource { warm(): Promise<void> }

/** Read a pinned company's controls on the user lane, with complete rows and Relate's engine time. */
export type CardFixed = (id: 'company_control', params: JsonObject) => Promise<{ rows: JsonObject[]; ms: number }>;

export function cardFixedOn(rt: Pick<TabRuntime, 'fixed'>): CardFixed {
  return async (id, params) => {
    const r = await rt.fixed({ source: 'helper', id }, params, { lane: 'user' });
    if (r.truncated) throw new Error(`the ${id} rows were cut`);
    return { rows: r.rows, ms: r.ms };
  };
}

/** Share one complete read per company for this source. A failed read can be retried. */
function cardSource(read: CardFixed, isCompany: (id: string) => boolean): Pick<ViewSource, 'card'> {
  const reads = new Map<string, Promise<CardRead | null>>();
  return {
    card(id) {
      if (!isCompany(id)) return Promise.resolve(null);
      let pending = reads.get(id);
      if (!pending) {
        pending = read('company_control', { id }).then((r) => r.rows.length === 0 ? null : {
          controllers: r.rows.filter((row) => typeof row['link'] === 'string').length,
          ms: r.ms,
        }, () => { reads.delete(id); return null; });
        reads.set(id, pending);
      }
      return pending;
    },
  };
}

export function createGraphSource(run: RunFixed, data: GraphData, read?: CardFixed): GraphSource {
  const ix = indexGraph(data);
  const asked = new Set<Promise<unknown>>();
  return {
    ...(read ? cardSource(read, (id) => ix.nodes.get(id)?.label === 'Company') : {}),
    plan(focus: string, step: SizeStep): Promise<ViewPlan | null> {
      if (!ix.nodes.has(focus)) return Promise.resolve(null);
      const p = (async (): Promise<ViewPlan> => {
        const f = await planFocus(run, focus);
        if (step === 'focus') return { by: 'relate_tab', focus, focusIds: f.focusIds, order: [], ms: f.ms, queries: f.queries };
        const o = await planOrder(run, ix, data, focus, f.focusIds);
        return { by: 'relate_tab', focus, focusIds: f.focusIds, order: o.order, ms: f.ms + o.ms, queries: f.queries + o.queries, reads: o.reads };
      })();
      asked.add(p);
      const done = () => { asked.delete(p); };
      p.then(done, done);
      return p;
    },
    async warm(): Promise<void> {
      // let the plans already asked go first (the view's check of the picture on screen, asked as the source is set): their nbr_hop queries
      // must not queue behind the whole-graph reads, or that check could pass its 300 ms
      await new Promise((r) => setTimeout(r, 0));
      await Promise.allSettled([...asked]);
      const f = defaultFocus(ix, data);
      if (f === null) return;
      // the order is dropped: only the session's whole-graph rows and the restricted index stay (relatePlan.ts worldOf). A failed read is not kept.
      await planOrder(run, ix, data, f, focusNeighbourhood(ix, f)).then(() => undefined, () => undefined);
    },
  };
}

/** The Start button's starter (Orbit Q13): the visitor asked for Relate in this tab. Lives outside src/graph (check-bundle rule 5). */
export function startRelateInTab(rt: Pick<TabRuntime, 'start'>): void {
  rt.start();
}

export interface GraphSourceDeps {
  runtime(): Pick<TabRuntime, 'fixed' | 'start'>;
  /** Auto-start did not run here only because of Save-Data or memory (the browser could run Relate). */
  declined(route: string): boolean;
  allowed(route: string): boolean;
}

const DEPS: GraphSourceDeps = {
  runtime: () => tabRuntime('demo'),
  allowed: (route) => autoStartsHere(route),
  // the same check with Save-Data off and the memory unsaid: true when only those two kept Relate from starting by itself
  declined: (route) => !autoStartsHere(route) && autoStartsHere(route, { saveData: false, deviceMemory: null }),
};

export function phaseForGraph(tab: TabHead, state: TabState, route: string, deps: GraphSourceDeps = DEPS): GraphPhase {
  return graphPhase({ tab, state, declined: deps.declined(route), allowed: deps.allowed(route) });
}

/** Explore's one hook for the graph: pass its result to GraphPanel as `relate`. */
export function useGraphSource(phase: GraphPhase, data: GraphData | null, deps: GraphSourceDeps = DEPS): GraphRelate {
  const rt = deps.runtime();
  const ready = phase === 'ready';
  // one RunFixed per ready runtime: kept while Relate stays ready, new once it is ready again after a restart or a failure
  const run = useMemo(() => (ready ? runFixedOn(rt) : null), [rt, ready]);
  const source = useMemo(() => (run && data ? createGraphSource(run, data, cardFixedOn(rt)) : null), [run, data, rt]);
  useEffect(() => { if (source) void source.warm(); }, [source]);
  const onStart = useMemo(() => (phase === 'declined' ? () => startRelateInTab(rt) : null), [phase, rt]);
  return useMemo(() => ({ source, phase, onStart }), [source, phase, onStart]);
}

/**
 * The picture on the stage. INSIGHTS-STORE (owner #792): the first picture is the page's own graph, drawn at once; it no longer waits for the tab to start and read its graph (that wait
 * was the whole of the visible delay: the worker starts after the first paint and is off the main thread). When Relate's rows hold the same nodes and links the picture stays the very same
 * object, so the view is not rebuilt and nothing moves; rows that differ replace it. `reading` is true while the tab is ready and its rows have not landed: the run line stays on "starting".
 */
export interface ExploreGraph {
  graph: GraphData | null;
  failed: boolean;
  reading: boolean;
  /** R1 S1: Relate's reads behind the picture (graph_nodes, graph_links), once its rows landed for this store; null before and on failure. */
  reads: RelateRead[] | null;
  /** Relate's rows replaced the snapshot (they differ from it); false while the snapshot object stays on screen. */
  swapped: boolean;
}

export function useExploreGraph(fallback: GraphData | null, phase: GraphPhase, state: TabState): ExploreGraph {
  const store = phase === 'ready' && state.s === 'ready' ? state.store : null;
  const [read, setRead] = useState<{ store: NonNullable<typeof store>; fallback: GraphData; data: GraphData | null; reads: RelateRead[] | null } | null>(null);
  useEffect(() => {
    if (!store || !fallback) return;
    let live = true;
    void readTabProjection(tabRuntime('demo'), store).then(
      ({ reads, ...graph }) => {
        if (!live) return;
        // R1 S1: every field on screen is Relate's (a Person's nationality and residence included: the tab store holds both); only the
        // coordinates stay the snapshot's.
        setRead({ store, fallback, data: sameGraph(fallback, graph) ? fallback : { ...graph, layout: fallback.layout }, reads });
      },
      () => { if (live) setRead({ store, fallback, data: null, reads: null }); },
    );
    return () => { live = false; };
  }, [store, fallback]);
  const matched = store && read?.store === store && read.fallback === fallback ? read : null;
  return {
    graph: matched?.data ?? fallback,
    failed: !!matched && !matched.data,
    reading: !!store && !matched,
    reads: matched?.data ? matched.reads : null,
    swapped: !!matched?.data && matched.data !== fallback,
  };
}
