// EXPLORE-1K-LABELS-3, owner ruling A (ask #369), all Explore graph views. Drawn the way the page draws them (Focus at rest, then the
// step, until it rests) through the real renderer and a fake sigma whose camera moves the picture:
//  1. at rest and zoomed out NO node has text. Names come only once the camera is past a zoom threshold, and past it EVERY node in view is named
//     (a long name may be cut with an ellipsis, never dropped). A hover shows the one name at any zoom.
//  2. every node is drawn with the shape and colour of its kind (Person, Company, Holding: kinds.ts).
// What is "drawn" is read from the graph sigma draws from: the label sigma must draw ('visible'), with the text and side the renderer gave it.
// The renderer measures text at 7 px a character here (no canvas); its boxes are rebuilt from that.
// Kept from EXPLORE-1K-LABELS-2: the hovered node's links in the accent, the soft hover, the clear strip under the controls, the phone's chip.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { KIND_LOOK, nodeKinds } from './kinds';
import { ELLIPSIS, LABEL_HEIGHT, labelBox, segmentHitsBox, type Box, type LabelSide } from './labels';
import { indexGraph } from './logic';
import { LiveSim } from './physics';
import { createSigmaRenderer, LIVE_MAX } from './sigmaRenderer';
import { defaultFocus, firstView, firstViewSync } from './sizes';
import { computeState, undim } from './graphState';
import { FakeSigma, box } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import { makeSyntheticGraph } from './testing/synthetic';
import { FALLBACK_THEME } from './theme';
import { ASKED_RING, HOVER_LINK_WIDTH, kindColour } from './visuals';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const kinds = nodeKinds(demo);
const bigFile = makeSyntheticGraph(2000, 5);  // OWNER-998: the 10k premise (a view over LIVE_MAX) is this synthetic file, the demo is 800 nodes
const textOf = new Map([...demo.nodes, ...bigFile.nodes].map((n) => [n.id, n.text] as const));
const W = 960, H = 752;
/** The floating controls as the desktop page lays them: 16 px from the stage's left and bottom edges, 44 px high (measured in Chromium). */
const controlsOf = (w: number, h: number) => box(16, h - 60, Math.min(800, w - 32), 44);
/** The strip at the bottom of the stage the controls stand in, with the air over them: explore.css lays a band of the stage ground over it. */
const STRIP = 16 + 44 + 16;
/** The count chip over a phone's stage (390 x 844 window, measured in Chromium). */
const PHONE_COUNT = box(12, 12, 296, 52);
const CHAR = 7;

interface Inner {
  graph: {
    forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void;
    forEachEdge(cb: (id: string, a: Record<string, unknown>, s: string, t: string) => void): void;
    getNodeAttributes(id: string): Record<string, unknown>;
    getEdgeAttributes(id: string): Record<string, unknown>;
  };
  sim: { sim: LiveSim } | null;
  queue: unknown[];
  /** The camera ratio at or below which names are on (null before the first fit). */
  namesRatio(): number | null;
}
const inner = (r: Renderer): Inner => r as unknown as Inner;
const atRest = (r: Renderer) => (inner(r).sim === null || inner(r).sim?.sim.settled === true) && inner(r).queue.length === 0;

