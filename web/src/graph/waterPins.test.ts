// GRAPH-WATER pins at rest (owner #805, #808; ORBIT RULING 3; NEO4J-LOOK rules 1 to 3 and 12), measured through the real renderer (fake
// sigma that follows the camera, the real engine, one tick a frame) on the page path, on the desktop stage of a 1440 x 900 window
// (960 x 752). SCREEN px throughout (P-33). The reference layout is the one before GRAPH-WATER (drag-calm, the spacing the owner prefers, #808),
// measured with this file on that tree. WATER_DUMP=<dir> writes the screen positions (P-33 step 7). The drag pins (ORBIT RULING 5, owner
// #825, #826) are gone (D-82): how a drag's group follows is e2e/drag-follow.spec.mjs.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import type { LiveSim } from './physics';
import { createSigmaRenderer } from './sigmaRenderer';
import { defaultFocus, firstViewSync } from './sizes';
import { islandsOf } from './testing/layoutShape';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const ix = indexGraph(demo);
interface Inner { graph: { neighbors(id: string): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: LiveSim } | null; queue: unknown[] }
const inner = (r: Renderer) => r as unknown as Inner;
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;

type Disc = { x: number; y: number; r: number };
function discs(r: Renderer, rig: Rig, ids: readonly string[]): Map<string, Disc> {
  const k = Math.sqrt(rig.sigma().camState.ratio);
  return new Map(ids.map((id) => [id, { ...r.screenPos(id)!, r: (inner(r).graph.getNodeAttributes(id)['size'] as number) / k }] as const));
}

function firstFocus(): RenderModel {
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) });
}

/** Convex hull area of points (monotone chain). */
function hullArea(p: { x: number; y: number }[]): number {
  const s = [...p].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Disc | { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lo: { x: number; y: number }[] = [], hi: { x: number; y: number }[] = [];
  for (const q of s) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...s].reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2]!, hi[hi.length - 1]!, q) <= 0) hi.pop(); hi.push(q); }
  const h = [...lo.slice(0, -1), ...hi.slice(0, -1)];
  let a = 0;
  for (let i = 0; i < h.length; i++) { const u = h[i]!, v = h[(i + 1) % h.length]!; a += u.x * v.y - v.x * u.y; }
  return Math.abs(a) / 2;
}

/** Pins 1, 2, 7, 8 at rest. */
export function restPins(d: ReadonlyMap<string, Disc>, edges: readonly { src: string; dst: string }[]) {
  const all = [...d.values()];
  const xs = all.map((a) => a.x), ys = all.map((a) => a.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const cx = xs.reduce((t, v) => t + v, 0) / all.length, cy = ys.reduce((t, v) => t + v, 0) / all.length;
  const R = Math.sqrt(hullArea(all) / Math.PI);
  const inside = all.filter((a) => Math.hypot(a.x - cx, a.y - cy) <= R).length / all.length;
  let overl = 0, minGap = Infinity, minRatio = Infinity;
  const nn: number[] = [];
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    let near = Infinity;
    for (let j = 0; j < all.length; j++) {
      if (i === j) continue;
      const b = all[j]!;
      const c = Math.hypot(a.x - b.x, a.y - b.y);
      near = Math.min(near, c / (2 * a.r));
      if (j > i) {
        const g = c - a.r - b.r;
        if (g < 0) overl++;
        minGap = Math.min(minGap, g);
        minRatio = Math.min(minRatio, c / (a.r + b.r));
      }
    }
    nn.push(near);
  }
  nn.sort((a, b) => a - b);
  let under = 0;
  const ents = [...d];
  for (const e of edges) {
    const a = d.get(e.src), b = d.get(e.dst);
    if (!a || !b) continue;
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    for (const [id, c] of ents) {
      if (id === e.src || id === e.dst) continue;
      const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
      if (Math.hypot(a.x + t * dx - c.x, a.y + t * dy - c.y) < c.r) under++;
    }
  }
  return {
    n: all.length, box: [Math.round(w), Math.round(h)], aspect: +(w / h).toFixed(3), insideR: +inside.toFixed(3), R: Math.round(R),
    overlaps: overl, minGapPx: +minGap.toFixed(2), minCentreOverDiam: +minRatio.toFixed(2),
    medianNNdiam: +nn[Math.floor(nn.length / 2)]!.toFixed(2), linksOverNode: under,
  };
}

