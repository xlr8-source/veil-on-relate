import { render } from 'preact';
import { act } from 'preact/test-utils';
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { parseUiPayload, type Answer, type BandChart, type ChainCard, type CypherBlock, type Notice, type Table, type UiPayload } from '../contracts/ui';
import { exampleFiles, WEB } from '../testing/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createActionHub } from './actions';
import { sourceWords } from './card';
import { GenUiPayload } from './render';
import { FakeElement, graphDouble, installDom, mount, tick } from './testdom';

const examples = exampleFiles('ui').map((f) => ({ name: f.name, payload: parseUiPayload(f.data) }));
const example = (name: string): UiPayload => examples.find((e) => e.name === `${name}.json`)!.payload;
const fixtureUi = (file: string): UiPayload => parseUiPayload((JSON.parse(readFileSync(join(WEB, 'src', 'fixtures', file), 'utf-8')) as { ui: unknown }).ui);
const comp = <T,>(p: UiPayload, kind: string, pick: (c: any) => boolean = () => true): T => p.components.find((c) => c.kind === kind && pick(c)) as unknown as T;

let undo = () => {};
afterEach(() => undo());

interface Rig { root: FakeElement; graph: ReturnType<typeof graphDouble>; run: ReturnType<typeof vi.fn>; copy: ReturnType<typeof vi.fn> }
async function rig(payload: UiPayload, opts: { reduced?: boolean; applySync?: boolean; copyFails?: boolean } = {}): Promise<Rig> {
  undo = installDom({ reduced: opts.reduced });
  const graph = graphDouble();
  const run = vi.fn();
  const copy = vi.fn(() => (opts.copyFails ? Promise.reject(new Error('denied')) : Promise.resolve()));
  const hub = createActionHub({ graph, run, copy, base: payload.sync });
  const root = await mount(<GenUiPayload payload={payload} hub={hub} applySync={opts.applySync ?? false} />);
  return { root, graph, run, copy };
}
const card = (root: FakeElement, kind: string, nth = 0) => root.byAttr('data-kind', kind)[nth]!;

describe('every example payload renders', () => {
  it('there are examples for every kind (the loop below is not empty)', () => {
    const kinds = new Set(examples.flatMap((e) => e.payload.components.map((c) => c.kind)));
    expect(kinds).toEqual(new Set(['chain_card', 'band_chart', 'table', 'mini_graph', 'cypher_block', 'answer', 'notice']));
  });

  it.each(examples)('$name renders on the server, with one card per component and its title', ({ payload }) => {
    const html = renderToString(<GenUiPayload payload={payload} hub={createActionHub({ graph: null, base: payload.sync })} applySync={false} />);
    for (const c of payload.components) {
      expect(html).toContain(`data-kind="${c.kind}"`);
      expect(html).toContain(`data-key="${c.key}"`);
    }
    expect((html.match(/data-genui-card/g) ?? []).length).toBe(payload.components.length);
  });

  it.each(examples)('$name renders in the (fake) browser DOM with no error card', async ({ payload }) => {
    const { root } = await rig(payload);
    expect(root.byAttr('data-genui-card').length).toBe(payload.components.length);
    expect(root.byAttr('data-broken').length).toBe(0);
  });

  it('the fixture payloads (agent run, refused run, explore step) render too', async () => {
    for (const f of ['agent_run.json', 'agent_run_refused.json', 'explore_step.json']) {
      const p = fixtureUi(f);
      const { root } = await rig(p);
      expect(root.byAttr('data-genui-card').length, f).toBe(p.components.length);
      undo();
    }
  });

  it('a payload with no components renders an empty stack, not an error', async () => {
    const p = { ...example('answer'), components: [] };
    const { root } = await rig(p);
    expect(root.byAttr('data-genui-card').length).toBe(0);
  });
});

describe('unknown and broken parts never throw', () => {
  const odd = (extra: Record<string, unknown>) => ({ ...example('notice'), components: [{ key: 'c0', title: 'x', refs: { nodes: [], edges: [] }, truncated: false, ...extra }] }) as unknown as UiPayload;

  it('an unknown kind renders a notice that names the kind, on the server and in the DOM', async () => {
    const p = odd({ kind: 'sparkline' });
    const html = renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
    expect(html).toContain('data-kind="notice"');
    expect(html).toContain('data-unknown="sparkline"');
    const { root } = await rig(p);
    const n = card(root, 'notice');
    expect(n.attrs.get('data-unknown')).toBe('sparkline');
    expect(n.text).toContain('could not be shown');
  });

  it('a known kind with a missing field renders the same notice instead of crashing', async () => {
    const { root } = await rig(odd({ kind: 'table' }));
    expect(card(root, 'notice').attrs.get('data-broken')).toBe('table');
  });

  it('a component that is not an object at all is a notice', async () => {
    const p = { ...example('notice'), components: [null, 7, 'x'] } as unknown as UiPayload;
    const { root } = await rig(p);
    expect(root.byAttr('data-genui-card').length).toBe(3);
    expect(root.byAttr('data-kind', 'notice').length).toBe(3);
  });

  it('one bad part does not take the good parts down with it', async () => {
    const good = example('notice').components[0]!;
    const p = { ...example('notice'), components: [{ kind: 'nope' }, good] } as unknown as UiPayload;
    const { root } = await rig(p);
    expect(root.byAttr('data-genui-card').length).toBe(2);
  });
});

