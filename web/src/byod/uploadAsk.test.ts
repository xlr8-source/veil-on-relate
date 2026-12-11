// @vitest-environment node
// OWNER-1039: Ask on an uploaded .rl, end to end in node: the real relate-wasm store of samples/second-demo.rl (the invented world the owner uploads), the real tab runtime
// and tab engine, the real keyDoor and hosted door over loadedBackend, a scripted model. The spend is zero. What it proves:
//   1. the file's door says byok (not replay_only) and names the file's store, so a question runs on the file and never on the demo;
//   2. the introduction's example questions and the profile card come from the file's own names;
//   3. read_cypher runs on the file's read-only store, and every write form is refused on the demo's store and on the file's, before Relate sees it, leaving both stores as they were.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import { createHostedBackend } from '../backend/hosted';
import { fakeDoor, ok, text, use } from '../backend/hostedkit';
import { keyDoor } from '../backend/keyDoor';
import type { GraphData } from '../backend/types';
import { createKeyStore } from '../agent/keyStore';
import { RELATE_LINE } from '../agent/strings';
import { runCapped } from '../core/relate/exec';
import { LIMITS } from '../core/relate/protocol';
import { type TabRuntime } from '../core/relate/runner';
import { readTabProjection } from '../graph/tabData';
import { engineFor } from '../relate/engine';
import { createTabEngine } from '../relate/tabEngine';
import { createPageEngine } from '../relate/pageEngine';
import { demoGraph, demoMetaSha, demoStore, realTab } from '../relate/tabEngine.testutil';
import type { Loaded } from './loaded';
import { loadedBackend } from './loaded';
import { openSecondDemo } from './secondDemo.testutil';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const KEY = 'test-fake-key-not-real-1039';
let second: Awaited<ReturnType<typeof openSecondDemo>>;
let graph: GraphData;
let freeRuns: string[];
let tab: TabRuntime;
let file: Loaded;

const COUNT = 'MATCH (n) RETURN count(n) AS n';
const countOf = (db: Parameters<typeof runCapped>[0]): number => Number(runCapped(db, COUNT, {}, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null }).rows[0]!.n);

