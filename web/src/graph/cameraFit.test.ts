// The fit leaves room for the floating controls and for the widest label. Pads: bottom = the part of the stage the controls cover + 16 px,
// left and right = half the widest label + 8 px. Measured against rects the test sets (a fake element), with a fake sigma whose camera
// really moves the picture, so what is checked is where the nodes land on screen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTROLS_AIR, LABEL_AIR, LABEL_GAP, LABEL_PAD_CAP, TOOLS_LABEL_SHARE, TOP_PAD, extentDx, extentRatio, fitOffset, fitPads, fitRatio } from './camera';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma, box, type FakeBox } from './testing/fakeSigma';
import { installRig, makeEl, type FakeEl, type Rig } from './testing/rig';
import type { NodeChip } from '../contracts/ui';
import type { GraphMarks } from './graphState';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

describe('fitPads (pure)', () => {
  const stage = box(0, 0, 900, 500);
  it('bottom pad is the overlap of the controls with the stage plus 16 px', () => {
    expect(fitPads(stage, box(16, 444, 400, 40), 100).bottom).toBe(56 + CONTROLS_AIR);
    expect(fitPads(stage, box(16, 400, 400, 40), 100).bottom).toBe(100 + CONTROLS_AIR);
  });
  it('controls that sit below the stage (a phone: their own row) cover nothing, so the bottom pad is the air alone; no controls the same', () => {
    expect(fitPads(stage, box(0, 520, 390, 80), 100).bottom).toBe(CONTROLS_AIR);
    expect(fitPads(stage, null, 100).bottom).toBe(CONTROLS_AIR);
  });
  it('P1a: a cover (the part of the stage a bottom sheet hides) is the bottom pad when it is larger than the controls overlap: max(overlap, cover) + air', () => {
    expect(fitPads(stage, box(16, 400, 400, 40), 100, 300).bottom).toBe(300 + CONTROLS_AIR);
    expect(fitPads(stage, box(16, 400, 400, 40), 100, 60).bottom).toBe(100 + CONTROLS_AIR);
    expect(fitPads(stage, null, 100, 250).bottom).toBe(250 + CONTROLS_AIR);
  });
  it('P1a: controls with no box at all (display: contents on a phone reports 0,0,0,0) cover nothing; the cover still counts', () => {
    expect(fitPads(stage, box(0, 0, 0, 0), 100).bottom).toBe(CONTROLS_AIR);
    expect(fitPads(stage, box(0, 0, 0, 0), 100, 120).bottom).toBe(120 + CONTROLS_AIR);
  });
  it('P1a: cover 0 or absent is today (no change for desktop)', () => {
    for (const c of [box(16, 444, 400, 40), box(0, 520, 390, 80), null]) {
      expect(fitPads(stage, c, 100, 0)).toEqual(fitPads(stage, c, 100));
    }
  });
  it('left and right pads are half the widest label plus 8 px, and a very long label is capped', () => {
    const p = fitPads(stage, null, 128);
    expect(p.left).toBe(64 + LABEL_AIR);
    expect(p.right).toBe(64 + LABEL_AIR);
    expect(fitPads(stage, null, 0).left).toBe(LABEL_AIR);
    expect(fitPads(stage, null, 900).left).toBe(LABEL_PAD_CAP / 2 + LABEL_AIR);
    expect(p.top).toBe(TOP_PAD);
  });
  describe('P1a-fix1: a phone with a tool column on the right edge (asymmetric pads)', () => {
    // the column is 44 px wide and 12 px in from the edge: it takes 56 px of the stage's right side
    const TOOLS = 56;
    const table: [number, number, number][] = [
      // [stage width, widest label, right pad]: tools + air + gap + the label (the label hangs right of the disc), left = air only
      [360, 0, TOOLS + LABEL_AIR + LABEL_GAP],
      [360, 100, TOOLS + LABEL_AIR + LABEL_GAP + 100],
      [360, 125, TOOLS + LABEL_AIR + LABEL_GAP + 125],
      [390, 100, TOOLS + LABEL_AIR + LABEL_GAP + 100],
      [390, 125, TOOLS + LABEL_AIR + LABEL_GAP + 125],
    ];
    for (const [w, label, right] of table) {
      it(`${w} wide, widest label ${label}: right ${right}, left ${LABEL_AIR}`, () => {
        const p = fitPads(box(0, 0, w, 600), null, label, 0, TOOLS);
        expect(p.right).toBe(right);
        expect(p.left).toBe(LABEL_AIR);
        expect(p.top).toBe(TOP_PAD);
      });
    }
    it('the label part is capped at a share of the stage (a long name must not squeeze the picture to nothing), and by the usual cap', () => {
      expect(fitPads(box(0, 0, 360, 600), null, 400, 0, TOOLS).right).toBe(TOOLS + LABEL_AIR + LABEL_GAP + Math.round(360 * TOOLS_LABEL_SHARE));
      expect(fitPads(box(0, 0, 390, 600), null, 400, 0, TOOLS).right).toBe(TOOLS + LABEL_AIR + LABEL_GAP + Math.round(390 * TOOLS_LABEL_SHARE));
      expect(fitPads(box(0, 0, 900, 600), null, 900, 0, TOOLS).right).toBe(TOOLS + LABEL_AIR + LABEL_GAP + LABEL_PAD_CAP);
    });
    it('no tool column (0, or absent) is the symmetric fit of today', () => {
      expect(fitPads(box(0, 0, 360, 600), null, 128, 0, 0)).toEqual(fitPads(box(0, 0, 360, 600), null, 128));
    });
    it('the offset moves the picture left of the middle, by half the difference of the pads', () => {
      const p = fitPads(box(0, 0, 360, 600), null, 100, 0, TOOLS);
      expect(fitOffset(p).dx).toBe((p.left - p.right) / 2);
      expect(fitOffset(p).dx).toBeLessThan(0);
    });
  });

  it('the offset is how far the padded box centre sits from the stage centre', () => {
    expect(fitOffset({ top: 70, bottom: 72, left: 72, right: 72 })).toEqual({ dx: 0, dy: -1 });
    expect(fitOffset({ top: 70, bottom: 16, left: 40, right: 100 })).toEqual({ dx: -30, dy: 27 });
  });
  it('the ratio fills the room that is left and never closes in past the minimum', () => {
    const pads = { top: 70, bottom: 72, left: 72, right: 72 };
    expect(fitRatio({ w: 600, h: 100 }, 900, 500, pads, 12)).toBeCloseTo(600 / (900 - 144 - 24), 6);
    expect(fitRatio({ w: 10, h: 10 }, 900, 500, pads, 12)).toBe(0.3);
  });
});

