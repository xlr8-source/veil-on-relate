// The size control: how much of the loaded graph to show. Focus is the neighbourhood of the question or company; 1k, 10k and
// All take the first N nodes of one fixed order (the focus neighbourhood first, then cluster by cluster), so every step holds
// the one below it and growing never moves or drops a node. Pure and deterministic.
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip, Sync } from '../contracts/ui';
import { neighbourhoodVia, pageHop, traceChains, type GraphIndex, type WalkLimits } from './logic';

export const SIZE_STEPS = ['focus', '1k', '10k', 'all'] as const;
export type SizeStep = (typeof SIZE_STEPS)[number];
/**
 * The most nodes the whole-set step (the '1k' step, where Explore opens) draws. Owner #990 and #991 asked for the whole loaded file; 1,000 is the largest
 * step that held when every step from 1k to the whole file was measured on the full worlds (then both sample files held thousands of nodes;
 * since OWNER-998 both are cut subsets, 800 and 1,000 nodes, so Explore draws every node of both and the button reads Full), see
 * .factory/reports/OWNER-990.md: past the live simulation's 1,200 nodes (sigmaRenderer.ts LIVE_MAX) a dragged hub no longer carries its neighbours
 * (the hubFeel and hubSpread guards fail from 2k) and an uploaded file, which has no precomputed layout, is drawn as a random disc.
 * The step keeps its id '1k' (saved cases and addresses carry it); `stepLabel` says what it shows.
 */
export const WHOLE_CAP = 1000;
export const STEP_TARGET: Record<SizeStep, number> = { focus: 300, '1k': WHOLE_CAP, '10k': 10000, all: Number.POSITIVE_INFINITY };
export const STEP_LABEL: Record<SizeStep, string> = { focus: 'Focus', '1k': `${WHOLE_CAP / 1000}k`, '10k': '10k', all: 'All' };

/**
 * The words on a size button. The whole-set step says 'Full' when the loaded file fits under its cap (the picture then holds every node) and the cap's
 * number when it does not; before anything is loaded it claims nothing and says the number. The other steps say their own name.
 */
export const stepLabel = (step: SizeStep, loadedNodes: number): string =>
  step === '1k' && loadedNodes > 0 && loadedNodes <= WHOLE_CAP ? 'Full' : STEP_LABEL[step];

const FOCUS_CAP = 250;
const FOCUS_MIN = 30;
/** How far the Owners question looks up (contracts/relate_templates.json, owners: 8 layers by default and at most). The default focus is
 *  judged by the answer a judge gets for it, and Focus widens up to as many hops, so the chain it was picked for is drawn whole (FX0c). */
const OWNERS_LAYERS = 8;
/** The Focus walk: widened one hop at a time until it holds FOCUS_MIN nodes, at most OWNERS_LAYERS hops, never past FOCUS_CAP. The page and
 *  Relate's plan (relatePlan.ts planFocus) both walk with these limits. */
export const FOCUS_WALK: Readonly<WalkLimits> = Object.freeze({ hops: OWNERS_LAYERS, cap: FOCUS_CAP, min: FOCUS_MIN });

export interface View { ids: string[]; nodes: NodeChip[]; edges: EdgeChip[] }

