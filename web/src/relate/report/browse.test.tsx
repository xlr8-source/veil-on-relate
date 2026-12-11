// @vitest-environment node
// OWNER-1024 (owner #1024): every real sort in Trace's "Browse companies" list. The list's own rows, in the component, on the real tab runtime over each
// .rl file, are checked against a Relate query on the same file (the Relate CLI, a different door from the tab's wasm): the first three rows of each sort.
// A file offers only the sorts it can really tell apart: small.rl holds one status and one country, so those two are not offered.
import { execFileSync } from 'node:child_process';
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openRl, DEMO_RL, SECOND_RL, SMALL_RL } from '../../byod/secondDemo.testutil';
import type { GraphData } from '../../backend/types';
import type { JsonObject } from '../../contracts/common';
import { HELPER_TEXTS } from '../../core/relate/exec';
import { FakeElement, installDom } from '../../genui/testdom';
import { indexGraph, type GraphIndex } from '../../graph/logic';
import { readTabProjection } from '../../graph/tabData';
import { QUEUE_READS } from '../../insights/flags';
import { buildModel } from '../../insights/model';
import type { InsightRows } from '../../insights/shape';
import type { RelateEngine } from '../engine';
import { createPageEngine } from '../pageEngine';
import { createTabEngine } from '../tabEngine';
import meta from '../../../public/data/demo/meta.json';
import { shippedSorts } from './browse';

const { Report } = await import('./Report');

const CLI = process.env.RELATE_CLI || 'relate';
/** One read-only statement on the file by the Relate CLI, every row. */
const relate = (database: string, text: string): JsonObject[] =>
  execFileSync(CLI, ['query', '--database', database, '--read-only', '--jsonl', '--max-rows', '0', text], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } })
    .split('\n').filter(Boolean).map(line => JSON.parse(line) as JsonObject);
const names = (database: string, text: string): string[] => relate(database, text).map(row => row.name as string);

/** The Relate query behind each sort: the three companies it must put first (ties by name; a company with no value is never among them in these files). */
const FIRST3: Record<string, (db: string) => string[]> = {
  name: db => names(db, 'MATCH (c:Company) RETURN c.name AS name ORDER BY name LIMIT 3'),
  number: db => names(db, 'MATCH (c:Company) RETURN c.name AS name ORDER BY c.number, c.id LIMIT 3'),
  sector: db => names(db, 'MATCH (c:Company) WHERE size(c.sic) > 0 RETURN c.name AS name, c.sic[0] AS k ORDER BY k, name LIMIT 3'),
  status: db => names(db, 'MATCH (c:Company) RETURN c.name AS name, c.status AS k ORDER BY k, name LIMIT 3'),
  country: db => names(db, 'MATCH (c:Company) RETURN c.name AS name, c.origin AS k ORDER BY k, name LIMIT 3'),
  newest: db => names(db, 'MATCH (c:Company) RETURN c.name AS name, c.incorporated AS k ORDER BY k DESC, name LIMIT 3'),
  oldest: db => names(db, 'MATCH (c:Company) RETURN c.name AS name, c.incorporated AS k ORDER BY k, name LIMIT 3'),
  owners: db => names(db, 'MATCH (c:Company) OPTIONAL MATCH (h)-[:CONTROLS]->(c) WITH c, count(DISTINCT h) AS k RETURN c.name AS name, k ORDER BY k DESC, name LIMIT 3'),
  // the longest ownership chain above a company (the page's own deepest_chain text, asked for names): a company with no chain of two links has no value
  chain: db => names(db, HELPER_TEXTS.deepest_chain.replace('RETURN c.id AS id, n ORDER BY n DESC, id', 'MATCH (d:Company {id: c.id}) RETURN d.name AS name, n ORDER BY n DESC, name LIMIT 3')),
  // the nine flags of Insights: its nine reads asked of the file, then the one calculation the Insights page runs (buildModel), most flags first, ties by name
  flags: db => {
    const raw: InsightRows = {};
    for (const read of QUEUE_READS) raw[read] = relate(db, HELPER_TEXTS[read]);
    const label = new Map(relate(db, 'MATCH (c:Company) RETURN c.id AS id, c.name AS name').map(row => [row.id as string, row.name as string]));
    return buildModel(raw).queue!.rows.map(row => ({ name: label.get(row.id)!, n: row.flags.length }))
      .sort((a, b) => b.n - a.n || (a.name < b.name ? -1 : 1)).slice(0, 3).map(row => row.name);
  },
};
const LABELS: Record<string, string> = {
  name: 'Company name', number: 'Company number', sector: 'Sector (SIC)', status: 'Status', country: 'Country', newest: 'Newest incorporated', oldest: 'Oldest incorporated',
  flags: 'Most flags first', owners: 'Most owners or controllers', chain: 'Longest chain',
};

