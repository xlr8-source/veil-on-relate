// The hero's drag on force-graph (owner #702, #703): the library's engine with the hero's settings (forces.ts), driven by the library's own
// drag through forceGraphLayout.testutil.ts. The bar of PHYSICS-NEO4J-1127: neighbours follow, two links away follow less, a nearby unlinked
// node is pushed aside, and after the release everything settles with no drift; the rest of the composed picture stays where it was.
import { describe, expect, it } from 'vitest';
import { dist, libraryLayout } from '../forceGraphLayout.testutil';
import { fieldFor } from './field';
import { heroData, heroForces, type HeroNode } from './forces';
import { buildGraph } from './graph';

const W = 1440;
const H = 653;
const g = buildGraph('wide');
const f = fieldFor('wide', W, H);
const px = Array.from(g.x, (x) => x * f.scale + f.offX);
const py = Array.from(g.y, (y) => y * f.scale + f.offY);
const ids = [...Array(g.n).keys()];
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1]!; };
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
/** Links from `from` to every node (Infinity: not connected). */
const hops = (from: number): number[] => {
  const d = new Array<number>(g.n).fill(Infinity);
  d[from] = 0;
  const q = [from];
  while (q.length) { const a = q.shift()!; for (const b of g.adj[a]!) if (d[b] === Infinity) { d[b] = d[a]! + 1; q.push(b); } }
  return d;
};
const centroid = (ns: HeroNode[]): [number, number] => [mean(ns.map((n) => n.x)), mean(ns.map((n) => n.y))];

// the hub with the most links, dragged 200 px to the right over half a second and held there half a second, as a hand does
const hub = ids.filter((i) => g.kind[i] === 'hub').sort((a, b) => g.adj[b]!.length - g.adj[a]!.length)[0]!;
const d = hops(hub);
const setup = () => {
  const data = heroData(g, px, py);
  const L = libraryLayout<HeroNode>(data.nodes, data.links, heroForces);
  const before = data.nodes.map((n) => ({ x: n.x, y: n.y }));
  const moved = (i: number): number => dist(data.nodes[i]!.x, data.nodes[i]!.y, before[i]!.x, before[i]!.y);
  return { data, L, before, moved, n: data.nodes[hub]! };
};

describe('the hero at rest', () => {
  it('stands as composed: with nothing dragged, a second of frames moves no node', () => {
    const { L, moved } = setup();
    L.frames(60);
    expect(Math.max(...ids.map(moved))).toBeLessThan(0.01);
  });
});

describe('dragging the hero\'s biggest hub 200 px (force-graph\'s own drag)', () => {
  it('pulls its direct neighbours along: its own leaves at least half as far as the hub, the median neighbour too', () => {
    const { L, moved, n } = setup();
    L.drag(n, 200, 0, 30, 30);
    expect(moved(hub)).toBeCloseTo(200, 0);
    const one = ids.filter((i) => d[i] === 1);
    for (const i of one.filter((k) => g.kind[k] === 'leaf')) expect(moved(i), `leaf ${i}`).toBeGreaterThanOrEqual(100);
    expect(median(one.map(moved))).toBeGreaterThanOrEqual(100);
  });
  it('two links away follows less than one link away', () => {
    const { L, moved, n } = setup();
    L.drag(n, 200, 0, 30, 30);
    expect(mean(ids.filter((i) => d[i] === 2).map(moved))).toBeLessThan(mean(ids.filter((i) => d[i] === 1).map(moved)) / 2);
  });
  it('pushes aside the unlinked node it lands next to (within 60 px of where the hub ends)', () => {
    const { L, data, before, n } = setup();
    const end = { x: n.x + 200, y: n.y };
    const near = ids.filter((i) => d[i]! > 2 && dist(before[i]!.x, before[i]!.y, end.x, end.y) < 60)
      .sort((a, b) => dist(before[a]!.x, before[a]!.y, end.x, end.y) - dist(before[b]!.x, before[b]!.y, end.x, end.y));
    expect(near.length).toBeGreaterThan(0);
    const k = near[0]!;
    const was = dist(before[k]!.x, before[k]!.y, end.x, end.y);
    L.drag(n, 200, 0, 30, 30);
    expect(dist(data.nodes[k]!.x, data.nodes[k]!.y, n.x, n.y)).toBeGreaterThan(was + 10);
  });
  it('after the release settles: alpha under its minimum within 5 s of frames, then no drift, and the centroid moved under 20 px', () => {
    const { L, data, n } = setup();
    const c0 = centroid(data.nodes);
    L.drag(n, 200, 0, 30, 30);
    let t = 0;
    while (L.sim.alpha() >= L.sim.alphaMin() && t < 400) { L.frame(); t++; }
    expect(t).toBeLessThan(300);
    const at = data.nodes.map((m) => ({ x: m.x, y: m.y }));
    L.frames(60);
    expect(Math.max(...data.nodes.map((m, i) => dist(m.x, m.y, at[i]!.x, at[i]!.y)))).toBeLessThan(0.5);
    const c1 = centroid(data.nodes);
    expect(dist(c0[0], c0[1], c1[0], c1[1])).toBeLessThan(20);
  });
  it('leaves the rest of the composed picture where it was: nodes more than two links away move a median under 15 px', () => {
    const { L, moved, n } = setup();
    L.drag(n, 200, 0, 30, 30);
    L.frames(300);
    expect(median(ids.filter((i) => d[i]! > 2).map(moved))).toBeLessThan(15);
  });
});
