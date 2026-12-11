// The controller over a fake renderer: what the view tells the renderer when a new question arrives (B5 of the S3b review).
import { describe, expect, it } from 'vitest';
import { h } from 'preact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { createPageEngine } from '../relate/pageEngine';
import { WEB } from '../testing/contracts';
import type { GraphMarks } from './graphState';
import { indexGraph } from './logic';
import { clusterOrder, defaultFocus, focusNeighbourhood, type SizeStep } from './sizes';
import type { ViewPlan } from './relatePlan';
import { makeSyntheticGraph } from './testing/synthetic';
import type { GraphCounts, GraphView, RenderModel, Renderer, ViewSource } from './types';
import { createGraphView, PLAN_WAIT_MS } from './view';
import { renderToString } from 'preact-render-to-string';
import { GraphNotice, GraphPanel, stageSummary } from './GraphPanel';
import { DRAW_FAILED_NOTICE } from './fallback';

interface Fake extends Renderer { shows: RenderModel[]; marks: { marks: GraphMarks; animate: boolean }[]; log: string[] }
function fakeRenderer(): Fake {
  const f: Fake = {
    shows: [], marks: [], log: [],
    show(m) { f.shows.push(m); f.log.push('show'); },
    mark(marks, animate) { f.marks.push({ marks, animate }); f.log.push('mark'); },
    zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {},
  };
  return f;
}

async function setup(reduced = false, data = makeSyntheticGraph(3000, 5)) {
  const ix = indexGraph(data);
  const fake = fakeRenderer();
  const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => reduced });
  view.mount({} as HTMLElement);
  await new Promise((r) => setTimeout(r, 0));
  view.setData(data);
  return { data, ix, fake, view, order: clusterOrder(ix, data, defaultFocus(ix, data)) };
}

const syncOf = (nodes: string[], edges: string[], focus: string | null): Sync => ({ highlight: { nodes, edges }, glow: nodes, focus });
const lastMark = (f: Fake) => f.marks[f.marks.length - 1]!;
const litIds = (m: GraphMarks) => [...m.nodes].filter(([, v]) => v.mark === 'lit' || v.glow !== null).map(([id]) => id).sort();
const edgesOf = (ix: ReturnType<typeof indexGraph>, ids: string[]) => [...new Set(ids.flatMap((id) => (ix.incident.get(id) ?? []).map((e) => e.id)))].slice(0, 6);

it('1k #418: every demo suggestion brings all direct links, including the Ivy Media and Kestrel Brook loop', async () => {
  const data = JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'graph.json'), 'utf8')) as GraphData;
  const { ix, view, fake } = await setup(true, data);
  const result = await createPageEngine(data).whole!('suggest_companies', { k: 10 });
  const table = result.ui.components.find((component) => component.kind === 'table');
  expect(table?.rows).toHaveLength(10);
  const ivy = data.nodes.find((node) => node.text === 'Ivy Media Ltd')!.id;
  const kestrel = data.nodes.find((node) => node.text === 'Kestrel Brook Storage Ltd')!.id;
  const loop = data.edges.filter((edge) => (edge.src === ivy && edge.dst === kestrel) || (edge.src === kestrel && edge.dst === ivy));
  expect(loop).toHaveLength(2);
  const missing: string[] = [];
  view.setSize('1k');
  for (const { node } of table!.rows) {
    expect(node).toBeTruthy();
    view.apply(syncOf([node!], [], null));
    const drawn = fake.shows.at(-1)!;
    const ids = new Set(drawn.nodes.map((n) => n.id));
    const links = new Set(drawn.edges.map((e) => e.id));
    const incident = ix.incident.get(node!) ?? [];
    expect(incident.length).toBeGreaterThan(0);
    for (const edge of incident) {
      if (!links.has(edge.id) || !ids.has(edge.src) || !ids.has(edge.dst)) missing.push(`${node}: ${edge.id}`);
    }
    if (node === ivy) {
      expect(incident).toHaveLength(5);
      expect(links.has(loop[0]!.id) && links.has(loop[1]!.id) && ids.has(kestrel)).toBe(true);
    }
  }
  expect(table!.rows.some(({ node }) => node === ivy)).toBe(true);
  expect(missing).toEqual([]);
  view.destroy();
});

