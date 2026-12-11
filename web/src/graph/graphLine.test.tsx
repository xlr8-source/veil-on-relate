// OWNER-963 (owner #963): the graph draws no caption over itself. The line that said what picked the ids on screen ("Relate returned these 1,000 nodes and
// their links in your browser tab...") is gone, and so is its live region. What is left of that corner of the graph:
//  - GraphControls draws NO text of its own over the picture: no run line region, whatever the counts say (the line's words are no longer in the build);
//  - the one control that sat in that chip stays: "Start Relate in this tab", only where Relate did not start by itself (Save-Data or under 4 GB), and
//    only when a starter was handed in; it is a button with no caption around it;
//  - GraphPanel still hands `relate.source` to the view (setSource): Relate still picks the ids, it just does not say so over the graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { GraphControls } from './GraphControls';
import { START_LABEL } from './runLine';
import { DARK, LIGHT, contrast, parseHex } from './testing/contrast';
import type { GraphCounts, GraphEvents, GraphRelate, GraphView, ViewSource } from './types';

const fakeView = { setSize() {}, zoomBy() {}, fit() {}, mode: 'webgl' } as unknown as GraphView;
const counts: GraphCounts = { loaded: { nodes: 9600, edges: 5980 }, shown: { nodes: 42, edges: 41 }, step: 'focus' };
/** Every sentence the removed caption could say: none of them is in the page text any more. */
const CAPTION = /Relate (returned|found|picked)|in your browser tab|Picked on this page|islands are grouped|Ringed:|The page also drew|Drawn from the graph/;

// GraphPanel's view, replaced: the test drives onCounts and reads what setSource was given
const made = vi.hoisted(() => ({ opts: null as null | GraphEvents, sources: [] as (ViewSource | null)[] }));
vi.mock('./view', () => ({
  createGraphView: (opts: GraphEvents) => {
    made.opts = opts;
    made.sources = [];
    return {
      mode: 'webgl', ready: Promise.resolve(), mount() {}, setData() {}, apply() {}, zoomTo() {}, screenPos: () => null, destroy() {},
      setSize() {}, getSize: () => 'focus', zoomBy() {}, fit() {}, setCover() {},
      counts: () => counts,
      setSource: (s: ViewSource | null) => { made.sources.push(s); },
    };
  },
}));
const { GraphPanel } = await import('./GraphPanel');

describe('GraphControls: no caption over the graph, only the Start button where Relate did not start', () => {
  const html = (over: Record<string, unknown>) => renderToString(<GraphControls view={fakeView} counts={counts} reduced {...over} />);

  it('the controls draw no run line region and no caption text, with or without a starter', () => {
    for (const over of [{}, { onStart: null }, { onStart: () => {} }]) {
      const h = html(over);
      expect(h).not.toContain('gc-run-text');
      expect(h).not.toContain('aria-live="polite">Relate');
      expect(h.replace(/<[^>]+>/g, ' ')).not.toMatch(CAPTION);
    }
  });

  it('no starter (Relate started, or cannot start): no run box at all, so nothing is drawn above the controls', () => {
    for (const over of [{}, { onStart: null }]) {
      const h = html(over);
      expect(h).not.toContain('graph-run');
      expect(h).not.toContain('gc-run');
      expect(h).not.toContain(START_LABEL);
    }
  });

  it('a starter (Save-Data or low memory): a real button with its words and nothing else beside it', () => {
    const h = html({ onStart: () => {} });
    expect(h).toMatch(new RegExp(`<div class="gc-run" data-testid="graph-run"><button type="button" class="gc-start"[^>]*>${START_LABEL}</button></div>`));
  });

  describe('a press', () => {
    let undo: (() => void) | null = null;
    beforeEach(() => { undo = installDom(); });
    afterEach(() => { undo?.(); undo = null; });
    it('calls the starter it was handed, once per press (the graph itself never starts Relate)', () => {
      let n = 0;
      const root = document.createElement('div') as unknown as FakeElement;
      act(() => { render(<GraphControls view={fakeView} counts={counts} reduced onStart={() => { n++; }} />, root as unknown as HTMLElement); });
      expect(n).toBe(0);
      const btn = root.byClass('gc-start')[0]!;
      expect(btn.text).toBe(START_LABEL);
      act(() => { btn.click(); });
      expect(n).toBe(1);
      render(null, root as unknown as HTMLElement);
    });
  });
});

