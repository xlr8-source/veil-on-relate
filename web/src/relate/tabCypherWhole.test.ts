// AI-BRAIN lane A part 2, L2 (security ruling): the model never receives a whole node, relationship or path with its property map.
// Relate returns such values as maps (a Company node carries status, address, accounts and the 128-number `tri` vector). The gate accepts every projection
// form that can yield one (LANE-14B-A1B "Whole-value projection forms"), so the rows layer reduces every node, relationship and path value, and any list
// of them at any depth, to ids. Real demo pack, real engine, the tab engine's own cypher(); what the model reads is renderForModel of runTool.
import { describe, expect, it, vi } from 'vitest';
import { renderForModel } from '../agent/render';
import { runTool } from '../agent/tools';
import type { Table } from '../contracts/ui';
import { gate } from '../core/relate/cypherGate';
import { runCapped } from '../core/relate/exec';
import { LIMITS } from '../core/relate/protocol';
import type { RunResult, TabRuntime } from '../core/relate/runner';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, demoStore, realTab } from './tabEngine.testutil';

vi.setConfig({ testTimeout: 120_000 });

const EDDY = 'c:ZZ031182';
async function engine() {
  const real = await realTab({ mode: 'ro_cached' });
  const { db } = await demoStore();
  // what the worker does: run the gate's own print, with the forced LIMIT
  const free: TabRuntime['free'] = async (statement) => {
    const g = gate(statement);
    if (!g.ok) throw new Error(g.message);
    const r = runCapped(db, g.run, {}, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms: r.elapsedMs, wall_ms: r.elapsedMs, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: statement, params: {} } satisfies RunResult;
  };
  const graph = demoGraph();
  return createTabEngine({ ...real.rt, free }, graph, { sha: demoMetaSha(), page: createPageEngine(graph) });
}

// an id, or a list of ids (nested lists in brackets): the only shapes a whole value may come back as
const ID = '[cepro]:[A-Za-z0-9]{1,32}';
const IDS = new RegExp(`^(\\[?${ID}\\]?)(, \\[?${ID}\\]?)*$`);
/** Every cell of the table, as the page shows it: a node chip's id, or the cell's own text. */
const cellsOf = (t: Table): { key: string; v: string }[] =>
  t.rows.flatMap((r) => Object.entries(r.cells).map(([key, c]) => ({ key, v: typeof c === 'object' && 'id' in c ? c.id : String(typeof c === 'object' ? c.text : c) })));
// every key a whole node or relationship map carries in the demo pack (A1B probe), the engine's own wrapper keys, and the vector
const LEAKS = ['"properties"', '"labels"', '"kind":"node"', '"kind":"relationship"', 'start_node', 'end_node', '"status"', '"address_shared"', '"accounts"', '"officers_status"',
  '"incorporated"', '"statements"', '"exempt"', '"strength"', '"held_via"', '"bands"', '"category"', '"tri"', 'FLOAT32', '"values"', '"dim"',
  // and the values those keys hold in the pack
  'united-kingdom', 'private-limited-company', 'audited-abridged', 'no-accounts-filed', 'shares_50_75', 'overseas_entity'];

