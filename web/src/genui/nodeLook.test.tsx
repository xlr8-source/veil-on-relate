import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { parseUiPayload, type ChainCard, type EdgeChip, type MiniGraph, type NodeChip, type Table } from '../contracts/ui';
import { Glyph, GLYPH_BOX, GLYPH_R } from '../graph/KindGlyph';
import { KIND_LOOK, kindFromLabel, NODE_KINDS, nodeKinds, type NodeKind } from '../graph/kinds';
import { RING_MODE } from '../graph/visuals';
import { exampleFiles } from '../testing/contracts';
import { NodeDot } from './card';
import { ChainCardView } from './chainCard';
import { MiniGraphView } from './miniGraph';
import { TableView } from './table';

// Ask #616: the nodes in the AI pane look like the graph's, from one source. The shapes and colours come from graph/kinds.ts (KIND_LOOK) and the
// legend's glyph (graph/KindGlyph.tsx); these tests derive what each card must draw from KIND_LOOK, so Person (a solid disc) and Company (a thin
// ring) cannot swap back the way the old dots had them (Person ring, entity dashed, company dot).

/** The circles a kind is drawn with (the node program's RING_MODE: 0 a solid disc, 1 a ring, 2 a ring with a centre dot). */
const shapeOf = (ring: number): string[] => (ring === 0 ? ['gc-glyph-disc'] : ring === 1 ? ['gc-glyph-ring'] : ['gc-glyph-ring', 'gc-glyph-dot']);
const circles = (svg: string): string[] => [...svg.matchAll(/<circle[^>]*class="([\w-]+)"/g)].map((m) => m[1]!);
const colour = (s: string): string | undefined => /--gc-kind: ?(var\(--[\w-]+\))/.exec(s)?.[1];

const chip = (id: string, label: NodeChip['label'], text: string): NodeChip => ({ id, label, text, sub: null, badge: null });
const edge = (id: string, src: string, dst: string, lo: number, hi: number, type: EdgeChip['type'] = 'CONTROLS'): EdgeChip => ({ id, type, src, dst, lo, hi, text: `${lo / 100} to ${hi / 100} percent` });
// Jane (person) -> Alder Ltd (holds 75 to 100 percent of Birch Ltd: a Holding) -> Birch Ltd (holds nothing: a Company); Quay Fund is an Entity that
// holds nothing here (a Company, never a dashed ring); Cole is an officer of Birch (an officer link is no share link).
const jane = chip('p:P1', 'Person', 'Jane D.'), alder = chip('c:ZZ01', 'Company', 'Alder Ltd'), birch = chip('c:ZZ02', 'Company', 'Birch Ltd');
const quay = chip('e:E1', 'Entity', 'Quay Fund'), cole = chip('p:P2', 'Person', 'Cole R.');
const links = [edge('r:1', jane.id, alder.id, 7501, 10000), edge('r:2', alder.id, birch.id, 5001, 7500), edge('o:1', cole.id, birch.id, 0, 0, 'OFFICER_OF')];

const mini = { key: 'k', title: 'Owners', refs: { nodes: [], edges: [] }, truncated: false, kind: 'mini_graph', layout: 'tree', nodes: [jane, alder, birch, quay, cole], edges: links, focus: birch.id, groups: null } as unknown as MiniGraph;
const chain = {
  key: 'k', title: 'Chain', refs: { nodes: [], edges: [] }, truncated: false, kind: 'chain_card', variant: 'owners', reason: null, layers: 2, effective: null,
  hops: [{ node: birch, edge: null }, { node: alder, edge: links[1]! }, { node: jane, edge: links[0]! }],
} as unknown as ChainCard;

describe('the fixture covers all three kinds, worked out the way the graph works them out', () => {
  it('Jane is a person, Alder a holding, Birch a company, an entity that holds nothing is a company', () => {
    const kinds = nodeKinds(mini);
    expect([kinds.get(jane.id), kinds.get(alder.id), kinds.get(birch.id), kinds.get(quay.id)]).toEqual(['person', 'holding', 'company', 'company']);
    expect(new Set(kinds.values())).toEqual(new Set(NODE_KINDS));
  });
});

describe('NodeDot is the legend glyph of its kind', () => {
  it.each(NODE_KINDS)('%s: the shape KIND_LOOK and the node program give it, in the colour token the graph reads', (kind) => {
    expect(RING_MODE[kind]).toBe(KIND_LOOK[kind].ring);
    const html = renderToString(<NodeDot kind={kind} />);
    expect(circles(html)).toEqual(shapeOf(KIND_LOOK[kind].ring));
    expect(colour(html)).toBe(`var(${KIND_LOOK[kind].token})`);
    expect(html).toContain('aria-hidden="true"');
    // one source: the circles are the legend's own markup, not a second copy
    const legend = renderToString(<Glyph kind={kind} />);
    const inner = (s: string) => /<svg[^>]*>([\s\S]*)<\/svg>/.exec(s)?.[1];
    expect(inner(html)).toBe(inner(legend));
  });

  it('Person is the solid disc and Company the ring, as in the graph (never the other way round)', () => {
    expect(circles(renderToString(<NodeDot kind="person" />))).toEqual(['gc-glyph-disc']);
    expect(circles(renderToString(<NodeDot kind="company" />))).toEqual(['gc-glyph-ring']);
    expect(circles(renderToString(<NodeDot kind="holding" />))).toEqual(['gc-glyph-ring', 'gc-glyph-dot']);
  });

  it('no dot is dashed, filled by a class of its own or sized by its own stroke: the markup has only the legend circles', () => {
    for (const kind of NODE_KINDS) expect(renderToString(<NodeDot kind={kind} />)).not.toMatch(/dash|stroke-width|<rect|<path/);
  });
});

