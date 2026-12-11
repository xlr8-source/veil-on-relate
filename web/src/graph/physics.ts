// Explore's live physics: the textbook d3 pattern of the official "Disjoint force-directed graph" example (d3-force 3, owner #938):
// forceLink + forceManyBody + forceX + forceY at d3's own cooling, and d3's drag (alpha target 0.3 while a node is pulled, the node pinned
// to the pointer, let go at 0). Every neighbour of the dragged node follows by its link, bare leaves too (owner #947: a hub whose leaves
// were carried as one piece moved "like a rigid stamp"). Our only numbers are TUNE and HUB_SHARE. The caller steps the engine (one tick a
// frame); nothing here knows the camera.
import { forceLink, forceManyBody, forceSimulation, forceX, forceY, type ForceAxis, type ForceLink, type ForceManyBody, type Simulation } from 'd3-force';

export interface SimNode { id: string; x: number; y: number; /** Drawn disc radius, px. */ r: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null }
export interface SimLink { source: string | SimNode; target: string | SimNode; /** The edge id, so the simulation adds a link once. */ id?: string }

/** The precomputed layout is scaled so its median link is this long (view.ts, sigmaRenderer fitFrame); a small view's links rest at it. */
export const PHYSICS = { linkDistance: 90 } as const;
/** Views over this many nodes are big (the 1k step): their start is packed (viewSim.ts) and their links rest at TUNE.bigLinkDistance. */
export const PACK_NODES = 300;

/**
 * The library numbers, set live by the ?tune sliders (tunePanel.ts); a change applies from the next drag. Off d3's defaults: charge -100
 * (at -30 the 1k rests with 1,099 touching discs and drawn 1.8 times bigger than main; at -100, 310 and main's framing) and velocity decay
 * 0.6 (no node turns back after a release; at 0.4, once). Measured with the left-right-left hand (GRAPH-STOCK-938-1203).
 */
export const TUNE = { linkDistance: PHYSICS.linkDistance as number, bigLinkDistance: 30, linkStrength: 1, chargeStrength: -100, velocityDecay: 0.6 };

/** A link is at most HUB_SHARE over the bigger link count of its ends strong: bites only above 43 links (Zorvex's 120; the next hubs have 41
 * and 40). 43: Zorvex's bare leaves then copy its drag as the other hubs' spokes do (hubFeel.test.ts) and rest as far apart (hubSpread.test.ts). */
export const HUB_SHARE = 43;

export class LiveSim {
  readonly sim: Simulation<SimNode>;
  /** Ticks run since the start. */
  ticks = 0;
  private held: SimNode | null = null;
  /** Once the engine has held a big view its links rest at the big length: a step down (the 1k to Focus) keeps the places the 1k rested
   * at, and the first pull would otherwise wake every link at a third of its rest length and buckle the chain into a W (SNAKE-1086). */
  private big = false;
  private byId = new Map<string, SimNode>();
  /** Each node's link count, by id (for the link strength). */
  private counts = new Map<string, number>();
  private count(e: string | SimNode): number { return this.counts.get(typeof e === 'string' ? e : e.id) ?? 1; }

  constructor(public nodes: SimNode[], public links: SimLink[]) {
    let s = 1; // a seeded jiggle: the same view always lays out the same
    this.sim = forceSimulation<SimNode>().randomSource(() => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000)
      .force('link', forceLink<SimNode, SimLink>().id((n) => n.id)).force('charge', forceManyBody()).force('x', forceX()).force('y', forceY()).stop();
    // d3's strength is 1 over the smaller link count of the ends, so a hub's bare leaf pulls at 1 however many links the hub has (Zorvex's
    // 107 rested in a ball, owner #942/#943). The same rule from both ends: no link is stronger than HUB_SHARE over the bigger count either.
    const link = this.sim.force('link') as ForceLink<SimNode, SimLink>, d3Strength = link.strength();
    link.strength((l, i, ls) => TUNE.linkStrength * Math.min(d3Strength(l, i, ls), HUB_SHARE / Math.max(this.count(l.source), this.count(l.target))));
    this.load(1);
  }

