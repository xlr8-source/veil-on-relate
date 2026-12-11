// Labels are drawn in the UI sans, Figtree at weight 500 (the scorer measured Arial: sigma's own default label font is the generic
// sans-serif whatever the primitives say, and its atlas is cut before a web font has loaded). The same face is used for the width estimate.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureLabelFont, LABEL_FONT_CANVAS, LABEL_FONT_LOAD, LABEL_FONT_SIGMA, LABEL_FAMILY } from './labelFont';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, type Rig } from './testing/rig';
import type { Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

describe('the label face', () => {
  it('names Figtree, weight 500, with a sans fallback', () => {
    expect(LABEL_FAMILY).toBe('Figtree, system-ui, sans-serif');
    expect(LABEL_FONT_SIGMA).toBe('500 Figtree, system-ui, sans-serif');
    expect(LABEL_FONT_CANVAS).toBe('500 12px Figtree, system-ui, sans-serif');
    expect(LABEL_FONT_LOAD).toBe('500 12px Figtree');
  });

  it('is loaded (document.fonts.load of that face) before the graph draws, and waits for it', async () => {
    let done: () => void = () => {};
    const asked: string[] = [];
    const fonts = { load: (f: string) => { asked.push(f); return new Promise<void>((r) => (done = r)); } };
    let resolved = false;
    const p = ensureLabelFont(fonts, 5000).then(() => { resolved = true; });
    await Promise.resolve();
    expect(asked).toEqual([LABEL_FONT_LOAD, ].map((f) => f));
    expect(resolved).toBe(false);
    done();
    await p;
    expect(resolved).toBe(true);
  });

  it('never blocks the graph for long or for ever: a font that does not load resolves after the wait, a failing load at once, no API at once', async () => {
    vi.useFakeTimers();
    try {
      let slow = false;
      const p = ensureLabelFont({ load: () => new Promise(() => {}) }, 1500).then(() => { slow = true; });
      await vi.advanceTimersByTimeAsync(1499);
      expect(slow).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      await p;
      expect(slow).toBe(true);
      await expect(ensureLabelFont({ load: () => Promise.reject(new Error('404')) })).resolves.toBeUndefined();
      await expect(ensureLabelFont(undefined)).resolves.toBeUndefined();
    } finally { vi.useRealTimers(); }
  });
});

describe('the renderer uses it', () => {
  let rig: Rig;
  let r: Renderer | null = null;
  beforeEach(() => { rig = installRig(); });
  afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

  it('node labels: sigma is given the face per node (its default would win over the primitives), weight first', () => {
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    const opts = FakeSigma.made.at(-1)!.options as { primitives: { nodes: { label: { font: { family: string; weight: string; size: number } } } }; styles: { nodes: Record<string, unknown> } };
    expect(opts.styles.nodes['labelFont']).toBe(LABEL_FONT_SIGMA);
    expect(opts.primitives.nodes.label.font).toEqual({ family: LABEL_FAMILY, size: 12, weight: '500' });
  });

  it('width estimates are measured with the same face', () => {
    const fonts = { measured: [] as string[] };
    r = createSigmaRenderer(makeEl(800, 600, null, fonts) as unknown as HTMLElement, { reducedMotion: false });
    const w = (r as unknown as { textWidth(t: string): number }).textWidth('Brindle Mill Foods Ltd');
    expect(w).toBeGreaterThan(0);
    expect(fonts.measured).toEqual([LABEL_FONT_CANVAS]);
  });

  it('edge labels: once sigma has made its edge-label program its default face is switched to the label face', () => {
    r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
    const sg = FakeSigma.made.at(-1)!;
    const calls: string[][] = [];
    const program = { defaultFontKey: 'sans', labelGlyphCache: new Map([['x', 1]]), registerFont: (f: string, w: string, s: string) => { calls.push([f, w, s]); return `${w}|${f}`; } };
    sg.emit('afterRender'); // no program yet: nothing happens, nothing throws
    expect(calls).toEqual([]);
    sg.internals['edgeLabelProgram'] = program;
    sg.emit('afterRender');
    expect(calls).toEqual([[LABEL_FAMILY, '500', 'normal']]);
    expect(program.defaultFontKey).toBe(`500|${LABEL_FAMILY}`);
    expect(program.labelGlyphCache.size).toBe(0);
    sg.emit('afterRender');
    expect(calls).toHaveLength(1); // once
  });

  it('the page asks for the face before it builds the renderer (view.ts default loader)', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const view = readFileSync(join(__dirname, 'view.ts'), 'utf-8');
    expect(view).toMatch(/ensureLabelFont\(\)/);
  });
});
