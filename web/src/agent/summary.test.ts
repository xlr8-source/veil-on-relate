// @vitest-environment node
// OWNER-1068 (owner #1068): every Ask answer opens with one short paragraph of verified facts, composed by the page from its fixed read-only reads. These tests run the composer on the
// REAL demo store (the real relate-wasm engine through the real tab runtime and tab engine) and set every figure it states beside a direct count from the Relate CLI
// (`relate query --read-only`) on web/public/data/demo/relate-demo.rl, so a number in the paragraph that Relate does not give fails here.
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readQueue } from '../insights/queue';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { createTabEngine } from '../relate/tabEngine';
import { DEMO_RL } from '../byod/secondDemo.testutil';
import { demoGraph, demoMetaSha, realTab } from '../relate/tabEngine.testutil';
import { summaryOf, summarySubjects } from './summary';
import { runTool } from './tools';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const CLI = process.env.RELATE_CLI || 'relate';
/** Rows of a read-only Relate CLI query on the demo database, one object per line. */
function rl(cypher: string, params: Record<string, string> = {}): Record<string, unknown>[] {
  const args = ['query', '--database', DEMO_RL, '--read-only', '--jsonl', ...Object.entries(params).flatMap(([k, v]) => ['--param', `${k}=${v}`]), cypher];
  const out = execFileSync(CLI, args, { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } });
  return out.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l) as Record<string, unknown>);
}
const n = (cypher: string, params: Record<string, string> = {}): number => Number(rl(cypher, params)[0]!.n);

let engine: RelateEngine;
beforeAll(async () => {
  const real = await realTab({ mode: 'ro_cached' });
  engine = createTabEngine(real.rt, demoGraph(), { sha: demoMetaSha(), page: createPageEngine(demoGraph()) });
});

const HARROW = 'c:ZZ030397';
describe('the paragraph of one company: Harrow Wood Labs Ltd', () => {
  it('names the company, its filed facts, its neighbours by relation with the counts Relate gives, the owner at the top, the chain depth and the flags', async () => {
    const holders = n('MATCH (h)-[:CONTROLS]->(c:Company {id: $id}) RETURN count(h) AS n', { id: HARROW });
    const holdings = n('MATCH (c:Company {id: $id})-[:CONTROLS]->(x) RETURN count(x) AS n', { id: HARROW });
    const officers = n('MATCH (o)-[:OFFICER_OF]->(c:Company {id: $id}) RETURN count(o) AS n', { id: HARROW });
    const sisters = n('MATCH (c:Company {id: $id})<-[:CONTROLS]-(h)-[r:CONTROLS]->(s:Company) WHERE s.id <> $id RETURN count(r) AS n', { id: HARROW });
    const depth = n('MATCH p = (x:Person)-[:CONTROLS*1..8]->(c:Company {id: $id}) RETURN max(length(p)) AS n', { id: HARROW });
    const file = rl('MATCH (c:Company {id: $id}) RETURN c.status AS status, c.incorporated AS inc', { id: HARROW })[0]!;
    expect([holders, holdings, officers, sisters, depth]).toEqual([1, 0, 1, 2, 3]);
    const flags = (await readQueue(engine.query!.bind(engine)))!.queue.rows.find((r) => r.id === HARROW)?.flags.length ?? 0;
    const text = (await summaryOf(engine, [HARROW]))!;
    expect(text).toBe(
      `Harrow Wood Labs Ltd is a company, filed as ${file.status}, incorporated in ${String(file.inc).slice(0, 4)}, in the accommodation and food sector. `
      + `It has ${holders} direct holder, ${sisters} sister companies and ${officers} officer. `
      + `Above it, the chain ends at Nadia Y., ${depth} links up, each 75 percent or more. `
      + (flags === 0 ? 'It carries no Insights flags.' : flags === 1 ? 'It carries one Insights flag.' : `It carries ${flags} Insights flags.`),
    );
    for (const name of ['Nadia Y.', '3 links up']) expect(text).toContain(name);
    expect(text).not.toMatch(/Westmere/);   // the corporate secretary of 40 companies is no neighbour of this one
  });

  it('reads only through the fixed reads the page trusts: the engine\'s own free Cypher is never called', async () => {
    const free: string[] = [];
    const spy: RelateEngine = { ...engine, cypher: async (statement) => { free.push(statement); return engine.cypher!(statement); } };
    expect(await summaryOf(spy, [HARROW])).not.toBeNull();
    expect(await summaryOf(spy, [])).not.toBeNull();
    expect(free).toEqual([]);
  });
});

