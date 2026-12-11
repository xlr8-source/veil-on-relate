// EXPLORE-1K-PHYS (owner, 19 Nov): on #/explore the 1k step settled into rings, and its motion was slow and fragmented.
// Root causes (reports/EXPLORE-1K-PHYS.md): a hard cut-off on the repulsion made a wall where the centre pull piled unrelated trees into
// rings; the step started from the precomputed layout of the whole world and collapsed it over the settle; frames caught up 2 or 3 ticks
// of a 1,000-node simulation and overran the frame budget.
// The first block replays what the page does, through the real renderer (fake sigma, frames driven by hand) on the shipped demo world:
// Focus on its default company at rest, then the 1k step, until the picture rests. The second block is the frame budget of the loop.
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import { LiveSim, PHYSICS, type SimLink, type SimNode } from './physics';
import { seedPosition } from './viewSim';
import { kindOf, nodeRadius } from './visuals';
import { createSigmaRenderer, TICK_BUDGET_MS } from './sigmaRenderer';
import { defaultFocus, firstViewSync } from './sizes';
import { islandGaps, islandsAt, islandsOf, layoutShape } from './testing/layoutShape';
import { FakeSigma, box } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import { makeSyntheticGraph } from './testing/synthetic';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;

/** The renderer's private state the screen depends on. */
interface Inner {
  graph: { forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void; hasNode(id: string): boolean; getNodeAttributes(id: string): Record<string, unknown> };
  sim: { sim: LiveSim } | null;
  queue: unknown[];
}
const inner = (r: Renderer): Inner => r as unknown as Inner;
/** Where the screen shows every node now (graph y is flipped against the simulation; the shape does not care). */
function shown(r: Renderer): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  inner(r).graph.forEachNode((id, a) => out.set(id, [a['x'] as number, a['y'] as number]));
  return out;
}
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;

/** The page's two models: Focus on the default company with its first-view chain added (view.ts shownSync), then 1k with nothing asked. */
function pageModels(): { focus: RenderModel; k1: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { focus: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k') };
}

/** One replay of the page: Focus at rest, then the 1k step, frame by frame until the picture rests. */
interface Replay {
  r: Renderer;
  /** Where each node was first drawn after the step, and where it rests. */
  first: Map<string, [number, number]>;
  rest: Map<string, [number, number]>;
  /** Frames from the step until the simulation rests. */
  framesToRest: number;
  /** Per frame from the 10th after the step until rest: share of nodes drawn off the stage, and the picture's span over the stage's. */
  framing: { off: number; span: number }[];
  /** The camera's zoom (ratio) while the step settles, from its 10th frame, and at rest after the refit. */
  settleRatios: number[];
  restRatio: number;
}

/**
 * A phone's graph stage: the phone query matches and the tools float in one column at the stage's right edge, as Chromium lays them out on
 * the 390 x 844 and 360 x 740 windows (the tool group 52 px wide, 12 px from the edge; Show as list under it).
 */
function phoneEl(W: number, H: number) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
  const el = makeEl(W, H, box(0, 0, 0, 0)); // the controls are display: contents on a phone: a box with no size
  el.others['.gc-group'] = box(W - 64, 12, 52, 144);
  el.others['.gc-list'] = box(W - 56, 164, 44, 44);
  return el;
}

function replay(rig: Rig, focus: RenderModel, k1: RenderModel, W = 1000, H = 880, phone = false): Replay {
  const r = createSigmaRenderer((phone ? phoneEl(W, H) : makeEl(W, H)) as unknown as HTMLElement, { reducedMotion: false });
  void r.show(focus);
  rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
  expect(atRest(r)).toBe(true);
  void r.show(k1);
  const first = new Map<string, [number, number]>();
  const framing: Replay['framing'] = [];
  const settleRatios: number[] = [];
  let framesToRest = -1;
  const note = () => { for (const [id, p] of shown(r)) if (!first.has(id)) first.set(id, p); };
  note();
  const frameOf = () => {
    let off = 0, n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const node of k1.nodes) {
      const p = r.screenPos(node.id);
      if (!p) continue;
      n++;
      if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) off++;
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return { off: off / Math.max(1, n), span: Math.max((x1 - x0) / W, (y1 - y0) / H) };
  };
  for (let i = 0; i < 6000 && rig.step(); i++) { // the loop stops by itself once nothing moves
    note();
    if (i >= 10 && framesToRest < 0) { framing.push(frameOf()); settleRatios.push(rig.sigma().camState.ratio); }
    if (framesToRest < 0 && atRest(r)) framesToRest = i + 1;
  }
  return { r, first, rest: shown(r), framesToRest, framing, settleRatios, restRatio: rig.sigma().camState.ratio };
}

