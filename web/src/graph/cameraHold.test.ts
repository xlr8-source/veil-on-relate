// BACK-951 (owner #951): Back in the Trace pane returns the framing the reader had. The nodes of a picture that comes back settle again, often
// somewhere else in the world, so a camera put back where it was can look at empty space. The framing is held on the picture's centre node
// instead: that node at the same place on the stage, at the same zoom. The renderer reads it, and holds it for the picture centred on that node:
// every automatic move (the fit of a new picture, the fit at rest, an answer brought into view) keeps it, and while the picture settles the camera
// follows that node, until the reader moves the camera, asks for a fit or a zoom, or the picture moves on to another centre. No node is moved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, type Rig } from './testing/rig';
import type { NodeChip } from '../contracts/ui';
import type { CameraHold, Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const chips = (ids: string[]): NodeChip[] => ids.map((id) => ({ id, label: 'Company', text: id, sub: null, badge: null }));
/** A picture of `ids` centred on `focus`, laid out on a ring of radius `r` around (cx, cy). */
function model(focus: string, ids: string[], cx = 0, cy = 0, r = 300): RenderModel {
  const layout: Record<string, [number, number]> = {};
  ids.forEach((id, i) => { const a = (i / ids.length) * Math.PI * 2; layout[id] = [cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6]; });
  return { nodes: chips(ids), edges: [{ id: 'l:1', src: ids[0]!, dst: ids[1]!, type: 'CONTROLS', lo: null, hi: null, text: null }], layout, degrees: new Map(), layoutScale: 1, step: 'focus', focus, animate: true } as RenderModel;
}

describe('the renderer holds the framing handed back for one picture (#951)', () => {
  let rig: Rig;
  let r: (Renderer & { camera(): { ratio: number }; holdCamera(h: CameraHold): void }) | null = null;
  const sigma = () => FakeSigma.made.at(-1)!;
  /** Where node `id` is drawn on the stage now, and the zoom. */
  const at = (id: string) => {
    const g = (r as unknown as { graph: { getNodeAttributes(id: string): Record<string, number> } }).graph.getNodeAttributes(id);
    return { ...sigma().graphToViewport({ x: g['x']!, y: g['y']! }), ratio: sigma().camState.ratio };
  };
  const held = (focus: string): CameraHold => ({ focus, ratio: 0.42, x: 200, y: 150 });
  const expectHeld = (id: string) => {
    const p = at(id);
    expect(p.ratio).toBeCloseTo(0.42, 6);
    expect(p.x).toBeCloseTo(200, 3);
    expect(p.y).toBeCloseTo(150, 3);
  };
  const expectNotHeld = (id: string) => { const p = at(id); expect(Math.abs(p.x - 200) + Math.abs(p.y - 150) + Math.abs(p.ratio - 0.42)).toBeGreaterThan(1); };
  beforeEach(() => {
    rig = installRig();
    FakeSigma.followCamera = true;
    r = createSigmaRenderer(makeEl(900, 600) as unknown as HTMLElement, { reducedMotion: false }) as typeof r;
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2']));
  });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

  it('reads the camera as it is', () => {
    sigma().camState = { x: 1, y: 2, ratio: 0.5 };
    expect(r!.camera()).toMatchObject({ x: 1, y: 2, ratio: 0.5 });
  });

  it('a framing held for another centre leaves the picture on screen alone, and frames that centre\'s picture when it comes, wherever its nodes now lie', () => {
    const before = { ...sigma().camState };
    r!.holdCamera(held('c:B'));
    expect(sigma().camState).toEqual(before);
    void r!.show(model('c:B', ['c:B', 'c:B1', 'c:B2', 'c:B3'], 900, -400));
    expectHeld('c:B');
  });

  it('also when that centre\'s picture holds the same nodes as the one on screen (no fit runs then): a click inside one Focus group', () => {
    sigma().camState = { x: 5, y: 5, ratio: 3 }; // the reader panned the picture after the click
    r!.holdCamera(held('c:A1'));
    void r!.show(model('c:A1', ['c:A', 'c:A1', 'c:A2']));
    expectHeld('c:A1');
  });

  it('a framing held for the centre on screen is set at once', () => {
    r!.holdCamera(held('c:A'));
    expectHeld('c:A');
  });

  it('it holds through a redraw of the same centre (an answer adds nodes), and follows its node while the picture settles and at rest', () => {
    r!.holdCamera(held('c:A'));
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4']));
    expectHeld('c:A');
    for (let i = 0; i < 2000 && rig.step(); i++); // the picture settles, and the fit at rest comes due
    expectHeld('c:A');
  });

  it('the reader moving the camera lets it go: the next new picture of that centre is fitted as usual', () => {
    r!.holdCamera(held('c:A'));
    sigma().emit('wheelStage');
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4', 'c:A5']));
    expectNotHeld('c:A');
  });

  // sigma 4.0.6 sends the node and edge versions of the wheel and the double click when the pointer is over one: the zoom still happens, so it must still end the follow
  it.each(['wheelNode', 'wheelEdge', 'doubleClickNode', 'doubleClickEdge'])('%s, a zoom over a node or an edge, lets it go at once: the camera is not pulled back as the picture comes to rest', (event) => {
    r!.holdCamera(held('c:A'));
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4']));
    sigma().emit(event);
    sigma().camState = { x: 5, y: 5, ratio: 3 }; // the reader's zoom
    for (let i = 0; i < 2000 && rig.step(); i++); // the picture comes to rest, and the fit at rest comes due
    expect(sigma().camState.ratio).toBe(3);
    expectNotHeld('c:A');
  });

  // sigma 4.0.6: a left press begins a pan and a right press a rotation, wherever it lands. It sends downStage over the empty stage and downEdge over a line
  // (enableEdgeEvents), and the mouse captor moves the camera in both. Its payload carries the DOM event, whose `button` tells the presses apart.
  const press = (button: number) => ({ event: { original: { button } } });
  const toRest = () => { for (let i = 0; i < 2000 && rig.step(); i++); };
  /** Real sigma tells the camera's listeners when setState changes the camera; the fake does not, so the renderer's own set is made to say it here. */
  const sigmaSaysUpdated = () => {
    const cam = sigma().getCamera() as unknown as { setState(t: object): void };
    const set = cam.setState;
    cam.setState = (t) => { set(t); sigma().emitCamera(); };
  };
  /** Back hands the framing over while the picture is on screen; the picture then comes to rest somewhere else, and the camera must follow its centre. */
  const backThenRest = () => {
    sigmaSaysUpdated();
    r!.holdCamera(held('c:A'));
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4'], 500, 300));
    toRest();
    expectHeld('c:A');
  };

  it.each([['downStage', 0], ['downStage', 2], ['downEdge', 0], ['downEdge', 2]] as const)('%s (button %i) then the camera moves: the follow lets go at once, so the picture coming to rest does not pull the camera back', (down, button) => {
    r!.holdCamera(held('c:A'));
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4']));
    sigma().emit(down, press(button));
    sigma().camState = { x: 5, y: 5, ratio: 3 }; // the reader's pan or turn
    sigma().emitCamera();
    toRest();
    expect(sigma().camState.ratio).toBe(3);
    expectNotHeld('c:A');
  });

  it.each(['downStage', 'downEdge'])('%s stops a camera animation at the press, before sigma applies the first pan step', (down) => {
    const before = sigma().cancellations;
    sigma().emit(down, press(0));
    expect(sigma().cancellations).toBeGreaterThan(before);
  });

  it.each(['upStage', 'upNode', 'upEdge'])('a press ended by %s leaves nothing behind: Back\'s own camera set is not taken for the reader', (up) => {
    sigma().emit('downStage', press(0));
    sigma().emit(up, press(0));
    backThenRest();
  });

  it('a middle or side-button press, of which sigma sends no up, is not a camera press and leaves nothing behind', () => {
    for (const button of [1, 3, 4]) sigma().emit('downStage', press(button));
    backThenRest();
  });

  it('a fit asked for lets it go', () => {
    r!.holdCamera(held('c:A'));
    r!.fit();
    expectNotHeld('c:A');
  });

  it('a new centre after the held picture lets it go: coming back to that centre later is fitted as usual', () => {
    r!.holdCamera(held('c:A'));
    void r!.show(model('c:B', ['c:B', 'c:B1']));
    void r!.show(model('c:A', ['c:A', 'c:A1', 'c:A2', 'c:A3', 'c:A4', 'c:A5', 'c:A6']));
    expectNotHeld('c:A');
  });
});
