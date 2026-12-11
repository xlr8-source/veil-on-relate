import { describe, expect, it } from 'vitest';
import graph from '../fixtures/graph.json';
import exploreStep from '../fixtures/explore_step.json';
import ownersOf from '../fixtures/tool_owners_of.json';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { computeState, EMPTY_SYNC } from './graphState';
import { indexGraph, traceChains } from './logic';

const data = graph as unknown as GraphData;
const sync = (s: Partial<Sync>): Sync => ({ highlight: { nodes: [], edges: [] }, glow: [], focus: null, ...s });
const lit = (st: ReturnType<typeof computeState>) => ({
  nodes: [...st.nodes].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort(),
  edges: [...st.edges].filter(([, v]) => v.mark === 'lit').map(([k]) => k).sort(),
});

describe('applying a sync object (highlight, glow, focus)', () => {
  it('an empty sync leaves every node and edge normal', () => {
    const st = computeState(data, EMPTY_SYNC);
    expect([...st.nodes.values()].every((v) => v.mark === 'normal' && v.glow === null)).toBe(true);
    expect([...st.edges.values()].every((v) => v.mark === 'normal')).toBe(true);
    expect(st.focus).toBeNull();
    expect(st.glowOrder).toEqual([]);
  });

  it('highlights exactly the nodes and edges the answer names and dims the rest', () => {
    const refs = (ownersOf as any).ui.components[0].refs as { nodes: string[]; edges: string[] };
    const st = computeState(data, sync({ highlight: refs }));
    expect(lit(st)).toEqual({ nodes: [...refs.nodes].sort(), edges: [...refs.edges].sort() });
    for (const [id, v] of st.nodes) if (!refs.nodes.includes(id)) expect(v.mark).toBe('dim');
    for (const [id, v] of st.edges) if (!refs.edges.includes(id)) expect(v.mark).toBe('dim');
  });

  it('does not light an edge because both its ends are lit (no extra)', () => {
    const st = computeState(data, sync({ highlight: { nodes: ['p:P501', 'c:ZZ000502'], edges: [] } }));
    expect(lit(st).edges).toEqual([]);
  });

  it('reports a ref that is not in the data instead of inventing it (none missing means none silently dropped)', () => {
    const st = computeState(data, sync({ highlight: { nodes: ['p:P501', 'c:GONE'], edges: ['r:501', 'r:GONE'] } }));
    expect(st.unknown).toEqual({ nodes: ['c:GONE'], edges: ['r:GONE'] });
    expect(lit(st)).toEqual({ nodes: ['p:P501'], edges: ['r:501'] });
  });

  it('glow order equals the ranked list order, and glow nodes are not dimmed', () => {
    const ranked = ['c:ZZ000503', 'p:P501', 'c:ZZ000501', 'e:E501'];
    const st = computeState(data, sync({ glow: ranked }));
    expect(st.glowOrder).toEqual(ranked);
    ranked.forEach((id, i) => expect(st.nodes.get(id)!.glow).toBe(i));
    expect(st.nodes.get('c:ZZ000502')!.mark).toBe('dim');
    for (const id of ranked) expect(st.nodes.get(id)!.mark).not.toBe('dim');
  });

  it('keeps the order of the first mention when an id repeats, and drops ids that are not in the data', () => {
    const st = computeState(data, sync({ glow: ['p:P501', 'c:NOPE', 'c:ZZ000501', 'p:P501'] }));
    expect(st.glowOrder).toEqual(['p:P501', 'c:ZZ000501']);
    expect(st.unknown.nodes).toEqual(['c:NOPE']);
  });

  it('a lit edge pulses after the node that feeds it: its order follows the glow order of its ends', () => {
    const st = computeState(data, sync({ highlight: { nodes: ['p:P501', 'c:ZZ000502', 'c:ZZ000501'], edges: ['r:501', 'r:503'] }, glow: ['p:P501', 'c:ZZ000502', 'c:ZZ000501'] }));
    expect(st.edges.get('r:501')!.order).toBe(1);
    expect(st.edges.get('r:503')!.order).toBe(2);
  });

  it('focus is kept when the node exists and null when it does not', () => {
    expect(computeState(data, sync({ focus: 'c:ZZ000503' })).focus).toBe('c:ZZ000503');
    expect(computeState(data, sync({ focus: 'c:NOPE' })).focus).toBeNull();
  });

  it('the same sync twice gives the same state (pure)', () => {
    const s = sync({ highlight: { nodes: ['p:P501'], edges: ['r:501'] }, glow: ['p:P501'], focus: 'p:P501' });
    expect(computeState(data, s)).toEqual(computeState(data, s));
  });

  it('works with the real answer: the traced chain of the sample company lights exactly that chain', () => {
    const ix = indexGraph(data);
    const chain = traceChains(ix, 'c:ZZ000501').find((c) => c.top === 'p:P501')!;
    const st = computeState(data, sync({ highlight: { nodes: chain.nodes, edges: chain.edges }, glow: chain.nodes }));
    expect(lit(st).nodes).toEqual([...chain.nodes].sort());
    expect(lit(st).edges).toEqual([...chain.edges].sort());
    expect(st.glowOrder).toEqual(chain.nodes);
  });

  it('accepts the sync of the explore fixture without throwing', () => {
    const s = (exploreStep as any).ui.sync as Sync;
    expect(() => computeState(data, s)).not.toThrow();
  });
});
