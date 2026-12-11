// The report component in the fake DOM, on a stub engine: what it asks of the graph and of the phone sheet, and the "more results" line.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { act } from 'preact/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import examples from '../../../../contracts/report_examples.json';
import type { Sync } from '../../contracts/ui';
import { EMPTY_SYNC } from '../../genui';
import { FakeElement, installDom } from '../../genui/testdom';
import { indexGraph } from '../../graph/logic';
import { WEB } from '../../testing/contracts';
import { demoGraph } from '../tabEngine.testutil';
import { makeWorld } from '../../analytics/world';
import { parseFacts } from '../../analytics/parse';
import demoFacts from '../../../public/data/demo/facts.json';
import { findableNodes, matchAnyone } from '../wholeGraph';
import type { RelateEngine } from '../engine';

const { Report, rowsThatFit } = await import('./Report');

const index = indexGraph(demoGraph());
const companies = [...index.nodes.values()].filter(n => n.label === 'Company').slice(0, 8).map(n => n.id);
// every reading answers with eight sister companies, so section C9 has more rows than its five-row cap and something to light
const engine = {
  query: async () => ({ rows: companies.map(sister => ({ sister, owner: examples.person })), mode: 'ro_built', ms: 1 }),
} as unknown as RelateEngine;

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
const driver = () => { const applied: unknown[] = []; return { applied, apply: (s: unknown) => { applied.push(s); }, zoomTo() {}, screenPos: () => null }; };

beforeEach(() => { vi.useFakeTimers(); undo = installDom(); });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  vi.useRealTimers();
  undo?.();
});

async function mount(extra: Record<string, unknown> = {}) {
  const { render } = await import('preact');
  const graph = driver();
  const onShow = vi.fn();
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(Report, { index, engine, subjectId: examples.company, graph, onShow, onPick: () => {}, ...extra }), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(50);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); }); // the sections settle after the first flush
  return { r: root, graph, onShow };
}
const section = (r: FakeElement, id: string) => r.byAttr('data-report-section', id)[0]!;