describe('a new question lights its chain, in order, in the step that is on screen (B5)', () => {
  it.each(['focus', '1k'] as const)('%s: every lit node brings all of its direct links and endpoints into the picture (#418)', async (step) => {
    const { fake, view, ix, order } = await setup();
    if (step === '1k') view.setSize('1k');
    const target = order[step === '1k' ? 1500 : 500]!;
    view.apply(syncOf([target], [], target));
    const model = fake.shows[fake.shows.length - 1]!;
    const ids = new Set(model.nodes.map((n) => n.id));
    const edges = new Set(model.edges.map((e) => e.id));
    for (const edge of ix.incident.get(target) ?? []) {
      expect(edges.has(edge.id), `${step} includes direct link ${edge.id}`).toBe(true);
      expect(ids.has(edge.src) && ids.has(edge.dst), `${step} includes endpoints of ${edge.id}`).toBe(true);
    }
  });

  it('Focus (the default step): a new focus redraws and then marks with animation on, holding every id of the sync', async () => {
    const { fake, view, ix, order } = await setup();
    expect(view.getSize()).toBe('focus');
    const target = order[500]!; // a node away from the first Focus
    const chain = [target, ...(ix.incident.get(target) ?? []).map((e) => (e.src === target ? e.dst : e.src))].slice(0, 4);
    fake.log.length = 0;
    view.apply(syncOf(chain, edgesOf(ix, chain), target));
    const last = lastMark(fake);
    expect(last.animate).toBe(true);
    expect(litIds(last.marks)).toEqual([...chain].sort());
    expect(last.marks.unknown.nodes).toEqual([]);
    expect(fake.log.indexOf('show')).toBeGreaterThanOrEqual(0); // the new Focus neighbourhood was drawn
    expect(fake.log[fake.log.length - 1]).toBe('mark'); // and the animated mark came after it
    expect(last.marks.glowOrder).toEqual(chain);
    expect(fake.shows[fake.shows.length - 1]!.nodes.some((n) => n.id === target)).toBe(true);
  });

  it('1k: answer nodes outside the shown 1,000 are added to the view and drawn, never silently missing', async () => {
    const { fake, view, ix, order, data } = await setup();
    view.setSize('1k');
    const shown = new Set(fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id));
    expect(shown.size).toBe(1000);
    const outside = order.slice(1500, 1503); // well past the first 1,000 of the stream
    expect(outside.every((id) => !shown.has(id))).toBe(true);
    const chain = [...outside, order[3]!];
    view.apply(syncOf(chain, edgesOf(ix, outside), outside[0]!));
    const model = fake.shows[fake.shows.length - 1]!;
    const ids = new Set(model.nodes.map((n) => n.id));
    for (const id of chain) expect(ids.has(id), `${id} is in the drawn view`).toBe(true);
    const last = lastMark(fake);
    expect(last.animate).toBe(true);
    expect(litIds(last.marks)).toEqual([...chain].sort());
    expect(last.marks.unknown.nodes).toEqual([]);
    expect(view.counts().shown.nodes).toBe(model.nodes.length);
    expect(model.nodes.length).toBeGreaterThanOrEqual(1000);
    expect(model.nodes.length).toBeLessThan(1000 + 20);
    void data;
  });

  it('1k: a new focus that is already in the shown set still animates the chain, and nothing is redrawn needlessly', async () => {
    const { fake, view, ix, order } = await setup();
    view.setSize('1k');
    const chain = order.slice(10, 14);
    const showsBefore = fake.shows.length;
    view.apply(syncOf(chain, edgesOf(ix, chain), chain[0]!));
    const last = lastMark(fake);
    expect(last.animate).toBe(true);
    expect(litIds(last.marks)).toEqual([...chain].sort());
    expect(fake.shows.length - showsBefore).toBeLessThanOrEqual(1);
  });

  it('10k and All: the same, a chain deep in the stream is drawn and lit', async () => {
    const { fake, view, ix, order } = await setup();
    view.setSize('10k');
    const chain = order.slice(2500, 2503);
    view.apply(syncOf(chain, edgesOf(ix, chain), chain[0]!));
    const last = lastMark(fake);
    expect(litIds(last.marks)).toEqual([...chain].sort());
    expect(last.animate).toBe(true);
  });

  it('reduced motion: the chain is marked at once (animate false) and still nothing is missing', async () => {
    const { fake, view, ix, order } = await setup(true);
    view.setSize('1k');
    const outside = order.slice(1600, 1602);
    view.apply(syncOf(outside, edgesOf(ix, outside), outside[0]!));
    const last = lastMark(fake);
    expect(last.animate).toBe(false);
    expect(litIds(last.marks)).toEqual([...outside].sort());
  });

  it('an id the data does not hold is reported as unknown, never invented into the view', async () => {
    const { fake, view } = await setup();
    view.apply(syncOf(['c:NOPE'], [], null));
    expect(lastMark(fake).marks.unknown.nodes).toEqual(['c:NOPE']);
    expect(fake.shows[fake.shows.length - 1]!.nodes.some((n) => n.id === 'c:NOPE')).toBe(false);
  });

  it('clearing the sync after a question keeps the view and drops the marks', async () => {
    const { fake, view, ix, order } = await setup();
    const chain = order.slice(5, 8);
    view.apply(syncOf(chain, edgesOf(ix, chain), null));
    view.apply({ highlight: { nodes: [], edges: [] }, glow: [], focus: null });
    expect(litIds(lastMark(fake).marks)).toEqual([]);
  });
});

describe('a question redraws once and its added nodes settle quietly (R1)', () => {
  it('an answer outside the view: one show, flagged quiet, then one animated mark; a size step is not quiet', async () => {
    const { fake, view, ix, order } = await setup();
    const outside = order.slice(900, 903);
    fake.log.length = 0;
    view.apply(syncOf(outside, edgesOf(ix, outside), null));
    expect(fake.log).toEqual(['show', 'mark']);
    expect(fake.shows[fake.shows.length - 1]!.quiet).toBe(true);
    view.setSize('1k');
    expect(fake.shows[fake.shows.length - 1]!.quiet).toBeFalsy();
  });

  it('a sync with a NEW focus springs into place: that show is not quiet (F3)', async () => {
    const { fake, view, ix, order } = await setup();
    const target = order[500]!; // a node away from the first Focus
    const chain = [target, ...(ix.incident.get(target) ?? []).map((e) => (e.src === target ? e.dst : e.src))].slice(0, 4);
    fake.log.length = 0;
    view.apply(syncOf(chain, edgesOf(ix, chain), target));
    expect(fake.log).toEqual(['show', 'mark']);
    expect(fake.shows[fake.shows.length - 1]!.quiet).toBeFalsy();
    // the same focus again, with an answer outside the view, is quiet as before
    const outside = order.slice(900, 903);
    view.apply(syncOf(outside, edgesOf(ix, outside), target));
    expect(fake.shows[fake.shows.length - 1]!.quiet).toBe(true);
  });

  it('GUARD (passes without the R1 fix too): an answer inside the view does not redraw at all', async () => {
    const { fake, view, ix, order } = await setup();
    const inside = order.slice(2, 5);
    fake.log.length = 0;
    view.apply(syncOf(inside, edgesOf(ix, inside), null));
    expect(fake.log).toEqual(['mark']);
  });
});