/** The dots in the markup of a card, in order, as the kind each one looks like (the colour token must agree with the shape). */
function dotKinds(html: string, open: RegExp): NodeKind[] {
  return [...html.matchAll(open)].map((m) => {
    const kind = NODE_KINDS.find((k) => circles(m[1]!).join() === shapeOf(KIND_LOOK[k].ring).join());
    expect(kind, `a legend shape in ${m[1]}`).toBeDefined();
    expect(colour(m[0]), kind).toBe(`var(${KIND_LOOK[kind!].token})`);
    return kind!;
  });
}

describe('the chain card, the table and the mini graph draw every node by its kind', () => {
  it('chain card: each hop is the kind the graph gives it (a company holding shares in the next hop is a Holding)', () => {
    const kinds = nodeKinds({ nodes: chain.hops.map((h) => h.node), edges: links.slice(0, 2) });
    const html = renderToString(<ChainCardView c={chain} index={0} />);
    expect(dotKinds(html, /<svg class="gc-glyph gu-dot"[^>]*>([\s\S]*?)<\/svg>/g)).toEqual(chain.hops.map((h) => kinds.get(h.node.id)));
    expect(html).not.toMatch(/gu-dot-(person|company|entity)|is-lit/);
  });

  it('table: a person is a disc, a company or entity a ring (a table knows no links, so no Holding)', () => {
    const t = parseUiPayload(exampleFiles('ui').find((f) => f.name === 'table.json')!.data).components.find((c): c is Table => c.kind === 'table' && c.variant === 'list')!;
    const row = t.rows[0]!;
    const key = Object.keys(row.cells).find((k) => typeof row.cells[k] === 'object')!;
    const labels: NodeChip['label'][] = ['Person', 'Company', 'Entity'];
    const rows = labels.map((label, i) => ({ ...row, key: `row${i}`, cells: { ...row.cells, [key]: { ...(row.cells[key] as NodeChip), label } } }));
    const html = renderToString(<TableView c={{ ...t, rows }} index={0} />);
    expect(dotKinds(html, /<svg class="gc-glyph gu-dot"[^>]*>([\s\S]*?)<\/svg>/g)).toEqual(labels.map(kindFromLabel));
    expect(dotKinds(html, /<svg class="gc-glyph gu-dot"[^>]*>([\s\S]*?)<\/svg>/g)).toEqual(['person', 'company', 'company']);
  });

  it('mini graph: each node is the kind the graph gives it, drawn with the same circles and the kind colour', () => {
    const kinds = nodeKinds(mini);
    const html = renderToString(<MiniGraphView c={mini} index={0} />);
    const heads = [...html.matchAll(/<g class="gu-mnode(?: [^"]*)?"[^>]*data-node="([^"]+)"[^>]*>/g)];
    expect(heads.map((m) => m[1])).toEqual(mini.nodes.map((n) => n.id));
    heads.forEach((m, i) => {
      const body = html.slice(m.index! + m[0].length, heads[i + 1]?.index ?? html.indexOf('</svg>'));
      const kind = kinds.get(m[1]!)!;
      expect(circles(body.replace(/<circle class="gu-mnode-(halo|ring|hit)"[^>]*>/g, '')), m[1]).toEqual(shapeOf(KIND_LOOK[kind].ring));
      expect(colour(m[0]), m[1]).toBe(`var(${KIND_LOOK[kind].token})`);
    });
    expect(html).not.toMatch(/gu-mnode-(person|company|entity)\b|dasharray="3/);
  });

  it('mini graph: the mark sits centred on its node and the rings and hit area are sized from the glyph\'s own box and radius (graph/KindGlyph.tsx), not a second copy of 12 and 5', () => {
    const glyph = renderToString(<Glyph kind="person" />);
    expect(glyph).toContain(`viewBox="0 0 ${GLYPH_BOX} ${GLYPH_BOX}"`);
    expect(glyph).toContain(`cx="${GLYPH_BOX / 2}" cy="${GLYPH_BOX / 2}" r="${GLYPH_R}"`); // the disc is the glyph's outer circle
    const html = renderToString(<MiniGraphView c={mini} index={0} />);
    expect(html).toContain(`transform="translate(-${GLYPH_BOX / 2} -${GLYPH_BOX / 2})"`);
    expect(html).toContain(`class="gu-mnode-hit" r="${GLYPH_R + 4}"`);
    expect(html).toContain(`class="gu-mnode-ring" r="${GLYPH_R + 8}"`);
  });
});