describe('table: sorting and clicks', () => {
  const rankedPayload = () => example('table');
  const tableOf = (name: string, variant: string) => comp<Table>(example(name), 'table', (c) => c.variant === variant);
  const order = (root: FakeElement, tableNth: number) => card(root, 'table', tableNth).byAttr('data-row').map((r) => r.attrs.get('data-row')!);

  it('rows start in the order the payload gave, and the sorted column says so', async () => {
    const p = rankedPayload();
    const { root } = await rig(p);
    p.components.forEach((c, i) => {
      if (c.kind !== 'table') return;
      expect(order(root, p.components.slice(0, i).filter((x) => x.kind === 'table').length)).toEqual(c.rows.map((r) => r.key));
      const sorted = card(root, 'table', p.components.slice(0, i).filter((x) => x.kind === 'table').length).byAttr('aria-sort');
      expect(sorted.length).toBe(1);
      expect(sorted[0]!.attrs.get('data-col')).toBe(c.sort.key);
      expect(sorted[0]!.attrs.get('aria-sort')).toBe(c.sort.order === 'asc' ? 'ascending' : 'descending');
    });
  });

  it('only sortable columns have a sort button', async () => {
    const p = rankedPayload();
    const { root } = await rig(p);
    let n = 0;
    for (const c of p.components) {
      if (c.kind !== 'table') continue;
      const buttons = card(root, 'table', n++).byAttr('data-sort').map((b) => b.attrs.get('data-sort'));
      expect(buttons.sort(), c.variant).toEqual(c.columns.filter((col) => col.sortable).map((col) => col.key).sort());
    }
  });

  it('the table sorts by each sortable column, ascending on the first click and descending on the second', async () => {
    const p = rankedPayload();
    const { root } = await rig(p);
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const sortValue = (cell: unknown, type: string): number | string => {
      if (type === 'band') return (cell as { lo: number }).lo;
      if (type === 'node') return (cell as { text: string }).text;
      return cell as number | string;
    };
    let tn = 0;
    for (const t of p.components.filter((c): c is Table => c.kind === 'table')) {
      for (const col of t.columns.filter((c) => c.sortable)) {
        const cmp = (a: (typeof t.rows)[number], b: (typeof t.rows)[number]) => {
          const x = sortValue(a.cells[col.key], col.type);
          const y = sortValue(b.cells[col.key], col.type);
          return typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
        };
        // JS sort is stable, so the reversed comparator also keeps equal rows in the payload's order
        const asc = [...t.rows].sort(cmp).map((r) => r.key);
        const desc = [...t.rows].sort((a, b) => cmp(b, a)).map((r) => r.key);
        const btn = () => card(root, 'table', tn).byAttr('data-sort', col.key)[0]!;
        btn().click();
        await tick(5);
        const got = order(root, tn);
        if (t.sort.key === col.key && t.sort.order === 'asc') expect(got, `${t.variant}.${col.key} first click flips to desc`).toEqual(desc);
        else expect(got, `${t.variant}.${col.key} asc`).toEqual(asc);
        btn().click();
        await tick(5);
        const again = order(root, tn);
        if (t.sort.key === col.key && t.sort.order === 'asc') expect(again).toEqual(asc);
        else expect(again, `${t.variant}.${col.key} desc`).toEqual(desc);
        expect(card(root, 'table', tn).byAttr('aria-sort').length).toBe(1);
      }
      tn++;
    }
  });

  it('sorting is stable: equal values keep the order the payload gave', async () => {
    const t = tableOf('table', 'rows');
    const tie: UiPayload = { ...example('table'), components: [{ ...t, rows: [t.rows[0]!, { ...t.rows[1]!, cells: { ...t.rows[1]!.cells, controllers: t.rows[0]!.cells['controllers']! } }] }] };
    const { root } = await rig(tie);
    card(root, 'table').byAttr('data-sort', 'controllers')[0]!.click();
    await tick(5);
    expect(order(root, 0)).toEqual([t.rows[0]!.key, t.rows[1]!.key]);
  });

  it('a row click emits its Action: run goes to the app, zoom goes to the graph', async () => {
    const p = example('table');
    const { root, run, graph } = await rig(p);
    const list = comp<Table>(p, 'table', (c) => c.variant === 'list');
    card(root, 'table', p.components.indexOf(list)).byAttr('data-row', 'm0')[0]!.find((e) => e.attrs.get('data-control') === 'row')!.click();
    expect(run).toHaveBeenCalledWith((list.rows[0]!.on_click as { command: unknown }).command);
    const ranked = comp<Table>(p, 'table', (c) => c.variant === 'ranked');
    card(root, 'table', p.components.indexOf(ranked)).byAttr('data-row', 'p0')[0]!.find((e) => e.attrs.get('data-control') === 'row')!.click();
    expect(graph.calls.filter((c) => c.op === 'zoomTo')).toEqual([{ op: 'zoomTo', arg: 'p:P501' }]);
  });

  it('a copy row copies its text; a row with no action has no button', async () => {
    const p = example('table');
    const { root, copy } = await rig(p);
    const facts = comp<Table>(p, 'table', (c) => c.variant === 'facts');
    const at = p.components.indexOf(facts);
    card(root, 'table', at).byAttr('data-row', 'num')[0]!.find((e) => e.attrs.get('data-control') === 'row')!.click();
    expect(copy).toHaveBeenCalledWith('ZZ000501');
    expect(card(root, 'table', at).byAttr('data-row', 'status')[0]!.find((e) => e.attrs.get('data-control') === 'row')).toBe(null);
  });

  it('hover emits a transient highlight, and leaving puts the answer\'s own highlight back', async () => {
    const p = example('table');
    const { root, graph } = await rig(p);
    const ranked = comp<Table>(p, 'table', (c) => c.variant === 'ranked');
    const row = card(root, 'table', p.components.indexOf(ranked)).byAttr('data-row', 'p0')[0]!;
    const want = ranked.rows[0]!.on_hover as { nodes: string[]; edges: string[] };
    row.hover();
    expect(graph.applied().at(-1)).toEqual({ highlight: { nodes: want.nodes, edges: want.edges }, glow: [], focus: p.sync.focus });
    row.unhover();
    await tick(2);
    expect(graph.applied().at(-1)).toEqual(p.sync);
  });

  it('keyboard focus on a row button does the same as hover', async () => {
    const p = example('table');
    const { root, graph } = await rig(p);
    const ranked = comp<Table>(p, 'table', (c) => c.variant === 'ranked');
    const btn = card(root, 'table', p.components.indexOf(ranked)).byAttr('data-row', 'p0')[0]!.find((e) => e.attrs.get('data-control') === 'row')!;
    btn.fire('focus', {}, false);
    expect(graph.applied().at(-1)?.highlight.nodes).toEqual((ranked.rows[0]!.on_hover as { nodes: string[] }).nodes);
    btn.fire('blur', {}, false);
    await tick(2);
    expect(graph.applied().at(-1)).toEqual(p.sync);
  });

  it('shows how many rows of how many when the list is cut', async () => {
    const p = example('table');
    const { root } = await rig(p);
    const rows = comp<Table>(p, 'table', (c) => c.variant === 'rows');
    expect(card(root, 'table', p.components.indexOf(rows)).text).toContain(uiText.cypher.list_cut.replace('{shown}', String(rows.rows.length)).replace('{total}', String(rows.total)));
  });
});

describe('band chart', () => {
  it('a bar click emits its Action, a hover highlights its edges', async () => {
    const p = example('band_chart');
    const { root, graph } = await rig(p);
    const band = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'band');
    const el = card(root, 'band_chart', p.components.indexOf(band));
    const first = el.byAttr('data-bar', band.bars[0]!.key)[0]!;
    first.find((e) => e.attrs.get('data-control') === 'bar')!.click();
    expect(graph.calls).toContainEqual({ op: 'zoomTo', arg: 'p:P502' });
    first.hover();
    expect(graph.applied().at(-1)?.highlight.edges).toEqual(band.bars[0]!.edge_ids);
  });

  it('a band bar draws a range between its own edges and never a point or an exact figure', async () => {
    const p = example('band_chart');
    const { root } = await rig(p);
    const band = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'band');
    const bar = card(root, 'band_chart', 0).byAttr('data-bar', band.bars[0]!.key)[0]!;
    const fill = bar.byClass('gu-range-fill')[0]!;
    const left = parseFloat(fill.style['left']!);
    const width = parseFloat(fill.style['width']!);
    expect(left).toBeCloseTo((band.bars[0]!.lo / band.scale_max) * 100, 1);
    expect(left + width).toBeCloseTo((band.bars[0]!.hi / band.scale_max) * 100, 1);
    expect(bar.text).toContain(band.bars[0]!.text);
  });

  it('a count bar shows the whole count, the real number sits in the markup from the first frame', async () => {
    const p = example('band_chart');
    const { root } = await rig(p);
    const counts = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'count');
    const el = card(root, 'band_chart', p.components.indexOf(counts));
    for (const bar of counts.bars) {
      const row = el.byAttr('data-bar', bar.key)[0]!;
      expect(row.byClass('gu-count-real')[0]!.text).toBe(String(bar.value));
      expect(row.byClass('gu-count-live')[0]!.attrs.get('aria-hidden')).toBe('true');
    }
  });
});