describe('OWNER-983: a light-only sync (a hover or keyboard focus on a report line) lights what is on screen and adds nothing', () => {
  const light = (s: Sync): Sync => ({ ...s, lightOnly: true });
  /** The report opened on `target` (a new picture: show, then mark), the state a hover meets. */
  async function opened() {
    const r = await setup();
    const target = r.order[500]!;
    const chain = [target, ...(r.ix.incident.get(target) ?? []).map((e) => (e.src === target ? e.dst : e.src))].slice(0, 4);
    const standing = syncOf(chain, edgesOf(r.ix, chain), target);
    r.view.apply(standing);
    return { ...r, target, standing };
  }

  it('a hover that names nodes outside the picture: no show, no node added, marks that keep the camera; leaving it the same; a full apply of the same names still adds them', async () => {
    const { fake, view, ix, order, target, standing } = await opened();
    const outside = order.slice(2900, 2903);
    const shown = view.counts().shown;
    const shows = fake.shows.length;
    fake.log.length = 0;
    view.apply(light(syncOf([target, ...outside], edgesOf(ix, outside), target)));
    expect(fake.log).toEqual(['mark']);
    expect(lastMark(fake).marks.keepCamera).toBe(true);
    expect(view.counts().shown).toEqual(shown);
    expect(fake.shows.length).toBe(shows);
    view.apply(light(standing));
    expect(fake.log).toEqual(['mark', 'mark']);
    expect(lastMark(fake).marks.keepCamera).toBe(true);
    expect(view.counts().shown).toEqual(shown);
    // control: the same names as a full apply are an answer, and are added
    view.apply(syncOf([target, ...outside], edgesOf(ix, outside), target));
    expect(fake.log.at(-2)).toBe('show');
    expect(fake.shows.at(-1)!.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(outside));
    expect(lastMark(fake).marks.keepCamera).toBeUndefined();
  });

  it('the picture stays the picking sync\'s: a size step drawn while a hover is on does not add the hover\'s nodes', async () => {
    const { fake, view, ix, order, target } = await opened();
    const outside = order.slice(2900, 2903);
    view.apply(light(syncOf([target, ...outside], edgesOf(ix, outside), target)));
    view.setSize('1k');
    const drawn = new Set(fake.shows.at(-1)!.nodes.map((n) => n.id));
    for (const id of outside) expect(drawn.has(id), `${id} is not in the 1k picture`).toBe(false);
  });

  it('a light-only sync with a new focus, or before any sync has picked the picture, is a full apply', async () => {
    const { fake, view, ix, order } = await setup();
    const outside = order.slice(900, 903);
    fake.log.length = 0;
    view.apply(light(syncOf(outside, edgesOf(ix, outside), null))); // nothing has picked the picture yet
    expect(fake.log).toEqual(['show', 'mark']);
    expect(lastMark(fake).marks.keepCamera).toBeUndefined();
    const other = order[500]!;
    fake.log.length = 0;
    view.apply(light(syncOf([other], [], other))); // a new focus: a new picture
    expect(fake.log).toEqual(['show', 'mark']);
    expect(lastMark(fake).marks.keepCamera).toBeUndefined();
  });
});

describe('OWNER-1018 P2-4: the view tells the page how many nodes the picture draws lit, so the text alternative can say it', () => {
  async function counted() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const seen: number[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false, onLit: (n) => seen.push(n) });
    view.mount({} as HTMLElement);
    await new Promise((r) => setTimeout(r, 0));
    view.setData(data);
    return { view, fake, ix, seen, order: clusterOrder(ix, data, defaultFocus(ix, data)) };
  }
  const chainAt = (ix: ReturnType<typeof indexGraph>, target: string) =>
    [target, ...(ix.incident.get(target) ?? []).map((e) => (e.src === target ? e.dst : e.src))].slice(0, 4);

  it('an answer that lights a chain: the count is the lit nodes of the marks the renderer was handed, and a name the picture lacks is not counted', async () => {
    const { view, fake, ix, seen, order } = await counted();
    const target = order[500]!;
    const chain = chainAt(ix, target);
    view.apply(syncOf(chain, edgesOf(ix, chain), target));
    expect(litIds(lastMark(fake).marks)).toHaveLength(chain.length);
    expect(seen.at(-1)).toBe(chain.length);
    view.apply(syncOf([...chain, 'c:NOT-IN-THE-DATA'], [], target));
    expect(seen.at(-1)).toBe(litIds(lastMark(fake).marks).length);
    expect(seen.at(-1)).toBe(chain.length);
  });

  it('what the first view lights is counted too, and an answer that lights nothing says none', async () => {
    const { view, fake, seen } = await counted();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(litIds(lastMark(fake).marks).length);
    view.apply(syncOf([], [], null));
    expect(seen.at(-1)).toBe(litIds(lastMark(fake).marks).length);
  });

  it('a hover or keyboard focus on a report line (light-only) leaves the count alone: it is the answer\'s, not the pointer\'s', async () => {
    const { view, ix, seen, order } = await counted();
    const target = order[500]!;
    const chain = chainAt(ix, target);
    view.apply(syncOf(chain, edgesOf(ix, chain), target));
    const standing = seen.length;
    view.apply({ ...syncOf([target], [], target), lightOnly: true });
    expect(seen).toHaveLength(standing);
    expect(seen.at(-1)).toBe(chain.length);
  });
});

describe('the view has no debug API (S10)', () => {
  it('GraphView exposes no debug()', async () => {
    const { view } = await setup();
    expect((view as unknown as { debug?: unknown }).debug).toBeUndefined();
    const keys: (keyof GraphView)[] = ['mount', 'setData', 'apply', 'zoomTo', 'screenPos', 'destroy', 'setSize', 'getSize', 'counts', 'zoomBy', 'fit'];
    for (const k of keys) expect(typeof view[k]).toBe('function');
  });
});