interface Opened { engine: RelateEngine; index: GraphIndex; database: string }
const opened = new Map<string, Opened>();
async function open(database: string): Promise<Opened> {
  const tab = await openRl(database);
  const state = tab.rt.state();
  if (state.s !== 'ready') throw new Error('the runtime is not ready');
  const projection = await readTabProjection(tab.rt, state.store);
  const data: GraphData = { nodes: projection.nodes, edges: projection.edges, layout: {} };
  const found = { engine: createTabEngine(tab.rt, data, { sha: tab.sha, page: createPageEngine(data) }), index: indexGraph(data), database };
  opened.set(database, found);
  return found;
}

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { undo = installDom(); });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  undo?.();
});

/** Trace on `file`, at its start state, once the sorts have loaded (the select stops growing). */
async function start(file: Opened) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(Report, { index: file.index, engine: file.engine, subjectId: undefined, onPick: () => {}, fictional: false }), root as unknown as Element);
  });
  const r = root;
  const select = () => r.byAttr('aria-label', 'Browse companies')[0]!.byTag('select')[0]!;
  const values = () => select().byTag('option').map(option => option.getAttribute('value')!);
  let last = '';
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(done => setTimeout(done, 40)); });
    const now = values().join();
    const settled = now === last && now.includes('number');
    last = now;
    expect(settled).toBe(true);
  }, { timeout: 20_000, interval: 10 });
  const rows = () => r.byAttr('aria-label', 'Browse companies')[0]!.byTag('li');
  const pick = async (id: string) => { expect(values(), `the file offers ${id}`).toContain(id); await act(async () => { select().fire('change', { currentTarget: { value: id } }); }); };
  const first = (n: number) => rows().slice(0, n).map(li => li.byTag('span')[0]!.text);
  return { r, select, values, rows, pick, first };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The second demo's 647 companies are all of one country (count(DISTINCT c.origin) is 1 there, 2 in the demo), so it has no country sort: the one sort a file may lack.
const FILES = [['the demo', DEMO_RL, []], ['the second demo', SECOND_RL, ['country']]] as const;

describe.each(FILES)('OWNER-1024: on %s every sort puts the companies Relate puts first, first', (_name, database, lacks: readonly string[]) => {
  const offered = Object.keys(LABELS).filter(id => !lacks.includes(id));
  beforeAll(async () => { await open(database); }, 180_000);

  it('offers every sort the file can tell apart, in one fixed order, with the words of the owner\'s list', async () => {
    const view = await start(opened.get(database)!);
    expect(view.values()).toEqual(offered);
    expect(view.select().byTag('option').map(option => option.text)).toEqual(offered.map(id => LABELS[id]));
    const countries = relate(database, 'MATCH (c:Company) RETURN count(DISTINCT c.origin) AS k')[0]!.k as number;
    expect(countries > 1).toBe(!lacks.includes('country')); // the sort is there exactly when the file holds two countries
  }, 60_000);

  it.each(Object.keys(FIRST3).filter(id => !lacks.includes(id)))('%s: the first three rows are the first three of the Relate query', async id => {
    const view = await start(opened.get(database)!);
    await view.pick(id);
    expect(view.first(3)).toEqual(FIRST3[id]!(database));
  }, 60_000);

  // status and country put the biggest group first, and that group by name: the same rows as the name sort. The far end of the list is what tells them apart.
  it.each(['status', 'country'].filter(id => !lacks.includes(id)))('%s: the last three rows are the last three of the Relate query', async id => {
    const view = await start(opened.get(database)!);
    await view.pick(id);
    const next = () => view.r.byTag('button').find(b => b.text === 'Next')!;
    while (next().getAttribute('disabled') === null) await act(async () => { next().click(); });
    const key = id === 'status' ? 'c.status' : 'c.origin';
    const last = relate(database, `MATCH (c:Company) RETURN c.name AS name, ${key} AS k ORDER BY k DESC, name DESC LIMIT 3`).map(row => row.name as string).reverse();
    expect(view.rows().map(li => li.byTag('span')[0]!.text).slice(-3)).toEqual(last);
  }, 60_000);

  it('shows under each name the value it is sorted on, and Previous and Next keep the order', async () => {
    const view = await start(opened.get(database)!);
    const small = (n = 0) => view.rows()[n]!.byTag('small')[0]!.text;
    await view.pick('sector');
    expect(small()).toMatch(/^\d{4,5} · \S/); // the first SIC code and its sector
    await view.pick('newest');
    expect(small()).toMatch(/^Incorporated \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    await view.pick('oldest');
    const oldest = relate(database, 'MATCH (c:Company) RETURN min(c.incorporated) AS day')[0]!.day as string;
    expect(small()).toBe(`Incorporated ${Number(oldest.slice(8))} ${MONTHS[Number(oldest.slice(5, 7)) - 1]} ${oldest.slice(0, 4)}`);
    await view.pick('status');
    expect(small()).toBe('Active');
    if (!lacks.includes('country')) {
      await view.pick('country');
      expect(small()).toBe('United Kingdom');
    }
    await view.pick('owners');
    expect(small()).toMatch(/^\d+ owners or controllers$/);
    await view.pick('chain');
    expect(small()).toMatch(/^\d layers$/);
    await view.pick('flags');
    expect(small()).toMatch(/^\d of 9 flags$/);
    await view.pick('name');
    expect(small()).toMatch(/^[A-Z]{2}\d+$/); // the company number, as before
  }, 60_000);

  it('orders a tie by name, and Next carries on in the same order', async () => {
    const view = await start(opened.get(database)!);
    await view.pick('status'); // hundreds of companies share one status: they come by name
    const page = view.first(8);
    expect(page).toEqual([...page].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })));
    await act(async () => { view.r.byTag('button').find(b => b.text === 'Next')!.click(); });
    const next = view.first(8);
    expect(next[0]!.localeCompare(page.at(-1)!, 'en', { numeric: true, sensitivity: 'base' })).toBeGreaterThan(0);
  }, 60_000);
});

