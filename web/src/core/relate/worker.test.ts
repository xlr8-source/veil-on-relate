// worker.ts: the whole worker core on the real engine in node (memory path, and a fake OPFS over real in-memory stores), the messages, the
// refusals, the failure codes, and the built worker file (one wasm, no script runner or reset call).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../../../vite.config';
import { QUERIES } from '../../analytics';
import { TEMPLATES, renderCypher } from '../../relate/templates';
import type { Opfs, RelateModule } from './cache';
import { HELPER_TEXTS, execOne, splitStatements } from './exec';
import { buildStore, packLines } from './loader';
import { LOAD_TEXTS, createCore, wasmStartError, type WorkerDeps } from './worker';
import { REPO, loadTexts, projectSnapshot, startEngine } from './nodeEngine.testutil';
import { RelateDb } from '@relate/relate-wasm';
import { LIMITS, cacheKey, parseDescriptor, parseFromWorker, type FromWorker, type TabStoreDescriptor } from './protocol';
import { RelateTabError } from './runner';
import descriptorJson from '../../../../contracts/examples/tab_store/descriptor.json';

const tiny = projectSnapshot('tiny');
const desc: TabStoreDescriptor = parseDescriptor(descriptorJson);
const ORIGIN = 'https://veil.test';
const BASE = `${ORIGIN}/data/demo/`;
const BUILD = 'AbCd1234xy';
const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

/** A descriptor for a given pack text (dataset demo, counts of the tiny snapshot). */
function descFor(raw: string, counts = desc.counts): TabStoreDescriptor {
  const s = sha(raw);
  return parseDescriptor({ ...descriptorJson, pack: { path: `store-${s.slice(0, 12)}.jsonl.gz`, raw_sha256: s, raw_bytes: Buffer.byteLength(raw), gz_bytes: 100 }, counts });
}

interface Harness { core: ReturnType<typeof createCore>; handles: { freed: boolean }[]; out: FromWorker[]; fetched: string[]; created: string[]; opened: string[]; sleeps: number[]; stores: Map<string, unknown> }
interface World { stores: Map<string, { db: RelateDb }>; markers: Map<string, Record<string, unknown>>; markerGate?: Promise<void>; lockOpenStores?: Set<string>; writes: [string, string[]][] }
const newWorld = (): World => ({ stores: new Map(), markers: new Map(), writes: [] });
function harness(over: Omit<Partial<WorkerDeps>, 'opfs'> & { pack?: string; opfs?: boolean } = {}, world: World = newWorld()): Harness {
  startEngine();
  const out: FromWorker[] = [];
  const fetched: string[] = [];
  const created: string[] = [];
  const opened: string[] = [];
  const sleeps: number[] = [];
  const { stores, markers } = world;
  const handles: { freed: boolean }[] = [];
  const handle = (db: RelateDb, name: string) => {
    const st = { freed: false };
    handles.push(st);
    world.lockOpenStores?.add(name);
    return {
      execute: (t: string, p: string | null) => db.execute(t, p),
      free: () => { st.freed = true; world.lockOpenStores?.delete(name); },
    };
  };
  const relate = {
    RelateDb: Object.assign(function () { created.push('memory'); return new RelateDb(); } as unknown as new () => never, {
      async open(uri: string, ro?: boolean | null) {
        const name = uri.replace('opfs://', '');
        opened.push(`${name} ${ro ? 'ro' : 'rw'}`);
        if (world.lockOpenStores?.has(name)) throw new Error(`storage locked: ${uri}`);
        if (ro && !stores.has(name)) throw new Error('no such store');
        if (!ro && !stores.has(name)) stores.set(name, { db: new RelateDb() });
        return handle(stores.get(name)!.db, name);
      },
    }),
  } as unknown as RelateModule;
  const opfs: Opfs | null = over.opfs === false ? null : {
    async list(dir) { return dir === 'relate' ? [...stores.keys()] : [...markers.keys()].map((n) => `${n}.json`); },
    async remove(dir, name) { if (dir === 'relate') stores.delete(name); else markers.delete(name.replace(/\.json$/, '')); },
    async readMarker(n) { return (markers.get(n) as never) ?? null; },
    async writeMarker(n, m) { await world.markerGate; markers.set(n, m); },
    async estimateFree() { return 1e12; },
    // The browser writes the bundle's files as OPFS slots and the engine opens them; here the same store is made by loading the tiny pack.
    async writeStore(name, files) {
      world.writes.push([name, [...files.keys()].sort()]);
      const db = new RelateDb();
      buildStore((t, p) => execOne(db, t, p, LIMITS.fixedMaxBytes).env, [...packLines(tiny.raw)], loadTexts(), () => undefined);
      stores.set(name, { db });
    },
  };
  const { pack: _pack, opfs: _opfs, ...rest } = over;
  void _pack; void _opfs;
  const deps: WorkerDeps = {
    post: (m) => out.push(parseFromWorker(JSON.parse(JSON.stringify(m)))),
    startWasm: async () => undefined,
    relate, opfs, sleep: async (ms) => { sleeps.push(ms); },
    fetchBytes: async (url) => { fetched.push(url); return new Uint8Array(gzipSync(Buffer.from(over.pack ?? tiny.raw))); },
    buildId: BUILD, origin: ORIGIN, texts: loadTexts(), hasWebAssembly: true, now: () => performance.now(),
    ...rest,
  };
  return { core: createCore(deps), handles, out, fetched, created, opened, sleeps, stores };
}
const init = (h: Harness, d: TabStoreDescriptor = desc, cache: 'auto' | 'off' = 'auto', id = 1) =>
  h.core.onMessage({ v: 1, id, op: 'init', dataset: 'demo', base: BASE, descriptor: d, cache });
