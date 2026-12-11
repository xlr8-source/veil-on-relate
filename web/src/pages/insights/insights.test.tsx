// The Insights page against the S0 fake model (INSIGHTS-V2-BUILD-DESIGN 7.1 B). The page is two parts: `Dashboard` draws an InsightsModel and the state of each read, `InsightsView`
// runs the reads (useInsights) and hands them over. What this proves:
//  - every digit string on the page traces to the model (a value, a share of two model values, a time of the read) or is a rule count of the page (the 9 flags);
//  - with nothing returned the page holds no digit outside its Cypher blocks, and every card says why in a state word;
//  - a second model shows its own figures and none of the first;
//  - the five states of the page (waiting, declined, stale, recorded, not shown) and the recorded label with no time;
//  - the filters, the tile buttons and the row pick drive one list and one pane; the Cypher opens behind its toggle;
//  - the People section is mounted after the tiles and before the list, on the page's read.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { HELPER_TEXTS } from '../../core/relate/exec';
import { FakeElement, type FakeNode, installDom, mount, tick } from '../../genui/testdom';
import { FLAG_ORDER, type InsightsModel, type Read } from '../../insights/model';
import { INSIGHT_QUERIES, type InsightQuery } from '../../insights/queries';
import { RECORD_FORMAT, blankRead, insightRead, type InsightRead, type InsightsRecord } from '../../insights/run';
import { SENTINEL_MODEL, SENTINEL_ROWS, fakeInsightRead } from '../../insights/testing/fakeModel';
import { voiceViolations } from '../testkit';
import { PEOPLE } from './people/strings';

vi.mock('./people/PeopleSection', () => ({
  PeopleSection: (p: { read: InsightRead; flagged?: Set<string> | null; flagReads?: unknown[]; onRetry?: unknown }) =>
    h('section', { 'data-people': '', 'data-people-by': p.read.by, 'data-people-flagged': p.flagged ? JSON.stringify([...p.flagged]) : 'null', 'data-people-flagreads': String(p.flagReads?.length ?? 0), 'data-people-retry': typeof p.onRetry }, 'people marker'),
}));
vi.mock('./CompanyGraph', () => ({
  CompanyGraph: (p: { graph: { status: string; data: { focus: string } | null } | null; selected?: string; name?: string; loop?: unknown }) =>
    h('div', { 'data-cg': '', 'data-cg-status': p.graph?.status ?? 'none', 'data-cg-focus': p.graph?.data?.focus ?? '', 'data-cg-selected': p.selected ?? '', 'data-cg-name': p.name ?? '', 'data-cg-loop': JSON.stringify(p.loop ?? null) }),
}));
const { Dashboard, InsightsView } = await import('./Insights');
const { pct, num } = await import('./charts');
const { QueryToggle } = await import('./QueryToggle');
const { insightsDoor, baseOf } = await import('./useInsights');
const { TileFrame } = await import('./Tiles');
const charts = await import('./charts');

const W = uiText.insights;

/** The S0 sentinel model with the facts a card's sentence needs (the S0 file leaves some out): every figure is still a made-up sentinel. */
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
/** A second database: every figure shifted, so it shares no value with FULL. */
const shift = (n: number): number => n + 1000;
function shifted(x: unknown): unknown {
  if (typeof x === 'number') return x > 1000 ? shift(x) : x;
  if (Array.isArray(x)) return x.map(shifted);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, shifted(v)]));
  if (typeof x === 'string') return x.replace('Sentinel', 'Otherwise');
  return x;
}
const OTHER = shifted(FULL) as InsightsModel;

const okRead = (id: InsightQuery, ms: number | null = 5, by: Read<unknown>['ranBy'] = 'relate_tab'): Read<unknown> =>
  ({ ...blankRead(id, 'not_run'), status: 'ok', data: [], ranBy: by, ms, rows: 1 });
const allReads = (f: (id: InsightQuery) => Read<unknown>): Partial<Record<InsightQuery, Read<unknown>>> => Object.fromEntries(INSIGHT_QUERIES.map((id) => [id, f(id)]));
const liveReads = allReads((id) => okRead(id, INSIGHT_QUERIES.indexOf(id) + 41));
const blank = (status: 'waiting' | 'not_run') => allReads((id) => blankRead(id, status));
const failed = (error: NonNullable<Read<unknown>['error']>) => allReads((id) => ({ ...blankRead(id, 'not_run'), status: 'error', ranBy: 'relate_tab', error }));
const EMPTY_MODEL: InsightsModel = { base: null, kpis: {}, tiles: {}, queue: null, strip: {}, map: null };

let undo: () => void;
beforeEach(() => { undo = installDom(); });
afterEach(() => undo());

type DashProps = Parameters<typeof Dashboard>[0];
const dash = (over: Partial<DashProps> = {}): DashProps => ({ model: FULL, reads: liveReads, mode: 'live', label: 'demo', read: fakeInsightRead().read, ...over });
async function open(over: Partial<DashProps> = {}): Promise<FakeElement> {
  const root = await mount(h(Dashboard, dash(over)));
  await act(async () => { await tick(5); });
  return root;
}

/** What a person reads: text nodes kept apart (two cells never read as one number), aria-labels included, Cypher blocks left out. */
function pageText(root: FakeElement): string {
  const out: string[] = [];
  const walk = (n: FakeNode): void => {
    if (!(n instanceof FakeElement)) { out.push(n.textContent); return; }
    if (n.localName === 'pre') return;
    const label = n.getAttribute('aria-label');
    if (label) out.push(label);
    n.childNodes.forEach(walk);
  };
  walk(root);
  return out.join(' ');
}
const numbersOf = (s: string): string[] => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, ''));
const digitsOf = (x: unknown): string[] => JSON.stringify(x).match(/\d+/g) ?? [];

/** Every number the model can account for: its own digit strings, the shares the page computes from two of its values, a read's time, and the rule counts of the page. */
function traced(m: InsightsModel, reads: Partial<Record<InsightQuery, Read<unknown>>>): Set<string> {
  const ok = new Set<string>(digitsOf(m));
  const share = (a: number, b: number): void => { ok.add(pct(a, b).replace('%', '')); };
  const total = m.base?.companies ?? 0;
  for (const k of Object.values(m.kpis)) share(k!.part, k!.of);
  for (const t of Object.values(m.tiles)) share(t!.share.part, t!.share.of);
  const a = m.tiles.address;
  if (a) { share(a.facts.other_flag!, a.value); share(a.facts.single_other_flag!, a.facts.single!); }
  for (const s of m.strip.sectors ?? []) { share(s.all, total); if (s.flagged !== null && m.queue) share(s.flagged, m.queue.total); }
  const yrs = (m.strip.years ?? []).map((y) => Number(y.year));
  for (const y of yrs) ok.add(String(y));
  if (m.strip.bandFacts) ok.add(String(m.strip.bandFacts.links - m.strip.bandFacts.numeric));
  for (const b of m.tiles.offshore?.bars ?? []) ok.add(String((b.values[0] ?? 0) + (b.values[1] ?? 0)));
  for (const r of m.map?.rows ?? []) share(r.companies, m.map!.totals.companies);   // the share in each map dot's tooltip
  const sum = (m.strip.status ?? []).reduce((n, s) => n + s.companies, 0);
  ok.add(String(sum));
  for (const s of m.strip.status ?? []) share(s.companies, sum);
  for (const r of Object.values(reads)) if (r?.ms !== null && r?.ms !== undefined) ok.add(String(r.ms));
  ok.add(String(FLAG_ORDER.length));
  ok.add('1');                                 // the "under 1 point" rule of the sector card and "<1 ms"
  for (const x of ['0', '1']) ok.add(x);
  return ok;
}

