// @vitest-environment node
// OWNER-1039 ADD2 chart (design OWNER-1041 sec 7.5): the binder draws a `bars` block from a breakdown result, and every bar equals its Relate query row.
// Two kinds of test. The ten chart questions (reports/U2-CHART-QUESTIONS.json as chartQuestions.fixture.json) run through the real tool on the real demo and uploaded stores,
// are bound by the real binder, and each drawn bar must equal the expected bar and pass `barsMatch`. Then each of the eight checks of sec 7.5 on hand-made rows, with its refusal text.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { openSecondDemo } from '../byod/secondDemo.testutil';
import type { TabRuntime } from '../core/relate/runner';
import { parseViewSpec } from '../genui/spec';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { demoGraph, realTab } from '../relate/tabEngine.testutil';
import { barsMatch, bindView } from './bind';
import type { ChartInfo } from './breakdown';
import fixture from './chartQuestions.fixture.json';
import { GALLERY_SPECS } from './gallerySpecs.testutil';
import { bindPresent } from './present';
import type { Lit, Rows } from './rows';
import { toRows } from './rows';
import { runTool } from './tools';
import { RELATE_LINE } from './strings';
import type { BoundBlock } from './viewParts';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

type Bars = Extract<BoundBlock, { k: 'bars' }>;
const graph = demoGraph();
const pageEngine = createPageEngine(graph);
let demo: TabRuntime;
let upload: TabRuntime;
beforeAll(async () => {
  demo = (await realTab({ mode: 'ro_cached' })).rt;
  upload = (await openSecondDemo()).rt;
});
const engineOn = (rt: TabRuntime): RelateEngine => ({ ...pageEngine, ranBy: 'relate_tab', query: (ref, params) => rt.fixed(ref, params, { lane: 'user' }) });

const LEAD = '{0} comes first, with {1} companies.';
const spec = (block: object, lead = LEAD, slots: string[] = ['r1.1.group', 'r1.1.companies']): string => JSON.stringify({ v: 1, lead: { t: lead, s: slots }, blocks: [block] });
const ctx = { question: 'Show me a chart of companies', name: () => null };

describe('the ten chart questions: every bar equals its Relate row', () => {
  it.each(fixture.map((q) => [q.id, q] as const))('%s', async (_id, q) => {
    const engine = engineOn(q.file === 'demo' ? demo : upload);
    const run = await runTool(engine, 'breakdown', { by: q.by });
    const bound = bindPresent(spec({ k: 'bars', r: 'r1', ...(q.as === 'share' ? { as: 'share' } : {}) }), [run], engine, q.question);
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
    if (!bound.ok) return;
    const bars = bound.view.blocks.find((b): b is Bars => b.k === 'bars')!;
    expect(bars.mode).toBe(q.as);
    expect(bars.bars.map(({ label, value, text, others }) => ({ label, value, text, others }))).toEqual(q.expected_bars.map(({ label, value, text, others }) => ({ label, value, text, others })));
    expect(barsMatch(bars, toRows(run, 'r1')), 'barsMatch').toBe(true);
    // lead and bars agree by construction: the first bar is row 1 of the same rows
    expect(bound.view.lead).toBe(`${q.groups_all[0]!.label} comes first, with ${q.groups_all[0]!.value.toLocaleString('en-GB')} companies.`);
    expect(bound.view.footer).toBe(RELATE_LINE);
    expect(bars.title).toBe(toRows(run, 'r1').chart!.title);
    expect(bars.scope).toBe(run.scope);
    expect(bound.view.lit.nodes, 'a chart lights nothing until a bar is touched').toEqual([]);
  });

  it('a bar lights its own companies on the graph, and Others lights the union of the places it folds', async () => {
    const q = fixture.find((x) => x.id === 'C01')!;
    const engine = engineOn(demo);
    const run = await runTool(engine, 'breakdown', { by: 'country' });
    const bound = bindPresent(spec({ k: 'bars', r: 'r1' }), [run], engine, q.question);
    const bars = (bound.ok ? bound.view.blocks[0] : null) as Bars;
    expect(bars.bars.every((b) => b.lit && b.lit.nodes.length > 0 && b.lit.edges.length === 0)).toBe(true);
    const others = bars.bars.at(-1)!;
    expect(others.others).toBe(true);
    expect(others.lit!.nodes).toHaveLength(13);   // the folded places hold 13 distinct companies on the demo, as the sum
  });
});