const query = (h: Harness, text: string, params: Record<string, unknown> = {}, kind: 'fixed' | 'free' = 'fixed', id = 2) =>
  h.core.onMessage({ v: 1, id, op: 'query', kind, text, params });
const last = (h: Harness): FromWorker => h.out.at(-1)!;
const ids = (h: Harness) => h.out.filter((m) => m.op !== 'progress');

describe('init', () => {
  it('memory path (cache off): progress, then ready with the counts, mode rw_memory and the timings', async () => {
    const h = harness();
    await init(h, desc, 'off');
    const m = last(h);
    expect(m.op).toBe('ready');
    if (m.op !== 'ready') return;
    expect(m.store).toMatchObject({ dataset: 'demo', mode: 'rw_memory', key: null, relate: '1.0.1', counts: desc.counts, manifest_sha256: desc.manifest_sha256 });
    expect(m.ms.fetch).not.toBeNull();
    expect(m.ms.build).not.toBeNull();
    expect(m.ms.total).toBeGreaterThanOrEqual(m.ms.wasm);
    const phases = [...new Set(h.out.filter((x) => x.op === 'progress').map((x) => (x as { phase: string }).phase))];
    expect(phases).toEqual(['wasm', 'fetch', 'verify', 'index', 'nodes', 'rels']);
    expect(h.fetched).toEqual([`${BASE}${desc.pack.path}`]);
    expect(h.opened).toEqual([]);
  });
  // INSIGHTS-STORE (28 Nov): the dev server (no hash in the worker name) used to hold the store in memory, and the Insights and People reads
  // are refused on a memory store (read_only_unavailable), so the page said "Relate is not running" on every dev serve. A dev worker now builds
  // into OPFS and reopens read-only like a built site, but it never trusts a store left by an earlier start: the source may have changed.
  it('a dev build (no hash in the worker name) builds into OPFS and reopens read-only, and the Insights reads run on it', async () => {
    const h = harness({ buildId: 'dev' });
    await init(h);
    expect((last(h) as { store: { mode: string } }).store.mode).toBe('ro_built');
    const key = cacheKey('demo', desc.pack.raw_sha256, 'dev', 'a');
    expect(h.opened).toEqual([`${key} ro`, `${key} rw`, `${key} ro`]);
    await query(h, HELPER_TEXTS.insight_status);
    expect(last(h)).toMatchObject({ op: 'rows' });
  });
  it('a dev build never reuses a store from an earlier start: the second start builds again', async () => {
    const world = newWorld();
    await init(harness({ buildId: 'dev' }, world));
    const again = harness({ buildId: 'dev' }, world);
    await init(again);
    expect((last(again) as { store: { mode: string } }).store.mode).toBe('ro_built');
    expect(again.fetched.length).toBe(1);
    const key = cacheKey('demo', desc.pack.raw_sha256, 'dev', 'a');
    expect(again.opened).toEqual([`${key} ro`, `${key} rw`, `${key} ro`]);
  });
  it('a second dev tab builds in slot b while the first tab holds slot a', async () => {
    const world = { ...newWorld(), lockOpenStores: new Set<string>() };
    const first = harness({ buildId: 'dev' }, world);
    await init(first);
    const a = cacheKey('demo', desc.pack.raw_sha256, 'dev', 'a');
    const b = cacheKey('demo', desc.pack.raw_sha256, 'dev', 'b');
    expect(last(first)).toMatchObject({ op: 'ready', store: { key: a, mode: 'ro_built' } });
    const store = world.stores.get(a);
    const marker = world.markers.get(a);

    const second = harness({ buildId: 'dev' }, world);
    await init(second);
    expect(last(second)).toMatchObject({ op: 'ready', store: { key: b, mode: 'ro_built' } });
    expect(world.stores.get(a)).toBe(store);
    expect(world.markers.get(a)).toBe(marker);
    expect(second.opened).toEqual([`${a} ro`, `${b} ro`, `${b} rw`, `${b} ro`]);
  });
  it('a dev build with cache off, or with no OPFS in the context, is still memory', async () => {
    const off = harness({ buildId: 'dev' });
    await init(off, desc, 'off');
    expect((last(off) as { store: { mode: string } }).store.mode).toBe('rw_memory');
    expect(off.opened).toEqual([]);
    const none = harness({ buildId: 'dev', opfs: false });
    await init(none);
    expect((last(none) as { store: { mode: string } }).store.mode).toBe('rw_memory');
  });
  it('no OPFS in this context: memory', async () => {
    const h = harness({ opfs: false });
    await init(h);
    expect((last(h) as { store: { mode: string } }).store.mode).toBe('rw_memory');
  });
  it('first start builds into the store and reopens read-only (ro_built), the second start is a marker hit with no fetch (ro_cached)', async () => {
    const world = newWorld();
    const h = harness({}, world);
    await init(h);
    const first = last(h);
    expect(first.op).toBe('ready');
    expect((first as { store: { mode: string; key: string } }).store.mode).toBe('ro_built');
    expect(h.opened).toEqual([`${cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a')} rw`, `${cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a')} ro`]);
    expect(h.fetched.length).toBe(1);
    const again = harness({}, world);
    await init(again);
    expect((last(again) as { store: { mode: string } }).store.mode).toBe('ro_cached');
    expect(again.fetched).toEqual([]);
    expect(again.opened).toEqual([`${cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a')} ro`]);
    expect((last(again) as { ms: { fetch: number | null; build: number | null } }).ms).toMatchObject({ fetch: null, build: null });
  });
  it('a worker of a new build (another hash in its file name) deletes the old build store and makes its own', async () => {
    const world = newWorld();
    await init(harness({}, world));
    const oldKey = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
    expect(world.stores.has(oldKey)).toBe(true);
    const next = harness({ buildId: 'ZzZz9999ab' }, world);
    await init(next);
    expect((last(next) as { store: { mode: string } }).store.mode).toBe('ro_built');
    expect(world.stores.has(oldKey)).toBe(false);
    expect(world.markers.has(oldKey)).toBe(false);
    expect([...world.stores.keys()]).toEqual([cacheKey('demo', desc.pack.raw_sha256, 'ZzZz9999ab', 'a')]);
  });
  it('a fixed query on the store answers with rows and the engine time', async () => {
    const h = harness();
    await init(h);
    await query(h, QUERIES.company_facts.text, { id: 'c:ZZ000102' });
    const m = last(h);
    expect(m.op).toBe('rows');
    if (m.op !== 'rows') return;
    expect(m.rows).toEqual([{ status: 'active', category: 'private-limited-company', incorporated: '2012-03-12', sic: ['64209'], statements: [], address_shared: '1', origin: 'united-kingdom' }]);
    expect(m.truncated).toBe(false);
    expect(m.ms.engine).toBeGreaterThan(0);
    expect(m.ms.wall).toBeGreaterThanOrEqual(0);
  });
  it('every shipped fixed text is accepted: all five templates, a two-step query statement by statement, the helpers', async () => {
    const h = harness();
    await init(h, desc, 'off');
    let n = 2;
    const texts: [string, Record<string, unknown>][] = [];
    for (const t of TEMPLATES.items) {
      const v = Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'company' ? 'c:ZZ000102' : 3]));
      if (t.id === 'path') v.b = 'c:ZZ000103';
      const r = renderCypher(t, v);
      texts.push([r.text, r.params as Record<string, unknown>]);
    }
    texts.push([HELPER_TEXTS.counts_nodes, {}], [HELPER_TEXTS.counts_rels, {}], [HELPER_TEXTS.group_edges, { ids: ['c:ZZ000102'] }]);
    for (const [t, p] of texts) {
      await query(h, t, p, 'fixed', ++n);
      expect(last(h).op, t.slice(0, 40)).toBe('rows');
    }
    const [s1, s2] = splitStatements(QUERIES.similar_names.text);
    await query(h, s1!, { id: 'c:ZZ000102' }, 'fixed', ++n);
    const v = ((last(h) as unknown as { rows: { v: { values: number[] } }[] }).rows[0]!.v).values;
    expect(v.length).toBe(128);
    await query(h, s2!, { id: 'c:ZZ000102', v }, 'fixed', ++n);
    expect(last(h).op).toBe('rows');
  });
});

