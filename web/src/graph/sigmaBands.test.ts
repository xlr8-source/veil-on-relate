// FX0f (FX0 review2 SHOULD-3, M12): the wiring that hides band text on screen. The first view's marks carry bands: false (view.ts still);
// sigmaRenderer.applyEdge must hand that to edgeAttrs, so a lit link draws no band text there, while an answer's lit links keep theirs.
// visuals.ts and view.ts are pinned on their own; this pins the renderer between them (passing `true` there kept every other test green).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import exploreStep from '../fixtures/explore_step.json';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { computeState } from './graphState';
import { createSigmaRenderer } from './sigmaRenderer';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const data = graph as unknown as GraphData;
const sample = (exploreStep as unknown as { ui: { sync: Sync } }).ui.sync;

describe('the renderer draws band text on lit links only where the marks allow it', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  beforeEach(() => { rig = installRig(); });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });
  const g = () => (r as unknown as { graph: { getEdgeAttributes(id: string): Record<string, unknown> } }).graph;
  const draw = (bands: boolean | undefined) => {
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    void r.show(modelFor(data, 'focus'));
    rig.pump(20000, () => rig.frames.length === 0);
    const marks = computeState(data, sample);
    r.mark(bands === undefined ? marks : { ...marks, bands }, false);
    rig.pump(20000, () => rig.frames.length === 0);
  };

  it('the premise: the sample answer lights links', () => {
    expect(sample.highlight.edges.length).toBeGreaterThan(0);
  });

  it('marks with bands: false (the first view): every lit link has its band text hidden', () => {
    draw(false);
    for (const id of sample.highlight.edges) expect(g().getEdgeAttributes(id)['labelVis'], id).toBe('hidden');
  });

  it('marks with no bands field (an answer): every lit link shows its band text', () => {
    draw(undefined);
    for (const id of sample.highlight.edges) {
      const a = g().getEdgeAttributes(id);
      expect(a['labelVis'], id).toBe('visible');
      expect(a['label'], id).toBeTruthy();
    }
  });
});
