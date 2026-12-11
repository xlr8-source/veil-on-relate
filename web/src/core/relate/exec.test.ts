// exec.ts on the real engine (relate-wasm in node): one statement through execute() only, byte and row caps, error mapping, and the fixed text allowlist.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QUERIES } from '../../analytics';
import { PEOPLE_TEXTS } from '../../insights/people/texts';
import { COMPANY_GRAPH_QUERIES, INSIGHT_QUERIES } from '../../insights/queries';
import { TEMPLATES, renderCypher } from '../../relate/templates';
import { HELPER_TEXTS, INSIGHT_TEXTS, capRows, execOne, fixedTexts, runCapped, splitStatements, type DbLike } from './exec';
import { buildStore, packLines, readPack } from './loader';
import { REPO, loadTexts, memoryDb } from './nodeEngine.testutil';
import { LIMITS, parseDescriptor, type PackLine } from './protocol';
import { RelateTabError } from './runner';

// A People text is planted next to the real ones (the People registry is empty at S0 and grows with its lane), so the pins below are proven with a People key present.
vi.mock('../../insights/people/texts', async (orig) => {
  const real = await orig<typeof import('../../insights/people/texts')>();
  return { ...real, PEOPLE_TEXTS: { ...real.PEOPLE_TEXTS, people_planted: 'MATCH (p:Person) RETURN count(p) AS people' }, PEOPLE_PARAMS: { ...real.PEOPLE_PARAMS, people_planted: {} } };
});

/** A db that records every property the code reads from it and refuses everything but execute(). */
function strictDb(inner: DbLike): { db: DbLike; touched: string[] } {
  const touched: string[] = [];
  const db = new Proxy({} as DbLike, {
    get(_t, prop) {
      touched.push(String(prop));
      if (prop === 'execute') return (t: string, p: string | null) => inner.execute(t, p);
      throw new Error(`only execute() may be called, saw ${String(prop)}`);
    },
  });
  return { db, touched };
}
/** The People section registers its own texts last in HELPER_TEXTS (insights/people/texts.ts, empty until that lane lands), so every pin of the older texts leaves them out. */
const PEOPLE_COUNT = Object.keys(PEOPLE_TEXTS).length;
/** The ONE typed count: the fixed texts of the tab before Insights v2 and People (the templates, the shipped queries and the twenty-one older helpers, including company_control and browse_companies, and the 16 statements of the company report). The Insights and People texts add what their registries hold. */
const TEXTS_BEFORE_INSIGHTS = 67; // OWNER-1024: 66 + browse_companies
const INSIGHT_COUNT = INSIGHT_QUERIES.length + COMPANY_GRAPH_QUERIES.length;
const fake = (out: string | (() => string)): DbLike => ({ execute: () => (typeof out === 'function' ? out() : out) });
const thrown = (f: () => unknown): RelateTabError => {
  try { f(); } catch (e) { return e as RelateTabError; }
  throw new Error('did not throw');
};