// 17c: a file the visitor picked arrives as a blob URL in pack.path. The worker keeps its own checks (origin, size, sha, every line) and never evicts the demo's store.
const UUID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const visitorRaw = tiny.raw.replace(/"snapshot_name":"[^"]*"/, '"snapshot_name":"visitor-file"');
const blobDesc = (raw: string, origin = ORIGIN): TabStoreDescriptor => {
  const d = descFor(raw);
  return parseDescriptor({ ...d, pack: { ...d.pack, path: `blob:${origin}/${UUID}#${d.pack.path}` } });
};
describe('a visitor pack (blob URL)', () => {
  it('the visitor raw text differs from the demo one', () => {
    expect(visitorRaw).not.toBe(tiny.raw);
  });
  it('a blob URL of the worker own origin is fetched as it is, whatever the base says', async () => {
    const d = blobDesc(visitorRaw);
    const h = harness({ pack: visitorRaw });
    await init(h, d, 'off');
    expect(last(h).op).toBe('ready');
    expect(h.fetched).toEqual([d.pack.path]);
  });
  it('a blob URL of another origin is fetch_failed: nothing is fetched and nothing is opened', async () => {
    const h = harness({ pack: visitorRaw });
    await init(h, blobDesc(visitorRaw, 'https://evil.test'));
    expect(last(h)).toMatchObject({ op: 'error', code: 'fetch_failed', message: expect.stringMatching(/same site/) });
    expect(h.fetched).toEqual([]);
    expect(h.opened.length + h.created.length).toBe(0);
  });
  it('the worker checks the bytes of a blob pack itself: a pack that does not match its sha is bad_pack, with the OPFS untouched', async () => {
    const h = harness({ pack: tiny.raw });
    await init(h, blobDesc(visitorRaw));
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack' });
    expect(h.opened.length + h.created.length).toBe(0);
  });
  it('loading a visitor pack leaves the demo store and its marker in place; the demo own next start drops the visitor store (its gc)', async () => {
    const world = newWorld();
    await init(harness({}, world));
    const demoKey = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
    const d = blobDesc(visitorRaw);
    const visitorKey = cacheKey('demo', d.pack.raw_sha256, BUILD, 'a', true);
    expect(visitorKey).not.toBe(demoKey);
    const visitor = harness({ pack: visitorRaw }, world);
    await init(visitor, d);
    expect((last(visitor) as { store: { mode: string; key: string } }).store).toMatchObject({ mode: 'ro_built', key: visitorKey });
    expect([...world.stores.keys()].sort()).toEqual([demoKey, visitorKey].sort());
    expect([...world.markers.keys()].sort()).toEqual([demoKey, visitorKey].sort());
    const back = harness({}, world);
    await init(back);
    expect((last(back) as { store: { mode: string; key: string } }).store).toMatchObject({ mode: 'ro_cached', key: demoKey });
    expect(back.fetched).toEqual([]);
    expect([...world.stores.keys()]).toEqual([demoKey]);
    expect([...world.markers.keys()]).toEqual([demoKey]);
  });
});

