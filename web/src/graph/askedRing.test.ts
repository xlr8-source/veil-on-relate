// G2: the company the question was about (sync.focus) is drawn with an accent ring at full opacity and a visible label, as a state of its
// own. HARD RULE under test: the lit set stays exactly sync.highlight; the ring never adds a node to it, never takes one away.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import exploreStep from '../fixtures/explore_step.json';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { computeState, EMPTY_SYNC, type GraphMarks } from './graphState';
import { FALLBACK_THEME } from './theme';
import { createSigmaRenderer } from './sigmaRenderer';
import { createGraphView } from './view';
import { ASKED_RING, nodeAttrs, NO_HOVER } from './visuals';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { GraphView, Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const data = graph as unknown as GraphData;
const sample = (exploreStep as unknown as { ui: { sync: Sync } }).ui.sync;
const litNodes = (m: GraphMarks) => [...m.nodes].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort();
const litEdges = (m: GraphMarks) => [...m.edges].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort();
const ids = new Set(data.nodes.map((n) => n.id));

describe('the sample answer asks about a company that its highlight does not name', () => {
  it('the premise: focus c:ZZ000501 is in the data and not in sync.highlight.nodes', () => {
    expect(sample.focus).toBe('c:ZZ000501');
    expect(sample.highlight.nodes).not.toContain('c:ZZ000501');
    expect(ids.has('c:ZZ000501')).toBe(true);
  });

  it('lit set equals sync.highlight intersected with the data, with the ring and without it', () => {
    const want = sample.highlight.nodes.filter((id) => ids.has(id)).sort();
    const withRing = computeState(data, sample);
    const without = computeState(data, { ...sample, focus: null });
    expect(litNodes(withRing)).toEqual(want);
    expect(litNodes(without)).toEqual(want);
    expect(litEdges(withRing)).toEqual([...sample.highlight.edges].sort());
    expect(litEdges(withRing)).toEqual(litEdges(without));
    expect(withRing.asked).toBe('c:ZZ000501');
    expect(withRing.nodes.get('c:ZZ000501')!.mark).not.toBe('lit');
    expect(withRing.nodes.get('c:ZZ000501')!.glow).toBeNull();
  });

  it('a focus that is itself highlighted is both: still lit, and ringed', () => {
    const m = computeState(data, { ...sample, focus: 'c:ZZ000502' });
    expect(m.asked).toBe('c:ZZ000502');
    expect(litNodes(m)).toEqual([...sample.highlight.nodes].sort());
  });

  it('no focus: no ring', () => {
    expect(computeState(data, EMPTY_SYNC).asked ?? null).toBeNull();
    expect(computeState(data, { ...sample, focus: null }).asked ?? null).toBeNull();
  });

  it('a focus id the data does not hold goes to unknown, is never invented, and rings nothing', () => {
    const m = computeState(data, { ...sample, focus: 'c:NOPE' });
    expect(m.unknown.nodes).toContain('c:NOPE');
    expect(m.asked ?? null).toBeNull();
    expect(m.nodes.has('c:NOPE')).toBe(false);
    expect(litNodes(m)).toEqual([...sample.highlight.nodes].sort());
  });
});

describe('what the asked node looks like', () => {
  const chip = { text: 'Brindle Mill Foods Ltd', label: 'Company' as const };
  const dimmed = { mark: 'dim' as const, glow: null };
  const opts = {};

  it('ringed in the accent colour, full opacity, plain node colour, label left to the zoom rule (OWNER-981), not dimmed by the answer or by hover', () => {
    const plain = nodeAttrs(chip, 3, dimmed, NO_HOVER, 'c:A', FALLBACK_THEME, opts);
    const asked = nodeAttrs(chip, 3, dimmed, NO_HOVER, 'c:A', FALLBACK_THEME, { ...opts, asked: true });
    expect(plain.opacity).toBeLessThan(1);
    expect(plain.haloBorderWidth).toBe(0);
    expect(asked.opacity).toBe(1);
    expect(asked.color).toBe(FALLBACK_THEME.nodeCompany); // its kind's own colour (a company), not the accent
    expect(asked.halo).toBe('visible');
    expect(asked.haloBorder).toBe(FALLBACK_THEME.chain);
    expect(asked.haloBorderWidth).toBe(ASKED_RING.width);
    expect(asked.labelVisibility).toBe('auto'); // OWNER-981: the ring says which company; its name comes at the label zoom like any other
    // the pointer is on another node: everything else dims, the asked company does not
    const hover = { node: 'c:B', near: new Set<string>(), nearEdges: new Set<string>() };
    expect(nodeAttrs(chip, 3, { mark: 'normal', glow: null }, hover, 'c:A', FALLBACK_THEME, { ...opts, asked: true }).opacity).toBe(1);
  });

  it('a node that is lit but not asked keeps its kind colour and gets the answer ring', () => {
    const lit = nodeAttrs(chip, 3, { mark: 'lit', glow: 0 }, NO_HOVER, 'c:A', FALLBACK_THEME, opts);
    expect(lit.haloBorderWidth).toBe(ASKED_RING.width);
    expect(lit.color).toBe(FALLBACK_THEME.nodeCompany);
    const askedOnly = nodeAttrs(chip, 3, dimmed, NO_HOVER, 'c:A', FALLBACK_THEME, { ...opts, asked: true });
    expect(askedOnly.haloPad).toBe(lit.haloPad);
  });
});

describe('the renderer draws the ring and the view keeps it (the lit set is unchanged)', () => {
  let rig: Rig;
  let view: GraphView | null = null;
  let live: Renderer | null = null;
  beforeEach(() => { rig = installRig(); });
  afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.restoreAllMocks(); });
  const attr = (id: string, a: string) => (live as unknown as { graph: { getNodeAttribute(i: string, k: string): unknown } }).graph.getNodeAttribute(id, a);

  it('the graph node of the asked company has the ring and full opacity, and no label forced at rest; the others are as before', () => {
    live = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    expect(rig.sigma().options['styles']).toMatchObject({
      nodes: { backdropColor: 'transparent', backdropShadowColor: 'transparent', backdropShadowBlur: 0 },
    });
    void live.show(modelFor(data, 'focus'));
    rig.pump(20000, () => rig.frames.length === 0);
    live.mark(computeState(data, sample), false);
    rig.pump(20000, () => rig.frames.length === 0);
    expect(attr('c:ZZ000501', 'haloBorderWidth')).toBe(ASKED_RING.width);
    expect(attr('c:ZZ000501', 'opacity')).toBe(1);
    expect(attr('c:ZZ000501', 'labelVis')).toBe('hidden'); // OWNER-981: no name forced by the ring
    expect(attr('c:ZZ000503', 'haloBorderWidth')).toBe(0);
    expect(attr('c:ZZ000503', 'opacity')).toBeLessThan(1);
    // the lit nodes are the highlight, exactly
    const ringed = [...(live as unknown as { graph: { nodes(): string[] } }).graph.nodes()].filter((id) => attr(id, 'haloBorderWidth') === ASKED_RING.width).sort();
    expect(ringed).toEqual([...sample.highlight.nodes, sample.focus].sort());
  });

  it('the view passes the asked company on, with the size step redrawn and after a repeat; no focus removes the ring', async () => {
    const seen: GraphMarks[] = [];
    const fake: Renderer = { show: () => {}, mark: (m) => { seen.push(m); }, zoomTo: () => {}, zoomBy: () => {}, fit: () => {}, screenPos: () => null, destroy: () => {} };
    view = createGraphView({ probe: () => true, reducedMotion: () => false, loadRenderer: async () => () => fake });
    view.mount(makeEl() as unknown as HTMLElement);
    view.setData(data);
    await new Promise((r) => setTimeout(r, 0));
    view.apply(sample);
    expect(seen.at(-1)!.asked).toBe('c:ZZ000501');
    view.setSize('1k'); // a redraw marks again, without the zoom
    expect(seen.at(-1)!.asked).toBe('c:ZZ000501');
    expect(seen.at(-1)!.focus).toBeNull();
    expect(litNodes(seen.at(-1)!)).toEqual([...sample.highlight.nodes].sort());
    view.apply({ ...sample, focus: null });
    expect(seen.at(-1)!.asked ?? null).toBeNull();
  });
});
