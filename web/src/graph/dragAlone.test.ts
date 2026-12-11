// D-83 (owner #869): in the Insights company box a drag moves that node only. The renderer's `dragAlone` option (passed by CompanyGraph's
// loader only) puts the dragged node where the pointer is and nothing else: no warm engine, no group following by its springs, no camera move,
// during the drag and after the release. Without the option (Explore) a drag still pulls its group by the springs (D-82).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer } from './types';
import { TUNE } from './physics';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const data = graph as unknown as GraphData;
const NODE = 'p:P501';
let rig: Rig;
let r: Renderer | null = null;
beforeEach(() => { rig = installRig(); });
afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

interface Live { settled: boolean; nodes: { id: string; fx?: number | null }[]; sim: { alphaTarget(): number; velocityDecay(): number } }
const live = () => (r as unknown as { sim: { sim: Live } }).sim.sim;
const sigma = () => FakeSigma.made.at(-1)!;
const at = (id: string): [number, number] => { const a = (r as unknown as { graph: { getNodeAttributes(i: string): Record<string, number> } }).graph.getNodeAttributes(id); return [a['x']!, a['y']!]; };
const camera = () => JSON.stringify((sigma().getCamera() as { getState(): unknown }).getState());
const move = (to: [number, number]) => (sigma().options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown }).dragPositionToAttributes({ x: to[0], y: to[1] }, NODE);

function openAtRest(opts: { reducedMotion: boolean; dragAlone?: boolean }): void {
  r = createSigmaRenderer(makeEl() as unknown as HTMLElement, opts);
  void r.show(modelFor(data, 'focus', { animate: true }));
  rig.pump(20000, () => rig.frames.length === 0);
  expect(live().settled).toBe(true);
}

/** Press, 144 px in 20 pointer events (2 frames each), held 60 frames, released, 240 frames on. Returns the others' worst move and the camera's. */
function drag(): { worst: number; draggedTo: [number, number]; from: [number, number]; cameraKept: boolean } {
  const from = at(NODE);
  const before = new Map(live().nodes.filter((n) => n.id !== NODE).map((n) => [n.id, at(n.id)]));
  const cam = camera();
  let worst = 0;
  const check = () => { for (const [id, p] of before) { const q = at(id); worst = Math.max(worst, Math.hypot(q[0] - p[0], q[1] - p[1])); } };
  sigma().emit('downNode', { node: NODE });
  sigma().emit('nodeDragStart', { node: NODE });
  for (let i = 1; i <= 20; i++) { move([from[0] + (144 * i) / 20, from[1]]); rig.step(); rig.step(); check(); }
  for (let i = 0; i < 60; i++) { rig.step(); check(); }
  const draggedTo = at(NODE);
  sigma().emit('nodeDragEnd', { node: NODE });
  for (let i = 0; i < 240; i++) { rig.step(); check(); }
  return { worst, draggedTo, from, cameraKept: camera() === cam };
}

describe('dragAlone: a drag moves only the dragged node (the Insights company box, D-83)', () => {
  for (const reducedMotion of [true, false]) {
    it(`reduced motion ${reducedMotion}: every other node stays exactly where it was, the node stays where it was dropped, the engine and camera at rest`, () => {
      openAtRest({ reducedMotion, dragAlone: true });
      const d = drag();
      expect(d.worst).toBe(0);
      expect(d.draggedTo[0]).toBeCloseTo(d.from[0] + 144, 6);
      expect(at(NODE)).toEqual(d.draggedTo);
      expect(d.cameraKept).toBe(true);
      expect(live().settled).toBe(true);
      expect(live().sim.alphaTarget()).toBe(0);
      expect(live().sim.velocityDecay()).toBe(TUNE.velocityDecay); // the one friction, untouched by the gesture
      expect(live().nodes.every((n) => n.fx == null)).toBe(true);
    });
  }

  it('a jittery click is still a click: nothing moves', () => {
    openAtRest({ reducedMotion: true, dragAlone: true });
    const from = at(NODE);
    sigma().emit('downNode', { node: NODE });
    sigma().emit('nodeDragStart', { node: NODE });
    move([from[0] + 2, from[1] + 1]);
    sigma().emit('nodeDragEnd', { node: NODE });
    expect(at(NODE)).toEqual(from);
  });

  it('without the option (Explore) the drag still pulls the others by the springs (D-82)', () => {
    openAtRest({ reducedMotion: false });
    expect(drag().worst).toBeGreaterThan(10);
  });
});