describe('OWNER-1024: a file offers only the sorts it holds data for', () => {
  beforeAll(async () => { await open(SMALL_RL); }, 120_000);

  it('small.rl holds one status and one country, so those two are not offered; the rest are', async () => {
    const view = await start(opened.get(SMALL_RL)!);
    expect(view.values()).toEqual(Object.keys(LABELS).filter(id => id !== 'status' && id !== 'country'));
    expect(relate(SMALL_RL, 'MATCH (c:Company) RETURN count(DISTINCT c.status) AS statuses, count(DISTINCT c.origin) AS countries')[0]).toEqual({ statuses: 1, countries: 1 });
  }, 60_000);

  it('a sort that is picked on small.rl still orders by Relate (sector)', async () => {
    const view = await start(opened.get(SMALL_RL)!);
    await view.pick('sector');
    expect(view.first(3)).toEqual(FIRST3.sector!(SMALL_RL));
  }, 60_000);

  it('a file whose companies carry no sector, no date, no status and no country, and no flags, offers only the name and number sorts', async () => {
    const real = opened.get(SMALL_RL)!;
    // every Relate read answers with companies that hold none of these: the page asks, and nothing in the answer tells one company from another
    const bare: RelateEngine = {
      ...real.engine,
      query: async (ref, params, signal) => {
        const answer = await real.engine.query!(ref, params, signal);
        if (!answer) return answer;
        if (ref.source === 'helper' && ref.id === 'browse_companies') return { ...answer, rows: answer.rows.map((row): JsonObject => ({ id: row.id!, status: null, sic: [], incorporated: null, origin: null, owners: 0 })) };
        if (ref.source === 'helper' && (QUEUE_READS as readonly string[]).includes(ref.id as string)) return { ...answer, rows: [] };
        if (ref.source === 'helper' && ref.id === 'deepest_chain') return { ...answer, rows: [] };
        return answer;
      },
    };
    const view = await start({ ...real, engine: bare });
    expect(view.values()).toEqual(['name', 'number']);
  }, 60_000);

  it('with no Relate to ask (the page engine), the list offers name and number, and nothing else', async () => {
    const real = opened.get(SMALL_RL)!;
    const page = createPageEngine({ nodes: [...real.index.nodes.values()], edges: [...real.index.edges.values()], layout: {} });
    const view = await start({ ...real, engine: page });
    expect(view.values()).toEqual(['name', 'number']);
  }, 60_000);
});