describe('the words', () => {
  it('no insights.* word holds a digit', () => {
    expect(JSON.stringify(W)).not.toMatch(/[0-9]/);
  });
  it('no em dash or en dash in a word', () => {
    expect(JSON.stringify(W)).not.toMatch(new RegExp('[\\u2013\\u2014]'));
  });
});

describe('the help text is short and says only what the reader needs at that point (owner #956)', () => {
  it('the dataset section has no filler lead under its heading, the tiles lead is the one instruction, and the People lead is one short line', async () => {
    const root = await mount(h(Dashboard, dash()));
    await act(async () => { await tick(5); });
    expect(pageText(root)).not.toContain('The whole register');
    expect(W.tiles.lead).toBe('Show in list on a tile filters the list below.');
    expect(PEOPLE.lead.length).toBeLessThanOrEqual(40);
    const dataset = root.byAttr('data-section', 'dataset')[0]!;
    expect(dataset.byClass('ins-section-head')[0]!.byTag('p')).toHaveLength(0);
  });
});

describe('the words describe what the tiles draw (review finding 6)', () => {
  it('FIX6 the offshore rule names no dots, and the tiles lead names the one control that filters the list', async () => {
    expect(W.tiles.offshore.rule).not.toMatch(/dot/i);
    expect(JSON.stringify(W.tiles)).not.toMatch(/accent dot/i);
    expect(W.tiles.lead).toContain(W.tiles.show);
    expect(W.tiles.lead).not.toMatch(/select a tile/i);
    const root = await mount(h(Dashboard, dash()));
    await act(async () => { await tick(5); });
    expect(pageText(root)).toContain(W.tiles.lead);
    // every tile with a flag has that control, and no other tile control filters the list
    for (const tile of root.byAttr('data-tile')) expect(tile.byAttr('data-show').length).toBe(1);
  });
});

describe('the exports the People section builds on', () => {
  it('Cols, HBars, Top3, QueryToggle and TileFrame exist', () => {
    for (const f of [charts.Cols, charts.HBars, charts.Top3, QueryToggle, TileFrame]) expect(typeof f).toBe('function');
    expect(num(7711)).toBe('7,711');
    expect(pct(1, 8)).toBe('12.5%');
  });
});

describe('the figures (hard limit 1)', () => {
  it('every number on the page traces to the model, a share of two of its values, a read time or a rule count', async () => {
    const root = await open();
    const text = pageText(root);
    expect(numbersOf(text).length).toBeGreaterThan(60);
    const ok = traced(FULL, liveReads);
    expect(numbersOf(text).filter((n) => !ok.has(n)), text).toEqual([]);
  });
  it('the headline row shows the six sentinel values, each with its share of the companies', async () => {
    const root = await open();
    const cells = root.byAttr('data-kpi');
    expect(cells.map((c) => c.getAttribute('data-kpi'))).toEqual(['flagged', 'loops', 'offshore', 'no_controller', 'address', 'phoenix']);
    for (const [id, k] of Object.entries(FULL.kpis)) {
      const cell = root.byAttr('data-kpi', id)[0]!;
      expect(cell.text).toContain(num(k!.value));
      expect(cell.text).toContain(pct(k!.part, k!.of));
    }
  });
  it('each tile shows its value, its share and its worst three', async () => {
    const root = await open();
    for (const [id, t] of Object.entries(FULL.tiles)) {
      const tile = root.byAttr('data-tile', id)[0]!;
      expect(tile.text, id).toContain(num(t!.value));
      for (const r of t!.top) expect(tile.text, id).toContain(r.name);
    }
    expect(root.byAttr('data-tile', 'phoenix')[0]!.text).toContain(`${num(7784)} active of ${num(7785)}`);
  });
  it('the queue shows every company of the model, flagged first, with their chips and the count of each; an unflagged one says so and counts 0 (OWNER-963)', async () => {
    const root = await open();
    const rows = root.byAttr('data-row');
    expect(rows.map((r) => r.getAttribute('data-row'))).toEqual(['c:S1', 'c:S2', 'c:S3']);
    expect(rows[2]!.byClass('ins-chip')).toHaveLength(0);
    expect(rows[2]!.text).toContain(W.queue.none);
    expect(rows[2]!.text).toContain(W.queue.count.replace('{count}', '0').replace('{flags}', '9'));
    expect(rows[0]!.text).toContain('Sentinel One Ltd');
    expect(rows[0]!.text).toContain(W.flags.loop);
    expect(rows[0]!.text).toContain(W.queue.count.replace('{count}', '3').replace('{flags}', '9'));
    const weak = rows[0]!.byClass('ins-chip').find((c) => c.text === W.flags.officer)!;
    expect(weak.getAttribute('data-weak')).toBe('');
    expect(root.byAttr('data-filter', 'all')[0]!.text).toBe(`${W.queue.all} ${num(FULL.queue!.all.length)}`);
    expect(root.byAttr('data-filter', 'loop')[0]!.text).toContain(num(FULL.queue!.byFlag.loop));
  });
  it('a second model shows its own figures and none of the first', async () => {
    const root = await open({ model: OTHER });
    const text = pageText(root);
    expect(text).toContain(num(shift(7711)));
    expect(text).toContain('Otherwise One Ltd');
    for (const n of [7711, 7722, 7733, 7744, 7755, 7766, 7701, 7702]) expect(numbersOf(text), String(n)).not.toContain(String(n));
    expect(text).not.toContain('Sentinel');
    expect(numbersOf(text).filter((n) => !traced(OTHER, liveReads).has(n))).toEqual([]);
  });
  it('the intro says the companies and links of the base', async () => {
    const root = await open();
    expect(pageText(root)).toContain(`${num(7701)} companies and ${num(7702)} control links`);
    const none = await open({ model: { ...FULL, base: null } });
    expect(pageText(none)).toContain(W.intro_plain);
  });
});