describe('the graph has a text alternative in WebGL mode (S11)', () => {
  /** A stage element that records every element the view makes beside the canvas (there are none: the list host went with the list switch). */
  function stage() {
    const host = { innerHTML: '', hidden: true, className: '', setAttribute() {}, removeAttribute() {}, remove() { host.removed = true; }, removed: false } as Record<string, unknown>;
    const created: string[] = [];
    const el = { ownerDocument: { createElement: (tag: string) => { created.push(tag); return host; } }, appendChild() {} } as unknown as HTMLElement;
    return { el, host, created };
  }
  async function webgl() {
    const data = makeSyntheticGraph(600, 2);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false });
    const s = stage();
    view.mount(s.el);
    await new Promise((r) => setTimeout(r, 0));
    view.setData(data);
    return { view, fake, host: s.host, created: s.created, data, ix };
  }

  it('OWNER-963: the view has no list switch (no asList, no setAsList); a WebGL view adds no list host beside the canvas', async () => {
    const { view, created } = await webgl();
    expect(view.mode).toBe('webgl');
    expect('asList' in view).toBe(false);
    expect('setAsList' in view).toBe(false);
    expect(created).toEqual([]);
  });

  it('with no WebGL the view is a list already: mode is list', () => {
    const el = { innerHTML: '', ownerDocument: undefined } as unknown as HTMLElement;
    const view = createGraphView({ probe: () => false });
    view.mount(el);
    expect(view.mode).toBe('list');
  });

  it('stageSummary names how much is shown and how many nodes of the answer are highlighted (S4)', () => {
    const counts = { loaded: { nodes: 10, edges: 9 }, shown: { nodes: 7, edges: 6 }, step: 'focus' as const };
    // OWNER-1018 P2-4: the count is what the picture draws lit (the view's onLit), not a sync the page may never have passed the panel
    expect(stageSummary(counts, 3)).toBe('Ownership graph: 7 of 10 shown, 3 highlighted');
    expect(stageSummary(counts, 0)).toBe('Ownership graph: 7 of 10 shown, none highlighted');
    expect(stageSummary({ ...counts, loaded: { nodes: 9600, edges: 5842 }, shown: { nodes: 1, edges: 0 } }, 0)).toBe('Ownership graph: 1 of 9,600 shown, none highlighted');
  });
});

describe('the notice from the renderer reaches the page (the frame loop guard)', () => {
  it('the view hands the renderer an onNotice that calls the page\'s, with the text and then null', async () => {
    const seen: (string | null)[] = [];
    let events: { onNotice?(t: string | null): void } = {};
    const view = createGraphView({ probe: () => true, loadRenderer: async () => (_el, ev) => { events = ev; return fakeRenderer(); }, onNotice: (t) => seen.push(t) });
    view.mount({} as HTMLElement);
    await new Promise((r) => setTimeout(r, 0));
    events.onNotice?.(DRAW_FAILED_NOTICE);
    events.onNotice?.(null);
    expect(seen).toEqual([DRAW_FAILED_NOTICE, null]);
  });

  it('the status region is there before any notice, and the text arrives inside the same node', () => {
    const before = renderToString(GraphNotice({ text: '' }));
    const after = renderToString(GraphNotice({ text: DRAW_FAILED_NOTICE }));
    const open = (h: string) => h.slice(0, h.indexOf('>') + 1);
    expect(before).toContain('role="status"');
    expect(before).not.toContain('could not be drawn');
    expect(open(after)).toBe(open(before)); // same element, same attributes
    expect(after).toBe(before.replace('></p>', `>${DRAW_FAILED_NOTICE}</p>`));
    // the panel mounts it with no notice set
    const panel = renderToString(h(GraphPanel, { data: null }));
    expect(panel).toContain('role="status"');
  });

  it('the notice component prints the text in a polite status region and nothing else', () => {
    const h = renderToString(GraphNotice({ text: DRAW_FAILED_NOTICE }));
    expect(h).toContain('role="status"');
    expect(h).toContain('This view could not be drawn here. Try a smaller size.');
  });
});