function pageModels(): { focus: RenderModel; k1: RenderModel; k10: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { focus: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k'), k10: modelFor(bigFile, '10k') };
}

/** The screen as the fake sigma shows it now: each node's centre and disc, each link's segment, each drawn label's box and text. */
interface Screen {
  at: Map<string, { x: number; y: number; r: number }>;
  edges: { id: string; s: string; t: string; x1: number; y1: number; x2: number; y2: number }[];
  labels: Map<string, { box: Box; text: string; side: LabelSide }>;
  /** Labels sigma would pick by its own grid ('auto'): none may be left to it. */
  auto: number;
}
function screen(r: Renderer, sg: FakeSigma, w: number, h: number): Screen {
  const at = new Map<string, { x: number; y: number; r: number }>();
  const labels = new Map<string, { box: Box; text: string; side: LabelSide }>();
  let auto = 0;
  inner(r).graph.forEachNode((id, a) => {
    if (a['vis'] === 'hidden') return;
    const p = sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number });
    const rr = sg.scaleSize(a['size'] as number);
    at.set(id, { x: p.x, y: p.y, r: rr });
    if (a['labelVis'] === 'auto') auto++;
    const text = String(a['label'] ?? '');
    if (a['labelVis'] === 'visible' && text && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h) {
      const side = (a['labelPos'] as LabelSide | undefined) ?? 'right';
      labels.set(id, { box: labelBox({ x: p.x, y: p.y, r: rr, w: text.length * CHAR }, side), text, side });
    }
  });
  const edges: Screen['edges'] = [];
  inner(r).graph.forEachEdge((id, _a, s, t) => {
    const a = at.get(s), b = at.get(t);
    if (a && b) edges.push({ id, s, t, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  });
  return { at, edges, labels, auto };
}
const overlap = (a: Box, b: Box) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0 && Math.min(a[3], b[3]) - Math.max(a[2], b[2]) > 0;
const discBox = (d: { x: number; y: number; r: number }): Box => [d.x - d.r, d.x + d.r, d.y - d.r, d.y + d.r];

/** The nodes in view: centre inside the stage less the strip of the controls (and, on a phone, the count chip and the tool column). */
function inView(s: Screen, w: number, h: number, top = 0, right = 0): string[] {
  return [...s.at].filter(([, d]) => d.x >= 0 && d.x <= w - right && d.y >= top && d.y <= h - STRIP).map(([id]) => id);
}

/** Label clashes: two labels that overlap, a label on another node's disc, a label on a link. */
function clashes(s: Screen): { labels: number; discs: number; links: number } {
  const ls = [...s.labels];
  let labels = 0, discs = 0, links = 0;
  for (let i = 0; i < ls.length; i++) {
    const [id, l] = ls[i]!;
    for (let j = i + 1; j < ls.length; j++) if (overlap(l.box, ls[j]![1].box)) labels++;
    for (const [n, d] of s.at) if (n !== id && overlap(l.box, discBox(d))) discs++;
    for (const e of s.edges) if (segmentHitsBox(e, l.box)) links++;
  }
  return { labels, discs, links };
}

/** Every node in view is named: its own full name, or a cut of it that ends in the ellipsis. Returns how many are cut. */
function expectAllNamed(name: string, s: Screen, ids: string[]): number {
  let cut = 0;
  const missing = ids.filter((id) => !s.labels.has(id));
  expect(missing.map((id) => textOf.get(id)), `${name}: nodes in view with no name`).toEqual([]);
  for (const id of ids) {
    const t = s.labels.get(id)!.text;
    const full = textOf.get(id)!;
    if (t === full) continue;
    cut++;
    expect(t.endsWith(ELLIPSIS) && full.startsWith(t.slice(0, -1)) && t.length - 1 >= 3, `${name}: ${id} shows "${t}" for "${full}"`).toBe(true);
  }
  return cut;
}

/** The page path on a stage of w x h: Focus at rest, then `step` with the page's timers running while it settles, to rest, then the pass at rest. */
function restOn(rig: Rig, w: number, h: number, opts: { phone?: boolean; step?: 'k1' | 'k10' | 'focus' } = {}): { r: Renderer; sg: FakeSigma; m: RenderModel; rest: Screen } {
  const models = pageModels();
  const el = makeEl(w, h, opts.phone ? box(0, 0, 0, 0) : controlsOf(w, h));
  if (opts.phone) {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }));
    el.others['.gc-group'] = box(w - 64, 12, 52, 144);
    el.others['.gc-list'] = box(w - 56, 164, 44, 44);
    el.others['.gc-count'] = PHONE_COUNT;
  }
  const r = createSigmaRenderer(el as unknown as HTMLElement, { reducedMotion: false });
  const sg = rig.sigma();
  // real sigma draws a disc smaller as the camera moves out (size over the square root of the ratio)
  sg.scaleSize = (s: number) => s / Math.sqrt(sg.camState.ratio);
  void r.show(models.focus);
  rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
  vi.advanceTimersByTime(1000);
  const m = opts.step === 'focus' ? models.focus : opts.step === 'k10' ? models.k10 : models.k1;
  if (m !== models.focus) {
    void r.show(m);
    rig.pump(10);
    vi.advanceTimersByTime(200);
    rig.pump(8000, () => atRest(r) && rig.frames.length === 0);
    vi.advanceTimersByTime(1000);
    rig.pump(100);
  }
  return { r, sg, m, rest: screen(r, sg, w, h) };
}

