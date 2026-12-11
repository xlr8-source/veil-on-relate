// PAGES-P2, the whole-dataset consistency test (arch sec 10, R4 pattern over every company): the page walkers give what Relate returned
// when the snapshot was built. It needs the files P1 commits: web/public/data/demo/{insights,facts,runs}.json and
// contracts/golden/analytics/demo.json (the digests, with `ubo_counts`). Until those exist the whole-demo block is skipped with that reason;
// the checker itself is proven on the invented story world below, including that it catches a tampered digest, count or loop flag.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { ownerLabel } from '../genui/psc';
import { chainCard } from '../relate/pageEngine';
import { groupWalk, loopsWalk, outsideWalk, ownersWalk } from '../relate/walk';
import { CONTRACTS, WEB, readJson } from '../testing/contracts';
import { parseFacts, parseInsights, parseRuns } from './parse';
import { buildDossier } from './dossier';
import { runFor } from './runs';
import { FACTS, GRAPH, IDS, RUNS, storyWorld } from './testing/testWorld';
import type { Facts, Insights, Runs, World } from './types';
import { makeWorld } from './world';

/** contracts/golden/analytics/<ds>.json (arch 2.4), as P1 writes it. `ubo_counts` is the number of companies each group is a UBO of, for every group. */
export interface Digests {
  format: 'ubograph-analytics-digests/1';
  manifest_sha256: string;
  companies: Record<string, Partial<Record<'owners' | 'loops' | 'outside' | 'group', string>>>;
  ubo_counts: Record<string, number>;
}

/** First 16 hex of sha256 over `rows|nodes|edges`, each sorted and comma-joined: the same string P1 builds in Python. */
export const digestOf = (rows: string[], nodes: string[], edges: string[]): string =>
  createHash('sha256').update(`${[...rows].sort().join(',')}|${[...nodes].sort().join(',')}|${[...edges].sort().join(',')}`, 'utf8').digest('hex').slice(0, 16);

export function parseDigests(x: unknown): Digests {
  const o = x as Digests;
  if (!o || o.format !== 'ubograph-analytics-digests/1' || typeof o.manifest_sha256 !== 'string') throw new Error('digests: wrong format');
  for (const [k, v] of Object.entries(o.ubo_counts ?? {})) if (!Number.isInteger(v) || v < 1) throw new Error(`digests.ubo_counts.${k}: must be an integer from 1`);
  if (typeof o.companies !== 'object' || typeof o.ubo_counts !== 'object') throw new Error('digests: missing companies or ubo_counts');
  return o;
}

/** The group key of a person: the page key g<n> of a reach group (the reach number of the facts file), else the per-company person id. */
const groupKey = (facts: Facts, personId: string): string => {
  const r = facts.persons[personId]?.reach;
  return r === undefined ? personId : `g${r}`;
};

/** Every (group, company) pair the page labels a beneficial owner: ownersWalk plus ownerLabel on the whole chain, for every company. */
export function uboPairs(world: World): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const cid of Object.keys(world.facts.companies)) {
    for (const item of ownersWalk(world.index, cid, 8).items) {
      const p = world.index.nodes.get(item.top);
      const f = world.facts.persons[item.top];
      if (p?.label !== 'Person' || f?.not_ranked || f?.protected) continue;
      if (ownerLabel(chainCard('c0', 't', item, 'owners', world.index)) !== 'ubo') continue;
      const key = groupKey(world.facts, item.top);
      (out.get(key) ?? out.set(key, new Set()).get(key)!).add(cid);
    }
  }
  return out;
}

/**
 * Every disagreement between the page and the recorded build, as plain lines. Empty means the page and Relate agree for every company.
 * `strict` is for a whole built dataset: there every company has a run record, so a missing digest is a problem whatever the run says,
 * "not built" included. Not strict, "not built" and "too slow" both excuse a missing digest (the invented story world records two companies only).
 */
