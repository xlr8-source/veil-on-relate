// P1b-fix1 (MUST 2): after an answer the lit chain sat off the left edge at half. Root cause: sigma resets its node extent to 1 x 1 when the
// answer's nodes are added and recomputes it only at its next render. bringIntoView (and a fit) ran in that gap, and the camera it set came
// from framed-graph conversions made with the wrong extent. The renderer now lets sigma process before it converts. The fake sigma models the
// gap (extentStale) and ends it at render().
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LABEL_AIR } from './camera';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma, box } from './testing/fakeSigma';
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

describe('the camera converts only after sigma has processed the nodes', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  beforeEach(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

  const W = 390, H = 700, TOOLS = 56, COVER = 300;
  const chips = (n: number): NodeChip[] => Array.from({ length: n }, (_, i) => ({ id: `c:N${i}`, label: 'Company', text: 'Co', sub: null, badge: null }));
  function open(): { el: FakeEl; sg: FakeSigma; at: () => { id: string; x: number; y: number }[] } {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const el = makeEl(W, H, box(0, 0, 0, 0));
    el.others['.gc-group'] = box(W - TOOLS, 12, 44, 140);
    el.others['.gc-list'] = box(W - TOOLS, 170, 44, 44);
    el.ownerDocument = { documentElement: {}, createElement: () => ({ getContext: () => ({ set font(_f: string) {}, measureText: (t: string) => ({ width: t.length * 7 }) }) }) };
    r = createSigmaRenderer(el as unknown as HTMLElement, { reducedMotion: true });
    const nodes = chips(8);
    const layout: Record<string, [number, number]> = {};
    nodes.forEach((n, i) => { const a = (i / nodes.length) * Math.PI * 2; layout[n.id] = [Math.cos(a) * 300, Math.sin(a) * 180]; });
    const model: RenderModel = { nodes, edges: [], layout, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: false };
    void r.show(model);
    const sg = FakeSigma.made.at(-1)!;
    const g = (r as unknown as { graph: { forEachNode(f: (id: string, a: Record<string, unknown>) => void): void } }).graph;
    const at = () => { const out: { id: string; x: number; y: number }[] = []; g.forEachNode((id, a) => { const p = sg.graphToViewport({ x: a['x'] as number, y: a['y'] as number }); out.push({ id, ...p }); }); return out; };
    return { el, sg, at };
  }
  /** `name`: the px a drawn name takes right of the disc (a 2 letter name here); a node with no name drawn takes none. */
  const NAME = 6 + 14;
  const inFreeArea = (pts: { x: number; y: number }[], name = 0) => {
    expect(Math.min(...pts.map((p) => p.x))).toBeGreaterThanOrEqual(LABEL_AIR + 12 - 1);
    expect(Math.max(...pts.map((p) => p.x + 12 + name))).toBeLessThanOrEqual(W - TOOLS - LABEL_AIR + 1);
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThanOrEqual(H - COVER - 16 + 1);
  };

  it('a fit made while the extent is stale still lands every node in the free area above the cover', () => {
    const { sg, at } = open();
    // every node lit (an answer's chain) and every name forced the way the renderer reads a forced one (OWNER-981: lighting no longer forces a name;
    // the pointer's node still does), so the fit makes room for each name
    const all = at().map((p) => p.id);
    r!.mark({ nodes: new Map(all.map((id) => [id, { mark: 'lit', glow: null }])), edges: new Map(), glowOrder: [], focus: null, unknown: { nodes: [], edges: [] } } as unknown as GraphMarks, false);
    const g = (r as unknown as { graph: { setNodeAttribute(id: string, k: string, v: unknown): void } }).graph;
    for (const id of all) g.setNodeAttribute(id, 'labelWant', 'visible');
    r!.setCover!(COVER);
    sg.extentStale = true;
    r!.fit();
    inFreeArea(at(), NAME);
    expect(sg.renders).toBeGreaterThan(0);
  });

  it('bringing an answer into view while the extent is stale lands the lit nodes in the free area above the cover', () => {
    const { sg, at } = open();
    r!.setCover!(COVER);
    const lit = ['c:N0', 'c:N2', 'c:N4', 'c:N6'];
    const marks = { nodes: new Map(lit.map((id) => [id, { mark: 'lit', glow: 0 }])), edges: new Map(), glowOrder: lit, focus: null, unknown: { nodes: [], edges: [] } } as unknown as GraphMarks;
    sg.extentStale = true;
    r!.mark(marks, false);
    inFreeArea(at().filter((p) => lit.includes(p.id)));
  });

  it('a fit with a valid extent does not render (no extra work on the common path)', () => {
    const { sg } = open();
    const before = sg.renders;
    r!.fit();
    expect(sg.renders).toBe(before);
  });
});
