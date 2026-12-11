// FX0c (Orbit FX0 rule 1, 19 Nov): where Focus starts when nothing was asked. A company, computed from the data: the company whose Owners
// answer has rows and holds the deepest chain (ties: the most layers over all its rows, then the name, then the id). Never a person and
// never the best-connected node (on the demo world that is an invented person with 120 holdings, a starburst with no chain in it).
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { createPageEngine } from '../relate/pageEngine';
import { templateById } from '../relate/templates';
import { ownersWalk } from '../relate/walk';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import { defaultFocus, selectView } from './sizes';
import type { RenderModel, Renderer } from './types';
import { createGraphView } from './view';

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const OWNERS = templateById('owners')!;
const LAYERS = OWNERS.fields.find((f) => f.type === 'int')!.default!;

const co = (id: string, text: string): NodeChip => ({ id, label: 'Company', text, sub: id.slice(2), badge: null });
const person = (id: string, text: string): NodeChip => ({ id, label: 'Person', text, sub: null, badge: null });
let r = 0;
const controls = (src: string, dst: string): EdgeChip => ({ id: `r:${String(r++).padStart(4, '0')}`, type: 'CONTROLS', src, dst, lo: 7500, hi: 10000, text: '75 percent or more' });
const officer = (src: string, dst: string): EdgeChip => ({ id: `o:${String(r++).padStart(4, '0')}`, type: 'OFFICER_OF', src, dst, lo: null, hi: null, text: null });
const graphOf = (nodes: NodeChip[], edges: EdgeChip[]): GraphData => ({ nodes, edges, layout: {} });
const focusOf = (g: GraphData) => defaultFocus(indexGraph(g), g);

/** The best-connected node (the old rule): the highest degree, ties by id. */
function busiest(g: GraphData): NodeChip {
  const deg = new Map<string, number>();
  for (const e of g.edges) for (const id of [e.src, e.dst]) deg.set(id, (deg.get(id) ?? 0) + 1);
  return [...g.nodes].sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0) || (a.id < b.id ? -1 : 1))[0]!;
}