describe('P1a-fix2: the phone fit on per-node extents (each disc plus its own label), centred in the free zone', () => {
  const TOOLS = 56;
  const D = 12; // the disc margin the renderer passes
  // a spread like the real picture: the widest label belongs to a node on the LEFT, the rightmost node has a short label
  const pts = [
    { x: -300, label: 126 }, { x: -180, label: 70 }, { x: -60, label: 49 }, { x: 40, label: 56 },
    { x: 150, label: 63 }, { x: 260, label: 28 },
  ];
  for (const w of [360, 390]) {
    it(`${w} wide: the extent is centred in the free zone (left slack equals right slack) and no label passes the tool column`, () => {
      const zone = { left: LABEL_AIR, right: w - TOOLS - LABEL_AIR };
      const r = extentRatio(pts, w, zone, D);
      const dx = extentDx(pts, r, w, zone, D);
      const cx = (-300 + 260) / 2;
      const sx = (x: number) => w / 2 + dx + (x - cx) / r;
      const hang = (l: number) => (l > 0 ? LABEL_GAP + Math.min(LABEL_PAD_CAP, l, w * TOOLS_LABEL_SHARE) : 0);
      const leftEdge = Math.min(...pts.map((p) => sx(p.x) - D));
      const rightEdge = Math.max(...pts.map((p) => sx(p.x) + D + hang(p.label)));
      expect(Math.abs((leftEdge - 0) - (w - TOOLS - rightEdge))).toBeLessThanOrEqual(1);
      expect(rightEdge).toBeLessThanOrEqual(zone.right + 0.5);
      expect(leftEdge).toBeGreaterThanOrEqual(zone.left - 0.5);
      // it fills the zone: the old one-widest-label pad left far more unused room
      expect(rightEdge - leftEdge).toBeGreaterThan((zone.right - zone.left) - 2);
    });
    it(`${w} wide: it uses more of the width than the single widest-label pad did`, () => {
      const zone = { left: LABEL_AIR, right: w - TOOLS - LABEL_AIR };
      const old = fitPads(box(0, 0, w, 600), null, 126, 0, TOOLS);
      const rOld = fitRatio({ w: 560, h: 0 }, w, 600, old, D);
      expect(extentRatio(pts, w, zone, D)).toBeLessThan(rOld);
    });
  }
  it('no points, or one point, is not an error', () => {
    const zone = { left: 8, right: 300 };
    expect(extentRatio([], 360, zone, D)).toBe(0);
    expect(extentDx([], 1, 360, zone, D)).toBe(0);
    expect(extentRatio([{ x: 5, label: 50 }], 360, zone, D)).toBe(0);
  });
  it('a label too wide for the zone is capped, not a division by zero', () => {
    const zone = { left: 8, right: 100 };
    const r = extentRatio([{ x: 0, label: 400 }, { x: 500, label: 400 }], 360, zone, D);
    expect(Number.isFinite(r)).toBe(true);
    expect(r).toBeGreaterThan(0);
  });
});