/** Put the camera at a ratio round a point in graph units, let the pass run, and read the screen. */
function look(r: Renderer, sg: FakeSigma, x: number, y: number, ratio: number, w = W, h = H): Screen {
  sg.camState = { x, y, ratio };
  sg.emitCamera('updated');
  vi.advanceTimersByTime(1000);
  return screen(r, sg, w, h);
}

/** The middle of the biggest group of nodes (the 446-node island with the three hub stars), in graph units. */
function bigMiddle(r: Renderer, m: RenderModel): { x: number; y: number } {
  const hub = [...m.degrees].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
  const a = inner(r).graph.getNodeAttributes(hub);
  return { x: a['x'] as number, y: a['y'] as number };
}

describe('the 1k step on the desktop stage: no names at rest, every name in view past the zoom threshold', () => {
  let rig: Rig;
  let r: Renderer;
  let sg: FakeSigma;
  let k1: RenderModel;
  let rest: Screen;
  let restCam = { x: 0, y: 0, ratio: 1 };
  let at = 0;

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rig = installRig();
    FakeSigma.followCamera = true;
    ({ r, sg, m: k1, rest } = restOn(rig, W, H));
    restCam = { ...sg.camState };
    at = inner(r).namesRatio() ?? 0;
  });
  afterAll(() => { r.destroy(); rig.restore(); vi.useRealTimers(); });

  it('is the 1k view at rest, fitted to the desktop stage, with a zoom threshold closer than the fit', () => {
    expect(k1.nodes.length).toBe(800);
    expect(atRest(r)).toBe(true);
    expect(at).toBeGreaterThan(0);
    console.log(`1k: fitted ratio ${restCam.ratio.toFixed(3)}, names from ratio ${at.toFixed(3)} (${(restCam.ratio / at).toFixed(2)} times closer than the fit)`);
    expect(restCam.ratio / at).toBeGreaterThanOrEqual(1.25);
  });

  it('at rest: no node text at all, and none left to sigma\'s own grid', () => {
    expect([...rest.labels.values()].map((l) => l.text)).toEqual([]);
    expect(rest.auto).toBe(0);
  });

  it('zoomed in but not yet past the threshold (2% short of it, on the biggest group): still no node text', () => {
    const c = bigMiddle(r, k1);
    for (const k of [1, 1.2, 1.6]) {
      const ratio = Math.max(at * 1.02, restCam.ratio / k);
      const s = look(r, sg, c.x, c.y, ratio);
      expect(s.labels.size, `ratio ${ratio.toFixed(3)}`).toBe(0);
    }
    const s = look(r, sg, c.x, c.y, at * 1.02);
    expect(s.labels.size).toBe(0);
    expect(s.auto).toBe(0);
  });

  it('just past the threshold, on the biggest group and on a sparse corner: every node in view is named (cut with an ellipsis at worst), clear of the controls', () => {
    const c = bigMiddle(r, k1);
    const sparse = (() => { const a = inner(r).graph.getNodeAttributes(k1.nodes[k1.nodes.length - 1]!.id); return { x: a['x'] as number, y: a['y'] as number }; })();
    for (const [name, p] of [['biggest group', c], ['last island', sparse]] as const) {
      const s = look(r, sg, p.x, p.y, at * 0.99);
      const ids = inView(s, W, H);
      const cut = expectAllNamed(name, s, ids);
      const cl = clashes(s);
      console.log(`threshold, ${name}: ${ids.length} nodes in view, all ${s.labels.size} named, ${cut} cut; overlaps: ${cl.labels} label on label, ${cl.discs} label on node, ${cl.links} label on link`);
      expect(ids.length).toBeGreaterThan(10);
      for (const [id, l] of s.labels) expect(l.box[3], `${id} clear of the controls`).toBeLessThanOrEqual(H - STRIP + 0.001);
    }
  });

  // ORBIT RULING 28 Nov item 3: names fully readable at 4 times, no ellipsis there. The earlier build cut 54 of 92 at 4 times: force-graph's engine at
  // 90 px links with 3 px round each disc stood a hub's leaves far closer than the picture's median spacing (which sets the threshold).
  it('back out past the threshold (and back to the fit) every name goes again', () => {
    const c = bigMiddle(r, k1);
    expect(look(r, sg, c.x, c.y, at * 0.5).labels.size).toBeGreaterThan(0);
    expect(look(r, sg, c.x, c.y, at * 1.05).labels.size).toBe(0);
    sg.camState = { ...restCam };
    sg.emitCamera('updated');
    vi.advanceTimersByTime(1000);
    expect(screen(r, sg, W, H).labels.size).toBe(0);
  });

  it('a hover at rest shows the one name, in full, and no other (not its neighbours); the soft hover and the accent links stay', () => {
    const hub = [...k1.degrees].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
    sg.emit('enterNode', { node: hub });
    vi.advanceTimersByTime(1000);
    const g = inner(r).graph;
    const near = new Set<string>();
    const nearEdges = new Set<string>();
    g.forEachEdge((id, _a, s, t) => { if (s === hub || t === hub) { nearEdges.add(id); near.add(s === hub ? t : s); } });
    const s = screen(r, sg, W, H);
    expect([...s.labels.keys()]).toEqual([hub]);
    expect(s.labels.get(hub)!.text).toBe(textOf.get(hub));
    let others = 0;
    g.forEachNode((id, a) => {
      if (id === hub || near.has(id)) return;
      others++;
      expect(a['opacity'] as number, id).toBeGreaterThanOrEqual(0.85);
      expect(a['color'], id).toBe(kindColour(FALLBACK_THEME, kinds.get(id)!));
    });
    expect(others).toBeGreaterThan(610);  // OWNER-998B: the 800-node cut (was 800)
    for (const e of nearEdges) expect([g.getEdgeAttributes(e)['color'], g.getEdgeAttributes(e)['size']], e).toEqual([FALLBACK_THEME.linkHover, HOVER_LINK_WIDTH]);
    sg.emit('leaveNode', {});
    vi.advanceTimersByTime(1000);
    expect(screen(r, sg, W, H).labels.size).toBe(0);
    g.forEachNode((id, a) => expect(a['opacity'], id).toBe(1));
  });

  it('every node is drawn in the shape and colour of its kind (from the links of the whole data)', () => {
    const g = inner(r).graph;
    const seen = { person: 0, company: 0, holding: 0 };
    g.forEachNode((id, a) => {
      const k = kinds.get(id)!;
      seen[k]++;
      expect(a['ring'], id).toBe(KIND_LOOK[k].ring);
      expect(a['color'], id).toBe(kindColour(FALLBACK_THEME, k));
      expect(a['hole'], id).toBe(FALLBACK_THEME.well);
    });
    console.log(`1k view kinds: ${JSON.stringify(seen)}`);
    expect(seen.person + seen.company + seen.holding).toBe(800);
    for (const k of ['person', 'company', 'holding'] as const) expect(seen[k], k).toBeGreaterThan(50);
  });

  it('no name reaches into the strip of the controls at the threshold or closer, while nodes do pass under it', () => {
    // the lowest node at rest is put in the middle of the strip at each zoom, so nodes do pass under it
    const low = [...rest.at.values()].reduce((a, d) => (d.y > a.y ? d : a));
    const over = sg.viewportToGraph(low);
    const anchor = { x: W / 2, y: H - STRIP / 2 };
    let under = 0;
    for (const k of [1, 2, 4]) {
      const ratio = at / k;
      const s = look(r, sg, over.x - (anchor.x - W / 2) * ratio, over.y - (anchor.y - H / 2) * ratio, ratio);
      const strip: Box = [0, W, H - STRIP, H];
      expect([...s.labels].filter(([, l]) => overlap(l.box, strip)).map(([id]) => id), `${k}x`).toEqual([]);
      expectAllNamed(`bottom ${k}x`, s, inView(s, W, H));
      under += [...s.at.values()].filter((d) => d.y > H - STRIP && d.y < H && d.x > 0 && d.x < W).length;
    }
    expect(under).toBeGreaterThan(0);
    sg.camState = { ...restCam };
    sg.emitCamera('updated');
    vi.advanceTimersByTime(1000);
  });
});

