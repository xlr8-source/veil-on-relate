// PHYSICS-NEO4J-1127 (owner #702, #703): Explore's drag is force-graph's. The live view runs force-graph's own engine (forceGraphEngine.ts:
// d3-force-3d with the library's link, charge and centre forces and its decays) and its own drag (the grabbed node pinned to the pointer at
// alpha target 0.3, let go at 0); sigma only draws. What has a path to the dragged node follows by the springs (D-82: how far, ring by ring,
// is e2e/drag-follow.spec.mjs, in the browser). The bar here: the grabbed node stays under the pointer, nothing drifts once the loop has
// stopped, the camera never moves and nothing stays pinned.
// Measured through the real renderer (fake sigma, the real engine, one tick a frame) on the shipped demo world: the 1k view, and Focus on
// the worked example's company. Distances are world px (the physics' px: screen px at camera ratio 1), as in the hero's test.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import { PHYSICS, TUNE, type LiveSim } from './physics';
import { createSigmaRenderer, LIVE_MAX } from './sigmaRenderer';
import { defaultFocus, firstViewSync } from './sizes';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import { makeSyntheticGraph } from './testing/synthetic';
import type { Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
interface Inner { graph: { neighbors(id: string): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: LiveSim } | null; queue: unknown[] }
const inner = (r: Renderer) => r as unknown as Inner;
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;
const median = (xs: number[]): number => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };

interface Drag {
  hub: string;
  /** Largest distance from the pointer to the grabbed node in any frame of the drag. */
  lag: number;
  /** Median px the one-hop and the two-hop nodes moved by the release (the hub moved 200): logged, the browser test holds the bar. */
  hop1: number;
  hop2: number;
  /** Ticks from release until alpha is under its minimum and the loop stopped. */
  rest: number;
  /** Largest px any node moved over 60 frames after rest (the loop has stopped: nothing may creep). */
  drift: number;
  cameraKept: boolean;
}

/** The company of the worked example (Brindle Property Ltd): Focus is opened on it, as after the example. */
const WORKED = 'c:ZZ030010';

/** The 1k view the way the page reaches it (the first view, then the 1k step), or Focus on the worked example's company. */
function open(rig: Rig, step: 'focus' | '1k'): Renderer {
  const ix = indexGraph(demo);
  const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
  if (step === 'focus') {
    void r.show(modelFor(demo, 'focus', { focus: WORKED }));
  } else {
    const sync = firstViewSync(ix, demo);
    const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
    for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
    void r.show(modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }));
    rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
    void r.show(modelFor(demo, '1k'));
  }
  rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
  expect(atRest(r)).toBe(true);
  return r;
}

const gap = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y);

/**
 * Choose an ownership hub for the follow test. An officer or secretary with many links can get close to another node on drop,
 * but it has no ownership descendants for the drag to carry.
 */
function hubOf(r: Renderer): string {
  const g = inner(r).graph;
  const ids = inner(r).sim!.sim.nodes.map((n) => n.id);
  const shown = new Set(ids);
  const direct = new Map<string, number>();
  for (const e of demo.edges) if (e.type === 'CONTROLS' && shown.has(e.src) && shown.has(e.dst)) {
    direct.set(e.src, (direct.get(e.src) ?? 0) + 1);
  }
  const hubs = [...direct.keys()].sort((a, b) => direct.get(b)! - direct.get(a)! || g.neighbors(b).length - g.neighbors(a).length || a.localeCompare(b));
  return hubs[0]!;
}

function drag(rig: Rig, r: Renderer, id: string): Drag {
  const sg = rig.sigma();
  const camera = { ...sg.camState };
  const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
  const sim = inner(r).sim!.sim;
  const g = inner(r).graph;
  /** Where sigma draws every node, world px. */
  const drawn = () => new Map(sim.nodes.map((n) => { const a = g.getNodeAttributes(n.id); return [n.id, { x: a['x'] as number, y: a['y'] as number }] as const; }));
  const start = drawn();
  const hop1 = new Set(g.neighbors(id));
  const hop2 = new Set<string>();
  for (const n of hop1) for (const m of g.neighbors(n)) if (m !== id && !hop1.has(m)) hop2.add(m);
  const s0 = start.get(id)!;
  const [ux, uy] = [1, 0];
  // a hand's drag: 200 px over half a second, held there half a second, then let go
  sg.emit('nodeDragStart', { node: id });
  let lag = 0;
  for (let i = 1; i <= 60; i++) {
    const t = 200 * Math.min(1, i / 30);
    const p = { x: s0.x + ux * t, y: s0.y + uy * t };
    dragPositionToAttributes(p, id);
    rig.step();
    // within the click's reach (6 screen px, a hand's jitter) the node is clicked, not dragged (clickCalm.test.ts): the lag counts from the frame past it
    if (gap(p, s0) >= 6 * sg.camState.ratio) lag = Math.max(lag, gap(drawn().get(id)!, p));
  }
  const up = drawn();
  const moved = (n: string) => gap(up.get(n)!, start.get(n)!);
  sg.emit('nodeDragEnd', { node: id });
  let rest = 0;
  while (rig.step() && rest < 3000) rest++;
  const still = drawn();
  for (let i = 0; i < 60; i++) rig.step();
  const later = drawn();
  let drift = 0;
  for (const [n, p] of later) drift = Math.max(drift, gap(p, still.get(n)!));
  return {
    hub: id, lag, hop1: median([...hop1].map(moved)), hop2: median([...hop2].map(moved)), rest, drift,
    cameraKept: JSON.stringify(sg.camState) === JSON.stringify(camera),
  };
}