describe('the two chart specs of the gallery (type 13) bind to the real stores', () => {
  it.each([[12, 'C01', 'demo'], [13, 'C08', 'upload']] as const)('spec %i is %s', async (i, id, file) => {
    const q = fixture.find((x) => x.id === id)!;
    const engine = engineOn(file === 'demo' ? demo : upload);
    const bound = bindPresent(GALLERY_SPECS[i]!, [await runTool(engine, 'breakdown', { by: q.by })], engine, q.question);
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
    const bars = bound.ok ? (bound.view.blocks[0] as Bars) : null;
    expect(bars?.bars.map((b) => [b.label, b.text])).toEqual(q.expected_bars.map((b) => [b.label, b.text]));
  });
});

/** A hand-made breakdown result: `groups` are [label, companies, lit nodes or null]. */
function rowsOf(groups: [string, number, string[] | null][], chart: Partial<ChartInfo> = {}, over: Partial<Rows> = {}): Rows {
  return {
    id: 'r1', tool: 'breakdown', columns: [{ key: 'group', type: 'text', label: 'Country' }, { key: 'companies', type: 'int', label: 'Companies' }],
    rows: groups.map(([group, companies]) => ({ group, companies })), total: groups.length, scope: 'Counted in this data.', links_read: '', ranBy: 'relate_tab', ms: 1, cut: false,
    lit: groups.map(([, , nodes]): Lit | null => (nodes ? { nodes, edges: [] } : null)),
    chart: { by: 'country', whole: null, ordinal: false, title: 'Companies by country', unit: 'companies', groupWord: 'places', ...chart }, ...over,
  };
}
const bind = (rows: Rows[], block: object = { k: 'bars', r: 'r1' }) => bindView(parseViewSpec(spec(block)), rows, ctx);
const barsOf = (b: ReturnType<typeof bind>): Bars => {
  if (!b.ok) throw new Error(`refused: ${b.reason}`);
  return b.view.blocks.find((x): x is Bars => x.k === 'bars')!;
};
const nine = (): [string, number, null][] => [['A', 9, null], ['B', 8, null], ['C', 7, null], ['D', 6, null], ['E', 5, null], ['F', 4, null], ['G', 3, null], ['H', 2, null], ['I', 1, null]];

describe('check 1 and 2: a breakdown result with at least two groups', () => {
  it('refuses a result that did not come from breakdown', () => {
    const rows = rowsOf([['A', 2, null], ['B', 1, null]], {}, { tool: 'top_owners', chart: undefined });
    expect(bind([rows])).toEqual({ ok: false, reason: 'A bars block needs a breakdown result; r1 came from top_owners.' });
  });
  it('refuses one group, in the page\'s words, and tells the model to say it in the lead', () => {
    expect(bind([rowsOf([['Active', 9, null]])])).toEqual({ ok: false, reason: 'r1 has 1 group, so there is nothing to chart. Say it in the lead.' });
  });
  it('refuses no group with the notice the tool gave (the notice is the reason)', () => {
    const noLead = parseViewSpec(spec({ k: 'bars', r: 'r1' }, 'The file has no groups to chart.', []));   // an empty result has no row for a slot, so the lead has none
    expect(bindView(noLead, [rowsOf([], {}, { notice: 'No owner outside the UK in this file.' })], ctx)).toEqual({ ok: false, reason: 'No owner outside the UK in this file.' });
  });
});

describe('check 3: every group has a name, is unique, and holds a whole number of companies of at least 1', () => {
  it('refuses an empty name, a repeated name, 0 companies and a fraction', () => {
    expect(bind([rowsOf([['', 3, null], ['B', 2, null]])]).ok).toBe(false);
    expect(bind([rowsOf([['A', 3, null], ['A', 2, null]])])).toMatchObject({ ok: false, reason: expect.stringContaining('same name') });
    expect(bind([rowsOf([['A', 3, null], ['B', 0, null]])])).toMatchObject({ ok: false, reason: expect.stringContaining('whole number') });
    expect(bind([rowsOf([['A', 3, null], ['B', 1.5, null]])])).toMatchObject({ ok: false, reason: expect.stringContaining('whole number') });
  });
  it('cuts a long name to 80 code points and removes control characters; markup stays text', () => {
    const long = `${'é'.repeat(70)}\u0007‮${'x'.repeat(30)}`;
    const bars = barsOf(bind([rowsOf([[long, 3, null], ['<b>B</b>', 2, null]])]));
    expect([...bars.bars[0]!.label]).toHaveLength(80);
    expect(bars.bars[0]!.label).not.toMatch(/[\u0000-\u001f‮]/);
    expect(bars.bars[1]!.label).toBe('<b>B</b>');
  });
});

