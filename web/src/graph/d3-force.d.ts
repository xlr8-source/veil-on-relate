// The few calls of d3-force 3.0.1 (ISC) that forceGraphEngine.ts and physics.ts use. The package ships no types and a full type package would be one
// more dependency, so this file declares only what is called.
declare module 'd3-force' {
  export interface SimulationNodeDatum {
    index?: number;
    x?: number;
    y?: number;
    vx?: number;
    vy?: number;
    fx?: number | null;
    fy?: number | null;
  }
  export interface SimulationLinkDatum<N extends SimulationNodeDatum> {
    source: N | string | number;
    target: N | string | number;
    index?: number;
  }
  export interface Force<N extends SimulationNodeDatum> {
    (alpha: number): void;
    initialize?(nodes: N[], random: () => number): void;
  }
  export interface Simulation<N extends SimulationNodeDatum> {
    tick(iterations?: number): this;
    stop(): this;
    restart(): this;
    nodes(): N[];
    nodes(nodes: N[]): this;
    alpha(): number;
    alpha(a: number): this;
    alphaMin(): number;
    alphaMin(a: number): this;
    alphaDecay(): number;
    alphaDecay(a: number): this;
    alphaTarget(): number;
    alphaTarget(a: number): this;
    velocityDecay(): number;
    velocityDecay(d: number): this;
    randomSource(f: () => number): this;
    force(name: string): Force<N> | undefined;
    force(name: string, force: Force<N> | null): this;
  }
  export interface ForceLink<N extends SimulationNodeDatum, L extends SimulationLinkDatum<N>> extends Force<N> {
    links(links: L[]): this;
    id(f: (n: N) => string): this;
    distance(d: number | ((l: L) => number)): this;
    strength(s: number | ((l: L, i: number, links: L[]) => number)): this;
    /** The strength now: d3's default is 1 over the smaller link count of the two ends. */
    strength(): (l: L, i: number, links: L[]) => number;
    iterations(n: number): this;
  }
  export interface ForceManyBody<N extends SimulationNodeDatum> extends Force<N> {
    strength(s: number | ((n: N) => number)): this;
    distanceMax(d: number): this;
    theta(t: number): this;
  }
  export interface ForceCollide<N extends SimulationNodeDatum> extends Force<N> {
    radius(r: number | ((n: N) => number)): this;
    strength(s: number): this;
    iterations(n: number): this;
  }
  export interface ForceAxis<N extends SimulationNodeDatum> extends Force<N> {
    strength(s: number | ((n: N) => number)): this;
    x(x: number | ((n: N) => number)): this;
    y(y: number | ((n: N) => number)): this;
  }
  export interface ForceRadial<N extends SimulationNodeDatum> extends Force<N> {
    radius(r: number | ((n: N) => number)): this;
    strength(s: number | ((n: N) => number)): this;
    x(x: number): this;
    y(y: number): this;
  }
  export interface ForceCenter<N extends SimulationNodeDatum> extends Force<N> {
    x(x: number): this;
    y(y: number): this;
    strength(s: number): this;
  }
  export function forceSimulation<N extends SimulationNodeDatum>(nodes?: N[]): Simulation<N>;
  export function forceCenter<N extends SimulationNodeDatum>(x?: number, y?: number): ForceCenter<N>;
  export function forceLink<N extends SimulationNodeDatum, L extends SimulationLinkDatum<N>>(links?: L[]): ForceLink<N, L>;
  export function forceManyBody<N extends SimulationNodeDatum>(): ForceManyBody<N>;
  export function forceCollide<N extends SimulationNodeDatum>(radius?: number | ((n: N) => number)): ForceCollide<N>;
  export function forceRadial<N extends SimulationNodeDatum>(radius: number | ((n: N) => number), x?: number, y?: number): ForceRadial<N>;
  export function forceX<N extends SimulationNodeDatum>(x?: number | ((n: N) => number)): ForceAxis<N>;
  export function forceY<N extends SimulationNodeDatum>(y?: number | ((n: N) => number)): ForceAxis<N>;
}