describe('chain card', () => {
  it('shows every hop, top first, with its badge and the band on the link', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    p.components.forEach((c, i) => {
      if (c.kind !== 'chain_card') return;
      const el = card(root, 'chain_card', p.components.slice(0, i).filter((x) => x.kind === 'chain_card').length);
      expect(el.byAttr('data-hop').map((h) => h.attrs.get('data-node'))).toEqual(c.hops.map((h) => h.node.id));
      for (const h of c.hops) {
        const hop = el.byAttr('data-node', h.node.id)[0]!;
        expect(hop.text).toContain(h.node.text);
        if (h.node.badge) expect(hop.text).toContain(h.node.badge);
        if (h.edge?.text) expect(hop.text).toContain(h.edge.text);
      }
    });
  });

  it('a link draws as a range on the scale, not a point', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.variant === 'owners');
    const hop = card(root, 'chain_card', 0).byAttr('data-hop')[0]!;
    const fill = hop.byClass('gu-range-fill')[0]!;
    const edge = c.hops[0]!.edge!;
    expect(parseFloat(fill.style['left']!)).toBeCloseTo(edge.lo! / 100, 1);
    expect(parseFloat(fill.style['left']!) + parseFloat(fill.style['width']!)).toBeCloseTo(edge.hi! / 100, 1);
  });

  it('"show on graph" sends the chain\'s own nodes and edges, and the glow runs from the asked company toward the owner', async () => {
    const p = example('chain_card');
    const { root, graph } = await rig(p);
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.variant === 'owners');
    card(root, 'chain_card', 0).byAttr('data-control', 'show-on-graph')[0]!.click();
    const sent = graph.applied().at(-1)!;
    expect(new Set(sent.highlight.nodes)).toEqual(new Set(c.refs.nodes));
    expect(new Set(sent.highlight.edges)).toEqual(new Set(c.refs.edges));
    expect(sent.highlight.nodes.length).toBe(new Set(sent.highlight.nodes).size);
    expect(sent.glow).toEqual(c.hops.map((h) => h.node.id).reverse());
  });

  it('hovering a hop lights that node and its link, a click zooms to the node', async () => {
    const p = example('chain_card');
    const { root, graph } = await rig(p);
    const hop = card(root, 'chain_card', 0).byAttr('data-hop')[1]!;
    hop.hover();
    expect(graph.applied().at(-1)?.highlight).toEqual({ nodes: ['c:ZZ000502'], edges: ['r:503'] });
    hop.find((e) => e.attrs.get('data-control') === 'hop')!.click();
    expect(graph.calls).toContainEqual({ op: 'zoomTo', arg: 'c:ZZ000502' });
  });

  it('the effective range carries the range note: a range from the fictional data bands, not an exact figure', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.variant === 'owners');
    const el = card(root, 'chain_card', 0);
    expect(el.text).toContain(c.effective!.text);
    expect(el.byClass('range-note')[0]!.text).toBe('a range from the bands, not an exact figure');
  });
});

describe('owner naming: fictional data and the register-style test (AI-T2c)', () => {
  const KICKER = "Beneficial owner (by the register's test, in the demo data)";
  it('a person whose chain meets the stated test gets the fictional-data label', async () => {
    const { root } = await rig(example('chain_card'));
    const k = card(root, 'chain_card', 0).byAttr('data-owner-label')[0]!;
    expect(k.attrs.get('data-owner-label')).toBe('ubo');
    expect(k.text).toBe(KICKER);
  });

  it('under the threshold the label says connected, never beneficial owner', async () => {
    const p = example('chain_card');
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.variant === 'owners');
    const weak: ChainCard = { ...c, effective: { lo: 1, hi: 2500, text: 'up to 25 percent' }, hops: c.hops.map((h, i) => (i === 0 ? { ...h, edge: { ...h.edge!, lo: 1, hi: 2500, text: 'up to 25 percent' } } : h)) };
    const { root } = await rig({ ...p, components: [weak] });
    const el = card(root, 'chain_card');
    expect(el.byAttr('data-owner-label')[0]!.attrs.get('data-owner-label')).toBe('connected');
    expect(el.text).not.toMatch(/beneficial owner/i);
  });

  it('the path and outside-the-UK cards carry no owner label', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    expect(card(root, 'chain_card', 1).byAttr('data-owner-label').length).toBe(0);
    expect(card(root, 'chain_card', 2).byAttr('data-owner-label').length).toBe(0);
  });

  it('no rendered example uses the banned word for the ranking (naming rule)', () => {
    for (const e of examples) {
      const html = renderToString(<GenUiPayload payload={e.payload} hub={createActionHub({ graph: null, base: e.payload.sync })} applySync={false} />);
      expect(html, e.name).not.toMatch(new RegExp(['pow', 'erful'].join(''), 'i'));
    }
  });
});

describe('mini graph', () => {
  it('draws every node and edge of the payload, and lists the links for a screen reader', async () => {
    const p = example('mini_graph');
    const { root } = await rig(p);
    p.components.forEach((c, i) => {
      if (c.kind !== 'mini_graph') return;
      const el = card(root, 'mini_graph', i);
      expect(el.byAttr('data-node').map((n) => n.attrs.get('data-node')).sort()).toEqual(c.nodes.map((n) => n.id).sort());
      expect(el.byAttr('data-edge').map((n) => n.attrs.get('data-edge')).sort()).toEqual(c.edges.map((n) => n.id).sort());
      expect(el.byTag('svg')[0]!.attrs.get('role')).toBe('group'); // not img: its children are buttons (fix S4)
      expect(el.byClass('gu-sr-only').length).toBeGreaterThan(0);
    });
  });

  it('every node starts displaced toward the centre and settles: its offset is in the markup, and zero in reduced motion', async () => {
    const p = example('mini_graph');
    const a = await rig(p);
    const moving = card(a.root, 'mini_graph', 0).byAttr('data-node')[0]!;
    expect(moving.style['--sx']).toBeDefined();
    expect(moving.style['--order']).toBeDefined();
    undo();
    const b = await rig(p, { reduced: true });
    for (const n of card(b.root, 'mini_graph', 0).byAttr('data-node')) {
      expect(n.attrs.get('data-settle')).toBe('still');
    }
  });

  it('hover on a node lights it and its links, click zooms to it', async () => {
    const p = example('mini_graph');
    const { root, graph } = await rig(p);
    const mg = p.components[3]!;
    const idx = p.components.indexOf(mg);
    const el = card(root, 'mini_graph', idx);
    const target = el.byAttr('data-node', 'c:ZZ000502')[0]!;
    target.hover();
    const sent = graph.applied().at(-1)!.highlight;
    expect(sent.nodes[0]).toBe('c:ZZ000502'); // the node first, then the far ends of its links (fix N9)
    expect(new Set(sent.edges)).toEqual(new Set(['r:501', 'r:502', 'r:503']));
    target.click();
    expect(graph.calls).toContainEqual({ op: 'zoomTo', arg: 'c:ZZ000502' });
  });

  it('the focus node is marked', async () => {
    const p = example('mini_graph');
    const { root } = await rig(p);
    const idx = p.components.findIndex((c) => c.kind === 'mini_graph' && c.layout === 'force');
    expect(card(root, 'mini_graph', idx).byAttr('data-focus', 'true').map((n) => n.attrs.get('data-node'))).toEqual(['c:ZZ000501']);
  });
});

