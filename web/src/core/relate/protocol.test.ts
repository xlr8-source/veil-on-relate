// S2-W0: the tab runtime contract stub. Reads the SAME files the later slices read: contracts/tab_store.schema.json,
// contracts/examples/tab_store/* (descriptor, tiny pack, the bad-*.json negatives) and the tab_runtime section of contracts/ui_text.json.
// No worker, no wasm: this slice only pins names, limits, parsers and the seam shape.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { ContractError, type JsonObject } from '../../contracts/common';
import { PEOPLE_TEXTS } from '../../insights/people/texts';
import { CONTRACTS, assertValid, readJson, validator } from '../../testing/contracts';
import type { QueryId } from '../../analytics/types';
import type { DatasetId } from '../../data/datasets';
import {
  LIMITS, NODE_LABELS, PROTOCOL, RELATE_VERSION, REL_TYPES, TAB_STORE_FORMAT,
  cacheKey, parseDescriptor, parseFromWorker, parseToWorker,
  type ErrorCode, type FromWorker, type Lane, type Phase, type StoreMode, type ToWorker,
} from './protocol';
import type { TemplateArgs } from '../../relate/templates';
import { RelateTabError, type FixedRef, type RelateRunner, type RunResult, type TabRuntime, type TabState } from './runner';
import { BANNED } from './doors.testutil';

const DIR = join(CONTRACTS, 'examples', 'tab_store');
const descriptorJson = readJson(join(DIR, 'descriptor.json')) as Record<string, any>;
const packRaw = readFileSync(join(DIR, 'pack-tiny.jsonl'), 'utf-8');
const packLines = packRaw.split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as unknown[]);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

const check = (def: string) => validator('tab_store.schema.json', def);

const ERROR_CODES: ErrorCode[] = [
  'unsupported', 'wasm_unavailable', 'csp_blocked', 'fetch_failed', 'bad_pack', 'build_failed', 'out_of_memory',
  'engine_error', 'refused', 'timeout', 'trap', 'too_large', 'bad_params', 'busy', 'closed', 'unstable',
];
const PHASES: Phase[] = ['wasm', 'fetch', 'verify', 'nodes', 'rels', 'index', 'open', 'check'];
const MODES: StoreMode[] = ['ro_cached', 'ro_built', 'rw_memory'];
const counts = descriptorJson.counts as { nodes: Record<string, number>; rels: Record<string, number> };
const store = { dataset: 'demo', mode: 'ro_built', key: 'veil-demo-14217c031e110d04-dev-a', relate: RELATE_VERSION, counts, manifest_sha256: descriptorJson.manifest_sha256 } as const;

const TO_WORKER: ToWorker[] = [
  { v: 1, id: 1, op: 'init', dataset: 'demo', base: '/data/demo/', descriptor: descriptorJson as never, cache: 'auto' },
  { v: 1, id: 3, op: 'query', kind: 'fixed', text: 'MATCH (c:Company {id: $id}) RETURN c.name AS name', params: { id: 'c:ZZ000101', n: 2, ok: true, none: null, list: [1, 'a'] } },
  { v: 1, id: 4, op: 'query', kind: 'free', text: 'MATCH (n) RETURN count(n) AS n', params: {} },
  { v: 1, id: 5, op: 'close' },
];
const FROM_WORKER: FromWorker[] = [
  { v: 1, id: 1, op: 'ready', store: { ...store }, ms: { wasm: 48.5, fetch: 83, build: 3295, open: 678, total: 4100.25 } },
  { v: 1, id: 1, op: 'ready', store: { ...store, mode: 'ro_cached', key: null }, ms: { wasm: 52, fetch: null, build: null, open: 678, total: 900 } },
  ...PHASES.map((phase, i): FromWorker => ({ v: 1, id: 1, op: 'progress', phase, done: i, total: 8 })),
  { v: 1, id: 3, op: 'rows', columns: ['name', 'score'], rows: [{ name: 'Alder Retail Ltd', score: 0.5 }, { name: null, score: 3 }], truncated: false, ms: { engine: 1.5, wall: 3 } },
  { v: 1, id: 4, op: 'rows', columns: [], rows: [], truncated: true, ms: { engine: 0, wall: 0.25 } },
  ...ERROR_CODES.map((code, i): FromWorker => ({ v: 1, id: 9, op: 'error', code, refusal: i % 2 ? 'write_in_plan' : null, message: `problem ${code}` })),
  { v: 1, id: 5, op: 'closed' },
];

