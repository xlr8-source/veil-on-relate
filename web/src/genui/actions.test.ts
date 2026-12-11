import { describe, expect, it, vi } from 'vitest';
import type { Sync } from '../contracts/ui';
import { createActionHub } from './actions';
import { graphDouble, installDom, tick } from './testdom';

const base: Sync = { highlight: { nodes: ['c:A'], edges: ['r:1'] }, glow: [], focus: 'c:A' };

describe('the four actions', () => {
  it('zoom goes to GraphView.zoomTo and nowhere else', () => {
    const g = graphDouble();
    createActionHub({ graph: g, base }).dispatch({ do: 'zoom', node: 'p:P1' });
    expect(g.calls).toEqual([{ op: 'zoomTo', arg: 'p:P1' }]);
  });

  it('highlight goes through apply(sync) with exactly the ids of the action, no glow, the old focus kept', () => {
    const g = graphDouble();
    createActionHub({ graph: g, base }).dispatch({ do: 'highlight', nodes: ['c:B', 'p:P1'], edges: ['r:2'] });
    expect(g.calls).toEqual([{ op: 'apply', arg: { highlight: { nodes: ['c:B', 'p:P1'], edges: ['r:2'] }, glow: [], focus: 'c:A' } }]);
  });

  it('run hands the command to the app, untouched', () => {
    const run = vi.fn();
    createActionHub({ graph: graphDouble(), run, base }).dispatch({ do: 'run', command: { op: 'focus', node: { id: 'c:A' } } });
    expect(run).toHaveBeenCalledWith({ op: 'focus', node: { id: 'c:A' } });
  });

  it('copy hands the text to the clipboard function and reports success or failure', async () => {
    const copy = vi.fn().mockResolvedValue(undefined);
    const hub = createActionHub({ graph: null, copy, base });
    expect(await hub.copy('MATCH (n) RETURN n')).toBe(true);
    expect(copy).toHaveBeenCalledWith('MATCH (n) RETURN n');
    const failing = createActionHub({ graph: null, copy: () => Promise.reject(new Error('denied')), base });
    expect(await failing.copy('x')).toBe(false);
  });

  it('with no graph mounted, graph actions do nothing and do not throw', () => {
    const hub = createActionHub({ graph: null, base });
    expect(() => {
      hub.dispatch({ do: 'zoom', node: 'c:A' });
      hub.dispatch({ do: 'highlight', nodes: [], edges: [] });
      hub.hover({ do: 'highlight', nodes: ['c:A'], edges: [] });
    }).not.toThrow();
  });
});

describe('transient highlight (hover)', () => {
  it('hover applies the highlight; leaving puts the standing state back', async () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.hover({ do: 'highlight', nodes: ['c:B'], edges: [] });
    expect(g.applied().at(-1)?.highlight).toEqual({ nodes: ['c:B'], edges: [] });
    hub.hover(null);
    await tick(0);
    expect(g.applied().at(-1)).toEqual(base);
  });

  it('moving from one row to the next does not flash the standing state between them', async () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.hover({ do: 'highlight', nodes: ['c:B'], edges: [] });
    hub.hover(null);
    hub.hover({ do: 'highlight', nodes: ['c:C'], edges: [] });
    await tick(0);
    expect(g.applied().map((s) => s.highlight.nodes)).toEqual([['c:B'], ['c:C']]);
  });

  it('only a highlight can be transient: a hover with a zoom or copy action does nothing', async () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.hover({ do: 'zoom', node: 'c:B' });
    hub.hover({ do: 'copy', text: 'x' });
    await tick(0);
    expect(g.calls).toEqual([]);
  });

  it('a clicked highlight becomes the standing state that hover returns to', async () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.dispatch({ do: 'highlight', nodes: ['c:B'], edges: ['r:9'] });
    hub.hover({ do: 'highlight', nodes: ['c:C'], edges: [] });
    hub.hover(null);
    await tick(0);
    expect(g.applied().at(-1)).toEqual({ highlight: { nodes: ['c:B'], edges: ['r:9'] }, glow: [], focus: 'c:A' });
  });
});

describe('show (proof, replay of a chain)', () => {
  it('sends the ids and the glow order as given, and keeps them as the standing state', () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.show({ nodes: ['c:A', 'p:P1'], edges: ['r:1'] }, ['c:A', 'p:P1']);
    expect(g.applied().at(-1)).toEqual({ highlight: { nodes: ['c:A', 'p:P1'], edges: ['r:1'] }, glow: ['c:A', 'p:P1'], focus: 'c:A' });
    expect(hub.standing().highlight.nodes).toEqual(['c:A', 'p:P1']);
  });
});

describe('fix S1: the restore waits for a frame, not a microtask', () => {
  it('a microtask checkpoint between leave and enter (what a browser does after each listener) does not let the standing state through', async () => {
    const g = graphDouble();
    const hub = createActionHub({ graph: g, base });
    hub.hover({ do: 'highlight', nodes: ['c:B'], edges: [] });
    hub.hover(null);
    await Promise.resolve();
    await Promise.resolve();
    hub.hover({ do: 'highlight', nodes: ['c:C'], edges: [] });
    await tick(10);
    expect(g.applied().map((s) => s.highlight.nodes)).toEqual([['c:B'], ['c:C']]);
  });

  it('the restore is a requestAnimationFrame callback, cancelled by the next hover, show or setStanding', () => {
    const undo = installDom();
    const frames = new Map<number, () => void>();
    let id = 0;
    const g = globalThis as Record<string, unknown>;
    g['requestAnimationFrame'] = (fn: () => void) => { frames.set(++id, fn); return id; };
    g['cancelAnimationFrame'] = (n: number) => { frames.delete(n); };
    try {
      const gr = graphDouble();
      const hub = createActionHub({ graph: gr, base });
      hub.hover({ do: 'highlight', nodes: ['c:B'], edges: [] });
      hub.hover(null);
      expect(frames.size).toBe(1);
      expect(gr.applied().length).toBe(1); // nothing restored yet
      hub.hover({ do: 'highlight', nodes: ['c:C'], edges: [] });
      expect(frames.size).toBe(0);
      hub.hover(null);
      hub.show({ nodes: ['c:D'], edges: [] });
      expect(frames.size).toBe(0);
      hub.hover(null);
      hub.setStanding(base);
      expect(frames.size).toBe(0);
      hub.hover(null);
      [...frames.values()][0]!();
      expect(gr.applied().at(-1)).toEqual(base);
    } finally {
      delete g['cancelAnimationFrame'];
      undo();
    }
  });
});