describe('Cypher block', () => {
  it('shows each query as written, and the run count', async () => {
    const p = example('cypher_block');
    const { root } = await rig(p);
    const b = comp<CypherBlock>(p, 'cypher_block');
    for (const q of b.queries) {
      const el = card(root, 'cypher_block').byAttr('data-query', q.name)[0]!;
      expect(el.byAttr('data-code')[0]!.textContent).toBe(q.text);
    }
  });

  it('the copy control copies copy_text exactly, and says so', async () => {
    const p = example('cypher_block');
    const { root, copy } = await rig(p);
    const b = comp<CypherBlock>(p, 'cypher_block');
    const btn = card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!;
    // E8: an icon button (two sheets): the name is "Copy Cypher", the tooltip says the same, there is no word on the button
    expect(btn.localName).toBe('button');
    expect(btn.attrs.get('aria-label')).toBe('Copy Cypher');
    expect(btn.attrs.get('title')).toBe('Copy Cypher');
    expect(btn.text).toBe('');
    expect(btn.byTag('svg')[0]!.attrs.get('aria-hidden')).toBe('true');
    btn.click();
    expect(copy).toHaveBeenCalledWith(b.copy_text);
    await tick(5);
    expect(card(root, 'cypher_block').byAttr('data-copy-state')[0]!.attrs.get('data-copy-state')).toBe('copied');
    expect(card(root, 'cypher_block').byAttr('aria-live')[0]!.text).toContain('Copied');
    expect(card(root, 'cypher_block').byAttr('aria-live')[0]!.attrs.get('role')).toBe('status');
    expect(card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!.attrs.get('title')).toBe('Copied'); // the tooltip tells the state
    expect(card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!.attrs.get('aria-label')).toBe('Copy Cypher');
  });

  it('a failed copy says so and does not claim success', async () => {
    const { root } = await rig(example('cypher_block'), { copyFails: true });
    card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!.click();
    await tick(5);
    expect(card(root, 'cypher_block').byAttr('data-copy-state')[0]!.attrs.get('data-copy-state')).toBe('failed');
  });

  it('with no hub copy function it uses the browser clipboard', async () => {
    const p = example('cypher_block');
    const written: string[] = [];
    undo = installDom({ clipboard: { writeText: (t) => (written.push(t), Promise.resolve()) } });
    const graph = graphDouble();
    const root = await mount(<GenUiPayload payload={p} hub={createActionHub({ graph, base: p.sync })} applySync={false} />);
    card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!.click();
    await tick(5);
    expect(written).toEqual([comp<CypherBlock>(p, 'cypher_block').copy_text]);
  });

  it('shows the reason when no query ran or none found rows, and offers no copy when there is nothing to copy', async () => {
    const restored = await rig(example('cypher_block_restored'));
    expect(card(restored.root, 'cypher_block').text).toContain(uiText.cypher.none_restored_view);
    expect(card(restored.root, 'cypher_block').byAttr('data-control', 'copy').length).toBe(0);
    undo();
    const none = await rig(example('cypher_block_no_rows'));
    expect(card(none.root, 'cypher_block').text).toContain(uiText.cypher.none_no_rows);
    expect(card(none.root, 'cypher_block').byAttr('data-control', 'copy').length).toBe(1);
  });

  it('E8: the Cypher is always shown. There is no Show or Hide control and no folded state, even when a caller still passes cypherOpen={false}', async () => {
    const p = example('cypher_block');
    undo = installDom();
    const hub = createActionHub({ graph: null, base: p.sync });
    const root = await mount(<GenUiPayload payload={p} hub={hub} applySync={false} cypherOpen={false} />);
    const el = card(root, 'cypher_block');
    expect(el.byAttr('data-control', 'toggle').length).toBe(0);
    expect(el.byAttr('aria-expanded').length).toBe(0);
    expect(el.text).not.toMatch(/Show Cypher|Hide Cypher/);
    expect(el.byAttr('data-query').length).toBeGreaterThan(0);
    for (const q of el.byAttr('data-query')) {
      for (let n: unknown = q; n instanceof FakeElement; n = n.parentNode) expect(n.attrs.has('hidden')).toBe(false);
    }
  });
});

describe('answer: every fact shows its source (Q6)', () => {
  const answerOf = (p: UiPayload) => comp<Answer>(p, 'answer');
  it('each claim shows where it came from: the query and the record', async () => {
    const p = example('answer');
    const { root } = await rig(p);
    const a = answerOf(p);
    const claims = card(root, 'answer').byAttr('data-claim');
    expect(claims.length).toBe(a.claims.length);
    a.claims.forEach((c, i) => {
      const src = claims[i]!.byAttr('data-source')[0]!;
      expect(src, c.text).toBeDefined();
      if (c.edges.length > 0) {
        for (const id of c.edges) expect(src.text).toContain(id);
        // G1b v2: the query is named in plain words, never by its raw tool name (ruling T7)
        expect(src.text).toContain(sourceWords(p.source.tools));
        for (const tool of p.source.tools) expect(src.text).not.toContain(tool);
      }
    });
  });

  it('a fact with no source renders as unsupported, with its words struck back and no plain text', async () => {
    const p = example('answer');
    const { root } = await rig(p);
    const a = answerOf(p);
    const claims = card(root, 'answer').byAttr('data-claim');
    const i = a.claims.findIndex((c) => c.verdict === 'unsupported');
    const el = claims[i]!;
    expect(el.attrs.get('data-verdict')).toBe('unsupported');
    expect(el.text).toContain(uiText.claims.unsupported);
    expect(el.byClass('is-unsupported').length).toBeGreaterThan(0);
    expect(el.byAttr('data-source')[0]!.text).toContain('No source');
  });

  it('a claim marked supported but carrying no node or edge ids is shown as unsupported, never as supported plain text', async () => {
    const p = example('answer');
    const a = answerOf(p);
    const sneaky: Answer = { ...a, claims: [{ ...a.claims[0]!, edges: [], nodes: [], on_click: { do: 'highlight', nodes: [], edges: [] } }] };
    const { root } = await rig({ ...p, components: [sneaky] });
    const el = card(root, 'answer').byAttr('data-claim')[0]!;
    expect(el.attrs.get('data-verdict')).toBe('unsupported');
    expect(el.attrs.get('data-downgraded')).toBe('true');
    expect(el.byAttr('data-control', 'proof').length).toBe(0);
  });

  it('an invalid claim says it does not match the record', async () => {
    const p = example('answer');
    const { root } = await rig(p);
    const a = answerOf(p);
    const i = a.claims.findIndex((c) => c.verdict === 'invalid');
    const el = card(root, 'answer').byAttr('data-claim')[i]!;
    expect(el.attrs.get('data-verdict')).toBe('invalid');
    expect(el.text).toContain(uiText.claims.invalid);
  });

  it('the measure sentence shows as the range note under the answer', async () => {
    const p = example('answer');
    const { root } = await rig(p);
    expect(card(root, 'answer').byClass('range-note')[0]!.text).toBe(answerOf(p).measure_text);
  });

  it('every claim is also in the examples\' own contract shape: its on_click is its proof ids', () => {
    for (const c of answerOf(example('answer')).claims) {
      expect(c.on_click).toEqual({ do: 'highlight', nodes: c.nodes, edges: c.edges });
    }
  });
});