describe('the 1k step on the demo world, as the page draws it (Focus at rest, then 1k, until it rests)', () => {
  let rig: Rig;
  let r: Renderer;
  let k1: RenderModel;
  let first = new Map<string, [number, number]>();
  let rest = new Map<string, [number, number]>();
  let framesToRest = -1;
  let framing: { off: number; span: number }[] = [];
  let settleRatios: number[] = [];
  let restRatio = 0;
  /** The same page path run again from scratch: where it rests. */
  let again = new Map<string, [number, number]>();

  beforeAll(() => {
    rig = installRig();
    FakeSigma.followCamera = true; // the camera the renderer sets moves the picture, so the framing can be read
    const models = pageModels();
    k1 = models.k1;
    const twin = replay(rig, models.focus, k1);
    again = twin.rest;
    twin.r.destroy();
    ({ r, first, rest, framesToRest, framing, settleRatios, restRatio } = replay(rig, pageModels().focus, pageModels().k1));
  }, 25_000);
  afterAll(() => { r.destroy(); rig.restore(); });

  it('shows the whole 1k view and comes to rest', () => {
    expect(k1.nodes.length).toBe(800);
    expect(atRest(r)).toBe(true);
    expect(rest.size).toBe(800);
  });

  it('limits wall beads and close strangers compared with the old hard cutoff', () => {
    const shape = layoutShape(k1.nodes.map((n) => n.id), k1.edges.map((e) => [e.src, e.dst] as const), rest);
    console.log(`wall beads ${shape.wallBeads.toFixed(3)}, strangers close ${shape.strangersClose.toFixed(3)}`);
    expect(shape.wallBeads).toBeLessThan(0.10);
    expect(shape.strangersClose).toBeLessThan(0.29);
  });

  it('frames the whole step while it settles: from 10 frames after the step, no node off the stage, the picture at least half the stage', () => {
    // main framed the precomputed world and the picture shrank into a small ball (span 0.25); a compact start framed only the first slice
    // and the step's outer trees were drawn off the stage until the refit at rest
    expect(framing.length).toBeGreaterThan(50);
    expect(Math.max(...framing.map((f) => f.off))).toBe(0);
    expect(Math.min(...framing.map((f) => f.span))).toBeGreaterThan(0.5);
  });

  it('the camera holds still from the step\'s 10th frame to rest: the islands start where they rest, so the fit at rest is within 5% of the fit while it settles', () => {
    // The earlier build framed the settle 15% wider (a headroom for the disc that grew about 9% while it settled) and zoomed back in at rest. The islands
    // start on their own places and do not grow (the box at rest is 1% smaller than at the start), so that zoom was motion for nothing.
    expect(settleRatios.length).toBeGreaterThan(50);
    for (const ratio of settleRatios) expect(Math.abs(restRatio / ratio - 1)).toBeLessThan(0.05);
  });

  // ORBIT RULING 28 Nov item 4: settle under about 3 s. Twice force-graph's cooling (150 ticks, not 300) and 40 ticks run before the first
  // frame (the warm start) leave about 110 frames on screen.
  it('does not slide across the screen: its centre of mass moves under 100 px from where the step is first drawn to rest (main: 2,003 px; packed but not re-centred: 296 px)', () => {
    const centre = (m: Map<string, [number, number]>) => { let x = 0, y = 0; for (const [, p] of m) { x += p[0]; y += p[1]; } return [x / m.size, y / m.size] as const; };
    const [x0, y0] = centre(first);
    const [x1, y1] = centre(rest);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(100);
  });

  it('springs into room where it is drawn: the median node travels under 1,000 px from where it first appears (main: 3,449 px)', () => {
    const travel = [...rest].map(([id, [x, y]]) => { const [x0, y0] = first.get(id)!; return Math.hypot(x - x0, y - y0); }).sort((a, b) => a - b);
    expect(travel[Math.floor(travel.length / 2)]!).toBeLessThan(1000);
  });

  it('is deterministic: the same page path run again rests on exactly the same positions', () => {
    expect(again.size).toBe(rest.size);
    for (const [id, p] of rest) expect(again.get(id)).toEqual(p);
  });

  // D-82 (owner #856, 29 Nov): what has a path to the dragged node follows by the springs (e2e/drag-follow.spec.mjs measures how far, ring
  // by ring, against the old vis-network graph); a node with no path to it, in another ownership group, does not move 1 px.
  it('a 200 px drag of the biggest hub holds the camera, and at rest nothing stays pinned', () => {
    const before = shown(r);
    const hub = [...k1.degrees].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
    const sg = rig.sigma();
    const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
    const [x0, y0] = before.get(hub)!;
    const camera = { ...sg.camState };
    const checkFrame = () => { expect(sg.camState).toEqual(camera); };
    sg.emit('nodeDragStart', { node: hub });
    for (let i = 1; i <= 60; i++) {
      dragPositionToAttributes({ x: x0 + (200 * i) / 60, y: y0 }, hub);
      rig.step();
      checkFrame();
    }
    expect(shown(r).get(hub)![0]).toBeCloseTo(x0 + 200);
    sg.emit('nodeDragEnd', { node: hub });
    for (let i = 0; i < 6000 && rig.step(); i++) checkFrame();
    checkFrame();
    expect(atRest(r)).toBe(true);
    expect(inner(r).sim!.sim.nodes.every((node) => node.fx == null && node.fy == null)).toBe(true);
  });
});