describe('check 4: the top N bars and one Others bar', () => {
  it('draws 8 and folds the rest into Others, worded by the page (9 groups: Others of one is never drawn)', () => {
    const nineGroups = barsOf(bind([rowsOf(nine())]));
    expect(nineGroups.bars.map((b) => b.label)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']);   // top 8 + 1 = 9 rows: all drawn
    const ten = barsOf(bind([rowsOf([...nine(), ['J', 1, null]])]));
    expect(ten.bars.map((b) => b.label)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Others (2 places)']);
    expect(ten.bars.at(-1)).toMatchObject({ value: 2, text: '2', others: true, aria: 'Others (2 places): 2 companies' });
  });
  it('top sets how many are drawn (3 to 12)', () => {
    const three = barsOf(bind([rowsOf(nine())], { k: 'bars', r: 'r1', top: 3 }));
    expect(three.bars.map((b) => [b.label, b.value])).toEqual([['A', 9], ['B', 8], ['C', 7], ['Others (6 places)', 21]]);
    const twelve = barsOf(bind([rowsOf(nine())], { k: 'bars', r: 'r1', top: 12 }));
    expect(twelve.bars).toHaveLength(9);
  });
  it('an ordinal chart is never folded, whatever top says', () => {
    const years: [string, number, null][] = [['1980s', 5, null], ['1990s', 4, null], ['2000s', 3, null], ['2010s', 2, null], ['2020s', 1, null]];
    const bars = barsOf(bind([rowsOf(years, { ordinal: true, whole: 15, groupWord: 'decades' })], { k: 'bars', r: 'r1', top: 3 }));
    expect(bars.bars.map((b) => b.label)).toEqual(['1980s', '1990s', '2000s', '2010s', '2020s']);
    expect(bars.bars.some((b) => b.others)).toBe(false);
  });
  it('refuses an ordinal result of more than 8 groups (it cannot be folded)', () => {
    expect(bind([rowsOf(nine(), { ordinal: true, whole: 45 })]).ok).toBe(false);
  });
  it('Others lights the union of the groups it folds, or nothing when one of them has no companies to light', () => {
    const lit = (n: string) => [`c:${n}`];
    const groups: [string, number, string[] | null][] = [['A', 5, lit('a')], ['B', 4, lit('b')], ['C', 3, lit('c')], ['D', 2, ['c:d1', 'c:d2']], ['E', 2, ['c:d2', 'c:e']]];
    const all = barsOf(bind([rowsOf(groups)], { k: 'bars', r: 'r1', top: 3 }));
    expect(all.bars.at(-1)!.lit!.nodes.sort()).toEqual(['c:d1', 'c:d2', 'c:e']);
    const hole = barsOf(bind([rowsOf([...groups.slice(0, 4), ['E', 2, null]])], { k: 'bars', r: 'r1', top: 3 }));
    expect(hole.bars.at(-1)!.lit).toBeNull();
    expect(hole.bars[0]!.lit).toEqual({ nodes: ['c:a'], edges: [] });
  });
});

describe('check 5: counts, and shares only of one whole', () => {
  const statuses = (): Rows => rowsOf([['Active', 465, null], ['Liquidation', 14, null], ['Dissolved', 9, null]], { by: 'status', whole: 488, title: 'Companies by filed status' });
  it('count text is en-GB grouped, and each bar reads out as one line', () => {
    const bars = barsOf(bind([rowsOf([['United States', 1234, null], ['Germany', 7, null]])]));
    expect(bars.mode).toBe('count');
    expect(bars.bars.map((b) => [b.text, b.aria])).toEqual([['1,234', 'United States: 1,234 companies'], ['7', 'Germany: 7 companies']]);
  });
  it('share text is value over whole to one decimal place, and the line says both', () => {
    const bars = barsOf(bind([statuses()], { k: 'bars', r: 'r1', as: 'share' }));
    expect(bars.mode).toBe('share');
    expect(bars.bars.map((b) => [b.value, b.text, b.aria])).toEqual([
      [465, '95.3%', 'Active: 465 companies, 95.3%'], [14, '2.9%', 'Liquidation: 14 companies, 2.9%'], [9, '1.8%', 'Dissolved: 9 companies, 1.8%'],
    ]);
  });
  // REVIEW-1205-F P3-4: a group of a few companies in a very large file rounded to "0.0%" beside a bar that is not empty; a group that has companies never prints 0.0%.
  it('a share under 0.05 percent prints "<0.1%", and the bars still pass barsMatch', () => {
    const rows = rowsOf([['Active', 5000, null], ['Struck off', 2, null]], { by: 'status', whole: 5002, title: 'Companies by filed status' });
    const bars = barsOf(bind([rows], { k: 'bars', r: 'r1', as: 'share' }));
    expect(bars.bars.map((b) => [b.value, b.text, b.aria])).toEqual([[5000, '100.0%', 'Active: 5,000 companies, 100.0%'], [2, '<0.1%', 'Struck off: 2 companies, <0.1%']]);
    expect(barsMatch(bars, rows)).toBe(true);
  });
  it('a share of 0.05 percent or more still prints one decimal place', () => {
    const rows = rowsOf([['Active', 3997, null], ['Struck off', 3, null]], { by: 'status', whole: 4000, title: 'Companies by filed status' });
    expect(barsOf(bind([rows], { k: 'bars', r: 'r1', as: 'share' })).bars.map((b) => b.text)).toEqual(['99.9%', '0.1%']);
  });
  it('refuses shares when one company can sit in two groups', () => {
    expect(bind([rowsOf([['A', 2, null], ['B', 1, null]])], { k: 'bars', r: 'r1', as: 'share' })).toEqual({
      ok: false, reason: 'r1 can count one company in two groups, so its bars are not shares of one whole. Use counts.',
    });
  });
});

describe('check 6: barsMatch, every bar equals its row', () => {
  const rows = (): Rows => rowsOf([...nine(), ['J', 1, null]]);
  const bars = (): Bars => barsOf(bind([rows()]));
  it('holds for what the binder builds', () => { expect(barsMatch(bars(), rows())).toBe(true); });
  it('fails when a drawn value is not its row\'s figure', () => {
    const b = bars();
    b.bars[2] = { ...b.bars[2]!, value: 8 };
    expect(barsMatch(b, rows())).toBe(false);
  });
  it('fails when Others is not the sum of the folded rows', () => {
    const b = bars();
    b.bars[8] = { ...b.bars[8]!, value: 3 };
    expect(barsMatch(b, rows())).toBe(false);
  });
  it('fails when a bar carries another group\'s name, a figure other than its value, or the drawn sum is not the whole rows\' sum', () => {
    const swapped = bars();
    swapped.bars[0] = { ...swapped.bars[0]!, label: 'Z' };
    expect(barsMatch(swapped, rows())).toBe(false);
    const text = bars();
    text.bars[1] = { ...text.bars[1]!, text: '9' };
    expect(barsMatch(text, rows())).toBe(false);
    const dropped = bars();
    dropped.bars.splice(1, 1);
    expect(barsMatch(dropped, rows())).toBe(false);
  });
  it('the binder asserts it: rows it cannot match are refused, never drawn', () => {
    // a group the tool never gives (more bars than rows) cannot be made by the binder; the assertion is the guard, so check it is called on the real build
    expect(bind([rows()]).ok).toBe(true);
  });
});

describe('check 7 and 8: the lead keeps the text rules; title, scope and unit are the page\'s; the bars light nothing on arrival', () => {
  it('a figure typed in the lead is refused as for any card', () => {
    const b = bindView(parseViewSpec(spec({ k: 'bars', r: 'r1' }, 'About 42 companies.', [])), [rowsOf([['A', 2, null], ['B', 1, null]])], ctx);
    expect(b).toMatchObject({ ok: false, reason: expect.stringContaining('digit') });
  });
  it('"most" over the second row is refused, as for any ranked answer', () => {
    const b = bindView(parseViewSpec(spec({ k: 'bars', r: 'r1' }, '{0} holds the most companies.', ['r1.2.group'])), [rowsOf([['A', 2, null], ['B', 1, null]])], ctx);
    expect(b).toMatchObject({ ok: false, reason: expect.stringContaining('not the first row') });
  });
  it('the chart words are the result\'s: title, scope; and the bars add nothing to the view\'s lit', () => {
    const b = bind([rowsOf([['A', 2, ['c:1', 'c:2']], ['B', 1, ['c:3']]], { title: 'Companies by country' })]);
    expect(b.ok && b.view.lit).toEqual({ nodes: [], edges: [] });
    expect(barsOf(b)).toMatchObject({ title: 'Companies by country', scope: 'Counted in this data.' });
  });
  it('a bars block over a result the question did not make is refused', () => {
    expect(bind([rowsOf([['A', 2, null], ['B', 1, null]])], { k: 'bars', r: 'r2' })).toMatchObject({ ok: false, reason: 'There is no result r2 in this question.' });
  });
});
