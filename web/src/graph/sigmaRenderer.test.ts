// The renderer's own wiring, with a fake sigma and the real graphology (S3b-fix4): an answer's added nodes are hidden while they settle
// off screen (hideNew in show/addSlice), revealed once at rest or when the user grabs a node (revealAnswer), and their light waits
// for them (heldBack). The frame loop is driven by hand: no WebGL, no DOM. What the browser shows (the fade on screen) is not tested here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import type { GraphMarks } from './graphState';
import { makeSyntheticGraph } from './testing/synthetic';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl } from './testing/rig';
import type { Renderer, RenderModel } from './types';

// ---- fakes -------------------------------------------------------------------------------------------------------------------

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

import { createSigmaRenderer, MAX_FRAME_ERRORS } from './sigmaRenderer';
import { DRAW_FAILED_NOTICE } from './fallback';

let frames: ((t: number) => void)[] = [];
let clock = 0;
let renderer: Renderer | null = null;

beforeEach(() => {
  FakeSigma.made.length = 0;
  frames = [];
  clock = performance.now() + 5000;
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { frames.push(cb); return frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
  vi.stubGlobal('matchMedia', () => ({ addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
});
afterEach(() => {
  renderer?.destroy();
  renderer = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function open(reducedMotion = false): Renderer {
  const el = makeEl() as unknown as HTMLElement;
  renderer = createSigmaRenderer(el, { reducedMotion });
  return renderer;
}
/** The renderer's private state, for what the screen would show: the graph and the simulation. */
interface Inner { graph: { nodes(): string[]; getNodeAttribute(id: string, a: string): unknown; hasNode(id: string): boolean }; sim: { quiet?: boolean; sim: { settled: boolean } } | null; queue: unknown[]; lit: Map<string, number>; pulses: Map<string, number>; reveal: { hiddenCount: number } }
const inner = (): Inner => renderer as unknown as Inner;
const vis = (id: string): unknown => (inner().graph.hasNode(id) ? inner().graph.getNodeAttribute(id, 'vis') : 'absent'); // 'absent': not added yet
const hiddenIds = (ids: string[]): string[] => ids.filter((id) => vis(id) === 'hidden');

/** Run one animation frame at the virtual clock; false when no frame was asked for (the loop has stopped). */
function step(): boolean {
  const cb = frames.shift();
  if (!cb) return false;
  clock += 17;
  cb(clock);
  return true;
}
function pump(max: number, until: () => boolean = () => false): number {
  let n = 0;
  while (n < max && !until() && step()) n++;
  return n;
}

function modelOf(count: number, quiet: boolean, data = makeSyntheticGraph(1300, 5)): RenderModel {
  const nodes: NodeChip[] = data.nodes.slice(0, count);
  const ids = new Set(nodes.map((n) => n.id));
  const edges: EdgeChip[] = data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst));
  const degrees = new Map<string, number>();
  for (const e of edges) { degrees.set(e.src, (degrees.get(e.src) ?? 0) + 1); degrees.set(e.dst, (degrees.get(e.dst) ?? 0) + 1); }
  return { nodes, edges, layout: {}, degrees, layoutScale: 1, step: 'focus', focus: nodes[0]!.id, animate: true, ...(quiet ? { quiet: true } : {}) };
}

/** A picture at rest with `base` nodes; then an answer adds nodes up to `total`. Returns the added ids and the second model. */
function pictureThenAnswer(r: Renderer, base: number, total: number): { fresh: string[]; old: string[]; answer: RenderModel } {
  const first = modelOf(base, false);
  void r.show(first);
  pump(5000, () => inner().sim?.sim.settled === true && frames.length === 0);
  expect(inner().sim?.sim.settled).toBe(true);
  const answer = modelOf(total, true);
  const old = first.nodes.map((n) => n.id);
  const fresh = answer.nodes.map((n) => n.id).filter((id) => !old.includes(id));
  void r.show(answer);
  return { fresh, old, answer };
}

// ---- the tests ---------------------------------------------------------------------------------------------------------------

describe('picked camera stays put until user input', () => {
  it('pressing a graph node cancels an in-flight camera move before the click', () => {
    const r = open();
    const model = modelOf(20, false);
    void r.show(model);
    const sg = FakeSigma.made.at(-1)!;
    const before = sg.cancellations;
    sg.emit('downNode', { node: model.nodes[0]!.id });
    expect(sg.cancellations).toBe(before + 1);
  });

  it('row zoom is sticky across stage hover and camera input cancels it immediately', () => {
    const r = open();
    const model = modelOf(20, false);
    void r.show(model);
    const sg = FakeSigma.made.at(-1)!;
    r.zoomTo(model.nodes[0]!.id);
    const animations = sg.animations;
    sg.emit('enterNode', { node: model.nodes[1]!.id });
    sg.emit('leaveNode', { node: model.nodes[1]!.id });
    expect(sg.animations).toBe(animations);
    sg.emit('wheelStage', {});
    expect(sg.cancellations).toBeGreaterThan(0);
  });
});

it('resizing a resting stage schedules a repaint and keeps the camera a row pick set', () => {
  const rig = installRig();
  try {
    const el = makeEl();
    renderer = createSigmaRenderer(el as unknown as HTMLElement, { reducedMotion: false });
    const model = modelOf(20, false);
    void renderer.show(model);
    rig.pump(5000);
    renderer.zoomTo(model.nodes[0]!.id);
    const sg = rig.sigma();
    const camera = sg.lastCameraTarget;
    const paints = sg.scheduledRenders;
    el.offsetWidth -= 80;
    rig.resizeObservers[0]!.cb();
    expect(sg.resizes).toBeGreaterThan(0);
    expect(sg.scheduledRenders).toBeGreaterThan(paints);
    expect(sg.lastCameraTarget).toEqual(camera);
  } finally {
    rig.restore();
  }
});

it('enables Sigma edge clicks and sends the selected link to the graph view', () => {
  const onSelectEdge = vi.fn(), onSelect = vi.fn();
  renderer = createSigmaRenderer(makeEl() as unknown as HTMLElement, { onSelectEdge, onSelect, reducedMotion: true });
  const model = modelOf(20, true);
  void renderer.show(model);
  const sigma = FakeSigma.made.at(-1)!;
  expect(sigma.options['settings']).toMatchObject({ enableEdgeEvents: true });
  const edge = model.edges[0]!.id;
  sigma.emit('clickEdge', { edge });
  expect(onSelectEdge).toHaveBeenCalledExactlyOnceWith(edge);
  expect(onSelect).not.toHaveBeenCalled();
});

describe('renderer wiring: an answer\'s added nodes are hidden while they settle, then revealed', () => {
  it('hidden at once, still hidden while the settle runs, revealed (with a fade) when it is at rest; old nodes stay visible', () => {
    const r = open();
    const { fresh, old } = pictureThenAnswer(r, 200, 260);
    expect(fresh.length).toBe(60);
    expect(hiddenIds(fresh)).toHaveLength(fresh.length); // hideNew: nothing is drawn at a seed spot
    expect(hiddenIds(old)).toHaveLength(0);
    expect(inner().sim?.quiet).toBe(true);
    for (let i = 0; i < 3; i++) {
      step();
      expect(hiddenIds(fresh)).toHaveLength(fresh.length); // still settling off screen
    }
    pump(5000, () => hiddenIds(fresh).length === 0);
    expect(hiddenIds(fresh)).toHaveLength(0); // revealAnswer at rest
    expect(inner().sim?.quiet).toBeFalsy();
    expect(inner().reveal.hiddenCount).toBe(0);
    expect(inner().graph.getNodeAttribute(fresh[0]!, 'opacity') as number).toBeLessThan(1); // the fade has just started
    pump(200);
    expect(inner().graph.getNodeAttribute(fresh[0]!, 'opacity') as number).toBeGreaterThan(0.99); // and ends opaque
  });

  it('a light waits for its hidden node (heldBack) and starts once the node is shown', () => {
    const r = open();
    const { fresh, answer } = pictureThenAnswer(r, 200, 260);
    const target = fresh[0]!;
    const marks = {
      nodes: new Map([[target, { mark: 'lit', glow: 0 }]]), edges: new Map(), glowOrder: [target], focus: null, unknown: { nodes: [], edges: [] },
    } as unknown as GraphMarks;
    r.mark(marks, true);
    expect(answer.nodes.length).toBe(260);
    for (let i = 0; i < 4; i++) {
      step();
      expect(vis(target)).toBe('hidden');
      expect(inner().lit.has(target)).toBe(true); // not switched on while hidden
      expect(inner().pulses.has(target)).toBe(false);
    }
    pump(5000, () => vis(target) === 'visible');
    expect(vis(target)).toBe('visible');
    pump(300, () => !inner().lit.has(target));
    expect(inner().lit.has(target)).toBe(false); // its light has run now that it is shown
  });

  it('a grab while the answer settles shows every added node at once', () => {
    const r = open();
    const { fresh, old } = pictureThenAnswer(r, 200, 260);
    step();
    expect(hiddenIds(fresh).length).toBeGreaterThan(0);
    FakeSigma.made[0]!.emit('nodeDragStart', { node: old[0]! });
    expect(hiddenIds(fresh)).toHaveLength(0);
    expect(inner().sim?.quiet).toBe(false);
    pump(50);
    expect(hiddenIds(fresh)).toHaveLength(0);
  });

  it('an answer that adds more than one slice (> 600 nodes): a grab between the slices leaves every node visible', () => {
    const r = open();
    const { fresh, old } = pictureThenAnswer(r, 300, 1100); // 800 fresh: two slices, the second one queued
    expect(fresh.length).toBe(800);
    expect(inner().queue).toHaveLength(1);
    const first = hiddenIds(fresh).length;
    expect(first).toBe(400); // slice 0 is in, hidden; slice 1 is not in yet
    FakeSigma.made[0]!.emit('nodeDragStart', { node: old[0]! }); // the grab comes between the slices
    expect(hiddenIds(fresh)).toHaveLength(0);
    pump(5000, () => inner().queue.length === 0);
    expect(inner().queue).toHaveLength(0);
    const present = fresh.filter((id) => inner().graph.hasNode(id));
    expect(present).toHaveLength(800);
    expect(hiddenIds(fresh)).toHaveLength(0); // the late slice is not hidden behind a reveal that already happened
    FakeSigma.made[0]!.emit('nodeDragEnd', { node: old[0]! });
    pump(30);
    expect(hiddenIds(fresh)).toHaveLength(0);
  });

  it('the same multi-slice answer without a grab: later slices are hidden too, and all are revealed at rest', () => {
    const r = open();
    const { fresh } = pictureThenAnswer(r, 300, 1100);
    pump(3, () => inner().queue.length === 0);
    expect(hiddenIds(fresh).length).toBe(800); // both slices in, all hidden
    pump(8000, () => hiddenIds(fresh).length === 0);
    expect(hiddenIds(fresh)).toHaveLength(0);
  }, 15_000);

  it('if a frame throws mid-settle the held nodes are shown and the error is logged', () => {
    const r = open();
    const { fresh } = pictureThenAnswer(r, 200, 260);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    step();
    expect(hiddenIds(fresh).length).toBeGreaterThan(0);
    vi.spyOn(inner() as unknown as { runLights(): boolean }, 'runLights').mockImplementation(() => { throw new Error('boom'); });
    expect(() => step()).not.toThrow();
    expect(err).toHaveBeenCalled();
    expect(hiddenIds(fresh)).toHaveLength(0);
    expect(inner().reveal.hiddenCount).toBe(0);
  });

  it('a frame that skips the slice queue and then throws: the queued slice is added, every answer node is present and visible', () => {
    const r = open();
    const { fresh } = pictureThenAnswer(r, 300, 1100); // 800 fresh: slice 0 in, slice 1 queued
    expect(inner().queue).toHaveLength(1);
    expect(fresh.filter((id) => inner().graph.hasNode(id))).toHaveLength(400);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    (inner() as unknown as { lastQueue: number }).lastQueue = clock + 1000; // the next frame skips the queue (now - lastQueue <= 30)
    vi.spyOn(inner() as unknown as { runLights(): boolean }, 'runLights').mockImplementation(() => { throw new Error('boom'); });
    expect(() => step()).not.toThrow();
    expect(err).toHaveBeenCalled();
    expect(inner().queue).toHaveLength(0);
    expect(fresh.filter((id) => inner().graph.hasNode(id))).toHaveLength(800);
    expect(hiddenIds(fresh)).toHaveLength(0);
  });

  it('a throw inside revealAnswer after reveal.show leaves no node hidden', () => {
    const r = open();
    const { fresh } = pictureThenAnswer(r, 200, 260);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(inner() as unknown as { refreshFading(): void }, 'refreshFading').mockImplementation(() => { throw new Error('boom'); });
    pump(5000, () => err.mock.calls.length > 0);
    expect(err).toHaveBeenCalled();
    expect(inner().reveal.hiddenCount).toBe(0);
    expect(fresh.filter((id) => inner().graph.hasNode(id))).toHaveLength(60);
    expect(hiddenIds(fresh)).toHaveLength(0);
  });

  it('screenPos of a hidden node is null (no seed spot to aim at), and a position once it is shown', () => {
    const r = open();
    const { fresh, old } = pictureThenAnswer(r, 200, 260);
    expect(r.screenPos(fresh[0]!)).toBeNull();
    expect(r.screenPos(old[0]!)).not.toBeNull();
    expect(r.screenPos('nope')).toBeNull();
    pump(5000, () => hiddenIds(fresh).length === 0);
    expect(r.screenPos(fresh[0]!)).not.toBeNull();
  });

  it('a size step (not quiet) draws its new nodes at once: nothing is hidden', () => {
    const r = open();
    void r.show(modelOf(200, false));
    pump(5000, () => inner().sim?.sim.settled === true && frames.length === 0);
    const more = modelOf(260, false);
    void r.show(more);
    const fresh = more.nodes.slice(200).map((n) => n.id);
    expect(hiddenIds(fresh)).toHaveLength(0);
  });
});

describe('the frame loop guard: a frame that keeps throwing ends the loop and says so', () => {
  const openWith = (onNotice: (text: string | null) => void): Renderer => {
    const el = makeEl() as unknown as HTMLElement;
    renderer = createSigmaRenderer(el, { reducedMotion: false, onNotice });
    return renderer;
  };
  const throwEveryFrame = () => vi.spyOn(inner() as unknown as { frameBody(): void }, 'frameBody').mockImplementation(() => { throw new Error('boom'); });

  it('the notice is the stated text, and the limit is a small stated number', () => {
    expect(DRAW_FAILED_NOTICE).toBe('This view could not be drawn here. Try a smaller size.');
    expect(MAX_FRAME_ERRORS).toBe(3);
  });

  it('a renderer that throws on every frame of a 2,600-node view stops asking for frames after MAX_FRAME_ERRORS errors and shows the notice', () => {
    const notices: (string | null)[] = [];
    const r = openWith((t) => notices.push(t));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const body = throwEveryFrame();
    void r.show(modelOf(2600, false, makeSyntheticGraph(3000, 5)));
    expect(frames.length).toBeGreaterThan(0); // the loop was started
    const ran = pump(500);
    expect(ran).toBe(MAX_FRAME_ERRORS);
    expect(body).toHaveBeenCalledTimes(MAX_FRAME_ERRORS);
    expect(frames).toHaveLength(0); // no frame is waiting: the loop is over
    expect(err.mock.calls.filter((c) => c[0] === 'graph frame failed')).toHaveLength(MAX_FRAME_ERRORS);
    expect(notices.filter((t) => t !== null)).toEqual([DRAW_FAILED_NOTICE]); // said once
    // the picture is whole, nothing stays hidden, and later calls do not start the loop again
    r.mark({ nodes: new Map(), edges: new Map() } as unknown as GraphMarks, false);
    r.fit();
    expect(frames).toHaveLength(0);
  });

  it('a frame that asks for the next frame and then throws: after the halt no further frame runs and the notice fires once', () => {
    const notices: (string | null)[] = [];
    const r = openWith((t) => notices.push(t));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const kick = () => (inner() as unknown as { kick(): void }).kick();
    const body = vi.spyOn(inner() as unknown as { frameBody(): void }, 'frameBody').mockImplementation(() => { kick(); throw new Error('boom'); });
    void r.show(modelOf(2600, false, makeSyntheticGraph(3000, 5)));
    const ran = pump(500);
    expect(ran).toBe(MAX_FRAME_ERRORS);
    expect(body).toHaveBeenCalledTimes(MAX_FRAME_ERRORS);
    expect(frames).toHaveLength(0); // the frame the halting frame asked for was cancelled
    expect(notices.filter((t) => t !== null)).toEqual([DRAW_FAILED_NOTICE]);
  });

  it('a frame that works again in between resets the count: errors must be consecutive', () => {
    const notices: (string | null)[] = [];
    const r = openWith((t) => notices.push(t));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    void r.show(modelOf(2600, false, makeSyntheticGraph(3000, 5)));
    const real = (inner() as unknown as { frameBody(n: number): void }).frameBody.bind(inner());
    let calls = 0;
    vi.spyOn(inner() as unknown as { frameBody(n: number): void }, 'frameBody').mockImplementation((now: number) => {
      calls++;
      if (calls % 3 !== 0) throw new Error('boom'); // two throws, then one that works, over and over
      real(now);
    });
    pump(40);
    expect(notices.filter((t) => t !== null)).toHaveLength(0);
  });

  it('showing a smaller view afterwards clears the notice and draws again', () => {
    const notices: (string | null)[] = [];
    const r = openWith((t) => notices.push(t));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const body = throwEveryFrame();
    void r.show(modelOf(2600, false, makeSyntheticGraph(3000, 5)));
    pump(500);
    expect(notices.at(-1)).toBe(DRAW_FAILED_NOTICE);
    body.mockRestore();
    void r.show(modelOf(200, false));
    expect(notices.at(-1)).toBeNull();
    expect(frames.length).toBeGreaterThan(0);
    pump(5000, () => inner().sim?.sim.settled === true && frames.length === 0);
    expect(inner().sim?.sim.settled).toBe(true);
  });
});
