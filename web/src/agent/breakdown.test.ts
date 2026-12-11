// @vitest-environment node
// OWNER-1039 ADD2 chart (design OWNER-1041 sec 7.2): the `breakdown {by}` tool. It adds no Cypher: each `by` is one of the reviewed Insights reads, shaped by the Insights shapers.
// These tests run on the REAL relate-wasm engine, the real tab runtime and both invented stores (the demo and samples/second-demo.rl), through runTool, and check that
//   - every group of the eight chart questions (reports/U2-CHART-QUESTIONS.json, kept as chartQuestions.fixture.json; the two in Arabic are gone, OWNER-1065) is a row, in order, with the figure the Relate CLI gave;
//   - the rows equal what the Insights model shows for the same file;
//   - what the model reads carries no node list and the one "Shares allowed" line;
//   - a store with no tab reads, a read that fails and an empty answer each say so in the page's words.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { openSecondDemo } from '../byod/secondDemo.testutil';
import type { TabRuntime } from '../core/relate/runner';
import { buildModel } from '../insights/model';
import { BASE_QUERIES, INSIGHT_QUERIES } from '../insights/queries';
import { insightRead, runQuery } from '../insights/run';
import type { InsightRows } from '../insights/shape';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { demoGraph, realTab } from '../relate/tabEngine.testutil';
import uiText from '../../../contracts/ui_text.json';
import fixture from './chartQuestions.fixture.json';
import { renderForModel } from './render';
import { toRows } from './rows';
import { runTool, type ToolRun } from './tools';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

type Q = (typeof fixture)[number];
const NO_TAB = 'Charts need the read-only Relate store in this tab.';

let demo: TabRuntime;
let upload: TabRuntime;
const graph: GraphData = demoGraph();

/** The tab engine's `query` on a real runtime, with the page graph's chips (the engine the page builds, without the tab-only walkers a breakdown does not use). */
const engineOn = (rt: TabRuntime): RelateEngine => ({ ...createPageEngine(graph), ranBy: 'relate_tab', query: (ref, params) => rt.fixed(ref, params, { lane: 'user' }) });

beforeAll(async () => {
  demo = (await realTab({ mode: 'ro_cached' })).rt;
  upload = (await openSecondDemo()).rt;
});

const on = (q: Pick<Q, 'file'>): RelateEngine => engineOn(q.file === 'demo' ? demo : upload);
const table = (run: ToolRun) => run.result!.ui.components.find((c) => c.kind === 'table')!;
const pairs = (run: ToolRun) => table(run).rows.map((r) => [r.cells.group, r.cells.companies]);

describe('breakdown: the eight chart questions, group by group, on the real stores', () => {
  it.each(fixture.map((q) => [q.id, q] as const))('%s: every group, in order, with the figure Relate gave', async (_id, q) => {
    const run = await runTool(on(q), 'breakdown', { by: q.by });
    expect(run, run.error?.message).toMatchObject({ ok: true, ranRelate: true });
    expect(pairs(run)).toEqual(q.groups_all.map((g) => [g.label, g.value]));
    expect(run.total).toBe(q.groups_all.length);
    expect(run.result!.ranBy).toBe('relate_tab');
    expect(run.scope).toBeTruthy();
    expect(run.chart).toMatchObject({ by: q.by, whole: q.whole, ordinal: q.ordinal, unit: 'companies' });
  });

  it('is one table of two columns (group as text, companies as a whole number), with no row cut', async () => {
    const run = await runTool(on({ file: 'demo' }), 'breakdown', { by: 'country' });
    const t = table(run);
    expect(t.kind === 'table' && t.columns.map((c) => [c.key, c.type])).toEqual([['group', 'text'], ['companies', 'int']]);
    expect(t.truncated).toBe(false);
  });

  it('a bar lights its own companies: as many ids as its figure (a year has no ids in its read, so none)', async () => {
    for (const q of fixture.filter((x) => x.file === 'demo')) {
      const run = await runTool(on(q), 'breakdown', { by: q.by });
      const rows = toRows(run, 'r1');
      expect(rows.chart, q.id).toBeDefined();
      rows.rows.forEach((row, i) => {
        if (q.by === 'year') return expect(rows.lit?.[i], `${q.id} ${row.group}`).toBeNull();
        expect(new Set(rows.lit![i]!.nodes).size, `${q.id} ${row.group}`).toBe(row.companies);
        expect(rows.lit![i]!.nodes.every((id) => id.startsWith('c:')), q.id).toBe(true);
        expect(rows.lit![i]!.edges).toEqual([]);
      });
    }
  });

  it('the rows are the Insights page\'s own: status, decades, sectors, places, longest chains and address buckets of the same reads', async () => {
    for (const file of ['demo', 'upload'] as const) {
      const rt = file === 'demo' ? demo : upload;
      const read = insightRead('relate_tab', async (ref, params) => { const r = await rt.fixed(ref, params, { lane: 'user' }); return { rows: r.rows, truncated: r.truncated, ms: r.ms }; });
      const raw: InsightRows = {};
      for (const id of [...BASE_QUERIES, ...INSIGHT_QUERIES]) { const r = await runQuery(id, read); if (r.data) raw[id] = r.data; }
      const model = buildModel(raw);
      const get = async (by: string) => Object.fromEntries(pairs(await runTool(engineOn(rt), 'breakdown', { by })));
      const words = uiText.insights.strip.status.words as Record<string, string>;
      expect(await get('status'), file).toEqual(Object.fromEntries(model.strip.status!.map((s) => [words[s.key] ?? s.key, s.companies])));
      expect(await get('country'), file).toEqual(Object.fromEntries(model.map!.rows.map((r) => [r.place, r.companies])));
      const names = uiText.insights.strip.sectors.names as Record<string, string>;
      expect(await get('sector'), file).toEqual(Object.fromEntries(model.strip.sectors!.map((s) => [names[s.section] ?? s.section, s.all])));
      const decades: Record<string, number> = {};
      for (const y of model.strip.years!) { const k = y.year ? `${Math.floor(Number(y.year) / 10) * 10}s` : 'Not stated'; decades[k] = (decades[k] ?? 0) + y.companies; }
      expect(await get('year'), file).toEqual(decades);
      const chains = model.tiles.chains!;
      expect(await get('depth'), file).toEqual(Object.fromEntries([[`${chains.facts.min} links`, chains.facts.exact], ...chains.bars.map((b) => [`${b.key.slice(6)} links`, b.values[0]!])].filter(([, n]) => n)));
      const addressLabel: Record<string, string> = { '1': 'Own address', '2-4': '2 to 4', '5-19': '5 to 19', '20+': '20 or more', Missing: 'Not stated' };
      expect(await get('address'), file).toEqual(Object.fromEntries(model.tiles.address!.bars.filter((b) => b.values[0]).map((b) => [addressLabel[b.key] ?? b.key, b.values[0]!])));
    }
  });
});

