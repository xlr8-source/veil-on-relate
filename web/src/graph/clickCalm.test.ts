// GRAPH-CLICK-1129 (owner #862/#863): a hand's click sends 1 to 3 px of pointer events between press and release. Sigma starts a drag session on the
// first of them, and the renderer used to take every one as a drag: alpha target 0.3, velocity decay 0.12, every other group held, so the clicked
// node's neighbours boiled and its group turned for about a second and a half, and sigma (no click after 3 pointer events) selected nothing.
// Within DRAG_SLOP_PX of the first pointer event the node is clicked: nothing moves, the engine stays at rest, the node is selected once. Past it, a drag.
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
let selected: (string | null)[] = [];
beforeEach(() => { rig = installRig(); selected = []; });
afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

interface Live { settled: boolean; nodes: { id: string; fx?: number | null }[]; sim: { alphaTarget(): number; velocityDecay(): number } }
const live = () => (r as unknown as { sim: { sim: Live } }).sim.sim;
const sigma = () => FakeSigma.made.at(-1)!;
const at = (id: string): [number, number] => { const a = (r as unknown as { graph: { getNodeAttributes(i: string): Record<string, number> } }).graph.getNodeAttributes(id); return [a['x']!, a['y']!]; };
const move = (to: [number, number]) => (sigma().options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown }).dragPositionToAttributes({ x: to[0], y: to[1] }, NODE);

function openAtRest(): void {
  r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false, onSelect: (id) => { selected.push(id); } });
  void r.show(modelFor(data, 'focus', { animate: true }));
  rig.pump(20000, () => rig.frames.length === 0);
  expect(live().settled).toBe(true);
}

/** What sigma sends for a press, `moves` pointer events, a release and the click that follows (when it sends one). */
function press(from: [number, number], moves: [number, number][], click: boolean): void {
  sigma().emit('downNode', { node: NODE });
  if (moves.length) sigma().emit('nodeDragStart', { node: NODE });
  for (const [dx, dy] of moves) { move([from[0] + dx, from[1] + dy]); rig.step(); }
  if (moves.length) sigma().emit('nodeDragEnd', { node: NODE });
  if (click) sigma().emit('clickNode', { node: NODE });
}

describe('a click that shakes 1 to 3 px is a click, not a drag', () => {
  it('leaves the engine at rest, pins nobody, moves nothing, and selects the node once (3 pointer events: sigma sends no click)', () => {
    openAtRest();
    const from = at(NODE);
    const before = new Map(live().nodes.map((n) => [n.id, at(n.id)]));
    press(from, [[1, 0], [2, 1], [3, 1]], false);
    for (let i = 0; i < 60; i++) rig.step();
    expect(live().settled).toBe(true);
    expect(live().sim.alphaTarget()).toBe(0);
    expect(live().sim.velocityDecay()).toBe(TUNE.velocityDecay); // the one friction, untouched by the gesture
    expect(live().nodes.every((n) => n.fx == null)).toBe(true);
    for (const [id, p] of before) expect(at(id)).toEqual(p);
    expect(selected).toEqual([NODE]);
  });

  it('selects once, not twice, when sigma does send the click (1 pointer event)', () => {
    openAtRest();
    press(at(NODE), [[2, 1]], true);
    expect(selected).toEqual([NODE]);
    expect(live().settled).toBe(true);
  });

  it('a press with no pointer event is selected by sigma\'s click, as before', () => {
    openAtRest();
    press(at(NODE), [], true);
    expect(selected).toEqual([NODE]);
  });

  it('past the slop it is a drag: the engine is warmed, the node follows the pointer, nothing is selected', () => {
    openAtRest();
    const from = at(NODE);
    sigma().emit('downNode', { node: NODE });
    sigma().emit('nodeDragStart', { node: NODE });
    move([from[0] + 2, from[1]]);
    expect(live().sim.alphaTarget()).toBe(0); // still inside the slop
    move([from[0] + 12, from[1]]);
    expect(live().sim.alphaTarget()).toBeGreaterThan(0);
    expect(at(NODE)[0]).toBeCloseTo(from[0], 6); // sigma is told to leave the attributes alone: the engine moves the node
    sigma().emit('nodeDragEnd', { node: NODE });
    sigma().emit('clickNode', { node: NODE });
    expect(selected).toEqual([]);
    expect(live().sim.alphaTarget()).toBe(0);
  });
});
