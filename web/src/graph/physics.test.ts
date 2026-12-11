// LiveSim: the textbook d3 engine and drag (physics.ts), stepped by the caller. The drag's feel in the browser is e2e/lrl-settle.spec.mjs;
// these are the engine's own promises: it rests and stays still, it is deterministic, a click does not kick it, a drag is d3's lifecycle,
// and the sliced settle ends where the whole one does.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { indexGraph } from './logic';
import { LiveSim, TUNE, type SimLink, type SimNode } from './physics';
import { clusterOrder, defaultFocus } from './sizes';
import { makeSyntheticGraph } from './testing/synthetic';
import { seedPosition } from './viewSim';

/** The first `n` nodes (a connected cluster, hub first) of an invented world: a Focus-sized view. */
function focusSim(n = 250) {
  const data = makeSyntheticGraph(6000, 5);
  const ix = indexGraph(data);
  const order = clusterOrder(ix, data, defaultFocus(ix, data)).slice(0, n);
  const ids = new Set(order);
  const deg = (id: string) => ix.incident.get(id)?.length ?? 0;
  const nodes: SimNode[] = order.map((id) => { const [x, y] = seedPosition(id, 40 + Math.sqrt(n) * 14); return { id, x, y, r: 5 }; });
  const links: SimLink[] = data.edges.filter((e) => ids.has(e.src) && ids.has(e.dst)).map((e) => ({ id: e.id, source: e.src, target: e.dst }));
  return { data, ix, nodes, links, deg, sim: new LiveSim(nodes, links) };
}
const sha = (s: LiveSim) => createHash('sha256').update(s.nodes.map((n) => `${n.id}:${n.x.toFixed(3)}:${n.y.toFixed(3)}`).join('|')).digest('hex');

describe('the engine rests', () => {
  it('settles from a fresh start (alpha 1) within 320 ticks: alpha under its minimum at the library\'s decay', () => {
    const { sim, nodes } = focusSim();
    expect(nodes.length).toBeGreaterThan(30);
    const ticks = sim.run(2000);
    expect(sim.settled).toBe(true);
    expect(sim.alpha).toBeLessThan(sim.sim.alphaMin());
    expect(ticks).toBeLessThanOrEqual(320);
  });

  it('does not drift once settled: more ticks do nothing', () => {
    const { sim } = focusSim();
    sim.run();
    const before = sha(sim);
    for (let i = 0; i < 100; i++) expect(sim.tick()).toBe(false);
    expect(sha(sim)).toBe(before);
  });

  it('is deterministic: the same graph settles to the same positions', () => {
    const a = focusSim();
    const b = focusSim();
    a.sim.run();
    b.sim.run();
    expect(sha(a.sim)).toBe(sha(b.sim));
  });
});

