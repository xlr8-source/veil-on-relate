// The hero graph as force-graph data, and the two settings the hero gives force-graph's engine (owner #703: a ready library with its
// default drag, as little changed as can be). Every link rests at the length it has in the composed picture, so the picture is the engine's
// rest state and stands as composed until a node is dragged. The charge keeps its default strength but reaches CHARGE_REACH px only: at the
// default (no limit) the 672 dots of the hero repel across the whole stage and one drag blows the picture apart (drag.test.ts measured a
// median node 427 px off its place); within the reach a dragged node still pushes aside the dots it passes. Centre, decays and the drag
// itself are force-graph's defaults.
// No DOM here: live.ts hands these to force-graph, the tests hand them to the same engine without a browser.
import type { Layout } from './engine';
import type { Graph } from './graph';

/** `r`: how far from its centre (px) the node takes a press. */
export interface HeroNode { id: number; x: number; y: number; r: number; vx?: number; vy?: number; fx?: number; fy?: number }
export interface HeroLink { source: number | HeroNode; target: number | HeroNode; len: number }
export interface HeroData {
  nodes: HeroNode[];
  links: HeroLink[];
  /** Where the engine's origin stands on the stage (px): the centroid of the composed picture, which force-graph's centre force holds. */
  cx: number;
  cy: number;
}

/** The nodes at their composed stage positions (px), shifted so their centroid is the engine's origin, and the links at their composed length. */
export function heroData(g: Graph, px: ArrayLike<number>, py: ArrayLike<number>, reach?: ArrayLike<number>): HeroData {
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < g.n; i++) { cx += px[i]!; cy += py[i]!; }
  cx /= g.n; cy /= g.n;
  const nodes: HeroNode[] = [];
  for (let i = 0; i < g.n; i++) nodes.push({ id: i, x: px[i]! - cx, y: py[i]! - cy, r: reach?.[i] ?? 0 });
  const links = g.edges.map((e) => ({ source: e.a, target: e.b, len: Math.hypot(px[e.a]! - px[e.b]!, py[e.a]! - py[e.b]!) }));
  return { nodes, links, cx, cy };
}

/** The two settings used here, on d3's link and many-body forces (the library types its forces loosely, as plain functions). */
interface Settable { distance(fn: (l: HeroLink) => number): unknown; distanceMax(px: number): unknown }

/** How far (px) one dot's charge reaches. */
export const CHARGE_REACH = 30;

/** The hero's settings on the library's engine (`fg.d3Force`): each link rests at its composed length, the charge reaches CHARGE_REACH. */
export function heroForces(access: (name: string) => object | undefined): void {
  const force = (name: string) => access(name) as Settable | undefined;
  force('link')?.distance((l: HeroLink) => l.len);
  force('charge')?.distanceMax(CHARGE_REACH);
}

/** The engine's Layout over the library: each seed makes the data afresh and hands it to `load` (live.ts gives it to force-graph); the
 * positions are read back from the nodes the library moves, on the stage. */
export function heroLayout(g: Graph, load: (data: HeroData) => void): Layout & { data(): HeroData | null } {
  let d: HeroData | null = null;
  return {
    seed(px, py, reach) { d = heroData(g, px, py, reach); load(d); },
    x: (i) => (d ? d.nodes[i]!.x + d.cx : 0),
    y: (i) => (d ? d.nodes[i]!.y + d.cy : 0),
    data: () => d,
  };
}