describe('every Explore graph view: Focus and 10k follow the same rule', () => {
  it('Focus at rest: no names (no answer lit); past its threshold every node in view is named', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = installRig();
    FakeSigma.followCamera = true;
    try {
      const { r, sg, m, rest } = restOn(rig, W, H, { step: 'focus' });
      expect(m.step).toBe('focus');
      expect(rest.labels.size).toBe(0);
      const at = inner(r).namesRatio()!;
      expect(sg.camState.ratio / at).toBeGreaterThanOrEqual(1.25);
      const s = look(r, sg, sg.camState.x, sg.camState.y, at * 0.99);
      const ids = inView(s, W, H);
      const cut = expectAllNamed('focus', s, ids);
      console.log(`Focus: ${m.nodes.length} nodes, names ${(sg.camState.ratio).toFixed(3)}; past the threshold ${ids.length} in view, ${cut} cut`);
      expect(ids.length).toBeGreaterThan(5);
      r.destroy();
    } finally { rig.restore(); vi.useRealTimers(); }
  });

  it('10k (above the live limit) at rest: no names; past its threshold every node in view is named', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = installRig();
    FakeSigma.followCamera = true;
    try {
      const { r, sg, m, rest } = restOn(rig, W, H, { step: 'k10' });
      expect(m.nodes.length).toBeGreaterThan(LIVE_MAX);  // OWNER-998: a synthetic file over the live limit (the demo is 800 nodes)
      expect(rest.labels.size).toBe(0);
      expect(rest.auto).toBe(0);
      const at = inner(r).namesRatio()!;
      const c = bigMiddle(r, m);
      expect(look(r, sg, c.x, c.y, at * 1.02).labels.size).toBe(0);
      const s = look(r, sg, c.x, c.y, at * 0.99);
      const ids = inView(s, W, H);
      const cut = expectAllNamed('10k', s, ids);
      console.log(`10k: ${m.nodes.length} nodes; past the threshold ${ids.length} in view, ${cut} cut`);
      expect(ids.length).toBeGreaterThan(10);
      r.destroy();
    } finally { rig.restore(); vi.useRealTimers(); }
  });
});

