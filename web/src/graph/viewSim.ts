// What the live simulation holds, kept in step with what the view shows. Pure bookkeeping: no sigma, no DOM, so the node and link
// sets can be tested on their own (viewSim.test.ts). Up to the live threshold the whole view runs live: nodes the view dropped leave the
// simulation with their links, nodes it gained come in with theirs, nothing is ever in the simulation twice. Above it nothing runs and a
// drag moves only the node (sigma's own drag).
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { ISLAND_GAP, islandKeys, packIslands, type IslandDisc, type PlacedIsland } from './islands';
import type { GraphIndex } from './logic';
import { LiveSim, PACK_NODES, TUNE, type SimLink, type SimNode } from './physics';
import type { RenderModel } from './types';
import { fnv1a } from './hash.mjs';
import { kindOf, nodeRadius } from './visuals';

export interface SimGraph {
  sim: LiveSim;
  ids: Set<string>;
  /** Nodes a question added are settling off screen: the renderer steps this simulation in slices and writes it once, at rest. */
  quiet?: boolean;
}

export interface SimEnv {
  model: RenderModel;
  index: GraphIndex | null;
  /** Where the screen shows a node now (simulation y: up is positive), or null when it does not show it. */
  shownAt(id: string): [number, number] | null;
  /** The precomputed place of a node that is new to the screen. */
  layoutAt(n: NodeChip): [number, number];
  /** The room the picture is fitted in, its width over its height: a big view's islands fill that shape. */
  aspect?: number;
  /** False: skip the warm start (reduced motion settles the whole run in slices, one per frame, and promises no long task). */
  warm?: boolean;
}

/**
 * The start of a big view (ORBIT RULING 28 Nov item 1: the 1k framing close to main's). The precomputed layout scatters a big view's
 * ownership groups across the whole world, so it rested 5 times wider than main and every node drew 2.4 times smaller. Each connected group
 * is an island: the islands are packed a gap apart in a box of the room's shape (islands.ts) and the nodes a group takes from the layout are
 * moved there in their layout shape. Geometry only: the engine then runs as it is, from a start that is close to where it rests. A group
 * that already has nodes in place (on screen, or seeded next to a neighbour) keeps its place, the others are packed round it.
 */
function placeIslands(all: readonly SimNode[], edges: readonly EdgeChip[], fromLayout: ReadonlySet<SimNode>, aspect?: number): void {
  const keys = islandKeys(all.map((n) => n.id), edges.map((e) => [e.src, e.dst] as const));
  const members = new Map<string, SimNode[]>();
  for (const n of all) {
    const k = keys.get(n.id)!;
    const l = members.get(k);
    if (l) l.push(n); else members.set(k, [n]);
  }
  const deg = new Map<string, number>();
  const nb = new Map<string, string[]>();
  for (const e of edges) {
    for (const id of [e.src, e.dst]) deg.set(id, (deg.get(id) ?? 0) + 1);
    (nb.get(e.src) ?? nb.set(e.src, []).get(e.src)!).push(e.dst);
    (nb.get(e.dst) ?? nb.set(e.dst, []).get(e.dst)!).push(e.src);
  }
  const discs: (IslandDisc & { kept: SimNode[]; moved: SimNode[] })[] = [...members].map(([key, ns]) => {
    const kept = ns.filter((n) => !fromLayout.has(n));
    const moved = ns.filter((n) => fromLayout.has(n));
    shrink(moved, ISLAND_REACH * TUNE.bigLinkDistance * Math.sqrt(ns.length));
    // GRAPH-WATER step 2: a group with hubs rests as wide as its hubs' loose rings, so it is packed that wide
    const fans = kept.length === 0 ? spreadHubs(moved, deg, nb) : 0;
    return { key, size: ns.length, r: Math.max(reach(kept) * KEPT_ROOM, reach(moved) * ISLAND_ROOM, fans), kept, moved };
  });
  const placed: PlacedIsland[] = discs.filter((d) => d.kept.length > 0).map((d) => ({ ...d, ...middle(d.kept) }));
  // GRAPH-WATER: packed in a circle (the room's shape no longer matters: the disc is round on every stage)
  void aspect;
  const centres = packIslands(discs.filter((d) => d.kept.length === 0), APART, placed, 1, true);
  for (const p of placed) centres.set(p.key, [p.x, p.y]);
  for (const d of discs) {
    if (d.moved.length === 0) continue;
    const [cx, cy] = centres.get(d.key)!;
    const m = middle(d.moved);
    // each island's layout shape turned by its own seeded angle: the layout's rows do not line up across islands (owner #804, too structured)
    const t = (fnv1a(`turn:${d.key}`) / 0x100000000) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    for (const n of d.moved) { const x = n.x - m.x, y = n.y - m.y; n.x = cx + c * x - s * y; n.y = cy + s * x + c * y; }
  }
}