describe('the numbers and names the design note fixes', () => {
  it('LIMITS are exactly sec 2.1', () => {
    expect(LIMITS).toEqual({
      freeTimeoutMs: 5000, fixedTimeoutMs: 8000, freeMaxRows: 200, freeMaxBytes: 1048576, fixedMaxBytes: 16777216,
      queueMax: 64, restartsPerMinute: 3, lockRetryMs: 100, lockRetryMax: 40, batch: 1000, freeTextMax: 4000,
    });
  });
  it('protocol constants', () => {
    expect(PROTOCOL).toBe(1);
    expect(RELATE_VERSION).toBe('1.0.1');
    expect(TAB_STORE_FORMAT).toBe('ubograph-tab-store/1');
    expect([...NODE_LABELS]).toEqual(['Company', 'Entity', 'Person']);
    expect([...REL_TYPES]).toEqual(['CONTROLS', 'MAYBE_SAME', 'OFFICER_OF']);
  });
  it('RELATE_VERSION is the pinned relate-wasm version', () => {
    const pkg = readJson(join(CONTRACTS, '..', 'web', 'package.json')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['@relate/relate-wasm']).toBe(RELATE_VERSION);
  });
});

describe('the examples', () => {
  it('descriptor.json validates and parses unchanged', () => {
    assertValid(check('Descriptor'), descriptorJson, 'descriptor.json');
    expect(parseDescriptor(descriptorJson)).toEqual(descriptorJson);
  });
  it('every line of pack-tiny.jsonl validates as a PackLine, in loader order, with a final Meta line', () => {
    const v = check('PackLine');
    for (const [i, line] of packLines.entries()) assertValid(v, line, `pack line ${i + 1}`);
    expect(packRaw.endsWith('\n') && !packRaw.endsWith('\n\n')).toBe(true);
    const labels = packLines.map((l) => l[0] as string);
    const order = [...NODE_LABELS, ...REL_TYPES, 'Meta'];
    expect(labels).toEqual([...labels].sort((a, b) => order.indexOf(a as never) - order.indexOf(b as never)));
    expect(labels.filter((l) => l === 'Meta')).toHaveLength(1);
    expect(labels[labels.length - 1]).toBe('Meta');
  });
  it('the descriptor describes the pack: counts, raw bytes, raw sha256, file name', () => {
    const n = (l: string) => packLines.filter((p) => p[0] === l).length;
    for (const l of NODE_LABELS) expect(n(l), l).toBe(descriptorJson.counts.nodes[l]);
    for (const r of REL_TYPES) expect(n(r), r).toBe(descriptorJson.counts.rels[r]);
    const bytes = Buffer.from(packRaw, 'utf-8');
    expect(bytes.length).toBe(descriptorJson.pack.raw_bytes);
    const sha = createHash('sha256').update(bytes).digest('hex');
    expect(sha).toBe(descriptorJson.pack.raw_sha256);
    expect(descriptorJson.pack.path).toBe(`store-${sha.slice(0, 12)}.jsonl.gz`);
  });
  it('the pack holds no dropped key, no tri, no k: key and no register path', () => {
    expect(packRaw).not.toMatch(/k:[a-z2-7]{26}|\/officers\/|\/persons-with-significant-control\/|"reach"|"district"|"reg_number"|"notified_on"|"tri"/);
    const floats = (x: unknown): unknown[] => (typeof x === 'number' ? (Number.isInteger(x) ? [] : [x]) : Array.isArray(x) ? x.flatMap(floats) : x && typeof x === 'object' ? Object.values(x).flatMap(floats) : []);
    expect(floats(packLines)).toEqual([]);
  });
  it('the descriptor names the same drops the note names', () => {
    expect(descriptorJson.dropped).toEqual({ Company: ['district'], Entity: ['reg_number'], Person: ['reach'], CONTROLS: ['notified_on'] });
  });
});

