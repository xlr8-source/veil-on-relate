// @vitest-environment node
// OWNER-966-DATA: the second invented world, samples/second-demo.rl, opened the way the owner opens it ("Upload your .rl file"), and what the three pages
// do on it. Unit level, on the real relate-wasm engine and the real tab runtime (see secondDemo.testutil.ts); the browser is not used.
//   door     the .rl door takes the file; the counts the page reports (the tab counts the opened store) equal the file's own counts from Relate
//   Explore  the whole-graph projection loads and every link has both ends
//   Insights every fixed read (Insights and People) answers complete, and the long tail and the chart stories are there
//   Trace    the five templates and the company search answer on its story companies
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { sameCounts } from '../core/relate/loader';
import type { StoreCounts } from '../core/relate/protocol';
import { readTabProjection } from '../graph/tabData';
import { buildModel, type InsightsModel } from '../insights/model';
import { runPeopleQuery } from '../insights/people/run';
import { shapeMix, shapePeople } from '../insights/people/shape';
import { PEOPLE_QUERIES } from '../insights/people/texts';
import { BASE_QUERIES, INSIGHT_QUERIES } from '../insights/queries';
import { resolveInsightsRead, runQuery, tabRead, type InsightRead } from '../insights/run';
import type { InsightRows } from '../insights/shape';
import { createPageEngine } from '../relate/pageEngine';
import { createTabEngine } from '../relate/tabEngine';
import { readRlFile, startsLikeRl } from './readRl';
import { readJsonBundle } from './rlBundle';
import { SECOND_RL, DEMO_RL, openSecondDemo, relateCounts } from './secondDemo.testutil';

const bytes = new Uint8Array(readFileSync(SECOND_RL));
const file = { name: 'second-demo.rl', size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };

/** What the opened store holds, counted from the bundle's own graph.json (the data the tab's engine opens from the file), Meta left out. */
function bundleCounts(): StoreCounts {
  const graph = JSON.parse(new TextDecoder().decode(readJsonBundle(bytes).files.get('graph.json')!)) as { nodes: { labels: string[] }[]; relationships: { type: string }[] };
  const nodes = { Company: 0, Entity: 0, Person: 0 };
  const rels = { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 };
  for (const n of graph.nodes) for (const l of n.labels) if (l in nodes) nodes[l as keyof typeof nodes]++;
  for (const r of graph.relationships) if (r.type in rels) rels[r.type as keyof typeof rels]++;
  return { nodes, rels };
}
const total = (c: StoreCounts): [number, number] => [Object.values(c.nodes).reduce((a, b) => a + b, 0), Object.values(c.rels).reduce((a, b) => a + b, 0)];

let tab: Awaited<ReturnType<typeof openSecondDemo>>;
let graph: GraphData;
let own: StoreCounts;      // the file's own counts, from the Relate CLI (read once: each count is one CLI call)
let demo: StoreCounts;     // the demo's, the same way
beforeAll(async () => {
  own = relateCounts(SECOND_RL);
  demo = relateCounts(DEMO_RL);
  tab = await openSecondDemo();
  const state = tab.rt.state();
  if (state.s !== 'ready') throw new Error('the runtime is not ready');
  const projection = await readTabProjection(tab.rt, state.store);
  graph = { nodes: projection.nodes, edges: projection.edges, layout: {} };
}, 180_000);

describe('the door: "Upload your .rl file" takes samples/second-demo.rl', () => {
  it('the file is a Relate bundle in the JSON codec, and the door accepts it with the page identity of its bytes', async () => {
    expect(await startsLikeRl(file)).toBe(true);
    expect(readJsonBundle(bytes).manifest.codec).toBe('json');
    const read = await readRlFile(file);
    expect(read.name).toBe('second-demo.rl');
    expect(read.descriptor.manifest_sha256).toBe(read.descriptor.pack.raw_sha256);
    expect(read.descriptor.pack.raw_bytes).toBe(bytes.length);
  });

  it('the counts the page reports (companies, people, entities, links) equal the file\'s own counts from Relate', () => {
    expect(bundleCounts()).toEqual(own);                      // what the tab counts once it opens the file
    expect(sameCounts(tab.counts, own), JSON.stringify([tab.counts, own])).toBe(true);   // the same counts through the pack route (make pack)
    expect(own.nodes.Company).toBeGreaterThan(550);  // OWNER-998B: the 800-node cut (was 5000)
  });

  it('is at most 1.5 times the demo in nodes and in links, and clearly bigger', () => {
    const [nodes, links] = total(own);
    const [demoNodes, demoLinks] = total(demo);
    for (const [mine, demo] of [[nodes, demoNodes], [links, demoLinks]] as const) {
      expect(mine).toBeLessThanOrEqual(1.5 * demo);
      expect(mine).toBeGreaterThanOrEqual(1.2 * demo);
    }
  });
});