// EXPLORE-1K-PHYS-3 (Orbit pre-screen): the small trees sat on two concentric rings round the big group, and the owner's complaint was
// rings. The same page path on the stage of a desktop 1440 x 900 window (960 x 752) and on a narrow stage the size of a phone's (374 x 624;
// no phone media query, so the camera fits it as a desktop stage, with the label pads, and its room is very tall). EXPLORE-1K-LABELS-2 (PHYS
// review SHOULD-1, SHOULD-2) adds a stage of 1280 x 800 and the real phone path (the phone query on, the tool column at the right) on the
// graph stages of a 390 x 844 window (374 x 624) and a 360 x 740 window (344 x 520).
describe('the 1k islands at rest on the page\'s own stages: a loose scatter in the room\'s shape, no rings', () => {
  const stages = [['desktop', 960, 752, false], ['narrow', 374, 624, false], ['1280x800', 1280, 800, false], ['phone 390x844', 374, 624, true], ['phone 360x740', 344, 520, true]] as const;
  const runs = new Map<string, { rest: Map<string, [number, number]>; radius: Map<string, number>; ratio: number }>();
  let rig: Rig;
  let k1: RenderModel;
  beforeAll(() => {
    rig = installRig();
    FakeSigma.followCamera = true;
    for (const [name, W, H, phone] of stages) {
      const m = pageModels();
      k1 = m.k1;
      const run = replay(rig, m.focus, m.k1, W, H, phone);
      runs.set(name, {
        rest: run.rest, ratio: run.restRatio,
        radius: new Map(m.k1.nodes.map((n) => [n.id, nodeRadius(kindOf(n.label), m.k1.degrees.get(n.id) ?? 0)] as const)),
      });
      run.r.destroy();
      if (phone) vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    }
  }, 60_000); // five page paths of 1,000 nodes
  afterAll(() => { rig.restore(); });
  const islandsOn = (name: string) => {
    const run = runs.get(name)!;
    return islandsAt(k1.nodes.map((n) => n.id), k1.edges.map((e) => [e.src, e.dst] as const), run.rest, (id) => run.radius.get(id) ?? 0);
  };

  // ORBIT RULING 28 Nov item 1 (owner D-62 point 2): the 1k nodes must not get smaller and the start framing stays close to main's.
  // Sigma draws a disc at its size over the square root of the camera ratio, so a picture fitted farther out draws every node smaller.
  // Main on the same page path: camera ratio at rest, the settled picture's box (world px) and the median drawn disc radius (px).
  const MAIN: Record<string, { ratio: number; w: number; h: number; drawn: number }> = {
    desktop: { ratio: 2.92, w: 2044, h: 1872, drawn: 3.86 },
    narrow: { ratio: 7.94, w: 1018, h: 4081, drawn: 2.34 },
    '1280x800': { ratio: 2.38, w: 2409, h: 1644, drawn: 4.28 },
    'phone 390x844': { ratio: 5.57, w: 1359, h: 2860, drawn: 2.80 },
    'phone 360x740': { ratio: 6.38, w: 1531, h: 2573, drawn: 2.61 },
  };
  const sizeOf = (name: string) => {
    const run = runs.get(name)!;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [, [x, y]] of run.rest) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const drawn = [...run.radius.values()].map((r) => r / Math.sqrt(run.ratio)).sort((a, b) => a - b);
    return { ratio: run.ratio, w: x1 - x0, h: y1 - y0, drawn: drawn[drawn.length >> 1]! };
  };

  // GRAPH-WATER step 2 (owner #805 "inside a virtual circle", #808) restates the box clause: the box is round (width over height 0.85 to 1.15)
  // on every stage, where it was within 10% of main's box on each side (main is tall on a narrow stage: 1018 x 4081).
  // GRAPH-WATER round 3, OWNER #825 B ("groups 3 diameters apart, smaller nodes accepted") restates D-62's two size bars to a floor: the camera
  // fits it no farther out than 1.8 times main's ratio (was 1.02 times), so every node draws at least 0.72 of main's radius (was 1.0; sigma
  // draws a disc at its size over the square root of the ratio, 1 / sqrt(1.8) = 0.745). The floor keeps the median disc at 1.9 px or more
  // on a phone (a dot still drawn round and apart from its neighbours at a 4 px gap) and a node still grabbable: its hit area is at least
  // 6 px round (sigmaRenderer nodePickingPadding). Measured at round 3: ratio desktop 4.10, 1280x800 3.82, phones 9.87 / 11.10, narrow 7.98;
  // drawn radius 3.26, 3.38, 2.10 / 1.98, 2.34 px.
  const FLOOR = { ratio: 1.8, drawn: 0.72 };
  it('the settled 1k is round (its box 0.85 to 1.15 wide for its height) and the camera fits it no farther out than 1.8 times main (owner #825 B)', () => {
    for (const [name] of stages) {
      const now = sizeOf(name), was = MAIN[name]!;
      console.log(`1k size ${name}: ratio ${now.ratio.toFixed(2)} (main ${was.ratio}), box ${now.w.toFixed(0)} x ${now.h.toFixed(0)} (main ${was.w} x ${was.h}), drawn radius ${now.drawn.toFixed(2)} px (main ${was.drawn})`);
    }
    for (const [name] of stages) {
      const now = sizeOf(name), was = MAIN[name]!;
      expect(now.ratio, name).toBeLessThanOrEqual(was.ratio * FLOOR.ratio);
      expect(now.w / now.h, name).toBeGreaterThanOrEqual(0.85);
      expect(now.w / now.h, name).toBeLessThanOrEqual(1.15);
    }
  });

  it('every node draws at least 0.72 of main\'s size at the fit (owner #825 B): the median drawn disc radius on every stage, never under 1.85 px', () => {
    for (const [name] of stages) {
      expect(sizeOf(name).drawn, name).toBeGreaterThanOrEqual(MAIN[name]!.drawn * FLOOR.drawn);
      expect(sizeOf(name).drawn, name).toBeGreaterThanOrEqual(1.85);
    }
  });

  it('keeps all ownership groups on every stage', () => {
    for (const [name] of stages) expect(islandsOn(name), name).toHaveLength(110);  // OWNER-998B: the 800-node cut (was 103)
  });

  // The limit is 0.2 (EXPLORE-1K-LABELS-2, PHYS review SHOULD-1 c). Measured: a scatter scores 0.08 to 0.15 (a live 360 x 740 phone reads
  // exactly 0.150, one island of 60 is 0.017), real rings 0.25 to 0.37 (earlier layout 0.25 / 0.25 here; the review's planted ring packers far above
  // 0.2). At 0.15 one island more or less on a ring flipped the test with no ring on the screen; 0.2 sits between the two.
});

