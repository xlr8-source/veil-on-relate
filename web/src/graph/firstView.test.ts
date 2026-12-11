// FX0d item 3 (Orbit FX0c rulings): the first view was 11 grey nodes, with no sign of the company or the chain. Now, while nothing is asked,
// the Focus view marks the company it centres with the asked ring (G2: the ring the hero draws round its company, a 2 px ring in the chain
// colour round the company's disc) and lights its owners chain up to the top owner: exactly what the Without AI Owners answer for that
// company lights. It is drawn still (never animated), so reduced motion changes nothing. The first answer replaces it, and leaving that
// answer goes dark as before; another centre shows no first-view marks. The whole set (the 1k step, where Explore opens since D-61) shows them
// too, so the story is there before any question (Orbit, FIX-EXPLORE-WHOLE); the other steps and every other centre stay as they were.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip, Sync } from '../contracts/ui';
import { createPageEngine } from '../relate/pageEngine';
import { templateById } from '../relate/templates';
import { WEB, readJson } from '../testing/contracts';
import { EMPTY_SYNC, type GraphMarks } from './graphState';
import { indexGraph } from './logic';
import { defaultFocus, firstView, firstViewSync, selectView } from './sizes';
import { FALLBACK_THEME } from './theme';
import type { RenderModel, Renderer } from './types';
import { ASKED_RING, NO_HOVER, edgeAttrs, nodeAttrs } from './visuals';
import { createGraphView } from './view';

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const LAYERS = templateById('owners')!.fields.find((f) => f.type === 'int')!.default!;
const sorted = (xs: Iterable<string>) => [...xs].sort();
const lit = (m: GraphMarks) => sorted([...m.nodes].filter(([, v]) => v.mark === 'lit').map(([k]) => k));
const litEdges = (m: GraphMarks) => sorted([...m.edges].filter(([, v]) => v.mark === 'lit').map(([k]) => k));
const named = (m: GraphMarks) => m.askedNameOnly === true;
const marked = (m: GraphMarks) => lit(m).length > 0 || litEdges(m).length > 0 || (m.asked ?? null) !== null;

async function ownersAnswer(g: GraphData, company: string): Promise<Sync> {
  return (await createPageEngine(g).run('owners', { company, n: LAYERS })).ui.sync;
}