describe('R3a: with a source, Relate picks the ids and the page draws them (RELATE-DESIGN sec 3.2, Orbit Q4)', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const planOf = (focus: string, focusIds: string[], order: string[]): ViewPlan => ({ focus, focusIds, order, ms: 12, queries: 3, by: 'relate_tab' });
  /** A source that answers with `make(focus, step)` after `delay` ms (or rejects when make throws). */
  function source(make: (focus: string, step: SizeStep) => ViewPlan | null | Promise<ViewPlan | null>, delay = 5): ViewSource & { asked: [string, SizeStep][] } {
    const asked: [string, SizeStep][] = [];
    return {
      asked,
      plan: (focus, step) => { asked.push([focus, step]); return new Promise((res, rej) => setTimeout(() => { try { res(make(focus, step)); } catch (e) { rej(e); } }, delay)); },
    };
  }
  async function rig() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const seen: GraphCounts[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false, onCounts: (c) => seen.push(c) });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const home = defaultFocus(ix, data)!;
    const pageOrder = (f: string) => clusterOrder(ix, data, f);
    /** The plan the page itself would draw (what the equality test proves Relate returns). */
    const same = (f: string) => planOf(f, focusNeighbourhood(ix, f), pageOrder(f));
    const shownIds = () => fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id);
    return { data, ix, fake, seen, view, home, pageOrder, same, shownIds };
  }

  it('without a source the view is the page, as today: by page, the focus it centres on, no mismatch', async () => {
    const { view, home } = await rig();
    expect(view.counts()).toMatchObject({ by: 'page', focus: home, mismatches: 0 });
  });

  it('a step change waits for the plan and draws ITS ids: a planted extra id shows, by relate_tab, one show only', async () => {
    const { view, fake, ix, home, same, pageOrder, shownIds, seen } = await rig();
    const planted = pageOrder(home)[2000]!;
    view.setSource(source((f, step) => (step === '1k' ? planOf(f, focusNeighbourhood(ix, f), [planted, ...pageOrder(f).filter((x) => x !== planted)]) : same(f))));
    await wait(30);
    const before = fake.shows.length;
    view.setSize('1k');
    expect(fake.shows.length).toBe(before); // Relate first: nothing is drawn before the plan (or the 300 ms) is in
    await wait(30);
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()).toContain(planted);
    expect(shownIds()[0]).toBe(planted);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', focus: home, step: '1k' });
    expect(seen[seen.length - 1]).toMatchObject({ by: 'relate_tab', step: '1k' });
    // an answer inside that picture keeps it: no redraw back to the page ids
    const inside = shownIds().slice(1, 4);
    view.apply(syncOf(inside, [], null));
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()[0]).toBe(planted);
    expect(view.counts().by).toBe('relate_tab');
  });

  it('a new focus from an answer waits for its Focus plan: the planted id shows, then the chain is marked', async () => {
    const { view, fake, ix, pageOrder, home, same, shownIds } = await rig();
    const target = pageOrder(home)[500]!;
    const planted = pageOrder(home)[2500]!;
    const src = source((f) => (f === target ? planOf(f, [...focusNeighbourhood(ix, f), planted], pageOrder(f)) : same(f)));
    view.setSource(src);
    await wait(30);
    const chain = [target, ...(ix.incident.get(target) ?? []).map((e) => (e.src === target ? e.dst : e.src))].slice(0, 3);
    fake.log.length = 0;
    view.apply(syncOf(chain, edgesOf(ix, chain), target));
    await wait(30);
    expect(src.asked[src.asked.length - 1]).toEqual([target, 'focus']);
    expect(shownIds()).toContain(planted);
    expect(fake.log).toEqual(['show', 'mark']);
    expect(lastMark(fake).animate).toBe(true);
    expect(litIds(lastMark(fake).marks)).toEqual([...chain].sort());
    expect(view.counts()).toMatchObject({ by: 'relate_tab', focus: target });
  });

  it('a source slower than 300 ms: the page picture is drawn at 300 ms, by page, and the late plan changes nothing', async () => {
    const { view, fake, home, same, pageOrder, shownIds } = await rig();
    const planted = pageOrder(home)[2000]!;
    view.setSource(source((f) => planOf(f, same(f).focusIds, [planted, ...pageOrder(f)]), 450));
    await wait(500); // the ready check on setSource times out too (and a late answer is ignored)
    const before = fake.shows.length;
    view.setSize('1k');
    await wait(340);
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()).toEqual(pageOrder(home).slice(0, 1000));
    expect(view.counts()).toMatchObject({ by: 'page', step: '1k' });
    await wait(200);
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()).not.toContain(planted);
    expect(view.counts().by).toBe('page');
  });

  it('a plan for a stale focus, a plan with no ids for this step, a null plan and a failed source all give the page picture and by page', async () => {
    const synth = makeSyntheticGraph(3000, 5);
    const order0 = clusterOrder(indexGraph(synth), synth, defaultFocus(indexGraph(synth), synth));
    const planted = order0[2000]!;
    for (const make of [
      (_f: string) => planOf(order0[700]!, [order0[700]!, planted], [planted, ...order0]), // a whole plan, for another focus
      (f: string) => planOf(f, [f, planted], []), // Focus ids only: nothing for 1k
      () => null,
      () => { throw new Error('busy'); },
    ]) {
      const { view, home, pageOrder, shownIds } = await rig();
      view.setSource(source(make as (f: string, s: SizeStep) => ViewPlan | null));
      view.setSize('1k');
      await wait(30);
      expect(shownIds()).toEqual(pageOrder(home).slice(0, 1000));
      expect(view.counts()).toMatchObject({ by: 'page', focus: home });
    }
  });

  it('a plan for a step that is no longer asked is not drawn: two quick steps give one show, of the second', async () => {
    const { view, fake, home, same, shownIds } = await rig();
    const src = source((f) => same(f), 40);
    view.setSource(src);
    await wait(60);
    const before = fake.shows.length;
    const asked = src.asked.length;
    view.setSize('1k');
    view.setSize('10k');
    await wait(150);
    expect(src.asked.slice(asked)).toEqual([[home, '10k']]); // the moot request does not even ask
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()).toHaveLength(3000);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '10k', focus: home });
  });

  it('Relate gets ready after the first paint with the same ids: no redraw, the counts say relate_tab', async () => {
    const { view, fake, same, seen, home } = await rig();
    const before = fake.shows.length;
    const counted = seen.length;
    view.setSource(source((f) => same(f)));
    await wait(30);
    expect(fake.shows.length).toBe(before);
    expect(fake.marks.length).toBeGreaterThan(0);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', focus: home, mismatches: 0 });
    expect(seen.length).toBe(counted + 1);
    expect(seen[seen.length - 1]!.by).toBe('relate_tab');
  });

  it('TRAIN1-RED-FIX: the check of the picture on screen waits for a slow plan (a starved main thread, past 300 ms): it never draws, so the line still says relate_tab', async () => {
    const { view, fake, same, home } = await rig();
    const before = fake.shows.length;
    view.setSource(source((f) => same(f), PLAN_WAIT_MS + 150));
    await wait(PLAN_WAIT_MS + 300);
    expect(fake.shows.length).toBe(before);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', focus: home, mismatches: 0 });
  });

  it('Relate gets ready with different ids: the page picture stays, by page, and the local mismatch count goes up', async () => {
    const { view, fake, ix, same, home, pageOrder } = await rig();
    const before = fake.shows.length;
    view.setSource(source((f) => planOf(f, [...focusNeighbourhood(ix, f), pageOrder(home)[2000]!], pageOrder(f))));
    await wait(30);
    expect(fake.shows.length).toBe(before);
    expect(view.counts()).toMatchObject({ by: 'page', mismatches: 1 });
    void same;
  });

  it('waits for a source handed in before the renderer to plan the first picture', async () => {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const view = createGraphView({ probe: () => true, loadRenderer: async () => { await wait(10); return () => fake; }, reducedMotion: () => false });
    let release: (() => void) | undefined;
    view.setSource(source(async (f) => {
      await new Promise<void>((resolve) => { release = resolve; });
      return planOf(f, focusNeighbourhood(ix, f), clusterOrder(ix, data, f));
    }));
    view.setData(data);
    view.mount({} as HTMLElement);
    await wait(50);
    expect(fake.shows).toHaveLength(0);
    expect(release).toBeTypeOf('function');
    release!();
    await view.ready;
    expect(fake.shows).toHaveLength(1);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', focus: defaultFocus(ix, data) });
  });

  it('the source taken away (Relate failed): back to by page', async () => {
    const { view, same } = await rig();
    view.setSource(source((f) => same(f)));
    await wait(30);
    expect(view.counts().by).toBe('relate_tab');
    view.setSource(null);
    expect(view.counts().by).toBe('page');
  });
});

