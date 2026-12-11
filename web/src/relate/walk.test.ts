import { describe, expect, it } from 'vitest';
import goldenJson from '../../../contracts/golden/templates/demo.json';
import hardJson from '../../../contracts/golden/templates/hard.json';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { indexGraph } from '../graph/logic';
import { chip, edge } from '../graph/testing/builders';
import { MAX_CHAINS, MAX_LOOPS, entityCountry, groupWalk, loopsWalk, outsideUk, outsideWalk, ownersWalk, pathWalk, walkTemplate, type ChainItem } from './walk';

interface Case { id: string; template: string; args: Record<string, string | number>; rows: string[]; nodes: string[]; edges: string[] }
const golden = goldenJson as unknown as { cases: Case[] };
const data = graph as unknown as GraphData;
const index = indexGraph(data);
const hard = hardJson as unknown as { graph: GraphData; cases: (Case & { chains?: string[][] })[] };
const hardIndex = indexGraph(hard.graph);

describe('walk equals the golden file that the Relate pytest also proves', () => {
  for (const c of golden.cases) {
    it(`${c.id}: rows, nodes and edges`, () => {
      const f = walkTemplate(index, c.template, c.args);
      expect(f.rows).toEqual(c.rows);
      expect(f.nodes).toEqual(c.nodes);
      expect(f.edges).toEqual(c.edges);
    });
  }
});

describe('walk equals the hard golden file too: diamond, tie, figure of eight, trail, person and entity links, bounds', () => {
  for (const c of hard.cases) {
    it(`${c.id}: rows, nodes and edges, and the chains Relate returns`, () => {
      const f = walkTemplate(hardIndex, c.template, c.args);
      expect(f.rows).toEqual(c.rows);
      expect(f.nodes).toEqual(c.nodes);
      expect(f.edges).toEqual(c.edges);
      expect(f.truncated).toBe(false);
      const items = f.items as ChainItem[];
      if (c.template === 'loops') {
        expect(items.map((i) => i.edges).sort()).toEqual(c.chains);  // every loop, each once
      } else if (c.chains) {
        // the page keeps one chain per owner, and it is one of the chains Relate returns for that owner
        const key = (e: string[]) => e.join(',');
        for (const i of items) expect(c.chains.map(key)).toContain(key(i.edges));
        expect(new Set(items.map((i) => i.top)).size).toBe(items.length);
      }
    });
  }
});

describe('the page and the shown query pick the same path on a tie: the lowest edge ids, read from the first company', () => {
  it('the diamond: a to b is a, p, b (r:H01 r:H02), not a, c, b (r:H03 r:H04), either way round', () => {
    expect(pathWalk(hardIndex, 'c:HA', 'c:HB', 8).items[0]!.edges).toEqual(['r:H01', 'r:H02']);
    expect(pathWalk(hardIndex, 'c:HB', 'c:HA', 8).items[0]!.edges).toEqual(['r:H02', 'r:H01']);
  });
  it('two edges join the same pair: the lower id', () => {
    expect(pathWalk(hardIndex, 'c:HN1', 'c:HN2', 8).items[0]!.edges).toEqual(['r:H31']);
  });
  it('a lower first edge wins even when a later edge is higher: the whole list is compared from the start', () => {
    // a-b by r:5 then b-d by r:9, or a-c by r:6 then c-d by r:1: the first list reads lower
    const i = indexGraph({ nodes: ['c:A', 'c:B', 'c:C', 'c:D'].map((n) => chip(n)), edges: [edge('r:5', 'c:A', 'c:B'), edge('r:9', 'c:B', 'c:D'), edge('r:6', 'c:A', 'c:C'), edge('r:1', 'c:C', 'c:D')] });
    expect(pathWalk(i, 'c:A', 'c:D', 8).items[0]!.edges).toEqual(['r:5', 'r:9']);
  });
  it('ids are compared as text, like the query does: r:10 reads lower than r:9', () => {
    const i = indexGraph({ nodes: ['c:A', 'c:B', 'c:C', 'c:D'].map((n) => chip(n)), edges: [edge('r:9', 'c:A', 'c:B'), edge('r:2', 'c:B', 'c:D'), edge('r:10', 'c:A', 'c:C'), edge('r:3', 'c:C', 'c:D')] });
    expect(pathWalk(i, 'c:A', 'c:D', 8).items[0]!.edges).toEqual(['r:10', 'r:3']);
  });
});

