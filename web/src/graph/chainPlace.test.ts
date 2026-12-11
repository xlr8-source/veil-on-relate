// Gates item 5: lighting a chain keeps the nodes that were already on screen where they are. The owner saw the lit chain sink about 40 px
// for about a second and a half after the answer arrived. This drives the real view and the real renderer (fake sigma, real graphology and
// d3-force) on the sample world and on the demo world's Focus view, and measures how far any node that was already shown moves, at any
// frame between the question and the picture at rest.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sample from '../fixtures/graph.json';
import exploreStep from '../fixtures/explore_step.json';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { WEB } from '../testing/contracts';
import { createSigmaRenderer } from './sigmaRenderer';
import { createGraphView } from './view';
import { FakeSigma, box } from './testing/fakeSigma';
import { installRig, makeEl, type Rig } from './testing/rig';
import type { GraphView, Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

let rig: Rig;
let view: GraphView | null = null;
let live: Renderer | null = null;
beforeEach(() => { rig = installRig(); });
afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.restoreAllMocks(); });

interface Inner { graph: { nodes(): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: { settled: boolean } } | null; queue: unknown[] }
const inner = () => live as unknown as Inner;
const at = (): Map<string, [number, number]> => new Map(inner().graph.nodes().map((id) => { const a = inner().graph.getNodeAttributes(id); return [id, [a['x'] as number, a['y'] as number] as [number, number]]; }));
const rested = () => inner().sim?.sim.settled === true && inner().queue.length === 0 && rig.frames.length === 0;

async function open(data: GraphData, step: 'focus' | '1k' = 'focus'): Promise<void> {
  view = createGraphView({ probe: () => true, reducedMotion: () => false, initialSize: step, loadRenderer: async () => (el, ev) => (live = createSigmaRenderer(el, ev)) });
  view.mount(makeEl() as unknown as HTMLElement);
  view.setData(data);
  await new Promise((r) => setTimeout(r, 0));
  expect(live, 'the renderer loaded').not.toBeNull();
  rig.pump(20000, rested);
  expect(rested()).toBe(true);
}

/** Largest distance, over every frame until rest, that a node shown before the answer is from where it was. */
function worstMove(before: Map<string, [number, number]>, sync: Sync): { worst: number; final: number; frames: number } {
  view!.apply(sync);
  let worst = 0;
  let frames = 0;
  const measure = (): number => {
    let w = 0;
    for (const [id, [x, y]] of at()) {
      const b = before.get(id);
      if (b) w = Math.max(w, Math.hypot(x - b[0], y - b[1]));
    }
    return w;
  };
  worst = measure();
  while (rig.step()) { frames++; worst = Math.max(worst, measure()); if (frames > 20000) throw new Error('did not rest'); }
  return { worst, final: measure(), frames };
}

const sampleSync = (exploreStep as unknown as { ui: { sync: Sync } }).ui.sync;

describe('lighting the answer\'s chain does not move the nodes that were already shown (gates item 5)', () => {
  it('sample world: the explore answer\'s sync moves no earlier node by more than 2 px at any frame', async () => {
    await open(sample as unknown as GraphData);
    const before = at();
    const m = worstMove(before, sampleSync);
    expect(m.worst).toBeLessThanOrEqual(2);
    expect(m.final).toBeLessThanOrEqual(2);
  });

  it('the same sync a second time (a repeat of the question) moves nothing either', async () => {
    await open(sample as unknown as GraphData);
    worstMove(at(), sampleSync);
    const again = worstMove(at(), sampleSync);
    expect(again.worst).toBeLessThanOrEqual(2);
  });

  const file = join(WEB, 'public', 'data', 'demo', 'graph.json');
  it.runIf(existsSync(file))('demo world, Focus: the answer\'s chain lights with earlier nodes moving at most 2 px', async () => {
    const demo = JSON.parse(readFileSync(file, 'utf-8')) as GraphData;
    await open(demo);
    const before = at();
    // an answer that names nodes already shown: the chain around the node the picture is centred on
    const ids = [...before.keys()];
    const names = ids.slice(0, 3);
    const edge = demo.edges.find((e) => names.includes(e.src) && names.includes(e.dst));
    const sync: Sync = { highlight: { nodes: names, edges: edge ? [edge.id] : [] }, glow: names, focus: null };
    const m = worstMove(before, sync);
    expect(m.worst).toBeLessThanOrEqual(2);
  });
});