// R3-FIX-1203 (Codex P2): the same bytes picked as a file must not land in the demo's OPFS namespace (dataset, sha prefix, build and slot made one key).
describe('an upload of the demo own bytes (same sha as the shipped pack)', () => {
  it('builds its own store under its own key: it never opens, reuses or rewrites the demo store, and the demo store and its marker stay', async () => {
    const world = newWorld();
    await init(harness({}, world));
    const demoKey = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
    const demoStore = world.stores.get(demoKey);
    const demoMarker = world.markers.get(demoKey);
    const d = blobDesc(tiny.raw);
    expect(d.pack.raw_sha256).toBe(desc.pack.raw_sha256);
    const up = harness({}, world);
    await init(up, d);
    const m = last(up) as { store: { mode: string; key: string } };
    expect(m.store.mode).toBe('ro_built');
    expect(m.store.key).toBe(cacheKey('demo', d.pack.raw_sha256, BUILD, 'a', true));
    expect(m.store.key).not.toBe(demoKey);
    expect(up.opened.every((o) => !o.startsWith(`${demoKey} `))).toBe(true);
    expect(world.stores.get(demoKey)).toBe(demoStore);
    expect(world.markers.get(demoKey)).toBe(demoMarker);
  });
  it('the demo next start does not reuse the upload store either, and collects it', async () => {
    const world = newWorld();
    const d = blobDesc(tiny.raw);
    await init(harness({}, world), d);
    const demoKey = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
    const back = harness({}, world);
    await init(back);
    expect((last(back) as { store: { mode: string; key: string } }).store).toMatchObject({ mode: 'ro_built', key: demoKey });
    expect([...world.stores.keys()]).toEqual([demoKey]);
    expect([...world.markers.keys()]).toEqual([demoKey]);
  });
});