describe('execOne', () => {
  it('calls execute() and nothing else, with params as one JSON string', () => {
    const real = memoryDb();
    const { db, touched } = strictDb(real);
    const r = execOne(db, 'RETURN $a AS a, 1 AS one', { a: 'x' }, 1 << 20);
    expect(r.env.rows).toEqual([{ a: 'x', one: 1 }]);
    expect(r.env.columns).toEqual(['a', 'one']);
    expect(r.bytes).toBeGreaterThan(10);
    expect(touched).toEqual(['execute']);
    real.free();
  });
  it('passes null params as null', () => {
    const seen: unknown[] = [];
    execOne({ execute: (_t, p) => { seen.push(p); return '{"columns":[],"rows":[],"error":null,"stats":{}}'; } }, 'RETURN 1', null, 1000);
    expect(seen).toEqual([null]);
  });
  it('an engine error becomes engine_error with a message of at most 300 characters', () => {
    const real = memoryDb();
    const e = thrown(() => execOne(real, 'RETUR 1', null, 1 << 20));
    expect(e).toBeInstanceOf(RelateTabError);
    expect([e.code, e.refusal]).toEqual(['engine_error', null]);
    expect(e.message.length).toBeGreaterThan(0);
    const long = thrown(() => execOne(fake(JSON.stringify({ columns: [], rows: [], error: 'x'.repeat(900) })), 'RETURN 1', null, 1 << 20));
    expect(long.message.length).toBeLessThanOrEqual(300);
    real.free();
  });
  it('an envelope over the byte cap is too_large, by length and by exact UTF-8 size', () => {
    const big = JSON.stringify({ columns: ['s'], rows: [{ s: 'a'.repeat(5000) }], error: null, stats: {} });
    const e = thrown(() => execOne(fake(big), 'RETURN 1', null, 1000));
    expect([e.code, e.refusal]).toEqual(['too_large', 'too_large']);
    // 400 three-byte characters: 400 code units but about 1200 bytes
    const multi = JSON.stringify({ columns: ['s'], rows: [{ s: '€'.repeat(400) }], error: null, stats: {} });
    expect(multi.length).toBeLessThan(500);
    expect(thrown(() => execOne(fake(multi), 'RETURN 1', null, 500)).code).toBe('too_large');
    expect(execOne(fake(multi), 'RETURN 1', null, 5000).env.rows.length).toBe(1);
  });
  it('the cap holds on a real wide result: collect() over a loaded graph', () => {
    const real = memoryDb();
    const load = JSON.stringify({ rows: Array.from({ length: 400 }, (_, i) => ({ id: `n${i}`, pad: 'p'.repeat(100) })) });
    execOne(real, 'UNWIND $rows AS r CREATE (:T {id: r.id, pad: r.pad})', JSON.parse(load), 1 << 20);
    expect(thrown(() => execOne(real, 'MATCH (n:T) RETURN collect(n.pad) AS all', null, 20_000)).code).toBe('too_large');
    expect(execOne(real, 'MATCH (n:T) RETURN count(n) AS k', null, 20_000).env.rows).toEqual([{ k: 400 }]);
    real.free();
  });
  it('output that is not an envelope is engine_error', () => {
    expect(thrown(() => execOne(fake('not json'), 'RETURN 1', null, 1000)).code).toBe('engine_error');
    expect(thrown(() => execOne(fake('{"rows":[]}'), 'RETURN 1', null, 1000)).code).toBe('engine_error');
    expect(thrown(() => execOne(fake('[]'), 'RETURN 1', null, 1000)).code).toBe('engine_error');
  });
  it('a missing elapsed_ms is 0, a present one is kept as the engine measured it', () => {
    expect(execOne(fake('{"columns":[],"rows":[],"error":null}'), 'RETURN 1', null, 1000).env.elapsed_ms).toBe(0);
    expect(execOne(fake('{"columns":[],"rows":[],"error":null,"elapsed_ms":1.25}'), 'RETURN 1', null, 1000).env.elapsed_ms).toBe(1.25);
  });
  it('maps what execute() throws: a trap is trap, memory is out_of_memory, anything else is engine_error', () => {
    expect(thrown(() => execOne(fake(() => { throw new WebAssembly.RuntimeError('unreachable'); }), 'RETURN 1', null, 1000)).code).toBe('trap');
    expect(thrown(() => execOne(fake(() => { throw new Error('memory access out of bounds'); }), 'RETURN 1', null, 1000)).code).toBe('trap');
    expect(thrown(() => execOne(fake(() => { throw new RangeError('WebAssembly.Memory(): could not allocate memory'); }), 'RETURN 1', null, 1000)).code).toBe('out_of_memory');
    expect(thrown(() => execOne(fake(() => { throw new Error('boom'); }), 'RETURN 1', null, 1000)).code).toBe('engine_error');
  });
  it('params that JSON cannot carry are bad_params, and execute is not called', () => {
    let calls = 0;
    const db = { execute: () => { calls++; return '{"columns":[],"rows":[],"error":null}'; } };
    for (const p of [{ a: NaN }, { a: Infinity }, { a: undefined }, { a: () => 1 }, { a: 1n }] as unknown as Record<string, never>[]) {
      expect(thrown(() => execOne(db, 'RETURN 1', p, 1000)).code).toBe('bad_params');
    }
    expect(calls).toBe(0);
  });
});