/**
 * GRAPH-WATER: an island already on screen (the Focus chain when the 1k opens) is packed as half its reach: it is held where it is while the
 * rest lands, and a sparse chain kept its whole circle empty (a hole in the middle of the disc). The others now pack into its loops.
 */
const KEPT_ROOM = 0.5;
/** Room an island's packed disc keeps over the reach of its start shape: the trees spread a little as they settle. */
const ISLAND_ROOM = 1.1;
/**
 * GRAPH-WATER step 2 (owner #808: every group visibly separate, never denser than the layout before GRAPH-WATER): the clear room between two packed groups, px.
 * At ISLAND_GAP (60) the groups at rest stood a median 1.4 diameters from their nearest group; at 126, 2.5 (before GRAPH-WATER: 2.0).
 */
const APART = 2.1 * ISLAND_GAP;
/** Start placement only: a node of HUB_LINKS links or more is a hub, and its fan starts HUB_LENGTH x sqrt(its links) px wide. */
const HUB_LINKS = 12, HUB_LENGTH = 14;
/** Room past a hub's ring for its leaves' own trees, px. */
const HUB_ROOM = 30;
/**
 * The reach of an island's start shape, in big link lengths times the square root of its node count: the layout's shape is drawn in to
 * about the size the engine rests it at, so the trees spring into room where they start (the layout drew the 446-node group 5,600 px wide).
 */
const ISLAND_REACH = 0.4;

/**
 * Ticks a packed start runs before it is first drawn (ORBIT RULING 28 Nov item 4 allows a warm start): the trees spring out of the packed
 * shape in these, so the camera fitted to the first frame holds to rest (explore1k.test.ts) and the visible settle is about 110 frames.
 * About 4 ms a tick at 1k in the browser.
 */
const WARM_TICKS = 40;

/**
 * GRAPH-WATER step 2 (owner #808: a hub's ring must not lie over the next hub's): a group's hubs start apart, each with the part of the group
 * nearest it by links, as far apart as their rings are wide. The forces keep two fans apart but do not untangle two that start inside each
 * other (the 1k's three hubs did).
 */
function spreadHubs(ns: SimNode[], deg: ReadonlyMap<string, number>, nb: ReadonlyMap<string, string[]>): number {
  const hs = ns.filter((n) => (deg.get(n.id) ?? 0) >= HUB_LINKS);
  const fan = (n: SimNode) => HUB_LENGTH * Math.sqrt(deg.get(n.id)!) + HUB_ROOM;
  const wide = () => { const c = middle(ns); return Math.max(0, ...hs.map((h) => Math.hypot(h.x - c.x, h.y - c.y) + fan(h))); };
  if (hs.length < 2) return wide();
  let k = 1;
  for (const a of hs) for (const b of hs) if (a !== b) k = Math.max(k, (fan(a) + fan(b)) / (Math.hypot(a.x - b.x, a.y - b.y) || 1));
  const m = middle(hs);
  const owner = new Map(hs.map((h) => [h.id, h] as const));
  const q = hs.map((h) => h.id);
  for (let i = 0; i < q.length; i++) for (const o of nb.get(q[i]!) ?? []) if (!owner.has(o)) { owner.set(o, owner.get(q[i]!)!); q.push(o); }
  const shift = new Map(hs.map((h) => [h, [(h.x - m.x) * (k - 1), (h.y - m.y) * (k - 1)] as const]));
  for (const n of ns) { const [dx, dy] = shift.get(owner.get(n.id)!) ?? [0, 0]; n.x += dx; n.y += dy; }
  return wide();
}

