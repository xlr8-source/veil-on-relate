// INSIGHTS-LIFE (owner #792, lane B): the icons, the jump bar, the query pop-up and the living charts of the Insights page. What this proves:
//  - the icon set renders every glyph as one svg with its own paths, and the page mounts them (jump bar, headline row, section heads, cards);
//  - the jump bar names every section, every section id exists once on the page, a click scrolls to it, the active one follows the reading line;
//  - the query pop-up opens on every card, closes on Esc, the X and the backdrop, gives focus back to its button, and locks the page behind it;
//  - every bar, ring slice, band, row and column carries a tooltip with what it is, its count and its percent, and each chart is one keyboard stop;
//  - a chart enters when it scrolls into view and does not move at all under prefers-reduced-motion.
import { h } from 'preact';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { INSIGHT_QUERIES, type InsightQuery } from '../../insights/queries';
import type { Read } from '../../insights/model';
import type { InsightsModel } from '../../insights/model';
import { blankRead, type InsightRead } from '../../insights/run';
import { SENTINEL_MODEL, fakeInsightRead } from '../../insights/testing/fakeModel';

vi.mock('./people/PeopleSection', () => ({ PeopleSection: () => h('h2', { id: 'people' }, 'people marker') }));
vi.mock('./CompanyGraph', () => ({ CompanyGraph: () => h('div', { 'data-cg': '' }) }));
const { Dashboard } = await import('./Insights');
const { Icon, ICON_NAMES } = await import('./icons');
const { JumpBar } = await import('./JumpBar');
const { activeSection } = await import('./jumpSpy');
const { QueryToggle } = await import('./QueryToggle');
const { Reveal } = await import('./charts');
const { attachTips } = await import('./tips');

const W = uiText.insights;
const T = SENTINEL_MODEL.tiles;
const FULL: InsightsModel = {
  ...SENTINEL_MODEL,
  tiles: {
    ...T,
    chains: { ...T.chains!, facts: { min: 7812, exact: 7776, deeper: 7813, from: 7814, max: 7815 } },
    address: { ...T.address!, facts: { other_flag: 7781, single_other_flag: 7816, single: 7817 } },
    holdings: { ...T.holdings!, facts: { min: 7818, dormant: 7789, micro: 7790 } },
  },
  strip: { ...SENTINEL_MODEL.strip, bandFacts: { links: 7702, numeric: 7600 } },
};
const okRead = (id: InsightQuery): Read<unknown> => ({ ...blankRead(id, 'not_run'), status: 'ok', data: [], ranBy: 'relate_tab', ms: 5, rows: 1 });
const liveReads = Object.fromEntries(INSIGHT_QUERIES.map((id) => [id, okRead(id)])) as Partial<Record<InsightQuery, Read<unknown>>>;
type DashProps = Parameters<typeof Dashboard>[0];
const dash = (over: Partial<DashProps> = {}): DashProps => ({ model: FULL, reads: liveReads, mode: 'live', label: 'demo', read: fakeInsightRead().read as InsightRead, ...over });

// ---- the fake DOM, grown by what these tests need: dialog, focus and a document element ----
const proto = FakeElement.prototype as unknown as Record<string, unknown>;
const focused: unknown[] = [];
const modals: unknown[] = [];
const rootClasses = new Set<string>();
let undo: () => void;
beforeEach(() => {
  undo = installDom();
  focused.length = 0; modals.length = 0; rootClasses.clear();
  proto['focus'] = function (this: unknown) { focused.push(this); };
  proto['showModal'] = function (this: FakeElement) { modals.push(this); this.setAttribute('open', ''); };
  proto['close'] = function (this: FakeElement) { this.removeAttribute('open'); };
  (document as unknown as Record<string, unknown>)['documentElement'] = { classList: { add: (c: string) => rootClasses.add(c), remove: (c: string) => rootClasses.delete(c), contains: (c: string) => rootClasses.has(c) } };
});
afterEach(() => { delete proto['focus']; delete proto['showModal']; delete proto['close']; undo(); });

async function open(over: Partial<DashProps> = {}): Promise<FakeElement> {
  const root = await mount(h(Dashboard, dash(over)));
  await act(async () => { await tick(5); });
  return root;
}