describe('the negatives (bad-*.json)', () => {
  const files = readdirSync(DIR).filter((f) => f.startsWith('bad-') && f.endsWith('.json')).sort();
  type Bad = { target: 'descriptor' | 'to_worker' | 'from_worker' | 'pack_line'; why: string; schema_rejects: boolean; data: unknown };
  const bads = files.map((f) => ({ f, ...(readJson(join(DIR, f)) as Bad) }));
  const DEF = { descriptor: 'Descriptor', to_worker: 'ToWorker', from_worker: 'FromWorker', pack_line: 'PackLine' } as const;
  const PARSE: Record<'descriptor' | 'to_worker' | 'from_worker', (x: unknown) => unknown> = { descriptor: parseDescriptor, to_worker: parseToWorker, from_worker: parseFromWorker };

  it('cover each rejection the note names', () => {
    const names = files.join(' ');
    for (const w of ['extra-key', 'float-count', 'bad-sha', 'key-too-long', 'unknown-op', 'unknown-label', 'k-string', 'reach']) expect(names, w).toContain(w);
    expect(bads.length).toBeGreaterThanOrEqual(20);
  });
  for (const b of bads) {
    it(`${b.f}: ${b.why}`, () => {
      if (b.schema_rejects) expect(check(DEF[b.target])(b.data), 'schema').toBe(false);
      else if (b.target !== 'pack_line') expect(check(DEF[b.target])(b.data), 'schema accepts this one, only the parser refuses it').toBe(true);
      if (b.target !== 'pack_line') expect(() => PARSE[b.target as keyof typeof PARSE](b.data), 'parser').toThrow(ContractError);
    });
  }
});

describe('every message and error type round-trips', () => {
  it('the lists cover every op, phase, mode and error code', () => {
    expect(new Set(TO_WORKER.map((m) => m.op))).toEqual(new Set(['init', 'query', 'close']));
    expect(new Set(FROM_WORKER.map((m) => m.op))).toEqual(new Set(['ready', 'progress', 'rows', 'error', 'closed']));
    expect(new Set(TO_WORKER.flatMap((m) => (m.op === 'query' ? [m.kind] : [])))).toEqual(new Set(['fixed', 'free']));
    expect(new Set(FROM_WORKER.flatMap((m) => (m.op === 'progress' ? [m.phase] : [])))).toEqual(new Set(PHASES));
    expect(new Set(FROM_WORKER.flatMap((m) => (m.op === 'error' ? [m.code] : [])))).toEqual(new Set(ERROR_CODES));
  });
  for (const m of TO_WORKER) {
    it(`to worker: ${m.op} #${m.id} parses to itself, survives JSON, and is schema-valid`, () => {
      expect(parseToWorker(m)).toEqual(m);
      expect(parseToWorker(JSON.parse(JSON.stringify(m)))).toEqual(m);
      assertValid(check('ToWorker'), m, m.op);
    });
  }
  for (const m of FROM_WORKER) {
    it(`from worker: ${m.op}${m.op === 'error' ? ' ' + m.code : m.op === 'progress' ? ' ' + m.phase : ''} parses to itself, survives JSON, and is schema-valid`, () => {
      expect(parseFromWorker(m)).toEqual(m);
      expect(parseFromWorker(JSON.parse(JSON.stringify(m)))).toEqual(m);
      assertValid(check('FromWorker'), m, m.op);
    });
  }
  it('every store mode is accepted in a ready message', () => {
    for (const mode of MODES) {
      const m: FromWorker = { v: 1, id: 1, op: 'ready', store: { ...store, mode, key: mode === 'rw_memory' ? null : store.key }, ms: { wasm: 1, fetch: null, build: null, open: 1, total: 2 } };
      expect(parseFromWorker(m)).toEqual(m);
    }
  });
  it('rejects a message for a dataset this build does not ship', () => {
    const invalid = { v: 1, id: 2, op: 'init', dataset: 'other', base: '/data/other/', descriptor: { ...descriptorJson, dataset: 'other' }, cache: 'off' };
    expect(() => parseToWorker(invalid)).toThrow(/must be one of demo/);
  });
  it('the error codes are the keys of ui_text tab_runtime.error, the phases of tab_runtime.phase', () => {
    expect(Object.keys(uiText.tab_runtime.error).sort()).toEqual([...ERROR_CODES].sort());
    expect(Object.keys(uiText.tab_runtime.phase).sort()).toEqual([...PHASES].sort());
    expect(Object.keys(uiText.tab_runtime.restarting).sort()).toEqual(['crash', 'timeout', 'trap']);
  });
  it('the parsers refuse what is not an object, or has no op', () => {
    for (const x of [null, undefined, 1, 'x', [], {}, { v: 1, id: 1 }]) {
      expect(() => parseToWorker(x)).toThrow(ContractError);
      expect(() => parseFromWorker(x)).toThrow(ContractError);
    }
    expect(() => parseDescriptor(null)).toThrow(ContractError);
  });
  it('query params must be JSON: NaN, Infinity, undefined and a function reject; a float is allowed', () => {
    const q = (params: unknown) => ({ v: 1, id: 1, op: 'query', kind: 'fixed', text: 'RETURN 1', params });
    for (const bad of [{ a: NaN }, { a: Infinity }, { a: undefined }, { a: () => 1 }, { a: { b: [NaN] } }, [], 'x']) expect(() => parseToWorker(q(bad))).toThrow(ContractError);
    expect(parseToWorker(q({ a: 0.5 }))).toEqual(q({ a: 0.5 }));
  });
  it('ids are non-negative integers; done never passes total', () => {
    for (const id of [-1, 1.5, '1', NaN]) expect(() => parseToWorker({ v: 1, id, op: 'close' })).toThrow(ContractError);
    expect(() => parseFromWorker({ v: 1, id: 1, op: 'progress', phase: 'nodes', done: 9, total: 8 })).toThrow(ContractError);
  });
});