describe('GraphPanel: Explore\'s `relate` reaches the view, and the graph says nothing over itself about it', () => {
  let undo: (() => void) | null = null;
  let root: FakeElement;
  beforeEach(() => { undo = installDom({ reduced: true }); root = document.createElement('div') as unknown as FakeElement; });
  afterEach(() => { render(null, root as unknown as HTMLElement); undo?.(); undo = null; });
  const draw = (relate?: GraphRelate) => act(() => { render(<GraphPanel data={null} {...(relate ? { relate } : {})} />, root as unknown as HTMLElement); });
  /** Everything the panel prints over the graph, as text, with the Start button's own words left out (a control, not a caption). */
  const printed = () => root.text.replace(START_LABEL, '');

  it('the source is handed to the view, and a new one replaces it; no count the view hands out becomes a caption', () => {
    const a: ViewSource = { plan: async () => null };
    const b: ViewSource = { plan: async () => null };
    draw({ source: a, phase: 'ready', onStart: null });
    expect(made.sources[made.sources.length - 1]).toBe(a);
    act(() => { made.opts!.onCounts!({ ...counts, by: 'relate_tab', ms: 6, queries: 3, picked: 42 }); });
    expect(printed()).not.toMatch(CAPTION);
    expect(root.byClass('gc-run-text')).toHaveLength(0);
    act(() => { made.opts!.onCounts!({ ...counts, by: 'page' }); });
    expect(printed()).not.toMatch(CAPTION);
    draw({ source: b, phase: 'ready', onStart: null });
    expect(made.sources[made.sources.length - 1]).toBe(b);
    draw({ source: null, phase: 'failed', onStart: null });
    expect(made.sources[made.sources.length - 1]).toBeNull();
    expect(printed()).not.toMatch(CAPTION);
  });

  it('starting: no caption is printed and there is no run box; declined: the Start button calls the hook\'s starter', () => {
    let n = 0;
    draw({ source: null, phase: 'starting', onStart: null });
    act(() => { made.opts!.onCounts!({ ...counts, by: 'page' }); });
    expect(printed()).not.toMatch(CAPTION);
    expect(root.byClass('gc-run')).toHaveLength(0);
    draw({ source: null, phase: 'declined', onStart: () => { n++; } });
    const btn = root.byClass('gc-start')[0]!;
    act(() => { btn.click(); });
    expect(n).toBe(1);
    expect(printed()).not.toMatch(CAPTION);
  });

  it('no `relate`: no run box at all', () => {
    draw();
    act(() => { made.opts!.onCounts!({ ...counts, by: 'page' }); });
    expect(root.byClass('gc-run').length).toBe(0);
  });
});

describe('the Start button\'s look: tokens only, AA contrast in light and dark, fits 390 and 1366', () => {
  const css = readFileSync(join(__dirname, 'startRelate.css'), 'utf-8');
  const rule = (sel: string, from = 0) => { const i = css.indexOf(`${sel} {`, from); expect(i, sel).toBeGreaterThanOrEqual(0); return css.slice(i, css.indexOf('}', i)); };
  it('tokens only: no colour literal outside the forced-colours block', () => {
    const outside = css.replace(/@media \(forced-colors: active\)\s*\{[\s\S]*?\n\}/, '');
    expect(outside).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
  });
  it('the button is --on-live-strong on --live-strong: at least 4.5:1 in both themes, and the box round it draws no chip', () => {
    expect(rule('.gc-start')).toMatch(/color:\s*var\(--on-live-strong\)/);
    expect(rule('.gc-start')).toMatch(/background:\s*var\(--live-strong\)/);
    expect(rule('.gc-run')).not.toMatch(/background|padding|box-shadow|color:/);
    for (const t of [LIGHT(), DARK()]) expect(contrast(parseHex(t['--on-live-strong']!), parseHex(t['--live-strong']!))).toBeGreaterThanOrEqual(4.5);
  });
  it('desktop: one button above the controls; phone: in the flow above the size bar, with a 44 px button', () => {
    const desk = rule('.gc-run');
    expect(desk).toMatch(/position:\s*absolute/);
    expect(desk).toMatch(/bottom:\s*calc\(100% \+ var\(--space-2\)\)/);
    const phoneAt = css.indexOf('@media (max-width: 40rem)');
    expect(rule('.gc-run', phoneAt)).toMatch(/position:\s*static/);
    expect(rule('.gc-start', phoneAt)).toMatch(/min-height:\s*44px/);
    expect(css).not.toMatch(/\b100vw\b/);
  });
  it('the caption\'s own rules are gone (no .gc-run-text, no chip width cap)', () => {
    expect(css).not.toContain('gc-run-text');
    expect(css).not.toContain('44rem');
  });
});