export function consistencyProblems(world: World, digests: Digests, insights: Insights | null, strict = false): string[] {
  const bad: string[] = [];
  const { index, facts } = world;
  const walkers = {
    owners: (id: string) => ownersWalk(index, id, 8), loops: (id: string) => loopsWalk(index, id), outside: (id: string) => outsideWalk(index, id), group: (id: string) => groupWalk(index, id, 200),
  };
  for (const cid of Object.keys(facts.companies)) {
    const want = digests.companies[cid] ?? {};
    for (const [name, walk] of Object.entries(walkers) as [keyof typeof walkers, (id: string) => { rows: string[]; nodes: string[]; edges: string[]; items: unknown[] }][]) {
      const found = walk(cid);
      const run = runFor(name, world.runs, cid);
      if (want[name] === undefined) {
        // no digest is written only for a query that was too slow, and then the page says so
        if (run.state !== 'not_run' && (strict || run.state !== 'not_built')) bad.push(`${cid} ${name}: the recorded run has rows and the digests file has no digest`);
        continue;
      }
      const got = digestOf(found.rows, found.nodes, found.edges);
      if (got !== want[name]) bad.push(`${cid} ${name}: walker digest ${got} is not the recorded ${want[name]}`);
      // rows Relate returned for a loop (one per loop) and for the group (one per linked company) are exactly what the walkers list
      if ((name === 'loops' || name === 'group') && run.state === 'recorded' && run.rows !== found.items.length) bad.push(`${cid} ${name}: Relate returned ${run.rows} rows, the walker lists ${found.items.length}`);
    }
    const loopy = loopsWalk(index, cid).items.length > 0;
    if (loopy !== (facts.companies[cid]!.loop === 1)) bad.push(`${cid}: loopsWalk ${loopy ? 'finds' : 'finds no'} loop and facts.loop is ${String(facts.companies[cid]!.loop)}`);
    if (!buildDossier(world, cid.slice(2)).ok) bad.push(`${cid}: the dossier does not build`);
  }
  const pairs = uboPairs(world);
  for (const [key, set] of pairs) if (digests.ubo_counts[key] !== set.size) bad.push(`group ${key}: ${set.size} companies by the page, ${String(digests.ubo_counts[key])} recorded`);
  for (const key of Object.keys(digests.ubo_counts)) if (!pairs.has(key)) bad.push(`group ${key}: recorded, and the page finds no company`);
  for (const row of insights?.blocks.ubo_ranking.items ?? []) {
    const mine = pairs.get(row.person.key) ?? new Set<string>();
    if (row.items_total !== mine.size) bad.push(`ranking ${row.person.key}: items_total ${row.items_total}, the page finds ${mine.size}`);
    if (row.companies !== mine.size) bad.push(`ranking ${row.person.key}: companies ${row.companies}, the page finds ${mine.size}`);
    for (const i of row.items) if (!mine.has(i.company)) bad.push(`ranking ${row.person.key}: lists ${i.company}, which the page does not label a beneficial owner`);
  }
  return bad;
}

// ---- the checker, proven on the invented story world: digests built from the walkers must pass, tampering must fail
function digestsFor(world: World): Digests {
  const companies: Digests['companies'] = {};
  for (const cid of Object.keys(world.facts.companies)) {
    const f = (w: { rows: string[]; nodes: string[]; edges: string[] }) => digestOf(w.rows, w.nodes, w.edges);
    companies[cid] = {
      owners: f(ownersWalk(world.index, cid, 8)), loops: f(loopsWalk(world.index, cid)), outside: f(outsideWalk(world.index, cid)), group: f(groupWalk(world.index, cid, 200)),
    };
  }
  const ubo_counts = Object.fromEntries([...uboPairs(world)].map(([k, v]) => [k, v.size]).sort());
  return { format: 'ubograph-analytics-digests/1', manifest_sha256: world.dataset.manifest_sha256, companies, ubo_counts };
}
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('the consistency checker on the story world', () => {
  // the story runs file holds counts for two companies only; rows are checked only where a run is recorded
  const world = storyWorld();
  const good = digestsFor(world);
  it('digests built from the walkers pass', () => {
    expect(consistencyProblems(world, good, null)).toEqual([]);
  });
  it('the digest is 16 hex of the plain string, the same as the Python side', () => {
    expect(digestOf(['a'], ['a', 'b'], ['r:1'])).toBe(createHash('sha256').update('a|a,b|r:1').digest('hex').slice(0, 16));
    expect(digestOf(['b', 'a'], [], [])).toBe(digestOf(['a', 'b'], [], []));
    expect(digestOf(['a'], ['a'], ['r:1'])).toMatch(/^[0-9a-f]{16}$/);
  });
  it('a tampered digest is reported', () => {
    const d = clone(good);
    d.companies[IDS.alder]!.owners = '0'.repeat(16);
    expect(consistencyProblems(world, d, null)).toEqual([expect.stringContaining(`${IDS.alder} owners`)]);
  });
  it('a missing digest is reported unless the run was too slow', () => {
    const d = clone(good);
    delete d.companies[IDS.alder]!.loops;
    expect(consistencyProblems(world, d, null).some((p) => p.includes(`${IDS.alder} loops`))).toBe(true);
    const slow = clone(good);
    delete slow.companies[IDS.jerseySole]!.group; // the story runs file records this one as not_run
    expect(consistencyProblems(world, slow, null)).toEqual([]);
  });
  it('strict (a whole built dataset): a missing digest is reported even when the run reads not built, but never when it was too slow', () => {
    const none = storyWorld(null); // every run reads not built
    const d = clone(digestsFor(none));
    delete d.companies[IDS.alder]!.loops;
    expect(consistencyProblems(none, d, null)).toEqual([]); // the story world may have no run records
    expect(consistencyProblems(none, d, null, true).some((p) => p.includes(`${IDS.alder} loops`))).toBe(true);
    const slow = clone(digestsFor(world));
    delete slow.companies[IDS.jerseySole]!.group; // recorded as not_run, too slow
    expect(consistencyProblems(world, slow, null, true)).toEqual([]);
    // a runs file with no company_runs at all must not let a digests file with holes through
    const bare = makeWorld({ graph: GRAPH, facts: FACTS, runs: { ...RUNS, company_runs: {} } as Runs });
    expect(consistencyProblems(bare, { ...clone(digestsFor(bare)), companies: {} }, null, true).length).toBeGreaterThan(0);
  });
  it('a wrong group count and a group the page does not find are reported', () => {
    const d = clone(good);
    d.ubo_counts[Object.keys(d.ubo_counts)[0]!] = 99;
    d.ubo_counts['g999'] = 1;
    const p = consistencyProblems(world, d, null);
    expect(p.some((x) => x.includes('99') || x.includes('recorded'))).toBe(true);
    expect(p.some((x) => x.includes('g999'))).toBe(true);
  });
  it('a loop flag that disagrees with the walker is reported', () => {
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies, [IDS.loopA]: { ...FACTS.companies[IDS.loopA]! } } };
    delete facts.companies[IDS.loopA]!.loop;
    expect(consistencyProblems(storyWorld(RUNS, facts), good, null).some((p) => p.includes(IDS.loopA) && p.includes('loop'))).toBe(true);
  });
  it('the ranking is checked against the page, group by group: a company the page does not label is reported', () => {
    const w2 = makeWorld({ graph: GRAPH, facts: FACTS, runs: null });
    const ins = parseInsights(readJson(join(CONTRACTS, 'examples', 'analytics', 'insights.json')));
    const row = clone(ins.blocks.ubo_ranking.items[0]!);
    const doc = { ...ins, blocks: { ...ins.blocks, ubo_ranking: { ...ins.blocks.ubo_ranking, items: [row] } } };
    expect(consistencyProblems(w2, good, doc).some((p) => p.startsWith(`ranking ${row.person.key}`))).toBe(true);
  });
  it('the story world has a beneficial-owner pair through a reach group, a long chain below the line, and a protected person left out', () => {
    const pairs = uboPairs(world);
    expect([...pairs.keys()]).toContain('g7');
    expect([...pairs.get('g7')!]).toEqual(expect.arrayContaining([IDS.alder, IDS.alderTrading]));
    expect(JSON.stringify([...pairs])).not.toContain(IDS.secret);
    expect(pairs.get(IDS.omar)?.has(IDS.brook)).toBeFalsy();
  });
});