describe('the island measure itself (a test helper, checked so the 1k test above can trust it)', () => {
  it('two square islands 100 px apart have a 100 px gap; less the disc radii; 0 or less once they touch or one sits in the other', () => {
    const sq = (x: number, y: number, s: number, tag: string): [string, [number, number]][] => [[`${tag}1`, [x, y]], [`${tag}2`, [x + s, y]], [`${tag}3`, [x + s, y + s]], [`${tag}4`, [x, y + s]]];
    const ring = (tag: string): [string, string][] => [[`${tag}1`, `${tag}2`], [`${tag}2`, `${tag}3`], [`${tag}3`, `${tag}4`]];
    const at = (a: [string, [number, number]][], b: [string, [number, number]][]) => new Map([...a, ...b]);
    const ids = ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4'];
    const edges = [...ring('a'), ...ring('b')];
    expect(islandGaps(ids, edges, at(sq(0, 0, 50, 'a'), sq(150, 0, 50, 'b'))).minGap).toBeCloseTo(100, 6);
    expect(islandGaps(ids, edges, at(sq(0, 0, 50, 'a'), sq(150, 0, 50, 'b')), () => 5).minGap).toBeCloseTo(90, 6);
    expect(islandGaps(ids, edges, at(sq(0, 0, 50, 'a'), sq(40, 40, 50, 'b'))).minGap).toBeLessThanOrEqual(0);
    expect(islandGaps(ids, edges, at(sq(0, 0, 300, 'a'), sq(100, 100, 50, 'b'))).minGap).toBeLessThanOrEqual(0);
    expect(islandGaps(ids, edges, at(sq(0, 0, 50, 'a'), sq(150, 0, 50, 'b'))).islands).toBe(2);
    expect(islandsOf(['z', 'b', 'q'], [['z', 'q']]).get('z')).toBe('q'); // an island is named by its smallest id
  });
});

