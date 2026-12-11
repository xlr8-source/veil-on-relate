import { expect, it } from 'vitest';
import type { JsonObject } from '../contracts/common';
import { execOne, HELPER_TEXTS } from '../core/relate/exec';
import { buildStore } from '../core/relate/loader';
import { loadTexts, memoryDb } from '../core/relate/nodeEngine.testutil';
import { LIMITS, type PackLine } from '../core/relate/protocol';
import demo from '../fixtures/health_demo.json';
import { realTab } from '../relate/tabEngine.testutil';
import { buildModel } from './model';
import { BASE_QUERIES } from './queries';
import { RECORD_IDS, resolveInsightsRead, runAll, runQuery, tabRead } from './run';
import type { InsightRows } from './shape';
import { oracle } from './testing/oracle';

const otherSha = '5'.repeat(64);

function storeFrom(lines: PackLine[]) {
  const db = memoryDb();
  buildStore((text, params) => execOne(db, text, params, LIMITS.fixedMaxBytes).env, lines, loadTexts(), () => {});
  return db;
}

// The cycle gives T7 an edge-simple but non-node-simple three-link path back to c:A.
function sentinelStore() {
  const lines: PackLine[] = [
    ...(['A', 'B', 'Lone'] as const).map((key, i): PackLine => ['Company', {
      id: `c:${key}`, name: `Sentinel ${key} Ltd`, status: i === 1 ? 'liquidation' : 'active',
      address_shared: i === 0 ? '20+' : i === 1 ? '5-19' : '1', incorporated: '1882-01-01',
      sic: ['47110'], accounts: 'dormant', statements: i === 2 ? ['psc-exists-but-not-identified'] : [],
    }]),
    ['Person', { id: 'p:Sentinel', display: 'Protected person' }],
    ...[['p:Sentinel', 'c:A'], ['c:A', 'c:B'], ['c:B', 'c:A']].map(([src, dst], i): PackLine =>
      ['CONTROLS', { src: src!, dst: dst!, id: `r:Sentinel${i}`, bands: i === 2 ? [] : ['shares_50_75'] }]),
    ['Meta', { snapshot_name: 'sentinel', snapshot_kind: 'invented', manifest_sha256: otherSha }],
  ];
  return storeFrom(lines);
}

it('derives the page from another store on wasm and does not load the demo recording', async () => {
  const db = sentinelStore();
  const { rt } = await realTab({ manifest_sha256: otherSha, mode: 'ro_built' }, db);
  const fetchRecording = async () => { throw new Error('Unexpected recording request'); };
  const read = await resolveInsightsRead({ live: tabRead(rt), fallback: true, manifestSha: otherSha }, fetchRecording);
  expect(read?.by).toBe('relate_tab');

  const rows: InsightRows = {};
  const accept = ({ data, query, status }: { data: JsonObject[] | null; query: string; status: string }) => {
    expect(['ok', 'empty'], query).toContain(status);
    rows[query as keyof InsightRows] = data!;
  };
  for (const id of BASE_QUERIES) accept(await runQuery(id, read!));
  await runAll(read!, accept);

  const model = buildModel(rows);
  expect(model.base).toEqual({ companies: 3, links: 3 });
  expect(model.kpis).toMatchObject({
    flagged: { value: 3 }, loops: { value: 1, detail: { companies: 2 } }, offshore: { value: 0 },
    no_controller: { value: 1, detail: { unidentified: 1 } }, address: { value: 1 }, phoenix: { value: 1, detail: { companies: 2 } },
  });
  expect(model.queue?.rows.map(({ id, name, flags }) => [id, name, flags])).toEqual([
    ['c:A', 'Sentinel A Ltd', ['loop', 'address', 'phoenix']],
    ['c:B', 'Sentinel B Ltd', ['loop', 'phoenix']],
    ['c:Lone', 'Sentinel Lone Ltd', ['psc']],
  ]);
  expect(model.strip.years).toEqual([{ year: '1882', companies: 3 }]);
  expect(model.strip.sectors).toEqual([{ section: 'G', all: 3, flagged: 3 }]);
  expect(model.strip.bandFacts).toEqual({ links: 3, numeric: 2 });
  expect(model.map).toMatchObject({ rows: [], unknown: null, totals: { companies: 0 } });
  expect(demo.store.sha).not.toBe(otherSha);
}, 20_000);

// INSIGHTS-UPLOAD-1204 (owner #963/#966): a file whose companies are linked in a chain longer than eight links (tests/fixtures/byod/small.rl has one of ten companies) used to draw no
// Phoenix figure and no list: the groups read keyed each company by the lowest ID within eight links, and the page withheld the answer ("too large to draw") when a key was not its
// own group's. The groups read now returns each company's direct company links and the page joins them into groups of any length, so the figures equal the independent calculation.
async function modelOf(lines: PackLine[], sha: string) {
  const db = storeFrom(lines);
  const { rt } = await realTab({ manifest_sha256: sha, mode: 'ro_built' }, db);
  const read = tabRead(rt);
  const rows: InsightRows = {};
  for (const id of RECORD_IDS) {
    const result = await runQuery(id, read);
    expect(result.error, id).toBeNull();
    expect(result.data, id).not.toBeNull();
    rows[id] = result.data!;
  }
  return buildModel(rows);
}