/**
 * OWNER-1019: the start of nodes that have no precomputed place. An uploaded file has no layout (byod/loaded.ts reads only its nodes and links), and a random disc start
 * (seedPosition) is flung wide by the repulsion in the first ticks: the picture drew 6,500 px across, came to rest 2,900 across, and a drag then folded it to 2,000. Each
 * connected group is grown instead as a tree from its best-linked node, every node one link length from the node that reached it first, the children of a node dividing its
 * sector of the circle by their size: the groups start unfolded, close to the shape the engine rests them in. Geometry only; nothing here is a force.
 */
function seedTrees(todo: readonly SimNode[], edges: readonly EdgeChip[], link: number): void {
  const at = new Map(todo.map((n) => [n.id, n] as const));
  const nb = new Map<string, string[]>();
  for (const e of edges) {
    if (!at.has(e.src) || !at.has(e.dst)) continue;
    (nb.get(e.src) ?? nb.set(e.src, []).get(e.src)!).push(e.dst);
    (nb.get(e.dst) ?? nb.set(e.dst, []).get(e.dst)!).push(e.src);
  }
  const links = (id: string) => nb.get(id)?.length ?? 0;
  const seen = new Set<string>();
  for (const root of [...todo].sort((a, b) => links(b.id) - links(a.id) || (a.id < b.id ? -1 : 1))) {
    if (seen.has(root.id)) continue;
    const queue = [root.id], parent = new Map<string, string>(), kids = new Map<string, string[]>();
    seen.add(root.id);
    for (let i = 0; i < queue.length; i++) {
      for (const o of nb.get(queue[i]!) ?? []) {
        if (seen.has(o)) continue;
        seen.add(o);
        parent.set(o, queue[i]!);
        (kids.get(queue[i]!) ?? kids.set(queue[i]!, []).get(queue[i]!)!).push(o);
        queue.push(o);
      }
    }
    const size = new Map<string, number>(queue.map((id) => [id, 1] as const));
    for (let i = queue.length - 1; i > 0; i--) size.set(parent.get(queue[i]!)!, size.get(parent.get(queue[i]!)!)! + size.get(queue[i]!)!);
    const sector = new Map<string, [number, number]>([[root.id, [0, Math.PI * 2]]]);
    root.x = 0; root.y = 0;
    for (const id of queue) {
      const [from, to] = sector.get(id)!, p = at.get(id)!, ks = kids.get(id) ?? [];
      const whole = ks.reduce((t, k) => t + size.get(k)!, 0);
      let a = from;
      for (const k of ks) {
        const width = ((to - from) * size.get(k)!) / whole, n = at.get(k)!, mid = a + width / 2;
        n.x = p.x + Math.cos(mid) * link; n.y = p.y + Math.sin(mid) * link;
        sector.set(k, [a, a + width]);
        a += width;
      }
    }
  }
}

/** Draw a shape in round its middle until it reaches no farther than `most` px (a smaller one is left as it is). */
function shrink(ns: SimNode[], most: number): void {
  const far = reach(ns);
  if (far <= most) return;
  const m = middle(ns), k = most / far;
  for (const n of ns) { n.x = m.x + (n.x - m.x) * k; n.y = m.y + (n.y - m.y) * k; }
}

const middle = (ns: readonly SimNode[]): { x: number; y: number } =>
  ({ x: ns.reduce((t, n) => t + n.x, 0) / ns.length, y: ns.reduce((t, n) => t + n.y, 0) / ns.length });

/** How far a set of nodes reaches from its middle, discs included, px (0 for none). */
function reach(ns: readonly SimNode[]): number {
  if (ns.length === 0) return 0;
  const m = middle(ns);
  return Math.max(...ns.map((n) => Math.hypot(n.x - m.x, n.y - m.y) + n.r));
}

const simNode = (n: NodeChip, model: RenderModel, at: [number, number]): SimNode =>
  ({ id: n.id, x: at[0], y: at[1], r: nodeRadius(kindOf(n.label), model.degrees.get(n.id) ?? 0) });

export const simLink = (e: EdgeChip): SimLink => ({ id: e.id, source: e.src, target: e.dst });