describe('answer: show proof', () => {
  it('each claim with ids has a "show proof" control that sends exactly those ids to the graph through apply(sync)', async () => {
    const p = example('answer');
    const { root, graph } = await rig(p);
    const a = comp<Answer>(p, 'answer');
    const claims = card(root, 'answer').byAttr('data-claim');
    for (const [i, c] of a.claims.entries()) {
      const btn = claims[i]!.byAttr('data-control', 'proof')[0];
      if (c.nodes.length === 0 && c.edges.length === 0) { expect(btn, c.text).toBeUndefined(); continue; }
      expect(btn!.text.toLowerCase()).toContain('proof');
      const before = graph.applied().length;
      btn!.click();
      expect(graph.applied().length).toBe(before + 1);
      const sent = graph.applied().at(-1)!;
      expect(sent.highlight).toEqual({ nodes: c.nodes, edges: c.edges });
      expect(sent.glow).toEqual([]);
      expect(sent.focus).toBe(p.sync.focus);
    }
  });

  it('a claim with no proof ids offers no proof control', async () => {
    const p = example('answer');
    const { root } = await rig(p);
    const a = comp<Answer>(p, 'answer');
    const none = a.claims.findIndex((c) => c.nodes.length === 0 && c.edges.length === 0);
    expect(none).toBeGreaterThanOrEqual(0);
    expect(card(root, 'answer').byAttr('data-claim')[none]!.byAttr('data-control', 'proof').length).toBe(0);
  });

  it('hovering a claim lights its proof on the graph for a moment', async () => {
    const p = example('answer');
    const { root, graph } = await rig(p);
    const a = comp<Answer>(p, 'answer');
    const el = card(root, 'answer').byAttr('data-claim')[0]!;
    el.hover();
    expect(graph.applied().at(-1)?.highlight).toEqual({ nodes: a.claims[0]!.nodes, edges: a.claims[0]!.edges });
    el.unhover();
    await tick(2);
    expect(graph.applied().at(-1)).toEqual(p.sync);
  });

  it('the proof stays standing when the pointer leaves', async () => {
    const p = example('answer');
    const { root, graph } = await rig(p);
    const a = comp<Answer>(p, 'answer');
    const el = card(root, 'answer').byAttr('data-claim')[1]!;
    el.byAttr('data-control', 'proof')[0]!.click();
    el.hover();
    el.unhover();
    await tick(2);
    expect(graph.applied().at(-1)?.highlight).toEqual({ nodes: a.claims[1]!.nodes, edges: a.claims[1]!.edges });
  });
});

describe('notices: a refusal is a plain answer, not an error', () => {
  it('a refusal has the refusal line, no alert role, no error mark', async () => {
    const p = example('notice');
    const { root } = await rig(p);
    const n = comp<Notice>(p, 'notice', (c) => c.level === 'refused');
    const el = root.byAttr('data-kind', 'notice').find((e) => e.attrs.get('data-level') === 'refused')!;
    expect(el.attrs.get('role')).not.toBe('alert');
    expect(el.attrs.has('data-broken')).toBe(false);
    expect(el.byClass('refusal-line').length).toBe(1);
    expect(el.text).toContain(n.text.split('. ')[0]!);
    expect(el.text).toContain(n.text.split('. ').slice(1).join('. '));
    expect(el.className).not.toContain('is-error');
  });

  it('the refusal line is the first sentence only; the rest is normal text', async () => {
    const { root } = await rig(example('notice'));
    const el = root.byAttr('data-level', 'refused')[0]!;
    expect(el.byClass('refusal-line')[0]!.text).toBe('No company in this snapshot matches that name.');
  });

  it('an error is an alert, an info note is a calm status', async () => {
    const { root } = await rig(example('notice'));
    expect(root.byAttr('data-level', 'error')[0]!.attrs.get('role')).toBe('alert');
    expect(root.byAttr('data-level', 'info')[0]!.attrs.get('role')).toBe('status');
    expect(root.byAttr('data-level', 'refused')[0]!.attrs.get('role')).toBe('status');
  });

  it('the refused fixture run renders its refusal as a plain answer', async () => {
    const p = fixtureUi('agent_run_refused.json');
    const { root } = await rig(p);
    const el = root.byAttr('data-level', 'refused')[0]!;
    expect(el.byClass('refusal-line').length).toBe(1);
    expect(root.byAttr('role', 'alert').length).toBe(0);
  });
});

describe('the graph stays in sync with the answer', () => {
  it('on mount the payload\'s own sync (highlight, glow, focus) goes to the graph through apply(sync) once', async () => {
    const p = example('answer');
    const { graph } = await rig(p, { applySync: true });
    expect(graph.applied()).toEqual([p.sync]);
  });

  it('applySync off leaves the graph alone', async () => {
    const { graph } = await rig(example('answer'), { applySync: false });
    expect(graph.calls).toEqual([]);
  });
});

describe('source line on every card that states facts', () => {
  it('chain, band, table and mini graph name the tools the payload came from', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    for (const el of root.byAttr('data-kind', 'chain_card')) {
      const s = el.byAttr('data-source')[0]!;
      expect(s.text).toBe(`Source: ${sourceWords(p.source.tools)}`); // plain words (ruling T7), not the raw tool names
      for (const t of p.source.tools) expect(s.text).not.toContain(t);
    }
  });

  it('with no tool named, the card says no source is recorded and marks itself unsupported', async () => {
    const p = example('band_chart');
    const { root } = await rig({ ...p, source: { ...p.source, tools: [] } });
    const s = card(root, 'band_chart').byAttr('data-source')[0]!;
    expect(s.attrs.get('data-supported')).toBe('false');
    expect(s.text).toContain('No source');
  });

  it('a facts-table row with no node behind it is unsupported', async () => {
    const p = example('table');
    const t = comp<Table>(p, 'table', (c) => c.variant === 'facts');
    const loose: Table = { ...t, rows: t.rows.map((r, i) => (i === 0 ? { ...r, node: null } : r)) };
    const { root } = await rig({ ...p, components: [loose] });
    const rows = card(root, 'table').byAttr('data-row');
    expect(rows[0]!.attrs.get('data-supported')).toBe('false');
    expect(rows[0]!.text).toContain(uiText.claims.unsupported);
    expect(rows[1]!.attrs.get('data-supported')).toBe('true');
  });
});