describe('R3a fix1: where by comes from (the R3a review, appendix A: plants R1 to R5 and R9)', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const planOf = (focus: string, focusIds: string[], order: string[]): ViewPlan => ({ focus, focusIds, order, ms: 12, queries: 3, by: 'relate_tab' });
  const src = (make: (f: string, s: SizeStep) => ViewPlan | null, delay: (s: SizeStep) => number): ViewSource => ({
    plan: (f, s) => new Promise((res) => setTimeout(() => res(make(f, s)), delay(s))),
  });
  async function rig() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const home = defaultFocus(ix, data)!;
    const same = (f: string) => planOf(f, focusNeighbourhood(ix, f), clusterOrder(ix, data, f));
    const shownIds = () => fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id);
    return { data, ix, fake, view, home, same, shownIds };
  }

  it('T1 (R1/R4): after a relate_tab Focus picture, a step waiting for its plan reads page, and an answer during the wait does not reuse the Focus plan', async () => {
    const { view, same, ix, data, home } = await rig();
    view.setSource(src((f) => same(f), (s) => (s === 'focus' ? 5 : 200)));
    await wait(30);
    expect(view.counts().by).toBe('relate_tab');
    view.setSize('1k');
    expect(view.counts().by).toBe('page');
    const far = clusterOrder(ix, data, home).slice(1500, 1503);
    view.apply(syncOf(far, [], null));
    expect(view.counts().by).toBe('page');
    await wait(260);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k' });
  });

  it('T2 (R2): source removed after a relate_tab picture; coming back to that step later draws the page, not the old plan', async () => {
    const { view, same, home, ix, shownIds } = await rig();
    view.setSource(src((f) => same(f), () => 5));
    await wait(30);
    expect(view.counts().by).toBe('relate_tab');
    view.setSource(null);
    view.setSize('1k');
    view.setSize('focus');
    expect(view.counts().by).toBe('page');
    expect(shownIds()).toEqual(focusNeighbourhood(ix, home));
  });

  it('T3 (R3): new data never draws from a plan taken on the old data', async () => {
    const { view, same } = await rig();
    view.setSource(src((f) => same(f), () => 50));
    await wait(80);
    expect(view.counts().by).toBe('relate_tab');
    view.setData(makeSyntheticGraph(3000, 5));
    expect(view.counts().by).toBe('page');
  });

  it('T4 (R5): an ask in flight when the source is taken away draws the page', async () => {
    const { view, same, ix, data, home, shownIds } = await rig();
    const order = clusterOrder(ix, data, home);
    const planted = order[2500]!;
    view.setSource(src((f, s) => (s === '1k' ? planOf(f, focusNeighbourhood(ix, f), [planted, ...order.filter((x) => x !== planted)]) : same(f)), (s) => (s === 'focus' ? 5 : 100)));
    await wait(30);
    view.setSize('1k');
    await wait(20);
    view.setSource(null);
    await wait(150);
    expect(shownIds()).not.toContain(planted);
    expect(view.counts().by).toBe('page');
  });

  it('T5 (R9): a verify in flight when the source is taken away leaves page', async () => {
    const { view, same } = await rig();
    view.setSource(src((f) => same(f), () => 100));
    await wait(20);
    view.setSource(null);
    await wait(150);
    expect(view.counts().by).toBe('page');
  });
});