describe('Explore loads on it', () => {
  it('the whole-graph projection has every node and every drawn link, and each link has both ends', () => {
    for (const label of ['Company', 'Entity', 'Person'] as const) expect(graph.nodes.filter((n) => n.label === label).length).toBe(own.nodes[label]);
    expect(graph.edges.length).toBe(own.rels.CONTROLS + own.rels.OFFICER_OF);   // MAYBE_SAME is a hint, not a drawn link
    const ids = new Set(graph.nodes.map((n) => n.id));
    expect(graph.edges.every((e) => ids.has(e.src) && ids.has(e.dst))).toBe(true);
    expect(ids.size).toBe(graph.nodes.length);
  });
});

describe('Insights loads on it', () => {
  let read: InsightRead;
  let model: InsightsModel;
  const rows: InsightRows = {};
  const statuses: Record<string, string> = {};
  const people: Record<string, unknown[]> = {};
  beforeAll(async () => {
    read = (await resolveInsightsRead({ live: tabRead(tab.rt), fallback: false, manifestSha: tab.sha }, async () => { throw new Error('no recording'); }))!;
    for (const id of [...BASE_QUERIES, ...INSIGHT_QUERIES]) {
      const r = await runQuery(id, read);
      statuses[id] = `${r.status}${r.error ? ` ${r.error}` : ''}`;
      if (r.data) (rows as Record<string, unknown>)[id] = r.data;
    }
    for (const id of PEOPLE_QUERIES) {
      const r = await runPeopleQuery(id, read);
      statuses[id] = `${r.status}${r.error ? ` ${r.error}` : ''}`;
      people[id] = r.data ?? [];
    }
    model = buildModel(rows);
  }, 180_000);

  it('every fixed read, Insights and People, answers complete: none is cut, failed or too large', () => {
    expect(Object.keys(statuses).length).toBe(BASE_QUERIES.length + INSIGHT_QUERIES.length + PEOPLE_QUERIES.length);
    expect(Object.values(statuses).filter((s) => s !== 'ok'), JSON.stringify(statuses)).toEqual([]);
  });

  it('the page counts the file: companies and control links', () => {
    expect(model.base).toEqual({ companies: own.nodes.Company, links: own.rels.CONTROLS });
    expect(model.queue!.total).toBe(model.kpis.flagged!.value);
  });

  it('the ranked list has a long tail: one company with 7 of the 9 flags at the top, a dozen with 5 or more, hundreds with 2', () => {
    const queue = model.queue!;
    const byCount = new Map<number, number>();
    for (const { flags } of queue.rows) byCount.set(flags.length, (byCount.get(flags.length) ?? 0) + 1);
    expect(queue.max).toBe(7);
    expect(byCount.get(7)).toBeGreaterThanOrEqual(1);
    const atLeast5 = queue.rows.filter(({ flags }) => flags.length >= 5).length;
    expect(atLeast5).toBeGreaterThanOrEqual(8);
    expect(atLeast5).toBeLessThanOrEqual(16);
    // the tail narrows: every step to more flags has fewer companies, from 1 flag to 4
    const counts = [1, 2, 3, 4].map((n) => byCount.get(n) ?? 0);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(counts[1]).toBeGreaterThan(81);  // OWNER-998B: the 800-node cut (was 200)
    // all nine flags are present in the file
    expect(Object.values(queue.byFlag).every((n) => n > 0)).toBe(true);
  });

  it('each chart tells one story', () => {
    const strip = model.strip;
    // a boom year of incorporations, with a dip after it
    const years = new Map(strip.years!.map(({ year, companies }) => [year, companies]));
    const peak = [...years].sort((a, b) => b[1] - a[1])[0]!;
    expect(peak[0]).toBe('2018');
    expect(peak[1]).toBeGreaterThan(2 * (years.get('2017')! + years.get('2019')!) / 2);
    expect(years.get('2020')!).toBeLessThan(years.get('2019')! / 2);
    // one dominant SIC section and a long tail of the rest
    const sectors = [...strip.sectors!].sort((a, b) => b.all - a.all);
    expect(sectors[0]!.section).toBe('H');
    expect(sectors[0]!.all).toBeGreaterThan(1.3 * sectors[1]!.all);
    expect(sectors.length).toBeGreaterThanOrEqual(12);
    // a dominant 75 to 100 band
    const bands = new Map(strip.bands!.map(({ band, shares }) => [band, shares]));
    expect(bands.get('75_100')!).toBeGreaterThan(1.5 * Math.max(bands.get('25_50')!, bands.get('50_75')!));
    // Isle of Man leads the offshore places; the map has other places beside the offshore ones
    expect(model.tiles.offshore!.bars[0]!.key).toBe('Isle of Man');
    expect(model.tiles.offshore!.bars.length).toBeGreaterThanOrEqual(3);  // OWNER-998B: the 800-node cut (was 6)
    expect(model.map!.totals.places).toBeGreaterThanOrEqual(9);  // OWNER-998B: the 800-node cut (was 15)
    expect(model.map!.rows.some(({ place }) => place === 'United States')).toBe(true);   // five spellings rolled into one place
    // chains from 3 to 8 links, rings of 2 to 5 companies, groups of mixed standing, wide dormant holding groups
    expect(model.tiles.chains!.facts.max).toBe(8);
    expect(model.tiles.loops!.bars.map(({ key }) => key)).toEqual(['loops_2', 'loops_3', 'loops_4', 'loops_5']);
    expect(model.tiles.phoenix!.value).toBeGreaterThanOrEqual(22);  // OWNER-998B: the 800-node cut (was 50)
    const wide = model.tiles.holdings!.bars.find(({ key }) => key === 'below_10_plus')!;
    expect(wide.values.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(1);  // OWNER-998B: the 800-node cut (was 3)
  });

  it('the People cards show a broad nationality mix and people living abroad', () => {
    const abroad = shapePeople('people_abroad', people.people_abroad!)!;
    expect(abroad.value).toBe(54);  // OWNER-998B: the 800-node cut (was 1074)
    expect(abroad.facts.unmapped).toBe(0);
    expect(abroad.bars[0]!.key).toBe('Manx');
    const mix = shapeMix(people.people_nat_all!, people.people_nat_behind!, new Set(model.queue!.rows.map(({ id }) => id)))!;
    expect(mix.share?.of).toBe(264);  // OWNER-998B: the 1,000-node second sample (was 5140)
    expect(mix.bars).toHaveLength(10);
    expect(Math.max(...mix.bars.map(({ values }) => values[0]!))).toBeLessThanOrEqual(264 / 5);  // OWNER-998B: no bar over a fifth of the people (the old bound was 5140 / 5, too loose for the small file)
    const deep = shapePeople('people_deep', people.people_deep!)!;
    expect(deep.bars.at(-1)!.key).toBe('8');
    expect(shapePeople('people_layers', people.people_layers!)!.bars.at(-1)!.values[0]).toBeGreaterThan(0);
  });
});

describe('Trace loads on it', () => {
  const idOf = (name: string): string => graph.nodes.find((n) => n.text === name)!.id;
  const sources = () => createTabEngine(tab.rt, graph, { sha: tab.sha, page: createPageEngine(graph) });

  it('the company search finds the story companies by name', async () => {
    const hits = await sources().search('tarnholt marine');
    expect(hits.map((h) => h.id)).toContain(idOf('Tarnholt Marine Group Plc'));
  });

  it('owners: the eight-layer story company answers with its whole chain up to the trust that owns it', async () => {
    const company = idOf('Tarnholt Chandlery Ltd');
    const r = await sources().run('owners', { company, n: 8 });
    expect(r.ranBy).toBe('relate_tab');
    expect(r.ui.components[0]!.kind).not.toBe('notice');
    const nodes = new Set(r.ui.sync.highlight.nodes);
    expect(nodes.has(idOf('Valdrake Trust Anstalt')) && nodes.has(company)).toBe(true);
    expect(nodes.size).toBeGreaterThanOrEqual(9);                 // the trust and eight companies
  });

  it('loops: a company of the five-company ring answers with the whole ring', async () => {
    const r = await sources().run('loops', { company: idOf('Colbrenn Quay Leasing Ltd') });
    expect(r.ui.components[0]!.kind).not.toBe('notice');
    const ring = ['Property', 'Freight', 'Storage', 'Leasing', 'Trading'].map((s) => idOf(`Colbrenn Quay ${s} Ltd`));
    expect(ring.every((id) => r.ui.sync.highlight.nodes.includes(id))).toBe(true);
  });

  it('outside: the same company is held from outside the UK, group and path answer too', async () => {
    const engine = sources();
    const top = idOf('Tarnholt Marine Group Plc');
    const bottom = idOf('Tarnholt Chandlery Ltd');
    const outside = await engine.run('outside', { company: bottom });
    expect(outside.ui.components[0]!.kind).not.toBe('notice');
    const group = await engine.run('group', { company: top });
    expect(group.ui.components[0]!.kind).not.toBe('notice');
    expect(group.ui.sync.highlight.nodes.length).toBeGreaterThanOrEqual(8);
    const path = await engine.run('path', { a: top, b: bottom });
    expect(path.ui.components[0]!.kind).not.toBe('notice');
    expect(path.ui.sync.highlight.nodes).toEqual(expect.arrayContaining([top, bottom]));
  });
});
