// R1 S7 (R1-DESIGN-1202 sec S7): GraphPanel asks the source for the pinned company's card read, ONLY when the page
// handed it a source (Relate ready in this tab; src/graph never starts Relate). The controllers shown are Relate's when it read them, else the
// page count. A read that lands after the card moved on is dropped.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { FakeElement, installDom } from '../genui/testdom';
import type { CardRead, GraphEvents, GraphRelate, ViewSource } from './types';

const made = vi.hoisted(() => ({ opts: null as null | GraphEvents }));
vi.mock('./view', () => ({
  createGraphView: (opts: GraphEvents) => {
    made.opts = opts;
    return {
      mode: 'list', ready: Promise.resolve(), mount() {}, setData() {}, apply() {}, zoomTo() {}, screenPos: () => null, destroy() {},
      setSize() {}, getSize: () => 'focus', zoomBy() {}, fit() {}, setCover() {}, setSource() {},
      counts: () => ({ loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step: 'focus' }),
    };
  },
}));
const { GraphPanel } = await import('./GraphPanel');

const data = graph as unknown as GraphData;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe('GraphPanel: the cards read by Relate (S7)', () => {
  let undo: (() => void) | null = null;
  let root: FakeElement;
  // the fake DOM has no frame loop or document listeners: the card's follow loop is not under test here, so its frames never come
  const g = globalThis as Record<string, unknown>;
  beforeEach(() => {
    undo = installDom({ reduced: true });
    g['requestAnimationFrame'] = () => 0;
    g['cancelAnimationFrame'] = () => {};
    Object.assign(document, { addEventListener() {}, removeEventListener() {}, activeElement: null });
    root = document.createElement('div') as unknown as FakeElement;
    made.opts = null;
  });
  afterEach(() => { act(() => { render(null, root as unknown as HTMLElement); }); delete g['cancelAnimationFrame']; undo?.(); undo = null; });

  // Preact 11 runs a passive cleanup on a timer (35 ms) when a tree unmounts outside act. Wait past it once the last DOM is gone: a teardown that
  // left one behind then fails here every time (document is gone), not in 2 of 3 full runs.
  afterAll(() => new Promise((r) => setTimeout(r, 100)));

  function source(card: (id: string) => Promise<CardRead | null>) {
    const asked: string[] = [];
    const src: ViewSource = {
      plan: async () => null,
      card: (id) => { asked.push(`card ${id}`); return card(id); },
    };
    return { src, asked };
  }
  const draw = (relate?: GraphRelate) => act(() => { render(<GraphPanel data={data} {...(relate ? { relate } : {})} />, root as unknown as HTMLElement); });
  const pin = (id: string | null) => act(() => { made.opts!.onSelect!(id); });
  const proof = () => root.byAttr('data-relate-run').map((e) => [e.getAttribute('data-relate-run'), e.getAttribute('data-relate-ms')]);
  const card = () => root.byClass('node-card-pinned')[0]?.textContent ?? '';

  it('a pinned company: one card read; the line and Relate\'s controllers once it lands', async () => {
    const s = source(async () => ({ controllers: 5, ms: 9 }));
    draw({ source: s.src, phase: 'ready', onStart: null });
    pin('c:ZZ000501');
    expect(card()).toContain('Controllers in this data 2'); // the page count until Relate's lands
    expect(proof()).toEqual([]);
    await flush();
    expect(s.asked).toEqual(['card c:ZZ000501']);
    expect(proof()).toEqual([['company_control', '9']]);
    expect(card()).toContain('Controllers in this data 5');
  });

  it('no source (Relate not ready, or no relate at all): no read asked, no line, the page count', async () => {
    const s = source(async () => ({ controllers: 5, ms: 9 }));
    draw({ source: null, phase: 'starting', onStart: null });
    pin('c:ZZ000501');
    await flush();
    draw();
    await flush();
    expect(s.asked).toEqual([]);
    expect(proof()).toEqual([]);
    expect(card()).toContain('Controllers in this data 2');
  });

  it('a read that lands after the card moved to another node is not shown on it', async () => {
    let release: (v: CardRead) => void = () => {};
    const s = source((id) => (id === 'c:ZZ000501' ? new Promise((r) => { release = r; }) : Promise.resolve(null)));
    draw({ source: s.src, phase: 'ready', onStart: null });
    pin('c:ZZ000501');
    pin('c:ZZ000503');
    release({ controllers: 7, ms: 3 });
    await flush();
    expect(proof()).toEqual([]);
    expect(card()).toContain('Controllers in this data 1');
  });

  it('a link click clears the pinned node without opening a corner card, including after a canvas click', async () => {
    const s = source(async () => null);
    draw({ source: s.src, phase: 'ready', onStart: null });
    pin('c:ZZ000501');
    expect(card()).toContain('Controllers in this data');
    act(() => { made.opts!.onSelectEdge!('r:503'); });
    await flush();
    expect(root.byClass('graph-link-card')).toHaveLength(0);
    expect(card()).toBe('');
    pin(null);
    expect(root.byClass('graph-link-card')).toHaveLength(0);
    expect(card()).toBe('');
  });
});