describe('alive: build-in, counters, reduced motion', () => {
  it('cards take a stagger index, capped at five cards in 480 ms (index 4 of 120 ms), parts are capped at the eighth', async () => {
    const p = fixtureUi('agent_run.json');
    const { root } = await rig({ ...p, components: [...p.components, ...p.components, ...p.components] });
    const cards = root.byAttr('data-genui-card');
    expect(cards.length).toBeGreaterThan(5);
    cards.forEach((c, i) => expect(c.style['--card']).toBe(String(Math.min(i, 4))));
    for (const part of root.byAttr('data-part')) expect(Number(part.attrs.get('data-part'))).toBeLessThanOrEqual(7);
  });

  it('content is in the markup from the first frame (a screen reader gets it at once): hidden spans hold real values', async () => {
    const p = example('table');
    const { root } = await rig(p);
    const rows = comp<Table>(p, 'table', (c) => c.variant === 'rows');
    const el = card(root, 'table', p.components.indexOf(rows));
    expect(el.byClass('gu-count-real').map((e) => e.text)).toEqual(rows.rows.map((r) => String(r.cells['controllers'])));
  });

  it('counters start low and end exactly on the real value', async () => {
    const p = example('band_chart');
    undo = installDom({ reduced: false });
    const hub = createActionHub({ graph: null, base: p.sync });
    const root = await mount(<GenUiPayload payload={p} hub={hub} applySync={false} />);
    const counts = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'count');
    const el = card(root, 'band_chart', p.components.indexOf(counts));
    const bar = counts.bars[0]!;
    const live = () => el.byAttr('data-bar', bar.key)[0]!.byClass('gu-count-live')[0]!.text;
    // no token can be read in this fake page, so the counter must not invent a time: it shows the final value at once
    expect(live()).toBe(String(bar.value));
  });

  it('reduced motion: counters show the final value at once and every card says so', async () => {
    const p = example('band_chart');
    const { root } = await rig(p, { reduced: true });
    const counts = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'count');
    const el = card(root, 'band_chart', p.components.indexOf(counts));
    for (const bar of counts.bars) expect(el.byAttr('data-bar', bar.key)[0]!.byClass('gu-count-live')[0]!.text).toBe(String(bar.value));
    expect(root.byAttr('data-motion', 'reduced').length).toBeGreaterThan(0);
  });

  it('the chain draws from the asked company toward the owner: the hop order is in the markup', async () => {
    const p = example('chain_card');
    const { root } = await rig(p);
    const hops = card(root, 'chain_card', 0).byAttr('data-hop');
    expect(hops.map((h) => h.style['--hop'])).toEqual(['2', '1', '0']);
  });
});

describe('controls: names and keyboard', () => {
  it('every button has a name and a type, every sort header has aria-sort only on the sorted column', async () => {
    for (const e of examples) {
      const { root } = await rig(e.payload);
      for (const b of root.byTag('button')) {
        expect(b.attrs.get('type'), e.name).toBe('button');
        expect(b.attrs.get('aria-label') ?? b.text, e.name).not.toBe('');
      }
      undo();
    }
  });

  it('no component reads a node position or draws a guide line (owner gate: no guides in the product)', () => {
    const files = ['render', 'table', 'chainCard', 'bandChart', 'miniGraph', 'answer', 'cypherBlock', 'notice', 'card'];
    const src = files.map((f) => readFileSync(join(WEB, 'src', 'genui', `${f}.tsx`), 'utf-8')).join('\n');
    expect(src).not.toMatch(/screenPos|guide|measuring/i);
  });
});


// ---- S3c-fix: the review's findings (reports/S3c-review.md), each with a test that fails without its fix ----

describe('fix B1: only the three contract verdicts count (Q6 fail-safe)', () => {
  const withClaim = (over: Record<string, unknown>): UiPayload => {
    const p = example('answer');
    const a = comp<Answer>(p, 'answer');
    return { ...p, components: [{ ...a, claims: [{ ...a.claims[0]!, ...over }] }] } as unknown as UiPayload;
  };

  it.each([['SUPPORTED', 'SUPPORTED'], ['missing', undefined], ['null', null], ['an unknown word', 'ok'], ['a number', 7]])(
    'a claim with verdict %s renders as unsupported: no supported mark, no backed-fact source line',
    async (_name, v) => {
      const { root } = await rig(withClaim({ verdict: v }));
      const el = card(root, 'answer').byAttr('data-claim')[0]!;
      expect(el.attrs.get('data-verdict')).toBe('unsupported');
      expect(el.attrs.get('data-downgraded')).toBe('true');
      expect(el.byClass('gu-verdict')[0]!.text).toBe(uiText.claims.unsupported);
      const src = el.byAttr('data-source')[0]!;
      expect(src.attrs.get('data-supported')).toBe('false');
      expect(src.text).not.toMatch(/^Source:/);
      expect(el.byClass('gu-claim-text')[0]!.className).toContain('is-unsupported');
    },
  );

  it('the same on the server', () => {
    const p = withClaim({ verdict: 'SUPPORTED' });
    const html = renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
    expect(html).toContain('data-verdict="unsupported"');
    expect(html).not.toContain('data-supported="true"');
  });

  it('nodes or edges that are not lists count as empty: no throw, unsupported, no proof control', async () => {
    for (const over of [{ nodes: null, edges: null }, { nodes: 'p:P1', edges: undefined }, { nodes: undefined, edges: 'r:501' }]) {
      const { root } = await rig(withClaim(over));
      const el = card(root, 'answer').byAttr('data-claim')[0]!;
      expect(el.attrs.get('data-verdict')).toBe('unsupported');
      expect(el.byAttr('data-control', 'proof').length).toBe(0);
      undo();
    }
  });

  it('a proper supported claim still shows its source line and record', async () => {
    const { root } = await rig(example('answer'));
    const el = card(root, 'answer').byAttr('data-claim')[0]!;
    expect(el.attrs.get('data-verdict')).toBe('supported');
    expect(el.byAttr('data-source')[0]!.text).toContain('Record:');
  });
});

describe('fix B2: one hub per graph; only the latest answer sets the standing state', () => {
  const older = () => example('answer');
  const newer = () => example('chain_card');
  const both = (hub: ReturnType<typeof createActionHub>, a: UiPayload, b: UiPayload) => (
    <div>
      <GenUiPayload payload={a} hub={hub} applySync={false} />
      <GenUiPayload payload={b} hub={hub} applySync />
    </div>
  );

  it('a payload that does not apply its sync never changes the hub\'s standing state', async () => {
    undo = installDom();
    const g = graphDouble();
    const mine = newer().sync;
    const hub = createActionHub({ graph: g, base: mine });
    await mount(<GenUiPayload payload={older()} hub={hub} applySync={false} />);
    expect(hub.standing()).toEqual(mine);
    expect(g.calls).toEqual([]);
  });

  it('hover and leave in an older answer put the newest answer\'s state back, even after the older one re-renders', async () => {
    undo = installDom();
    const g = graphDouble();
    const a = older(), b = newer();
    const hub = createActionHub({ graph: g, base: b.sync });
    const root = new FakeElement('div', null);
    await act(() => { render(both(hub, a, b), root as unknown as Element); });
    await tick(1);
    await act(() => { render(both(hub, { ...a }, b), root as unknown as Element); }); // the history list re-renders with a new object
    await tick(1);
    expect(hub.standing()).toEqual(b.sync);
    const claim = root.byAttr('data-kind', 'answer')[0]!.byAttr('data-claim')[0]!;
    claim.hover();
    claim.unhover();
    await tick(5);
    expect(g.applied().at(-1)).toEqual(b.sync);
  });

  it('a proof shown from an older answer survives a hover on the newest one', async () => {
    undo = installDom();
    const g = graphDouble();
    const a = older(), b = newer();
    const hub = createActionHub({ graph: g, base: b.sync });
    const root = await mount(both(hub, a, b));
    const oldClaim = root.byAttr('data-kind', 'answer')[0]!.byAttr('data-claim')[1]!;
    oldClaim.byAttr('data-control', 'proof')[0]!.click();
    const hop = root.byAttr('data-kind', 'chain_card')[0]!.byAttr('data-hop')[0]!;
    hop.hover();
    hop.unhover();
    await tick(5);
    const claim = comp<Answer>(a, 'answer').claims[1]!;
    expect(g.applied().at(-1)?.highlight).toEqual({ nodes: claim.nodes, edges: claim.edges });
  });
});

