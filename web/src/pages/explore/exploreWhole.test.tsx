// D-61 (owner #652): the Explore page opens its graph on the whole set, the 1k step. Focus stays one click away in the size control (graph/wholeSet.test.ts
// and graph/controls.test.tsx hold the view and the control); here the page itself: it hands the panel the 1k step to open on, and nothing else about the
// graph's size (no setSize from the page, so an answer lands inside the step the visitor chose). And what the first picture shows: the default
// company ringed and its owners chain lit before any question (Orbit, FIX-EXPLORE-WHOLE), drawn still, the camera not asked to move.
import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { GraphData } from '../../backend/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import type { GraphMarks } from '../../graph/graphState';
import { indexGraph } from '../../graph/logic';
import { defaultFocus, firstViewSync } from '../../graph/sizes';
import type { RenderModel, Renderer } from '../../graph/types';

interface PanelProps extends Record<string, unknown> { onView?: (v: unknown) => void; data?: GraphData | null; initialSize?: '1k' | 'focus' }
// `live`: the mocked panel does what GraphPanel does with the view (create it on initialSize, mount it, hand it the page's data), over a fake renderer
const panel = vi.hoisted(() => ({
  props: [] as Record<string, unknown>[], live: false,
  shows: [] as RenderModel[], marks: [] as { m: GraphMarks; animate: boolean }[], cameraMoves: 0,
}));
vi.mock('../../graph/GraphPanel', async () => {
  const { createGraphView } = await import('../../graph/view');
  const renderer: Renderer = {
    show(m) { panel.shows.push(m); }, mark(m, animate) { panel.marks.push({ m, animate }); },
    zoomTo() { panel.cameraMoves++; }, zoomBy() { panel.cameraMoves++; }, fit() { panel.cameraMoves++; }, screenPos: () => null, destroy() {},
  };
  return {
    GraphPanel: (p: PanelProps) => {
      panel.props.push(p);
      const view = useRef<ReturnType<typeof createGraphView> | null>(null);
      useEffect(() => {
        if (!panel.live) { p.onView?.(graphDouble()); return; }
        const v = createGraphView({ ...(p.initialSize ? { initialSize: p.initialSize } : {}), probe: () => true, loadRenderer: async () => () => renderer, reducedMotion: () => true });
        view.current = v;
        v.mount({} as HTMLElement);
        p.onView?.(v);
        return () => v.destroy();
      }, []);
      useEffect(() => { if (panel.live && p.data) view.current?.setData(p.data); }, [p.data]);
      return h('div', { 'data-testid': 'graph-panel' });
    },
  };
});

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { vi.useFakeTimers(); undo = installDom(); panel.props = []; panel.live = false; panel.shows = []; panel.marks = []; panel.cameraMoves = 0; });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  vi.useRealTimers();
  undo?.();
});

describe('Explore opens on the whole set', () => {
  it('hands the graph panel initialSize 1k on every render, from the first', async () => {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(5);
    });
    expect(panel.props.length).toBeGreaterThan(0);
    for (const p of panel.props) expect(p['initialSize']).toBe('1k');
  });
});

describe('Explore opens on the whole set with the story already on it', () => {
  const lit = (m: GraphMarks) => [...m.nodes].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort();
  const litEdges = (m: GraphMarks) => [...m.edges].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort();

  // The hand fixture is the graph the page holds without Relate in the tab (the demo's own 9,600 nodes are held while the tab starts, which a test
  // never waits for); its 10 nodes all fit in 1k. The demo's opening picture is graph/wholeSet.test.ts and graph/firstView.test.ts.
  it('at load: the renderer is marked with the default company ringed and its owners chain lit, drawn still, and the camera was never asked to move', async () => {
    const backend = createFixtureBackend();
    const graph: GraphData = await backend.graph();
    const ix = indexGraph(graph);
    const f = defaultFocus(ix, graph)!;
    const want = firstViewSync(ix, graph)!;
    expect(want.highlight.nodes.length, 'the fixture has an owners chain to light').toBeGreaterThan(1);
    panel.live = true;
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(5);
    });
    // the graph lands, the panel hands it to the view, the view's renderer loads and the first picture is drawn and marked
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    const seen = JSON.stringify({ renders: panel.props.length, withData: panel.props.filter((p) => (p as PanelProps).data).length, shows: panel.shows.length, marks: panel.marks.length });
    expect(panel.shows.length, `the view drew nothing: ${seen}`).toBeGreaterThan(0);
    const drawn = panel.shows.at(-1)!;
    expect(drawn.step).toBe('1k');
    expect(drawn.nodes).toHaveLength(graph.nodes.length);
    const { m, animate } = panel.marks.at(-1)!;
    expect(m.asked).toBe(f);
    expect(lit(m)).toEqual([...want.highlight.nodes].sort());
    expect(litEdges(m)).toEqual([...want.highlight.edges].sort());
    expect(animate).toBe(false);
    expect(panel.marks.every((c) => c.m.focus === null)).toBe(true);
    expect(panel.cameraMoves).toBe(0);
  });
});