describe('the drag is d3\'s', () => {
  // a chain a - b - c - d: one group
  const small = () => {
    const nodes: SimNode[] = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, x: i * 60, y: 0, r: 5 }));
    const links: SimLink[] = [{ id: 'r:1', source: 'a', target: 'b' }, { id: 'r:2', source: 'b', target: 'c' }, { id: 'r:3', source: 'd', target: 'c' }];
    return { nodes, links, sim: new LiveSim(nodes, links) };
  };
  const endId = (e: string | SimNode) => (typeof e === 'string' ? e : e.id);

  it('a stationary grab runs no physics ticks (the renderer sends no pull inside its click slop)', () => {
    const { nodes, sim } = small();
    sim.run();
    const hub = nodes[0]!;
    const before = sha(sim);
    const ticks = sim.ticks;
    sim.pin(hub.id, hub.x, hub.y);
    for (let i = 0; i < 90; i++) sim.tick();
    sim.release(hub.id);
    expect(sim.ticks).toBe(ticks);
    expect(sha(sim)).toBe(before);
  });

  it('grab pins the node where it is; a move pins it to the pointer at alpha target 0.3; release unpins it at 0; nothing stays pinned', () => {
    const { nodes, sim } = small();
    sim.run();
    const node = sim.get('b')!;
    sim.pin('b', node.x, node.y);
    expect([node.fx, node.fy]).toEqual([node.x, node.y]);
    sim.moveTo('b', node.x + 200, node.y);
    expect(sim.sim.alphaTarget()).toBe(0.3);
    sim.tick();
    expect(node.fx).toBe(node.x);
    expect(node.fy).toBe(node.y);
    expect(sim.settled).toBe(false);
    sim.release('b');
    expect(sim.sim.alphaTarget()).toBe(0);
    sim.run(3000);
    expect(sim.settled).toBe(true);
    expect(nodes.every((n) => n.fx == null && n.fy == null)).toBe(true);
    expect(sim.sim.velocityDecay()).toBe(TUNE.velocityDecay); // one friction, before, during and after the drag
  });

  it('owner #947: every neighbour of the dragged node follows by its link, bare leaves too (none is carried as one piece); release frees it', () => {
    // hub h with bare leaves a, b, c and a node d that also links to e
    const nodes: SimNode[] = [['h', 0, 0], ['a', 90, 0], ['b', -45, 78], ['c', -45, -78], ['d', 0, 120], ['e', 0, 210]].map(([id, x, y]) => ({ id: id as string, x: x as number, y: y as number, r: 5 }));
    const links: SimLink[] = [['h', 'a'], ['h', 'b'], ['h', 'c'], ['h', 'd'], ['d', 'e']].map(([s, t], i) => ({ id: `r:${i}`, source: s!, target: t! }));
    const sim = new LiveSim(nodes, links);
    sim.run();
    const at = new Map(nodes.map((n) => [n.id, [n.x, n.y] as const]));
    const h = sim.get('h')!;
    sim.pin('h', h.x, h.y);
    for (let i = 1; i <= 20; i++) { sim.moveTo('h', at.get('h')![0] + 10 * i, at.get('h')![1]); sim.tick(); }
    for (const id of ['a', 'b', 'c', 'd']) {
      const dx = sim.get(id)!.x - at.get(id)![0];
      expect(dx, id).toBeGreaterThan(0); // pulled along by its link
      expect(dx, id).toBeLessThan(199); // behind the hand: it lags, not pinned to it
    }
    expect(nodes.filter((n) => n.fx != null).map((n) => n.id)).toEqual(['h']);
    sim.release('h');
    expect(nodes.every((n) => n.fx == null && n.fy == null)).toBe(true);
  });

  it('a flick (one move, release before the next tick) leaves nobody pinned and the alpha target at 0', () => {
    const nodes: SimNode[] = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ id, x: i * 60, y: i * 7, r: 5 }));
    const links: SimLink[] = [{ id: 'r:1', source: 'a', target: 'b' }, { id: 'r:2', source: 'b', target: 'c' }, { id: 'r:3', source: 'd', target: 'e' }];
    const sim = new LiveSim(nodes, links);
    sim.run();
    sim.pin('a', sim.get('a')!.x, sim.get('a')!.y);
    sim.moveTo('a', sim.get('a')!.x + 40, sim.get('a')!.y + 10);
    sim.release('a');
    expect(sim.sim.alphaTarget()).toBe(0);
    expect(nodes.every((n) => n.fx == null && n.fy == null)).toBe(true);
  });

  it('a click on the hub of a resting layout (grab, two ticks, release, no move) moves no node: d3 reheats on a pull, not a grab (LANE 18)', () => {
    const { sim, nodes, deg } = focusSim();
    sim.run();
    const hub = [...nodes].sort((a, b) => deg(b.id) - deg(a.id))[0]!;
    const start = new Map(nodes.map((n) => [n.id, [n.x, n.y] as const]));
    sim.pin(hub.id, hub.x, hub.y);
    sim.tick();
    sim.tick();
    sim.release(hub.id);
    sim.run(2000);
    expect(sim.settled).toBe(true);
    expect(Math.max(...nodes.map((n) => Math.hypot(n.x - start.get(n.id)![0], n.y - start.get(n.id)![1])))).toBeLessThan(0.5);
  });

  it('remove() drops the nodes and every link that touched them, and the rest still runs', () => {
    const { sim } = small();
    sim.run();
    sim.remove(['c']);
    expect(sim.nodes.map((n) => n.id)).toEqual(['a', 'b', 'd']);
    expect(sim.get('c')).toBeUndefined();
    expect(sim.links.map((l) => l.id)).toEqual(['r:1']);
    expect(sim.sim.nodes()).toHaveLength(3);
    sim.run(500);
    expect(sim.settled).toBe(true);
    for (const l of sim.links) expect(sim.get(endId(l.source))).toBeDefined();
  });

  it('extend() refuses ids it already holds (no copy without springs) and links it already holds', () => {
    const { sim } = small();
    sim.run();
    sim.extend([{ id: 'b', x: 500, y: 500, r: 5 }, { id: 'e', x: 120, y: 40, r: 5 }], [{ id: 'r:2', source: 'b', target: 'c' }, { id: 'r:4', source: 'd', target: 'e' }]);
    expect(sim.nodes.map((n) => n.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(sim.get('b')!.x).toBeLessThan(500);
    expect(sim.links.map((l) => l.id)).toEqual(['r:1', 'r:2', 'r:3', 'r:4']);
  });
});

describe('the sliced settle', () => {
  it('runFor() spends at most the budget per call and ends where run() ends', () => {
    const a = focusSim(250);
    const b = focusSim(250);
    a.sim.run();
    let clock = 0;
    const now = () => (clock += 1); // every look at the clock costs 1 ms
    let calls = 0;
    while (!b.sim.settled && calls < 1000) {
      const before = b.sim.ticks;
      b.sim.runFor(6, now);
      expect(b.sim.ticks - before).toBeLessThanOrEqual(6); // 6 ms budget at 1 ms a look: a handful of ticks, never the whole settle
      calls++;
    }
    expect(b.sim.settled).toBe(true);
    expect(calls).toBeGreaterThan(20);
    expect(sha(b.sim)).toBe(sha(a.sim));
  });
});