describe('the first view\'s marks: the Owners answer of the company Focus starts on', () => {
  it('demo world: Eddy Park Health Ltd ringed, its owners chain lit to the top owner, the same nodes and links its Owners answer lights', async () => {
    const ix = indexGraph(demo);
    const f = defaultFocus(ix, demo)!;
    expect(ix.nodes.get(f)!.text).toBe('Eddy Park Health Ltd');
    const s = firstViewSync(ix, demo)!;
    const answer = await ownersAnswer(demo, f);
    expect(s.focus).toBe(f);
    expect(s.glow).toEqual([]);
    expect(sorted(s.highlight.nodes)).toEqual(sorted(answer.highlight.nodes));
    expect(sorted(s.highlight.edges)).toEqual(sorted(answer.highlight.edges));
    expect(answer.focus).toBe(f);
    // the chain: the company, its 6 holding companies and the top owner (7 layers), every link between them
    expect(s.highlight.nodes.length).toBe(8);
    expect(s.highlight.edges.length).toBe(7);
    expect(s.highlight.nodes).toContain(f);
    const top = s.highlight.nodes.find((id) => !demo.edges.some((e) => e.type === 'CONTROLS' && e.dst === id));
    expect(top).toBeDefined();
    expect(ix.nodes.get(top!)!.text).toBe('Amara H.');
  });

  let r = 0;
  const co = (id: string): NodeChip => ({ id, label: 'Company', text: `Co ${id}`, sub: id.slice(2), badge: null });
  const person = (id: string): NodeChip => ({ id, label: 'Person', text: `P ${id}`, sub: null, badge: null });
  const officer = (src: string, dst: string): EdgeChip => ({ id: `o:${r++}`, type: 'OFFICER_OF', src, dst, lo: null, hi: null, text: null });

  it('a world where no Owners question answers: the company Focus starts on is ringed, nothing is lit (no chain to light)', () => {
    const g: GraphData = { nodes: [co('c:A'), co('c:B'), person('p:X')], edges: [officer('p:X', 'c:A'), officer('p:X', 'c:B'), officer('p:X', 'c:A')], layout: {} };
    const ix = indexGraph(g);
    expect(firstViewSync(ix, g)).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: defaultFocus(ix, g) });
    expect(ix.nodes.get(defaultFocus(ix, g)!)!.label).toBe('Company');
  });

  it('a world with no company at all: no marks (a person is never ringed as the company)', () => {
    const g: GraphData = { nodes: [person('p:X'), person('p:Y')], edges: [officer('p:X', 'p:Y')], layout: {} };
    expect(firstViewSync(indexGraph(g), g)).toBeNull();
  });

  // R2 item 1: the run line says what the ring and the lit chain are, in the chips' own words (runLine.ts ringedLine)
  const own = (src: string, dst: string): EdgeChip => ({ id: `r:${r++}`, type: 'CONTROLS', src, dst, lo: 7500, hi: 10000, text: '75 percent or more' });
  const chainOf = (g: GraphData) => firstView(indexGraph(g), g)?.ringed ?? null;

  it('the ringed summary on the demo world: the company, the top owner of its lit chain, and the links of that chain, as the chips state them', () => {
    const ix = indexGraph(demo);
    const fv = firstView(ix, demo)!;
    expect(fv.sync).toEqual(firstViewSync(ix, demo));
    expect(fv.ringed).toEqual({ company: 'Eddy Park Health Ltd', owner: 'Amara H.', links: 7 });
    // the chain is a single line here: its links are exactly the lit links
    expect(fv.ringed!.links).toBe(fv.sync.highlight.edges.length);
  });

  it('one owner, one link: the summary says 1 link of its top owner', () => {
    const g: GraphData = { nodes: [co('c:A'), person('p:X')], edges: [own('p:X', 'c:A')], layout: {} };
    expect(chainOf(g)).toEqual({ company: 'Co c:A', owner: 'P p:X', links: 1 });
  });

  it('a chain through holding companies: the top owner at the end, the links counted from the company', () => {
    const g: GraphData = { nodes: [co('c:A'), co('c:B'), co('c:C'), person('p:X')], edges: [own('c:B', 'c:A'), own('c:C', 'c:B'), own('p:X', 'c:C')], layout: {} };
    expect(chainOf(g)).toEqual({ company: 'Co c:A', owner: 'P p:X', links: 3 });
  });

  it('a company with two owners at different depths: the sentence is about its longest lit chain, a true chain from the company to that owner', () => {
    const g: GraphData = { nodes: [co('c:A'), co('c:B'), person('p:X'), person('p:Y')], edges: [own('p:Y', 'c:A'), own('c:B', 'c:A'), own('p:X', 'c:B')], layout: {} };
    const ringed = chainOf(g)!;
    expect(ringed).toEqual({ company: 'Co c:A', owner: 'P p:X', links: 2 });
    // true of the picture: that owner's chain is lit, link for link
    const lit = firstView(indexGraph(g), g)!.sync.highlight;
    expect(lit.nodes).toEqual(expect.arrayContaining(['c:A', 'c:B', 'p:X']));
    expect(lit.edges.length).toBeGreaterThanOrEqual(ringed.links);
  });

  it('no chain (no owner to follow): ringed is null, so the run line says nothing of one; a world with no company has no first view at all', () => {
    const g: GraphData = { nodes: [co('c:A'), co('c:B'), person('p:X')], edges: [officer('p:X', 'c:A'), officer('p:X', 'c:B')], layout: {} };
    expect(firstView(indexGraph(g), g)).toMatchObject({ ringed: null });
    expect(firstView(indexGraph(g), g)!.sync.focus).toBe(defaultFocus(indexGraph(g), g));
    const people: GraphData = { nodes: [person('p:X'), person('p:Y')], edges: [officer('p:X', 'p:Y')], layout: {} };
    expect(firstView(indexGraph(people), people)).toBeNull();
  });

  it('the ring is the asked ring: the chain colour token (the system highlight in forced colours), 2 px like the hero\'s ring stroke', () => {
    const a = nodeAttrs({ text: 'Eddy Park Health Ltd', label: 'Company' }, 1, { mark: 'lit', glow: null }, NO_HOVER, 'c:x', FALLBACK_THEME, { asked: true });
    expect(a.haloBorder).toBe(FALLBACK_THEME.chain);
    expect(a.haloBorderWidth).toBe(ASKED_RING.width);
    expect(ASKED_RING.width).toBe(2);
  });
});

