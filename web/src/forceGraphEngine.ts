// force-graph's engine without its canvas (force-graph 1.52.1, MIT, Vasco Asturiano), for Explore, where Sigma draws. force-graph runs
// d3-force-3d, its author's fork of d3-force that adds a third dimension; in two dimensions it is d3-force: the same link, charge and centre
// forces and the same cooling (d3-force's own defaults are force-graph's: alpha decay 0.0228, velocity decay 0.4). So this builds it from
// d3-force, already the page's physics dependency. forceGraphLayout.test.ts holds it to the library: it reads the installed force-graph
// source for its defaults and drag, and checks that this engine moves a graph exactly as force-graph's own does.
import { forceCenter, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationNodeDatum } from 'd3-force';

export const LIBRARY = { alphaDecay: 0.0228, velocityDecay: 0.4, dragAlphaTarget: 0.3 } as const;

/** A stopped engine with no nodes yet, built as force-graph builds its own. The caller ticks it (one tick a frame, as force-graph does). */
export function libraryEngine<N extends SimulationNodeDatum>(): Simulation<N> {
  return forceSimulation<N>([])
    .force('link', forceLink())
    .force('charge', forceManyBody())
    .force('center', forceCenter())
    .stop()
    .alphaDecay(LIBRARY.alphaDecay)
    .velocityDecay(LIBRARY.velocityDecay);
}