type Node = GraphData['nodes'][number];
const degreeOf = (ix: GraphIndex, id: string) => ix.incident.get(id)?.length ?? 0;
const byName = (a: Node, b: Node) => a.text.localeCompare(b.text, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The node with the most links (ties by id), among companies only or among every node. */
function busiest(ix: GraphIndex, data: Pick<GraphData, 'nodes'>, companiesOnly: boolean): string | null {
  let best: string | null = null;
  let bestDeg = -1;
  for (const n of data.nodes) {
    if (companiesOnly && n.label !== 'Company') continue;
    const d = degreeOf(ix, n.id);
    if (d > bestDeg || (d === bestDeg && best !== null && n.id < best)) (best = n.id, (bestDeg = d));
  }
  return best;
}

/** The company whose Owners answer has rows and holds the deepest chain; ties: the most layers over all its rows, then the name. */
function deepestOwned(ix: GraphIndex, data: Pick<GraphData, 'nodes'>): string | null {
  let best: { n: Node; depth: number; layers: number } | null = null;
  for (const n of data.nodes) {
    if (n.label !== 'Company' || !ix.inControls.has(n.id)) continue;
    // the rows of its Owners answer: relate/walk.ts ownersWalk is this same walk, one row per owner
    const rows = traceChains(ix, n.id, { maxDepth: OWNERS_LAYERS });
    if (rows.length === 0) continue;
    let depth = 0;
    let layers = 0;
    for (const c of rows) { depth = Math.max(depth, c.layers); layers += c.layers; }
    if (!best || depth > best.depth || (depth === best.depth && (layers > best.layers || (layers === best.layers && byName(n, best.n) < 0)))) best = { n, depth, layers };
  }
  return best ? best.n.id : null;
}

const firstFocus = new WeakMap<GraphIndex, { nodes: readonly Node[]; focus: string | null }>();

/**
 * Where Focus starts when nothing was asked (Orbit FX0 rule 1, 19 Nov): a company, computed from the data. The company whose Owners answer
 * has rows and holds the deepest chain (ties: the most layers over all its rows, then the name A to Z, then the id). Never a person and
 * never just the best-connected node. A world where no Owners question answers starts on its best-connected company, and one with no
 * company at all on its best-connected node. Worked out once per index (the walk runs over every owned company).
 */
export function defaultFocus(ix: GraphIndex, data: Pick<GraphData, 'nodes'>): string | null {
  const known = firstFocus.get(ix);
  if (known && known.nodes === data.nodes) return known.focus;
  const focus = deepestOwned(ix, data) ?? busiest(ix, data, true) ?? busiest(ix, data, false);
  firstFocus.set(ix, { nodes: data.nodes, focus });
  return focus;
}

/** What the run line says of the first view's ring and lit chain: the ringed company, the owner at the end of its longest lit chain, and that chain's links. */
export interface RingedChain { company: string; owner: string; links: number }

/**
 * What the first view marks while nothing is asked (FX0d, Orbit FX0c): the company Focus starts on, ringed as the company a question is
 * about (sync.focus, the asked ring), and its owners chain lit up to the top owner: the nodes and links the Without AI Owners answer for that
 * company lights (the same owners walk, 8 layers, every row). A company with no owners is ringed with nothing lit. A world with no company
 * marks nothing: a person is never ringed as the company.
 *
 * `ringed` is what the run line says of it on the whole set, where the picture names only the ringed company (R2 item 1): the company, the owner
 * at the top of its longest lit chain and that chain's links, all as the chips state them (a chain is a true path from the owner to the company,
 * every link lit). When two owners sit at the same depth the strongest control comes first (traceChains sorts so). null with no chain.
 */
export function firstView(ix: GraphIndex, data: Pick<GraphData, 'nodes'>): { sync: Sync; ringed: RingedChain | null } | null {
  const f = defaultFocus(ix, data);
  if (!f || ix.nodes.get(f)?.label !== 'Company') return null;
  const nodes = new Set<string>();
  const edges = new Set<string>();
  const chains = traceChains(ix, f, { maxDepth: OWNERS_LAYERS });
  for (const c of chains) {
    for (const id of c.nodes) nodes.add(id);
    for (const id of c.edges) edges.add(id);
  }
  const longest = chains.reduce<(typeof chains)[number] | null>((best, c) => (best === null || c.layers > best.layers ? c : best), null);
  const text = (id: string) => ix.nodes.get(id)!.text;
  return {
    sync: { highlight: { nodes: [...nodes], edges: [...edges] }, glow: [], focus: f },
    ringed: longest ? { company: text(f), owner: text(longest.top), links: longest.layers } : null,
  };
}

export const firstViewSync = (ix: GraphIndex, data: Pick<GraphData, 'nodes'>): Sync | null => firstView(ix, data)?.sync ?? null;

/** The neighbourhood of a node: nearest first, widened one hop at a time until it holds enough to read, never past the cap. */
export function focusNeighbourhood(ix: GraphIndex, focus: string): string[] {
  return ix.nodes.has(focus) ? neighbourhoodVia(pageHop(ix), focus, FOCUS_WALK) : [];
}

/**
 * Every node id in the order they stream in: the focus neighbourhood first, then clusters (connected components of the rest)
 * from the biggest down, each walked breadth first from its best-connected node, so a prefix is whole clusters plus a connected
 * part of the last one. `head`: the focus neighbourhood when it is already known (Relate's, relatePlan.ts planOrder); by default the
 * page walks it. Ids the index does not hold are skipped.
 */
export function clusterOrder(ix: GraphIndex, data: Pick<GraphData, 'nodes'>, focus: string | null, head?: readonly string[]): string[] {
  const taken = new Set<string>();
  const out: string[] = [];
  const take = (id: string) => { taken.add(id); out.push(id); };
  if (focus && ix.nodes.has(focus)) for (const id of head ?? focusNeighbourhood(ix, focus)) if (ix.nodes.has(id) && !taken.has(id)) take(id);

  const others = (id: string) =>
    (ix.incident.get(id) ?? []).map((e) => (e.src === id ? e.dst : e.src)).filter((o) => ix.nodes.has(o)).sort();

  // components of what is left
  const seen = new Set<string>(taken);
  const comps: string[][] = [];
  for (const n of data.nodes) {
    if (seen.has(n.id)) continue;
    const members = [n.id];
    seen.add(n.id);
    for (let i = 0; i < members.length; i++) {
      for (const o of others(members[i]!)) if (!seen.has(o)) { seen.add(o); members.push(o); }
    }
    comps.push(members);
  }
  const minId = (c: string[]) => c.reduce((m, x) => (x < m ? x : m), c[0]!);
  comps.sort((a, b) => b.length - a.length || (minId(a) < minId(b) ? -1 : 1));

  for (const comp of comps) {
    const start = comp.reduce((best, id) => {
      const d = degreeOf(ix, id);
      const bd = degreeOf(ix, best);
      return d > bd || (d === bd && id < best) ? id : best;
    }, comp[0]!);
    const queued = new Set<string>([start]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i]!;
      take(cur);
      for (const o of others(cur)) if (!taken.has(o) && !queued.has(o)) { queued.add(o); queue.push(o); }
    }
  }
  return out;
}

