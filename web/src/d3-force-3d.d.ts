// The few calls of d3-force-3d (MIT, the engine inside force-graph) that the drag tests make through forceGraphLayout.testutil.ts.
// The package ships no types, so this file declares only what is called.
declare module 'd3-force-3d' {
  export interface Force {
    (alpha: number): void;
    // the settings the tests and our settings code call (each is a chained setter)
    id(fn: (d: any) => string | number): Force;
    links(links: unknown[]): Force;
    distance(d: number | ((l: any) => number)): Force;
    distanceMax(px: number): Force;
    strength(s: number | ((d: any) => number)): Force;
  }
  export interface Simulation<N> {
    nodes(): N[];
    force(name: string): Force | undefined;
    force(name: string, force: Force | null): Simulation<N>;
    alpha(): number;
    alpha(a: number): Simulation<N>;
    alphaMin(): number;
    alphaTarget(): number;
    alphaTarget(a: number): Simulation<N>;
    alphaDecay(d: number): Simulation<N>;
    velocityDecay(d: number): Simulation<N>;
    tick(iterations?: number): Simulation<N>;
    stop(): Simulation<N>;
  }
  export function forceSimulation<N>(nodes?: N[], numDimensions?: number): Simulation<N>;
  export function forceLink(): Force;
  export function forceManyBody(): Force;
  export function forceCenter(): Force;
}