// ---- the whole demo dataset, when P1's files are there
const DEMO = join(WEB, 'public', 'data', 'demo');
const FILES = [join(DEMO, 'insights.json'), join(DEMO, 'facts.json'), join(DEMO, 'runs.json'), join(CONTRACTS, 'golden', 'analytics', 'demo.json')];
const ready = FILES.every((f) => existsSync(f));

describe.skipIf(!ready)('every demo company: the page equals what Relate returned when the snapshot was built', () => {
  const read = <T>(f: string, parse: (x: unknown) => T): T => parse(JSON.parse(readFileSync(f, 'utf-8')));
  const graph = JSON.parse(readFileSync(join(DEMO, 'graph.json'), 'utf-8')) as GraphData;
  const meta = JSON.parse(readFileSync(join(DEMO, 'meta.json'), 'utf-8')) as { snapshot: { manifest_sha256: string } };
  const facts = ready ? read(FILES[1]!, parseFacts) : (null as never);
  const runs: Runs = ready ? read(FILES[2]!, parseRuns) : (null as never);
  const insights = ready ? read(FILES[0]!, parseInsights) : (null as never);
  const digests = ready ? read(FILES[3]!, parseDigests) : (null as never);
  const world = ready ? makeWorld({ graph, facts, runs }) : (null as never);

  it('all four files are of the same snapshot as graph.json', () => {
    for (const sha of [facts.dataset.manifest_sha256, runs.dataset.manifest_sha256, insights.dataset.manifest_sha256, digests.manifest_sha256]) expect(sha).toBe(meta.snapshot.manifest_sha256);
  });
  it('the facts hold every company of the graph', () => {
    expect(Object.keys(facts.companies).length).toBe(graph.nodes.filter((n) => n.label === 'Company').length);
  });
  it('walkers equal the recorded digests for owners, loops, outside and group; loopsWalk equals facts.loop; the ranking equals the pairs', () => {
    expect(consistencyProblems(world, digests, insights, true)).toEqual([]);
  });
});

if (!ready) {
  describe('the whole-demo block waits for the files of P1', () => {
    it.skip(`needs ${FILES.map((f) => f.replace(/^.*\/(web|contracts)\//, '$1/')).join(', ')}`, () => {});
  });
}