describe('row cap (200) and runCapped', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));
  it('keeps at most N rows and says so', () => {
    expect(capRows(rows(200), 200)).toEqual({ rows: rows(200), truncated: false });
    const c = capRows(rows(201), 200);
    expect(c.truncated).toBe(true);
    expect(c.rows.length).toBe(200);
    expect(c.rows[199]).toEqual({ i: 199 });
  });
  it('runCapped on the real engine: 201 rows come back as 200 with truncated true; 200 are not truncated', () => {
    const real = memoryDb();
    const r = runCapped(real, 'UNWIND range(1, 201) AS i RETURN i', null, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    expect([r.rows.length, r.truncated, r.columns]).toEqual([200, true, ['i']]);
    const r2 = runCapped(real, 'UNWIND range(1, 200) AS i RETURN i', null, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    expect([r2.rows.length, r2.truncated]).toEqual([200, false]);
    expect(r2.elapsedMs).toBeGreaterThanOrEqual(0);
    real.free();
  });
  it('without a row cap every row is kept', () => {
    const real = memoryDb();
    expect(runCapped(real, 'UNWIND range(1, 500) AS i RETURN i', null, { maxBytes: 1 << 20, maxRows: null }).rows.length).toBe(500);
    real.free();
  });
  it('the limits are the contract numbers', () => {
    expect([LIMITS.freeMaxRows, LIMITS.freeMaxBytes]).toEqual([200, 1048576]);
  });
});

describe('splitStatements', () => {
  it('splits on semicolons outside quotes and drops empties and a trailing semicolon', () => {
    expect(splitStatements('RETURN 1 AS a;\nRETURN 2 AS b;')).toEqual(['RETURN 1 AS a', 'RETURN 2 AS b']);
    expect(splitStatements("RETURN ';' AS s; RETURN 2 AS b")).toEqual(["RETURN ';' AS s", 'RETURN 2 AS b']);
    expect(splitStatements('RETURN 1')).toEqual(['RETURN 1']);
    expect(splitStatements(' ; ;')).toEqual([]);
  });
});

describe('fixedTexts: the only Cypher a fixed message may carry', () => {
  const allowed = fixedTexts();
  it('has every template at every allowed layer count', () => {
    for (const t of TEMPLATES.items) {
      const ints = t.fields.filter((f) => f.type === 'int');
      const values = ints.length ? Array.from({ length: ints[0]!.max! - ints[0]!.min! + 1 }, (_, i) => ints[0]!.min! + i) : [null];
      for (const v of values) {
        const given = Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'company' ? 'c:ZZ000501' : v!]));
        const { text } = renderCypher(t, given);
        expect(allowed.has(text), `${t.id} ${v}`).toBe(true);
      }
    }
  });
  it('has every statement of every shipped query', () => {
    for (const q of Object.values(QUERIES)) {
      for (const s of splitStatements(q.text.replace(/\$\$\w+\$\$/g, '8'))) expect(allowed.has(s), `${q.id}: ${s.slice(0, 40)}`).toBe(true);
    }
  });
  it('has the helpers, and nothing that writes or reaches outside', () => {
    for (const t of Object.values(HELPER_TEXTS)) expect(allowed.has(t)).toBe(true);
    for (const t of allowed) {
      expect(t, t.slice(0, 50)).not.toMatch(/\b(CREATE|MERGE|INSERT|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL|FOREACH|EXPLAIN|PROFILE|SHOW|USE)\b/i);
      expect(t).not.toContain(';');
      expect(t).not.toContain('$$');
    }
  });
  it('holds exactly the pinned base texts plus every Insights and People text, and owners and path appear only at depths 1 to 8 (never 0, 9 or 12)', () => {
    expect(allowed.size).toBe(TEXTS_BEFORE_INSIGHTS + INSIGHT_COUNT + PEOPLE_COUNT);
    for (const id of ['owners', 'path'] as const) {
      expect(QUERIES[id].text).toContain('$$max_depth$$');
      for (const n of [0, 9, 12]) {
        for (const s of splitStatements(QUERIES[id].text.replaceAll('$$max_depth$$', String(n)))) expect(allowed.has(s), `${id} at ${n}`).toBe(false);
      }
    }
  });
  it('refuses foreign text, a template with a changed byte, an unrendered token and a padded text', () => {
    const owners = renderCypher(TEMPLATES.items[0]!, { company: 'c:ZZ000501', n: 3 }).text;
    expect(allowed.has(owners)).toBe(true);
    for (const t of ['MATCH (n) DETACH DELETE n', 'CREATE (:Z)', `${owners} `, `${owners}\n`, owners.replace('MATCH', 'MATCH  '), owners.replace('3', '9'), 'RETURN 1']) {
      expect(allowed.has(t), t.slice(0, 30)).toBe(false);
    }
  });
});