/** `order[k]` is the ID number of the k-th company along one chain of links; the last company is in liquidation. */
function chainLines(order: number[], name: string, sha: string): PackLine[] {
  const ids = order.map((n) => `c:C${String(n).padStart(2, '0')}`);
  return [
    ...ids.map((id, i): PackLine => ['Company', { id, name: `Chain ${id} Ltd`, status: i === ids.length - 1 ? 'liquidation' : 'active' }]),
    ...ids.slice(1).map((id, i): PackLine => ['CONTROLS', { src: ids[i]!, dst: id, id: `r:${name}${i}` }]),
    ['Meta', { snapshot_name: name, snapshot_kind: 'invented', manifest_sha256: sha }],
  ];
}

it('keeps one Phoenix group and the whole list across an eleven-company chain, equal to the independent calculation', async () => {
  const sha = '7'.repeat(64);
  const lines = chainLines(Array.from({ length: 11 }, (_, i) => i), 'long-chain', sha);
  const model = await modelOf(lines, sha);
  expect(model.kpis.phoenix).toMatchObject({ value: 1, detail: { groups: 1, companies: 11 } });
  expect(model.queue?.all).toHaveLength(11);
  expect(model.queue?.rows.map(({ id }) => id)).toHaveLength(11);
  expect(model).toEqual(oracle(lines));
});

it('joins a long chain whose lowest IDs sit at both ends into one group, as the independent calculation does', async () => {
  const sha = '8'.repeat(64);
  // positions 0 and 9 hold the two lowest IDs: the lowest ID within eight links of the first company is its own, so no key of the old read could join it to the rest
  const lines = chainLines([1, 5, 6, 7, 8, 9, 10, 11, 12, 0, 13, 14, 15, 16, 17, 18, 19], 'ends-chain', sha);
  const model = await modelOf(lines, sha);
  expect(model.kpis.phoenix).toMatchObject({ value: 1, detail: { groups: 1, companies: 17 } });
  expect(model).toEqual(oracle(lines));
});

it('T7 excludes both revisits and a simple path of only two links', () => {
  const db = sentinelStore();
  const { env } = execOne(db, HELPER_TEXTS.insight_chains, {}, LIMITS.fixedMaxBytes);
  expect(env).toMatchObject({ error: null, rows: [] });
});

it('keeps the same first 200 upward paths when node and relationship IDs break length ties', () => {
  const focus = 'c:Focus';
  const parents = Array.from({ length: 201 }, (_, i) => `c:S${String(i).padStart(3, '0')}`);
  const boundary = parents[199]!;
  const lower: PackLine = ['CONTROLS', { src: boundary, dst: focus, id: 'r:A' }];
  for (const lowerFirst of [true, false]) {
    const lines: PackLine[] = [['Company', { id: focus }]];
    for (const id of [...parents].reverse()) {
      lines.push(['Company', { id }]);
      if (id === boundary && lowerFirst) lines.push(lower);
      lines.push(['CONTROLS', { src: id, dst: focus, id: `r:Z${id.slice(3)}` }]);
      if (id === boundary && !lowerFirst) lines.push(lower);
    }
    lines.push(['Meta', { snapshot_name: 'upward-cap', snapshot_kind: 'invented', manifest_sha256: otherSha }]);
    const db = storeFrom(lines);
    const { env } = execOne(db, HELPER_TEXTS.insight_company_up, { company: focus }, LIMITS.fixedMaxBytes);
    expect(env.rows.map(({ ids }) => ids)).toEqual(parents.slice(0, 200).map((id) => [id, focus]));
    expect(env.rows.at(-1)?.edges).toEqual(['r:A']);
  }
});

// OWNER-963 (owner #963): a file the visitor opens gets the same list: every company of THAT file, flagged or not, and the count is the file's own company count.
it('lists every company of another store, flagged or not, and the list is as long as that store\'s company count', async () => {
  const sha = '6'.repeat(64);
  const lines: PackLine[] = [
    ...(['A', 'B', 'Quiet1', 'Quiet2', 'Quiet3'] as const).map((key, i): PackLine => ['Company', {
      id: `c:${key}`, name: `Upload ${key} Ltd`, status: 'active', address_shared: i === 0 ? '20+' : '1', incorporated: '1990-01-01', sic: ['47110'], accounts: 'full', statements: [],
    }]),
    ['Person', { id: 'p:Upload', display: 'Protected person' }],
    ...[['p:Upload', 'c:A'], ['c:A', 'c:B'], ['c:B', 'c:A']].map(([src, dst], i): PackLine => ['CONTROLS', { src: src!, dst: dst!, id: `r:Upload${i}`, bands: ['shares_50_75'] }]),
    ['Meta', { snapshot_name: 'upload', snapshot_kind: 'invented', manifest_sha256: sha }],
  ];
  const db = storeFrom(lines);
  const { rt } = await realTab({ manifest_sha256: sha, mode: 'ro_built' }, db);
  const read = await resolveInsightsRead({ live: tabRead(rt), fallback: true, manifestSha: sha }, async () => { throw new Error('Unexpected recording request'); });
  const rows: InsightRows = {};
  const accept = ({ data, query }: { data: JsonObject[] | null; query: string }) => { rows[query as keyof InsightRows] = data!; };
  for (const id of BASE_QUERIES) accept(await runQuery(id, read!));
  await runAll(read!, accept);
  const model = buildModel(rows);
  expect(model.base?.companies).toBe(5);
  expect(model.queue!.all).toHaveLength(model.base!.companies);
  expect(model.queue!.all.map(({ id }) => id)).toEqual(['c:A', 'c:B', 'c:Quiet1', 'c:Quiet2', 'c:Quiet3']);
  expect(model.queue!.all.map(({ flags }) => flags.length > 0)).toEqual([true, true, false, false, false]);
  expect(model.queue!.total).toBe(2);
}, 20_000);