describe('a cap that is hit says so: truncated is true, and only then', () => {
  const ladder = (width: number, layers: number) => {
    const nodes = ['c:T'];
    const edges: [string, string, string][] = [];
    let below = ['c:T'];
    for (let k = 1; k <= layers; k++) {
      const row = Array.from({ length: width }, (_, j) => `c:L${k}x${j}`);
      nodes.push(...row);
      for (const o of row) for (const b of below) edges.push([`r:${o}>${b}`, o, b]);
      below = row;
    }
    return indexGraph({ nodes: nodes.map((n) => chip(n)), edges: edges.map(([id, s, d]) => edge(id, s, d, 5001, 7499)) });
  };
  const spokes = (n: number) => indexGraph({
    nodes: ['c:A', ...Array.from({ length: n }, (_, k) => `c:B${k}`)].map((x) => chip(x)),
    edges: Array.from({ length: n }, (_, k) => k).flatMap((k) => [edge(`r:a${k}`, 'c:A', `c:B${k}`, 5001, 7499), edge(`r:b${k}`, `c:B${k}`, 'c:A', 5001, 7499)]),
  });

  it('loops: 200 loops is the whole answer, a 201st makes it truncated and keeps 200', () => {
    expect(MAX_LOOPS).toBe(200);
    const exact = loopsWalk(spokes(MAX_LOOPS), 'c:A');
    expect(exact.items).toHaveLength(MAX_LOOPS);
    expect(exact.truncated).toBe(false);
    const over = loopsWalk(spokes(MAX_LOOPS + 1), 'c:A');
    expect(over.items).toHaveLength(MAX_LOOPS);
    expect(over.truncated).toBe(true);
  });

  it('owners and outside: more than 20000 chains is truncated; fewer is not', () => {
    expect(MAX_CHAINS).toBe(20000);
    expect(ownersWalk(ladder(3, 8), 'c:T', 8).truncated).toBe(false);  // 3^8 = 6561 chains
    const wide = ladder(4, 8);                                         // 4^8 = 65536 chains
    expect(ownersWalk(wide, 'c:T', 8).truncated).toBe(true);
    expect(outsideWalk(wide, 'c:T').truncated).toBe(true);
    expect(walkTemplate(wide, 'owners', { company: 'c:T', n: 8 }).truncated).toBe(true);
  });

  it('path and group are never marked truncated by these caps', () => {
    expect(pathWalk(index, 'c:ZZ000501', 'c:ZZ000503', 8).truncated).toBe(false);
    expect(groupWalk(index, 'c:ZZ000501', 200).truncated).toBe(false);
  });
});

