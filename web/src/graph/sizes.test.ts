import { describe, expect, it } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { indexGraph } from './logic';
import { SIZE_STEPS, STEP_TARGET, clusterOrder, defaultFocus, selectView } from './sizes';
import { makeSyntheticGraph } from './testing/synthetic';

const small = graph as unknown as GraphData;

describe('size steps: Focus, 1k, 10k, All', () => {
  const data = makeSyntheticGraph(3000, 3);
  const ix = indexGraph(data);

  it('names the four steps in order', () => {
    expect(SIZE_STEPS).toEqual(['focus', '1k', '10k', 'all']);
    expect(STEP_TARGET['1k']).toBe(1000);
    expect(STEP_TARGET['10k']).toBe(10000);
  });

  it('Focus is the neighbourhood of the focus node: tens to a few hundred nodes, focus first', () => {
    const focus = defaultFocus(ix, data);
    const v = selectView(data, ix, 'focus', focus);
    expect(v.ids[0]).toBe(focus);
    expect(v.ids.length).toBeGreaterThanOrEqual(10);
    expect(v.ids.length).toBeLessThanOrEqual(300);
  });

  it('1k has 1000 nodes, 10k and All hold the whole world when it is smaller', () => {
    const focus = defaultFocus(ix, data);
    expect(selectView(data, ix, '1k', focus).ids).toHaveLength(1000);
    expect(selectView(data, ix, '10k', focus).ids).toHaveLength(data.nodes.length);
    expect(selectView(data, ix, 'all', focus).ids).toHaveLength(data.nodes.length);
  });

  it('every step contains the step below it, so growing never moves or drops a node', () => {
    const focus = defaultFocus(ix, data);
    const f = new Set(selectView(data, ix, 'focus', focus).ids);
    const k = new Set(selectView(data, ix, '1k', focus).ids);
    const a = new Set(selectView(data, ix, 'all', focus).ids);
    for (const id of f) expect(k.has(id)).toBe(true);
    for (const id of k) expect(a.has(id)).toBe(true);
  });

  it('the order is by cluster: a prefix holds whole clusters, with at most two cut ones (the focus one and the last)', () => {
    const focus = defaultFocus(ix, data);
    const order = clusterOrder(ix, data, focus);
    expect(new Set(order).size).toBe(data.nodes.length);
    // component of every node in the whole graph
    const comp = new Map<string, number>();
    let c = 0;
    for (const n of data.nodes) {
      if (comp.has(n.id)) continue;
      const stack = [n.id];
      comp.set(n.id, c);
      while (stack.length) {
        const cur = stack.pop()!;
        for (const e of ix.incident.get(cur) ?? []) {
          const o = e.src === cur ? e.dst : e.src;
          if (!comp.has(o)) (comp.set(o, c), stack.push(o));
        }
      }
      c++;
    }
    const size = new Map<number, number>();
    for (const id of order) size.set(comp.get(id)!, (size.get(comp.get(id)!) ?? 0) + 1);
    const inPrefix = new Map<number, number>();
    for (const id of order.slice(0, 1000)) inPrefix.set(comp.get(id)!, (inPrefix.get(comp.get(id)!) ?? 0) + 1);
    const cut = [...inPrefix].filter(([k, v]) => v < size.get(k)!).length;
    expect(cut).toBeLessThanOrEqual(2);
  });

  it('edges are exactly those with both ends in the view', () => {
    const v = selectView(data, ix, '1k', defaultFocus(ix, data));
    const ids = new Set(v.ids);
    expect(v.edges.every((e) => ids.has(e.src) && ids.has(e.dst))).toBe(true);
    expect(v.edges.length).toBe(data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).length);
    expect(v.nodes).toHaveLength(v.ids.length);
  });

  it('is deterministic', () => {
    const f = defaultFocus(ix, data);
    expect(selectView(data, ix, '1k', f).ids).toEqual(selectView(data, ix, '1k', f).ids);
  });

  it('a requested focus node leads the view; an unknown one falls back to the default focus', () => {
    const ok = selectView(data, ix, 'focus', 'c:S000100');
    expect(ok.ids[0]).toBe('c:S000100');
    const bad = selectView(data, ix, 'focus', 'c:NOPE');
    expect(bad.ids[0]).toBe(defaultFocus(ix, data));
  });

  it('works on the tiny sample world: Focus is the connected cluster, the other steps hold all 10 nodes', () => {
    const sx = indexGraph(small);
    expect(selectView(small, sx, 'focus', null).ids.length).toBeGreaterThanOrEqual(3);
    for (const step of ['1k', '10k', 'all'] as const) expect(selectView(small, sx, step, null).ids).toHaveLength(small.nodes.length);
  });
});