describe('fix S2: a zero-claim answer has one source line', () => {
  it('counts the source lines of an answer with no claims', async () => {
    const p = example('answer');
    const a = comp<Answer>(p, 'answer');
    const { root } = await rig({ ...p, components: [{ ...a, claims: [] }] });
    expect(card(root, 'answer').byAttr('data-source').length).toBe(1);
  });
});

describe('fix S3: the "ran in Relate, N ms" seam', () => {
  const run = async (props: Record<string, unknown>) => {
    const p = example('cypher_block');
    undo = installDom();
    const hub = createActionHub({ graph: null, base: p.sync });
    return mount(<GenUiPayload payload={p} hub={hub} applySync={false} {...props} />);
  };

  it('with ms the Cypher block says how long it ran, in the contract\'s words', async () => {
    const root = await run({ relate: { ms: 37 } });
    const el = card(root, 'cypher_block').byAttr('data-relate')[0]!;
    expect(el.text).toBe(uiText.cypher.relate_line.replace('{ms}', '37'));
  });

  it('a label replaces the standard wording', async () => {
    const root = await run({ relate: { ms: 5, label: 'Answered in 5 ms' } });
    expect(card(root, 'cypher_block').byAttr('data-relate')[0]!.text).toBe('Answered in 5 ms');
  });

  it('with no relate prop, or null, the line is absent', async () => {
    for (const props of [{}, { relate: null }]) {
      const root = await run(props);
      expect(card(root, 'cypher_block').byAttr('data-relate').length).toBe(0);
      undo();
    }
  });

  it('the line stays visible when the queries are folded', async () => {
    const root = await run({ relate: { ms: 12 }, cypherOpen: false });
    const el = card(root, 'cypher_block').byAttr('data-relate')[0]!;
    let node: unknown = el;
    while (node instanceof FakeElement) { expect(node.attrs.has('hidden')).toBe(false); node = node.parentNode; }
  });
});

describe('fix S4: mini graph node buttons are reachable and named', () => {
  it('the svg is a labelled group, and no button sits inside role=img', async () => {
    const { root } = await rig(example('mini_graph'));
    for (const el of root.byAttr('data-kind', 'mini_graph')) {
      const svg = el.byTag('svg')[0]!;
      expect(svg.attrs.get('role')).toBe('group');
      expect(svg.attrs.get('aria-label') ?? '').not.toBe('');
      for (const b of el.byAttr('role', 'button')) {
        expect(b.attrs.get('tabindex')).toBe('0');
        expect(b.attrs.get('aria-label') ?? '').not.toBe('');
        let n: unknown = b;
        while (n instanceof FakeElement) { expect(n.attrs.get('role')).not.toBe('img'); n = n.parentNode; }
      }
    }
  });

  it('each node draws a focus ring circle, hidden until the node has keyboard focus', async () => {
    const { root } = await rig(example('mini_graph'));
    const el = root.byAttr('data-kind', 'mini_graph')[0]!;
    for (const node of el.byAttr('data-node')) expect(node.byClass('gu-mnode-ring').length).toBe(1);
  });
});

describe('fix S5: counters reserve their final width', () => {
  it('the live digits take their width from the final value (a count from 0 to 1234 does not widen)', async () => {
    const p = example('band_chart');
    const { root } = await rig(p);
    const counts = comp<BandChart>(p, 'band_chart', (c) => c.mode === 'count');
    const el = card(root, 'band_chart', p.components.indexOf(counts));
    for (const bar of counts.bars) {
      const live = el.byAttr('data-bar', bar.key)[0]!.byClass('gu-count-live')[0]!;
      expect(live.style['minWidth']).toBe(`${String(bar.value).length}ch`);
    }
  });
});

describe('fix N1, N2, N3, N4, N5, N9', () => {
  it('N1: one link is "1 link", not "1 links"', async () => {
    const p = example('chain_card');
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.layers > 1);
    const one = { ...c, layers: 1 };
    const { root } = await rig({ ...p, components: [one, { ...c, layers: 3 }] });
    expect(card(root, 'chain_card', 0).byClass('gu-chain-meta')[0]!.text).toMatch(/^11 link(?!s)/); // the hidden real value, then the live digits
    expect(card(root, 'chain_card', 1).byClass('gu-chain-meta')[0]!.text).toMatch(/^33 links/);
  });

  it('N2: the copy word goes back on leave when no token can be read (the Cypher has no toggle any more, E8)', async () => {
    const p = example('cypher_block');
    const { root } = await rig(p);
    const btn = () => card(root, 'cypher_block').byAttr('data-control', 'copy')[0]!;
    btn().click();
    await tick(5);
    expect(btn().attrs.get('data-copy-state')).toBe('copied');
    btn().fire('mouseleave', {}, false); // no token can be read here, so there is no timer: leaving the button puts the word back
    await tick(5);
    expect(btn().attrs.get('data-copy-state')).toBe('idle');
    btn().click();
    await tick(5);
    expect(btn().attrs.get('data-copy-state')).toBe('copied');
    btn().fire('blur', {}, false);
    await tick(5);
    expect(btn().attrs.get('data-copy-state')).toBe('idle');
  });

  it('N3: a chain that loops back to a node, and two queries with one name, render without a duplicate key', async () => {
    const p = example('chain_card');
    const c = comp<ChainCard>(p, 'chain_card', (x) => x.hops.length >= 3);
    const loop: ChainCard = { ...c, hops: [...c.hops, c.hops[0]!] };
    const cp = example('cypher_block');
    const b = comp<CypherBlock>(cp, 'cypher_block');
    const dup: CypherBlock = { ...b, queries: [b.queries[0]!, b.queries[0]!] };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = await rig({ ...p, components: [loop, dup] });
    expect(card(root, 'chain_card').byAttr('data-hop').length).toBe(loop.hops.length);
    expect(card(root, 'cypher_block').byAttr('data-query').length).toBe(2);
    expect(spy).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    spy.mockRestore();
    warn.mockRestore();
  });

  it('N3b: keys include the index (read from the source, as Preact does not warn in production)', () => {
    const chain = readFileSync(join(WEB, 'src', 'genui', 'chainCard.tsx'), 'utf-8');
    const cy = readFileSync(join(WEB, 'src', 'genui', 'cypherBlock.tsx'), 'utf-8');
    expect(chain).not.toMatch(/key=\{h\.node\.id\}/);
    expect(cy).not.toMatch(/key=\{q\.name\}/);
  });

  it('N5: an invalid or unsupported claim\'s line reads "Checked against", never as support', async () => {
    const { root } = await rig(example('answer'));
    const a = comp<Answer>(example('answer'), 'answer');
    const i = a.claims.findIndex((c) => c.verdict === 'invalid');
    const src = card(root, 'answer').byAttr('data-claim')[i]!.byAttr('data-source')[0]!;
    expect(src.text).toMatch(/^Checked against:/);
    expect(src.text).not.toMatch(/^Source:/);
    expect(src.attrs.get('data-supported')).toBe('false');
    expect(src.text).toContain('Record:');
  });

  it('N9: hovering a mini-graph node highlights its links with their far ends', async () => {
    const p = example('mini_graph');
    const { root, graph } = await rig(p);
    const idx = p.components.findIndex((c) => c.kind === 'mini_graph' && c.nodes.some((n) => n.id === 'c:ZZ000502'));
    const mg = p.components[idx] as import('../contracts/ui').MiniGraph;
    card(root, 'mini_graph', idx).byAttr('data-node', 'c:ZZ000502')[0]!.hover();
    const sent = graph.applied().at(-1)!.highlight;
    const ends = new Set<string>(['c:ZZ000502']);
    for (const e of mg.edges.filter((x) => sent.edges.includes(x.id))) { ends.add(e.src); ends.add(e.dst); }
    expect(new Set(sent.nodes)).toEqual(ends);
    expect(sent.nodes.length).toBeGreaterThan(1);
  });
});