// OWNER-963 (owner #963): "Which companies first?" lists ALL the companies of the loaded file, as its heading says. It used to list only the flagged ones, and only ten of them
// (six on a phone). The list is as long as the file's company count, in one scrolling card, on the demo and on a file the visitor opened.
describe('Which companies first? lists them all (OWNER-963)', () => {
  /** A model holding `n` companies of which the first `flagged` carry flags, in the order the model ranks them. */
  const modelOf = (n: number, flagged: number): InsightsModel => {
    const all = Array.from({ length: n }, (_, i) => ({ rank: i + 1, id: `c:L${String(i).padStart(5, '0')}`, name: `List Company ${i} Ltd`, flags: i < flagged ? (i % 2 === 0 ? ['loop', 'chain'] as const : ['chain'] as const) : [] }));
    const rows = all.slice(0, flagged).map((r) => ({ ...r, flags: [...r.flags] }));
    return { ...FULL, base: { companies: n, links: 7702 }, queue: { rows, all: all.map((r) => ({ ...r, flags: [...r.flags] })), total: flagged, byFlag: { ...FULL.queue!.byFlag, loop: Math.ceil(flagged / 2), chain: flagged }, max: 2 } };
  };
  it('draws one row for every company, with no cap at ten or six, and the card says so: "Showing N of N companies"', async () => {
    const root = await open({ model: modelOf(240, 37) });
    expect(root.byAttr('data-row')).toHaveLength(240);
    expect(root.byClass('more')).toHaveLength(0);
    expect(root.byClass('only-wide')).toHaveLength(0);
    expect(root.byClass('only-narrow')).toHaveLength(0);
    const foot = root.byClass('ins-list-foot')[0]!.text;
    expect(foot).toContain(W.queue.showing.replace('{shown}', '240').replace('{total}', '240'));
    expect(root.byAttr('data-filter', 'all')[0]!.text).toContain('240');
    expect(root.byAttr('role', 'table')[0]!.getAttribute('aria-rowcount')).toBe('241');   // the 240 companies and the header row
  });
  it('the count of rows equals the company count of the model, whatever it is (1 company, 1 flagged, a file of 5,003)', async () => {
    for (const [n, flagged] of [[1, 0], [1, 1], [5003, 120]] as const) {
      const root = await open({ model: modelOf(n, flagged) });
      expect(root.byAttr('data-row'), `${n} companies`).toHaveLength(n);
      expect(root.byAttr('data-filter', 'all')[0]!.text).toBe(`${W.queue.all} ${num(n)}`);
      expect(root.byClass('ins-list-foot')[0]!.text).toContain(W.queue.showing.replace('{shown}', num(n)).replace('{total}', num(n)));
    }
  });
  it('a flag filter keeps its flagged companies only, and the card counts them against all of the file\'s companies', async () => {
    const root = await open({ model: modelOf(240, 37) });
    await act(async () => { root.byAttr('data-filter', 'loop')[0]!.click(); await tick(2); });
    const rows = root.byAttr('data-row');
    expect(rows).toHaveLength(19);
    expect(root.byClass('ins-list-foot')[0]!.text).toContain(W.queue.showing.replace('{shown}', '19').replace('{total}', '240'));
    await act(async () => { root.byAttr('data-filter', 'all')[0]!.click(); await tick(2); });
    expect(root.byAttr('data-row')).toHaveLength(240);
  });
  it('a file with no flagged company still lists its companies, in ID order, each saying it carries no flag', async () => {
    const root = await open({ model: modelOf(5, 0) });
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:L00000', 'c:L00001', 'c:L00002', 'c:L00003', 'c:L00004']);
    for (const r of root.byAttr('data-row')) expect(r.text).toContain(W.queue.none);
    expect(root.byClass('ins-list-empty')).toHaveLength(0);
  });
  it('a filter with no company says so under the header, and the first row of the file is not pretended to match', async () => {
    const root = await open({ model: modelOf(5, 0) });
    await act(async () => { root.byAttr('data-filter', 'loop')[0]!.click(); await tick(2); });
    expect(root.byAttr('data-row')).toHaveLength(0);
    expect(root.byClass('ins-list-empty')[0]!.text).toBe(W.queue.empty);
  });
  it('the rows sit in one scrolling box under a header that stays, so 5,003 rows are one card, not a page', async () => {
    const root = await open({ model: modelOf(30, 3) });
    const box = root.byClass('ins-rows')[0]!;
    expect(box.getAttribute('role')).toBe('table');
    expect(box.getAttribute('tabindex')).toBe('0');
    expect(box.getAttribute('aria-label')).toBe(W.queue.title);
    expect(box.byAttr('data-row')).toHaveLength(30);
    expect(box.byClass('head')).toHaveLength(1);
  });
  it('every word of the list passes the voice rules', () => {
    for (const k of ['all', 'none', 'showing', 'lead'] as const) expect(voiceViolations(W.queue[k]), k).toEqual([]);
    expect(W.queue.all).toBe('All companies');
  });
});

describe('nothing returned', () => {
  for (const [name, reads, model] of [
    ['waiting', blank('waiting'), EMPTY_MODEL], ['not run', blank('not_run'), EMPTY_MODEL], ['failed', failed('failed'), EMPTY_MODEL],
    ['too large', failed('too_large'), EMPTY_MODEL], ['read only', failed('read_only'), EMPTY_MODEL],
    ['empty', allReads((id) => ({ ...blankRead(id, 'not_run'), status: 'empty', data: [], ranBy: 'relate_tab', ms: 3, rows: 0 })), EMPTY_MODEL],
  ] as const) {
    it(`${name}: no digit outside the Cypher, and every card says why`, async () => {
      const root = await open({ model, reads, mode: name === 'waiting' ? 'waiting' : name === 'not run' ? 'declined' : 'live' });
      const text = pageText(root);
      expect(text, text).not.toMatch(/\d/);
      const cards = [...root.byAttr('data-kpi'), ...root.byAttr('data-tile'), ...root.byAttr('data-card')];
      expect(cards.length).toBe(6 + 6 + 4);
      const word = name === 'waiting' ? W.states.waiting : name === 'not run' ? W.states.not_run : name === 'failed' ? W.states.failed
        : name === 'too large' ? W.states.too_large : name === 'read only' ? W.states.read_only : W.states.empty;
      for (const c of cards) expect(c.text, c.getAttribute('data-kpi') ?? c.getAttribute('data-tile') ?? c.getAttribute('data-card')!).toContain(word);
      expect(root.byAttr('data-row').length).toBe(0);
    });
  }
  it('a card whose reads are fine but whose piece the shaper withheld says Unavailable', async () => {
    const root = await open({ model: { ...FULL, tiles: { ...FULL.tiles, loops: undefined } } });
    expect(root.byAttr('data-tile', 'loops')[0]!.text).toContain(W.states.unavailable);
    expect(root.byAttr('data-tile', 'chains')[0]!.text).not.toContain(W.states.unavailable);
  });
  it('a failed read has a Retry that asks for that read again', async () => {
    const onRetry = vi.fn();
    const reads = { ...liveReads, insight_loops: { ...blankRead('insight_loops', 'not_run'), status: 'error' as const, ranBy: 'relate_tab' as const, error: 'failed' as const } };
    const root = await open({ model: { ...FULL, tiles: { ...FULL.tiles, loops: undefined } }, reads, onRetry });
    const retry = root.byAttr('data-tile', 'loops')[0]!.byAttr('data-retry')[0]!;
    expect(retry.text).toBe(W.states.retry);
    retry.click();
    expect(onRetry).toHaveBeenCalledWith('insight_loops');
  });
  it('every card still shows its Cypher before Relate is ready', async () => {
    const root = await open({ model: EMPTY_MODEL, reads: blank('waiting'), mode: 'waiting' });
    for (const tile of root.byAttr('data-tile')) expect(tile.byAttr('data-query-toggle').length).toBe(1);
  });
});