// OWNER-1064 (owner #1064, "this still doesnt have other sorting option dude"): the demo's Relate takes seconds to start (the page's first draw holds the main thread, then the worker
// builds the store), so the sorts that waited for Relate's reads were not in the select for seconds. The demo is a file this build ships, so the sorts it can tell apart are known
// before Relate starts (shippedSorts, by its manifest sha); the select holds them at once, and the values come when the reads land. Any other file is still proved by its own reads.
describe('OWNER-1064: the select holds every sort at first glance', () => {
  const DEMO_SHA = meta.snapshot.manifest_sha256;
  beforeAll(async () => { await open(DEMO_RL); await open(SMALL_RL); }, 180_000);

  /** Trace on `file` with its reads held back until `release()`: the state of the page while Relate is still starting. */
  async function holding(file: Opened, props: Record<string, unknown> = { storeSha: DEMO_SHA }, engine?: RelateEngine) {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    let release!: () => void;
    const gate = new Promise<void>(done => { release = done; });
    const base = engine ?? file.engine;
    const slow: RelateEngine = { ...base, query: async (ref, params, signal) => { await gate; return base.query!(ref, params, signal); } };
    await act(async () => { render(h(Report, { index: file.index, engine: slow, subjectId: undefined, onPick: () => {}, fictional: false, ...props }), root as unknown as Element); });
    const r = root;
    const section = () => r.byAttr('aria-label', 'Browse companies')[0]!;
    const select = () => section().byTag('select')[0]!;
    const values = () => select().byTag('option').map(option => option.getAttribute('value')!);
    const status = () => section().byAttr('role', 'status')[0]!.text;
    const rows = () => section().byTag('li');
    const first = (n: number) => rows().slice(0, n).map(li => li.byTag('span')[0]!.text);
    const pick = async (id: string) => { await act(async () => { select().fire('change', { currentTarget: { value: id } }); }); };
    const landed = async () => {
      await act(async () => { release(); });
      await vi.waitFor(async () => { await act(async () => { await new Promise(done => setTimeout(done, 40)); }); expect(status()).not.toContain('Sorting'); }, { timeout: 20_000, interval: 10 });
    };
    return { values, status, rows, first, pick, landed };
  }

  it('the table of the demo holds exactly the sorts its own reads find (so the select never promises a sort the file cannot give), and an unknown file has none', async () => {
    const proved = await start(opened.get(DEMO_RL)!);
    expect(shippedSorts(DEMO_SHA)).toEqual(proved.values());
    expect(shippedSorts('0'.repeat(64))).toBeUndefined();
    expect(shippedSorts(undefined)).toBeUndefined();
  }, 60_000);

  it('the demo offers all ten sorts before Relate has answered one read; a sort picked then says Sorting with no value lines, and is Relate\'s order once its read lands', async () => {
    const view = await holding(opened.get(DEMO_RL)!);
    expect(view.values()).toEqual(Object.keys(LABELS));
    await view.pick('owners');
    expect(view.status()).toMatch(/of 488 companies.*Sorting/);
    expect(view.rows().filter(li => li.byTag('small').length > 0).length, 'no value line while the value is not read').toBe(0);
    expect(view.first(3)).toEqual(FIRST3.name!(DEMO_RL));
    await view.landed();
    expect(view.values()).toEqual(Object.keys(LABELS));
    expect(view.first(3)).toEqual(FIRST3.owners!(DEMO_RL));
    expect(view.rows()[0]!.byTag('small')[0]!.text).toMatch(/^\d+ owners or controllers$/);
  }, 60_000);

  it('name and number need no read: picking one before Relate answers says nothing about sorting', async () => {
    const view = await holding(opened.get(DEMO_RL)!);
    await view.pick('number');
    expect(view.status()).not.toContain('Sorting');
    expect(view.first(3)).toEqual(FIRST3.number!(DEMO_RL));
  }, 60_000);

  it('a file with no shipped list (a visitor\'s own) offers name and number only until its own reads have proved the rest', async () => {
    const view = await holding(opened.get(SMALL_RL)!, {});
    expect(view.values()).toEqual(['name', 'number']);
    await view.landed();
    expect(view.values()).toEqual(Object.keys(LABELS).filter(id => id !== 'status' && id !== 'country'));
  }, 60_000);

  it('when Relate was declined (the Start button is shown) the shipped list is not offered: nothing could fill it', async () => {
    const view = await holding(opened.get(DEMO_RL)!, { storeSha: DEMO_SHA, start: () => {} });
    expect(view.values()).toEqual(['name', 'number']);
  }, 60_000);

  it('the reads win over the table once they have answered: a file whose reads show no data for a shipped sort loses it', async () => {
    const real = opened.get(SMALL_RL)!;
    const bare: RelateEngine = {
      ...real.engine,
      query: async (ref, params, signal) => {
        const answer = await real.engine.query!(ref, params, signal);
        if (!answer || ref.source !== 'helper') return answer;
        if (ref.id === 'browse_companies') return { ...answer, rows: answer.rows.map((row): JsonObject => ({ id: row.id!, status: null, sic: [], incorporated: null, origin: null, owners: 0 })) };
        if ((QUEUE_READS as readonly string[]).includes(ref.id as string) || ref.id === 'deepest_chain') return { ...answer, rows: [] };
        return answer;
      },
    };
    const view = await holding(real, { storeSha: DEMO_SHA }, bare);
    expect(view.values()).toEqual(Object.keys(LABELS)); // the table, while nothing has been read
    await view.landed();
    expect(view.values()).toEqual(['name', 'number']);
  }, 60_000);
});