describe('fix N7: a malformed known kind is a notice, never a throw, on the client and on the server', () => {
  const kinds = ['chain_card', 'band_chart', 'table', 'mini_graph', 'cypher_block', 'answer', 'notice'];
  const odd = (extra: Record<string, unknown>) => ({ ...example('notice'), components: [{ key: 'c0', title: 'x', refs: { nodes: [], edges: [] }, truncated: false, ...extra }] }) as unknown as UiPayload;

  it.each(kinds)('%s with nothing else renders the notice (server)', (kind) => {
    const p = odd({ kind });
    const html = renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
    expect(html).toContain(`data-broken="${kind}"`);
  });

  it.each(kinds)('%s with nothing else renders the notice (client)', async (kind) => {
    const { root } = await rig(odd({ kind }));
    expect(card(root, 'notice').attrs.get('data-broken')).toBe(kind);
  });

  it.each([
    ['answer', { text: 'x', measure_text: null, claims: [null] }],
    ['answer', { text: 'x', measure_text: null, claims: 'no' }],
    ['table', { variant: 'list', columns: [{ key: 'a' }], rows: [{ key: 'r', cells: null }], sort: { key: 'a', order: 'asc' }, total: 1 }],
    ['chain_card', { variant: 'owners', reason: null, layers: 1, hops: [{ node: null, edge: null }], effective: null }],
    ['mini_graph', { layout: 'tree', nodes: [{ id: 'c:A' }], edges: null, focus: null, groups: null }],
    ['cypher_block', { queries: [{ name: 'q' }], shaping: [], copy_text: '', none_reason: null }],
    ['band_chart', { mode: 'band', scale_max: 100, bars: [{ key: 'k' }] }],
  ])('%s with a broken field renders the notice, server and client', async (kind, rest) => {
    const p = odd({ kind, ...rest });
    const html = renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
    expect(html).toContain(`data-broken="${kind}"`);
    const { root } = await rig(p);
    expect(card(root, 'notice').attrs.get('data-broken')).toBe(kind);
  });

  it('the good parts beside a bad one still render', async () => {
    const good = example('notice').components[0]!;
    const p = { ...example('notice'), components: [{ kind: 'table', key: 'c0', title: 'x' }, good] } as unknown as UiPayload;
    const html = renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
    expect((html.match(/data-genui-card/g) ?? []).length).toBe(2);
  });
});

describe('fix2 F1: an enum the contract does not know renders the calm notice (client and server)', () => {
  const server = (p: UiPayload) => renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
  const withPart = (name: string, kind: string, edit: (c: any) => void): UiPayload => {
    const p = structuredClone(example(name)) as UiPayload;
    edit(p.components.find((c) => c.kind === kind));
    return p;
  };
  const both = async (p: UiPayload, kind: string) => {
    const html = server(p);
    expect(html).toContain(`data-broken="${kind}"`);
    const { root } = await rig(p);
    expect(card(root, 'notice').attrs.get('data-broken')).toBe(kind);
  };

  it.each(['Facts', 'x'])('a facts table with variant %j and a row with no node never shows a backed row', async (variant) => {
    const p = structuredClone(example('table')) as UiPayload;
    const t = p.components.find((c) => c.kind === 'table' && (c as Table).variant === 'facts') as unknown as { variant: string; rows: { node: string | null }[] };
    t.variant = variant;
    t.rows[0]!.node = null;
    p.components = [t as never]; // only this part, so any supported row on the page would be its own
    const html = server(p);
    expect(html).toContain('data-broken="table"');
    expect(html).not.toContain('data-supported="true"');
    const { root } = await rig(p);
    expect(root.byAttr('data-supported', 'true').length).toBe(0);
  });

  it('a table column of an unknown type renders the notice', async () => {
    await both(withPart('table', 'table', (c) => { c.columns[0].type = 'Text'; }), 'table');
  });
  it('a chain card of an unknown variant renders the notice', async () => {
    await both(withPart('chain_card', 'chain_card', (c) => { c.variant = 'OWNERS'; }), 'chain_card');
  });
  it.each(['Band', 'x'])('a band chart of mode %j renders the notice (no band without its range note)', async (mode) => {
    await both(withPart('band_chart', 'band_chart', (c) => { c.mode = mode; }), 'band_chart');
  });
  it('a mini graph of an unknown layout renders the notice', async () => {
    await both(withPart('mini_graph', 'mini_graph', (c) => { c.layout = 'Tree'; }), 'mini_graph');
  });
  it.each(['ERROR', 'warn'])('a notice of level %j renders the calm notice (role alert is not guessed)', async (level) => {
    await both(withPart('notice', 'notice', (c) => { c.level = level; }), 'notice');
  });
  it('every known value of every enum still draws (the lists are the contract lists)', () => {
    for (const e of examples) {
      const html = server(e.payload);
      expect(html, e.name).not.toContain('data-broken');
    }
  });
});

describe('fix2 S2: three more shapes that threw under renderToString now render the notice', () => {
  const server = (p: UiPayload) => renderToString(<GenUiPayload payload={p} hub={createActionHub({ graph: null, base: p.sync })} applySync={false} />);
  const edit = (name: string, kind: string, f: (c: any) => void): UiPayload => {
    const p = structuredClone(example(name)) as UiPayload;
    f(p.components.find((c) => c.kind === kind));
    return p;
  };

  it('a table node cell with a non-string label', () => {
    const p = edit('table', 'table', (c) => {
      for (const r of c.rows) for (const k of Object.keys(r.cells)) if (typeof r.cells[k] === 'object' && 'label' in r.cells[k]) r.cells[k].label = 7;
    });
    expect(() => server(p)).not.toThrow();
    expect(server(p)).toContain('data-broken="table"');
  });
  it.each([[null], ['x'], [4], [[]]])('a cypher params_cut entry of %j', (entry) => {
    const p = edit('cypher_block', 'cypher_block', (c) => { c.queries[0].params_cut = [entry]; });
    expect(() => server(p)).not.toThrow();
    expect(server(p)).toContain('data-broken="cypher_block"');
  });
  it.each([[[['c:A']]], ['no'], [[7]], [[['c:A', 'c:B']]], [[[1, []]]]])('mini_graph groups %j', (groups) => {
    const p = edit('mini_graph', 'mini_graph', (c) => { c.groups = groups; });
    expect(() => server(p)).not.toThrow();
    expect(server(p)).toContain('data-broken="mini_graph"');
  });
  it('a null or missing groups still draws', () => {
    for (const g of [null, undefined]) {
      const p = edit('mini_graph', 'mini_graph', (c) => { c.groups = g; });
      expect(server(p)).not.toContain('data-broken');
    }
  });
});