  /** The textbook update: nodes, links, the library numbers, the centre where the nodes are, then alpha. */
  private load(alpha: number): void {
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    const k = Math.max(1, this.nodes.length), cx = this.nodes.reduce((t, n) => t + n.x, 0) / k, cy = this.nodes.reduce((t, n) => t + n.y, 0) / k;
    (this.sim.force('x') as ForceAxis<SimNode>).x(cx);
    (this.sim.force('y') as ForceAxis<SimNode>).y(cy);
    this.sim.nodes(this.nodes).alpha(alpha);
    this.apply();
  }

  /** The library numbers (TUNE) into the forces. */
  private apply(): void {
    this.counts = new Map();
    for (const l of this.links) for (const e of [l.source, l.target]) { const id = typeof e === 'string' ? e : e.id; this.counts.set(id, (this.counts.get(id) ?? 0) + 1); }
    this.big ||= this.nodes.length > PACK_NODES;
    (this.sim.force('link') as ForceLink<SimNode, SimLink>).distance(this.big ? TUNE.bigLinkDistance : TUNE.linkDistance).links(this.links);
    (this.sim.force('charge') as ForceManyBody<SimNode>).strength(TUNE.chargeStrength);
    this.sim.velocityDecay(TUNE.velocityDecay);
  }

  get alpha(): number { return this.sim.alpha(); }
  /** At rest: alpha under d3's minimum and no drag warming it. */
  get settled(): boolean { return Math.max(this.sim.alpha(), this.sim.alphaTarget()) < this.sim.alphaMin(); }
  get(id: string): SimNode | undefined { return this.byId.get(id); }
  get isHeld(): boolean { return this.held !== null; }

  /** One tick. Does nothing once settled. Returns false when it did nothing. */
  tick(): boolean { if (this.settled) return false; this.sim.tick(); this.ticks++; return true; }
  /** Step until settled or `maxTicks`; returns the ticks used. */
  run(maxTicks = 2000): number { let used = 0; while (used < maxTicks && this.tick()) used++; return used; }
  /** Step until settled or the clock has run `budgetMs` (one slice per frame). Returns true when settled. */
  runFor(budgetMs: number, now: () => number = () => performance.now()): boolean { const t0 = now(); while (this.tick()) if (now() - t0 >= budgetMs) break; return this.settled; }

  /** The press (d3 drag start: fx = x): the node pinned there; the engine is warmed by the first pull, so a click moves nothing. Pinned
   * again with no pull, the node moves alone and the engine stays cold (the Insights company box, D-83). */
  pin(id: string, x: number, y: number): void {
    const n = this.byId.get(id);
    if (!n) return;
    this.held = n; n.fx = n.x = x; n.fy = n.y = y;
  }
  /** The pointer pulled the held node (d3 drag): the engine at alpha target 0.3, the node pinned to the pointer. */
  moveTo(id: string, x: number, y: number): void {
    const n = this.byId.get(id);
    if (!n || n !== this.held) return;
    if (this.sim.alphaTarget() === 0) { this.apply(); this.sim.alphaTarget(0.3); }
    n.fx = x; n.fy = y;
  }
  /** d3 drag end: alpha target 0 and the node let go. */
  release(id: string): void {
    const n = this.byId.get(id);
    if (!n) return;
    n.fx = n.fy = null;
    this.held = null; this.sim.alphaTarget(0);
  }

  /** Add nodes and links (the textbook update, reheated to alpha 1). A node or link the simulation already holds is not added again. */
  extend(newNodes: SimNode[], newLinks: SimLink[]): void {
    const fresh = newNodes.filter((n) => !this.byId.has(n.id)), have = new Set(this.links.map((l) => l.id).filter((id) => id !== undefined));
    const links = newLinks.filter((l) => l.id === undefined || !have.has(l.id));
    if (fresh.length === 0 && links.length === 0) return;
    this.nodes = [...this.nodes, ...fresh];
    this.links = [...this.links, ...links];
    this.load(1);
  }
  /** Take nodes out, with every link that touched them; the engine's heat is left as it is. */
  remove(ids: Iterable<string>): void {
    const gone = new Set(ids), end = (e: string | SimNode) => (typeof e === 'string' ? e : e.id);
    if (gone.size === 0) return;
    if (this.held && gone.has(this.held.id)) this.held = null;
    this.nodes = this.nodes.filter((n) => !gone.has(n.id));
    this.links = this.links.filter((l) => !gone.has(end(l.source)) && !gone.has(end(l.target)));
    this.load(this.sim.alpha());
  }
}