describe('a message carrying text the worker does not hold', () => {
  const evil = [
    'MATCH (n) DETACH DELETE n', 'CREATE (:Z {id: "x"})', 'MATCH (n:Company) SET n.name = "x" RETURN n', 'RETURN 1',
    "CALL db.labels()", 'LOAD CSV FROM "http://x.invalid" AS r RETURN r', 'CREATE INDEX z FOR (n:Z) ON (n.id)',
  ];
  it('is refused in both store modes, runs nothing, and the counts stay as built', async () => {
    for (const cache of ['auto', 'off'] as const) {
      const h = harness();
      await init(h, desc, cache);
      for (const t of evil) {
        await query(h, t, {}, 'fixed', 9);
        const m = last(h);
        expect(m, t).toMatchObject({ op: 'error', code: 'refused', refusal: 'not_fixed' });
      }
      await query(h, `${renderCypher(TEMPLATES.items[0]!, { company: 'c:A', n: 3 }).text} `, {}, 'fixed', 10);
      expect(last(h)).toMatchObject({ op: 'error', refusal: 'not_fixed' });
      await query(h, HELPER_TEXTS.counts_nodes, {}, 'fixed', 11);
      const rows = (last(h) as unknown as { rows: { l: string[]; k: number }[] }).rows;
      expect(rows.find((r) => r.l.includes('Company'))!.k).toBe(34);
    }
  });
});

describe('free Cypher runs only through the gate, on a read-only store (AI-BRAIN B4)', () => {
  it('is refused read_only_unavailable on a memory store; on a read-only one a gated read runs and a write is refused gate_parse', async () => {
    const mem = harness();
    await init(mem, desc, 'off');
    await query(mem, 'MATCH (n:Company) RETURN n', {}, 'free');
    expect(last(mem)).toMatchObject({ op: 'error', code: 'refused', refusal: 'read_only_unavailable' });
    const ro = harness();
    await init(ro);
    await query(ro, 'MATCH (n:Company) RETURN n', {}, 'free');
    expect(last(ro)).toMatchObject({ op: 'rows' });
    await query(ro, 'CREATE (:Z)', {}, 'free');
    expect(last(ro)).toMatchObject({ op: 'error', code: 'refused', refusal: 'gate_parse' });
  });
});