describe('breakdown: what the model reads', () => {
  it('rows only, no node list (a 465-company status bar must not fill the 8,000 characters), and the Shares allowed line', async () => {
    const status = await runTool(engineOn(demo), 'breakdown', { by: 'status' });
    const text = renderForModel(status, toRows(status, 'r1'));
    expect(text.length).toBeLessThan(1500);
    expect(text).toContain('Shares allowed: yes, of 488 companies.');
    expect(text).toContain('"group":"Active"');
    expect(text).not.toContain('c:ZZ');
    const country = await runTool(engineOn(demo), 'breakdown', { by: 'country' });
    expect(renderForModel(country, toRows(country, 'r1'))).toContain('Shares allowed: no, one company can count in two groups.');
  });

  it('a depth share is of the companies that have such a chain, not of the whole file', async () => {
    const depth = await runTool(engineOn(demo), 'breakdown', { by: 'depth' });
    expect(renderForModel(depth, toRows(depth, 'r1'))).toContain('Shares allowed: yes, of 56 companies.');
  });
});

describe('breakdown: the engine cannot answer', () => {
  it('a page engine with no tab reads says so, once, in the page\'s words', async () => {
    const run = await runTool(createPageEngine(graph), 'breakdown', { by: 'status' });
    expect(run).toMatchObject({ ok: false, error: { code: 'charts_unavailable', message: NO_TAB } });
  });

  it('a tab store that is not read-only (query gives nothing) says the same', async () => {
    const engine: RelateEngine = { ...engineOn(demo), query: async () => null };
    expect(await runTool(engine, 'breakdown', { by: 'sector' })).toMatchObject({ ok: false, error: { message: NO_TAB } });
  });

  it('a read that fails says the same, and never a partial chart (country needs one read, status needs its read)', async () => {
    const engine: RelateEngine = { ...engineOn(demo), query: async () => { throw new Error('boom'); } };
    expect(await runTool(engine, 'breakdown', { by: 'country' })).toMatchObject({ ok: false, error: { message: NO_TAB } });
  });

  it('an engine that is not Relate in the tab (ranBy page) refuses even with a query', async () => {
    const engine: RelateEngine = { ...engineOn(demo), ranBy: 'page' };
    expect(await runTool(engine, 'breakdown', { by: 'status' })).toMatchObject({ ok: false, error: { message: NO_TAB } });
  });

  it('no owner outside the UK is an answer, not an error: no rows, the page\'s sentence, and the chart facts stay', async () => {
    const real = engineOn(demo);
    const engine: RelateEngine = { ...real, query: async (ref, params) => (ref.source === 'helper' && ref.id === 'insight_jurisdictions' ? { ...(await real.query!(ref, params))!, rows: [] } : real.query!(ref, params)) };
    const run = await runTool(engine, 'breakdown', { by: 'country' });
    expect(run).toMatchObject({ ok: true, total: 0 });
    expect(run.result!.ui.components.some((c) => c.kind === 'table')).toBe(false);
    expect(run.chart?.by).toBe('country');
    const rows = toRows(run, 'r1');
    expect(rows.notice).toBe('No owner outside the UK in this file.');
    expect(rows.chart?.by).toBe('country');
  });

  it('refuses a `by` outside the six, and no input', async () => {
    expect(await runTool(engineOn(demo), 'breakdown', { by: 'person' })).toMatchObject({ ok: false, error: { code: 'bad_args' } });
    expect(await runTool(engineOn(demo), 'breakdown', {})).toMatchObject({ ok: false, error: { code: 'bad_args' } });
    expect(await runTool(engineOn(demo), 'breakdown', { by: 'status', k: 5 })).toMatchObject({ ok: false, error: { code: 'bad_args' } });
  });
});

describe('breakdown: the scope line', () => {
  it('country names the companies whose owner has no stated country, and that one company can count in two places', async () => {
    const run = await runTool(engineOn(demo), 'breakdown', { by: 'country' });
    expect(run.scope).toContain('17 more companies have an owner outside the UK whose country is not stated.');
    expect(run.scope).toMatch(/counts in each/);
  });
  it('every other by has its own sentence, none of them the country one', async () => {
    const scopes = new Set<string>();
    for (const by of ['sector', 'status', 'year', 'depth', 'address']) scopes.add((await runTool(engineOn(demo), 'breakdown', { by })).scope!);
    expect(scopes.size).toBe(5);
    for (const s of scopes) expect(s).not.toContain('country is not stated');
  });
});