/**
 * The nodes and edges of one size step. `focus` null or unknown falls back to the default focus. `include` are ids an answer names:
 * the ones the step does not reach are added after it, so a highlighted node is never missing from the picture. Ids the data does
 * not hold are ignored (the sync reports them as unknown). `focusIds`: the Focus ids when they are already picked (Relate's plan);
 * by default the page walks them. Ids the data does not hold are dropped from `order` and `focusIds` too.
 */
export function selectView(data: GraphData, ix: GraphIndex, step: SizeStep, focus: string | null, order?: string[], include: Iterable<string> = [], focusIds?: readonly string[]): View {
  const f = focus && ix.nodes.has(focus) ? focus : defaultFocus(ix, data);
  const full = order ?? clusterOrder(ix, data, f);
  let ids: string[];
  if (step === 'focus') ids = f ? (focusIds ? focusIds.filter((id) => ix.nodes.has(id)) : focusNeighbourhood(ix, f)) : [];
  else ids = (order === undefined ? full : full.filter((id) => ix.nodes.has(id))).slice(0, Math.min(STEP_TARGET[step], full.length));
  ids = [...new Set(ids)];
  const set = new Set(ids);
  for (const id of include) {
    if (ix.nodes.has(id) && !set.has(id)) { set.add(id); ids.push(id); }
  }
  const nodes = ids.map((id) => ix.nodes.get(id)!);
  const edges = data.edges.filter((e) => set.has(e.src) && set.has(e.dst));
  return { ids, nodes, edges };
}
