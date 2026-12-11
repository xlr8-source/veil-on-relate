// E10: drag a node and its links and neighbours follow, wobble, then the layout settles and rests (the feel of Neo4j Browser). Measured on
// the sample world with the real renderer (fake sigma, real d3-force). Zoom and pan never start the simulation; reduced motion shows final
// positions only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const data = graph as unknown as GraphData;
/** The settle threshold: a node moving less than this many px in a frame is at rest. */
export const SETTLE_SPEED_PX = 0.15;
/** The settle time, in frames at 60 Hz, from letting go to every node below the threshold for good (2 s; measured 39 frames). */
export const SETTLE_FRAMES = 180;

let rig: Rig;
let r: Renderer | null = null;
beforeEach(() => { rig = installRig(); });
afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

interface Inner { graph: { nodes(): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: { settled: boolean; alpha: number; ticks: number; nodes: { id: string; fx?: number | null }[] } } | null; dragSim: unknown; queue: unknown[] }
const inner = () => r as unknown as Inner;
const pos = (): Map<string, [number, number]> => new Map(inner().graph.nodes().map((id) => { const a = inner().graph.getNodeAttributes(id); return [id, [a['x'] as number, -(a['y'] as number)] as [number, number]]; }));
const sigma = () => FakeSigma.made.at(-1)!;
const drag = (node: string, to: [number, number]) => (sigma().options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown }).dragPositionToAttributes({ x: to[0], y: -to[1] }, node);

function openAtRest(reduced = false): void {
  r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: reduced });
  void r.show(modelFor(data, 'focus', { animate: !reduced }));
  rig.pump(20000, () => rig.frames.length === 0);
  expect(inner().sim!.sim.settled).toBe(true);
}

const DRAGGED = 'p:P501';
const NEIGHBOUR = 'c:ZZ000502'; // linked to the dragged node by r:501

describe('dragging a node (E10)', () => {
  it('keeps the camera position and ratio unchanged from pointer down through settle', () => {
    openAtRest();
    const camera = { ...sigma().camState };
    const target = sigma().lastCameraTarget ? { ...sigma().lastCameraTarget } : null;
    const from = pos().get(DRAGGED)!;
    sigma().emit('nodeDragStart', { node: DRAGGED });
    for (let i = 1; i <= 25; i++) { drag(DRAGGED, [from[0] + i * 8, from[1]]); rig.step(); }
    sigma().emit('nodeDragEnd', { node: DRAGGED });
    while (rig.step()) {}
    expect(sigma().camState).toEqual(camera);
    expect(sigma().lastCameraTarget).toEqual(target);
  });

  it('the dragged node is pinned to the pointer; its neighbour is pulled toward the pointer by the link, further each frame the pointer goes', () => {
    openAtRest();
    const start = pos();
    const from = start.get(DRAGGED)!;
    const nb0 = start.get(NEIGHBOUR)!;
    sigma().emit('nodeDragStart', { node: DRAGGED });
    const dist = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    let pointer: [number, number] = from;
    // 72 frames on the same path: 1.2 s of simulation, the time this drag always had. Until EXPLORE-1K-PHYS the loop restarted its clock in
    // every frame and the rig's clock runs ahead of performance.now, so each 17 ms frame here ran 3 ticks and 24 frames were 72 ticks; a
    // frame now runs one tick, as at 60 frames a second in a browser.
    for (let i = 1; i <= 72; i++) {
      pointer = [from[0] + (i * 8) / 3, from[1] - (i * 3) / 3];
      drag(DRAGGED, pointer);
      rig.step();
    }
    const held = pos();
    expect(dist(held.get(DRAGGED)!, pointer)).toBeLessThan(0.001); // pinned to the pointer
    // the low-strength link follows the dragged node without shoving the rest of the graph
    expect(dist(held.get(NEIGHBOUR)!, nb0)).toBeGreaterThan(1);
    expect(inner().sim!.sim.settled).toBe(false); // alive while held
  });

  it('alphaTarget is raised while held and back to 0 on release (d3-force pinning: fx/fy)', () => {
    openAtRest();
    const sim = () => (inner().sim as unknown as { sim: { sim: { alphaTarget(): number } } }).sim.sim;
    const from = pos().get(DRAGGED)!;
    sigma().emit('nodeDragStart', { node: DRAGGED });
    drag(DRAGGED, [from[0] + 40, from[1]]);
    expect(sim().alphaTarget()).toBeGreaterThan(0);
    const node = inner().sim!.sim.nodes.find((n) => n.id === DRAGGED)! as unknown as { fx: number; fy: number };
    expect(node.fx).toBeCloseTo(from[0] + 40, 6);
    sigma().emit('nodeDragEnd', { node: DRAGGED });
    expect(sim().alphaTarget()).toBe(0);
  });
});

