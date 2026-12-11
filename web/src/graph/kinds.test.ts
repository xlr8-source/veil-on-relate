// Owner ruling A item 2 (ask #369): three node kinds, Holding worked out from the ownership links (truth, not the name), over the whole demo world.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { WEB, readJson } from '../testing/contracts';
import { KIND_LOOK, NODE_KINDS, isShareLink, kindFromLabel, nodeKinds } from './kinds';

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;

const node = (id: string, label: NodeChip['label'], text = id): NodeChip => ({ id, label, text, sub: null, badge: null });
const link = (id: string, src: string, dst: string, lo: number | null, text: string | null, type: EdgeChip['type'] = 'CONTROLS'): EdgeChip => ({ id, type, src, dst, lo, hi: lo === null ? null : 10000, text });

describe('node kinds from the ownership links', () => {
  it('a company or entity that holds shares in another company is a Holding; one that holds none is a Company; a person is a Person', () => {
    const data = {
      nodes: [node('c:A', 'Company'), node('c:B', 'Company'), node('e:X', 'Entity'), node('e:Y', 'Entity'), node('p:1', 'Person'), node('c:H', 'Company', 'Big Holdings Ltd')],
      edges: [
        link('r:1', 'c:A', 'c:B', 7500, '75 percent or more'),
        link('r:2', 'e:X', 'c:B', 2501, 'more than 25 up to 50 percent'),
        link('r:3', 'p:1', 'c:A', 5001, 'more than 50 and under 75 percent'),
      ],
    };
    const k = nodeKinds(data);
    expect(Object.fromEntries(k)).toEqual({ 'c:A': 'holding', 'c:B': 'company', 'e:X': 'holding', 'e:Y': 'company', 'p:1': 'person', 'c:H': 'company' });
  });

  it('the name decides nothing: "Holdings" in a name with no share link is a Company, a plain name with one is a Holding', () => {
    const data = { nodes: [node('c:1', 'Company', 'Acme Holdings Ltd'), node('c:2', 'Company', 'Plain Ltd'), node('c:3', 'Company')], edges: [link('r:1', 'c:2', 'c:3', 7500, '75 percent or more')] };
    expect(nodeKinds(data).get('c:1')).toBe('company');
    expect(nodeKinds(data).get('c:2')).toBe('holding');
  });

  it('a right with no share is not a holding: significant influence, another kind of control, the right to appoint directors alone; nor an officer link', () => {
    expect(isShareLink(link('r', 'a', 'b', 0, 'significant influence'))).toBe(false);
    expect(isShareLink(link('r', 'a', 'b', 0, 'another kind of control'))).toBe(false);
    expect(isShareLink(link('r', 'a', 'b', 5001, 'right to appoint directors'))).toBe(false);
    expect(isShareLink(link('r', 'a', 'b', null, null, 'OFFICER_OF'))).toBe(false);
    expect(isShareLink(link('r', 'a', 'b', 7500, '75 percent or more; right to appoint directors'))).toBe(true);
    expect(isShareLink(link('r', 'a', 'b', 2501, 'more than 25 percent'))).toBe(true);
    // a share held in itself, or in a node the data does not hold, makes no holding
    const data = { nodes: [node('c:1', 'Company'), node('c:2', 'Company')], edges: [link('r:1', 'c:1', 'c:1', 7500, '75 percent or more'), link('r:2', 'c:2', 'c:none', 7500, '75 percent or more')] };
    expect(nodeKinds(data).get('c:1')).toBe('company');
    expect(nodeKinds(data).get('c:2')).toBe('company');
  });

  it('a protected person is a Person, whatever the display name says', () => {
    const data = { nodes: [node('p:9', 'Person', 'Protected person'), node('c:1', 'Company')], edges: [link('r:1', 'p:9', 'c:1', 7500, '75 percent or more')] };
    expect(nodeKinds(data).get('p:9')).toBe('person');
    expect(kindFromLabel('Person')).toBe('person');
    expect(kindFromLabel('Entity')).toBe('company');
  });

  it('over the whole demo world: every node has one of the three kinds, the counts are pinned, and every Holding is proven by a share link', () => {
    const k = nodeKinds(demo);
    expect(k.size).toBe(demo.nodes.length);
    const count = (kind: string, label?: string) => demo.nodes.filter((n) => k.get(n.id) === kind && (label === undefined || n.label === label)).length;
    const counts = { person: count('person'), company: count('company'), holding: count('holding'), holdingCompany: count('holding', 'Company'), holdingEntity: count('holding', 'Entity'), companyEntity: count('company', 'Entity') };
    console.log(`demo world kinds (${demo.nodes.length} nodes, ${demo.edges.length} links): ${JSON.stringify(counts)}`);
    expect(counts).toEqual({ person: 243, company: 417, holding: 140, holdingCompany: 92, holdingEntity: 48, companyEntity: 21 });  // OWNER-998B: the 800-node cut (was 240, 416, 144, 96, 48, 22)
    // every person is a Person, and every Holding holds a share in another company or entity of the data
    const label = new Map(demo.nodes.map((n) => [n.id, n.label] as const));
    for (const n of demo.nodes) if (n.label === 'Person') expect(k.get(n.id), n.id).toBe('person');
    const proof = new Set(demo.edges.filter((e) => isShareLink(e) && e.src !== e.dst && label.get(e.src) !== 'Person' && label.has(e.dst) && label.get(e.dst) !== 'Person').map((e) => e.src));
    for (const [id, kind] of k) expect(kind === 'holding', id).toBe(proof.has(id));
    // 1 company or entity controls another only by a right (influence, no share filed; 53 in the full world before OWNER-998): it stays Company
    const anyControl = new Set(demo.edges.filter((e) => e.type === 'CONTROLS' && label.get(e.src) !== 'Person').map((e) => e.src));
    expect([...anyControl].filter((id) => k.get(id) === 'company').length).toBe(0);  // OWNER-998B: the 800-node cut holds none of them (53 in the full world, 1 in the first cut)
    // so the rule is checked on a pair built here: a company that controls another only by influence, with no share filed, stays a Company
    const pair = { ...demo, nodes: [...demo.nodes, { id: 'c:SYN-A', label: 'Company' as const, text: 'Syn A Ltd', sub: 'SYN-A', badge: null }, { id: 'c:SYN-B', label: 'Company' as const, text: 'Syn B Ltd', sub: 'SYN-B', badge: null }],
      edges: [...demo.edges, { id: 'r:SYN', type: 'CONTROLS' as const, src: 'c:SYN-A', dst: 'c:SYN-B', lo: 0, hi: 2500, text: 'significant influence' }] };
    expect(isShareLink(pair.edges.at(-1)!), 'influence is no share').toBe(false);
    expect(nodeKinds(pair).get('c:SYN-A')).toBe('company');
  });

  it('the look of each kind is one table: three kinds, three words, three colour tokens and three distinct fills', () => {
    expect(NODE_KINDS).toEqual(['person', 'company', 'holding']);
    expect(NODE_KINDS.map((x) => KIND_LOOK[x].word)).toEqual(['Person', 'Company', 'Holding']);
    expect(new Set(NODE_KINDS.map((x) => KIND_LOOK[x].token)).size).toBe(3);
    expect(NODE_KINDS.map((x) => KIND_LOOK[x].ring)).toEqual([0, 1, 2]);
  });
});