describe('the renderer fits the nodes inside the padded box', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  beforeEach(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

  const chips = (n: number, text: (i: number) => string): NodeChip[] => Array.from({ length: n }, (_, i) => ({ id: `c:N${i}`, label: 'Company', text: text(i), sub: null, badge: null }));
  /** A picture of nodes on a ring (a wide spread), laid out at fixed places so the fit is the only thing that moves the camera. */
  function model(nodes: NodeChip[]): RenderModel {
    const layout: Record<string, [number, number]> = {};
    nodes.forEach((n, i) => { const a = (i / nodes.length) * Math.PI * 2; layout[n.id] = [Math.cos(a) * 300, Math.sin(a) * 180]; });
    return { nodes, edges: [], layout, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: false };
  }
  function open(el: FakeEl, nodes: NodeChip[]): Record<string, { x: number; y: number }> {
    r = createSigmaRenderer(el as unknown as HTMLElement, { reducedMotion: true });
    void r.show(model(nodes));
    const sg = FakeSigma.made.at(-1)!;
    const g = (r as unknown as { graph: { forEachNode(f: (id: string, a: Record<string, unknown>) => void): void } }).graph;
    const out: Record<string, { x: number; y: number }> = {};
    g.forEachNode((id, a) => { out[id] = sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }); });
    return out;
  }

  /**
   * Owner ruling A (EXPLORE-1K-LABELS-3) and OWNER-981: a name is forced only on the node the pointer is on (lighting a node never forces its name), so
   * the fit leaves room only for a forced name. These cases light every node and then force every name the way the renderer reads a forced one
   * (labelWant 'visible'), so every name shows at the fit and the fit's room for names is what is measured, as it was when a lit node was named.
   */
  function openLit(el: FakeEl, nodes: NodeChip[]): Record<string, { x: number; y: number }> {
    open(el, nodes);
    const ids = nodes.map((n) => n.id);
    r!.mark({ nodes: new Map(ids.map((id) => [id, { mark: 'lit', glow: null }])), edges: new Map(), glowOrder: [], focus: null, unknown: { nodes: [], edges: [] } } as unknown as GraphMarks, false);
    const g = (r as unknown as { graph: { forEachNode(f: (id: string, a: Record<string, unknown>) => void): void; setNodeAttribute(id: string, k: string, v: unknown): void } }).graph;
    for (const id of ids) g.setNodeAttribute(id, 'labelWant', 'visible');
    r!.fit();
    const sg = FakeSigma.made.at(-1)!;
    const out: Record<string, { x: number; y: number }> = {};
    g.forEachNode((id, a) => { out[id] = sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }); });
    return out;
  }

  it('no node lit: the fit leaves no room for names that do not show at rest (the widest name does not narrow the picture)', () => {
    const el = makeEl(390, 400, box(0, 410, 390, 90));
    el.ownerDocument = { documentElement: {}, createElement: () => ({ getContext: () => ({ set font(_f: string) {}, measureText: (t: string) => ({ width: t.length * 7 }) }) }) };
    const at = open(el, chips(8, (i) => (i === 2 ? 'Brindle Mill Foods Ltd' : 'Co')));
    const left = Math.min(...Object.values(at).map((p) => p.x));
    expect(left).toBeLessThan(('Brindle Mill Foods Ltd'.length * 7) / 2 + LABEL_AIR - 1);
    expect(left).toBeGreaterThanOrEqual(LABEL_AIR + 12 - 1);
  });

  it('desktop: the controls float over the bottom-left of the stage; the lowest node clears them by at least 16 px', () => {
    const el = makeEl(900, 500, box(16, 444, 420, 40));
    const at = open(el, chips(8, () => 'Company'));
    const lowest = Math.max(...Object.values(at).map((p) => p.y));
    expect(lowest).toBeLessThanOrEqual(444 - 16);
    const top = Math.min(...Object.values(at).map((p) => p.y));
    expect(top).toBeGreaterThanOrEqual(70 - 1);
  });

  // FIX-EXPLORE-WHOLE F2: the run line is a chip floating just above the controls (runLine.css), so the controls' own box does not include it. The
  // opening 1k picture used the whole stage and ran under the line's text; the fit now leaves the chip's band clear too.
  it('F2 desktop: the run line floats above the controls, and the lowest node clears its top by at least 16 px (it did clear only the controls)', () => {
    const el = makeEl(900, 500, box(16, 444, 420, 40));
    el.others['.gc-run'] = box(16, 396, 640, 40);
    const at = open(el, chips(8, () => 'Company'));
    const lowest = Math.max(...Object.values(at).map((p) => p.y));
    expect(lowest).toBeLessThanOrEqual(396 - 16);
  });

  it('F2: a run line that wraps to two lines (a taller chip) leaves a taller band; no chip, or an empty one (data-empty), leaves today\'s fit', () => {
    const lowestWith = (chip: FakeBox | null, empty = false) => {
      const el = makeEl(900, 500, box(16, 444, 420, 40));
      if (chip) el.others['.gc-run'] = chip;
      if (chip && empty) el.empty.add('.gc-run');
      const at = open(el, chips(8, () => 'Company'));
      r!.destroy();
      r = null;
      return Math.max(...Object.values(at).map((p) => p.y));
    };
    const none = lowestWith(null);
    expect(none).toBeGreaterThan(396 - 16); // today: only the controls' 444 px top holds the picture up
    expect(lowestWith(box(16, 396, 640, 40), true), 'a chip with no line yet covers nothing').toBe(none);
    expect(lowestWith(box(16, 396, 640, 40))).toBeLessThan(none);
    expect(lowestWith(box(16, 360, 640, 76))).toBeLessThan(lowestWith(box(16, 396, 640, 40)));
  });

  it('F2 phone: the run line sits in the flow below the stage (zero overlap), so the picture may use the bottom of the stage', () => {
    const el = makeEl(390, 400, box(0, 0, 0, 0));
    el.others['.gc-run'] = box(12, 408, 366, 40);
    const at = open(el, chips(8, () => 'Company'));
    const lowest = Math.max(...Object.values(at).map((p) => p.y));
    expect(lowest).toBeGreaterThan(400 - 90);
    expect(lowest).toBeLessThanOrEqual(400 - 16);
  });

  it('17c-B: the run line caption sits above the controls; no node disc and no name box of a ring of ten lit nodes is under it', () => {
    const names = (i: number) => `Stratum ${25 + i} Ltd`;
    const el = makeEl(900, 500, box(16, 444, 420, 40));
    const caption = box(16, 376, 660, 52);    // two lines of "Relate found 9 of the 10 shown..." just above the controls
    el.others['.gc-run'] = caption;
    el.ownerDocument = { documentElement: {}, createElement: () => ({ getContext: () => ({ set font(_f: string) {}, measureText: (t: string) => ({ width: t.length * 7 }) }) }) };
    const nodes = chips(10, names);
    const at = openLit(el, nodes);
    const hits = nodes.filter((n) => {
      const p = at[n.id]!;
      const disc = { left: p.x - 12, right: p.x + 12, top: p.y - 12, bottom: p.y + 12 };
      const name = { left: p.x + 12 + 6, right: p.x + 12 + 6 + n.text.length * 7, top: p.y - 8, bottom: p.y + 8 };
      return [disc, name].some((b) => b.left < caption.right && b.right > caption.left && b.top < caption.bottom && b.bottom > caption.top);
    });
    expect(hits.map((n) => n.text)).toEqual([]);
  });

  it('a phone: the controls are below the stage (zero overlap), so the picture may use the bottom of the stage', () => {
    const el = makeEl(390, 400, box(0, 410, 390, 90));
    const at = open(el, chips(8, () => 'Company'));
    const lowest = Math.max(...Object.values(at).map((p) => p.y));
    expect(lowest).toBeGreaterThan(400 - 90); // not held up by controls that are not there
    expect(lowest).toBeLessThanOrEqual(400 - 16);
  });

  it('P1a: setCover(px) is read by the next fit: the lowest node clears the cover plus 16 px; setCover(0) puts it back', () => {
    const el = makeEl(390, 700, box(0, 710, 390, 90));
    const nodes = chips(8, () => 'Company');
    const at = open(el, nodes);
    const before = Math.max(...Object.values(at).map((p) => p.y));
    expect(before).toBeGreaterThan(700 - 300 - 16); // without a cover the picture uses the bottom of the stage
    r!.setCover!(350);
    r!.fit();
    const sg = FakeSigma.made.at(-1)!;
    const g = (r as unknown as { graph: { forEachNode(f: (id: string, a: Record<string, unknown>) => void): void } }).graph;
    const ys: number[] = [];
    g.forEachNode((_id, a) => { ys.push(sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }).y); });
    expect(Math.max(...ys)).toBeLessThanOrEqual(700 - 350 - 16 + 1);
    r!.setCover!(0);
    r!.fit();
    const ys2: number[] = [];
    g.forEachNode((_id, a) => { ys2.push(sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }).y); });
    expect(Math.max(...ys2)).toBeCloseTo(before, 0);
  });

  it('390 wide: the widest label shown at rest ("Brindle Mill Foods Ltd", lit) is not cut off at the left or right edge', () => {
    const el = makeEl(390, 400, box(0, 410, 390, 90));
    const fonts = { measured: [] as string[] };
    el.ownerDocument = { documentElement: {}, createElement: () => ({ getContext: () => ({ set font(f: string) { fonts.measured.push(f); }, measureText: (t: string) => ({ width: t.length * 7 }) }) }) };
    const names = chips(8, (i) => (i === 2 ? 'Brindle Mill Foods Ltd' : 'Co'));
    const at = openLit(el, names);
    const widest = 'Brindle Mill Foods Ltd'.length * 7;
    const left = Math.min(...Object.values(at).map((p) => p.x));
    const right = Math.max(...Object.values(at).map((p) => p.x));
    expect(left).toBeGreaterThanOrEqual(widest / 2 + LABEL_AIR - 1);
    expect(right).toBeLessThanOrEqual(390 - (widest / 2 + LABEL_AIR) + 1);
  });

  describe('P1a-fix1: the tool column on a phone', () => {
    const phone = (matches: boolean) => vi.stubGlobal('matchMedia', () => ({ matches, addEventListener() {}, removeEventListener() {} }));
    const fakeFont = (el: FakeEl) => { el.ownerDocument = { documentElement: {}, createElement: () => ({ getContext: () => ({ set font(_f: string) {}, measureText: (t: string) => ({ width: t.length * 7 }) }) }) }; };
    const LONG = 'Brindle Mill Foods'; // 126 px with the fake font; the ring puts the node with index 0 at the far right
    for (const w of [360, 390]) {
      it(`${w} wide: the widest label ends left of the tool column, and the picture is not cut at the left`, () => {
        phone(true);
        const el = makeEl(w, 520, box(0, 0, 0, 0));
        el.others['.gc-group'] = box(w - 56, 12, 44, 140);
        el.others['.gc-list'] = box(w - 56, 170, 44, 44);
        fakeFont(el);
        const at = openLit(el, chips(8, (i) => (i === 0 ? LONG : 'Co')));
        const rightmost = Object.values(at).reduce((a, p) => (p.x > a.x ? p : a));
        const labelEnd = rightmost.x + 12 + LABEL_GAP + LONG.length * 7;
        expect(labelEnd).toBeLessThanOrEqual(w - 56 - LABEL_AIR + 1);
        expect(Math.min(...Object.values(at).map((p) => p.x))).toBeGreaterThanOrEqual(LABEL_AIR + 12 - 1);
      });
    }

    for (const w of [360, 390]) {
      it(`P1a-fix2: ${w} wide: left and right slack match within 3 px (widest label on a left node), no label past the column`, () => {
        phone(true);
        const el = makeEl(w, 520, box(0, 0, 0, 0));
        el.others['.gc-group'] = box(w - 56, 12, 44, 140);
        el.others['.gc-list'] = box(w - 56, 170, 44, 44);
        fakeFont(el);
        // the ring puts node 4 at the far left (angle pi): it gets the widest label; node 0 (far right) a short one
        const at = openLit(el, chips(8, (i) => (i === 4 ? LONG : 'Co')));
        const xs = Object.entries(at).map(([id, p]) => ({ id, x: p.x }));
        const leftEdge = Math.min(...xs.map((p) => p.x - 12));
        const labelEnd = Math.max(...xs.map((p) => p.x + 12 + LABEL_GAP + (p.id === 'c:N4' ? LONG.length * 7 : 14)));
        expect(Math.abs(leftEdge - (w - 56 - labelEnd))).toBeLessThanOrEqual(3);
        expect(labelEnd).toBeLessThanOrEqual(w - 56 - LABEL_AIR + 1);
      });
    }

    // R2 item 2: the first view's marks (GraphMarks.askedNameOnly) name the ringed company, but a mark is not an answer: its name finds its own room
    // (placeNames flips it inside the stage), so it takes none from the fit. An answer's names keep their room (the two rows above).
    it('R2: a first-view mark names the ringed company yet asks the fit for no room: the picture reaches the tool column even with the long name on its right-most node', () => {
      phone(true);
      const w = 390;
      const el = makeEl(w, 520, box(0, 0, 0, 0));
      el.others['.gc-group'] = box(w - 56, 12, 44, 140);
      el.others['.gc-list'] = box(w - 56, 170, 44, 44);
      fakeFont(el);
      const nodes = chips(8, (i) => (i === 0 ? LONG : 'Co')); // the ring puts node 0 at the far right
      open(el, nodes);
      const ids = nodes.map((n) => n.id);
      r!.mark({ nodes: new Map(ids.map((id) => [id, { mark: 'lit', glow: null }])), edges: new Map(), glowOrder: [], focus: null, asked: 'c:N0', bands: false, askedNameOnly: true, unknown: { nodes: [], edges: [] } } as unknown as GraphMarks, false);
      r!.fit();
      const sg = FakeSigma.made.at(-1)!;
      const g = (r as unknown as { graph: { forEachNode(f: (id: string, a: Record<string, unknown>) => void): void } }).graph;
      const xs: number[] = [];
      g.forEachNode((_id, a) => { xs.push(sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }).x); });
      const free = w - 56 - LABEL_AIR; // the zone's right edge
      expect(Math.max(...xs) + 12).toBeGreaterThanOrEqual(free - 3);
      expect(Math.max(...xs) + 12).toBeLessThanOrEqual(free + 1);
      expect(Math.min(...xs) - 12).toBeLessThanOrEqual(LABEL_AIR + 3);
      expect(Math.min(...xs) - 12).toBeGreaterThanOrEqual(LABEL_AIR - 1);
    });

    it('above the phone breakpoint the same rects change nothing: the fit is the symmetric one', () => {
      phone(false);
      const el = makeEl(390, 520, box(0, 0, 0, 0));
      el.others['.gc-group'] = box(334, 12, 44, 140);
      fakeFont(el);
      const at = open(el, chips(8, (i) => (i === 0 ? LONG : 'Co')));
      const right = Math.max(...Object.values(at).map((p) => p.x));
      expect(right).toBeGreaterThan(390 - 56 - LABEL_AIR - LABEL_GAP - LONG.length * 7 + 20); // it runs past where the phone fit stops
    });

    it('a phone with no tool box measured (not laid out yet) is the symmetric fit, not an error', () => {
      phone(true);
      const el = makeEl(390, 520, box(0, 0, 0, 0));
      fakeFont(el);
      expect(() => open(el, chips(8, () => 'Co'))).not.toThrow();
    });
  });

  // R2 item 2: a first-view mark (bands false: the ring and chain the whole set opens with) is no answer. It used to bring its chain into view the way an
  // answer does, which on a phone stage moved the camera while the islands were still seeds and cancelled the fit at rest.
  it('R2: a first-view mark never moves the camera, even with its lit nodes off the stage; an answer\'s mark still brings them into view', () => {
    const el = makeEl(390, 400, box(0, 410, 390, 90));
    const nodes = chips(8, () => 'Co');
    open(el, nodes);
    const sg = FakeSigma.made.at(-1)!;
    const lit = (extra: Record<string, unknown>) => ({ nodes: new Map(nodes.map((n) => [n.id, { mark: 'lit', glow: null }])), edges: new Map(), glowOrder: [] as string[], focus: null, unknown: { nodes: [], edges: [] }, ...extra }) as unknown as GraphMarks;
    sg.camState = { ...sg.camState, x: sg.camState.x + 900 }; // the picture slid off the stage: its lit nodes are out of view
    const slid = { ...sg.camState };
    r!.mark(lit({ asked: 'c:N0', bands: false }), false);
    expect(sg.camState).toEqual(slid);
    r!.mark(lit({ asked: 'c:N0' }), false);
    expect(sg.camState.x).not.toBe(slid.x);
  });

  it('the camera is told to centre the padded box, not the stage: unequal pads shift the picture', () => {
    const el = makeEl(900, 500, box(16, 400, 420, 40)); // 100 px of overlap: bottom pad 116 against a top pad of 70
    const at = open(el, chips(8, () => 'Company'));
    const ys = Object.values(at).map((p) => p.y);
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    expect(mid).toBeCloseTo((70 + (500 - 116)) / 2, 0); // the middle of the free band, 227
  });
});