describe('R3a fix1: counts() carries the time of the plan behind the picture, only while by is relate_tab (Orbit)', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const planOf = (focus: string, focusIds: string[], order: string[], ms: number, queries = 3, reads?: 'ran' | 'cached'): ViewPlan =>
    ({ focus, focusIds, order, ms, queries, ...(reads ? { reads } : {}), by: 'relate_tab' });
  const src = (make: (f: string, s: SizeStep) => ViewPlan | null, delay: (s: SizeStep) => number = () => 5): ViewSource => ({
    plan: (f, s) => new Promise((res, rej) => setTimeout(() => { try { res(make(f, s)); } catch (e) { rej(e); } }, delay(s))),
  });
  async function rig() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const seen: GraphCounts[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false, onCounts: (c) => seen.push(c) });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const home = defaultFocus(ix, data)!;
    const order = (f: string) => clusterOrder(ix, data, f);
    /** The page's own ids as a plan with this time (what the equality test proves Relate returns). */
    const same = (f: string, ms: number, queries = 3, reads?: 'ran' | 'cached') => planOf(f, focusNeighbourhood(ix, f), order(f), ms, queries, reads);
    const shownIds = () => fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id);
    return { data, ix, fake, seen, view, home, order, same, shownIds };
  }
  const timeOf = (c: GraphCounts) => ({ ms: c.ms, queries: c.queries, reads: c.reads });
  const NONE = { ms: undefined, queries: undefined, reads: undefined };
  /** No counts the view handed out says page with a time, and none carries one of the planted times. */
  const clean = (seen: GraphCounts[], planted: number[]) => {
    for (const c of seen) {
      if (c.by !== 'relate_tab') expect(timeOf(c)).toEqual(NONE);
      expect(planted).not.toContain(c.ms);
    }
  };

  it('relate_tab: counts() and onCounts carry the ms, queries and reads of the plan on screen, per picture', async () => {
    const { view, same, seen, home } = await rig();
    view.setSource(src((f, s) => (s === 'focus' ? same(f, 12, 3) : same(f, 40, 5, 'cached'))));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: 'focus', focus: home, ms: 12, queries: 3 });
    expect(view.counts().reads).toBeUndefined();
    expect(seen[seen.length - 1]).toMatchObject({ by: 'relate_tab', ms: 12, queries: 3 });
    view.setSize('1k');
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', ms: 40, queries: 5, reads: 'cached' });
    expect(seen[seen.length - 1]).toMatchObject({ by: 'relate_tab', step: '1k', ms: 40, queries: 5, reads: 'cached' });
  });

  it('a step waiting for its plan, then a stale-focus, null or failed plan: page and no time, never the Focus picture\'s 12 (planted stale timing)', async () => {
    for (const bad of [
      (f: string, o: (x: string) => string[]) => planOf(o(f)[700]!, [o(f)[700]!], o(o(f)[700]!), 777), // a whole plan, for another focus
      () => null,
      () => { throw new Error('busy'); },
    ]) {
      const { view, same, seen, order } = await rig();
      view.setSource(src((f, s) => (s === 'focus' ? same(f, 12) : bad(f, order)), (s) => (s === 'focus' ? 5 : 60)));
      await wait(30);
      expect(view.counts()).toMatchObject({ by: 'relate_tab', ms: 12 });
      view.setSize('1k');
      expect(view.counts()).toMatchObject({ by: 'page', step: '1k' }); // still waiting: the Focus plan's time is not this step's
      expect(timeOf(view.counts())).toEqual(NONE);
      await wait(100);
      expect(view.counts()).toMatchObject({ by: 'page', step: '1k' });
      expect(timeOf(view.counts())).toEqual(NONE);
      clean(seen, [777]);
    }
  });

  it('a late plan (past 300 ms) is dropped with its time: the page picture has none, and the next relate_tab picture shows its own, never 999', async () => {
    const { view, same, seen } = await rig();
    view.setSource(src((f, s) => (s === 'focus' ? same(f, 12) : same(f, 999)), (s) => (s === 'focus' ? 5 : 450)));
    await wait(30);
    view.setSize('1k');
    await wait(340);
    expect(view.counts()).toMatchObject({ by: 'page', step: '1k' });
    expect(timeOf(view.counts())).toEqual(NONE);
    view.setSize('focus'); // the 1k plan lands while this Focus picture is relate_tab
    await wait(200);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: 'focus', ms: 12 });
    clean(seen, [999]);
  });

  it('the picture moves on or Relate goes: a relate_tab picture with ms 12, then setSource(null), then a new source with equal ids gives ITS time', async () => {
    const { view, same, seen, ix } = await rig();
    view.setSource(src((f) => same(f, 12)));
    await wait(30);
    expect(view.counts().ms).toBe(12);
    view.setSource(null);
    expect(view.counts()).toMatchObject({ by: 'page' });
    expect(timeOf(view.counts())).toEqual(NONE);
    expect(timeOf(seen[seen.length - 1]!)).toEqual(NONE);
    view.setSource(src((f) => same(f, 7, 2)));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', ms: 7, queries: 2 });
    view.setSource(src((f) => planOf(f, [...focusNeighbourhood(ix, f)].reverse().slice(1), [], 55)));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'page', mismatches: 1 }); // other ids: the page picture stays, no Relate time
    expect(timeOf(view.counts())).toEqual(NONE);
    clean(seen, [55]);
  });

  it('SHOULD-1: a plan naming ids the page lacks is no plan: the page picture, by page, no time, one mismatch (Focus and 1k, on a step and on a check)', async () => {
    const { view, home, ix, order, shownIds, seen } = await rig();
    const before = view.counts().mismatches!;
    // a check on the picture on screen: only unknown Focus ids
    view.setSource(src((f, s) => (s === 'focus' ? planOf(f, ['zz:none-1', 'zz:none-2'], order(f), 31) : planOf(f, focusNeighbourhood(ix, f), ['zz:none-3', ...order(f)], 32))));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'page', mismatches: before + 1 });
    expect(shownIds()).toEqual(focusNeighbourhood(ix, home));
    // a step whose order names an id the page lacks: the page's 1k, not a short or shifted one
    view.setSize('1k');
    await wait(30);
    expect(shownIds()).toEqual(order(home).slice(0, 1000));
    expect(view.counts()).toMatchObject({ by: 'page', step: '1k', mismatches: before + 2 });
    expect(timeOf(view.counts())).toEqual(NONE);
    // a new focus whose Focus ids are partly unknown: page
    const target = order(home)[500]!;
    view.setSource(src((f) => planOf(f, [...focusNeighbourhood(ix, f), 'zz:none-4'], order(f), 33)));
    view.setSize('focus');
    view.apply(syncOf([target], [], target));
    await wait(60);
    expect(shownIds()).toEqual(focusNeighbourhood(ix, target));
    expect(view.counts()).toMatchObject({ by: 'page', focus: target });
    expect(view.counts().mismatches).toBeGreaterThanOrEqual(before + 3);
    clean(seen, [31, 32, 33]);
  });

  it('SHOULD-2: a superseded request stops waiting at once: two quick steps on a source that never answers draw the second at about 300 ms, not 600', async () => {
    const { view, fake, order, home, shownIds } = await rig();
    view.setSource({ plan: () => new Promise<ViewPlan | null>(() => {}) });
    await wait(330); // the check on setSource times out
    const before = fake.shows.length;
    view.setSize('1k');
    await wait(50);
    view.setSize('10k');
    await wait(400); // 50 + 300 ms with the fix; 300 + 300 ms without it
    expect(fake.shows.length).toBe(before + 1);
    expect(shownIds()).toEqual(order(home).slice(0, 3000));
    expect(view.counts()).toMatchObject({ by: 'page', step: '10k' });
  });
});

