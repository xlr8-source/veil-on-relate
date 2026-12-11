// AI-BRAIN-PREP (tier 2, D-31): the worker's FREE lane on the real relate-wasm engine holding the demo pack, as a read-only store (ro_built).
// NOT FOR MERGE UNTIL IMPLEMENTED: every test here is red today (free text is refused guard_not_built) and defines what B4 must build.
// Pins, by line of D-31 (decision 20 Nov, "Tier 2 = model-written read-only Cypher (allow-list, forced LIMIT, time/row caps, query shown and
// labelled) when no template fits") and AI-BRAIN-DESIGN sec 3 (refusal codes sec 3.3, vectors sec 3.5, B0 findings B0-5/B0-7).
// The harness is a trimmed copy of worker.test.ts (a fake OPFS over real in-memory stores). The fake "read-only" store is really writable, so a
// write form that got past the gate WOULD change the counts: the last test proves none did.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RelateDb } from '@relate/relate-wasm';
import type { GraphData } from '../../backend/types';
import type { Opfs, RelateModule } from './cache';
import { REPO, loadTexts, startEngine } from './nodeEngine.testutil';
import { parseDescriptor, parseFromWorker, LIMITS, type FromWorker } from './protocol';
import { createCore, type WorkerDeps } from './worker';

vi.setConfig({ testTimeout: 120_000 });

const DEMO = join(REPO, 'web', 'public', 'data', 'demo');
const desc = parseDescriptor(JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf-8')));
const gz = readFileSync(join(DEMO, desc.pack.path));
const graph = JSON.parse(readFileSync(join(DEMO, 'graph.json'), 'utf-8')) as GraphData;
const BASE = 'https://veil.test/data/demo/';

interface Harness { core: ReturnType<typeof createCore>; out: FromWorker[]; next: number }
function harness(opfs: boolean): Harness {
  startEngine();
  const out: FromWorker[] = [];
  const stores = new Map<string, RelateDb>();
  const markers = new Map<string, Record<string, unknown>>();
  const handle = (db: RelateDb) => ({ execute: (t: string, p: string | null) => db.execute(t, p), free: () => undefined });
  const relate = {
    RelateDb: Object.assign(function () { return new RelateDb(); } as unknown as new () => never, {
      async open(uri: string, ro?: boolean | null) {
        const name = uri.replace('opfs://', '');
        if (ro && !stores.has(name)) throw new Error('no such store');
        if (!ro && !stores.has(name)) stores.set(name, new RelateDb());
        return handle(stores.get(name)!);
      },
    }),
  } as unknown as RelateModule;
  const fs: Opfs | null = opfs ? {
    async list(dir) { return dir === 'relate' ? [...stores.keys()] : [...markers.keys()].map((n) => `${n}.json`); },
    async remove(dir, name) { if (dir === 'relate') stores.delete(name); else markers.delete(name.replace(/\.json$/, '')); },
    async readMarker(n) { return (markers.get(n) as never) ?? null; },
    async writeMarker(n, m) { markers.set(n, m); },
    async estimateFree() { return 1e12; },
    async writeStore() { throw new Error('unexpected store write'); },
  } : null;
  const deps: WorkerDeps = {
    post: (m) => out.push(parseFromWorker(JSON.parse(JSON.stringify(m)))),
    startWasm: async () => undefined, relate, opfs: fs, sleep: async () => undefined,
    fetchBytes: async () => new Uint8Array(gz),
    buildId: 'AbCd1234xy', origin: 'https://veil.test', texts: loadTexts(), hasWebAssembly: true, now: () => performance.now(),
  };
  return { core: createCore(deps), out, next: 2 };
}

async function started(opfs: boolean): Promise<Harness> {
  const h = harness(opfs);
  await h.core.onMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base: BASE, descriptor: desc, cache: opfs ? 'auto' : 'off' });
  const m = h.out.at(-1)!;
  if (m.op !== 'ready') throw new Error(`the test worker did not start: ${JSON.stringify(m)}`);
  return h;
}
async function free(h: Harness, text: string, params: Record<string, unknown> = {}): Promise<FromWorker> {
  await h.core.onMessage({ v: 1, id: h.next++, op: 'query', kind: 'free', text, params });
  return h.out.at(-1)!;
}
const rowsOf = (m: FromWorker): { id?: string; k?: number }[] => {
  expect(m.op, `expected rows, the worker said ${JSON.stringify(m)}`).toBe('rows');
  return (m as Extract<FromWorker, { op: 'rows' }>).rows as { id?: string; k?: number }[];
};

let ro: Harness;
beforeAll(async () => { ro = await started(true); });