// One row per accepted whole-value form (A1B list). Each must come back as ids only.
const FORMS: [name: string, query: string][] = [
  ['bare node variable', 'MATCH (c:Company) RETURN c LIMIT 3'],
  ['bare relationship variable', 'MATCH (c:Company)<-[r:CONTROLS]-(h) RETURN r LIMIT 3'],
  ['bare path variable', `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..3]-(h) RETURN p LIMIT 3`],
  ['a node carried through WITH under an alias', 'MATCH (c:Company) WITH c AS x RETURN x LIMIT 3'],
  ['RETURN DISTINCT of a node variable', 'MATCH (c:Company)<-[:CONTROLS]-(h) RETURN DISTINCT h LIMIT 3'],
  ['nodes(p)', `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..3]-(h) RETURN nodes(p) AS ns LIMIT 3`],
  ['relationships(p)', `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..3]-(h) RETURN relationships(p) AS rs LIMIT 3`],
  ['startNode(r) and endNode(r)', 'MATCH (c:Company)<-[r:CONTROLS]-(h) RETURN startNode(r) AS s, endNode(r) AS e LIMIT 3'],
  ['collect(h)', 'MATCH (c:Company {id: \'' + EDDY + '\'})<-[:CONTROLS]-(h) RETURN collect(h) AS hs'],
  ['collect(DISTINCT h)', 'MATCH (c:Company {id: \'' + EDDY + '\'})<-[:CONTROLS]-(h) RETURN collect(DISTINCT h) AS hs'],
  ['collect(p)', `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..2]-(h) RETURN collect(p) AS ps`],
  ['a list of lists: collect(nodes(p))', `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..2]-(h) RETURN collect(nodes(p)) AS x`],
  ['min(c) and max(c)', 'MATCH (c:Company) RETURN min(c) AS lo, max(c) AS hi'],
  ['coalesce(h, c)', 'MATCH (c:Company)<-[:CONTROLS]-(h) RETURN coalesce(h, c) AS x LIMIT 3'],
];

describe('a whole node, relationship or path never reaches the model with its property map (L2)', () => {
  it.each(FORMS)('%s comes back as ids only', async (_name, query) => {
    const e = await engine();
    const run = await runTool(e, 'read_cypher', { query });
    expect(run.error, `the query must run: ${JSON.stringify(run.error)}`).toBeNull();
    expect(run.ok).toBe(true);
    const table = (run.result as { ui: { components: { kind: string }[] } }).ui.components.find((c) => c.kind === 'table') as Table;
    const cells = cellsOf(table);
    expect(cells.length).toBeGreaterThan(0);
    for (const c of cells) expect(c.v, `cell ${c.key}`).toMatch(IDS);
    const seen = renderForModel(run) + JSON.stringify((run.result as { ui: unknown }).ui);
    for (const leak of LEAKS) expect(seen, `"${leak}" must not be read`).not.toContain(leak);
    expect(seen).not.toMatch(/0\.\d{4,}/); // no number of the tri vector
  });

  it('keeps the ids and the link ids a result is about: the walk up Eddy Park\'s chain names its nodes and links', async () => {
    const e = await engine();
    const run = await runTool(e, 'read_cypher', { query: `MATCH p = (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..3]-(h) RETURN p LIMIT 2` });
    const table = (run.result as { ui: { components: { kind: string }[] } }).ui.components.find((c) => c.kind === 'table') as Table;
    const cell = table.rows[0]!.cells.p as string;
    expect(cell).toMatch(IDS);
    expect(cell).toContain(EDDY);
    expect(cell).toMatch(/r:\d+/); // the link ids of the walk
    expect(run.named?.nodes.map((n) => n[0])).toContain(EDDY); // the page graph names what the walk lights
  });

  it('a property the gate allows still comes back as its own value: only whole values are reduced', async () => {
    const e = await engine();
    const run = await runTool(e, 'read_cypher', { query: `MATCH (c:Company {id: '${EDDY}'}) RETURN c.name AS name, c.number AS number, labels(c) AS l` });
    const table = (run.result as { ui: { components: { kind: string }[] } }).ui.components.find((c) => c.kind === 'table') as Table;
    expect(table.rows[0]!.cells).toMatchObject({ name: 'Eddy Park Health Ltd', number: 'ZZ031182' });
  });
});

describe('what the model reads of a read_cypher answer', () => {
  it('a read cut at 200 rows tells the model so in words, so it never reads the 200 as the whole answer', async () => {
    const e = await engine();
    const run = await runTool(e, 'read_cypher', { query: 'MATCH (c:Company) RETURN c.id AS id' });
    expect(run.ok).toBe(true);
    expect(renderForModel(run)).toContain('Relate found more than 200 rows; this answer uses the first 200.');
  });
  it('a read that is not cut does not carry the sentence', async () => {
    const e = await engine();
    const run = await runTool(e, 'read_cypher', { query: 'MATCH (c:Company) RETURN c.id AS id LIMIT 3' });
    expect(renderForModel(run)).not.toContain('more than 200 rows');
  });
});