describe('the states of the page', () => {
  it('waiting: the head says Relate is starting and no number is drawn', async () => {
    const root = await open({ model: EMPTY_MODEL, reads: blank('waiting'), mode: 'waiting', why: uiText.tab_runtime.starting });
    expect(root.byAttr('data-head-state')[0]!.text).toContain(uiText.tab_runtime.starting);
    expect(root.byAttr('data-start').length).toBe(0);
  });
  it('declined: one Start Relate button, which starts it', async () => {
    const onStart = vi.fn();
    const root = await open({ model: EMPTY_MODEL, reads: blank('not_run'), mode: 'declined', onStart });
    const start = root.byAttr('data-start')[0]!;
    expect(start.text).toBe(W.states.start);
    start.click();
    expect(onStart).toHaveBeenCalled();
  });
  it('stale: says the tab holds another copy, with Retry', async () => {
    const root = await open({ model: EMPTY_MODEL, reads: blank('not_run'), mode: 'stale', onStart: () => {} });
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.stale);
    expect(root.byAttr('data-start')[0]!.text).toBe(W.states.retry);
  });
  it('recorded: the label is in the head and in every card, and no time shows anywhere', async () => {
    const reads = allReads((id) => okRead(id, null, 'recorded'));
    const root = await open({ reads, mode: 'recorded', onStart: () => {} });
    expect(root.byAttr('data-recorded').length).toBe(1);
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.recorded);
    for (const tile of root.byAttr('data-tile')) expect(tile.text).toContain(W.states.recorded_tag);
    expect(pageText(root)).not.toMatch(/\bms\b/);
    expect(root.byAttr('data-start')[0]!.text).toBe(W.states.retry);
  });
  it('not shown (Relate could not start and the store is not the demo): the word, Retry, and no figure', async () => {
    const root = await open({ model: EMPTY_MODEL, reads: blank('not_run'), mode: 'unavailable', onStart: () => {} });
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.no_relate);
    expect(root.byAttr('data-recorded').length).toBe(0);
    expect(pageText(root)).not.toMatch(/\d/);
  });
  it('the demo carries no Fictional tag in the head (owner #953); another store gets the neutral line, before any section', async () => {
    const root = await open();
    expect(root.byAttr('data-data-label')).toHaveLength(0);
    expect(pageText(root)).not.toMatch(/fiction/i);
    const loaded = await open({ label: 'loaded' });
    const html: string[] = [];
    const walk = (n: FakeNode): void => { if (n instanceof FakeElement) { html.push(n.getAttribute('data-data-label') ? 'LABEL' : n.getAttribute('data-section') ? 'SECTION' : ''); n.childNodes.forEach(walk); } };
    walk(loaded);
    expect(html.filter(Boolean)[0]).toBe('LABEL');
    expect(loaded.byAttr('data-data-label', 'loaded')[0]!.text).toBe(W.label.loaded);
    expect(loaded.byAttr('data-data-label', 'tag').length).toBe(0);
  });
});