describe('the first view lights its links without band text (it is a mark, not an answer; FX0c-T1: band text can sit on a name)', () => {
  it('a lit link with bands off: the chain colour and width, no label; with bands on (an answer) the band shows as before', () => {
    const lit = { mark: 'lit' as const, order: 0 };
    const on = edgeAttrs({ text: '75 percent or more' }, lit, NO_HOVER, 'r:1', FALLBACK_THEME);
    const off = edgeAttrs({ text: '75 percent or more' }, lit, NO_HOVER, 'r:1', FALLBACK_THEME, 'strong', false);
    expect([on.label, on.labelVisibility]).toEqual(['75 percent or more', 'visible']);
    expect([off.label, off.labelVisibility]).toEqual(['', 'hidden']);
    expect([off.color, off.size, off.zIndex]).toEqual([on.color, on.size, on.zIndex]);
  });
});

describe('the graph view draws them while nothing is asked', () => {
  async function viewWith(reduced: boolean, initialSize?: '1k') {
    const calls: { m: GraphMarks; animate: boolean }[] = [];
    const shows: RenderModel[] = [];
    const fake: Renderer = { show(model) { shows.push(model); }, mark(m, animate) { calls.push({ m, animate }); }, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => reduced, ...(initialSize ? { initialSize } : {}) });
    view.mount({} as HTMLElement);
    await new Promise((res) => setTimeout(res, 0));
    view.setData(demo);
    return { view, calls, shows, last: () => calls.at(-1)! };
  }
  const ix = indexGraph(demo);
  const f = defaultFocus(ix, demo)!;
  const want = firstViewSync(ix, demo)!;

  it.each([false, true])('the first picture (reduced motion %s): the chain lit, the company ringed, the rest of the view plain (BUG-EXPLORE-1127: not dim), drawn still', async (reduced) => {
    const { view, last } = await viewWith(reduced);
    const { m, animate } = last();
    expect(animate).toBe(false);
    expect(lit(m)).toEqual(sorted(want.highlight.nodes));
    expect(litEdges(m)).toEqual(sorted(want.highlight.edges));
    expect(m.asked).toBe(f);
    expect(m.focus).toBeNull(); // a mark, not a camera move
    expect(m.bands).toBe(false); // its lit links carry no band text
    const shown = selectView(demo, ix, 'focus', null).ids;
    const rest = shown.filter((id) => !want.highlight.nodes.includes(id));
    expect(rest.length).toBeGreaterThan(0);
    for (const id of rest) expect(m.nodes.get(id)!.mark, id).toBe('normal'); // owner #692: nothing is dim before a selection, a focus or an answer
    view.destroy();
  });

  it('an empty sync before any answer (a tab switch re-applies one) keeps them', async () => {
    const { view, last } = await viewWith(true);
    view.apply(EMPTY_SYNC);
    expect(lit(last().m)).toEqual(sorted(want.highlight.nodes));
    expect(last().m.asked).toBe(f);
    expect(last().m.bands).toBe(false);
    view.destroy();
  });

  it('the first answer replaces them, and leaving that answer goes dark as before (no ring, nothing lit)', async () => {
    const { view, last } = await viewWith(true);
    const other = want.highlight.nodes.find((id) => id !== f)!;
    view.apply({ highlight: { nodes: [other], edges: [] }, glow: [], focus: null });
    expect(lit(last().m)).toEqual([other]);
    expect(last().m.bands ?? true).toBe(true); // an answer's links show their bands as before
    expect(last().m.asked ?? null).toBeNull();
    view.apply(EMPTY_SYNC);
    expect(marked(last().m)).toBe(false);
    view.destroy();
  });

  it('the 1k step shows them too, and Focus and 1k alike on the way back and forth (nothing asked yet)', async () => {
    const { view, last } = await viewWith(true);
    for (const step of ['1k', 'focus', '1k'] as const) {
      view.setSize(step);
      expect(lit(last().m), step).toEqual(sorted(want.highlight.nodes));
      expect(litEdges(last().m), step).toEqual(sorted(want.highlight.edges));
      expect(last().m.asked, step).toBe(f);
      expect(last().m.focus, step).toBeNull();
      expect(last().m.bands, step).toBe(false);
    }
    view.destroy();
  });

  it('the whole set at load (Explore opens on 1k): the first picture already has the ring and the lit chain, drawn still, the camera not asked to move', async () => {
    const { view, last, shows, calls } = await viewWith(false, '1k');
    expect(view.getSize()).toBe('1k');
    const { m, animate } = last();
    expect(animate).toBe(false);
    expect(lit(m)).toEqual(sorted(want.highlight.nodes));
    expect(litEdges(m)).toEqual(sorted(want.highlight.edges));
    expect(m.asked).toBe(f);
    expect(m.focus).toBeNull(); // a mark, not a camera move
    expect(m.bands).toBe(false);
    expect(calls.every((c) => c.m.focus === null)).toBe(true);
    // the picture is the whole set the plan draws: the ring and every link of the chain are in it, and the rest of the view is plain (owner #692)
    const drawn = shows.at(-1)!;
    const ids = new Set(drawn.nodes.map((n) => n.id));
    expect(ids.has(f)).toBe(true);
    for (const id of want.highlight.nodes) expect(ids.has(id), id).toBe(true);
    const edges = new Set(drawn.edges.map((e) => e.id));
    for (const id of want.highlight.edges) expect(edges.has(id), id).toBe(true);
    expect([...ids].some((id) => m.nodes.get(id)!.mark === 'dim')).toBe(false); // owner #692: the rest of the view is plain
    view.destroy();
  });

  it('on the whole set the first answer replaces them, and leaving that answer goes dark (no ring, nothing lit) as on Focus', async () => {
    const { view, last } = await viewWith(true, '1k');
    const other = want.highlight.nodes.find((id) => id !== f)!;
    view.apply({ highlight: { nodes: [other], edges: [] }, glow: [], focus: null });
    expect(lit(last().m)).toEqual([other]);
    expect(last().m.asked ?? null).toBeNull();
    view.apply(EMPTY_SYNC);
    expect(marked(last().m)).toBe(false);
    view.destroy();
  });

  it('on the whole set another centre shows the sync alone', async () => {
    const { view, last } = await viewWith(true, '1k');
    const another = demo.nodes.find((n) => n.label === 'Company' && n.id !== f && !want.highlight.nodes.includes(n.id))!;
    view.setSize('1k', another.id);
    expect(marked(last().m)).toBe(false);
    view.destroy();
  });

  it('the steps past 1k keep the sync alone, as before (10k and All show no first-view marks)', async () => {
    const { view, last } = await viewWith(true, '1k');
    for (const step of ['10k', 'all'] as const) {
      view.setSize(step);
      expect(marked(last().m), step).toBe(false);
    }
    view.destroy();
  });

  it('another centre (a company picked for Focus) shows no first-view marks: they belong to the default company', async () => {
    const { view, last } = await viewWith(true);
    const another = demo.nodes.find((n) => n.label === 'Company' && n.id !== f && !want.highlight.nodes.includes(n.id))!;
    view.setSize('focus', another.id);
    expect(marked(last().m)).toBe(false);
    view.destroy();
  });

  // R2 item 1: the whole set names only the ringed company (its chain is a tight knot at that scale); Focus and an answer keep every lit name
  it('the whole set at load: the marks ask for the ringed company\'s name alone; on Focus (the default centre) every lit node keeps its name', async () => {
    const whole = await viewWith(true, '1k');
    expect(named(whole.last().m)).toBe(true);
    expect(lit(whole.last().m)).toEqual(sorted(want.highlight.nodes)); // still lit: only the names are asked less of
    expect(whole.last().m.asked).toBe(f);
    whole.view.destroy();
    const focus = await viewWith(true);
    expect(named(focus.last().m)).toBe(false);
    focus.view.setSize('1k');
    expect(named(focus.last().m)).toBe(true);
    focus.view.setSize('focus');
    expect(named(focus.last().m)).toBe(false);
    focus.view.destroy();
  });

  it('an answer on the whole set names every node it lights, as before; leaving the answer asks for no names at all', async () => {
    const { view, last } = await viewWith(true, '1k');
    const other = want.highlight.nodes.find((id) => id !== f)!;
    view.apply({ highlight: { nodes: [other], edges: [] }, glow: [], focus: null });
    expect(lit(last().m)).toEqual([other]);
    expect(named(last().m)).toBe(false);
    view.apply(EMPTY_SYNC);
    expect(named(last().m)).toBe(false);
    view.destroy();
  });

  it('counts().ringed on the whole set: the default company, its top owner and the links, only while the first view is on screen at 1k', async () => {
    const { view } = await viewWith(true, '1k');
    expect(view.counts().ringed).toEqual({ company: 'Eddy Park Health Ltd', owner: 'Amara H.', links: 7 });
    view.setSize('focus');
    expect(view.counts().ringed, 'Focus names its lit nodes, so it needs no sentence').toBeUndefined();
    view.setSize('1k');
    expect(view.counts().ringed).toEqual({ company: 'Eddy Park Health Ltd', owner: 'Amara H.', links: 7 });
    for (const step of ['10k', 'all'] as const) {
      view.setSize(step);
      expect(view.counts().ringed, step).toBeUndefined();
    }
    view.destroy();
    const another = demo.nodes.find((n) => n.label === 'Company' && n.id !== f && !want.highlight.nodes.includes(n.id))!;
    const away = await viewWith(true, '1k');
    away.view.setSize('1k', another.id);
    expect(away.view.counts().ringed, 'another centre').toBeUndefined();
    away.view.destroy();
  });

  it('the answer takes the sentence away at once, counts handed out included, even when it redraws nothing (its nodes are already in the picture)', async () => {
    const counted: (ReturnType<ReturnType<typeof createGraphView>['counts']>)[] = [];
    const fake: Renderer = { show() {}, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => true, initialSize: '1k', onCounts: (c) => counted.push(c) });
    view.mount({} as HTMLElement);
    await new Promise((res) => setTimeout(res, 0));
    view.setData(demo);
    expect(counted.at(-1)!.ringed).toBeDefined();
    const before = counted.length;
    const other = want.highlight.nodes.find((id) => id !== f)!;
    view.apply({ highlight: { nodes: [other], edges: [] }, glow: [], focus: null });
    expect(counted.length).toBeGreaterThan(before);
    expect(counted.at(-1)!.ringed).toBeUndefined();
    expect(view.counts().ringed).toBeUndefined();
    view.destroy();
  });
});