/** Bring the simulation in line with the view `env.model`: start one, or drop what is gone and add what is new. */
export function reconcileSim(prev: SimGraph | null, env: SimEnv): SimGraph {
  const { model } = env;
  const want = new Set(model.nodes.map((n) => n.id));
  if (prev) {
    const gone = [...prev.ids].filter((id) => !want.has(id));
    if (gone.length > 0) {
      prev.sim.remove(gone);
      for (const id of gone) prev.ids.delete(id);
    }
  }
  const big = model.nodes.length > PACK_NODES;
  const warm = big && env.warm !== false;
  if (!prev || prev.ids.size === 0) {
    const fromLayout = new Set<SimNode>();
    const nodes = model.nodes.map((n) => {
      const at = env.shownAt(n.id);
      const s = simNode(n, model, at ?? env.layoutAt(n));
      if (!at) fromLayout.add(s);
      return s;
    });
    if (big) {
      const unplaced = nodes.filter((n) => fromLayout.has(n) && model.layout[n.id] === undefined);
      if (unplaced.length > 0) seedTrees(unplaced, model.edges, TUNE.bigLinkDistance);
      placeIslands(nodes, model.edges, fromLayout, env.aspect);
    }
    const sim = new LiveSim(nodes, model.edges.map(simLink));
    if (warm) sim.run(WARM_TICKS);
    return { sim, ids: new Set(nodes.map((n) => n.id)) };
  }
  const fresh = model.nodes.filter((n) => !prev.ids.has(n.id));
  if (fresh.length > 0) {
    // a question's answer joins a picture that is at rest (or already settling quietly): its nodes settle off screen, not frame by frame
    prev.quiet = model.quiet === true && (prev.sim.settled || prev.quiet === true);
    // a new node starts next to a neighbour the simulation holds, else where the screen shows it, else at its precomputed place
    const fromLayout = new Set<SimNode>();
    const added = fresh.map((n) => {
      const nb = (env.index?.incident.get(n.id) ?? []).map((e) => (e.src === n.id ? e.dst : e.src)).map((id) => prev.sim.get(id)).find((m) => m);
      const [dx, dy] = seedPosition(n.id, 36);
      const at = nb ? null : env.shownAt(n.id);
      const s = simNode(n, model, nb ? [nb.x + dx, nb.y + dy] : (at ?? env.layoutAt(n)));
      if (!nb && !at) fromLayout.add(s);
      return s;
    });
    if (big) placeIslands([...prev.sim.nodes, ...added], model.edges, fromLayout, env.aspect);
    const ids = new Set([...prev.ids, ...added.map((a) => a.id)]);
    // every edge of the view between two nodes the simulation holds, that it does not hold yet (extend skips the ones it has)
    prev.sim.extend(added, model.edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).map(simLink));
    for (const a of added) prev.ids.add(a.id);
    if (warm && fromLayout.size > 0) prev.sim.run(WARM_TICKS);
  } else {
    // same nodes, maybe new edges between them (new data)
    prev.sim.extend([], model.edges.filter((e) => prev.ids.has(e.src) && prev.ids.has(e.dst)).map(simLink));
  }
  return prev;
}

/**
 * What moves and what hides while the camera or a node moves. Up to `liveMax` nodes the view is live: edges (straight lines) and
 * labels stay drawn. Above it sigma hides both while anything moves.
 */
export function movePolicy(nodeCount: number, liveMax: number): { live: boolean; hideEdgesOnMove: boolean; hideLabelsOnMove: boolean } {
  const live = nodeCount <= liveMax;
  return { live, hideEdgesOnMove: !live, hideLabelsOnMove: !live };
}

/**
 * One slice of a quiet settle: step the simulation for about `budgetMs`. True when it is at rest, and the flag is cleared: the renderer
 * writes the positions once and the nodes appear where they belong.
 */
export function settleQuietly(sg: SimGraph, budgetMs: number, now: () => number = () => performance.now()): boolean {
  const done = sg.sim.runFor(budgetMs, now);
  if (done) sg.quiet = false;
  return done;
}

/** A start position that depends only on the id: a disc of radius `spread` around the origin. */
export function seedPosition(id: string, spread: number): [number, number] {
  const a = (fnv1a(`a:${id}`) / 0x100000000) * Math.PI * 2;
  const r = Math.sqrt(fnv1a(`d:${id}`) / 0x100000000) * spread;
  return [Math.cos(a) * r, Math.sin(a) * r];
}
