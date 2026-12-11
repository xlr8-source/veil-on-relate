// The simulation's node and link sets follow the view (B3). No sigma and no DOM: positions come from a plain map that stands in for the
// graph on screen.
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { indexGraph } from './logic';
import { seedPosition } from './viewSim';
import { clusterOrder, defaultFocus, selectView, type SizeStep } from './sizes';
import { makeSyntheticGraph } from './testing/synthetic';
import { movePolicy, reconcileSim, settleQuietly, type SimGraph } from './viewSim';
import type { RenderModel } from './types';

const endId = (e: unknown) => (typeof e === 'string' ? e : (e as { id: string }).id);

/** A stand-in for the graph on screen: the positions of the nodes it shows, kept in step with the simulation. */
class Screen {
  at = new Map<string, [number, number]>();
  sg: SimGraph | null = null;
  constructor(private data: GraphData) {}
  show(step: SizeStep, focus: string | null, live = true, quiet = false, include: string[] = []): { model: RenderModel; ids: Set<string> } {
    const ix = indexGraph(this.data);
    const view = selectView(this.data, ix, step, focus, undefined, include);
    const degrees = new Map(view.ids.map((id) => [id, ix.incident.get(id)?.length ?? 0] as const));
    const model: RenderModel = { nodes: view.nodes, edges: view.edges, layout: this.data.layout, degrees, layoutScale: 1, step, focus, animate: true, ...(quiet ? { quiet: true } : {}) };
    const want = new Set(view.ids);
    for (const id of [...this.at.keys()]) if (!want.has(id)) this.at.delete(id);
    if (!live) { this.sg = null; return { model, ids: want }; }
    this.sg = reconcileSim(this.sg, {
      model, index: ix,
      shownAt: (id) => this.at.get(id) ?? null,
      layoutAt: (n) => seedPosition(n.id, 300),
    });
    for (const n of this.sg.sim.nodes) if (want.has(n.id)) this.at.set(n.id, [n.x, n.y]);
    return { model, ids: want };
  }
}

function expectConsistent(screen: Screen, model: RenderModel, ids: Set<string>) {
  const sim = screen.sg!.sim;
  const simIds = sim.nodes.map((n) => n.id);
  expect(new Set(simIds).size, 'no node twice').toBe(simIds.length);
  expect(new Set(simIds), 'simulation nodes = view nodes').toEqual(ids);
  expect(sim.sim.nodes()).toHaveLength(ids.size);
  expect(screen.sg!.ids).toEqual(ids);
  const linkIds = sim.links.map((l) => l.id!);
  expect(new Set(linkIds).size, 'no link twice').toBe(linkIds.length);
  const want = model.edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).map((e) => e.id).sort();
  expect(linkIds.slice().sort(), 'every view edge has exactly one link, and none is left over').toEqual(want);
  for (const l of sim.links) {
    expect(ids.has(endId(l.source))).toBe(true);
    expect(ids.has(endId(l.target))).toBe(true);
  }
}

/** The best-connected node (the most links, ties by id). Focus started there until FX0c; the B3 cases below need such a hub (a rich
 *  neighbourhood that a neighbour's only partly shares), and the default focus is now a chain company, which a neighbour's Focus can hold whole. */
function hubOf(ix: ReturnType<typeof indexGraph>, data: GraphData): string {
  const deg = (id: string) => ix.incident.get(id)?.length ?? 0;
  return data.nodes.reduce((best, n) => (deg(n.id) > deg(best) || (deg(n.id) === deg(best) && n.id < best) ? n.id : best), data.nodes[0]!.id);
}

describe('the simulation follows the view (B3)', () => {
  const data = makeSyntheticGraph(3000, 11);
  const ix = indexGraph(data);
  const focusA = hubOf(ix, data);
  // a node next to the first focus: its Focus neighbourhood overlaps the first one but is not the same
  const focusB = (ix.incident.get(focusA) ?? []).map((e) => (e.src === focusA ? e.dst : e.src)).sort().find((id) => (ix.incident.get(id)?.length ?? 0) > 1)!;

  it('Focus, 1k, Focus, 1k: the simulation holds exactly the nodes and links of the view each time', () => {
    const s = new Screen(data);
    for (const step of ['focus', '1k', 'focus', '1k', 'focus'] as SizeStep[]) {
      const { model, ids } = s.show(step, focusA);
      expectConsistent(s, model, ids);
    }
  });

  it('1k to Focus drops the nodes from the simulation, and growing back adds them with their links', () => {
    const s = new Screen(data);
    s.show('1k', focusA);
    expect(s.sg!.sim.nodes.length).toBe(1000);
    const small = s.show('focus', focusA);
    expect(s.sg!.sim.nodes.length).toBe(small.ids.size);
    expect(s.sg!.sim.nodes.length).toBeLessThan(400);
    const big = s.show('1k', focusA);
    expect(s.sg!.sim.nodes.length).toBe(1000);
    expectConsistent(s, big.model, big.ids);
    // the regrown nodes are linked: count the links of a node that was dropped and came back
    const back = [...big.ids].filter((id) => !small.ids.has(id));
    const linked = back.filter((id) => s.sg!.sim.links.some((l) => endId(l.source) === id || endId(l.target) === id));
    const shouldBeLinked = back.filter((id) => big.model.edges.some((e) => e.src === id || e.dst === id));
    expect(linked.sort()).toEqual(shouldBeLinked.sort());
  });

  it('two questions with overlapping Focus neighbourhoods leave no ghost nodes of the first', () => {
    const s = new Screen(data);
    const a = s.show('focus', focusA);
    const b = s.show('focus', focusB);
    const shared = [...a.ids].filter((id) => b.ids.has(id));
    expect(shared.length).toBeGreaterThan(2);
    expect(shared.length).toBeLessThan(a.ids.size); // some of the first view's nodes must go
    expectConsistent(s, b.model, b.ids);
    const c = s.show('focus', focusA);
    expectConsistent(s, c.model, c.ids);
  });

  it('a view that no longer fits the live threshold clears the simulation, and a view that does builds a fresh one', () => {
    const s = new Screen(data);
    s.show('1k', focusA);
    s.show('1k', focusA, false);
    expect(s.sg).toBeNull();
    const again = s.show('focus', focusA);
    expectConsistent(s, again.model, again.ids);
  });

});

