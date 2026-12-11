import type Graph from 'graphology';
import { expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { loadNamedRenderer } from '../pages/insights/CompanyGraph';
import { graphEdge, graphNode } from './chips.mjs';
import { computeState } from './graphState';
import { box, FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor } from './testing/rig';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (original) => {
  const actual = await original<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const ids = ['c:S1', 'c:S2', 'c:S3', 'c:S4'] as const;
const band = (id: string, src: string, dst: string, range: string) =>
  graphEdge('CONTROLS', { id, src, dst, bands: [range] }, uiText.bands);
const loop = [
  band('r:1', ids[0], ids[1], 'shares_25_50'),
  band('r:2', ids[1], ids[2], 'shares_50_75'),
  band('r:3', ids[2], ids[0], 'shares_75_100'),
];
const branch = band('r:4', ids[0], ids[3], 'significant_influence');
const data = {
  nodes: ids.map((id) => graphNode('Company', { id, name: `Company ${id}` })),
  edges: [...loop, branch],
  layout: {},
};

it.each([
  { width: 250, height: 170, clipTop: 0 },
  { width: 360, height: 294, clipTop: 38 },
])('keeps marked loop band labels visible at a whole-group fit ($width × $height)', async ({ width, height, clipTop }) => {
  const factory = await loadNamedRenderer();
  const rig = installRig();
  FakeSigma.followCamera = true;
  const el = makeEl(width, height);
  Object.assign(el.parentElement!, { getBoundingClientRect: () => box(0, clipTop, width, height - clipTop) });
  const renderer = factory(el as unknown as HTMLElement, { reducedMotion: true });
  try {
    const sigma = rig.sigma();
    const captions = new Set<string>();
    const backgrounds: ReturnType<typeof box>[] = [];
    const context = {
      canvas: { width: 0, height: 0 },
      clearRect: () => { captions.clear(); backgrounds.length = 0; },
      setTransform() {},
      fillRect: (x: number, y: number, w: number, h: number) => backgrounds.push(box(x, y, w, h)),
      fillText: (text: string) => captions.add(text),
    };
    Object.assign(sigma, { createCanvas: () => ({ getContext: () => context }), getEdgeDisplayData: () => undefined });

    const first = renderer.show(modelFor(data, 'all', { animate: false }));
    renderer.mark(computeState(data, {
      focus: ids[0], highlight: { nodes: ids.slice(0, 3), edges: loop.map(({ id }) => id) }, glow: [],
    }), false);
    rig.pump(200);
    sigma.emit('afterRender');
    await first;
    const graph = sigma.graph as Graph;
    const pointsOnScreen = () => new Map<string, { x: number; y: number }>(ids.map((id) => [id, renderer.screenPos(id)!]));
    const discFits = ({ x, y }: { x: number; y: number }) => x >= 12 && x <= width - 12 && y >= 12 && y <= height - 12;

    // Sigma 4.0.6 evaluates this length ratio after accepting a forced label. For
    // these straight links, the visible body excludes both discs and the arrow.
    // Use the rig's deterministic seven-pixel glyph advance as a CPU approximation.
    const options = sigma.options as { primitives: { edges: { label?: { minVisibilityThreshold?: number } } } };
    const minVisibility = options.primitives.edges.label?.minVisibilityThreshold ?? 0.7;
    const sample = () => {
      const points = pointsOnScreen();
      return loop.map(({ id, src, dst, text }) => {
        const a = points.get(src)!, b = points.get(dst)!;
        const attrs = graph.getEdgeAttributes(id);
        const body = Math.max(0, Math.hypot(a.x - b.x, a.y - b.y)
          - graph.getNodeAttribute(src, 'size') - graph.getNodeAttribute(dst, 'size') - 4 * attrs['size']);
        const ratio = body / (7 * text!.length);
        const visibleOnPath = attrs['labelVis'] === 'visible' && attrs['label'] === text && ratio > minVisibility;
        return { id, text: text!, visibility: attrs['labelVis'], ratio, visibleOnPath };
      });
    };

    renderer.zoomBy(4);
    expect(sample().every(({ ratio }) => ratio > minVisibility)).toBe(true);
    captions.clear();
    renderer.fit();
    sigma.emit('afterRender');
    expect([...pointsOnScreen().values()].every(discFits)).toBe(true);
    const hidden = sample().filter(({ text, visibleOnPath }) => !visibleOnPath && !captions.has(text))
      .map(({ id, visibility, ratio }) => ({ id, visibility, ratio: Number(ratio.toFixed(3)) }));
    expect(hidden).toEqual([]);
    expect(captions).toEqual(new Set(loop.map(({ text }) => text)));
    expect(backgrounds).toHaveLength(loop.length);
    const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
      a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const discs = Array.from(pointsOnScreen(), ([id, { x, y }]) => {
      const r = graph.getNodeAttribute(id, 'size');
      return box(x - r, y - r, 2 * r, 2 * r);
    });
    backgrounds.forEach((b, i) => {
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(width);
      expect(b.top).toBeGreaterThanOrEqual(clipTop);
      expect(b.bottom).toBeLessThanOrEqual(height);
      expect([...discs, ...backgrounds.slice(0, i)].some((other) => overlaps(b, other))).toBe(false);
    });

    renderer.mark(computeState(data, { focus: ids[3], highlight: { nodes: [], edges: [] }, glow: [] }), false);
    sigma.emit('afterRender');
    expect(captions.size).toBe(0);
  } finally {
    renderer.destroy();
    rig.restore();
  }
});