// R1 W3: the four helpers the graph and the search use (RELATE-DESIGN sec 1.2). Each runs on a store built from the REAL demo tab pack
// (web/public/data/demo, the same file the browser fetches), returns exactly its columns, and gives the rows a plain walk of the same pack
// lines gives (never the engine under test). MAYBE_SAME is left out of the graph helpers because the page graph has no such links.
describe('the W3 helpers on the demo pack (real engine)', () => {
  let lines: PackLine[] = [];
  let db: DbLike;
  const run = (text: string, params: Record<string, unknown> | null) => execOne(db, text, params as never, LIMITS.fixedMaxBytes).env;
  const sorted = (a: string[]): string[] => [...a].sort();
  beforeAll(async () => {
    const dir = join(REPO, 'web', 'public', 'data', 'demo');
    const desc = parseDescriptor(JSON.parse(readFileSync(join(dir, 'tab-store.json'), 'utf-8')));
    lines = [...packLines(await readPack(new Uint8Array(readFileSync(join(dir, desc.pack.path))), desc))];
    const real = memoryDb();
    db = real;
    buildStore((t, p) => execOne(real, t, p, LIMITS.fixedMaxBytes).env, lines, loadTexts(), () => {});
  }, 120_000);
  const rels = () => lines.filter(([l]) => l === 'CONTROLS' || l === 'OFFICER_OF' || l === 'MAYBE_SAME').map(([t, r]) => ({ t, id: r.id as string, src: r.src as string, dst: r.dst as string }));
  const companies = () => lines.filter(([l]) => l === 'Company').map(([, r]) => r);

  it('HELPER_TEXTS holds exactly these helper ids, the two Explore projections and the Insights v2 reads included, the People ids left out (each registry pins its own)', () => {
    expect(Object.keys(HELPER_TEXTS).filter((k) => !Object.hasOwn(PEOPLE_TEXTS, k)).sort()).toEqual([
      'all_links', 'all_nodes', 'board_right', 'browse_companies', 'company_control', 'company_profile', 'counts_nodes', 'counts_rels', 'deepest_chain', 'entity_countries', 'find_anyone', 'find_company', 'graph_links', 'graph_nodes', 'group_edges', 'holder_total',
      'insight_address', 'insight_bands', 'insight_chains', 'insight_companies', 'insight_company_down', 'insight_company_up', 'insight_gaps', 'insight_groups', 'insight_holdings',
      'insight_jurisdictions', 'insight_loops', 'insight_matches', 'insight_officers', 'insight_offshore', 'insight_status', 'insight_years',
      'nbr_hop', 'nbr_typed_in', 'nbr_typed_out', 'officer_counts', 'officer_total', 'top_holders',
    ]);
  });
  it('INSIGHT_TEXTS is every Insights and every People helper text, the set the worker refuses on a writable memory store (a People text is planted at the top of this file)', () => {
    const gated = new Set<string>([...INSIGHT_QUERIES, ...COMPANY_GRAPH_QUERIES, ...Object.keys(PEOPLE_TEXTS)]);
    expect(gated.has('people_planted')).toBe(true);
    expect(INSIGHT_TEXTS.size).toBe(gated.size);
    for (const [id, text] of Object.entries(HELPER_TEXTS)) expect(INSIGHT_TEXTS.has(text), id).toBe(gated.has(id));
  });
  it('nbr_hop: one hop both ways from up to 300 ids, MAYBE_SAME left out, columns a and b', () => {
    const cs = companies();
    const pick = (n: number, stride: number) => cs.filter((_, i) => i % stride === 0).slice(0, n).map((c) => c.id as string);
    const ents = lines.filter(([l]) => l === 'Entity').slice(0, 5).map(([, r]) => r.id as string);
    const maybe = rels().find((r) => r.t === 'MAYBE_SAME')!;
    for (const ids of [pick(1, 1), [...pick(40, 7), ...ents, maybe.src], pick(300, 13), []]) {
      const s = new Set(ids);
      const ref: string[] = [];
      for (const r of rels()) {
        if (r.t === 'MAYBE_SAME') continue;
        if (s.has(r.src)) ref.push(`${r.src}|${r.dst}`);
        if (s.has(r.dst)) ref.push(`${r.dst}|${r.src}`);
      }
      const env = run(HELPER_TEXTS.nbr_hop, { ids });
      expect(env.columns).toEqual(['a', 'b']);
      expect(sorted(env.rows.map((r) => `${r.a}|${r.b}`)), `${ids.length} ids`).toEqual(sorted(ref));
    }
    expect(run(HELPER_TEXTS.nbr_hop, { ids: [maybe.src] }).rows.some((r) => r.b === maybe.dst)).toBe(false);
  });
  it('all_links: every CONTROLS and OFFICER_OF link with its ends, columns id, a, b (491 + 225)', () => {
    const env = run(HELPER_TEXTS.all_links, null);
    expect(env.columns).toEqual(['id', 'a', 'b']);
    const ref = rels().filter((r) => r.t !== 'MAYBE_SAME').map((r) => `${r.id}|${r.src}|${r.dst}`);
    expect(ref.length).toBe(709);  // OWNER-998B: the 800-node cut (was 716)
    expect(sorted(env.rows.map((r) => `${r.id}|${r.a}|${r.b}`))).toEqual(sorted(ref));
  });
  it('all_nodes: every node id but Meta, column id (800)', () => {
    const env = run(HELPER_TEXTS.all_nodes, null);
    expect(env.columns).toEqual(['id']);
    const ref = lines.filter(([l]) => l === 'Company' || l === 'Entity' || l === 'Person').map(([, r]) => r.id as string);
    expect(ref.length).toBe(800);
    expect(sorted(env.rows.map((r) => r.id as string))).toEqual(sorted(ref));
  });
  it('browse_companies (OWNER-1024): one row per company with its status, SIC codes, incorporation date, country of origin and distinct direct controllers, columns in that order', () => {
    const env = run(HELPER_TEXTS.browse_companies, null);
    expect(env.columns).toEqual(['id', 'status', 'sic', 'incorporated', 'origin', 'owners']);
    const holders = new Map<string, Set<string>>();
    for (const r of rels()) if (r.t === 'CONTROLS') holders.set(r.dst, (holders.get(r.dst) ?? new Set()).add(r.src));
    const ref = companies().map((c) => ({ id: c.id, status: c.status, sic: c.sic, incorporated: c.incorporated, origin: c.origin, owners: holders.get(c.id as string)?.size ?? 0 }));
    expect(ref.length).toBe(488);
    expect(ref.some((c) => c.owners === 0) && ref.some((c) => c.owners === 2)).toBe(true); // a company nothing controls is a row too, with 0
    expect(env.rows).toEqual([...ref].sort((a, b) => ((a.id as string) < (b.id as string) ? -1 : 1)));
  });
  it('find_company: lower-cased name or number contains the needle, companies only, column id', () => {
    const cs = companies();
    expect(cs.every((c) => typeof c.name === 'string' && typeof c.number === 'string')).toBe(true);
    const c17 = cs[17]!;
    for (const q of ['ltd', 'holdings', String(c17.number).toLowerCase(), String(c17.number).slice(2, 5).toLowerCase(), String(c17.name).toLowerCase().slice(0, 6), 'zzzzqq']) {
      const env = run(HELPER_TEXTS.find_company, { q });
      expect(env.columns).toEqual(['id']);
      const ref = cs.filter((c) => String(c.name).toLowerCase().includes(q) || String(c.number).toLowerCase().includes(q)).map((c) => c.id as string);
      expect(sorted(env.rows.map((r) => r.id as string)), q).toEqual(sorted(ref));
    }
    const ent = lines.find(([l]) => l === 'Entity')![1];
    expect(run(HELPER_TEXTS.find_company, { q: String(ent.name).toLowerCase() }).rows.map((r) => r.id)).not.toContain(ent.id);
  });
  it('every fixed text runs on the demo store with no error and leaves every write counter at 0 (the engine counts any write form)', () => {
    const ids = companies().slice(0, 20).map((c) => c.id as string);
    const links = rels().filter((r) => r.t === 'CONTROLS').slice(0, 20).map((r) => r.id);
    const step1 = splitStatements(QUERIES.similar_names.text)[0]!;
    const v = (run(step1, { id: ids[3]! }).rows[0] as { v: { values: number[] } }).v.values;
    const value: Record<string, unknown> = { ids, links, q: 'ltd', id: ids[3], company: ids[3], person: 'p:W0001', entity: 'e:W0602', a: ids[3], b: ids[4], v, limit: 200, path_cap: 200000 };
    const names = (t: string): string[] => [...new Set([...t.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]!))];
    let n = 0;
    for (const t of fixedTexts()) {
      const params = Object.fromEntries(names(t).map((k) => [k, value[k]]));
      const env = JSON.parse(db.execute(t, JSON.stringify(params))) as { error: unknown; stats?: Record<string, unknown> };
      expect(env.error, t.slice(0, 50)).toBeNull();
      expect(Object.entries(env.stats ?? {}).filter(([, k]) => typeof k === 'number' && k !== 0), t.slice(0, 50)).toEqual([]);
      n++;
    }
    expect(n).toBe(fixedTexts().size);
  }, 120_000);   // the Insights texts run on the real engine too, the heaviest ones in the hundreds of ms
  it('a foreign text is still not a fixed text: MAYBE_SAME kept, another needle form, a write', () => {
    const allowed = fixedTexts();
    for (const t of [
      HELPER_TEXTS.nbr_hop.replace(" AND type(r) <> 'MAYBE_SAME'", ''), HELPER_TEXTS.find_company.replace('toLower(c.name)', 'c.name'),
      HELPER_TEXTS.all_nodes.replace('NOT n:Meta', 'true'), `${HELPER_TEXTS.all_links} LIMIT 5`, 'MATCH (n) DETACH DELETE n',
      // AI-BRAIN B1: near misses of the ten new texts, among them deepest_chain written from the far end (42.6 s on the demo, B0-3), which no door may run
      HELPER_TEXTS.find_anyone.replace('NOT n:Meta AND ', ''), HELPER_TEXTS.find_anyone.replace('coalesce(n.name, n.display)', 'n.name'),
      HELPER_TEXTS.nbr_typed_in.replace(" AND type(r) <> 'MAYBE_SAME'", ''), HELPER_TEXTS.nbr_typed_out.replace('a.id IN $ids', 'b.id IN $ids'),
      HELPER_TEXTS.deepest_chain.replace('(c)<-[:CONTROLS*1..8]-(h)', '(h)-[:CONTROLS*1..8]->(c)'), HELPER_TEXTS.top_holders.replace('LIMIT 100', 'LIMIT 1000000'),
      HELPER_TEXTS.board_right.replace("'appoints_directors'", "'x'"), `${HELPER_TEXTS.officer_total} LIMIT 5`,
    ]) expect(allowed.has(t), t.slice(0, 40)).toBe(false);
  });
});