describe('Focus starts on the company with the deepest Owners chain that answers', () => {
  it('on the demo world: a company, its Owners answer (the page engine, the template default) has rows, and no company has a deeper chain', async () => {
    const ix = indexGraph(demo);
    const f = defaultFocus(ix, demo)!;
    expect(ix.nodes.get(f)!.label).toBe('Company');
    // the answer a judge gets for it in Without AI: the owners table, with rows
    const res = await createPageEngine(demo).run('owners', { company: f, n: LAYERS });
    const card = res.ui.components[0]!;
    expect(card.kind).toBe('table');
    const rows = card.kind === 'table' ? card.rows : [];
    expect(rows.length).toBeGreaterThan(0);
    const deepest = Math.max(...rows.map((row) => Number(row.cells['layers'])));
    // the rule, worked out on its own over every company of the world (the walker the page engine draws its rows from)
    let best = 0;
    for (const n of demo.nodes) if (n.label === 'Company') for (const c of ownersWalk(ix, n.id, LAYERS).items) best = Math.max(best, c.layers);
    expect(deepest).toBe(best);
    expect(best).toBeGreaterThan(1);
    // for the record (the report and the stills): 7 layers, Eddy Park Health Ltd, first by name of the five companies 7 layers deep
    expect(best).toBe(7);
    expect(ix.nodes.get(f)!.text).toBe('Eddy Park Health Ltd');
  });

  it('on the demo world the best-connected node is an invented person with 120 links, and Focus no longer starts there', () => {
    const hub = busiest(demo);
    expect(hub.label).toBe('Person');
    expect(hub.text).toBe('Zorvex Q.');
    expect(focusOf(demo)).not.toBe(hub.id);
  });

  it('a planted high-degree person never wins, nor a busy company whose owners are one layer up', () => {
    const nodes = [person('p:TOP', 'Top P.'), co('c:A', 'Chain A Ltd'), co('c:B', 'Chain B Ltd'), co('c:C', 'Chain C Ltd'), person('p:HUB', 'Hub Q.'), co('c:BUSY', 'Busy Ltd')];
    const edges = [controls('p:TOP', 'c:A'), controls('c:A', 'c:B'), controls('c:B', 'c:C')];
    for (let i = 0; i < 50; i++) {
      nodes.push(co(`c:H${i}`, `Held ${i} Ltd`));
      edges.push(controls('p:HUB', `c:H${i}`));
    }
    for (let i = 0; i < 12; i++) {
      nodes.push(person(`p:O${i}`, `Owner ${i} P.`));
      edges.push(controls(`p:O${i}`, 'c:BUSY'));
    }
    const g = graphOf(nodes, edges);
    expect(busiest(g).id).toBe('p:HUB');
    expect(focusOf(g)).toBe('c:C');
  });

  it('ties: the same depth goes to the answer with the most layers over all its rows, then to the first name', () => {
    // Beta has two owners two layers up (4 layers in all), Alpha one (2): Beta, although Alpha comes first by name
    const nodes = [co('c:ALPHA', 'Alpha Ltd'), co('c:BETA', 'Beta Ltd'), co('c:M1', 'Mid One Ltd'), co('c:M2', 'Mid Two Ltd'), co('c:M3', 'Mid Three Ltd'), person('p:1', 'One P.'), person('p:2', 'Two P.'), person('p:3', 'Three P.')];
    const edges = [controls('p:1', 'c:M1'), controls('c:M1', 'c:ALPHA'), controls('p:2', 'c:M2'), controls('c:M2', 'c:BETA'), controls('p:3', 'c:M3'), controls('c:M3', 'c:BETA')];
    // three officers make Alpha the busier company, so the old rule (the most links) would have picked it
    for (const k of ['4', '5', '6']) { nodes.push(person(`p:${k}`, `Officer ${k} P.`)); edges.push(officer(`p:${k}`, 'c:ALPHA')); }
    expect(focusOf(graphOf(nodes, edges))).toBe('c:BETA');
    // the same depth and the same layers in all: the first by name (Alpha), whatever the ids say
    const even = [co('c:Z', 'Alpha Ltd'), co('c:Y', 'Beta Ltd'), co('c:X1', 'Mid One Ltd'), co('c:X2', 'Mid Two Ltd'), person('p:1', 'One P.'), person('p:2', 'Two P.')];
    const evenEdges = [controls('p:1', 'c:X1'), controls('c:X1', 'c:Z'), controls('p:2', 'c:X2'), controls('c:X2', 'c:Y')];
    expect(focusOf(graphOf(even, evenEdges))).toBe('c:Z');
  });

  it('a world where no Owners question answers still starts on a company: the best-connected one, never a busier person', () => {
    const nodes = [person('p:BUSY', 'Busy P.'), co('c:A', 'A Ltd'), co('c:B', 'B Ltd'), co('c:C', 'C Ltd')];
    const edges = [officer('p:BUSY', 'c:A'), officer('p:BUSY', 'c:B'), officer('p:BUSY', 'c:C'), officer('c:A', 'c:B')];
    expect(focusOf(graphOf(nodes, edges))).toBe('c:A');
  });

  it('is deterministic, and the same answer again comes from the index it was worked out on', () => {
    const ix = indexGraph(demo);
    expect(defaultFocus(ix, demo)).toBe(defaultFocus(ix, demo));
    expect(defaultFocus(indexGraph(demo), demo)).toBe(defaultFocus(ix, demo));
  });

  it('Explore\'s first view (no question, Focus): the renderer is told that company as the focus, first in the view, with its chain in it', async () => {
    const shows: RenderModel[] = [];
    const fake: Renderer = { show(m) { shows.push(m); }, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => true });
    view.mount({} as HTMLElement);
    await new Promise((res) => setTimeout(res, 0));
    view.setData(demo);
    const first = shows.at(-1)!;
    const ix = indexGraph(demo);
    const f = defaultFocus(ix, demo)!;
    expect(first.step).toBe('focus');
    expect(first.focus).toBe(f);
    expect(first.nodes[0]!.id).toBe(f);
    expect(first.nodes.every((n) => n.text !== 'Zorvex Q.')).toBe(true);
    expect(first.nodes.map((n) => n.id)).toEqual(selectView(demo, ix, 'focus', null).ids);
    // the chain the rule picked it for is drawn whole, its top owner included (7 layers is past the old 6-hop widening of Focus)
    const shown = new Set(first.nodes.map((n) => n.id));
    const chain = ownersWalk(ix, f, LAYERS).nodes;
    expect(chain.length).toBe(8);
    expect(chain.filter((id) => !shown.has(id))).toEqual([]);
    view.destroy();
  });
});
