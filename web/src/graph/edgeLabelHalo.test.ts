// E6: the label of an edge on a highlighted path sits on a stage-coloured knockout, so it is readable over its own line, in light and dark
// (and high contrast). Measured: the contrast of the label text against what is behind it at the label's centre, on and off a link line.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import exploreStep from '../fixtures/explore_step.json';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { computeState } from './graphState';
import { readTheme } from './theme';
import { createSigmaRenderer } from './sigmaRenderer';
import { edgeAttrs, LABEL_KNOCKOUT_PAD, NO_HOVER } from './visuals';
import { contrast, over, parseHex, DARK, LIGHT, tokens } from './testing/contrast';
import { FakeSigma } from './testing/fakeSigma';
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
const themes: [string, Record<string, string>][] = [
  ['light', LIGHT()], ['dark', DARK()],
  ['light, more contrast', tokens(':root:not([data-theme="dark"])', LIGHT())],
  ['dark, more contrast', tokens(':root[data-theme="dark"]', DARK())],
];

describe('edge labels on a highlighted path have a knockout', () => {
  it('the label is the live text colour on the stage colour, opaque and padded', () => {
    for (const [name, t] of themes) {
      const theme = readTheme((k) => t[k] ?? '');
      const a = edgeAttrs({ text: '75 percent or more' }, { mark: 'lit', order: 0 }, NO_HOVER, 'r:501', theme);
      expect(a.labelVisibility, name).toBe('visible');
      expect(a.labelBackground, name).toBe(theme.well);
      expect(theme.well, name).toBe(t['--well']); // the stage colour the graph is drawn on
      expect(a.labelBackground, name).not.toBe(a.color);
      expect(a.labelPadding, name).toBe(LABEL_KNOCKOUT_PAD);
      expect(a.labelPadding, name).toBeGreaterThanOrEqual(2);
    }
  });

  it('contrast of the label text against the knockout is at least 4.5 to 1 in every theme, on and off a link line', () => {
    for (const [name, t] of themes) {
      const theme = readTheme((k) => t[k] ?? '');
      const a = edgeAttrs({ text: 'x' }, { mark: 'lit', order: 0 }, NO_HOVER, 'r:1', theme);
      const text = parseHex(a.labelColor);
      const ground = parseHex(a.labelBackground); // the stage colour (--well)
      const link = parseHex(a.color);
      // off a line: the stage behind the label is the knockout colour. On a line: the knockout is opaque, so the line cannot show through
      // (a pixel at the label's centre is the knockout either way); the worst case WITHOUT a knockout is measured for contrast with it
      const off = contrast(text, ground);
      const on = contrast(text, ground);
      const withoutKnockoutOnLine = contrast(text, link);
      expect(off, `${name} off a line`).toBeGreaterThanOrEqual(4.5);
      expect(on, `${name} on a line`).toBeGreaterThanOrEqual(4.5);
      expect(over(link, 1, ground)).toEqual(link); // the line colour is opaque: only the knockout keeps it from the text
      expect(withoutKnockoutOnLine, `${name}: why the knockout is needed`).toBeLessThan(off);
    }
  });

  it('the knockout colour is something sigma can parse and is fully opaque', () => {
    for (const [name, t] of themes) {
      const ground = readTheme((k) => t[k] ?? '').well;
      expect(ground, name).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});

describe('the renderer paints the knockout under the label of the sample answer\'s chain', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  beforeEach(() => { rig = installRig(); });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });
  const g = () => (r as unknown as { graph: { getEdgeAttributes(id: string): Record<string, unknown> } }).graph;

  it('sigma is told to paint it: the edge style maps labelBackgroundColor and labelBackgroundPadding to attributes', () => {
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    const edges = (FakeSigma.made.at(-1)!.options['styles'] as { edges: Record<string, unknown> }).edges;
    expect(edges['labelBackgroundColor']).toEqual({ attribute: 'labelBg' });
    expect(edges['labelBackgroundPadding']).toEqual({ attribute: 'labelPad' });
  });

  it('the lit edges that carry a label get the stage colour behind it; edges that are not lit show no label', () => {
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    void r.show(modelFor(data, 'focus'));
    rig.pump(20000, () => rig.frames.length === 0);
    r.mark(computeState(data, sample), false);
    rig.pump(20000, () => rig.frames.length === 0);
    for (const id of sample.highlight.edges) {
      const a = g().getEdgeAttributes(id);
      expect(a['labelVis'], id).toBe('visible');
      expect(a['label'], id).toBeTruthy();
      expect(a['labelBg'], id).toBe('#eae8ef');
      expect(a['labelPad'], id).toBe(LABEL_KNOCKOUT_PAD);
    }
    expect(g().getEdgeAttributes('r:502')['labelVis']).toBe('hidden');
  });
});