beforeAll(async () => {
  second = await openSecondDemo();
  const st = second.rt.state();
  if (st.s !== 'ready') throw new Error('the runtime is not ready');
  const { nodes, edges } = await readTabProjection(second.rt, st.store);
  graph = { nodes, edges, layout: {} };
  freeRuns = [];
  // `free` runs the gate's own print on the in-node store with the free caps, as the worker does (the gate and the read-only wall under test are the engine's own)
  tab = { ...second.rt, free: async (statement: string) => {
    freeRuns.push(statement);
    const r = runCapped(second.db, statement, {}, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms: r.elapsedMs, wall_ms: r.elapsedMs, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_built', text: statement, params: {} } as never;
  } };
  file = { name: 'second-demo.rl', descriptor: { manifest_sha256: second.sha, pack: { raw_sha256: second.sha, path: 'second-demo.rl' } } as never, runtime: tab, counts: second.counts, graph };
});

/** The door a visitor with a key has while the file is open: keyDoor over the fixture door, the hosted door built over whatever base it is given, the scripted model. */
function fileDoor(script: Parameters<typeof fakeDoor>[1]) {
  const client = fakeDoor({ ok: true, key: 'own' }, script);
  const keys = createKeyStore();
  keys.save(KEY);
  const door = keyDoor(createFixtureBackend(), {
    keys,
    load: async (b) => createHostedBackend(b, { client, engine: async (t = null) => engineFor(await b.health(), b, await b.graph(), undefined, t), tab: () => tab, autoStartAllowed: false, allowPageTools: false }),
  });
  return { door: loadedBackend(door, file), client };
}

describe('Ask on an uploaded file', () => {
  it('is live on the file: Health says byok and names the file\'s store, not replay_only and not the demo', async () => {
    const { door } = fileDoor([]);
    const h = await door.health();
    expect(h.agent).toBe('byok');
    expect(h.store.sha).toBe(second.sha);
    expect(h.store.sha).not.toBe(demoMetaSha());
  });

  it('"who are you" gets the page\'s own introduction and three questions made of names from the file, none from the demo', async () => {
    const { door } = fileDoor([ok([text('I am the VEIL assistant [en]')], 'end_turn', 100, 's1')]);
    const step = await door.explore({ text: 'Who are you?' });
    expect(step.examples).toHaveLength(3);
    const names = new Set(graph.nodes.map((n) => n.text));
    const demo = new Set(demoGraph().nodes.map((n) => n.text));
    for (const q of step.examples!) {
      const inFile = [...names].some((n) => q.includes(n));
      expect(inFile, q).toBe(true);
      expect([...demo].filter((n) => !names.has(n)).some((n) => q.includes(n)), q).toBe(false);
    }
    expect(step.ui.components[0]).toMatchObject({ kind: 'answer', measure_text: null });
  });

  it('a KYB check on a company of the file is the profile card of the file: the page runs its fixed queries on the uploaded store', async () => {
    const company = graph.nodes.find((n) => n.label === 'Company' && graph.edges.some((e) => e.dst === n.id))!;
    const { door } = fileDoor([ok([use('tu_1', 'company_profile', { id: company.id })], 'tool_use', 300, 's1')]);
    const step = await door.explore({ text: `Run a KYB check on ${company.text}` });
    expect(step.view?.blocks.some((b) => b.k === 'section' && b.title === 'Owners up the chain')).toBe(true);
    expect(step.view?.footer).toBe(RELATE_LINE);
    expect(JSON.stringify(step.view)).not.toMatch(/Brindle|Lark Labs/);
  });

  it('read_cypher runs on the file\'s read-only store and returns its rows, shown as the query that ran', async () => {
    freeRuns.length = 0;
    const q = 'MATCH (c:Company) RETURN c.id AS id LIMIT 3';
    const { door } = fileDoor([ok([use('tu_1', 'read_cypher', { query: q })], 'tool_use', 300, 's1'), ok([text('Those are three companies of the file.')], 'end_turn', 400, 's2')]);
    const step = await door.explore({ text: 'List three company ids from this file with a query' });
    expect(freeRuns).toHaveLength(1);
    expect(freeRuns[0]).toContain('MATCH (c:Company)');
    expect(step.ui.source).toMatchObject({ tools: expect.arrayContaining(['read_cypher']) });
    const ids = new Set(graph.nodes.map((n) => n.id));
    const table = step.ui.components.find((c) => c.kind === 'table');
    expect(table && 'rows' in table ? table.rows.map((r) => (r.cells.id as { id: string }).id) : []).toSatisfy((got: string[]) => got.length === 3 && got.every((id) => ids.has(id)));
  });
});

// The read-only wall, on both stores: a write form is refused by the engine's gate before anything reaches Relate (no cypher card, no time), and the store holds what it held.
const WRITES = [
  'CREATE (n:Company {id: "c:HACK1", name: "Hack Ltd"}) RETURN n',
  'MATCH (c:Company) SET c.name = "renamed" RETURN c',
  'MATCH (c:Company) DETACH DELETE c RETURN 1',
  'MATCH (c:Company) DELETE c',
  'MERGE (n:Company {id: "c:HACK2"}) RETURN n',
  'MATCH (c:Company) REMOVE c.name RETURN c',
  'LOAD CSV FROM "file:///etc/passwd" AS row RETURN row',
  'CALL db.schema.nodeTypeProperties()',
  'CALL db.clearAll()',
  'MATCH (c:Company) CALL { CREATE (:Hack) } RETURN c',
  'MATCH (c:Company) RETURN c.id AS id; MATCH (d:Company) DETACH DELETE d',
  'UNWIND [1] AS x CREATE (:Hack {n: x}) RETURN x',
  'DROP INDEX idx',
  'CREATE INDEX hack FOR (n:Company) ON (n.name)',
];

describe.each([
  ['the demo\'s store', async () => {
    const real = await realTab({ mode: 'ro_cached' });
    const { db } = await demoStore();
    const posted: string[] = [];
    const t: TabRuntime = { ...real.rt, free: async (s: string) => { posted.push(s); throw new Error('a write form reached Relate'); } };
    return { engine: createTabEngine(t, demoGraph(), { sha: demoMetaSha(), page: createPageEngine(demoGraph()) }), posted, db };
  }],
  ['the uploaded file\'s store', async () => {
    const posted: string[] = [];
    const t: TabRuntime = { ...second.rt, free: async (s: string) => { posted.push(s); throw new Error('a write form reached Relate'); } };
    return { engine: createTabEngine(t, graph, { sha: second.sha, page: createPageEngine(graph) }), posted, db: second.db };
  }],
] as const)('read_cypher on %s refuses every write', (_name, make) => {
  it.each(WRITES)('%s', async (statement) => {
    const { engine, posted, db } = await make();
    const before = countOf(db);
    const r = await engine.cypher!(statement);
    expect(posted, 'the write form reached Relate').toEqual([]);
    expect(r.ms).toBeNull();
    const parts = r.ui.components;
    expect(parts.some((c) => c.kind === 'cypher_block')).toBe(false);
    expect(parts.some((c) => c.kind === 'table')).toBe(false);
    expect(parts[0]).toMatchObject({ kind: 'notice', level: 'refused' });
    expect(countOf(db)).toBe(before);
  });
});

describe('read_cypher on an upload the browser can only hold in memory', () => {
  it('is off, said in words, and nothing runs: even a plain read is refused (no read-only wall there)', async () => {
    const posted: string[] = [];
    const real = await realTab({ manifest_sha256: second.sha, mode: 'rw_memory' }, second.db);
    const t: TabRuntime = { ...real.rt, free: async (s: string) => { posted.push(s); throw new Error('reached Relate'); } };
    const engine = createTabEngine(t, graph, { sha: second.sha, page: createPageEngine(graph) });
    const r = await engine.cypher!('MATCH (c:Company) RETURN c.id AS id LIMIT 3');
    expect(posted).toEqual([]);
    expect(r.ui.components[0]).toMatchObject({ kind: 'notice', code: 'read_only_unavailable' });
  });
});