describe('R3b: the view side of the graph line (picked, destroy, and the two R3a re-check test gaps)', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const planOf = (focus: string, focusIds: string[], order: string[], ms = 12, queries = 3, reads?: 'ran' | 'cached'): ViewPlan =>
    ({ focus, focusIds, order, ms, queries, ...(reads ? { reads } : {}), by: 'relate_tab' });
  const src = (make: (f: string, s: SizeStep) => ViewPlan | null, delay: (s: SizeStep) => number = () => 5): ViewSource => ({
    plan: (f, s) => new Promise((res, rej) => setTimeout(() => { try { res(make(f, s)); } catch (e) { rej(e); } }, delay(s))),
  });
  async function rig() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const fake = fakeRenderer();
    const seen: GraphCounts[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => false, onCounts: (c) => seen.push(c) });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const home = defaultFocus(ix, data)!;
    const order = (f: string) => clusterOrder(ix, data, f);
    const same = (f: string, ms = 12, queries = 3, reads?: 'ran' | 'cached') => planOf(f, focusNeighbourhood(ix, f), order(f), ms, queries, reads);
    const shownIds = () => fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id);
    return { data, ix, fake, seen, view, home, order, same, shownIds };
  }

  it('picked: with relate_tab, the plan\'s own count of the nodes on screen (Focus ids, or the step\'s prefix of the order); an answer\'s added nodes are not in it; absent with page', async () => {
    const { view, ix, home, order, seen } = await rig();
    expect(view.counts().picked).toBeUndefined();
    const focusIds = focusNeighbourhood(ix, home);
    view.setSource(src((f, s) => (s === 'focus' ? planOf(f, focusNeighbourhood(ix, f), [], 12, 3) : planOf(f, focusNeighbourhood(ix, f), order(f), 40, 5, 'cached'))));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: 'focus', picked: focusIds.length });
    expect(seen[seen.length - 1]).toMatchObject({ by: 'relate_tab', picked: focusIds.length });
    // an answer that names nodes far from the Focus picture: they are added (shown grows), picked stays the plan's
    const far = order(home).slice(1500, 1503);
    view.apply(syncOf(far, [], null));
    await wait(10);
    const wanted = new Set(focusIds);
    for (const id of far) {
      wanted.add(id);
      for (const e of ix.incident.get(id) ?? []) wanted.add(e.src === id ? e.dst : e.src);
    }
    expect(view.counts().shown.nodes).toBe(wanted.size);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', picked: focusIds.length });
    view.apply(syncOf([], [], null));
    view.setSize('1k');
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', picked: 1000, reads: 'cached' });
    view.setSource(null);
    expect(view.counts().by).toBe('page');
    expect(view.counts().picked).toBeUndefined();
    for (const c of seen) if (c.by !== 'relate_tab') expect(c.picked).toBeUndefined();
  });

  it('NIT-2: after destroy, counts() never says relate_tab or carries a time, even if setData or setSource is called on the dead view', async () => {
    const { view, same, data } = await rig();
    view.setSource(src((f) => same(f, 12)));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', ms: 12 });
    view.destroy();
    expect(view.counts().by).toBe('page');
    expect(view.counts().ms).toBeUndefined();
    expect(view.counts().picked).toBeUndefined();
    view.setData(data);
    view.setSource(src((f) => same(f, 13)));
    await wait(30);
    expect(view.counts().by).toBe('page');
    expect(view.counts().ms).toBeUndefined();
  });

  it('SHOULD-A (plant S1c): a check plan with the page\'s Focus ids plus one the page lacks is no plan: page, one mismatch, no time', async () => {
    const { view, ix, home, shownIds } = await rig();
    const before = view.counts().mismatches!;
    view.setSource(src((f) => planOf(f, [...focusNeighbourhood(ix, f), 'zz:none-5'], [], 34)));
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'page', mismatches: before + 1 });
    expect(view.counts().ms).toBeUndefined();
    expect(shownIds()).toEqual(focusNeighbourhood(ix, home));
  });

  it('NIT-1 (plant S2b): new data ends the check in flight on the old data, so the check on the new data is not held up to 300 ms', async () => {
    const { view, data, ix } = await rig();
    let calls = 0;
    // the first check (old data) never answers; every later one answers at once with the page's own ids
    view.setSource({ plan: (f) => (calls++ === 0 ? new Promise<ViewPlan | null>(() => {}) : Promise.resolve(planOf(f, focusNeighbourhood(ix, f), [], 9, 2))) });
    await wait(20);
    view.setData({ ...data, nodes: [...data.nodes] }); // new data: the old check is moot
    await wait(120); // with the fix the new check answers in a few ms; without it, it waits behind the old one until 300 ms
    expect(calls).toBe(2);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', ms: 9 });
  });
});

describe('R3b fix2: picked on the maintainer-only steps (the R3b review, SHOULD-1, plant Q1)', () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  it('on 10k and All, picked is the plan\'s whole prefix for that step, so the page never counts itself as having added nodes', async () => {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fakeRenderer(), reducedMotion: () => false });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const plan = (f: string, s: SizeStep): ViewPlan => ({
      by: 'relate_tab', focus: f, focusIds: focusNeighbourhood(ix, f), order: s === 'focus' ? [] : clusterOrder(ix, data, f), ms: 9, queries: 3,
      ...(s === 'focus' ? {} : { reads: 'cached' as const }),
    });
    const src: ViewSource = { plan: (f, s) => Promise.resolve(plan(f, s)) };
    view.setSource(src);
    await wait(30);
    for (const step of ['10k', 'all'] as const) {
      view.setSize(step);
      await wait(40);
      const c = view.counts();
      expect(c).toMatchObject({ by: 'relate_tab', step });
      expect(c.shown.nodes).toBeGreaterThan(1000);
      expect(c.picked).toBe(c.shown.nodes);
      expect(c.addedNeighbours).toBe(0);
    }
  });
});

it('BACK-951: the view reads the framing of its centre (zoom, and where the centre node is on the stage) and hands one to hold; with no renderer camera it reads null', async () => {
  const { fake, view, ix, data } = await setup(true);
  const held: unknown[] = [];
  expect(view.cameraHold?.()).toBeNull(); // the fake renderer has no camera (as the list has none)
  const centre = defaultFocus(ix, data);
  Object.assign(fake, { camera: () => ({ x: 0, y: 0, ratio: 0.5, angle: 0 }), screenPos: (id: string) => (id === centre ? { x: 120, y: 80 } : null), holdCamera: (h: unknown) => { held.push(h); } });
  expect(view.cameraHold?.()).toEqual({ focus: centre, ratio: 0.5, x: 120, y: 80 });
  view.holdCamera?.({ focus: 'c:X', ratio: 0.5, x: 1, y: 2 });
  expect(held).toEqual([{ focus: 'c:X', ratio: 0.5, x: 1, y: 2 }]);
});