describe('failures', () => {
  it('a bad line in the pack is bad_pack, and nothing was built or opened', async () => {
    const lines = tiny.raw.split('\n');
    lines[10] = '["Nope",{}]';
    const bad = lines.join('\n');
    const h = harness({ pack: bad });
    await init(h, descFor(bad));
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack' });
    expect(h.created).toEqual([]);
    expect(h.opened).toEqual([]);
    expect(h.stores.size).toBe(0);
    await query(h, QUERIES.counts.text.split(';')[0]!);
    expect(last(h)).toMatchObject({ op: 'error', code: 'closed' });
  });
  it('a pack whose bytes do not match the descriptor sha is bad_pack, with the OPFS untouched', async () => {
    const h = harness({ pack: `${tiny.raw}\n` });
    await init(h);
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack' });
    expect(h.opened).toEqual([]);
  });
  it('a valid pack that holds other counts than its descriptor says is bad_pack', async () => {
    const h = harness();
    await init(h, descFor(tiny.raw, { nodes: { Company: 35, Entity: 5, Person: 6 }, rels: desc.counts.rels }));
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack', message: expect.stringMatching(/description/) });
    expect(h.created.length + h.opened.length).toBe(0);
  });
  it('a download that fails is fetch_failed', async () => {
    const h = harness({ fetchBytes: async () => { throw new TypeError('Failed to fetch'); } });
    await init(h);
    expect(last(h)).toMatchObject({ op: 'error', code: 'fetch_failed' });
  });
  it('a base on another origin is fetch_failed: nothing is fetched and nothing is opened', async () => {
    const h = harness();
    await h.core.onMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base: 'https://evil.test/data/demo/', descriptor: desc, cache: 'auto' });
    expect(last(h)).toMatchObject({ op: 'error', code: 'fetch_failed', message: expect.stringMatching(/same site/) });
    expect(h.fetched).toEqual([]);
    expect(h.opened.length + h.created.length).toBe(0);
    const sneaky = harness();
    await sneaky.core.onMessage({ v: 1, id: 1, op: 'init', dataset: 'demo', base: BASE, descriptor: { ...desc, pack: { ...desc.pack, path: 'https://evil.test/x.jsonl.gz' } }, cache: 'auto' });
    expect(last(sneaky)).toMatchObject({ op: 'error', code: 'bad_params' });   // the strict parser already refuses an absolute pack path
    expect(sneaky.fetched).toEqual([]);
  });
  it('a base on the worker own origin is fetched', async () => {
    const h = harness();
    await init(h, desc, 'off');
    expect(last(h).op).toBe('ready');
    expect(h.fetched).toEqual([`${ORIGIN}/data/demo/${desc.pack.path}`]);
  });
  it('no WebAssembly: unsupported, and nothing started or fetched', async () => {
    let started = 0;
    const h = harness({ hasWebAssembly: false, startWasm: async () => { started++; } });
    await init(h);
    expect(last(h)).toMatchObject({ op: 'error', code: 'unsupported' });
    expect([started, h.fetched.length]).toEqual([0, 0]);
  });
  it('the wasm start errors are told apart', () => {
    expect(wasmStartError(new WebAssembly.CompileError("WebAssembly.compile(): Refused to compile because of this document's Content Security Policy")).code).toBe('csp_blocked');
    expect(wasmStartError(new Error("Refused ... 'unsafe-eval' is not an allowed source")).code).toBe('csp_blocked');
    expect(wasmStartError(new TypeError('Failed to fetch')).code).toBe('fetch_failed');
    expect(wasmStartError(new Error('failed to fetch Wasm: 404 Not Found fetching x')).code).toBe('fetch_failed');
    expect(wasmStartError(new WebAssembly.CompileError('bad magic number')).code).toBe('wasm_unavailable');
    expect(wasmStartError(new Error('x'.repeat(900))).message.length).toBeLessThanOrEqual(300);
  });
  it('a failed wasm start is reported with the init id', async () => {
    const h = harness({ startWasm: async () => { throw new WebAssembly.CompileError('Content Security Policy'); } });
    await init(h, desc, 'auto', 7);
    expect(last(h)).toMatchObject({ op: 'error', id: 7, code: 'csp_blocked' });
  });
  it('out of memory while building is out_of_memory', async () => {
    const h = harness({ startWasm: async () => undefined, relate: { RelateDb: function () { throw new RangeError('WebAssembly.Memory(): could not allocate memory'); } } as unknown as RelateModule });
    await init(h, desc, 'off');
    expect(last(h)).toMatchObject({ op: 'error', code: 'out_of_memory' });
  });
  it('a trap in a query is reported as trap, and the worker then refuses every query as trap (the page replaces it)', async () => {
    startEngine();
    const real = new RelateDb();
    const relate = { RelateDb: function () { return { execute: (t: string, p: string | null) => { if (t === QUERIES.company_facts.text) throw new WebAssembly.RuntimeError('unreachable'); return real.execute(t, p); }, free: () => undefined }; } } as unknown as RelateModule;
    const h = harness({ relate });
    await init(h, desc, 'off');
    expect(last(h).op).toBe('ready');
    await query(h, QUERIES.company_facts.text, { id: 'c:ZZ000102' }, 'fixed', 20);
    expect(last(h)).toMatchObject({ op: 'error', id: 20, code: 'trap' });
    await query(h, HELPER_TEXTS.counts_rels, {}, 'fixed', 21);
    expect(last(h)).toMatchObject({ op: 'error', id: 21, code: 'trap' });
  });
  it('an engine error in a query is engine_error and the worker keeps answering', async () => {
    const h = harness();
    await init(h, desc, 'off');
    await query(h, QUERIES.holders.text, {}, 'fixed', 30);   // the text needs $id
    expect(last(h)).toMatchObject({ op: 'error', id: 30, code: 'engine_error' });
    await query(h, HELPER_TEXTS.counts_rels, {}, 'fixed', 31);
    expect(last(h).op).toBe('rows');
  });
  it('bad messages are bad_params with the message id when there is one, and the worker keeps going', async () => {
    const h = harness();
    await h.core.onMessage({ v: 1, id: 5, op: 'nope' });
    expect(last(h)).toMatchObject({ op: 'error', id: 5, code: 'bad_params' });
    await h.core.onMessage('hello');
    expect(last(h)).toMatchObject({ op: 'error', id: 0, code: 'bad_params' });
    await h.core.onMessage({ v: 1, id: 6, op: 'query', kind: 'fixed', text: 'RETURN $a', params: { a: Number.NaN } });
    expect(last(h)).toMatchObject({ op: 'error', id: 6, code: 'bad_params' });
    await init(h, desc, 'off', 7);
    expect(last(h).op).toBe('ready');
  });
  it('a query before init is closed, a second init is busy, a query while starting is busy', async () => {
    const h = harness();
    await query(h, HELPER_TEXTS.counts_nodes);
    expect(last(h)).toMatchObject({ op: 'error', code: 'closed' });
    const slow = harness({ startWasm: () => new Promise((r) => setTimeout(r, 30)) });
    const p = init(slow, desc, 'off', 1);
    await query(slow, HELPER_TEXTS.counts_nodes, {}, 'fixed', 2);
    expect(last(slow)).toMatchObject({ op: 'error', id: 2, code: 'busy' });
    await init(slow, desc, 'off', 3);
    expect(last(slow)).toMatchObject({ op: 'error', id: 3, code: 'busy' });
    await p;
    expect(ids(slow).at(-1)).toMatchObject({ op: 'ready', id: 1 });
  });
  it('close frees the store and says closed; a later query is closed', async () => {
    const h = harness();
    await init(h, desc, 'off');
    await h.core.onMessage({ v: 1, id: 8, op: 'close' });
    expect(last(h)).toEqual({ v: 1, id: 8, op: 'closed' });
    await query(h, HELPER_TEXTS.counts_nodes);
    expect(last(h)).toMatchObject({ op: 'error', code: 'closed' });
  });
});

