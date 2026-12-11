import { describe, expect, it } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { ListRenderer, MAX_ROWS, hasWebGL2, listHtml, pageSplit, rowsFor } from './fallback';
import { computeState } from './graphState';
import { indexGraph } from './logic';
import { selectView } from './sizes';
import type { RendererFactory } from './types';
import { G } from './strings';
import { createGraphView } from './view';

const data = graph as unknown as GraphData;
const fakeEl = () => ({ innerHTML: '', ownerDocument: undefined }) as unknown as HTMLElement;

describe('no WebGL 2: the list view renders the same nodes', () => {
  it('hasWebGL2 is false without a document, with a document that throws, and with a context that is null', () => {
    expect(hasWebGL2(undefined)).toBe(false);
    expect(hasWebGL2({ createElement: () => { throw new Error('no'); } } as unknown as Document)).toBe(false);
    expect(hasWebGL2({ createElement: () => ({ getContext: () => null }) } as unknown as Document)).toBe(false);
    expect(hasWebGL2({ createElement: () => ({ getContext: (k: string) => (k === 'webgl2' ? {} : null) }) } as unknown as Document)).toBe(true);
  });

  it('with the probe saying no, mount shows the list: every node of the size step, as the graph would draw it', () => {
    const el = fakeEl();
    const view = createGraphView({ probe: () => false, initialSize: 'all' });
    view.mount(el);
    view.setData(data);
    expect(view.mode).toBe('list');
    for (const n of data.nodes) expect(el.innerHTML, n.id).toContain(`data-id="${n.id}"`);
    for (const n of data.nodes) expect(el.innerHTML).toContain(n.text);
    expect(view.counts().shown.nodes).toBe(data.nodes.length);
    expect(view.counts().loaded.edges).toBe(data.edges.length);
  });

  it('the Focus step lists exactly the nodes selectView gives for the graph', () => {
    const el = fakeEl();
    const view = createGraphView({ probe: () => false });
    view.mount(el);
    view.setData(data);
    const want = selectView(data, indexGraph(data), 'focus', null).ids;
    const got = [...el.innerHTML.matchAll(/<li data-id="([cep]:[A-Za-z0-9]+)"/g)].map((m) => m[1]).filter((id) => data.nodes.some((n) => n.id === id));
    expect(got.sort()).toEqual([...want].sort());
  });

  it('a sync still highlights: the nodes the answer names carry data-lit, no others', () => {
    const el = fakeEl();
    const view = createGraphView({ probe: () => false, initialSize: 'all' });
    view.mount(el);
    view.setData(data);
    view.apply({ highlight: { nodes: ['p:P501', 'c:ZZ000502'], edges: ['r:501'] }, glow: [], focus: null });
    const lit = [...el.innerHTML.matchAll(/data-id="([^"]+)" data-lit="true"/g)].map((m) => m[1]).sort();
    expect(lit).toEqual(['c:ZZ000502', 'p:P501', 'r:501']);
  });

  it('escapes every text (a name with markup stays text)', () => {
    const nodes = [{ id: 'c:X', label: 'Company' as const, text: '<img src=x onerror=alert(1)> & "Co"', sub: '<b>', badge: null }];
    const html = listHtml(nodes, [], computeState({ nodes, edges: [] }, { highlight: { nodes: [], edges: [] }, glow: [], focus: null }), { nodes: 1, edges: 0 });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
    expect(html).toContain('&amp;');
    expect(html).toContain('&quot;Co&quot;');
    expect(html).not.toContain('<b>');
  });

  it('when the renderer fails to load, the list takes over instead of a blank page', async () => {
    const el = fakeEl();
    const view = createGraphView({ probe: () => true, loadRenderer: () => Promise.reject(new Error('chunk blocked')), initialSize: 'all' });
    view.setData(data);
    view.mount(el);
    await new Promise((r) => setTimeout(r, 0));
    expect(view.mode).toBe('list');
    expect(el.innerHTML).toContain('data-id="c:ZZ000501"');
  });

  it('a size change redraws the marks but does not re-zoom to the focus node of the sync', async () => {
    const marks: { focus: string | null }[] = [];
    const factory: RendererFactory = () => ({
      show: () => {}, mark: (st) => { marks.push({ focus: st.focus }); }, zoomTo: () => {}, zoomBy: () => {}, fit: () => {}, screenPos: () => null, destroy: () => {},
    });
    const view = createGraphView({ probe: () => true, loadRenderer: async () => factory, initialSize: 'all' });
    view.setData(data);
    view.mount(fakeEl());
    await view.ready;
    view.apply({ highlight: { nodes: [], edges: [] }, glow: [], focus: 'c:ZZ000501' });
    expect(marks[marks.length - 1]!.focus).toBe('c:ZZ000501'); // apply carries the focus so the camera goes there
    view.setSize('1k');
    expect(marks[marks.length - 1]!.focus).toBeNull(); // a redraw does not
  });

  it('with WebGL 2 the renderer gets the model and the marks; reduced motion is passed through', async () => {
    const calls: string[] = [];
    let seen: { reducedMotion: boolean } | null = null;
    const factory: RendererFactory = (_el, ev) => {
      seen = ev;
      return {
        show: (m) => { calls.push(`show ${m.nodes.length} ${m.animate}`); },
        mark: (st, a) => { calls.push(`mark ${st.nodes.size} ${a}`); },
        zoomTo: (id) => { calls.push(`zoom ${id}`); }, zoomBy: () => {}, fit: () => {}, screenPos: () => ({ x: 1, y: 2 }), destroy: () => { calls.push('destroy'); },
      };
    };
    const view = createGraphView({ probe: () => true, loadRenderer: async () => factory, reducedMotion: () => true, initialSize: 'all' });
    view.setData(data);
    view.mount(fakeEl());
    await view.ready;
    expect(seen).toMatchObject({ reducedMotion: true });
    expect(calls[0]).toBe(`show ${data.nodes.length} false`);
    view.zoomTo('c:ZZ000501');
    expect(view.screenPos('c:ZZ000501')).toEqual({ x: 1, y: 2 });
    view.destroy();
    expect(calls).toContain('zoom c:ZZ000501');
    expect(calls).toContain('destroy');
    expect(view.mode).toBe('idle');
  });
});