describe('zoom and pan never restart the simulation', () => {
  it('camera updates, wheel and pointer events on the stage leave a settled layout at rest, with no frame asked for', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      openAtRest();
      const alpha = inner().sim!.sim.alpha;
      const ticks = inner().sim!.sim.ticks;
      for (let i = 0; i < 6; i++) sigma().emitCamera('updated');
      for (const e of ['downStage', 'wheelStage', 'doubleClickStage']) sigma().emit(e, {});
      r!.zoomBy(1.6);
      r!.zoomBy(1 / 1.6);
      vi.advanceTimersByTime(1000); // the label declutter runs
      expect(rig.frames).toHaveLength(0);
      expect(inner().sim!.sim.settled).toBe(true);
      expect(inner().sim!.sim.alpha).toBe(alpha);
      expect(inner().sim!.sim.ticks).toBe(ticks);
    } finally { vi.useRealTimers(); }
  });
});

describe('graph split resize', () => {
  it('draws synchronously during width changes and refits once after resize ends', () => {
    openAtRest();
    const start = { ...sigma().camState };
    const startTarget = sigma().lastCameraTarget ? { ...sigma().lastCameraTarget } : null;
    const animations = sigma().animations;
    r!.setResizing?.(true);
    const before = sigma().synchronousRenders;
    rig.resizeObservers.forEach((observer) => observer.cb());
    expect(sigma().synchronousRenders).toBeGreaterThan(before);
    expect(sigma().camState).toEqual(start);
    expect(sigma().lastCameraTarget).toEqual(startTarget);
    r!.setResizing?.(false);
    const frame = rig.frames.shift();
    expect(frame).toBeDefined();
    frame!(rig.clock + 17);
    expect(sigma().animations).toBe(animations + 1);
  });
});

describe('reduced motion: final positions only', () => {
  it('the picture is built at rest in one go: no frame, no camera animation, the graph holds the settled positions', () => {
    openAtRest(true);
    expect(sigma().animations).toBe(0);
    const sim = inner().sim!.sim;
    expect(sim.settled).toBe(true);
    const p = pos();
    for (const n of sim.nodes as unknown as { id: string; x: number; y: number }[]) expect(p.get(n.id)![0]).toBeCloseTo(n.x, 6);
  });

  it('a drag moves the node under the pointer and nothing else until it is let go; then every node shows its final place at once', () => {
    openAtRest(true);
    const before = pos();
    const from = before.get(DRAGGED)!;
    sigma().emit('nodeDragStart', { node: DRAGGED });
    const history: Map<string, [number, number]>[] = [];
    for (let i = 1; i <= 20; i++) { drag(DRAGGED, [from[0] + i * 8, from[1]]); rig.step(); history.push(pos()); }
    const others = [...before.keys()].filter((id) => id !== DRAGGED);
    for (const h of history) for (const id of others) expect(h.get(id)).toEqual(before.get(id)); // neighbours wait
    expect(history.at(-1)!.get(DRAGGED)![0]).toBeCloseTo(from[0] + 160, 4); // the node itself follows
    sigma().emit('nodeDragEnd', { node: DRAGGED });
    const frames: Map<string, [number, number]>[] = [];
    while (rig.step()) { frames.push(pos()); if (frames.length > 5000) throw new Error('never rested'); }
    // the others changed place in at most one write (the final one), never frame by frame
    let changes = 0;
    let prev = history.at(-1)!;
    for (const f of frames) { if (others.some((id) => f.get(id)![0] !== prev.get(id)![0] || f.get(id)![1] !== prev.get(id)![1])) changes++; prev = f; }
    expect(changes).toBeLessThanOrEqual(1);
    expect(inner().sim!.sim.settled).toBe(true);
    // The reduced-motion release settles near the same drop point.
    const end = pos().get(DRAGGED)!;
    expect(Math.hypot(end[0] - from[0], end[1] - from[1])).toBeGreaterThan(60);
    expect(Math.hypot(end[0] - (from[0] + 160), end[1] - from[1])).toBeLessThanOrEqual(92);
  });
});
