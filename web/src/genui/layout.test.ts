import { describe, expect, it } from 'vitest';
import { parseUiPayload, type MiniGraph } from '../contracts/ui';
import { exampleFiles } from '../testing/contracts';
import { layoutMiniGraph, MINI_H, MINI_W } from './layout';

const graphs: { name: string; mg: MiniGraph }[] = exampleFiles('ui')
  .flatMap((f) => parseUiPayload(f.data).components.filter((c): c is MiniGraph => c.kind === 'mini_graph').map((mg) => ({ name: `${f.name}:${mg.layout}`, mg })));
const bigForce = (n: number): MiniGraph => ({
  kind: 'mini_graph', key: 'c0', title: 't', refs: { nodes: [], edges: [] }, truncated: false, layout: 'force', focus: 'c:N0', groups: null,
  nodes: Array.from({ length: n }, (_, i) => ({ id: `c:N${i}`, label: 'Company' as const, text: `N${i}`, sub: null, badge: null })),
  edges: Array.from({ length: n - 1 }, (_, i) => ({ id: `r:${i}`, type: 'CONTROLS' as const, src: `c:N${Math.floor(i / 2)}`, dst: `c:N${i + 1}`, lo: null, hi: null, text: null })),
});

describe('mini graph layout: final positions worked out before the first frame', () => {
  it('the examples cover all four layouts', () => {
    expect(new Set(graphs.map((g) => g.mg.layout))).toEqual(new Set(['tree', 'force', 'columns', 'loop']));
  });

  it.each(graphs)('$name: every node has an integer position inside the box, and the same input gives the same output', ({ mg }) => {
    const a = layoutMiniGraph(mg);
    const b = layoutMiniGraph(mg);
    expect(a).toEqual(b);
    expect(Object.keys(a.pos).sort()).toEqual(mg.nodes.map((n) => n.id).sort());
    for (const p of Object.values(a.pos)) {
      expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(MINI_W);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(MINI_H);
    }
  });

  it.each([...graphs.map((g) => ({ name: g.name, mg: g.mg })), { name: 'force of 40', mg: bigForce(40) }, { name: 'force of 60', mg: bigForce(60) }])(
    '$name: no two nodes sit closer than 18 px',
    ({ mg }) => {
      const pts = Object.values(layoutMiniGraph(mg).pos);
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        expect(Math.hypot(pts[i]!.x - pts[j]!.x, pts[i]!.y - pts[j]!.y)).toBeGreaterThanOrEqual(18);
      }
    });

  it('the loop puts every node on one circle', () => {
    const mg = graphs.find((g) => g.mg.layout === 'loop')!.mg;
    const { pos } = layoutMiniGraph(mg);
    const pts = Object.values(pos);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    const radii = pts.map((p) => Math.hypot(p.x - cx, p.y - cy));
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(3);
  });

  it('the tree puts controllers above what they control; columns put them to the left', () => {
    for (const [layout, axis] of [['tree', 'y'], ['columns', 'x']] as const) {
      const mg = graphs.find((g) => g.mg.layout === layout)!.mg;
      const { pos } = layoutMiniGraph(mg);
      for (const e of mg.edges) expect(pos[e.src]![axis], `${layout} ${e.id}`).toBeLessThan(pos[e.dst]![axis]);
    }
  });

  it('the settle order starts at the focus (or the most linked node) and numbers every node once', () => {
    const mg = graphs.find((g) => g.mg.layout === 'force')!.mg;
    const { order } = layoutMiniGraph(mg);
    expect(order[mg.focus!]).toBe(0);
    expect(Object.keys(order).length).toBe(mg.nodes.length);
  });

  it('survives an empty graph, one node, edges to unknown nodes, and a cycle in a tree', () => {
    const empty = { ...bigForce(2), nodes: [], edges: [] };
    expect(layoutMiniGraph(empty).pos).toEqual({});
    const one = { ...bigForce(2), nodes: bigForce(2).nodes.slice(0, 1), edges: [] };
    expect(Object.keys(layoutMiniGraph(one).pos)).toEqual(['c:N0']);
    const dangling = { ...bigForce(3), layout: 'tree' as const, edges: [{ id: 'r:9', type: 'CONTROLS' as const, src: 'c:N0', dst: 'c:ZZ', lo: null, hi: null, text: null }] };
    expect(() => layoutMiniGraph(dangling)).not.toThrow();
    const cycle = { ...bigForce(3), layout: 'tree' as const, edges: [
      { id: 'r:1', type: 'CONTROLS' as const, src: 'c:N0', dst: 'c:N1', lo: null, hi: null, text: null },
      { id: 'r:2', type: 'CONTROLS' as const, src: 'c:N1', dst: 'c:N2', lo: null, hi: null, text: null },
      { id: 'r:3', type: 'CONTROLS' as const, src: 'c:N2', dst: 'c:N0', lo: null, hi: null, text: null }] };
    expect(Object.keys(layoutMiniGraph(cycle).pos).length).toBe(3);
  });
});