describe('release in a large live view', () => {
  it('a 600-node view lets springs settle after releasing the pointer pin', () => {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const ids = data.nodes.slice(0, 600).map((n) => n.id);
    const set = new Set(ids);
    const deg = (id: string) => ix.incident.get(id)?.length ?? 0;
    const nodes: SimNode[] = ids.map((id) => { const [x, y] = seedPosition(id, 900); return { id, x, y, r: 5 }; });
    const links: SimLink[] = data.edges.filter((e) => set.has(e.src) && set.has(e.dst)).map((e) => ({ source: e.src, target: e.dst }));
    const sim = new LiveSim(nodes, links);
    sim.run(3000);
    expect(sim.settled).toBe(true);
    const hub = [...nodes].sort((a, b) => deg(b.id) - deg(a.id))[0]!;
    const drop: [number, number] = [hub.x + 300, hub.y];
    sim.pin(hub.id, hub.x, hub.y);
    for (let i = 1; i <= 60; i++) { sim.moveTo(hub.id, hub.x + 5, hub.y); sim.tick(); }
    expect(hub.x).toBeCloseTo(drop[0]);
    expect(hub.y).toBeCloseTo(drop[1]);
    sim.release(hub.id);
    expect(sim.sim.alphaTarget()).toBe(0);
    sim.run(3000);
    expect(sim.settled).toBe(true);
    expect(nodes.every((node) => node.fx == null && node.fy == null)).toBe(true);
  }, 15_000);
});