describe('cacheKey', () => {
  const sha = descriptorJson.pack.raw_sha256 as string;
  const RULE = /^[A-Za-z0-9_-]{1,64}$/;
  it('is veil-<ds>-<raw 16>-<build 10>-<slot>, at most 39 chars', () => {
    expect(cacheKey('demo', sha, 'abcdef1234567890', 'a')).toBe(`veil-demo-${sha.slice(0, 16)}-abcdef1234-a`);
    expect(() => cacheKey('uk' as never, sha, 'dev', 'b')).toThrow(ContractError);
    expect(cacheKey('demo', sha, 'x'.repeat(100), 'b').length).toBeLessThanOrEqual(39);
  });
  it('always matches the OPFS name rule, whatever the build id looks like', () => {
    const odd = ['', 'dev', '../../etc', 'a/b\\c', 'ünï cödé', 'x'.repeat(500), '  ', 'a.b.c', '\u0000\n', '-', '_____'];
    for (const ds of ['demo'] as const) for (const slot of ['a', 'b'] as const) for (const b of odd) {
      const k = cacheKey(ds, sha, b, slot);
      expect(k, JSON.stringify(b)).toMatch(RULE);
      expect(k.length).toBeLessThanOrEqual(64);
    }
  });
  it('differs by dataset, hash, build id and slot', () => {
    const base = cacheKey('demo', sha, 'abc', 'a');
    expect(new Set([base, cacheKey('demo', 'f'.repeat(64), 'abc', 'a'), cacheKey('demo', sha, 'abd', 'a'), cacheKey('demo', sha, 'abc', 'b')]).size).toBe(4);
  });
  it('refuses a bad hash, dataset or slot', () => {
    expect(() => cacheKey('demo', 'xyz', 'abc', 'a')).toThrow(ContractError);
    expect(() => cacheKey('demo', sha.toUpperCase(), 'abc', 'a')).toThrow(ContractError);
    expect(() => cacheKey('tiny' as never, sha, 'abc', 'a')).toThrow(ContractError);
    expect(() => cacheKey('demo', sha, 'abc', 'c' as never)).toThrow(ContractError);
  });
});