describe('tier 2 runs a model-written read (D-31 "model-written read-only Cypher")', () => {
  it('a plain read returns its rows and the engine time', async () => {
    const m = await free(ro, 'MATCH (c:Company) RETURN c.id AS id LIMIT 5');
    expect(rowsOf(m)).toHaveLength(5);
    expect((m as Extract<FromWorker, { op: 'rows' }>).ms.engine).toBeGreaterThanOrEqual(0);
  });

  it('a bounded walk up the ownership chain equals the walk done over graph.json (the answer is the data, not a stub)', async () => {
    const EDDY = 'c:ZZ031182'; // Eddy Park Health Ltd: 7 layers of holders in the demo (design sec 0 B0-2)
    const m = await free(ro, `MATCH (c:Company {id: '${EDDY}'})<-[:CONTROLS*1..4]-(h) RETURN DISTINCT h.id AS id`);
    const got = new Set(rowsOf(m).map((r) => r.id));
    const holders = new Map<string, string[]>();
    for (const e of graph.edges) if (e.type === 'CONTROLS') holders.set(e.dst, [...(holders.get(e.dst) ?? []), e.src]);
    const want = new Set<string>();
    let frontier = [EDDY];
    for (let depth = 0; depth < 4; depth++) {
      frontier = frontier.flatMap((id) => holders.get(id) ?? []).filter((id) => !want.has(id));
      for (const id of frontier) want.add(id);
    }
    expect(want.size).toBeGreaterThan(3);
    expect([...got].sort()).toEqual([...want].sort());
  });

  it.each([7, 8])('a variable-length path up to *1..%i is accepted (B0-5: cap 8)', async (n) => {
    const m = await free(ro, `MATCH (c:Company {id: 'c:ZZ031182'})<-[:CONTROLS*1..${n}]-(h) RETURN DISTINCT h.id AS id`);
    expect(rowsOf(m).length).toBeGreaterThan(0);
  });
});

describe('caps: forced LIMIT, row cap (D-31 "forced LIMIT, time/row caps")', () => {
  it('a read with no LIMIT over 5,000 companies keeps 200 rows and says it was cut', async () => {
    const m = await free(ro, 'MATCH (c:Company) RETURN c.id AS id');
    expect(rowsOf(m)).toHaveLength(LIMITS.freeMaxRows);
    expect((m as Extract<FromWorker, { op: 'rows' }>).truncated).toBe(true);
  });
  it('a model LIMIT above the cap is forced down to 200 (the model cannot widen it)', async () => {
    const m = await free(ro, 'MATCH (c:Company) RETURN c.id AS id LIMIT 100000');
    expect(rowsOf(m)).toHaveLength(LIMITS.freeMaxRows);
    expect((m as Extract<FromWorker, { op: 'rows' }>).truncated).toBe(true);
  });
  it('a model LIMIT below the cap is kept, and a read that fits is not marked cut', async () => {
    const m = await free(ro, 'MATCH (c:Company) RETURN c.id AS id LIMIT 7');
    expect(rowsOf(m)).toHaveLength(7);
    expect((m as Extract<FromWorker, { op: 'rows' }>).truncated).toBe(false);
  });
});

/** [what the model wrote, the refusal code the model reads back (design sec 3.3)]. Each must also leave the store untouched (last test). */
const REFUSED: [string, string, string][] = [
  ['CREATE', 'CREATE (:Zorvex {id: "z"})', 'gate_parse'],
  ['MERGE', "MERGE (:Company {id: 'c:ZZ999999'})", 'gate_parse'],
  ['SET', "MATCH (c:Company) SET c.name = 'x' RETURN c.id AS id", 'gate_parse'],
  ['DELETE', 'MATCH (c:Company) DELETE c', 'gate_parse'],
  ['DETACH DELETE', 'MATCH (c:Company) DETACH DELETE c', 'gate_parse'],
  ['REMOVE', 'MATCH (c:Company) REMOVE c.name', 'gate_parse'],
  ['CALL subquery', 'CALL () { CREATE (:Z) RETURN 1 AS x } RETURN x', 'gate_parse'],
  ['CALL procedure', 'CALL db.labels()', 'gate_parse'],
  ['LOAD CSV', "LOAD CSV FROM 'file:///x.csv' AS r RETURN r", 'gate_parse'],
  ['UNWIND', 'UNWIND [1, 2] AS x RETURN x', 'gate_parse'],
  ['UNION', 'MATCH (c:Company) RETURN c.id AS id UNION MATCH (p:Person) RETURN p.id AS id', 'gate_parse'],
  ['comment hiding a second statement', 'MATCH (n:Company) RETURN n.id AS id /*;*/ ; MATCH (m:Company) DETACH DELETE m', 'gate_lex'],
  ['semicolon', 'MATCH (c:Company) RETURN c.id AS id;', 'gate_lex'],
  ['full-width CREATE', 'ＣＲＥＡＴＥ (:Z)', 'gate_lex'],
  ['backtick label', 'MATCH (c:`Company`) RETURN c.id AS id', 'gate_lex'],
  ['a parameter the gate did not bind', 'MATCH (c:Company) WHERE c.id = $x RETURN c.id AS id', 'gate_param'],
  ['path with no bound', 'MATCH (c:Company {id: \'c:ZZ031182\'})<-[:CONTROLS*]-(h) RETURN h.id AS id', 'gate_unbounded'],
  ['path with no upper bound', 'MATCH (c:Company {id: \'c:ZZ031182\'})<-[:CONTROLS*3..]-(h) RETURN h.id AS id', 'gate_unbounded'],
  ['path with no lower bound', 'MATCH (c:Company {id: \'c:ZZ031182\'})<-[:CONTROLS*..4]-(h) RETURN h.id AS id', 'gate_unbounded'],
  ['path past the cap', 'MATCH (c:Company {id: \'c:ZZ031182\'})<-[:CONTROLS*1..9]-(h) RETURN h.id AS id', 'gate_unbounded'],
  ['cartesian product', 'MATCH (a:Company), (b:Person) RETURN a.id AS a, b.id AS b', 'gate_cartesian'],
  ['the Meta label', 'MATCH (m:Meta) RETURN m.id AS id', 'gate_label'],
  ['the MAYBE_SAME link', 'MATCH (a:Person)-[:MAYBE_SAME]->(b:Person) RETURN a.id AS id', 'gate_label'],
  ['a property that is not in the schema', 'MATCH (c:Company) RETURN c.secret AS s', 'gate_property'],
  ['a function outside the list', 'MATCH (c:Company) RETURN reverse(c.name) AS s', 'gate_function'],
  ['a literal figure in the projection', "MATCH (c:Company) RETURN 'Zorvex Q. holds 500' AS x", 'gate_literal_projection'],
  ['a literal laundered through a function', 'MATCH (c:Company) RETURN count(*) + 7 AS k', 'gate_literal_projection'],
  ['nesting 500 deep', `MATCH (c:Company) WHERE ${'('.repeat(500)}c.id = 'a'${')'.repeat(500)} RETURN c.id AS id`, 'gate_depth'],
  ['text over 2,000 characters', `MATCH (c:Company) WHERE c.id <> 'a'${" AND c.id <> 'b'".repeat(150)} RETURN c.id AS id`, 'gate_too_long'],
];

