// force-graph 1.52.1 (MIT) without a browser, for the drag tests: its own engine (d3-force-3d) built with its own defaults and driven by its
// own drag, one tick a frame as its render loop does. forceGraphLayout.test.ts reads the library's source and fails when any of these
// defaults or drag steps change, so the tests below stay a test of the library with our few settings, not of a copy of our own.
//   engine: forceSimulation().force('link', forceLink()).force('charge', forceManyBody()).force('center', forceCenter()), 2 dimensions,
//           d3AlphaDecay 0.0228, d3VelocityDecay 0.4
//   drag:   start: fx = x, fy = y. move: fx = x = pointer, d3AlphaTarget(0.3). end: fx = fy = undefined, d3AlphaTarget(0)
// Not imported by the page. Explore's engine (forceGraphEngine.ts, on d3-force) is held to this one by forceGraphLayout.test.ts.
import { forceCenter, forceLink, forceManyBody, forceSimulation, type Force, type Simulation } from 'd3-force-3d';
import { LIBRARY } from './forceGraphEngine';

export { LIBRARY };

export interface LayoutNode { id: string | number; x: number; y: number; vx?: number; vy?: number; fx?: number; fy?: number }
export interface LayoutLink { source: string | number | LayoutNode; target: string | number | LayoutNode }
/** What our settings code sees of force-graph: its d3Force accessor (`fg.d3Force(name)`). */
export type ForceAccess = (name: string) => Force | undefined;

export interface Layout<N extends LayoutNode> {
  sim: Simulation<N>;
  /** One frame of force-graph's render loop: one tick of its engine. */
  frame(): void;
  frames(n: number): void;
  grab(n: N): void;
  /** The pointer is at x, y (graph coordinates). */
  dragTo(n: N, x: number, y: number): void;
  release(n: N): void;
  /** A drag the way a hand does it: grab, `steps` frames moving in a straight line by dx, dy, then `hold` frames still, then release. */
  drag(n: N, dx: number, dy: number, steps?: number, hold?: number): void;
}

/**
 * The library's engine on these nodes and links. `settings` applies our settings through the same accessor force-graph offers
 * (`fg.d3Force`). `atRest`: the layout starts still where the nodes stand (the hero's start, live.ts), not at alpha 1.
 */
export function libraryLayout<N extends LayoutNode>(nodes: N[], links: LayoutLink[], settings: (force: ForceAccess) => void = () => undefined,
  atRest = true): Layout<N> {
  const sim = forceSimulation<N>([], 2)
    .force('link', forceLink())
    .force('charge', forceManyBody())
    .force('center', forceCenter())
    .stop()
    .alphaDecay(LIBRARY.alphaDecay)
    .velocityDecay(LIBRARY.velocityDecay);
  settings((name) => sim.force(name));
  // force-graph's update: the nodes, then the links by id, alpha 1
  (sim as unknown as { nodes(n: N[]): void }).nodes(nodes);
  sim.force('link')!.id((d: N) => d.id).links(links);
  sim.alpha(atRest ? 0 : 1);
  const frame = (): void => { sim.tick(); };
  const frames = (k: number): void => { for (let i = 0; i < k; i++) frame(); };
  const grab = (n: N): void => { n.fx = n.x; n.fy = n.y; };
  const dragTo = (n: N, x: number, y: number): void => { n.fx = n.x = x; n.fy = n.y = y; sim.alphaTarget(LIBRARY.dragAlphaTarget); };
  const release = (n: N): void => { n.fx = undefined; n.fy = undefined; sim.alphaTarget(0); };
  const drag = (n: N, dx: number, dy: number, steps = 30, hold = 30): void => {
    const x0 = n.x;
    const y0 = n.y;
    grab(n);
    for (let s = 1; s <= steps; s++) { dragTo(n, x0 + (dx * s) / steps, y0 + (dy * s) / steps); frame(); }
    for (let s = 0; s < hold; s++) { dragTo(n, x0 + dx, y0 + dy); frame(); }
    release(n);
  };
  return { sim, frame, frames, grab, dragTo, release, drag };
}

/** Distance between two points. */
export const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);