describe('Focus keeps the strong hover dim', () => {
  it('in Focus, a hover dims every node but the hovered one and its neighbours (opacity under 0.5)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = installRig();
    try {
      const m = pageModels();
      const r = createSigmaRenderer(makeEl(W, H) as unknown as HTMLElement, { reducedMotion: false });
      void r.show(m.focus);
      rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
      const hub = m.focus.nodes.map((n) => n.id).sort((a, b) => (m.focus.degrees.get(b) ?? 0) - (m.focus.degrees.get(a) ?? 0))[0]!;
      rig.sigma().emit('enterNode', { node: hub });
      const g = inner(r).graph;
      const near = new Set<string>([hub]);
      g.forEachEdge((_id, _a, s, t) => { if (s === hub) near.add(t); if (t === hub) near.add(s); });
      let dimmed = 0;
      g.forEachNode((id, a) => { if (!near.has(id) && a['halo'] !== 'visible' && a['haloBorderWidth'] === 0) { dimmed++; expect(a['opacity'] as number, id).toBeLessThan(0.5); } });
      expect(dimmed).toBeGreaterThan(0);
      r.destroy();
    } finally { rig.restore(); vi.useRealTimers(); }
  });
});

describe('the 1k step on a phone', () => {
  it('390 x 844 window (stage 374 x 624): nothing at rest; past the threshold every node in view named, below the count chip and left of the tool column', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const rig = installRig();
    FakeSigma.followCamera = true;
    try {
      const w = 374, h = 624;
      const { r, sg, m, rest } = restOn(rig, w, h, { phone: true });
      expect(rest.labels.size).toBe(0);
      const at = inner(r).namesRatio()!;
      const c = bigMiddle(r, m);
      const s = look(r, sg, c.x, c.y, at * 0.99, w, h);
      // on a phone there is no bottom strip: the bar is under the stage, not over it. In view: a name beside the node fits between the count
      // chip and the stage's bottom edge (a node half under the chip, by the tool column, had no side for its name: PHYSICS-NEO4J run 4)
      const ids = [...s.at].filter(([, d]) => d.x >= 0 && d.x <= w - 64 && d.y >= PHONE_COUNT.bottom + LABEL_HEIGHT / 2 && d.y <= h - LABEL_HEIGHT / 2).map(([id]) => id);
      expectAllNamed('phone', s, ids);
      for (const [id, l] of s.labels) {
        expect(l.box[2], `${id} below the count chip`).toBeGreaterThanOrEqual(PHONE_COUNT.bottom - 0.001);
        expect(l.box[1], `${id} left of the tools`).toBeLessThanOrEqual(w - 64 + 0.001);
      }
      console.log(`phone 374x624: past the threshold ${ids.length} in view, all named`);
      r.destroy();
    } finally { rig.restore(); vi.useRealTimers(); }
  });
});