describe('walk on invented graphs', () => {
  const g = (nodes: string[], edges: [string, string, string][]) =>
    indexGraph({ nodes: nodes.map((n) => chip(n)), edges: edges.map(([id, s, d]) => edge(id, s, d, 5001, 7499)) });

  it('owners: a depth limit cuts the top where it stands, and a loop above never repeats a node', () => {
    const i = g(['c:A', 'c:B', 'c:C', 'p:P'], [['r:1', 'c:B', 'c:A'], ['r:2', 'c:C', 'c:B'], ['r:3', 'p:P', 'c:C'], ['r:4', 'c:A', 'c:C']]);
    expect(ownersWalk(i, 'c:A', 1).rows).toEqual(['c:B']);
    expect(ownersWalk(i, 'c:A', 2).rows).toEqual(['c:C']);
    const f = ownersWalk(i, 'c:A', 8);
    expect(f.rows).toEqual(['p:P']);
    for (const it of f.items) expect(new Set(it.nodes).size).toBe(it.nodes.length);
  });

  it('loops: a figure of eight is not a loop through one company, and each loop is listed once', () => {
    const i = g(['c:A', 'c:B', 'c:C', 'c:D'], [['r:1', 'c:A', 'c:B'], ['r:2', 'c:B', 'c:A'], ['r:3', 'c:A', 'c:C'], ['r:4', 'c:C', 'c:D'], ['r:5', 'c:D', 'c:A']]);
    const f = loopsWalk(i, 'c:A');
    expect(f.items.map((x) => x.nodes)).toEqual([['c:A', 'c:B', 'c:A'], ['c:A', 'c:C', 'c:D', 'c:A']]);
    expect(f.rows).toEqual(['c:B', 'c:C', 'c:D']);
    const eight = g(['c:A', 'c:B', 'c:C'], [['r:1', 'c:A', 'c:B'], ['r:2', 'c:B', 'c:A'], ['r:3', 'c:B', 'c:C'], ['r:4', 'c:C', 'c:B']]);
    expect(loopsWalk(eight, 'c:A').items.map((x) => x.nodes)).toEqual([['c:A', 'c:B', 'c:A']]);
  });

  it('path: the fewest hops, either direction of ownership, none beyond the depth limit', () => {
    const i = g(['c:A', 'c:B', 'c:C', 'c:D', 'c:E'], [['r:1', 'c:A', 'c:B'], ['r:2', 'c:C', 'c:B'], ['r:3', 'c:C', 'c:D'], ['r:4', 'c:A', 'c:D']]);
    expect(pathWalk(i, 'c:A', 'c:D', 8).rows).toEqual(['c:A', 'c:D']);
    expect(pathWalk(i, 'c:B', 'c:D', 8).rows).toEqual(['c:B', 'c:A', 'c:D']);
    expect(pathWalk(i, 'c:B', 'c:D', 1).rows).toEqual([]);
    expect(pathWalk(i, 'c:A', 'c:E', 8).rows).toEqual([]);
  });

  it('group: nearest first, only companies link a group, never through a person or an owner entity, capped by limit', () => {
    const i = g(['c:A', 'c:B', 'c:C', 'c:D', 'p:P', 'e:E'], [['r:1', 'c:A', 'c:B'], ['r:2', 'c:B', 'c:C'], ['r:3', 'p:P', 'c:C'], ['r:4', 'p:P', 'c:D'], ['r:5', 'e:E', 'c:A'], ['r:6', 'e:E', 'c:D']]);
    const f = groupWalk(i, 'c:A', 200);
    expect(f.items.map((x) => [x.id, x.hops])).toEqual([['c:B', 1], ['c:C', 2]]);
    expect(groupWalk(i, 'c:A', 1).items.map((x) => x.id)).toEqual(['c:B']);
    expect(groupWalk(i, 'c:A', 1).rows).toEqual(['c:B']);
  });

  it('outside: an entity whose stated country is not a UK nation; an unstated country is not claimed', () => {
    const nodes = [chip('c:A'), { ...chip('e:J'), sub: 'Entity, Jersey' }, { ...chip('e:U'), sub: 'Entity, United Kingdom' }, { ...chip('e:N'), sub: null }, { ...chip('e:F'), sub: 'Entity, France' }];
    const i = indexGraph({ nodes, edges: [edge('r:1', 'e:J', 'c:A'), edge('r:2', 'e:U', 'c:A'), edge('r:3', 'e:N', 'c:A'), edge('r:4', 'e:F', 'c:A')] });
    expect(outsideWalk(i, 'c:A').rows).toEqual(['e:F', 'e:J']);
    expect(entityCountry(nodes[1]!)).toBe('Jersey');
    expect(entityCountry(nodes[3]!)).toBeNull();
    expect(outsideUk(nodes[2]!)).toBe(false);
    expect(outsideUk(nodes[3]!)).toBe(false);
    expect(outsideUk(nodes[1]!)).toBe(true);
  });

  it('an id that is not in the graph gives an empty answer, never an error', () => {
    expect(ownersWalk(index, 'c:NOPE', 8).rows).toEqual([]);
    expect(loopsWalk(index, 'c:NOPE').rows).toEqual([]);
    expect(groupWalk(index, 'c:NOPE', 200).rows).toEqual([]);
    expect(pathWalk(index, 'c:NOPE', 'c:ZZ000501', 8).rows).toEqual([]);
  });
});