describe('the seam: a free-text path exists only through free()', () => {
  type RunArg = Parameters<RelateRunner['run']>[0];
  type StringIn = { [K in keyof TabRuntime]: TabRuntime[K] extends (...a: infer P) => unknown ? ([P[0]] extends [string] ? K : never) : never }[keyof TabRuntime];
  type RefHasText = FixedRef extends infer R ? (R extends unknown ? ('text' extends keyof R ? true : false) : never) : never;

  it('type level: the runner takes a QueryId name and params, never text', () => {
    expectTypeOf<RunArg>().toEqualTypeOf<{ name: QueryId; params: JsonObject }>();
    expectTypeOf<'text'>().not.toExtend<keyof RunArg>();
    const r = {} as RelateRunner;
    // @ts-expect-error a text key is not part of a runner query
    void (() => r.run({ name: 'counts', params: {}, text: 'MATCH (n) DETACH DELETE n' }));
    // @ts-expect-error a string that is not a query id
    void (() => r.run({ name: 'MATCH (n) RETURN n', params: {} }));
    // @ts-expect-error a bare string is not a query
    void (() => r.run('MATCH (n) RETURN n'));
  });
  it('type level: no FixedRef variant carries text, and free() is the only TabRuntime method that takes a string', () => {
    expectTypeOf<RefHasText>().toEqualTypeOf<false>();
    expectTypeOf<StringIn>().toEqualTypeOf<'free'>();
    const rt = {} as TabRuntime;
    // @ts-expect-error fixed() takes a FixedRef, not text
    void (() => rt.fixed('MATCH (n) RETURN n', {}));
    void (() => rt.free('MATCH (n) RETURN n'));
  });
  it('type level: the exact shape of TabRuntime, every method and every parameter list', () => {
    expectTypeOf<keyof TabRuntime>().toEqualTypeOf<'dataset' | 'state' | 'subscribe' | 'start' | 'fixed' | 'free' | 'runner' | 'close'>();
    expectTypeOf<TabRuntime['dataset']>().toEqualTypeOf<DatasetId>();
    expectTypeOf<Parameters<TabRuntime['state']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<TabRuntime['state']>>().toEqualTypeOf<TabState>();
    expectTypeOf<Parameters<TabRuntime['subscribe']>>().toEqualTypeOf<[fn: (s: TabState) => void]>();
    expectTypeOf<ReturnType<TabRuntime['subscribe']>>().toEqualTypeOf<() => void>();
    expectTypeOf<Parameters<TabRuntime['start']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<TabRuntime['start']>>().toEqualTypeOf<void>();
    expectTypeOf<Parameters<TabRuntime['fixed']>>().toEqualTypeOf<[ref: FixedRef, params: JsonObject, opts?: { lane?: Lane; signal?: AbortSignal }]>();
    expectTypeOf<ReturnType<TabRuntime['fixed']>>().toEqualTypeOf<Promise<RunResult>>();
    expectTypeOf<Parameters<TabRuntime['free']>>().toEqualTypeOf<[statement: string, opts?: { signal?: AbortSignal }]>();
    expectTypeOf<ReturnType<TabRuntime['free']>>().toEqualTypeOf<Promise<RunResult>>();
    expectTypeOf<Parameters<TabRuntime['runner']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<TabRuntime['runner']>>().toEqualTypeOf<RelateRunner | null>();
    expectTypeOf<Parameters<TabRuntime['close']>>().toEqualTypeOf<[]>();
    expectTypeOf<ReturnType<TabRuntime['close']>>().toEqualTypeOf<Promise<void>>();
  });
  it('type level: the exact shape of RelateRunner, one method, one parameter', () => {
    expectTypeOf<keyof RelateRunner>().toEqualTypeOf<'where' | 'relate' | 'run'>();
    expectTypeOf<RelateRunner['where']>().toEqualTypeOf<'local' | 'tab'>();
    expectTypeOf<RelateRunner['relate']>().toEqualTypeOf<string>();
    expectTypeOf<Parameters<RelateRunner['run']>>().toEqualTypeOf<[q: { name: QueryId; params: JsonObject }]>();
    expectTypeOf<ReturnType<RelateRunner['run']>>().toEqualTypeOf<Promise<{ rows: JsonObject[]; ms: number; text: string }>>();
  });
  it('type level: FixedRef is exactly the four written variants (R1 W3: the helper ids grow by the four graph and search helpers; AI-BRAIN B1 by the ten whole-graph helpers; INSIGHTS v2 by the sixteen insight reads; OWNER-1024 by browse_companies; the People ids are left out of this list, they register themselves)', () => {
    type Helper = Extract<FixedRef, { source: 'helper' }>;
    type PeopleId = keyof typeof PEOPLE_TEXTS;
    expectTypeOf<Exclude<FixedRef, Helper>>().toEqualTypeOf<
      | { source: 'template'; id: string; values: TemplateArgs }
      | { source: 'analytics'; id: QueryId }
      | { source: 'tool'; id: string }
    >();
    expectTypeOf<Exclude<Helper['id'], PeopleId>>().toEqualTypeOf<
      'group_edges' | 'counts_nodes' | 'counts_rels' | 'nbr_hop' | 'all_links' | 'all_nodes' | 'graph_links' | 'graph_nodes' | 'find_company' | 'browse_companies' | 'company_control' | 'company_profile'
      | 'entity_countries' | 'top_holders' | 'holder_total' | 'officer_counts' | 'officer_total' | 'board_right' | 'deepest_chain' | 'find_anyone' | 'nbr_typed_out' | 'nbr_typed_in'
      | 'insight_status' | 'insight_years' | 'insight_bands' | 'insight_address' | 'insight_companies' | 'insight_loops' | 'insight_chains' | 'insight_offshore'
      | 'insight_jurisdictions' | 'insight_groups' | 'insight_holdings' | 'insight_gaps' | 'insight_officers' | 'insight_matches' | 'insight_company_up' | 'insight_company_down'
    >();
  });
  it('the four FixedRef sources are template, analytics, helper and tool', () => {
    const refs: FixedRef[] = [
      { source: 'template', id: 'owners_of', values: { id: 'c:ZZ000101', depth: 3 } },
      { source: 'analytics', id: 'counts' },
      { source: 'helper', id: 'group_edges' },
      { source: 'tool', id: 'owners_of' },
    ];
    expect(refs.map((r) => r.source)).toEqual(['template', 'analytics', 'helper', 'tool']);
  });
  it('RelateTabError carries code, refusal and message', () => {
    const e = new RelateTabError('refused', 'write_in_plan', 'no writes');
    expect(e).toBeInstanceOf(Error);
    expect([e.code, e.refusal, e.message]).toEqual(['refused', 'write_in_plan', 'no writes']);
  });
});