describe('icons', () => {
  it('the set holds 17 glyphs and each renders one svg with its own paths', async () => {
    expect(ICON_NAMES.length).toBe(17);
    const marks = new Set<string>();
    for (const name of ICON_NAMES) {
      const root = await mount(h(Icon, { name, size: 20 }));
      const svg = root.byTag('svg')[0]!;
      expect(svg.getAttribute('viewBox'), name).toBe('0 0 24 24');
      expect(svg.getAttribute('aria-hidden'), name).toBe('true');
      expect(svg.getAttribute('width'), name).toBe('20');
      expect(svg.className, name).toContain('ins-ico');
      const shapes = svg.all((e) => ['path', 'circle', 'ellipse', 'rect', 'line'].includes(e.localName));
      expect(shapes.length, name).toBeGreaterThan(0);
      marks.add(shapes.map((s) => `${s.localName}${[...s.attrs].join()}`).join('|'));
    }
    expect(marks.size, 'no two names share a drawing').toBe(17);
  });
  it('the page mounts an icon on the jump bar, the headline cells, the section heads, the cards and the copy button', async () => {
    const root = await open();
    const icons = root.byClass('ins-ico');
    // 9 on the jump bar, 6 headline cells, 3 section heads, 4 dataset cards, 6 tiles, 1 on the selected company's copy button.
    expect(icons.length).toBe(29);
    for (const svg of icons) expect(svg.all((e) => e.localName !== 'svg').length).toBeGreaterThan(0);
  });
});