describe('a close while starting', () => {
  it('during the wasm start: nothing is fetched or opened, and no ready or error follows the closed', async () => {
    const h = harness({ startWasm: () => new Promise((r) => setTimeout(r, 30)) });
    const p = init(h, desc, 'auto', 1);
    await h.core.onMessage({ v: 1, id: 8, op: 'close' });
    await p;
    expect(ids(h)).toEqual([{ v: 1, id: 8, op: 'closed' }]);
    expect(h.fetched).toEqual([]);
    expect(h.opened.length + h.created.length).toBe(0);
  });
  it('during the build (a fetch that never lands): nothing is built, nothing more is posted', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const h = harness({ fetchBytes: async () => { await gate; return new Uint8Array(gzipSync(Buffer.from(tiny.raw))); } });
    const p = init(h, desc, 'auto', 1);
    while (h.out.every((m) => !(m.op === 'progress' && m.phase === 'fetch'))) await new Promise((r) => setTimeout(r, 1));
    await h.core.onMessage({ v: 1, id: 8, op: 'close' });
    release();
    await p;
    expect(ids(h)).toEqual([{ v: 1, id: 8, op: 'closed' }]);
    expect(h.opened.length + h.created.length).toBe(0);
  });
  it('after the store is made: the finished start closes it again (no OPFS lock held), and nothing more is posted', async () => {
    let release!: () => void;
    const world = newWorld();
    world.markerGate = new Promise<void>((r) => { release = r; });
    const h = harness({}, world);
    const p = init(h, desc, 'auto', 1);
    while (h.opened.length === 0) await new Promise((r) => setTimeout(r, 1));
    await h.core.onMessage({ v: 1, id: 8, op: 'close' });
    release();
    await p;
    expect(ids(h)).toEqual([{ v: 1, id: 8, op: 'closed' }]);
    expect(h.opened.some((o) => o.endsWith(' ro'))).toBe(true);
    expect(h.handles.length).toBeGreaterThan(1);
    expect(h.handles.every((x) => x.freed)).toBe(true);
    await query(h, HELPER_TEXTS.counts_nodes);
    expect(last(h)).toMatchObject({ op: 'error', code: 'closed' });
  });
});