describe('the paragraph of one person: Ostrel B.', () => {
  it('says what it is and what it holds and serves, with the counts Relate gives, and the largest stake', async () => {
    const id = 'p:W0001';
    const holds = n('MATCH (p {id: $id})-[:CONTROLS]->(c) RETURN count(c) AS n', { id });
    const offices = n('MATCH (p {id: $id})-[:OFFICER_OF]->(c) RETURN count(c) AS n', { id });
    expect(holds).toBeGreaterThan(1);
    const text = (await summaryOf(engine, [id]))!;
    expect(text.startsWith('Ostrel B. is a person. ')).toBe(true);
    expect(text).toContain(`Ostrel B. holds ${holds} companies directly`);
    expect(text).toContain(offices === 0 ? '' : `is an officer of ${offices}`);
    expect(text).toMatch(/The largest stake is in .+, with 75 percent or more\.$/);
  });
});

// REVIEW-1075 P2-2: the sentence that introduces the first of several owners is 20 words at most (the voice cap), also with a long owner name; it said "2 owners sit above it, the first listed being ..." (22 words) before.
it('says "The first of 2 listed owners is ..." in at most 20 words for Marlow Logistics Ltd', async () => {
  const text = await summaryOf(engine, ['c:ZZ030004']);
  const sentence = 'The first of 2 listed owners is Cedarpoint Capital S.A., 2 links up, each more than 50 percent.';
  expect(text).toContain(sentence);
  expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(20);
  expect(text).not.toContain('sit above it');
});

describe('the paragraph of the whole graph ("show me everything")', () => {
  it('counts nodes and links by type, the top hubs, the loops and the countries, each equal to a direct Relate count', async () => {
    const companies = n('MATCH (c:Company) RETURN count(c) AS n'), people = n('MATCH (p:Person) RETURN count(p) AS n'), entities = n('MATCH (e:Entity) RETURN count(e) AS n');
    const control = n('MATCH ()-[r:CONTROLS]->() RETURN count(r) AS n'), officers = n('MATCH ()-[r:OFFICER_OF]->() RETURN count(r) AS n');
    const [top] = rl('MATCH (h)-[:CONTROLS]->(c:Company) RETURN h.id AS id, h.name AS name, h.display AS display, count(DISTINCT c) AS n ORDER BY n DESC, id LIMIT 1');
    const [busy] = rl('MATCH (h)-[:OFFICER_OF]->(c:Company) RETURN h.id AS id, h.name AS name, h.display AS display, count(DISTINCT c) AS n ORDER BY n DESC, id LIMIT 1');
    // a loop is read once, from its smallest company id (the page's rule), out of the cycles Relate finds
    const loops = rl('MATCH p = (a:Company)-[:CONTROLS*1..8]->(a) RETURN [x IN nodes(p) | x.id] AS ids')
      .filter((r) => { const ids = (r.ids as string[]).slice(0, -1); return ids[0] === [...ids].sort()[0]; }).length;
    const outside = n("MATCH p = (e:Entity)-[:CONTROLS*1..8]->(c:Company) WHERE e.country_class IN ['cd_ot', 'foreign'] AND ALL(x IN nodes(p) WHERE single(y IN nodes(p) WHERE y = x)) RETURN count(DISTINCT c) AS n");
    expect([companies, people, entities, control, officers, loops, outside]).toEqual([488, 243, 69, 491, 218, 3, 85]);
    const text = (await summaryOf(engine, []))!;
    expect(text).toBe(
      `This data holds ${companies} companies, ${people} people and ${entities} entities; ${control} ownership links and ${officers} officer links join them. `
      + `${top!.display ?? top!.name} holds the most companies directly, ${top!.n}; ${busy!.name ?? busy!.display} is an officer of the most, ${busy!.n}. `
      + `It has ${loops} ownership loops, and ${outside} companies are held from outside the UK. Owners are registered in 20 countries.`,
    );
  });
});

describe('what a question is about', () => {
  const run = async (name: string, args: Record<string, unknown>) => runTool(engine, name, args);
  it('one company the tools were about is the subject; two ends of a path are two; a whole-graph question has none and still gets the graph paragraph', async () => {
    expect(summarySubjects([await run('owners_of', { id: HARROW, max_depth: 8 })])).toEqual([HARROW]);
    expect(summarySubjects([await run('path_between', { a: 'c:ZZ030395', b: 'c:ZZ030397' })])).toEqual(['c:ZZ030395', 'c:ZZ030397']);
    expect(summarySubjects([await run('dataset_stats', {})])).toEqual([]);
    expect(summarySubjects([await run('top_owners', { k: 3 })])).toEqual([]);
  });
  it('no paragraph where nothing was read about the data (no tool, or a failed one, or a name search that shows several)', async () => {
    expect(summarySubjects([])).toBeNull();
    expect(summarySubjects([await run('owners_of', { id: 'c:NOPE', max_depth: 8 })])).toBeNull();
    expect(summarySubjects([await run('find_anyone', { q: 'ltd', k: 3 })])).toBeNull();
  });
});