describe('the jump bar', () => {
  const JUMP = Object.keys(W.jump).filter((k) => k !== 'label');
  it('includes a People chip with its own icon before the ranked list when People is present', async () => {
    const root = await open();
    const chips = root.byAttr('data-jump');
    const people = chips.find((chip) => chip.getAttribute('data-jump') === 'people');
    expect(people?.text).toBe('People');
    expect(people?.byClass('ins-ico')).toHaveLength(1);
    expect(chips.at(-2)).toBe(people);
    expect((await open({ read: null })).byAttr('data-jump', 'people')).toHaveLength(0);
  });
  it('names every section with its ui_text word and an icon, in a nav with the label', async () => {
    const root = await open();
    const nav = root.byTag('nav')[0]!;
    expect(nav.getAttribute('aria-label')).toBe(W.jump.label);
    const items = nav.byAttr('data-jump');
    expect(items.map((i) => i.getAttribute('data-jump'))).toEqual(JUMP);
    for (const item of items) {
      expect(item.localName).toBe('button');
      expect(item.getAttribute('type')).toBe('button');
      expect(item.text).toBe((W.jump as Record<string, string>)[item.getAttribute('data-jump')!]);
      expect(item.byClass('ins-ico').length).toBe(1);
    }
  });
  it('every section id the bar jumps to exists once on the page', async () => {
    const root = await open();
    for (const id of JUMP) expect(root.byAttr('id', id).length, id).toBe(1);
  });
  it('a click scrolls its section into view and marks it as the current one; the first is current at the start', async () => {
    const hits: string[] = [];
    const targets = new Map<string, { scrollIntoView(o: unknown): void; setAttribute(k: string, v: string): void; focus(o?: unknown): void }>();
    for (const id of ['dataset', 'loops']) targets.set(id, { scrollIntoView: () => hits.push(id), setAttribute() {}, focus() {} });
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) => targets.get(id) ?? null;
    const root = await mount(h(JumpBar, { sections: [{ id: 'dataset', key: 'dataset' }, { id: 'loops', key: 'loops' }] }));
    const [a, b] = root.byAttr('data-jump');
    expect(a!.getAttribute('aria-current')).toBe('location');
    expect(b!.getAttribute('aria-current')).toBeNull();
    await act(async () => { b!.click(); await tick(1); });
    expect(hits).toEqual(['loops']);
    expect(b!.getAttribute('aria-current')).toBe('location');
    expect(a!.getAttribute('aria-current')).toBeNull();
  });
  it('keeps People current below its heading until the last card has passed the reading line', async () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const bounds = new Map([
      ['people', rect(-350, -330)], ['people-section', rect(-350, 500)], ['queue', rect(540, 560)],
    ]);
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) =>
      bounds.has(id) ? { getBoundingClientRect: () => bounds.get(id) } : null;
    const root = await mount(h(JumpBar, { sections: [
      { id: 'people', key: 'people', rangeId: 'people-section' }, { id: 'queue', key: 'queue' },
    ] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    const scroll = () => act(async () => { window.dispatchEvent(new Event('scroll')); await tick(5); });
    const current = () => root.byAttr('aria-current', 'location')[0]?.getAttribute('data-jump');
    await scroll();
    expect(current()).toBe('people');
    bounds.set('people-section', rect(-740, 110));
    bounds.set('queue', rect(150, 170));
    await scroll();
    expect(current()).toBe('queue');
  });
  it('a clicked section is lit on its way and while it is read, and the page leads again once it has been left', async () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const bounds = new Map<string, ReturnType<typeof rect>>();
    const place = (a: [number, number], b: [number, number], c: [number, number]) => { bounds.set('a', rect(...a)); bounds.set('b', rect(...b)); bounds.set('c', rect(...c)); };
    const el = (id: string) => (bounds.has(id) ? { getBoundingClientRect: () => bounds.get(id), scrollIntoView() {}, setAttribute() {}, focus() {} } : null);
    (document as unknown as Record<string, unknown>)['getElementById'] = el;
    place([-100, 300], [400, 700], [750, 900]);
    const root = await mount(h(JumpBar, { sections: [{ id: 'a', key: 'dataset' }, { id: 'b', key: 'loops' }, { id: 'c', key: 'queue' }] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    const scroll = () => act(async () => { window.dispatchEvent(new Event('scroll')); await tick(5); });
    const current = () => root.byAttr('aria-current', 'location').map((c) => c.getAttribute('data-jump')).join();
    await scroll();
    expect(current()).toBe('a');
    await act(async () => { root.byAttr('data-jump', 'c')[0]!.click(); await tick(1); });
    await scroll();
    expect(current(), 'on its way, the clicked section keeps the mark').toBe('c');
    place([-900, -500], [-450, -100], [-50, 400]);
    await scroll();
    expect(current(), 'read').toBe('c');
    place([-100, 300], [400, 700], [750, 900]);
    await scroll();
    expect(current(), 'left: the page leads, not the click').toBe('a');
  });
  it('a click that the page is moved away from before it arrives does not hold the mark', async () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const bounds = new Map([['a', rect(-100, 300)], ['b', rect(750, 900)]]);
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) => ({ getBoundingClientRect: () => bounds.get(id), scrollIntoView() {}, setAttribute() {}, focus() {} });
    const win = window as unknown as Record<string, unknown>;
    win['scrollY'] = 500;
    const root = await mount(h(JumpBar, { sections: [{ id: 'a', key: 'dataset' }, { id: 'b', key: 'queue' }] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    const scroll = () => act(async () => { window.dispatchEvent(new Event('scroll')); await tick(5); });
    const current = () => root.byAttr('aria-current', 'location').map((c) => c.getAttribute('data-jump')).join();
    await act(async () => { root.byAttr('data-jump', 'b')[0]!.click(); await tick(1); });
    win['scrollY'] = 800;                   // on its way to b (from 500 down to about 1120)
    await scroll();
    expect(current()).toBe('b');
    win['scrollY'] = 0;                     // moved back above where the click started (instant scroll to the top): b is not where the page is going
    bounds.set('a', rect(-100, 300));
    await scroll();
    expect(current(), 'the page leads').toBe('a');
    delete win['scrollY'];
  });
  it('a click from the page end up to the second tile of a row keeps its mark on the way and lights it on landing', async () => {
    // a section, a row of two tiles (r1 and r2 share a top), and the last section q that cannot reach the reading line: the page ends at 2200 (3000 high, 800 on screen)
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const at = (y: number) => new Map([['a', rect(400 - y, 700 - y)], ['r1', rect(1000 - y, 1600 - y)], ['r2', rect(1000 - y, 1600 - y)], ['q', rect(2500 - y, 3000 - y)]]);
    let bounds = at(2200);
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) => ({ getBoundingClientRect: () => bounds.get(id), scrollIntoView() {}, setAttribute() {}, focus() {} });
    (document as unknown as Record<string, unknown>)['documentElement'] = { scrollHeight: 3000 };
    const win = window as unknown as Record<string, unknown>;
    win['innerHeight'] = 800;
    win['scrollY'] = 2200;
    const root = await mount(h(JumpBar, { sections: [{ id: 'a', key: 'dataset' }, { id: 'r1', key: 'loops' }, { id: 'r2', key: 'chains' }, { id: 'q', key: 'queue' }] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    const goTo = (y: number) => act(async () => { win['scrollY'] = y; bounds = at(y); window.dispatchEvent(new Event('scroll')); await tick(5); });
    const current = () => root.byAttr('aria-current', 'location').map((c) => c.getAttribute('data-jump')).join();
    try {
      await goTo(2200);
      expect(current(), 'the page end lights the last section').toBe('q');
      await act(async () => { root.byAttr('data-jump', 'r2')[0]!.click(); await tick(1); });
      expect(current()).toBe('r2');
      await goTo(2199.5);                     // a smooth scroll eases in: its first frame is still at the page end
      expect(current(), 'first frame').toBe('r2');
      await goTo(1500);
      expect(current(), 'on its way').toBe('r2');
      await goTo(872);                        // landed: the row's top on the reading line (128)
      expect(current(), 'landed').toBe('r2');
    } finally {
      delete win['scrollY'];
      delete win['innerHeight'];
    }
  });
  it('a click from the page end the reader stops on the way (a wheel, a swipe, a key) gives the mark back to the reading line once its travel time is up', async () => {
    // review TRAIN1-FIX P1-A: the same page as above; the trip up to a is stopped at 1500 and the reader goes on reading the row r1/r2 (5 s later, still between the end and a)
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const at = (y: number) => new Map([['a', rect(400 - y, 700 - y)], ['r1', rect(1000 - y, 1600 - y)], ['r2', rect(1000 - y, 1600 - y)], ['q', rect(2500 - y, 3000 - y)]]);
    let bounds = at(2200);
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) => ({ getBoundingClientRect: () => bounds.get(id), scrollIntoView() {}, setAttribute() {}, focus() {} });
    (document as unknown as Record<string, unknown>)['documentElement'] = { scrollHeight: 3000 };
    const win = window as unknown as Record<string, unknown>;
    win['innerHeight'] = 800;
    win['scrollY'] = 2200;
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const root = await mount(h(JumpBar, { sections: [{ id: 'a', key: 'dataset' }, { id: 'r1', key: 'loops' }, { id: 'r2', key: 'chains' }, { id: 'q', key: 'queue' }] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    const goTo = (y: number) => act(async () => { win['scrollY'] = y; bounds = at(y); window.dispatchEvent(new Event('scroll')); await tick(5); });
    const current = () => root.byAttr('aria-current', 'location').map((c) => c.getAttribute('data-jump')).join();
    try {
      await goTo(2200);
      await act(async () => { root.byAttr('data-jump', 'a')[0]!.click(); await tick(1); });
      await goTo(1500);                       // the reader stops the trip here
      expect(current(), 'still on its way').toBe('a');
      await goTo(1100);
      now += 5000;
      await goTo(1050);
      expect(current(), 'reading the row 5 s later').toBe('r1');
      await goTo(900);
      expect(current(), 'still reading the row').toBe('r1');
    } finally {
      clock.mockRestore();
      delete win['scrollY'];
      delete win['innerHeight'];
    }
  });
  it('a stopped trip gives the mark back when its travel time ends even if the reader never scrolls again, and leaves no timer behind', async () => {
    // review CODEX-TRAIN1-1203B P1: the same page; the trip up to a stops at 1100 (the row r1/r2 on the reading line) and the page stays still: no scroll, no resize
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, width: 0, height: bottom - top });
    const at = (y: number) => new Map([['a', rect(400 - y, 700 - y)], ['r1', rect(1000 - y, 1600 - y)], ['r2', rect(1000 - y, 1600 - y)], ['q', rect(2500 - y, 3000 - y)]]);
    let bounds = at(2200);
    (document as unknown as Record<string, unknown>)['getElementById'] = (id: string) => ({ getBoundingClientRect: () => bounds.get(id), scrollIntoView() {}, setAttribute() {}, focus() {} });
    (document as unknown as Record<string, unknown>)['documentElement'] = { scrollHeight: 3000 };
    const win = window as unknown as Record<string, unknown>;
    win['innerHeight'] = 800;
    win['scrollY'] = 2200;
    const root = await mount(h(JumpBar, { sections: [{ id: 'a', key: 'dataset' }, { id: 'r1', key: 'loops' }, { id: 'r2', key: 'chains' }, { id: 'q', key: 'queue' }] }));
    vi.spyOn(root.byTag('nav')[0]!, 'getBoundingClientRect').mockReturnValue(rect(56, 104));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });   // the clock and the timers (the test DOM's frames too) move only when the test moves them
    const flush = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    const goTo = (y: number) => act(async () => { win['scrollY'] = y; bounds = at(y); window.dispatchEvent(new Event('scroll')); await vi.advanceTimersByTimeAsync(5); });
    const current = () => root.byAttr('aria-current', 'location').map((c) => c.getAttribute('data-jump')).join();
    try {
      await act(async () => { root.byAttr('data-jump', 'a')[0]!.click(); await vi.advanceTimersByTimeAsync(1); });
      await goTo(1500);
      await goTo(1100);                       // the reader stops the trip here and reads the row
      expect(current(), 'still on its way').toBe('a');
      await flush(1000);
      expect(current(), 'within its travel time').toBe('a');
      await flush(1500);                      // past the travel time, geometry unchanged, no further event
      expect(current(), 'the travel time is up with the page still').toBe('r1');
      await act(async () => { root.byAttr('data-jump', 'a')[0]!.click(); await vi.advanceTimersByTimeAsync(1); });
      await goTo(1000);                       // a new trip on its way: its recheck is pending when the page goes
      await goTo(1000);                       // a second frame on the same trip: it must not stack a second recheck
      expect(current(), 'a new trip on its way').toBe('a');
      await act(async () => { render(null, root as unknown as Element); });
      expect(vi.getTimerCount(), 'timers left after unmount').toBe(0);
    } finally {
      vi.useRealTimers();
      delete win['scrollY'];
      delete win['innerHeight'];
    }
  });
  it('the active section follows the reading line: the first section still open under it, the last at the page end, a clicked tile of the same row', () => {
    const boxes = [{ top: -900, bottom: -300 }, { top: -200, bottom: 400 }, { top: 500, bottom: 900 }];
    expect(activeSection(boxes, 100, -1, false)).toBe(1);
    expect(activeSection([{ top: -900, bottom: -300 }, { top: -800, bottom: -100 }], 100, -1, false)).toBe(1);
    expect(activeSection(boxes, 100, -1, true)).toBe(2);
    // two tiles of one row share a top: the one that was clicked keeps the mark while its row is read
    const row = [{ top: -900, bottom: -300 }, { top: 120, bottom: 600 }, { top: 120, bottom: 600 }];
    expect(activeSection(row, 100, 2, false)).toBe(2);
    expect(activeSection(row, 100, -1, false)).toBe(1);
    // a clicked section that has scrolled out of the way no longer holds the mark
    expect(activeSection(boxes, 100, 0, false)).toBe(1);
  });
  it('reads the tiles of one row one after the other, so none is skipped on the way down (owner #829 P2)', () => {
    // three tiles share a top and a bottom: the row is shared out between them, a third each
    const row = [0, 1, 2].map(() => ({ top: 200, bottom: 500 }));
    const lit = (line: number) => activeSection(row, line, -1, false);
    expect([150, 250, 299, 300, 350, 399, 400, 450, 499].map(lit)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2]);
    expect(lit(500)).toBe(2);   // the row has passed: the last of it, until the next section opens
    // a row after a single section: the single one keeps its own extent, the row starts where it ends
    const page = [{ top: -400, bottom: 120 }, ...row, { top: 600, bottom: 900 }];
    expect([100, 130, 330, 430].map((line) => activeSection(page, line, -1, false))).toEqual([0, 1, 2, 3]);
  });
  it('a clicked section that the page cannot scroll up to keeps the mark at the page end', () => {
    // the last section is short and the page ends before its heading can reach the line: the section above it is still open
    const boxes = [{ top: -100, bottom: 300 }, { top: 400, bottom: 500 }];
    expect(activeSection(boxes, 100, 1, true)).toBe(1);
    expect(activeSection(boxes, 100, 1, false)).toBe(0);
    expect(activeSection(boxes, 100, -1, true)).toBe(1);
  });
});

describe('the query pop-up', () => {
  const cards = (root: FakeElement): FakeElement[] => [...root.byAttr('data-tile'), ...root.byAttr('data-card')];
  it('every tile and strip card has one button that opens it, and nothing is open at first', async () => {
    const root = await open();
    expect(cards(root).length).toBe(10);
    for (const c of cards(root)) expect(c.byAttr('data-query-toggle').length).toBe(1);
    expect(root.byAttr('data-query-dialog').length).toBe(0);
  });
  it('opens as a modal dialog named by the card, with the Cypher, the run line and an X; the page behind is locked', async () => {
    const root = await open();
    const tile = root.byAttr('data-tile', 'loops')[0]!;
    const btn = tile.byAttr('data-query-toggle')[0]!;
    expect(btn.getAttribute('aria-controls')).toBeNull();
    await act(async () => { btn.click(); await tick(1); });
    const dlg = root.byAttr('data-query-dialog')[0]!;
    expect(dlg.localName).toBe('dialog');
    expect(modals).toEqual([dlg]);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const title = dlg.byAttr('data-query-title')[0]!;
    expect(dlg.getAttribute('aria-labelledby')).toBe(title.getAttribute('id'));
    expect(title.text).toBe(W.tiles.loops.name);
    expect(dlg.byAttr('data-cypher')[0]!.text.length).toBeGreaterThan(20);
    expect(dlg.byAttr('data-run-line')[0]!.text).toMatch(/in (<1|\d+) ms/);
    expect(dlg.byAttr('data-query-close')[0]!.getAttribute('aria-label')).toBe(W.query.close);
    expect(rootClasses.has('ins-locked')).toBe(true);
  });
  it('is open in the same commit that puts it on the page, so a key pressed the moment its text is there reaches it', async () => {
    const root = await open();
    const btn = root.byAttr('data-tile', 'loops')[0]!.byAttr('data-query-toggle')[0]!;
    btn.click();                                              // no act: only what the render itself runs is run
    for (let i = 0; i < 6; i++) await Promise.resolve();
    expect(root.byAttr('data-query-dialog')).toHaveLength(1);
    expect(modals, 'showModal ran with the render, not after the next paint').toEqual(root.byAttr('data-query-dialog'));
    await act(async () => { root.byAttr('data-query-close')[0]!.click(); await tick(1); });
  });
  const opened = async () => {
    const root = await open();
    const btn = root.byAttr('data-tile', 'chains')[0]!.byAttr('data-query-toggle')[0]!;
    await act(async () => { btn.click(); await tick(1); });
    return { root, btn };
  };
  const closed = (root: FakeElement, btn: FakeElement) => {
    expect(root.byAttr('data-query-dialog').length).toBe(0);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(rootClasses.has('ins-locked')).toBe(false);
    expect(focused.at(-1)).toBe(btn);
  };
  it('the X closes it and focus returns to the button that opened it', async () => {
    const { root, btn } = await opened();
    await act(async () => { root.byAttr('data-query-close')[0]!.click(); await tick(1); });
    closed(root, btn);
  });
  it('Esc closes it through native cancel or a keydown in the open-attribute fallback', async () => {
    const a = await opened();
    const dialog = a.root.byAttr('data-query-dialog')[0]!;
    expect(dialog.key('Escape').defaultPrevented).toBe(false);
    expect(a.root.byAttr('data-query-dialog')).toHaveLength(1);
    await act(async () => { dialog.fire('cancel', {}, false); await tick(1); });
    closed(a.root, a.btn);
    focused.length = 0;
    delete proto['showModal'];
    const b = await opened();
    await act(async () => { b.root.byAttr('data-query-dialog')[0]!.key('Escape'); await tick(1); });
    closed(b.root, b.btn);
  });
  it('a click on the backdrop (the dialog itself) closes it, a click inside does not', async () => {
    const { root, btn } = await opened();
    const dlg = root.byAttr('data-query-dialog')[0]!;
    await act(async () => { dlg.byAttr('data-cypher')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-query-dialog').length).toBe(1);
    await act(async () => { dlg.click(); await tick(1); });
    closed(root, btn);
  });
  it('leaving the page with the pop-up open lifts the lock', async () => {
    const read = okRead('insight_loops');
    const host = new FakeElement('div', null);
    await act(() => { render(h(QueryToggle, { read, title: 'Loops' }), host as unknown as Element); });
    await act(async () => { host.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
    expect(rootClasses.has('ins-locked')).toBe(true);
    await act(() => { render(null, host as unknown as Element); });
    expect(rootClasses.has('ins-locked')).toBe(false);
  });
  it('a recorded read shows the Cypher with no run line, as before', async () => {
    const read = { ...okRead('insight_loops'), ranBy: 'recorded' as const, ms: null };
    const root = await mount(h(QueryToggle, { read, title: 'Loops' }));
    await act(async () => { root.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-cypher').length).toBe(1);
    expect(root.byAttr('data-run-line').length).toBe(0);
  });
});

describe('tooltips on every chart element', () => {
  const KINDS: [string, (r: FakeElement) => FakeElement[]][] = [
    ['column bar (tiles, bands)', (r) => r.byClass('ins-bar')],
    ['ranked row', (r) => r.byClass('ins-hbar')],
    ['ring slice', (r) => r.all((e) => e.localName === 'circle' && e.className.includes('ins-s'))],
    ['ring legend row', (r) => r.byClass('ins-donut').flatMap((d) => d.byTag('li'))],
    ['incorporation year column', (r) => r.byClass('ins-years').flatMap((d) => d.byTag('li'))],
    ['sector row', (r) => r.byClass('ins-pair-row').filter((e) => !e.className.includes('head'))],
  ];
  it.each(KINDS)('every %s has a title, and a note with its count and its percent', async (_name, pick) => {
    const root = await open();
    const els = pick(root);
    expect(els.length).toBeGreaterThan(0);
    for (const el of els) {
      const title = el.getAttribute('data-tip');
      const note = el.getAttribute('data-tip-note');
      expect(title, 'title').toBeTruthy();
      expect(note, `note of ${title}`).toMatch(/\d/);
      expect(note, `note of ${title}`).toMatch(/%/);
    }
  });
  it('a two-series column names the series in each bar note', async () => {
    const root = await open();
    const notes = root.byAttr('data-card', 'bands')[0]!.byClass('ins-bar').map((b) => b.getAttribute('data-tip-note'));
    expect(notes.some((n) => n!.includes(W.strip.bands.shares))).toBe(true);
    expect(notes.some((n) => n!.includes(W.strip.bands.votes))).toBe(true);
  });
  it('each chart is ONE keyboard stop: one focusable element at tabindex 0, the rest at -1', async () => {
    const root = await open();
    const groups = root.byAttr('data-tipgroup');
    expect(groups.length).toBeGreaterThan(8);
    for (const g of groups) {
      const stops = g.byAttr('tabindex');
      expect(stops.length).toBeGreaterThan(0);
      expect(stops.filter((s) => s.getAttribute('tabindex') === '0').length).toBe(1);
      for (const s of stops) {
        expect(s.getAttribute('role')).toBe(s.localName === 'li' ? 'listitem' : 'img');
        expect(s.getAttribute('aria-label')).toBe(`${s.getAttribute('data-tip')}: ${s.getAttribute('data-tip-note')}`);
      }
    }
  });

  describe('the tooltip itself', () => {
    const build = () => {
      const root = new FakeElement('main', null);
      const group = new FakeElement('ul', null); group.setAttribute('data-tipgroup', '');
      const mk = (title: string, note: string, tab: string) => {
        const li = new FakeElement('li', null);
        li.setAttribute('data-tip', title); li.setAttribute('data-tip-note', note); li.setAttribute('tabindex', tab);
        li.box = { left: 100, top: 200, width: 40, height: 20 };
        group.appendChild(li);
        return li;
      };
      const a = mk('One', '5 (50.0% of the chart)', '0');
      const b = mk('Two', '5 (50.0% of the chart)', '-1');
      root.appendChild(group);
      return { root, a, b };
    };
    const tip = (root: FakeElement) => root.byClass('ins-tip')[0];
    const said = (root: FakeElement) => `${tip(root)!.byTag('b')[0]!.text} | ${tip(root)!.byTag('span')[0]!.text}`;
    it('shows the title and the note on hover and on focus, and hides on leave, blur and Esc', async () => {
      const { root, a, b } = build();
      const off = attachTips(root as unknown as HTMLElement, root as unknown as HTMLElement);
      a.fire('mouseover');
      expect(said(root)).toBe('One | 5 (50.0% of the chart)');
      expect(tip(root)!.getAttribute('aria-hidden')).toBe('true');
      expect(a.getAttribute('aria-describedby')).toBeNull();
      a.fire('mouseout');
      expect(tip(root)!.getAttribute('data-open')).toBeNull();
      b.fire('focusin');
      expect(tip(root)!.getAttribute('data-open')).toBe('');
      expect(said(root)).toBe('Two | 5 (50.0% of the chart)');
      b.fire('focusout');
      expect(tip(root)!.getAttribute('data-open')).toBeNull();
      a.fire('focusin');
      a.key('Escape');
      expect(tip(root)!.getAttribute('data-open')).toBeNull();
      off();
    });
    it('the arrow keys move between the elements of a chart (roving), Home and End jump', async () => {
      const { root, a, b } = build();
      const off = attachTips(root as unknown as HTMLElement, root as unknown as HTMLElement);
      a.fire('focusin');
      const ev = a.key('ArrowRight');
      expect(ev.defaultPrevented).toBe(true);
      expect(focused.at(-1)).toBe(b);
      expect(b.getAttribute('tabindex')).toBe('0');
      expect(a.getAttribute('tabindex')).toBe('-1');
      b.key('ArrowLeft');
      expect(focused.at(-1)).toBe(a);
      a.key('End');
      expect(focused.at(-1)).toBe(b);
      b.key('Home');
      expect(focused.at(-1)).toBe(a);
      off();
    });
    it('a scroll (a focus that brings the chart into view) moves the tooltip with its part instead of closing it', async () => {
      const { root, a } = build();
      const off = attachTips(root as unknown as HTMLElement, root as unknown as HTMLElement);
      a.fire('focusin');
      const before = tip(root)!.style['top'];
      a.box = { left: 100, top: 400, width: 40, height: 20 };
      window.dispatchEvent(new Event('scroll'));
      expect(tip(root)!.getAttribute('data-open')).toBe('');
      expect(tip(root)!.style['top']).not.toBe(before);
      off();
    });
    it('stays inside the window: placed above the element, clamped to the left edge', async () => {
      const { root, a } = build();
      a.box = { left: 2, top: 200, width: 40, height: 20 };
      const off = attachTips(root as unknown as HTMLElement, root as unknown as HTMLElement);
      a.fire('mouseover');
      expect(parseFloat(tip(root)!.style['left']!)).toBeGreaterThanOrEqual(8);
      off();
    });
    it('OWNER-1019: an open tooltip says the new words when its part changes them (Copy name, then Copied), and the watch ends with the page', async () => {
      const seen: { cb: () => void; target: unknown; options: Record<string, unknown> | undefined; disconnected: boolean }[] = [];
      (globalThis as Record<string, unknown>)['MutationObserver'] = class {
        rec: (typeof seen)[number];
        constructor(cb: () => void) { this.rec = { cb, target: null, options: undefined, disconnected: false }; seen.push(this.rec); }
        observe(target: unknown, options: Record<string, unknown>) { this.rec.target = target; this.rec.options = options; }
        disconnect() { this.rec.disconnected = true; }
      };
      try {
        const { root, a } = build();
        const off = attachTips(root as unknown as HTMLElement, root as unknown as HTMLElement);
        expect(seen.length).toBe(1);
        expect(seen[0]!.target).toBe(root);
        expect(seen[0]!.options).toEqual({ attributes: true, attributeFilter: ['data-tip', 'data-tip-note'], subtree: true });
        // not open: a change of words opens nothing
        a.setAttribute('data-tip', 'Elsewhere');
        seen[0]!.cb();
        expect(tip(root)!.getAttribute('data-open')).toBeNull();
        a.setAttribute('data-tip', 'Copy name');
        a.setAttribute('data-tip-note', '');
        a.fire('mouseover');
        expect(said(root)).toBe('Copy name | ');
        a.setAttribute('data-tip', 'Copied');
        seen[0]!.cb();
        expect(said(root)).toBe('Copied | ');
        expect(tip(root)!.getAttribute('data-open')).toBe('');
        off();
        expect(seen[0]!.disconnected).toBe(true);
      } finally {
        delete (globalThis as Record<string, unknown>)['MutationObserver'];
      }
    });
  });
});

describe('the entrance of a chart', () => {
  type IOCallback = (entries: { isIntersecting: boolean; target: unknown }[]) => void;
  let observed: { target: unknown; cb: IOCallback }[] = [];
  const stubIO = () => {
    observed = [];
    (globalThis as Record<string, unknown>)['IntersectionObserver'] = class {
      cb: IOCallback;
      constructor(cb: IOCallback) { this.cb = cb; }
      observe(target: unknown) { observed.push({ target, cb: this.cb }); }
      disconnect() {}
      unobserve() {}
    };
  };
  afterEach(() => { delete (globalThis as Record<string, unknown>)['IntersectionObserver']; });

  it('waits hidden until it scrolls into view, then plays once', async () => {
    stubIO();
    const root = await mount(h(Reveal, { class: 'ins-chart-body' }, h('i', null)));
    const box = root.byClass('ins-chart-body')[0]!;
    expect(box.getAttribute('data-anim')).toBe('wait');
    expect(observed.length).toBe(1);
    await act(async () => { observed[0]!.cb([{ isIntersecting: false, target: box }]); await tick(5); });
    expect(box.getAttribute('data-anim')).toBe('wait');
    await act(async () => { observed[0]!.cb([{ isIntersecting: true, target: box }]); await tick(5); });
    expect(box.getAttribute('data-anim')).toBe('go');
  });
  it('under prefers-reduced-motion nothing is hidden and nothing is observed', async () => {
    undo();
    undo = installDom({ reduced: true });
    stubIO();
    const root = await mount(h(Reveal, { class: 'ins-chart-body' }, h('i', null)));
    expect(root.byClass('ins-chart-body')[0]!.getAttribute('data-anim')).toBeNull();
    expect(observed.length).toBe(0);
  });
  it('without IntersectionObserver the chart is simply drawn', async () => {
    const root = await mount(h(Reveal, { class: 'ins-chart-body' }, h('i', null)));
    expect(root.byClass('ins-chart-body')[0]!.getAttribute('data-anim')).toBeNull();
  });
  it('the page wraps every tile, strip and people chart body', async () => {
    stubIO();
    await open();
    expect(observed.length).toBe(10);
  });
});