/** NEO4J spacing rule "islands at least 3 diameters apart": the edge-to-edge gap (centre distance minus both radii, screen px) between the
 * closest two nodes of each pair of different islands (connected components), in median node diameters. min = closest island pair;
 * p5 = 5th percentile of each island's gap to its nearest other island; under3 = island pairs closer than 3 diameters (of `pairs`). */
export function islandGaps(d: ReadonlyMap<string, Disc>, edges: readonly { src: string; dst: string }[]) {
  const ids = [...d.keys()];
  const isles = islandsOf(ids, edges.filter((e) => d.has(e.src) && d.has(e.dst)).map((e) => [e.src, e.dst] as const));
  const keys = [...new Set(ids.map((id) => isles.get(id)!))];
  const at = new Map(keys.map((k, i) => [k, i] as const));
  const diams = ids.map((id) => 2 * d.get(id)!.r).sort((a, b) => a - b);
  const diam = diams[Math.floor(diams.length / 2)]!;
  const n = keys.length;
  const gap = new Float64Array(n * n).fill(Infinity);
  const all = ids.map((id) => ({ ...d.get(id)!, k: at.get(isles.get(id)!)! }));
  for (let i = 0; i < all.length; i++) {
    const a = all[i]!;
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j]!;
      if (a.k === b.k) continue;
      const g = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
      const [p, q] = a.k < b.k ? [a.k, b.k] : [b.k, a.k];
      if (g < gap[p * n + q]!) gap[p * n + q] = g;
    }
  }
  const pairs: number[] = [];
  const nearest = new Array<number>(n).fill(Infinity);
  for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
    const g = gap[p * n + q]! / diam;
    pairs.push(g);
    nearest[p] = Math.min(nearest[p]!, g);
    nearest[q] = Math.min(nearest[q]!, g);
  }
  nearest.sort((a, b) => a - b);
  const r2 = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? null : +v.toFixed(2));
  return {
    islands: n, pairs: pairs.length, medianDiamPx: +diam.toFixed(2), minDiam: r2(Math.min(...pairs)),
    p5NearestDiam: r2(nearest[Math.floor(0.05 * (nearest.length - 1))]), under3: pairs.filter((g) => g < 3).length,
    medianNearestDiam: r2(nearest[Math.floor(nearest.length / 2)]), medianNearestPx: r2(nearest[Math.floor(nearest.length / 2)]! * diam),
  };
}

const dump = (name: string, d: ReadonlyMap<string, Disc>, edges: readonly { src: string; dst: string }[]) => {
  const dir = process.env['WATER_DUMP'];
  if (dir) writeFileSync(join(dir, `${name}.json`), JSON.stringify({ nodes: [...d].map(([id, v]) => [id, v.x, v.y, v.r]), edges: edges.map((e) => [e.src, e.dst]) }));
};

/** NEO4J rule 1 (ORBIT RULING 3): share of nodes whose nearest neighbour lies within 3 degrees of horizontal or vertical (chance about 7%). */
export function axisShare(d: ReadonlyMap<string, Disc>): number {
  const all = [...d.values()];
  let aligned = 0;
  for (const a of all) {
    let best = Infinity, bx = 0, by = 0;
    for (const b of all) {
      if (a === b) continue;
      const c = Math.hypot(a.x - b.x, a.y - b.y);
      if (c < best) { best = c; bx = b.x - a.x; by = b.y - a.y; }
    }
    const deg = (Math.atan2(Math.abs(by), Math.abs(bx)) * 180) / Math.PI;
    if (deg < 3 || deg > 87) aligned++;
  }
  return aligned / all.length;
}