describe('the picture does not move under the reader\'s eyes when the chain lights (screen positions, the camera included)', () => {
  const screen = (): Map<string, [number, number]> => {
    const sg = FakeSigma.made.at(-1)!;
    return new Map(inner().graph.nodes().map((id) => { const a = inner().graph.getNodeAttributes(id); const p = sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }); return [id, [p.x, p.y] as [number, number]]; }));
  };
  const move = (a: Map<string, [number, number]>, b: Map<string, [number, number]>) => Math.max(...[...a].map(([id, p]) => Math.hypot(b.get(id)![0] - p[0], b.get(id)![1] - p[1])));

  it('every lit node and the asked company are in view: the camera stays where it is, so no node moves on screen', async () => {
    FakeSigma.followCamera = true;
    await open(sample as unknown as GraphData);
    const before = screen();
    const camera = { ...FakeSigma.made.at(-1)!.camState };
    view!.apply(sampleSync);
    while (rig.step()) { /* run to rest */ }
    expect(move(before, screen())).toBeLessThanOrEqual(2);
    expect(FakeSigma.made.at(-1)!.camState).toEqual(camera);
  });

  it('a lit node that is out of view is brought in: the camera moves, never closer than it was, and every lit node ends up on screen', async () => {
    FakeSigma.followCamera = true;
    await open(sample as unknown as GraphData);
    const sg = FakeSigma.made.at(-1)!;
    sg.camState = { x: 400, y: 0, ratio: 1 }; // the reader panned away: the chain is off to the left
    const ratio = sg.camState.ratio;
    const sync = { ...sampleSync, focus: null }; // no new focus: the view is not redrawn, only the camera may move
    view!.apply(sync);
    while (rig.step()) { /* run to rest */ }
    const at = screen();
    expect(sg.camState).not.toEqual({ x: 400, y: 0, ratio: 1 });
    for (const id of sampleSync.highlight.nodes) {
      const [x, y] = at.get(id)!;
      expect(x, id).toBeGreaterThan(0);
      expect(x, id).toBeLessThan(800);
      expect(y, id).toBeGreaterThan(0);
      expect(y, id).toBeLessThan(600);
    }
    expect(sg.camState.ratio).toBeGreaterThanOrEqual(ratio);
  });

  it('with the controls floating over the bottom of the stage the lit chain is not left under them', async () => {
    FakeSigma.followCamera = true;
    const el = makeEl(800, 600, box(16, 540, 420, 44));
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => (e, ev) => (live = createSigmaRenderer(e, ev)) });
    view.mount(el as unknown as HTMLElement);
    view.setData(sample as unknown as GraphData);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    const sg = FakeSigma.made.at(-1)!;
    sg.camState = { x: 0, y: -330, ratio: 1 }; // the chain sits low, under where the controls are
    view!.apply({ ...sampleSync, focus: null });
    while (rig.step()) { /* run to rest */ }
    const at = screen();
    for (const id of sampleSync.highlight.nodes) expect(at.get(id)![1], id).toBeLessThanOrEqual(540 - 16);
  });

  it('the page lays out after the first fit (the stage changes size): the picture is fitted again at once, so the answer does not have to correct it', async () => {
    FakeSigma.followCamera = true;
    const el = makeEl(400, 300);
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => (e, ev) => (live = createSigmaRenderer(e, ev)) });
    view.mount(el as unknown as HTMLElement);
    view.setData(sample as unknown as GraphData);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    const sg = FakeSigma.made.at(-1)!;
    const fitted = { ...sg.camState };
    el.offsetWidth = 454; el.offsetHeight = 255; el.rect = box(0, 0, 454, 255); // a chat panel and a footer arrive
    rig.resizeObservers.forEach((o) => o.cb());
    expect(sg.camState).not.toEqual(fitted); // fitted to the stage as it is now
    const before = screen();
    view!.apply(sampleSync); // a new focus: a redraw of the same nodes
    while (rig.step()) { /* run to rest */ }
    expect(move(before, screen())).toBeLessThanOrEqual(2);
  });

  it('a camera the reader moved stays put when the stage changes size or the same picture is drawn again', async () => {
    FakeSigma.followCamera = true;
    const el = makeEl(800, 600);
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => (e, ev) => (live = createSigmaRenderer(e, ev)) });
    view.mount(el as unknown as HTMLElement);
    view.setData(sample as unknown as GraphData);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    const sg = FakeSigma.made.at(-1)!;
    sg.emit('wheelStage', {}); // the reader takes the camera
    sg.camState = { x: 40, y: 10, ratio: 0.8 };
    const mine = { ...sg.camState };
    el.offsetWidth = 908; el.offsetHeight = 510; el.rect = box(0, 0, 908, 510);
    rig.resizeObservers.forEach((o) => o.cb());
    view!.apply({ ...sampleSync, focus: 'c:ZZ000503' });
    while (rig.step()) { /* run to rest */ }
    expect(sg.camState.ratio).toBe(mine.ratio);
    expect(sg.camState.x).toBeCloseTo(mine.x, 6);
  });

  it('a plain click on the empty stage (closing a card) does not count as moving the camera: a later resize still refits', async () => {
    FakeSigma.followCamera = true;
    const el = makeEl(400, 300);
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => (e, ev) => (live = createSigmaRenderer(e, ev)) });
    view.mount(el as unknown as HTMLElement);
    view.setData(sample as unknown as GraphData);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    const sg = FakeSigma.made.at(-1)!;
    sg.emit('downStage', {}); sg.emit('upStage', {}); sg.emit('clickStage', {});
    const fitted = { ...sg.camState };
    el.offsetWidth = 454; el.offsetHeight = 255; el.rect = box(0, 0, 454, 255);
    rig.resizeObservers.forEach((o) => o.cb());
    expect(sg.camState).not.toEqual(fitted);
    // a drag that began on the stage and moved the camera is the reader's
    sg.emit('downStage', {}); sg.emitCamera('updated'); sg.emit('upStage', {});
    const mine = { x: 5, y: 5, ratio: 0.9 };
    sg.camState = mine;
    el.offsetWidth = 700; el.rect = box(0, 0, 700, 510);
    rig.resizeObservers.forEach((o) => o.cb());
    expect(sg.camState).toEqual(mine);
  });

  it('asked while the layout is still settling (straight after the page opens): the camera is not refitted under the chain when it settles', async () => {
    FakeSigma.followCamera = true;
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => (e, ev) => (live = createSigmaRenderer(e, ev)) });
    view.mount(makeEl() as unknown as HTMLElement);
    view.setData(sample as unknown as GraphData);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(6); // a few frames: the layout is on its way, not at rest
    expect(inner().sim!.sim.settled).toBe(false);
    view!.apply({ ...sampleSync, focus: null });
    const camera = { ...FakeSigma.made.at(-1)!.camState };
    while (rig.step()) { /* run to rest */ }
    expect(inner().sim!.sim.settled).toBe(true);
    expect(FakeSigma.made.at(-1)!.camState).toEqual(camera);
  });
});