describe('Report on the graph and the phone sheet', () => {
  it('the standing highlight is applied without asking the sheet to move; a hover, a focus or a pin on a section does ask', async () => {
    const { r, graph, onShow } = await mount();
    expect(graph.applied.length).toBeGreaterThan(0); // the subject is on the graph
    expect(onShow).not.toHaveBeenCalled(); // settling in the background never snaps a sheet the reader pulled to full
    const c9 = section(r, 'C9');
    const pin = c9.byClass('report-pin')[0]!;
    expect(pin).toBeDefined();
    await act(async () => { c9.hover(); });
    expect(onShow).toHaveBeenCalledTimes(1);
    await act(async () => { c9.unhover(); pin.fire('focus', {}, false); });
    expect(onShow).toHaveBeenCalledTimes(2);
    await act(async () => { pin.click(); });
    expect(onShow).toHaveBeenCalledTimes(3);
    await act(async () => { pin.click(); }); // unpinning is not an answer to bring into view
    expect(onShow).toHaveBeenCalledTimes(3);
  });

  it('OWNER-983: a hover or keyboard focus on a line, and leaving it, apply a light-only sync (the graph adds no node and moves no camera); the opening highlight and a tap on Show on graph with no hover are full applies', async () => {
    const { r, graph } = await mount();
    const last = () => graph.applied.at(-1) as Sync;
    const standing = last();
    expect(standing.lightOnly).toBeUndefined(); // the report opens: a new picture, as ever
    const c9 = section(r, 'C9');
    const pin = c9.byClass('report-pin')[0]!;
    await act(async () => { c9.hover(); });
    expect(last().lightOnly).toBe(true);
    expect(last().highlight.nodes).toEqual(expect.arrayContaining(companies.slice(0, 3))); // it lights C9's lines
    await act(async () => { c9.unhover(); });
    expect(last().lightOnly).toBe(true); // the pointer leaving is no new picture either
    expect(last().highlight).toEqual(standing.highlight);
    await act(async () => { pin.fire('focus', {}, false); });
    expect(last().lightOnly).toBe(true); // keyboard focus on the line's button
    await act(async () => { pin.fire('blur', {}, false); });
    expect(last().lightOnly).toBe(true);
    await act(async () => { pin.click(); }); // a tap: pinned with no hover or focus on it
    expect(last().lightOnly).toBeUndefined();
    expect(last().highlight.nodes).toEqual(expect.arrayContaining(companies.slice(0, 3)));
  });

  it('OWNER-983: with a section kept on the graph, hovering another line and leaving it is light-only both ways (the kept section does not come back as a new picture)', async () => {
    // C10 (shared officers) answers other nodes than C9 (sister companies), so its hover is another highlight
    const apart = { query: async (ref: { id: string }) => ({ rows: ref.id === 'co_officed' ? companies.slice(4).map(company => ({ company, officer: examples.officer })) : companies.map(sister => ({ sister, owner: examples.person })), mode: 'ro_built', ms: 1 }) } as unknown as RelateEngine;
    const { r, graph } = await mount({ pin: 'C9', engine: apart });
    const last = () => graph.applied.at(-1) as Sync;
    const kept = last();
    expect(kept.lightOnly).toBeUndefined(); // a report opened with a kept section: the opening picture
    await act(async () => { section(r, 'C10').hover(); });
    expect(last().lightOnly).toBe(true);
    expect(last().highlight).not.toEqual(kept.highlight);
    await act(async () => { section(r, 'C10').unhover(); });
    expect(last().lightOnly).toBe(true);
    expect(last().highlight).toEqual(kept.highlight);
  });

  it('the "more results" line points at the button and says how many it lights', async () => {
    const { r } = await mount();
    const text = section(r, 'C9').text;
    expect(text).toContain('Showing 5 of 8');
    expect(text).toContain('Show on graph lights all 8');
    expect(text).not.toContain('are lit on the graph');
  });

  it('the report takes its highlight off the graph when it goes away (a switch to the other mode)', async () => {
    const { r, graph } = await mount();
    expect(graph.applied.at(-1)).not.toEqual(EMPTY_SYNC);
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    expect(graph.applied.at(-1)).toEqual(EMPTY_SYNC);
  });

  it('the example chips are a labelled group', async () => {
    const { r } = await mount();
    await act(async () => { r.byAttr('data-report-menu', 'examples')[0]!.click(); });
    expect(r.byAttr('aria-label', 'Fictional examples')[0]!.getAttribute('role')).toBe('group');
  });

  it('OWNER-1061: a company\'s report has no link to a company page (there is none), and says Company page nowhere', async () => {
    const { r } = await mount();
    expect(r.byAttr('data-kind', 'company')).toHaveLength(1);
    expect(r.byTag('a').map((a) => a.getAttribute('href') ?? '').filter((href) => href.includes('company'))).toEqual([]);
    expect(r.text).not.toMatch(/company page/i);
  });

  it('TRACE-LIFE-948: the examples and the sections open as menus from one button each; a pick or Escape closes them', async () => {
    const picked: string[] = [];
    const { r } = await mount({ onPick: (id: string) => { picked.push(id); } });
    for (const name of ['examples', 'sections']) {
      const trigger = r.byAttr('data-report-menu', name)[0]!;
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(r.byAttr('data-report-menu-list', name)).toHaveLength(0); // closed: nothing to scroll past
      await act(async () => { trigger.click(); });
      expect(trigger.getAttribute('aria-expanded')).toBe('true');
      expect(r.byAttr('data-report-menu-list', name)[0]!.byTag('button').length).toBeGreaterThan(1);
      await act(async () => { r.byAttr('data-report-menu-list', name)[0]!.key('Escape'); });
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
    }
    await act(async () => { r.byAttr('data-report-menu', 'examples')[0]!.click(); });
    await act(async () => { r.byAttr('data-report-example', 'person')[0]!.click(); });
    expect(picked).toEqual([examples.person]);
    expect(r.byAttr('data-report-menu-list', 'examples')).toHaveLength(0);
  });

  it('TRACE-LIFE-948: a first-use line says how to see a section on the graph and keep it, and the search shows what to type', async () => {
    const { r } = await mount();
    expect(r.byAttr('data-report-hint')[0]!.text).toContain('Hover a line to see it on the graph. Click Show on graph to keep it.');
    const search = r.byAttr('type', 'search')[0]!;
    expect(search.getAttribute('placeholder')).toMatch(/e\.g\. /);
    // COPY-FIX-1205: the example in the box is a name the shipped graph holds, so the hint cannot name a search with no hit after a data re-cut.
    const example = /e\.g\. (.+)$/.exec(search.getAttribute('placeholder')!)![1]!;
    expect(matchAnyone(findableNodes(index), example).length).toBeGreaterThan(0);
    expect(r.byClass('report-sr').filter(label => label.text === 'Find a company, person or holding')).toHaveLength(0); // the label is on screen
  });

  it('TRACE-LIFE-948: opening a menu or the search asks for room, so the phone sheet can give every choice the space to show', async () => {
    const onRoom = vi.fn();
    const { r } = await mount({ onRoom });
    expect(onRoom).not.toHaveBeenCalled();
    await act(async () => { r.byAttr('data-report-menu', 'sections')[0]!.click(); });
    expect(onRoom).toHaveBeenCalledTimes(1);
    await act(async () => { r.byAttr('data-report-menu', 'sections')[0]!.click(); }); // closing needs no room
    expect(onRoom).toHaveBeenCalledTimes(1);
    await act(async () => { r.byAttr('type', 'search')[0]!.fire('focus', {}, false); });
    expect(onRoom).toHaveBeenCalledTimes(2);
  });

  it('BACK-951: Back sits right before the title with a clear name, disabled (not hidden, still in the tab order) while no step lies behind it', async () => {
    const onBack = vi.fn();
    const { r } = await mount({ onBack, canBack: false });
    const heading = r.byClass('report-heading')[0]!;
    const back = heading.byAttr('data-report-back')[0]!;
    expect(heading.childNodes.indexOf(back)).toBe(heading.childNodes.indexOf(heading.byTag('h2')[0]!) - 1);
    expect(back.getAttribute('type')).toBe('button');
    expect(back.getAttribute('aria-label')).toMatch(/^Back\b/);
    expect(back.text).toContain('Back');
    expect(back.getAttribute('aria-disabled')).toBe('true');
    expect(back.getAttribute('disabled')).toBeNull(); // aria-disabled keeps it reachable with Tab
    await act(async () => { back.click(); });
    expect(onBack).not.toHaveBeenCalled();
    await act(async () => { (await import('preact')).render(h(Report, { index, engine, subjectId: examples.company, graph: driver(), onPick: () => {}, onBack, canBack: true }), r as unknown as Element); });
    expect(back.getAttribute('aria-disabled')).toBe('false');
    await act(async () => { back.click(); });
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('BACK-951: no Back where nothing goes back (no handler)', async () => {
    const { r } = await mount();
    expect(r.byAttr('data-report-back')).toHaveLength(0);
    expect(renderToString(h(Report, { index, engine: null, subjectId: examples.company }))).not.toContain('data-report-back');
  });

  it('BACK-951: a report opened by Back keeps the section the reader had kept on the graph, and tells the page which section is kept', async () => {
    const onPin = vi.fn();
    const { r, graph } = await mount({ pin: 'C9', onPin });
    expect(section(r, 'C9').getAttribute('data-lit')).toBe('pinned');
    expect(onPin).toHaveBeenLastCalledWith('C9');
    const lit = (graph.applied.at(-1) as { highlight: { nodes: string[] } }).highlight.nodes;
    expect(lit).toEqual(expect.arrayContaining(companies.slice(0, 3))); // C9's sister companies are the highlight, not the standing one
    await act(async () => { section(r, 'C9').byClass('report-pin')[0]!.click(); });
    expect(onPin).toHaveBeenLastCalledWith(null);
  });
});

describe('OWNER-1027: one node, one kind on the Trace header and the Trace search', () => {
  const LYSANDER = 'e:W0556'; // Lysander Nominees Limited, Jersey: an entity that serves as an officer (and e:W0573 is another one, Guernsey)
  it('the header chip names the node as the graph card does: an entity that serves as an officer, never "Officer" alone and never "Company"', async () => {
    const { r } = await mount({ subjectId: LYSANDER });
    const label = r.byClass('report-label')[0]!.text;
    expect(label.startsWith('Entity, Jersey · corporate officer')).toBe(true);
    expect(label).not.toMatch(/^Officer|Company/);
    expect(r.byAttr('data-report')[0]!.getAttribute('data-kind')).toBe('officer'); // the report's own sections are still the officer ones
  });

  it('typing the name lists the two nodes as two different rows, each with its jurisdiction, and no row twice', async () => {
    const { r } = await mount({ subjectId: LYSANDER });
    const search = r.byAttr('type', 'search')[0]!;
    await act(async () => { search.fire('focus', {}, false); (search as unknown as { value: string }).value = 'Lysander Nominees Limited'; search.fire('input', { currentTarget: search }); });
    const rows = r.byAttr('aria-label', 'Matching subjects')[0]!.byTag('li').map(li => li.text);
    expect(rows).toEqual([
      'Lysander Nominees Limited Entity, Jersey · corporate officer',
      'Lysander Nominees Limited Entity, Guernsey · corporate officer',
    ]);
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('the formation agent is a Person on the header, with the report type as a note beside it (the kind is the same on every surface)', async () => {
    const world = makeWorld({ graph: demoGraph(), facts: parseFacts(demoFacts), runs: null }); // the flag that makes a person a formation agent is the world's
    const { r } = await mount({ subjectId: examples.agent, world });
    const label = r.byClass('report-label')[0]!;
    expect(label.text.startsWith('Person')).toBe(true);
    expect(label.byAttr('data-report-note')[0]!.text).toBe('Formation agent');
  });
});

// OWNER-1020 (owner #1020): a report with no subject is ONE start state, in the demo and on a visitor's file: the search, one hint line, Browse companies.
// The demo no longer falls back to the example company. The list's page size is what the pane's height holds (rows are one fixed height, report.css).
describe('OWNER-1020: no subject is the start state', () => {
  const startOf = (r: FakeElement) => ({
    article: r.byAttr('data-report')[0]!,
    hint: r.byAttr('data-report-hint', 'start'),
    list: r.byAttr('aria-label', 'Browse companies'),
  });

  it.each([['the demo', true], ['an uploaded file', false]])('%s opens on the search box, one hint and the company list, and on no company', async (_name, fictional) => {
    const { r } = await mount({ subjectId: undefined, fictional });
    const { article, hint, list } = startOf(r);
    expect(article.getAttribute('data-subject')).toBe('');
    expect(article.attrs.has('data-start')).toBe(true);
    expect(r.byAttr('type', 'search')).toHaveLength(1);
    expect(hint).toHaveLength(1);
    expect(hint[0]!.text).toContain('Search, pick a company below, or click a node in the graph.');
    expect(list).toHaveLength(1);
    expect(list[0]!.byTag('li').length).toBe(8); // no layout in the fake DOM: the page size stays at its eight
    expect(r.byAttr('data-report-section')).toHaveLength(0); // no report is open
    expect(r.byClass('report-foot')).toHaveLength(0); // the tag in the head and the page footer say "fictional"; the list reaches the pane's bottom
  });

  it('a report on a company is not the start state: no hint, no list, the foot line back', async () => {
    const { r } = await mount();
    const { article, hint, list } = startOf(r);
    expect(article.getAttribute('data-subject')).toBe(examples.company);
    expect(article.attrs.has('data-start')).toBe(false);
    expect(hint).toHaveLength(0);
    expect(list).toHaveLength(0);
    expect(r.byClass('report-foot')).toHaveLength(1);
  });

  it('a subject the data does not hold says so and still offers the list (the demo too)', async () => {
    const { r } = await mount({ subjectId: 'c:NOSUCH99' });
    expect(r.text).toContain('This subject is unavailable in this data.');
    expect(startOf(r).list).toHaveLength(1);
  });

  it('OWNER-1061: the report has one layout, the one Explore draws: whatever a caller still passes as `layout: page`, no page heading, no Open in Explore link and no mini graph come back', () => {
    const html = renderToString(h(Report, { index, engine: null, subjectId: examples.company, layout: 'page' } as never));
    expect(html).not.toContain('<h1');
    expect(html).not.toContain('Open in Explore');
    expect(html).not.toContain('report-mini');
    expect(html).not.toContain('report-page');
    expect(html).toContain('report-explore');
  });
});

describe('OWNER-1020: the page size is what the list holds', () => {
  const sized = (height: number) => ({ firstElementChild: {}, clientHeight: height }) as unknown as HTMLElement;
  const style = (el: object) => ('clientHeight' in el ? { rowGap: '4px', minHeight: '' } : { minHeight: '44px', rowGap: '' });
  beforeEach(() => { vi.stubGlobal('getComputedStyle', style); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('whole rows of 44 px with a 4 px gap, never fewer than one, nothing while there is nothing to measure', () => {
    expect(rowsThatFit(sized(690))).toBe(14); // (690 + 4) / 48
    expect(rowsThatFit(sized(719))).toBe(15);
    expect(rowsThatFit(sized(30))).toBe(1);
    expect(rowsThatFit(sized(0))).toBeNull(); // a hidden pane
    expect(rowsThatFit({ firstElementChild: null, clientHeight: 600 } as unknown as HTMLElement)).toBeNull(); // no row to read the height from
    vi.stubGlobal('getComputedStyle', () => ({ rowGap: 'normal', minHeight: 'auto' }));
    expect(rowsThatFit(sized(600))).toBeNull(); // no fixed row height
  });

  it('the list re-fits when its height changes, keeps the first company first, and Next moves by what it holds', async () => {
    let height = 690;
    const watchers: (() => void)[] = [];
    vi.stubGlobal('getComputedStyle', (el: FakeElement) => (el.localName === 'ul' ? { rowGap: '4px', minHeight: '' } : { minHeight: '44px', rowGap: '' }));
    vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { watchers.push(fn); } observe() {} disconnect() {} });
    const proto = FakeElement.prototype as unknown as Record<string, unknown>;
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get(this: FakeElement) { return this.className.includes('report-companies-list') ? height : 0; } });
    Object.defineProperty(proto, 'firstElementChild', { configurable: true, get(this: FakeElement) { return this.childNodes.find(c => c instanceof FakeElement) ?? null; } });
    try {
      const { r } = await mount({ subjectId: undefined });
      const rows = () => r.byAttr('aria-label', 'Browse companies')[0]!.byTag('li');
      const status = () => r.byAttr('role', 'status')[0]!.text;
      const total = status().split(' of ')[1]!.split(' ')[0]!;
      expect(rows()).toHaveLength(Math.min(14, Number(total.replace(/,/g, ''))));
      expect(status()).toMatch(/^1–14 of /);
      const first = rows()[0]!.text;
      height = 400; // the pane got shorter
      await act(async () => { for (const fn of watchers) fn(); });
      expect(rows()).toHaveLength(8); // (400 + 4) / 48
      expect(status()).toMatch(/^1–8 of /);
      expect(rows()[0]!.text).toBe(first);
      const next = r.byTag('button').find(b => b.text === 'Next')!;
      await act(async () => { next.click(); });
      expect(status()).toMatch(/^9–16 of /);
      height = 690;
      await act(async () => { for (const fn of watchers) fn(); });
      expect(status()).toMatch(/^9–22 of /); // the same first company, more rows under it
      const previous = r.byTag('button').find(b => b.text === 'Previous')!;
      await act(async () => { previous.click(); });
      expect(status()).toMatch(/^1–14 of /);
    } finally {
      delete proto['clientHeight'];
      delete proto['firstElementChild'];
    }
  });
});

// OWNER-1026 (owner #1026): a pick in "Jump to section" scrolls to the section, lights it for about a second (a soft accent that fades out; a static one under reduced
// motion), and moves keyboard focus to its heading. A second pick lights it again.
describe('OWNER-1026: Jump to section lights the section it lands on', () => {
  const calls: { op: string; on: FakeElement; arg?: unknown }[] = [];
  const proto = FakeElement.prototype as unknown as Record<string, unknown>;
  beforeEach(() => {
    calls.length = 0;
    proto['scrollIntoView'] = function (this: FakeElement, arg: unknown) { calls.push({ op: 'scroll', on: this, arg }); };
    proto['focus'] = function (this: FakeElement, arg: unknown) { calls.push({ op: 'focus', on: this, arg }); };
  });
  afterEach(() => { delete proto['scrollIntoView']; delete proto['focus']; });

  const SISTERS = /^Sister companies/;
  const lit = (r: FakeElement) => r.byAttr('data-report-section').filter(el => el.className.split(/\s+/).includes('report-flash')).map(el => el.getAttribute('data-report-section'));
  const jump = async (r: FakeElement, title: RegExp) => {
    const trigger = r.byAttr('data-report-menu', 'sections')[0]!;
    if (trigger.getAttribute('aria-expanded') !== 'true') await act(async () => { trigger.click(); });
    const item = r.byAttr('data-report-menu-list', 'sections')[0]!.byTag('button').find(button => title.test(button.text))!;
    await act(async () => { item.click(); });
  };

  it.each([[false], [true]])('lights only the section picked for a second, and again on a second pick (reduced motion %s)', async reduced => {
    undo?.();
    undo = installDom({ reduced });
    const { r } = await mount();
    expect(lit(r)).toEqual([]); // nothing is lit before a pick
    await jump(r, SISTERS);
    expect(lit(r)).toEqual(['C9']);
    expect(r.byAttr('data-report-menu-list', 'sections')).toHaveLength(0); // the menu closed on the pick
    expect(calls.filter(call => call.op === 'scroll').map(call => call.on)).toEqual([section(r, 'C9')]);
    await act(async () => { await vi.advanceTimersByTimeAsync(900); });
    expect(lit(r)).toEqual(['C9']); // still on at 0.9 s: about a second
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(lit(r)).toEqual([]); // gone by 1.2 s
    await jump(r, SISTERS);
    expect(lit(r)).toEqual(['C9']); // a second pick lights it again
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    const fade = section(r, 'C9').getAttribute('data-flash');
    await jump(r, SISTERS); // a pick while it is still lit starts the second over, so it is not cut at the first pick's second
    expect(section(r, 'C9').getAttribute('data-flash')).not.toBe(fade); // and the fade's name flips, which is what makes the browser run it again (report.css)
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(lit(r)).toEqual(['C9']);
    await act(async () => { await vi.advanceTimersByTimeAsync(600); });
    expect(lit(r)).toEqual([]);
  });

  it('a pick of another section moves the light to it', async () => {
    const { r } = await mount();
    await jump(r, SISTERS);
    expect(lit(r)).toEqual(['C9']);
    await jump(r, /^Shared officers/);
    expect(lit(r)).toEqual(['C10']);
  });

  it('scrolls the section to just under the sticky head as it is (its real height, not an estimate), so the heading the jump lands on is not hidden behind it', async () => {
    const { r } = await mount();
    r.byClass('report-head')[0]!.box = { left: 0, top: 0, width: 360, height: 218.5 }; // the head wraps to more lines in a narrow pane than the 12rem the sheet assumes
    await jump(r, SISTERS);
    expect(section(r, 'C9').style['scroll-margin-top']).toBe('218.5px');
    expect(calls.find(call => call.op === 'scroll')!.on).toBe(section(r, 'C9'));
  });

  it('moves focus to the section heading (not the section), without a second scroll', async () => {
    const { r } = await mount();
    await jump(r, SISTERS);
    const heading = section(r, 'C9').byTag('h3')[0]!;
    expect(heading.getAttribute('tabIndex')).toBe('-1'); // a heading takes focus only from the script, never from the Tab key
    expect(calls.filter(call => call.op === 'focus')).toEqual([{ op: 'focus', on: heading, arg: { preventScroll: true } }]);
  });
});

describe('OWNER-1026: the light of a jump, in the sheet', () => {
  const css = readFileSync(join(WEB, 'src/relate/report/report.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

  it('is a soft accent background and an outline, from the theme\'s tokens only (so both themes), that fades out over a second', () => {
    const light = rulesOf(css, '.report section.report-flash');
    expect(light).toMatch(/animation:[^;]*var\(--hold-jump\)/); // the one second is a token (motion.css), as every time is
    expect(readFileSync(join(WEB, 'src/theme/motion.css'), 'utf-8')).toMatch(/--hold-jump:\s*1000ms;/);
    expect(light).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i); // no colour of its own: a theme token or nothing
    const frames = [...css.matchAll(/@keyframes report-flash(?:-again)?\s*\{([\s\S]*?\}\s*)\}/g)].map(m => m[1]!);
    expect(frames).toHaveLength(2); // the same fade twice under two names, so a second pick restarts it
    for (const frame of frames) {
      expect(frame).toMatch(/from\s*\{[^}]*background-color:\s*var\(--live-soft\)/);
      expect(frame).toMatch(/to\s*\{[^}]*background-color:\s*transparent/);
      expect(frame).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(/i);
    }
  });

  it('under reduced motion it is the same highlight, held still, with no animation', () => {
    const still = rulesOf(reduced, '.report section.report-flash');
    expect(still).toMatch(/animation:\s*none/);
    expect(still).toMatch(/background-color:\s*var\(--live-soft\)/);
    expect(still).toMatch(/outline-color:\s*var\(--live-strong\)/);
    // the fade's second name is set by a more specific rule (data-flash), so the still form has to say the same of it, or that pick would still animate (seen in the browser)
    expect(rulesOf(reduced, '.report section.report-flash[data-flash="again"]')).toMatch(/animation:\s*none/);
  });
});
function rulesOf(css: string, sel: string): string {
  return [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].filter(m => m[1]!.split(',').map(x => x.trim()).includes(sel)).map(m => m[2]!).join(';');
}