/** NEO4J rule 3 (loose rings, not dense stars): for each hub of `hubLinks` links or more, the share of its neighbours that sit closer than
 * 1.5 diameters (centre to centre, the neighbour's drawn diameter) to another of its neighbours. The worst hub. */
export function denseHub(d: ReadonlyMap<string, Disc>, edges: readonly { src: string; dst: string }[], hubLinks = 12) {
  const nb = new Map<string, string[]>();
  for (const e of edges) { (nb.get(e.src) ?? nb.set(e.src, []).get(e.src)!).push(e.dst); (nb.get(e.dst) ?? nb.set(e.dst, []).get(e.dst)!).push(e.src); }
  let worst = 0, hub = '';
  for (const [h, leaves] of nb) {
    if (leaves.length < hubLinks || !d.has(h)) continue;
    const ls = leaves.map((l) => d.get(l)!).filter((l) => l);
    const close = ls.filter((a) => ls.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 1.5 * 2 * a.r)).length / ls.length;
    if (close > worst) { worst = close; hub = h; }
  }
  return { worst: +worst.toFixed(3), hub };
}

describe('GRAPH-WATER: the 1k lands as separate groups in a round outline, nothing touches', () => {
  let rig: Rig;
  let k1: RenderModel;
  let rest: ReturnType<typeof restPins>;
  let gaps: ReturnType<typeof islandGaps>;
  let axis = 0;
  let dense: ReturnType<typeof denseHub>;
  let landing = -1;
  let hit = 0;
  beforeAll(() => {
    rig = installRig();
    FakeSigma.followCamera = true;
    k1 = modelFor(demo, '1k');
    const ids = k1.nodes.map((n) => n.id);
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(firstFocus());
    rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
    void r.show(k1);
    for (let i = 0; i < 6000 && rig.step(); i++) {
      if (i === 0) dump('1k-first', discs(r, rig, ids), k1.edges);
      if (landing < 0 && atRest(r)) landing = i + 1;
    }
    const d = discs(r, rig, ids);
    hit = Math.min(...[...d.values()].map((v) => v.r)) + ((rig.sigma().options['settings'] as { nodePickingPadding?: number }).nodePickingPadding ?? 0);
    dump('1k', d, k1.edges);
    rest = restPins(d, k1.edges);
    gaps = islandGaps(d, k1.edges);
    axis = axisShare(d);
    dense = denseHub(d, k1.edges);
    console.log(`WATER 1k rest: ${JSON.stringify({ landing, ratio: +rig.sigma().camState.ratio.toFixed(2), axis: +axis.toFixed(3), dense, ...rest })}`);
    console.log(`WATER 1k islands apart: ${JSON.stringify(gaps)}`);
    r.destroy();
  }, 600_000);
  afterAll(() => rig.restore());

  it('pin 1, a round outline, not a rectangle: box aspect 0.85 to 1.15, 95% of nodes inside the circle of the hull\'s area (before GRAPH-WATER: 1.135, 86.7%)', () => {
    expect(rest.aspect).toBeGreaterThanOrEqual(0.85);
    expect(rest.aspect).toBeLessThanOrEqual(1.15);
    expect(rest.insideR).toBeGreaterThanOrEqual(0.95);
  });
  it('pin 2 (ORBIT RULING 3), organic: under 15% of nodes have their nearest neighbour within 3 degrees of an axis (before GRAPH-WATER: 7.3%)', () => {
    expect(axis).toBeLessThan(0.15);
  });
  it('a node is grabbable (graph-chrome 1k drag): the smallest node\'s hit area, drawn radius plus sigma\'s picking padding, is 6 px or more', () => {
    expect(hit).toBeGreaterThanOrEqual(6);
  });
});