describe('outside: every entity outside the UK with a simple control path of up to 8 links into the company, held or not (job 8, D-42)', () => {
  const abroad = (id: string, country: string) => ({ ...chip(id), sub: `Entity, ${country}` });
  const world = (nodes: NodeChip[], edges: EdgeChip[]) => indexGraph({ nodes, edges });
  const chainsOf = (f: ReturnType<typeof outsideWalk>) => f.items.map((x) => [x.top, x.nodes, x.edges]);

  it('an entity held by another entity, both outside the UK: one row each, each with its own chain', () => {
    const i = world([chip('c:A'), abroad('e:J1', 'Jersey'), abroad('e:J2', 'Cayman Islands')], [edge('r:1', 'e:J1', 'c:A', 6000, 6000), edge('r:2', 'e:J2', 'e:J1', 6000, 6000)]);
    const f = outsideWalk(i, 'c:A');
    expect(f.rows).toEqual(['e:J1', 'e:J2']);
    expect(chainsOf(f)).toEqual([['e:J1', ['e:J1', 'c:A'], ['r:1']], ['e:J2', ['e:J2', 'e:J1', 'c:A'], ['r:2', 'r:1']]]);
    expect(f.items.map((x) => x.layers)).toEqual([1, 2]);
    expect(f.items.map((x) => x.eff)).toEqual([[6000, 6000], [6000, 6000]]);
    expect(f.nodes).toEqual(['c:A', 'e:J1', 'e:J2']);
    expect(f.edges).toEqual(['r:1', 'r:2']);
    expect(f.truncated).toBe(false);
  });

  it('an outside entity held by a UK entity or by a person is still named; the holder is not, unless it is outside the UK itself', () => {
    const i = world(
      [chip('c:A'), abroad('e:F', 'France'), abroad('e:U', 'United Kingdom'), chip('p:P'), abroad('e:G', 'Guernsey')],
      [edge('r:1', 'e:F', 'c:A', 6000, 6000), edge('r:2', 'e:U', 'e:F', 6000, 6000), edge('r:3', 'p:P', 'e:F', 6000, 6000), edge('r:4', 'e:G', 'c:A', 6000, 6000)],
    );
    const f = outsideWalk(i, 'c:A');
    expect(f.rows).toEqual(['e:F', 'e:G']);
    expect(chainsOf(f)).toEqual([['e:F', ['e:F', 'c:A'], ['r:1']], ['e:G', ['e:G', 'c:A'], ['r:4']]]);
    expect(f.nodes).toEqual(['c:A', 'e:F', 'e:G']);
    expect(f.edges).toEqual(['r:1', 'r:4']);
  });

  it('an outside entity above a UK entity: the chain runs through the UK entity, which is not a row', () => {
    const i = world([chip('c:A'), abroad('e:U', 'Scotland'), abroad('e:F', 'France')], [edge('r:1', 'e:U', 'c:A', 6000, 6000), edge('r:2', 'e:F', 'e:U', 6000, 6000)]);
    const f = outsideWalk(i, 'c:A');
    expect(f.rows).toEqual(['e:F']);
    expect(chainsOf(f)).toEqual([['e:F', ['e:F', 'e:U', 'c:A'], ['r:2', 'r:1']]]);
  });

  it('a cycle: no node repeats on a chain, and both entities of the cycle are named', () => {
    // e:J1 and e:J2 hold each other, e:J1 holds c:A, and c:A holds e:J2 back
    const i = world([chip('c:A'), abroad('e:J1', 'Jersey'), abroad('e:J2', 'Jersey')], [edge('r:1', 'e:J1', 'c:A', 6000, 6000), edge('r:2', 'e:J2', 'e:J1', 6000, 6000), edge('r:3', 'e:J1', 'e:J2', 6000, 6000), edge('r:4', 'c:A', 'e:J2', 6000, 6000)]);
    const f = outsideWalk(i, 'c:A');
    expect(f.rows).toEqual(['e:J1', 'e:J2']);
    expect(chainsOf(f)).toEqual([['e:J1', ['e:J1', 'c:A'], ['r:1']], ['e:J2', ['e:J2', 'e:J1', 'c:A'], ['r:2', 'r:1']]]);
    for (const x of f.items) expect(new Set(x.nodes).size).toBe(x.nodes.length);
  });

  it('the strongest chain wins for a held entity: the largest weakest link, then the fewest layers, then the lowest edge ids', () => {
    // e:J2 reaches c:A directly on a weak link (r:5, 5001) or through e:J1 on two strong ones (r:2 and r:1, 7000): the longer way is stronger
    const strong = world([chip('c:A'), abroad('e:J1', 'Jersey'), abroad('e:J2', 'Jersey')], [edge('r:1', 'e:J1', 'c:A', 7000, 7000), edge('r:2', 'e:J2', 'e:J1', 7000, 7000), edge('r:5', 'e:J2', 'c:A', 5001, 5001)]);
    expect(outsideWalk(strong, 'c:A').items.find((x) => x.top === 'e:J2')!.edges).toEqual(['r:2', 'r:1']);
    // equally strong: the direct link has fewer layers
    const tie = world([chip('c:A'), abroad('e:J1', 'Jersey'), abroad('e:J2', 'Jersey')], [edge('r:1', 'e:J1', 'c:A', 7000, 7000), edge('r:2', 'e:J2', 'e:J1', 7000, 7000), edge('r:5', 'e:J2', 'c:A', 7000, 7000)]);
    expect(outsideWalk(tie, 'c:A').items.find((x) => x.top === 'e:J2')!.edges).toEqual(['r:5']);
    // same weakest link and layers: the lower edge ids, as text
    const ids = world([chip('c:A'), abroad('e:J1', 'Jersey'), abroad('e:J2', 'Jersey'), abroad('e:J3', 'Jersey')], [edge('r:1', 'e:J1', 'c:A', 7000, 7000), edge('r:2', 'e:J2', 'e:J1', 7000, 7000), edge('r:3', 'e:J3', 'c:A', 7000, 7000), edge('r:4', 'e:J2', 'e:J3', 7000, 7000)]);
    expect(outsideWalk(ids, 'c:A').items.find((x) => x.top === 'e:J2')!.edges).toEqual(['r:2', 'r:1']);
  });

  it('up to 8 links: a ninth is out, and a smaller depth cuts where it stands', () => {
    const names = Array.from({ length: 9 }, (_, k) => `e:K${k + 1}`);
    const i = world([chip('c:A'), ...names.map((n) => abroad(n, 'Jersey'))], names.map((n, k) => edge(`r:${k + 1}`, n, k === 0 ? 'c:A' : names[k - 1]!, 6000, 6000)));
    expect(outsideWalk(i, 'c:A').rows).toEqual(names.slice(0, 8));
    expect(outsideWalk(i, 'c:A', 2).rows).toEqual(['e:K1', 'e:K2']);
  });

  it('a company asked about that is not in the graph, or that nothing outside holds, gives an empty answer', () => {
    const i = world([chip('c:A'), abroad('e:U', 'England')], [edge('r:1', 'e:U', 'c:A', 6000, 6000)]);
    expect(outsideWalk(i, 'c:A')).toEqual({ items: [], rows: [], nodes: [], edges: [], truncated: false });
    expect(outsideWalk(i, 'c:NOPE').rows).toEqual([]);
  });
});