describe('the nodes a question adds settle quietly: no per-frame ticks or writes, one write at rest (R1, the Focus highlight regression)', () => {
  // Cause: a highlight that names nodes outside the view adds them, and every add restarted the whole simulation at alpha 0.7. The
  // view then moved for about 190 ticks, each one written to sigma and drawn: 50 to 66 ms frames at Focus in software rendering,
  // against 16.7 ms for a camera move. Now the answer's nodes settle in slices off screen and are written once.
  const data = makeSyntheticGraph(3000, 11);
  const ix = indexGraph(data);
  const focusA = defaultFocus(ix, data)!;
  const far = clusterOrder(ix, data, focusA).slice(1500, 1508);

  function rested(): { s: Screen; before: Map<string, [number, number]> } {
    const s = new Screen(data);
    s.show('focus', focusA);
    s.sg!.sim.run();
    for (const n of s.sg!.sim.nodes) s.at.set(n.id, [n.x, n.y]);
    return { s, before: new Map(s.at) };
  }

  it('nodes added to a view at rest by a question are quiet; a size step is not', () => {
    const a = rested();
    a.s.show('focus', focusA, true, true, far);
    expect(a.s.sg!.sim.nodes.length).toBeGreaterThan(a.before.size);
    expect(a.s.sg!.quiet).toBe(true);
    const b = rested();
    b.s.show('1k', focusA, true, false);
    expect(b.s.sg!.quiet).toBeFalsy();
  });

  it('GUARD (passes without the R1 fix too): a question that adds nothing leaves the simulation alone: not quiet, not restarted', () => {
    const { s } = rested();
    const ticks = s.sg!.sim.ticks;
    s.show('focus', focusA, true, true);
    expect(s.sg!.quiet).toBeFalsy();
    expect(s.sg!.sim.settled).toBe(true);
    expect(s.sg!.sim.ticks).toBe(ticks);
  });

  it('settling quietly ends at rest and clears the flag (the flag is set before the loop: fails without the R1 fix)', () => {
    const { s, before } = rested();
    s.show('focus', focusA, true, true, far);
    const sg = s.sg!;
    expect(sg.quiet).toBe(true);
    let slices = 0;
    // a clock that advances 1 ms per tick stands in for the frame budget: the work is cut into slices, none of them the whole job
    let t = 0;
    while (!settleQuietly(sg, 8, () => t++)) { slices++; if (slices > 2000) break; }
    expect(sg.sim.settled).toBe(true);
    expect(sg.quiet).toBe(false);
    expect(slices).toBeGreaterThan(1);
  });

  it('a second question while the first is still settling stays quiet (no half-moved nodes on screen)', () => {
    const { s } = rested();
    s.show('focus', focusA, true, true, far.slice(0, 4));
    expect(s.sg!.quiet).toBe(true);
    s.show('focus', focusA, true, true, far);
    expect(s.sg!.quiet).toBe(true);
  });
});

describe('edges stay drawn while nodes move, in the sizes that run live (S3b-fix2)', () => {
  // The straight edge program is the only edge program the renderer has (styles.edges.path = 'straight'); it stays in use while a node is
  // dragged exactly when sigma is not told to hide edges on move. The renderer takes that setting from movePolicy.
  it('Focus, 1k and the live limit keep edges and labels on screen during a drag or a camera move', () => {
    for (const n of [42, 121, 1000, 1200]) expect(movePolicy(n, 1200)).toEqual({ live: true, hideEdgesOnMove: false, hideLabelsOnMove: false });
  });
  it('above the live limit edges and labels hide while anything moves (sigma counts a dragged node as moving: a known limit)', () => {
    for (const n of [1201, 9600, 50000]) expect(movePolicy(n, 1200)).toEqual({ live: false, hideEdgesOnMove: true, hideLabelsOnMove: true });
  });
});