describe('the large hub fans leave a gap at rest', () => {
  const bigHubs = ['p:W0009', 'e:W0499', 'e:W0500'];
  it.each([
    ['1k', 960, 752], ['1k', 390, 520],
    ['focus', 960, 752], ['focus', 390, 520],
  ] as const)('%s at %i stage pixels keeps the three big hub fans apart', (step, width, height) => {
    const rig = installRig();
    FakeSigma.followCamera = true;
    const bigSet = new Set(bigHubs);
    const neighbors = (id: string) => (ix.incident.get(id) ?? []).map((e) => e.src === id ? e.dst : e.src);
    const m = modelFor(demo, step, step === '1k' ? {} : {
      focus: bigHubs[0]!,
      extraIds: [...bigSet, ...bigHubs.flatMap(neighbors)],
    });
    const r = createSigmaRenderer(makeEl(width, height) as unknown as HTMLElement, { reducedMotion: false });
    try {
      void r.show(m);
      rig.pump(6000);
      const d = discs(r, rig, m.nodes.map((n) => n.id));
      const fans = bigHubs.map((id) => {
        const center = d.get(id)!;
        const spokes = neighbors(id).filter((n) => d.has(n) && !bigSet.has(n));
        expect(spokes.length).toBeGreaterThan(12);
        // The median spoke measures the body of a fan. Cross-links can run well past either fan.
        const radii = spokes.map((id) => {
          const p = d.get(id)!;
          return Math.hypot(center.x - p.x, center.y - p.y) + p.r;
        }).sort((a, b) => a - b);
        return { id, center, radius: radii[Math.floor(radii.length / 2)]! };
      });
      const gaps = fans.flatMap((a, i) => fans.slice(i + 1).map((b) =>
        [a.id, b.id, Math.hypot(a.center.x - b.center.x, a.center.y - b.center.y) - a.radius - b.radius] as const));
      console.log('WATER hub fans:', step, width, JSON.stringify(gaps));
      for (const [a, b, gap] of gaps) expect(gap, `${a} / ${b}`).toBeGreaterThanOrEqual(0);
    } finally {
      r.destroy();
      rig.restore();
    }
  });
});

it('Zorvex and its neighbours stay at the same screen coordinates on select and stationary hold', () => {
  const rig = installRig();
  FakeSigma.followCamera = true;
  const zorvex = 'p:W0009';
  const model = modelFor(demo, '1k');
  const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
  try {
    void r.show(model);
    rig.pump(6000);
    const sigma = rig.sigma();
    const drag = (sigma.options['settings'] as {
      dragPositionToAttributes(p: { x: number; y: number }, id: string): unknown;
    }).dragPositionToAttributes;
    expect(atRest(r)).toBe(true);
    const cluster = [zorvex, ...inner(r).graph.neighbors(zorvex)];
    expect(cluster.length).toBeGreaterThan(100);
    const before = cluster.map((id) => r.screenPos(id)!);
    const motion = () => Math.max(...cluster.map((id, i) => {
      const p = r.screenPos(id)!;
      return Math.hypot(p.x - before[i]!.x, p.y - before[i]!.y);
    }));
    const observe = () => {
      let max = motion();
      for (let i = 0; i < 60; i++) { rig.step(); max = Math.max(max, motion()); }
      return max;
    };
    const unrelated = model.nodes.find((n) => !cluster.includes(n.id))!.id;
    const selects = [unrelated, zorvex].map((node) => {
      sigma.emit('downNode', { node });
      sigma.emit('clickNode', { node });
      return observe();
    });
    const at = inner(r).graph.getNodeAttributes(zorvex);
    sigma.emit('downNode', { node: zorvex });
    sigma.emit('nodeDragStart', { node: zorvex });
    drag({ x: at['x'] as number, y: at['y'] as number }, zorvex);
    const hold = observe();
    sigma.emit('nodeDragEnd', { node: zorvex });
    const release = observe();
    console.log('WATER Zorvex jitter px:', JSON.stringify({ selects, hold, release }));
    expect(Math.max(...selects, hold, release)).toBeLessThan(0.01);
  } finally {
    r.destroy();
    rig.restore();
  }
}, 120_000);
