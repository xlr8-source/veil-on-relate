// derive.ts foundOf on small made-up graphs (R2 W5b fix1, high review SHOULD-2). The demo world cannot reach these rules: every demo loop
// company has exactly one loop, and no demo company comes near 20,000 owner chains. So here the rows "Relate" returns are every chain its
// Cypher would return on the made-up graph, fed in a shuffled order, and foundOf must give what walk.ts gives on the same graph.
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { indexGraph, type GraphIndex } from '../graph/logic';
import { foundOf } from './derive';
import { MAX_CHAINS, walkTemplate } from './walk';

type N = GraphData['nodes'][number];
type E = GraphData['edges'][number];
const company = (id: string): N => ({ id, label: 'Company', text: `Made ${id}`, sub: id, badge: null } as N);
const person = (id: string): N => ({ id, label: 'Person', text: `P ${id}`, sub: null, badge: null } as N);
const link = (id: string, src: string, dst: string, lo = 7500, hi = 10000): E => ({ id, type: 'CONTROLS', src, dst, lo, hi, text: 'x' } as E);
const graphOf = (nodes: N[], edges: E[]): GraphIndex => indexGraph({ nodes, edges } as GraphData);

/** A fixed shuffle (no clock, no Math.random): the reverse, then odd places before even ones. */
const shuffled = <T>(xs: T[]): T[] => { const r = [...xs].reverse(); return [...r.filter((_, i) => i % 2 === 1), ...r.filter((_, i) => i % 2 === 0)]; };

/** Every owner chain into `id` within `n` layers, top first, as the owners Cypher returns them (an owner not already on the chain). */
function ownerRows(index: GraphIndex, id: string, n: number): { nodes: string[]; edges: string[] }[] {
  const out: { nodes: string[]; edges: string[] }[] = [];
  const go = (nodes: string[], edges: string[]): void => {
    const at = nodes[0]!;
    const ins = (index.inControls.get(at) ?? []).filter((e) => !nodes.includes(e.src));
    if (ins.length === 0 || edges.length >= n) { if (edges.length > 0) out.push({ nodes, edges }); return; }
    for (const e of ins) go([e.src, ...nodes], [e.id, ...edges]);
  };
  go([id], []);
  return out;
}

describe('foundOf on made-up graphs: the page\'s shaping of Relate\'s rows', () => {
  it('loops: three loops of mixed lengths, fed shuffled, come out in the page\'s order (fewest layers, then edge ids)', () => {
    // C -> X -> C (2), C -> Y -> Z -> C (3), C -> W -> C (2), C -> V -> U -> T -> C (4)
    const index = graphOf(
      ['c:C', 'c:X', 'c:Y', 'c:Z', 'c:W', 'c:V', 'c:U', 'c:T'].map(company),
      [
        link('r:01', 'c:C', 'c:X'), link('r:02', 'c:X', 'c:C'),
        link('r:03', 'c:C', 'c:Y'), link('r:04', 'c:Y', 'c:Z'), link('r:05', 'c:Z', 'c:C'),
        link('r:06', 'c:C', 'c:W'), link('r:07', 'c:W', 'c:C'),
        link('r:08', 'c:C', 'c:V'), link('r:09', 'c:V', 'c:U'), link('r:10', 'c:U', 'c:T'), link('r:11', 'c:T', 'c:C'),
      ],
    );
    const page = walkTemplate(index, 'loops', { company: 'c:C' });
    expect(page.items.map((i) => i.edges.length)).toEqual([2, 2, 3, 4]);
    const rows = shuffled(page.items.map((i) => ({ nodes: (i as { nodes: string[] }).nodes, edges: (i as { edges: string[] }).edges })));
    expect(rows.map((r) => r.edges.join())).not.toEqual(page.items.map((i) => (i as { edges: string[] }).edges.join())); // really shuffled
    expect(foundOf('loops', 'c:C', rows, index)).toEqual(page);
  });

  it('owners: more than 20,000 chains marks the answer truncated, as the page does; at or under it, not', () => {
    // a company held by 12 companies, each held by the same 12 in the layer above, four layers up to 12 people: 12^4 = 20,736 chains at n 4
    const K = 12;
    const layer = (l: number) => Array.from({ length: K }, (_, i) => `${l === 4 ? 'p' : 'c'}:L${l}N${String(i).padStart(2, '0')}`);
    const nodes: N[] = [company('c:ROOT'), ...[1, 2, 3].flatMap((l) => layer(l).map(company)), ...layer(4).map(person)];
    const edges: E[] = [];
    let k = 0;
    const id = () => `r:${String(k++).padStart(5, '0')}`;
    for (const s of layer(1)) edges.push(link(id(), s, 'c:ROOT', 2500, 5000));
    for (const l of [1, 2, 3]) for (const d of layer(l)) for (const s of layer(l + 1)) edges.push(link(id(), s, d, 2500, 5000));
    const index = graphOf(nodes, edges);
    for (const [n, over] of [[4, true], [3, false]] as const) {
      const rows = ownerRows(index, 'c:ROOT', n);
      expect(rows.length > MAX_CHAINS).toBe(over);
      const page = walkTemplate(index, 'owners', { company: 'c:ROOT', n });
      const tab = foundOf('owners', 'c:ROOT', shuffled(rows), index);
      expect(page.truncated, `page n ${n}`).toBe(over);
      expect(tab.truncated, `tab n ${n}`).toBe(over);
      expect(tab.rows).toEqual(page.rows);
      if (!over) expect(tab).toEqual(page); // under the cap the whole answer is the page's (over it, N3: the picks may differ)
    }
  });

  it('owners and outside: the strongest chain per owner, whatever order Relate returns them in', () => {
    // two ways from the entity E to C: a weak direct link (25 to 50) and a strong two-layer way (75 up); and a person with one weak link
    const nodes: N[] = [company('c:C'), company('c:M'), { id: 'e:E', label: 'Entity', text: 'Far Holdings', sub: 'Entity, Jersey', badge: null } as N, person('p:P')];
    const edges: E[] = [link('r:1', 'e:E', 'c:C', 2500, 5000), link('r:2', 'e:E', 'c:M'), link('r:3', 'c:M', 'c:C'), link('r:4', 'p:P', 'c:C', 2500, 5000)];
    const index = graphOf(nodes, edges);
    const rows = ownerRows(index, 'c:C', 8);
    for (const tid of ['owners', 'outside']) {
      const page = walkTemplate(index, tid, { company: 'c:C', n: 8 });
      expect(foundOf(tid, 'c:C', shuffled(rows), index), tid).toEqual(page);
      expect(foundOf(tid, 'c:C', rows, index), tid).toEqual(page);
    }
  });

  it('group: a member with two links to the company one step nearer takes the lowest edge id for its hover path', () => {
    const index = graphOf(
      ['c:A', 'c:B', 'c:D'].map(company),
      [link('r:9', 'c:A', 'c:B'), link('r:2', 'c:B', 'c:A', 2500, 5000), link('r:5', 'c:B', 'c:D')],
    );
    const page = walkTemplate(index, 'group', { company: 'c:A' });
    const rows = [{ id: 'c:B', hops: 1 }, { id: 'c:D', hops: 2 }];
    const tab = foundOf('group', 'c:A', rows, index, ['r:2', 'r:5', 'r:9']);
    expect(tab).toEqual(page);
    expect((tab.items[0] as { edges: string[] }).edges).toEqual(['r:2']);
  });
});