describe('the list pages instead of scrolling (E9) and its rows open the node card', () => {
  const nodes = Array.from({ length: 30 }, (_, i) => ({ id: `c:N${String(i).padStart(2, '0')}`, label: 'Company' as const, text: `Company ${i} Ltd`, sub: `N${i}`, badge: null }));
  const edges = nodes.slice(1).map((n, i) => ({ id: `r:${i}`, type: 'CONTROLS' as const, src: nodes[i]!.id, dst: n.id, lo: 5001, hi: 7499, text: null }));
  const marks = computeState({ nodes, edges }, { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
  const counts = { nodes: nodes.length, edges: edges.length };
  const rowIds = (h: string) => [...h.matchAll(/<li data-id="([cr]:[A-Za-z0-9]+)"/g)].map((m) => m[1]!);

  it('how many rows fit is counted from the height, never fewer than four', () => {
    expect(rowsFor(500)).toBe(12);
    expect(rowsFor(130)).toBe(4);
    expect(pageSplit(30, 29, 12)).toEqual({ nodesPer: 7, linksPer: 5, pages: 6 });
  });

  it('a page holds at most its share of rows; the pager says where you are; Previous is off on the first page and Next on the last', () => {
    const first = listHtml(nodes, edges, marks, counts, { rows: 12, page: 0 });
    expect(rowIds(first).filter((id) => id.startsWith('c:'))).toHaveLength(7);
    expect(rowIds(first).filter((id) => id.startsWith('r:'))).toHaveLength(5);
    expect(first).toContain('Page 1 of 6');
    expect(first).toMatch(/data-page="prev" disabled/);
    expect(first).not.toMatch(/data-page="next" disabled/);
    const last = listHtml(nodes, edges, marks, counts, { rows: 12, page: 5 });
    expect(last).toContain('Page 6 of 6');
    expect(last).toMatch(/data-page="next" disabled/);
    const seen = new Set<string>();
    for (let p = 0; p < 6; p++) for (const id of rowIds(listHtml(nodes, edges, marks, counts, { rows: 12, page: p })).filter((x) => x.startsWith('c:'))) seen.add(id);
    expect(seen.size).toBe(30); // every node is on some page
    expect(listHtml(nodes, edges, marks, counts, { rows: 12, page: 99 })).toContain('Page 6 of 6'); // clamped
  });

  it('no paging when no room is given (the older callers), and no pager when one page holds everything', () => {
    expect(listHtml(nodes, edges, marks, counts)).not.toContain('graph-list-pager');
    expect(listHtml(nodes.slice(0, 3), [], marks, { nodes: 3, edges: 0 }, { rows: 12 })).not.toContain('graph-list-pager');
  });

  it('the list says why it is a list: the "no WebGL 2" note (the list is only ever shown by a browser without it)', () => {
    expect(listHtml(nodes, edges, marks, counts)).toContain('no WebGL 2');
  });

  it('a click on a row reports the node (keyboard when the click has no pointer), the pager turns the page; destroy lets go of the listener', () => {
    const handlers: ((e: Event) => void)[] = [];
    const el = { innerHTML: '', clientHeight: 260, addEventListener: (_t: string, h: (e: Event) => void) => handlers.push(h), removeEventListener: (_t: string, h: (e: Event) => void) => { handlers.splice(handlers.indexOf(h), 1); }, querySelector: () => null } as unknown as HTMLElement;
    const picks: [string | null, string | undefined][] = [];
    const list = new ListRenderer(el, { onSelect: (id, how) => picks.push([id, how]) });
    list.show({ nodes, edges, layout: {}, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: true });
    expect(rowIds(el.innerHTML).filter((id) => id.startsWith('c:')).length).toBeLessThan(30); // paged by the height it was given
    const target = (attrs: Record<string, string>) => ({ closest: (sel: string) => { const k = sel.slice(1, -1); return k in attrs ? { getAttribute: (a: string) => (a === k ? attrs[k]! : null) } : null; } });
    handlers[0]!({ target: target({ 'data-open': 'c:N03' }), detail: 0 } as unknown as Event);
    handlers[0]!({ target: target({ 'data-open': 'c:N04' }), detail: 1 } as unknown as Event);
    expect(picks).toEqual([['c:N03', 'keyboard'], ['c:N04', 'pointer']]);
    handlers[0]!({ target: target({ 'data-page': 'next' }), detail: 1 } as unknown as Event);
    expect(el.innerHTML).toContain('Page 2 of');
    list.destroy();
    expect(handlers).toHaveLength(0);
  });
});

describe('FX0c: when the row cap bites, the list says so (Orbit, FX0b accepted: no redesign, the cap stated honestly)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c:M${String(i).padStart(4, '0')}`, label: 'Company' as const, text: `Many ${i} Ltd`, sub: null, badge: null }));
  const chain = (nodes: { id: string }[]) => nodes.slice(1).map((n, i) => ({ id: `r:${i}`, type: 'CONTROLS' as const, src: nodes[i]!.id, dst: n.id, lo: 5001, hi: 7499, text: null }));
  const capLine = `<p class="graph-list-cap">First ${MAX_ROWS} rows of this view</p>`;
  const nodeRows = (h: string) => [...h.matchAll(/data-open="/g)].length; // a node row is a button that opens its card; a link row is not

  it('more nodes than the cap: the first rows only, and one line that says so, with the cap from the code (500)', () => {
    expect(MAX_ROWS).toBe(500);
    expect(G.listCap(MAX_ROWS)).toBe('First 500 rows of this view');
    const nodes = many(MAX_ROWS + 1);
    const h = listHtml(nodes, [], null, { nodes: nodes.length, edges: 0 });
    expect(nodeRows(h)).toBe(MAX_ROWS);
    expect(h.split(capLine)).toHaveLength(2);
    expect(h).not.toContain('Showing ');
  });

  it('it is the first thing in the list (after the no-WebGL note), on every page of a paged list', () => {
    const nodes = many(MAX_ROWS + 20);
    for (const page of [0, 3]) {
      const h = listHtml(nodes, chain(nodes), null, { nodes: nodes.length, edges: nodes.length - 1 }, { rows: 12, page });
      expect(h.indexOf(capLine), `page ${page}`).toBeGreaterThan(0);
      expect(h.indexOf(capLine)).toBeLessThan(h.indexOf('graph-list-nodes'));
    }
  });

  it('more links among the listed nodes than the cap: the line too', () => {
    const nodes = many(60);
    const edges = nodes.flatMap((a, i) => nodes.slice(i + 1, i + 11).map((b, j) => ({ id: `r:${i}-${j}`, type: 'CONTROLS' as const, src: a.id, dst: b.id, lo: 5001, hi: 7499, text: null })));
    expect(edges.length).toBeGreaterThan(MAX_ROWS);
    expect(listHtml(nodes, edges, null, { nodes: nodes.length, edges: edges.length })).toContain(capLine);
  });

  it('within the cap (nodes and links): no line', () => {
    const nodes = many(MAX_ROWS);
    expect(listHtml(nodes, chain(nodes), null, { nodes: nodes.length, edges: nodes.length - 1 })).not.toContain('graph-list-cap');
    expect(listHtml(data.nodes, data.edges, null, { nodes: data.nodes.length, edges: data.edges.length })).not.toContain('graph-list-cap');
  });

  it('the 1k step of the demo world (its 800 nodes, OWNER-998) lists its first 500 and says so', async () => {
    const { readJson, WEB } = await import('../testing/contracts');
    const { join } = await import('node:path');
    const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
    const v = selectView(demo, indexGraph(demo), '1k', null);
    expect(v.nodes).toHaveLength(800);
    const h = listHtml(v.nodes, v.edges, null, { nodes: v.nodes.length, edges: v.edges.length });
    expect(nodeRows(h)).toBe(MAX_ROWS);
    expect(h).toContain(capLine);
  });
});