describe('Explore runs the textbook d3 engine (owner #938)', () => {
  let rig: Rig;
  beforeAll(() => { rig = installRig(); });
  afterAll(() => rig.restore());
  it('the live view has the forces of d3\'s disjoint example (link, charge, x, y: nothing of our own), d3\'s cooling and the tuned friction', () => {
    const r = open(rig, 'focus');
    const sim = inner(r).sim!.sim.sim as unknown as { force(n: string): unknown; alphaDecay(): number; velocityDecay(): number };
    for (const name of ['link', 'charge', 'x', 'y']) expect(sim.force(name), name).toBeTruthy();
    for (const name of ['center', 'collide', 'hubs', 'clear', 'hubSpacing', 'apart']) expect(sim.force(name), name).toBeFalsy();
    expect(sim.alphaDecay()).toBeCloseTo(1 - Math.pow(0.001, 1 / 300), 10);
    expect(sim.velocityDecay()).toBe(TUNE.velocityDecay);
    r.destroy();
  });
});

for (const step of ['1k', 'focus'] as const) {
  describe(`dragging the biggest hub of the ${step} view 200 px (force-graph's drag)`, () => {
    let rig: Rig;
    let d: Drag;
    let pinned = -1;
    beforeAll(() => {
      rig = installRig();
      FakeSigma.followCamera = true;
      const r = open(rig, step);
      d = drag(rig, r, hubOf(r));
      pinned = inner(r).sim!.sim.nodes.filter((n) => n.fx != null || n.fy != null).length;
      r.destroy();
      console.log(`PHYSICS-NEO4J ${step} drag measures: ${JSON.stringify(d)}`);
    }, 600_000);
    afterAll(() => rig.restore());

    it('the grabbed node stays under the pointer in every frame (lag under 2 px)', () => {
      expect(d.lag).toBeLessThan(2);
    });
    it('once the loop has stopped after the release, nothing drifts', () => {
      expect(d.drift).toBeLessThan(0.5);
    });
    it('the camera never moves and nothing stays pinned', () => {
      expect(d.cameraKept).toBe(true);
      expect(pinned).toBe(0);
    });
  });
}

// REVIEW-PHYSICS-LIB-1128 SHOULD-4: above the live limit (LIVE_MAX, 1,200 nodes: the 10k and All steps) nothing runs. A drag moves only the
// grabbed node, by sigma's own drag (the renderer hands it the pointer's position), and the camera stays.
describe('dragging a node of a view over 1,200 nodes (10k): only that node moves, the camera stays', () => {
  let rig: Rig;
  beforeAll(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterAll(() => rig.restore());
  it('no simulation; sigma is handed each pointer position for the grabbed node; no other node moves; the camera is kept', () => {
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
    // OWNER-998: the shipped demo (800 nodes) fits under LIVE_MAX, so no view of it is over it; this premise is a synthetic file of 2,000 nodes
    const m = modelFor(makeSyntheticGraph(2000, 5), '10k');
    void r.show(m);
    rig.pump(6000, () => inner(r).queue.length === 0 && rig.frames.length === 0);
    expect(m.nodes.length).toBeGreaterThan(LIVE_MAX);
    expect(inner(r).sim).toBeNull();
    const g = inner(r).graph;
    const at = () => new Map(m.nodes.map((n) => { const a = g.getNodeAttributes(n.id); return [n.id, [a['x'] as number, a['y'] as number]] as const; }));
    const before = at();
    const sg = rig.sigma();
    const camera = JSON.stringify(sg.camState);
    const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
    const id = [...m.degrees].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
    const [x0, y0] = before.get(id)!;
    sg.emit('nodeDragStart', { node: id });
    for (let i = 1; i <= 30; i++) {
      const p = { x: x0 + 5 * i, y: y0 };
      expect(dragPositionToAttributes(p, id)).toEqual(p);
      rig.step();
    }
    sg.emit('nodeDragEnd', { node: id });
    rig.pump(600, () => rig.frames.length === 0);
    const after = at();
    const moved = [...after].filter(([n, [x, y]]) => n !== id && (x !== before.get(n)![0] || y !== before.get(n)![1])).length;
    expect(moved).toBe(0);
    expect(inner(r).sim).toBeNull();
    expect(JSON.stringify(sg.camState)).toBe(camera);
    r.destroy();
  });
});

describe('a drag while the view is still settling (D-39: the camera never moves by itself)', () => {
  let rig: Rig;
  beforeAll(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterAll(() => rig.restore());
  it('a grab cancels the fit the view would make at rest: the camera does not move from the grab to rest', () => {
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(modelFor(demo, '1k'));
    rig.pump(60); // a second into the settle, as a reader grabs a node of the fresh picture
    expect(atRest(r)).toBe(false);
    const sg = rig.sigma();
    const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
    const id = hubOf(r);
    const a = inner(r).graph.getNodeAttributes(id);
    const camera = JSON.stringify(sg.camState);
    sg.emit('nodeDragStart', { node: id });
    for (let i = 1; i <= 30; i++) { dragPositionToAttributes({ x: (a['x'] as number) + 5 * i, y: a['y'] as number }, id); rig.step(); }
    sg.emit('nodeDragEnd', { node: id });
    rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
    expect(atRest(r)).toBe(true);
    expect(JSON.stringify(sg.camState)).toBe(camera);
    r.destroy();
  });
});