// What protocol.ts and runner.ts may never contain: a wasm import, a worker, any network door, any storage door, any dynamic code load.
// R1 W3 (carry from the S2-W0 re-check): the ban list lives in doors.testutil.ts, and index.ts has its own scan in index.test.ts now that it
// reaches the runtime (only the one Worker and the one lazy import are allowed there, and only in their own files).
describe('the stub stays a stub', () => {
  const dir = join(CONTRACTS, '..', 'web', 'src', 'core', 'relate');
  const sources = ['protocol.ts', 'runner.ts'].map((f) => [f, readFileSync(join(dir, f), 'utf-8')] as const);
  it('imports no wasm package, builds no worker, touches no network or storage', () => {
    for (const [f, src] of sources) expect(src, f).not.toMatch(BANNED);
  });
  it('the ban regex catches each door, including the spaced and dynamic forms', () => {
    const doors = [
      "import('@relate/relate-wasm')", "new Worker('x')", "fetch('/x')", "globalThis.fetch ('/x')", "fetch\n('/x')", "navigator.getDirectory()", "localStorage.getItem('x')",
      "sessionStorage.getItem('x')", "executeScript(x)", "importScripts('x')", "indexedDB.open('x')", "navigator.storage.estimate()", "navigator . storage",
      "caches.open('x')", "import('./runner')", "import ('./runner')", "new SharedWorker('x')", "new XMLHttpRequest()", "new WebSocket('ws://x')",
      "navigator.sendBeacon('/x')", "new EventSource('/x')",
    ];
    for (const d of doors) expect(d, d).toMatch(BANNED);
    for (const ok of ["import type { A } from './b'", "import { A } from './b'", "export const prefetched = 1", "ro_cached"]) expect(ok, ok).not.toMatch(BANNED);
  });
});

// Each schema Row is exactly the keys its loader template reads. The loader is the truth: a key added to a load file but not to the Row
// (PAGES P1 does this for Person) makes the real pack fail the schema, so this test goes red until the Row is edited in the same merge.
describe('tab_store schema rows match the load files', () => {
  const TAB_DROP: Record<string, string[]> = { Company: ['district'], Entity: ['reg_number'], Person: ['reach'], CONTROLS: ['notified_on'] };
  const loadKeys = (label: string): string[] => {
    const text = readFileSync(join(CONTRACTS, '..', 'cypher', 'load', `${label}.cypher`), 'utf-8')
      .split('\n').filter((l) => !l.trimStart().startsWith('//')).join('\n');
    return [...new Set([...text.matchAll(/\br\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] as string))];
  };
  const schema = readJson(join(CONTRACTS, 'tab_store.schema.json')) as { $defs: Record<string, { properties: Record<string, unknown> }> };
  for (const label of [...NODE_LABELS, ...REL_TYPES, 'Meta']) {
    it(`${label}Row keys equal the r.<key> set of cypher/load/${label}.cypher, minus the dropped keys and tri`, () => {
      const read = loadKeys(label);
      expect(read.length, 'the load file reads some keys').toBeGreaterThan(2);
      const drop = new Set([...(TAB_DROP[label] ?? []), 'tri']);
      const want = read.filter((k) => !drop.has(k)).sort();
      expect(Object.keys(schema.$defs[`${label}Row`]!.properties).sort()).toEqual(want);
    });
  }
  it('TAB_DROP is the descriptor drops', () => {
    expect(TAB_DROP).toEqual(descriptorJson.dropped);
  });
});