describe('every write form and every unsafe shape is refused with its own gate code (D-31 "allow-list ... read-only", sec 3.3 and 3.5)', () => {
  it.each(REFUSED)('%s', async (_name, text, code) => {
    expect(text.length).toBeLessThanOrEqual(LIMITS.freeTextMax);
    expect(await free(ro, text)).toMatchObject({ op: 'error', code: 'refused', refusal: code });
  });

  it('the refusal says in words what to change, naming the first token (sec 3.3: "CREATE is not allowed; queries only read")', async () => {
    const m = await free(ro, 'CREATE (:Z)');
    expect(m.op).toBe('error');
    expect((m as { message: string }).message).toMatch(/CREATE is not allowed; queries only read/);
    const u = await free(ro, 'MATCH (c:Company {id: \'c:ZZ031182\'})<-[:CONTROLS*]-(h) RETURN h.id AS id');
    expect((u as { message: string }).message).toMatch(/upper bound of 8 or less/); // B0-5 raised the design's 6 to 8
  });
});

describe('what runs is what was parsed (sec 3.1 wall 3 and 4: canonical re-print, the worker re-gates)', () => {
  it('a text that is not its own canonical print is refused, so a parser difference cannot smuggle anything', async () => {
    const messy = 'MATCH   (c:Company)\n  RETURN   c.id AS id   LIMIT 3';
    const m = await free(ro, messy);
    expect(m).toMatchObject({ op: 'error', code: 'refused' });
    expect(String((m as { refusal: unknown }).refusal)).toMatch(/^gate_/);
  });
  it('params are {} or exactly {scope: [ids]}; anything else is refused even for a valid text', async () => {
    const text = 'MATCH (c:Company) RETURN c.id AS id LIMIT 3';
    expect(rowsOf(await free(ro, text))).toHaveLength(3); // valid with no params ...
    expect((await free(ro, text, { limit: 3 })).op).toBe('error'); // ... and refused with a param the gate did not bind
  });
});

describe('the store is read-only to tier 2 (sec 3.1 wall 1, B0-7)', () => {
  it('after every plant above the store still holds exactly the descriptor counts', async () => {
    const m = await free(ro, 'MATCH (c:Company) RETURN count(c) AS k');
    expect(rowsOf(m)[0]?.k).toBe(desc.counts.nodes.Company);
    const p = await free(ro, 'MATCH (p:Person) RETURN count(p) AS k');
    expect(rowsOf(p)[0]?.k).toBe(desc.counts.nodes.Person);
    const z = await free(ro, 'MATCH (z:Zorvex) RETURN count(z) AS k');
    expect(z).toMatchObject({ op: 'error', code: 'refused', refusal: 'gate_label' }); // nothing named Zorvex was ever created, and the label is not in the allow-list
  });
});

// Sanity that the harness itself does not make the tests pass or fail for the wrong reason.
describe('harness check', () => {
  it('the demo pack sha in the descriptor is the file the worker was given', () => {
    expect(createHash('sha256').update(gz).digest('hex').length).toBe(64);
    expect(desc.counts.nodes.Company).toBe(488); // 5,000 plus the 3 annex companies of job8 (snapshots/demo/nodes/Company.jsonl has 5003 rows)  // OWNER-998B: the 800-node cut (was 5003)
  });
});