describe('the source never reaches for the script runner or reset', () => {
  const dir = join(REPO, 'web', 'src', 'core', 'relate');
  for (const f of ['worker.ts', 'exec.ts', 'loader.ts', 'cache.ts']) {
    it(`${f} has no executeScript and no reset call`, () => {
      const src = readFileSync(join(dir, f), 'utf-8');
      expect(src).not.toMatch(/executeScript/);
      expect(src).not.toMatch(/\.\s*reset\s*\(|\[\s*['"]reset['"]\s*\]/);
    });
  }
  it('the load texts in the worker are the files of cypher/', () => {
    expect(LOAD_TEXTS.schema).toBe(loadTexts().schema);
    expect(LOAD_TEXTS.load).toEqual(loadTexts().load);
    expect(readdirSync(join(REPO, 'cypher', 'load')).length).toBeGreaterThanOrEqual(7);
  });
});

describe('the built worker', () => {
  it('is one chunk with one wasm file, and no call of executeScript or reset anywhere in it', async () => {
    const web = join(REPO, 'web');
    const out = await build({ ...makeConfig('site'), plugins: [], logLevel: 'silent', build: { write: false, rollupOptions: { input: join(web, 'src/core/relate/worker.ts'), output: { format: 'es' } } } });
    const files = (Array.isArray(out) ? out : [out]).flatMap((o) => ('output' in o ? o.output : []));
    const chunks = files.filter((f) => f.type === 'chunk');
    const wasm = files.filter((f) => f.fileName.endsWith('.wasm'));
    expect(chunks.length).toBe(1);
    expect(wasm.length).toBe(1);
    expect(chunks[0]!.fileName).toMatch(/^assets\/worker-[A-Za-z0-9_-]{8}\.js$/);
    const code = (chunks[0] as { code: string }).code;
    expect(code).not.toMatch(/\.\s*executeScript\s*\(/);
    expect(code).not.toMatch(/\.\s*reset\s*\(/);
    expect(code).not.toMatch(/\[\s*['"](executeScript|reset)['"]\s*\]/);
    expect(code).toContain('execute(');
    expect(code).not.toMatch(/localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|sendBeacon|importScripts/);
    // the worker answers on the page's own origin only: its one network door is fetch of the pack URL it is given
    expect([...code.matchAll(/\bfetch\s*\(/g)].length).toBeLessThanOrEqual(2);
  }, 60_000);
});

describe('vite config for the worker', () => {
  it('builds workers as ES modules, keeps the wasm package out of the dev pre-bundle, and lets the dev server read cypher/', () => {
    for (const mode of ['site', 'local-app']) {
      const c = makeConfig(mode);
      expect(c.worker?.format).toBe('es');
      expect(c.optimizeDeps?.exclude).toEqual(['@relate/relate-wasm']);
      expect(c.server?.fs?.allow).toEqual([join(REPO, 'web'), join(REPO, 'contracts'), join(REPO, 'cypher')]);
    }
  });
});

describe('a visitor .rl file (blob URL ending in .rl)', () => {
  const FIX = join(REPO, 'tests', 'fixtures', 'byod');
  const rlBytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIX, name)));
  const rlDesc = (bytes: Uint8Array, origin = ORIGIN): TabStoreDescriptor => {
    const s = sha(bytes);
    return parseDescriptor({
      ...descriptorJson, pack: { path: `blob:${origin}/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d#store-${s.slice(0, 12)}.rl`, raw_sha256: s, raw_bytes: bytes.length, gz_bytes: bytes.length },
      counts: { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } },
    });
  };
  const small = rlBytes('small.rl');
  it('fetches the file, checks it, writes the store, opens it read-only, and reports the counts READ FROM THE STORE (not the descriptor zeros)', async () => {
    const world = newWorld();
    const d = rlDesc(small);
    const h = harness({ fetchBytes: async (u) => { h.fetched.push(u); return small; } }, world);
    await init(h, d);
    const m = last(h);
    expect(m.op).toBe('ready');
    if (m.op !== 'ready') return;
    expect(m.store).toMatchObject({ mode: 'ro_built', key: cacheKey('demo', d.pack.raw_sha256, BUILD, 'a', true), counts: tiny.counts });
    expect(world.writes).toEqual([[cacheKey('demo', d.pack.raw_sha256, BUILD, 'a', true), ['.cypherlite/schema/schema.cypher', 'graph.json', 'manifest.json', 'wal/00000001.log']]]);
    expect(h.fetched).toEqual([d.pack.path]);
    const phases = [...new Set(h.out.filter((x) => x.op === 'progress').map((x) => (x as { phase: string }).phase))];
    expect(phases).toEqual(['wasm', 'fetch', 'verify', 'open', 'check']);
    await query(h, HELPER_TEXTS.counts_nodes);
    expect(last(h).op).toBe('rows');
  });
  it('a Parquet-codec file is bad_pack and nothing is written or opened (the worker keeps the guard itself)', async () => {
    const world = newWorld();
    const parquet = rlBytes('parquet-codec.rl');
    const h = harness({ fetchBytes: async () => parquet }, world);
    await init(h, rlDesc(parquet));
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack' });
    expect(world.writes).toEqual([]);
    expect(h.opened.length + h.created.length).toBe(0);
  });
  it('bytes that do not match the descriptor sha are bad_pack, nothing written', async () => {
    const world = newWorld();
    const h = harness({ fetchBytes: async () => small }, world);
    await init(h, rlDesc(rlBytes('wrong-schema.rl')));
    expect(last(h)).toMatchObject({ op: 'error', code: 'bad_pack' });
    expect(world.writes).toEqual([]);
  });
  it('a blob URL of another origin is fetch_failed, nothing fetched', async () => {
    const h = harness({ fetchBytes: async () => small });
    await init(h, rlDesc(small, 'https://evil.test'));
    expect(last(h)).toMatchObject({ op: 'error', code: 'fetch_failed' });
    expect(h.fetched).toEqual([]);
  });
  it('no OPFS in this context: unsupported, in words, nothing written', async () => {
    const h = harness({ opfs: false, fetchBytes: async () => small });
    await init(h, rlDesc(small));
    expect(last(h)).toMatchObject({ op: 'error', code: 'unsupported' });
  });
  it('is read-only: free Cypher runs only through the gate, and a write is refused', async () => {
    const h = harness({ fetchBytes: async () => small });
    await init(h, rlDesc(small));
    await query(h, 'CREATE (:Company {id: "x"})', {}, 'free');
    expect(last(h)).toMatchObject({ op: 'error', code: 'refused' });
  });
  it('a visitor .rl never collects: the demo store and its marker stay', async () => {
    const world = newWorld();
    await init(harness({}, world));
    const demoKey = cacheKey('demo', desc.pack.raw_sha256, BUILD, 'a');
    const h = harness({ fetchBytes: async () => small }, world);
    await init(h, rlDesc(small));
    expect(world.stores.has(demoKey)).toBe(true);
    expect(world.markers.has(demoKey)).toBe(true);
  });
});