// OWNER-981 (owner #981, #982), replacing REVIEW-PHYSICS-LIB-1128 SHOULD-7 and D-70's leader label: the landing's 1k picture rings the company and lights
// its chain (the first view's marks, askedNameOnly), and draws NO name for them at the default zoom. At that zoom the chain is a knot (a link is about 11
// screen px, a name about 140 px): every side sigma can draw the name on covered chain nodes, so a forced name was a pile. The ring says which company; its
// name comes at the label zoom like any other node's, and then the placer gives it room.
describe('the 1k step with the first view\'s marks: the ringed company\'s name follows the zoom rule', () => {
  let rig: Rig;
  let r: Renderer;
  let sg: FakeSigma;
  let asked = '';
  let rest: Screen;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rig = installRig();
    FakeSigma.followCamera = true;
    ({ r, sg } = restOn(rig, W, H));
    const first = firstView(indexGraph(demo), demo)!;
    r.mark({ ...undim(computeState(demo, first.sync)), focus: null, bands: false, askedNameOnly: true }, false);
    rig.pump(100);
    vi.advanceTimersByTime(1000);
    rig.pump(100);
    asked = first.sync.focus!;
    rest = screen(r, sg, W, H);
  });
  afterAll(() => { r.destroy(); rig.restore(); vi.useRealTimers(); });

  it('desktop stage at rest: the company is ringed and the chain lit, and no name is drawn', () => {
    expect(inner(r).graph.getNodeAttributes(asked)['halo']).toBe('visible');
    expect(inner(r).graph.getNodeAttributes(asked)['labelWant']).toBe('auto');
    expect([...rest.labels.keys()]).toEqual([]);
    expect(rest.auto).toBe(0);
  });
  it('past the label zoom it is named like every other node in view, in full', () => {
    const at = inner(r).namesRatio()!;
    const a = inner(r).graph.getNodeAttributes(asked);
    const s = look(r, sg, a['x'] as number, a['y'] as number, at * 0.5);
    const l = s.labels.get(asked);
    expect(l, 'the ringed company is named once the camera is closer than the threshold').toBeDefined();
    expect(l!.text).toBe(textOf.get(asked));
  });
});