describe('the query behind each card', () => {
  it('opens on one click, holds the Cypher whole, and says the time of this read', async () => {
    const root = await open();
    const tile = root.byAttr('data-tile', 'loops')[0]!;
    const btn = tile.byAttr('data-query-toggle')[0]!;
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    await act(async () => { btn.click(); await tick(1); });
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    const pre = tile.byAttr('data-cypher')[0]!;
    expect(pre.text.replace(/\s+/g, '')).toBe(HELPER_TEXTS.insight_loops.replace(/\s+/g, ''));
    expect(tile.byAttr('data-run-line')[0]!.text).toMatch(/in (<1|\d+) ms/);
  });
  it('each tile and strip card names its own read (the Offshore card, drawn as the map, names insight_jurisdictions)', async () => {
    const root = await open();
    const want: Record<string, InsightQuery> = { loops: 'insight_loops', chains: 'insight_chains', offshore: 'insight_jurisdictions', address: 'insight_address', phoenix: 'insight_groups', holdings: 'insight_holdings' };
    for (const [id, q] of Object.entries(want)) {
      const tile = root.byAttr('data-tile', id)[0]!;
      await act(async () => { tile.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
      expect(tile.byAttr('data-cypher')[0]!.text.replace(/\s+/g, ''), id).toBe(HELPER_TEXTS[q].replace(/\s+/g, ''));
    }
  });
  it('the recorded fallback shows the Cypher but no run line', async () => {
    const root = await open({ reads: allReads((id) => okRead(id, null, 'recorded')), mode: 'recorded' });
    const tile = root.byAttr('data-tile', 'loops')[0]!;
    await act(async () => { tile.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
    expect(tile.byAttr('data-run-line').length).toBe(0);
  });
});

describe('the list, the filters and the pane', () => {
  it('a filter chip filters the list and says how many are shown', async () => {
    const root = await open();
    const chip = root.byAttr('data-filter', 'chain')[0]!;
    await act(async () => { chip.click(); await tick(1); });
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(root.byAttr('data-filter', 'all')[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:S1', 'c:S2']);
    await act(async () => { root.byAttr('data-filter', 'officer')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:S1']);
    await act(async () => { root.byAttr('data-filter', 'psc')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-row').length).toBe(0);
    expect(pageText(root)).toContain(W.queue.empty);
  });
  it('Show in list on a tile filters the list by that flag', async () => {
    const root = await open();
    const btn = root.byAttr('data-tile', 'loops')[0]!.byAttr('data-show')[0]!;
    expect(btn.text).toBe(W.tiles.show);
    await act(async () => { btn.click(); await tick(1); });
    expect(root.byAttr('data-filter', 'loop')[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:S1']);
  });
  it('the first row is selected; picking another row moves the pane, with the reason of each flag', async () => {
    const root = await open();
    const pane = root.byAttr('data-pane')[0]!;
    expect(pane.text).toContain('Sentinel One Ltd');
    expect(root.byAttr('data-row', 'c:S1')[0]!.getAttribute('aria-selected')).toBe('true');
    expect(pane.text).toContain(W.reasons.loop);
    await act(async () => { root.byAttr('data-row', 'c:S2')[0]!.byTag('button')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-pane')[0]!.text).toContain('Sentinel Two Ltd');
    expect(root.byAttr('data-pane')[0]!.text).not.toContain('Sentinel One Ltd');
    expect(root.byAttr('data-row', 'c:S2')[0]!.getAttribute('aria-selected')).toBe('true');
  });
  it('a tile\'s worst three can be picked into the pane', async () => {
    const root = await open();
    const pick = root.byAttr('data-tile', 'chains')[0]!.byAttr('data-pick', 'c:S2')[0]!;
    await act(async () => { pick.click(); await tick(1); });
    expect(root.byAttr('data-pane')[0]!.text).toContain('Sentinel Two Ltd');
  });
  it('FIX3 a failed officers read with the other cohorts fine: the list says why and offers Retry for it', async () => {
    const onRetry = vi.fn();
    const reads = { ...liveReads, insight_officers: { ...blankRead('insight_officers', 'not_run'), status: 'error' as const, ranBy: 'relate_tab' as const, error: 'failed' as const } };
    const root = await open({ model: { ...FULL, queue: null }, reads, onRetry });
    const list = root.byAttr('data-section', 'queue')[0]!;
    expect(list.text).not.toContain(W.states.unavailable);
    const retry = list.byAttr('data-retry')[0]!;
    retry.click();
    expect(onRetry).toHaveBeenCalledWith('insight_officers');
  });
  it('FIX4 a filter that excludes the first company moves the pane to the company the list shows', async () => {
    const queue = { ...FULL.queue!, rows: [{ rank: 1, id: 'c:S1', name: 'Sentinel One Ltd', flags: ['loop'] as never }, { rank: 2, id: 'c:S2', name: 'Sentinel Two Ltd', flags: ['chain'] as never }] };
    const root = await open({ model: { ...FULL, queue } });
    expect(root.byAttr('data-pane')[0]!.text).toContain('Sentinel One Ltd');
    await act(async () => { root.byAttr('data-filter', 'chain')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:S2']);
    expect(root.byAttr('data-row', 'c:S2')[0]!.getAttribute('aria-selected')).toBe('true');
    expect(root.byAttr('data-pane')[0]!.text).toContain('Sentinel Two Ltd');
    expect(root.byAttr('data-pane')[0]!.text).not.toContain('Sentinel One Ltd');
    await act(async () => { root.byAttr('data-filter', 'psc')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-row').length).toBe(0);
    expect(root.byAttr('data-pane')[0]!.text).toContain(W.pane.none);
  });
  it('FIX4 picking a company from a tile outside the active filter shows it in the list and the pane together', async () => {
    const root = await open();
    await act(async () => { root.byAttr('data-filter', 'officer')[0]!.click(); await tick(1); });
    expect(root.byAttr('data-row').map((r) => r.getAttribute('data-row'))).toEqual(['c:S1']);
    await act(async () => { root.byAttr('data-tile', 'chains')[0]!.byAttr('data-pick', 'c:S2')[0]!.click(); await tick(1); });
    const shown = root.byAttr('data-row').map((r) => r.getAttribute('data-row'));
    expect(shown).toContain('c:S2');
    expect(root.byAttr('data-row', 'c:S2')[0]!.getAttribute('aria-selected')).toBe('true');
    expect(root.byAttr('data-pane')[0]!.text).toContain('Sentinel Two Ltd');
  });
  it('the pane without a queue says no company is selected', async () => {
    const root = await open({ model: { ...FULL, queue: null } });
    expect(root.byAttr('data-pane')[0]!.text).toContain(W.pane.none);
  });
  it('there is no Open in Explore button (the design cuts it for the freeze)', async () => {
    expect(pageText(await open())).not.toContain(W.pane.open);
  });
});

describe('the sections', () => {
  it('head, headline row, dataset strip, tiles, people, list: in that order, with the ids the jump bar goes to', async () => {
    const root = await open();
    const order = root.byAttr('data-section').map((s) => s.getAttribute('data-section'));
    expect(order).toEqual(['kpis', 'dataset', 'tiles', 'people', 'queue']);
    for (const id of ['dataset', 'loops', 'chains', 'offshore', 'address', 'phoenix', 'holdings', 'queue']) expect(root.find((e) => e.getAttribute('id') === id), id).not.toBeNull();
    expect(root.byTag('h1')[0]!.text).toBe(W.title);
  });
  it('mounts the People section on the page read, after the tiles', async () => {
    const read = fakeInsightRead({ by: 'relate_local' }).read;
    const root = await open({ read });
    const people = root.byAttr('data-people')[0]!;
    expect(people.getAttribute('data-people-by')).toBe('relate_local');
    expect(people.parentNode).toBe(root.byAttr('data-section', 'people')[0]);
  });
  it('without a read there is no People section (nothing to run)', async () => {
    const root = await open({ read: null, mode: 'waiting', model: EMPTY_MODEL, reads: blank('waiting') });
    expect(root.byAttr('data-people').length).toBe(0);
  });
  it('the footer is drawn last', async () => {
    const root = await mount(h(Dashboard, { ...dash(), footer: h('p', { 'data-foot': '' }, 'door line') }));
    const main = root.byTag('main')[0]!;
    expect((main.childNodes.at(-1) as FakeElement).getAttribute('data-foot')).toBe('');
  });
  it('the dataset strip holds four cards and the tiles six, and the strip names its reads', async () => {
    const root = await open();
    expect(root.byAttr('data-card').map((c) => c.getAttribute('data-card'))).toEqual(['status', 'years', 'sectors', 'bands']);
    expect(root.byAttr('data-tile').length).toBe(6);
    expect(pageText(root)).toContain(W.strip.title);
    expect(pageText(root)).toContain(W.tiles.title);
    expect(pageText(root)).toContain(W.queue.title);
  });
});

describe('the text equivalents of the charts (review finding 5)', () => {
  it('names each year stop with its count and share', async () => {
    const root = await open();
    const card = root.byAttr('data-card', 'years')[0]!;
    const years = card.byClass('ins-years')[0]!;
    expect(years.getAttribute('aria-label')).toBe(W.strip.years.name);
    expect(years.getAttribute('aria-hidden')).toBeNull();
    const items = years.byTag('li').map((li) => li.getAttribute('aria-label'));
    expect(items).toEqual(['1901: 7,794 (50.0% of the chart)', '1902: 7,795 (50.0% of the chart)']);
    for (const bar of years.byTag('i')) expect(bar.getAttribute('aria-hidden')).toBe('true');
  });
  it('FIX5 a shared column chart names the series of each value (bands: shares and votes; holdings: micro and dormant)', async () => {
    const root = await open();
    const bands = root.byAttr('data-card', 'bands')[0]!;
    const names = (card: FakeElement) => card.byClass('ins-bar').map((e) => e.getAttribute('aria-label')).join(' | ');
    expect(names(bands)).toContain(W.strip.bands.shares);
    expect(names(bands)).toContain(W.strip.bands.votes);
    const holdings = names(root.byAttr('data-tile', 'holdings')[0]!);
    expect(holdings).toContain(W.tiles.holdings.micro);
    expect(holdings).toContain(W.tiles.holdings.dormant);
    // a chart of one value per column adds no series word
    const chains = names(root.byAttr('data-tile', 'chains')[0]!);
    expect(chains).not.toContain(W.tiles.holdings.micro);
    expect(chains).not.toContain(W.tiles.holdings.dormant);
  });
});

describe('the sector card', () => {
  const sectors: { section: string; all: number; flagged: number | null }[] = [{ section: 'G', all: 400, flagged: 80 }, { section: 'M', all: 300, flagged: 60 }, { section: 'F', all: 100, flagged: 30 }];
  const withSectors = (s: typeof sectors, queueTotal = 200): InsightsModel => ({
    ...FULL, base: { companies: 1000, links: 1100 }, queue: { ...FULL.queue!, total: queueTotal }, strip: { ...FULL.strip, sectors: s },
  });
  it('says no sector stands out when every flagged share is within one point of its share of all', async () => {
    const root = await open({ model: withSectors([{ section: 'G', all: 400, flagged: 80 }, { section: 'M', all: 300, flagged: 60 }]) });
    expect(root.byAttr('data-card', 'sectors')[0]!.text).toContain(W.strip.sectors.same);
  });
  it('names the sector with the widest gap when one stands out, and names every sector by its section word', async () => {
    const root = await open({ model: withSectors(sectors) });
    const card = root.byAttr('data-card', 'sectors')[0]!;
    expect(card.text).not.toContain(W.strip.sectors.same);
    expect(card.text).toContain(W.strip.sectors.names.G);
    expect(card.text).toContain(W.strip.sectors.names.F);
    expect(card.text).toContain(pct(400, 1000));
    expect(card.text).toContain(pct(80, 200));
  });
  it('without the flagged count (null) only the share of all shows', async () => {
    const root = await open({ model: withSectors(sectors.map((s) => ({ ...s, flagged: null }))) });
    const card = root.byAttr('data-card', 'sectors')[0]!;
    expect(card.text).toContain(pct(400, 1000));
    expect(card.text).not.toContain(W.strip.sectors.flagged);
  });
});

describe('InsightsView (the reads)', () => {
  const recorded = (): InsightsRecord => ({
    format: RECORD_FORMAT, relate: 'x', rl_sha256: 'x', recorded_on: 'x', where: 'cli',
    queries: Object.fromEntries(INSIGHT_QUERIES.map((id) => [id, { sha256: 'x', rows: SENTINEL_ROWS[id] }])) as InsightsRecord['queries'],
  });
  const view = async (props: Partial<Parameters<typeof InsightsView>[0]> & Pick<Parameters<typeof InsightsView>[0], 'door'>) => {
    const root = await mount(h(InsightsView, { label: 'demo', loadRecord: async () => null, ...props }));
    await act(async () => { await tick(30); });
    return root;
  };
  it('live: asks the base, then every read once, in the run order, and draws the state of each', async () => {
    const f = fakeInsightRead({ ms: 7 });
    const root = await view({ door: { kind: 'live', read: f.read } });
    const ids = f.asked.map((a) => (a.ref as { id: string }).id);
    expect(ids.slice(0, 2)).toEqual(['counts_nodes', 'counts_rels']);
    expect(ids.slice(2, 2 + INSIGHT_QUERIES.length)).toEqual([...INSIGHT_QUERIES]);
    expect(root.byAttr('data-people-by')[0]!.getAttribute('data-people-by')).toBe('relate_tab');
    expect(root.byAttr('data-recorded').length).toBe(0);
    expect(root.byAttr('data-start').length).toBe(0);
  });
  it('waiting: nothing is asked', async () => {
    const f = fakeInsightRead();
    const root = await view({ door: { kind: 'waiting', status: uiText.tab_runtime.starting } });
    expect(f.asked.length).toBe(0);
    expect(root.byAttr('data-head-state')[0]!.text).toContain(uiText.tab_runtime.starting);
    expect(pageText(root)).toContain(W.states.waiting);
  });
  it('declined: nothing is asked and Start runs onStart', async () => {
    const onStart = vi.fn();
    const root = await view({ door: { kind: 'declined' }, onStart });
    expect(pageText(root)).toContain(W.states.not_run);
    root.byAttr('data-start')[0]!.click();
    expect(onStart).toHaveBeenCalled();
  });
  it('fallback on the demo store: the recorded rows, labelled, with no time', async () => {
    const root = await view({ door: { kind: 'fallback', why: null }, loadRecord: async () => recorded() });
    expect(root.byAttr('data-recorded').length).toBe(1);
    expect(root.byAttr('data-people-by')[0]!.getAttribute('data-people-by')).toBe('recorded');
    expect(pageText(root)).not.toMatch(/\bms\b/);
  });
  it('fallback on another store: no recorded read is even fetched, and the page says it has nothing to show', async () => {
    const loadRecord = vi.fn(async () => recorded());
    const root = await view({ door: { kind: 'fallback', why: null }, label: 'loaded', loadRecord });
    expect(loadRecord).not.toHaveBeenCalled();
    expect(root.byAttr('data-recorded').length).toBe(0);
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.no_relate);
  });
  it('FIX1 every live read empty: the page draws no figure, not even the intro counts', async () => {
    const empty = Object.fromEntries([...Object.keys(SENTINEL_ROWS)].map((id) => [id, []])) as Record<string, never[]>;
    const f = fakeInsightRead({ rows: empty });
    const root = await view({ door: { kind: 'live', read: f.read } });
    const text = pageText(root);
    expect(text, text).not.toMatch(/\d/);
    expect(text).toContain(W.intro_plain);
  });
  it('FIX1 a base that really counts zero companies still says zero (rows came back)', () => {
    const ok = (query: string, data: Record<string, unknown>[]) => ({ ...blankRead('counts_nodes', 'not_run'), query, status: 'ok' as const, data, rows: data.length });
    const base = baseOf({}, { counts_nodes: ok('counts_nodes', [{ l: ['Person'], k: 5 }]) as never, counts_rels: ok('counts_rels', [{ t: 'OFFICER_OF', k: 2 }]) as never });
    expect(base).toEqual({ companies: 0, links: 0 });
    const none = (query: string) => ({ ...blankRead('counts_nodes', 'not_run'), query, status: 'empty' as const, data: [], rows: 0 });
    expect(baseOf({}, { counts_nodes: none('counts_nodes') as never, counts_rels: none('counts_rels') as never })).toBeNull();
  });
  it('FIX2 the recorded status is pending until the recorded rows exist, then recorded', async () => {
    let release: (r: InsightsRecord) => void = () => {};
    const loadRecord = () => new Promise<InsightsRecord | null>((res) => { release = res; });
    const root = await view({ door: { kind: 'fallback', why: null }, loadRecord });
    expect(root.byAttr('data-recorded').length).toBe(0);
    expect(root.byAttr('data-head-state')[0]!.text).not.toContain(W.states.recorded);
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.recorded_wait);
    expect(root.byAttr('data-door')[0]!.getAttribute('data-door')).toBe('pending');
    expect(root.byAttr('data-row').length).toBe(0);
    await act(async () => { release(recorded()); await tick(30); });
    expect(root.byAttr('data-recorded').length).toBe(1);
    expect(root.byAttr('data-door')[0]!.getAttribute('data-door')).toBe('recorded');
  });
  it('FIX2 a record that does not load never shows the recorded status', async () => {
    const root = await view({ door: { kind: 'fallback', why: null }, loadRecord: async () => null });
    expect(root.byAttr('data-recorded').length).toBe(0);
    expect(root.byAttr('data-head-state')[0]!.text).toContain(W.states.no_relate);
  });
  it('FIX2 a store that refused (read only) says why in the recorded head, not that Relate could not start', async () => {
    const refusing = insightRead('relate_tab', async () => { const { RelateTabError } = await import('../../core/relate/runner'); throw new RelateTabError('refused', 'read_only_unavailable', 'x'); });
    const root = await view({ door: { kind: 'live', read: refusing }, loadRecord: async () => recorded() });
    const head = root.byAttr('data-head-state')[0]!.text;
    expect(head).toContain(W.states.read_only);
    expect(head).not.toContain('could not start');
  });
  it('a store that answers read_only falls back the same way (the demo gets the record, another store the word)', async () => {
    const refusing = insightRead('relate_tab', async () => { const { RelateTabError } = await import('../../core/relate/runner'); throw new RelateTabError('refused', 'read_only_unavailable', 'x'); });
    const demo = await view({ door: { kind: 'live', read: refusing }, loadRecord: async () => recorded() });
    expect(demo.byAttr('data-recorded').length).toBe(1);
    const other = await view({ door: { kind: 'live', read: refusing }, label: 'loaded', loadRecord: async () => recorded() });
    expect(other.byAttr('data-recorded').length).toBe(0);
    expect(other.byAttr('data-head-state')[0]!.text).toContain(W.states.read_only);
  });
  it('a failed read leaves its card with the failed word and the others untouched; Retry asks that read again', async () => {
    let fail = true;
    const asked: string[] = [];
    const read = insightRead('relate_tab', async (ref) => {
      const id = (ref as { id: string }).id;
      asked.push(id);
      if (id === 'insight_loops' && fail) throw new Error('planted');
      return { rows: id in SENTINEL_ROWS ? SENTINEL_ROWS[id as InsightQuery] : [], truncated: false, ms: 2 };
    });
    const root = await view({ door: { kind: 'live', read } });
    const tile = root.byAttr('data-tile', 'loops')[0]!;
    expect(tile.text).toContain(W.states.failed);
    fail = false;
    const before = asked.length;
    await act(async () => { tile.byAttr('data-retry')[0]!.click(); await tick(20); });
    // the list now has its flags, so the pane reads its company too: that is the pane's own read, not the retry's
    expect(asked.slice(before).filter((id) => !id.startsWith('insight_company'))).toEqual(['insight_loops']);
    expect(root.byAttr('data-tile', 'loops')[0]!.text).not.toContain(W.states.failed);
  });
});

describe('insightsDoor (which of the Explore door rows the page follows)', () => {
  const read = fakeInsightRead().read;
  const input = (tab: Parameters<typeof insightsDoor>[0]['tab'], state: Parameters<typeof insightsDoor>[0]['state'], over: Partial<Parameters<typeof insightsDoor>[0]> = {}) =>
    insightsDoor({ local: null, tab, state, live: () => read, ...over });
  it('a ready tab reads live; the local door reads live on its own read; a starting tab waits', () => {
    expect(input({ kind: 'ready' }, { s: 'off' })).toEqual({ kind: 'live', read });
    expect(input({ kind: 'none' }, { s: 'off' }, { local: read })).toEqual({ kind: 'live', read });
    expect(input({ kind: 'starting', status: 'x' }, { s: 'loading', phase: 'wasm', done: 0, total: 1 }).kind).toBe('waiting');
  });
  it('never started: declined (a Start button) where Save-Data or memory kept the auto-start away, the recorded fallback where this browser cannot run Relate', () => {
    const off = { kind: 'failed', status: 'x' } as const;
    expect(input(off, { s: 'off' }, { declined: true }).kind).toBe('declined');
    expect(input(off, { s: 'off' }, { declined: false })).toEqual({ kind: 'fallback', why: null });
  });
  it('a failed start is the fallback with its reason; a ready store that is not the page\'s is stale', () => {
    expect(input({ kind: 'failed', status: 'x' }, { s: 'failed', code: 'unsupported' }).kind).toBe('fallback');
    expect(input({ kind: 'failed', status: 'x' }, { s: 'ready', store: { relate: '1', mode: 'ro_cached', sha: 'x' } as never, ms: { wasm: 1, fetch: null, build: null, open: 1, total: 2 } }).kind).toBe('stale');
  });
});

describe('insightsDoor before Health has answered', () => {
  const failedTab = { local: null, tab: { kind: 'none' } as const, state: { s: 'off' } as never, live: () => ({}) as never };
  it('FIX2 a fallback is held back as waiting until the store is known, so the recorded demo rows never stand in for an unknown store', () => {
    expect(insightsDoor({ ...failedTab, known: false }).kind).toBe('waiting');
    expect(insightsDoor({ ...failedTab, known: true }).kind).toBe('fallback');
    expect(insightsDoor({ ...failedTab }).kind).toBe('fallback');
  });
});

describe('the one Insights file that starts Relate (D-42)', () => {
  it('index.ts starts it with the Explore rules and a Start button; no other file of the folder names a start', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = import.meta.dirname;
    const files = (d: string): string[] => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? files(join(d, n)) : [join(d, n)]));
    const START = /\b(?:shouldAutoStart|useRelateAutoStart)\b|\.start\s*\(/;
    const sources = files(dir).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
    expect(sources.filter((f) => START.test(readFileSync(f, 'utf8'))).map((f) => f.slice(dir.length + 1))).toEqual(['index.ts']);
    const index = readFileSync(join(dir, 'index.ts'), 'utf8');
    expect(index).toContain("useRelateAutoStart(route, 'demo')");
    expect(index).toMatch(/autoStartsHere\(route\)/);
  });
});

describe('the mini graph in the pane (B2: wired to the real reads)', () => {
  const firstRow = FULL.queue!.rows[0]!;
  const cg = (root: FakeElement) => root.byAttr('data-cg')[0]!;
  it('is mounted with the selected company, its name and the loop it sits on, read from the loops read of this load', async () => {
    const loops = { ...okRead('insight_loops'), data: [{ nodes: [firstRow.id, 'c:Other', firstRow.id], names: ['a', 'b', 'a'], edges: ['r:1', 'r:2'] }] };
    const root = await open({ reads: { ...liveReads, insight_loops: loops } });
    expect(cg(root).getAttribute('data-cg-selected')).toBe(firstRow.id);
    expect(cg(root).getAttribute('data-cg-name')).toBe(firstRow.name);
    expect(JSON.parse(cg(root).getAttribute('data-cg-loop')!)).toEqual({ nodes: [firstRow.id, 'c:Other'], edges: ['r:1', 'r:2'] });
  });
  it('no loop mark for a company that is on no loop', async () => {
    const root = await open();
    expect(JSON.parse(cg(root).getAttribute('data-cg-loop')!)).toBeNull();
  });
  /** A read whose company answers wait at a gate, and answer for the company they are asked about (the sentinel rows are for one company only). */
  function gated() {
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const asked: [string, string | undefined][] = [];
    const read = insightRead('relate_tab', async (ref, params) => {
      const id = (ref as { id: string }).id;
      const company = (params as { company?: string }).company;
      if (id === 'insight_company_up' || id === 'insight_company_down') {
        asked.push([id, company]);
        await gate;
        const up = [{ ids: ['p:S5', company], labels: [['Person'], ['Company']], names: ['Sentinel P.', 'Name'], countries: [null, null], edges: [`r:${company}`], bands: [['shares_75_100']] }];
        return { rows: id === 'insight_company_up' ? up : [], truncated: false, ms: 1 } as never;
      }
      return { rows: SENTINEL_ROWS[id as InsightQuery] ?? [], truncated: false, ms: 1 };
    });
    return { read, asked, open };
  }
  it('asks the two company reads for the selected company on the live read, and shows waiting until its own answer is there', async () => {
    const g = gated();
    const root = await mount(h(Dashboard, dash({ read: g.read })));
    expect(cg(root).getAttribute('data-cg-status')).toBe('waiting');
    await act(async () => { g.open(); await tick(20); });
    expect(cg(root).getAttribute('data-cg-status')).toBe('ok');
    expect(cg(root).getAttribute('data-cg-focus')).toBe(firstRow.id);
    expect(g.asked).toEqual([['insight_company_up', firstRow.id], ['insight_company_down', firstRow.id]]);
  });
  it('picking another company reads again for it; the old answer is not shown for the new company', async () => {
    const g = gated();
    const root = await mount(h(Dashboard, dash({ read: g.read })));
    await act(async () => { g.open(); await tick(20); });
    expect(cg(root).getAttribute('data-cg-focus')).toBe(firstRow.id);
    const other = FULL.queue!.rows[1]!;
    await act(async () => { root.byAttr('data-row', other.id)[0]!.byTag('button')[0]!.click(); await tick(1); });
    expect(cg(root).getAttribute('data-cg-selected')).toBe(other.id);
    await act(async () => { await tick(20); });
    expect(cg(root).getAttribute('data-cg-focus')).toBe(other.id);
    expect(g.asked.slice(2)).toEqual([['insight_company_up', other.id], ['insight_company_down', other.id]]);
  });
  it('without a live read there is no picture to wait for: "not run" for the recorded rows, "waiting" while Relate starts', async () => {
    const recorded = await open({ read: fakeInsightRead({ by: 'recorded' }).read, mode: 'recorded' });
    expect(cg(recorded).getAttribute('data-cg-status')).toBe('not_run');
    const starting = await open({ read: null, mode: 'waiting' });
    expect(cg(starting).getAttribute('data-cg-status')).toBe('waiting');
  });
});

describe('the People section mount (B2)', () => {
  const people = (root: FakeElement) => root.byAttr('data-people')[0]!;
  it('is handed the flagged companies (every company of the list), the reads they come from, and the retry of the page', async () => {
    const root = await open({ onRetry: () => undefined });
    expect(JSON.parse(people(root).getAttribute('data-people-flagged')!).sort()).toEqual(FULL.queue!.rows.map((r) => r.id).sort());
    expect(people(root).getAttribute('data-people-flagreads')).toBe(String(FLAG_ORDER.length));
    expect(people(root).getAttribute('data-people-retry')).toBe('function');
  });
  it('before the page has its flags the cohort is null (the mix card waits)', async () => {
    const root = await open({ model: { ...FULL, queue: null } });
    expect(people(root).getAttribute('data-people-flagged')).toBe('null');
  });
});

describe('the words that closed the old Insights page', () => {
  it('analytics.insights.closing claims no card shows a run that the page does not draw (REVIEW-DOCS-OVERCLAIM F2)', () => {
    const closing = (uiText as unknown as { analytics: { insights: { closing: string } } }).analytics.insights.closing;
    expect(closing).toBe('Each card above would show its Run on Relate: the Cypher, the capability, the rows and the time. The build recorded the rows and time of each run when this snapshot was built.');
    expect(closing).not.toContain('Each card above shows');
  });
});

describe('the door line (B2: it reads live once Relate answers)', () => {
  const door = (root: FakeElement) => root.byAttr('data-door')[0]!;
  it('says live in this tab for the tab read, live on this computer for the local read', async () => {
    expect(door(await open()).text).toBe(W.door.live_tab);
    expect(door(await open({ read: fakeInsightRead({ by: 'relate_local' }).read })).text).toBe(W.door.live_local);
  });
  it('says recorded, waiting or none for the other modes, and never "fixture"', async () => {
    for (const [mode, text] of [['recorded', W.door.recorded], ['waiting', W.door.waiting], ['declined', W.door.off], ['stale', W.door.off], ['unavailable', W.door.off]] as const) {
      const root = await open({ mode, read: mode === 'recorded' ? fakeInsightRead({ by: 'recorded' }).read : null });
      expect(door(root).text, mode).toBe(text);
      expect(pageText(root)).not.toMatch(/fixture/i);
    }
  });
  it('the shell does not add its own generic door line on this page', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const shell = readFileSync(join(import.meta.dirname, '..', '..', 'app', 'shell.tsx'), 'utf8');
    expect(shell).toMatch(/route\.id === 'insights'\) return <Insights \/>/);
  });
});
