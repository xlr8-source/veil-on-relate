import { describe, expect, it } from 'vitest';
import { readCompanyGraph, shapeCompanyGraph } from './companyGraph';
import { buildModel } from './model';
import { BASE_QUERIES, COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from './queries';
import { insightRead, runQuery } from './run';
import { fakeInsightRead, SENTINEL_ROWS } from './testing/fakeModel';

const base = { companies: 7701, links: 7702 };

it('shapes independent strip and KPI inputs as they arrive', () => {
  const model = buildModel(SENTINEL_ROWS, base);
  expect(model.base).toEqual(base);
  expect(buildModel(SENTINEL_ROWS).base).toEqual(base);
  expect(model.strip.status).toEqual([{ key: 'active', companies: 7792 }, { key: 'dissolved', companies: 7793 }]);
  expect(model.strip.years).toEqual(SENTINEL_ROWS.insight_years);
  expect(model.strip.bandFacts).toEqual({ links: 7702, numeric: 7800 });
  expect(model.strip.bands?.at(-1)).toEqual({ band: '75_100', shares: 7815, votes: 7816 });
  expect(model.kpis.no_controller?.value).toBe(1);
  expect(model.kpis.no_controller?.detail).toEqual({ unidentified: 1 });
  expect(model.kpis.address?.value).toBe(7755);
  expect(model.kpis.loops).toMatchObject({ value: 1, part: 2, of: 7701, detail: { companies: 2 } });
  expect(model.kpis.offshore).toMatchObject({ value: 1, detail: { controllers: 1 } });
  expect(model.tiles.offshore?.bars).toEqual([{ key: 'Isle of Sentinel', values: [1, 0, 1], flagged: true }]);
});

it('counts a circular path once and includes only distinct members', () => {
  const model = buildModel({ ...SENTINEL_ROWS, insight_loops: [
    ...SENTINEL_ROWS.insight_loops,
    { nodes: ['c:S2', 'c:S1', 'c:S2'], names: ['Two', 'One', 'Two'], edges: ['r:S21', 'r:S12'] },
    { nodes: ['c:S1', 'c:S2', 'c:S1'], names: ['One', 'Two', 'One'], edges: ['r:S12B', 'r:S21'] },
    { nodes: ['c:S1', 'c:S4', 'c:S1'], names: ['One', 'Four', 'One'], edges: ['r:S14', 'r:S41'] },
  ] }, base);
  expect(model.tiles.loops?.bars).toEqual([{ key: 'loops_2', values: [2, 3], flagged: true }]);
});

it('ranks complete flag cohorts and keeps address overlaps and sectors tied to those cohorts', () => {
  const companies = [
    ...SENTINEL_ROWS.insight_companies,
    { id: 'c:S3', name: 'Sentinel Three Ltd', status: 'liquidation', address: '5-19', sic: ['47110', '47210', '86900', '04000'] },
    { id: 'c:S4', name: 'Sentinel Four Ltd', status: 'active', address: '5-19', sic: [] },
  ];
  const rows = { ...SENTINEL_ROWS, insight_companies: companies };
  const model = buildModel(rows, base);
  expect(model.kpis.flagged?.value).toBe(3);
  expect(model.queue?.rows.map(({ id, flags }) => [id, flags])).toEqual([
    ['c:S1', ['loop', 'offshore', 'address', 'phoenix', 'holding']],
    ['c:S2', ['loop', 'chain', 'officer']],
    ['c:S3', ['phoenix', 'psc', 'match']],
  ]);
  expect(model.strip.sectors).toEqual([
    { section: 'G', all: 2, flagged: 2 },
    { section: 'Q', all: 2, flagged: 2 },
    { section: 'none', all: 1, flagged: 0 },
    { section: 'unmapped', all: 1, flagged: 1 },
  ]);
  expect(model.tiles.address?.facts).toMatchObject({ other_flag: 1, single_other_flag: 1 });
  expect(model.tiles.phoenix?.bars).toContainEqual({ key: 'mix_liquidation', values: [1], flagged: true });
  expect(model.tiles.phoenix?.top[0]?.note).toMatchObject({ active: 1, size: 2 });
  expect(model.tiles.holdings?.top[0]?.note).toMatchObject({ below: 3 });
  const partial = buildModel({ ...rows, insight_matches: undefined }, base);
  expect(partial.kpis.flagged).toBeUndefined();
  expect(partial.tiles.address).toBeUndefined();
  expect(partial).toMatchObject({
    queue: null,
    tiles: { loops: { value: 1, top: [] }, phoenix: { value: 1, top: [] }, holdings: { value: 1, top: [] } },
    strip: { sectors: expect.arrayContaining([{ section: 'G', all: 2, flagged: null }]) },
  });
});

it('uses the root with the most companies below as the Phoenix group lead', () => {
  const [smallerRoot, largerRoot] = SENTINEL_ROWS.insight_groups;
  const model = buildModel({ ...SENTINEL_ROWS, insight_groups: [smallerRoot!, { ...largerRoot, root: true, below: 2 }] }, base);
  expect(model.tiles.phoenix?.top[0]?.id).toBe(largerRoot!.id);
});

it('keeps distinct counts of direct and only indirect company reach per jurisdiction', () => {
  const model = buildModel({ ...SENTINEL_ROWS, insight_jurisdictions: [
    { country: 'USA', class: 'foreign', entity: 'e:S1', id: 'c:S1', hops: 2 },
    { country: 'Delaware', class: 'foreign', entity: 'e:S2', id: 'c:S1', hops: 1 },
    { country: 'United States', class: 'foreign', entity: 'e:S2', id: 'c:S2', hops: 2 },
    { country: 'Jersey', class: 'cd_ot', entity: 'e:S3', id: 'c:S2', hops: 1 },
    { country: '', class: 'unknown', entity: 'e:S4', id: 'c:S3', hops: 2 },
  ] }, base);
  expect(model.map).toMatchObject({
    rows: [
      { place: 'United States', kind: 'foreign', controllers: 2, direct: 1, indirectOnly: 1, companies: 2 },
      { place: 'Jersey', kind: 'cd_ot', controllers: 1, direct: 1, indirectOnly: 0, companies: 1 },
    ],
    unknown: { place: '', kind: 'unknown', controllers: 1, direct: 0, indirectOnly: 1, companies: 1 },
    totals: { places: 2, controllers: 3, companies: 2, cdOtPlaces: 1, cdOtControllers: 1, cdOtCompanies: 1 },
  });
});

describe.each([...BASE_QUERIES, ...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES])('%s row contract', (id) => {
  it('reports empty rows and suppresses a cut result', async () => {
    const rows = SENTINEL_ROWS[id];
    expect(await runQuery(id, insightRead('relate_tab', async () => ({ rows: [], ms: 2, truncated: false })))).toMatchObject({
      status: 'empty', data: [], rows: 0, ms: 2,
    });
    expect(await runQuery(id, insightRead('relate_tab', async () => ({ rows, ms: 2, truncated: true })))).toMatchObject({
      status: 'error', error: 'too_large', data: null, rows: null, ms: null,
    });
  });

  it('rejects a wrongly typed column', async () => {
    const [row] = SENTINEL_ROWS[id];
    const field = Object.keys(row!)[0]!;
    const malformed = { ...row, [field]: { wrong: true } };
    const rows = id === 'insight_bands' ? [malformed] : [row!, malformed];
    expect(await runQuery(id, insightRead('relate_tab', async () => ({ rows, ms: 2, truncated: false })))).toMatchObject({
      status: 'error', error: 'engine_error', data: null, rows: null, ms: null,
    });
  });
});

it('shapes both company reads into linked chips with a masked Person display', async () => {
  const f = fakeInsightRead({ ms: 3 });
  const result = await readCompanyGraph(f.read, 'c:S1');
  expect(f.asked.map(({ ref, params }) => [ref.id, params])).toEqual([
    ['insight_company_up', { company: 'c:S1' }], ['insight_company_down', { company: 'c:S1' }],
  ]);
  expect(result).toMatchObject({ status: 'ok', rows: 2, ms: 6, data: { focus: 'c:S1', more: false, data: {
    nodes: expect.arrayContaining([{ id: 'p:S5', label: 'Person', text: 'Sentinel P.', sub: null, badge: null }]),
    edges: expect.arrayContaining([{ id: 'r:S51', type: 'CONTROLS', src: 'p:S5', dst: 'c:S1', lo: 7500, hi: 10000, text: expect.any(String) }]),
  } } });
});

it.each([
  ['a Person with a null name', { names: [null, 'Sentinel One Ltd'] }],
  ['a path to a different company', { ids: ['p:S5', 'c:S2'] }],
])('rejects %s in the company graph', async (_case, columns) => {
  const path = { ...SENTINEL_ROWS.insight_company_up[0], ...columns };
  const { read } = fakeInsightRead({ rows: { insight_company_up: [path] } });
  expect(await readCompanyGraph(read, 'c:S1')).toMatchObject({ status: 'error', error: 'engine_error', data: null });
});

it('deduplicates upstream rows and draws 40 of the 41 downstream rows', () => {
  const up = SENTINEL_ROWS.insight_company_up;
  const down = Array.from({ length: 41 }, (_, i) => ({ id: `r:S${100 + i}`, dst: `c:S${100 + i}`, name: 'Sentinel Ltd', bands: [] }));
  const graph = shapeCompanyGraph([...up, ...up], down, 'c:S1');
  expect(graph.more).toBe(true);
  expect(graph.data.edges).toHaveLength(41);
  expect(graph.data.nodes).toHaveLength(42);
  expect(graph.data.edges.some(({ id }) => id === 'r:S140')).toBe(false);
});

it('a loop answer at the Cypher limit cannot stand in for the whole loop cohort', async () => {
  const cut = Array.from({ length: 2000 }, () => SENTINEL_ROWS.insight_loops[0]!);
  const result = await runQuery('insight_loops', fakeInsightRead({ rows: { insight_loops: cut } }).read);
  expect(result).toMatchObject({ status: 'error', error: 'too_large', data: null, rows: null });
  expect(buildModel({ ...SENTINEL_ROWS, insight_loops: cut }, base).kpis.loops).toBeUndefined();
});

it('a cut graph read withholds the entire graph, including a successful first result', async () => {
  const read = insightRead('relate_tab', async (ref) => ({
    rows: SENTINEL_ROWS[ref.id as 'insight_company_down' | 'insight_company_up'],
    ms: 2,
    truncated: ref.id === 'insight_company_down',
  }));
  expect(await readCompanyGraph(read, 'c:S1')).toMatchObject({
    status: 'error', error: 'too_large', data: null, ms: null, query: 'insight_company_down',
  });
});

it('keeps the diagram unavailable on a recorded load and shows no placeholder chips for empty live rows', async () => {
  const recorded = fakeInsightRead({ by: 'recorded' });
  expect(await readCompanyGraph(recorded.read, 'c:S1')).toMatchObject({ status: 'not_run', data: null });
  expect(recorded.asked).toEqual([]);
  const live = fakeInsightRead({ rows: { insight_company_up: [], insight_company_down: [] } });
  expect(await readCompanyGraph(live.read, 'c:S1')).toMatchObject({
    status: 'empty', rows: 0, data: { more: false, data: { nodes: [], edges: [] } },
  });
});

// OWNER-963 (owner #963): "Which companies first?" lists ALL the companies of the loaded file, as its heading says, not only the flagged ones and not the first ten.
// queue.rows stays the flagged ranking (the Flagged figure, the tiles' worst three and the sectors read it); queue.all is every company of the file, flagged first.
it('queue.all lists every company of the file: the flagged ones first as ranked, then the others by ID, with the ranks running on; total stays the flagged count', () => {
  const companies = [
    ...SENTINEL_ROWS.insight_companies,
    { id: 'c:S3', name: 'Sentinel Three Ltd', status: 'liquidation', address: '5-19', sic: [] },
    { id: 'c:S5', name: 'Sentinel Five Ltd', status: 'active', address: '1', sic: [] },
    { id: 'c:S4', name: 'Sentinel Four Ltd', status: 'active', address: '1', sic: [] },
  ];
  const model = buildModel({ ...SENTINEL_ROWS, insight_companies: companies }, base);
  const queue = model.queue!;
  expect(queue.total).toBe(queue.rows.length);
  expect(queue.total).toBe(3);
  expect(queue.all).toHaveLength(companies.length);
  expect(new Set(queue.all.map(({ id }) => id)).size).toBe(companies.length);
  expect(queue.all.slice(0, queue.rows.length)).toEqual(queue.rows);
  expect(queue.all.slice(queue.rows.length).map(({ id, name, flags, rank }) => [id, name, flags, rank])).toEqual([
    ['c:S4', 'Sentinel Four Ltd', [], 4],
    ['c:S5', 'Sentinel Five Ltd', [], 5],
  ]);
  expect(queue.all.map(({ rank }) => rank)).toEqual([1, 2, 3, 4, 5]);
});

it('queue.all holds a company with no name under its ID, once, and an empty file gives an empty list', () => {
  const nameless = buildModel({ ...SENTINEL_ROWS, insight_companies: [...SENTINEL_ROWS.insight_companies, { id: 'c:S9', name: null, status: 'active', address: '1', sic: [] }] }, base);
  expect(nameless.queue!.all.find(({ id }) => id === 'c:S9')).toMatchObject({ name: 'c:S9', flags: [] });
  const none = buildModel(Object.fromEntries([...BASE_QUERIES, ...INSIGHT_QUERIES].map((id) => [id, []])));
  expect(none.queue!.all).toEqual([]);
});

it('empty answers can be shaped without inventing a company, relationship or place', () => {
  const rows = Object.fromEntries([...BASE_QUERIES, ...INSIGHT_QUERIES].map((id) => [id, []]));
  const model = buildModel(rows);
  expect(model.base).toEqual({ companies: 0, links: 0 });
  expect(model.queue).toMatchObject({ total: 0, max: 0, rows: [] });
  expect(Object.values(model.kpis).map(({ value }) => value)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(Object.values(model.tiles).map(({ value }) => value)).toEqual([0, 0, 0, 0, 0, 0]);
  expect(model.strip).toEqual({ status: [], years: [], bands: [], sectors: [], bandFacts: { links: 0, numeric: 0 } });
  expect(model.map).toMatchObject({ rows: [], unknown: null, totals: { places: 0, companies: 0 } });
});