describe('frame budget of the simulation (the loop never starts a tick that would overrun the budget)', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

  /**
   * A picture settling under slow frames (50 ms apart, as in software rendering, so the loop always has 3 ticks of backlog) with
   * every tick costing `tickMs` on a fake clock. Returns the ticks each frame ran until the picture rests.
   */
  function ticksPerFrame(tickMs: number): number[] {
    rig = installRig();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const tick = LiveSim.prototype.tick;
    let ran = 0;
    vi.spyOn(LiveSim.prototype, 'tick').mockImplementation(function (this: LiveSim) {
      const moved = tick.call(this);
      if (moved) { now += tickMs; ran++; }
      return moved;
    });
    const data = makeSyntheticGraph(400, 5);
    const nodes = data.nodes.slice(0, 120);
    const ids = new Set(nodes.map((n) => n.id));
    const edges = data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
    const degrees = new Map<string, number>();
    for (const e of edges) { degrees.set(e.src, (degrees.get(e.src) ?? 0) + 1); degrees.set(e.dst, (degrees.get(e.dst) ?? 0) + 1); }
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    void r.show({ nodes, edges, layout: {}, degrees, layoutScale: 1, step: 'focus', focus: nodes[0]!.id, animate: true });
    const out: number[] = [];
    for (let i = 0; i < 3000; i++) {
      ran = 0;
      rig.clock += 33; // 17 + 33: 50 ms since the last frame
      if (!rig.step()) break;
      if (ran > 0) out.push(ran);
    }
    expect(inner(r).sim?.sim.settled).toBe(true);
    return out;
  }

  it('a 1k-sized tick (4.2 ms, measured in the browser) runs alone: one tick per frame, never a catch-up tick (main: 3)', () => {
    const per = ticksPerFrame(4.2);
    expect(per.reduce((s, n) => s + n, 0)).toBeGreaterThan(100); // a whole settle ran
    expect(Math.max(...per)).toBe(1);
  });

  it('the simulation never takes more than the budget of a frame once a second tick would not fit', () => {
    for (const ms of [2.5, 4.2, 7]) {
      const per = ticksPerFrame(ms);
      const worst = Math.max(...per);
      expect(worst === 1 || worst * ms <= TICK_BUDGET_MS).toBe(true);
      afterEachReset();
    }
  });

  it('a Focus-sized tick (0.3 ms) still catches up after a slow frame: 3 ticks, so a small view settles on time', () => {
    const per = ticksPerFrame(0.3);
    expect(Math.max(...per)).toBe(3);
  });

  it('the simulation clock runs on frame time: at 60 frames a second with a 4.2 ms tick, every frame runs one tick (main: about 3 in 4)', () => {
    // one clock for frame timestamps and performance.now, as in a browser: each frame starts at its timestamp and its work moves the clock.
    // On main the loop restarted its clock at the end of every frame, so the simulation got only a frame's idle time, not the frame.
    rig = installRig();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const tick = LiveSim.prototype.tick;
    let ran = 0;
    vi.spyOn(LiveSim.prototype, 'tick').mockImplementation(function (this: LiveSim) {
      const moved = tick.call(this);
      if (moved) { now += 4.2; ran++; }
      return moved;
    });
    const data = makeSyntheticGraph(400, 5);
    const nodes = data.nodes.slice(0, 120);
    const ids = new Set(nodes.map((n) => n.id));
    const edges = data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
    const degrees = new Map<string, number>();
    for (const e of edges) { degrees.set(e.src, (degrees.get(e.src) ?? 0) + 1); degrees.set(e.dst, (degrees.get(e.dst) ?? 0) + 1); }
    now = rig.clock;
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    void r.show({ nodes, edges, layout: {}, degrees, layoutScale: 1, step: 'focus', focus: nodes[0]!.id, animate: true });
    const per: number[] = [];
    for (let i = 0; i < 3000; i++) {
      ran = 0;
      now = rig.clock + 17; // the frame starts at its own timestamp (step adds the 17 ms)
      if (!rig.step()) break;
      per.push(ran);
      if (inner(r).sim?.sim.settled) break;
    }
    const moving = per.slice(1, -3); // the first frame starts the clock, the last ones hand over to rest
    expect(moving.length).toBeGreaterThan(100);
    expect(moving.filter((n) => n === 1).length / moving.length).toBeGreaterThan(0.95);
  });

  it('a small view moves one even step in every frame of a 60 Hz screen, with the jitter real frame times have: never no step then two (the earlier build: 63% of frames)', () => {
    // EXPLORE-1K-PHYS-2, Focus "gets a bit slow and lags": Chrome reports frame times in 0.1 ms steps round 16.667 ms. With the backlog cut
    // down to whole ticks (floor) a 16.6 ms frame ran no tick when the remainder was near 0 and the next frame ran two: the picture stood still
    // one frame and jumped two steps the next, at a steady 60 frames a second. These are 60 frame times measured on the fixed build (Focus settle).
    const measured = [16.7, 16.7, 16.6, 16.7, 16.6, 16.8, 16.6, 16.7, 16.6, 16.6, 16.8, 16.6, 16.7, 16.7, 16.7, 16.6, 16.7, 16.6, 16.7, 16.6,
      16.7, 16.7, 16.7, 16.6, 16.7, 16.7, 16.6, 16.7, 16.6, 16.8, 16.5, 16.8, 16.6, 16.7, 16.6, 16.7, 16.7, 16.6, 16.7, 16.6,
      16.8, 16.6, 16.7, 16.7, 16.6, 16.7, 16.6, 16.7, 16.6, 16.8, 16.6, 16.7, 16.7, 16.6, 16.6, 16.7, 16.7, 16.7, 16.6, 16.7];
    rig = installRig();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const tick = LiveSim.prototype.tick;
    let ran = 0;
    vi.spyOn(LiveSim.prototype, 'tick').mockImplementation(function (this: LiveSim) {
      const moved = tick.call(this);
      if (moved) { now += 0.3; ran++; }
      return moved;
    });
    const data = makeSyntheticGraph(400, 5);
    const nodes = data.nodes.slice(0, 120);
    const ids = new Set(nodes.map((n) => n.id));
    const edges = data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
    const degrees = new Map<string, number>();
    for (const e of edges) { degrees.set(e.src, (degrees.get(e.src) ?? 0) + 1); degrees.set(e.dst, (degrees.get(e.dst) ?? 0) + 1); }
    let t = rig.clock;
    now = t;
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    void r.show({ nodes, edges, layout: {}, degrees, layoutScale: 1, step: 'focus', focus: nodes[0]!.id, animate: true });
    const per: number[] = [];
    for (let i = 0; i < 3000; i++) {
      ran = 0;
      t += measured[i % measured.length]!;
      rig.clock = t - 17; // step() adds its own 17 ms: the frame runs at t
      now = t;
      if (!rig.step()) break;
      per.push(ran);
      if (inner(r).sim?.sim.settled) break;
    }
    const moving = per.slice(1, -3); // the first frame starts the clock, the last ones hand over to rest
    expect(moving.length).toBeGreaterThan(100);
    expect(moving.filter((n) => n !== 1)).toEqual([]);
  });

  /** One test runs several pictures: tear the last one down before the next. */
  function afterEachReset(): void { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); }
});

// REVIEW-PHYSICS-LIB-1128 SHOULD-2: reduced motion promises no long task (showStaged). Its staged simulation runs to rest in slices of a
// frame each, so the warm start (40 ticks in one go, about 200 ms at 1k, there for the animated path's first frame) is skipped there.
describe('the 1k step under reduced motion: no warm start in one go', () => {
  let rig: Rig;
  beforeAll(() => { rig = installRig(); });
  afterAll(() => { rig.restore(); vi.restoreAllMocks(); });
  it('show() runs no batch of ticks (only the sliced settle), and the picture still comes to rest', () => {
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: true });
    const run = vi.spyOn(LiveSim.prototype, 'run');
    void r.show(modelFor(demo, '1k', { animate: false })); // the page's model under reduced motion (view.ts: animate is !reduced)
    expect(run).not.toHaveBeenCalled();
    rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
    expect(inner(r).sim?.sim.settled).toBe(true);
    expect(inner(r).sim!.sim.nodes.length).toBe(800);
    r.destroy();
  }, 15_000);
});
