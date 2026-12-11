// S2 W0: the tab runtime wire contract (design note S2-wiring-design sec 2.1). Names, types and numbers here are binding for W1 to W7.
// Types, limits and four small parsers only: no worker, no wasm import, no network, no storage. The parsers are the guard at the edge of the
// worker (messages) and of the descriptor fetch; the schema contracts/tab_store.schema.json and the examples in contracts/examples/tab_store
// are the shared test input. A parser takes unknown data and returns it typed, or throws a ContractError naming the first problem.
import { ContractError, arr, bool, int, nullable, obj, oneOf, pattern, str, type JsonObject, type JsonValue } from '../../contracts/common';
import type { DatasetId } from '../../data/datasets';
import type { GateCode } from './cypherGate';

export const PROTOCOL = 1 as const;
export const RELATE_VERSION = '1.0.1';
export const TAB_STORE_FORMAT = 'ubograph-tab-store/1';
export const NODE_LABELS = ['Company', 'Entity', 'Person'] as const;
export const REL_TYPES = ['CONTROLS', 'MAYBE_SAME', 'OFFICER_OF'] as const;
export type NodeLabel = (typeof NODE_LABELS)[number];
export type RelType = (typeof REL_TYPES)[number];
export const LIMITS = {
  freeTimeoutMs: 5000, fixedTimeoutMs: 8000,           // page watchdog per in-flight query (Q4)
  freeMaxRows: 200, freeMaxBytes: 1 << 20,             // free Cypher: rows kept, envelope bytes allowed
  fixedMaxBytes: 16 << 20,                             // fixed texts: a sanity ceiling only
  queueMax: 64, restartsPerMinute: 3,                  // more restarts than this = state failed 'unstable'
  lockRetryMs: 100, lockRetryMax: 40, batch: 1000,     // OPFS lock retry; load batch as store.py
  freeTextMax: 4000,
} as const;

export interface StoreCounts { nodes: Record<NodeLabel, number>; rels: Record<RelType, number> }
export interface TabStoreDescriptor {
  format: typeof TAB_STORE_FORMAT; dataset: DatasetId; manifest_sha256: string; created_at: string; relate: string;
  pack: { path: string; raw_sha256: string; raw_bytes: number; gz_bytes: number };
  counts: StoreCounts; dropped: Partial<Record<NodeLabel | RelType, string[]>>;
}
export type PackLine = [label: NodeLabel | RelType | 'Meta', row: JsonObject];

export type QueryKind = 'fixed' | 'free';
export type Lane = 'user' | 'background';
export type StoreMode = 'ro_cached' | 'ro_built' | 'rw_memory';
export type Phase = 'wasm' | 'fetch' | 'verify' | 'nodes' | 'rels' | 'index' | 'open' | 'check';
export type ErrorCode =
  | 'unsupported' | 'wasm_unavailable' | 'csp_blocked' | 'fetch_failed' | 'bad_pack' | 'build_failed' | 'out_of_memory'
  | 'engine_error' | 'refused' | 'timeout' | 'trap' | 'too_large' | 'bad_params' | 'busy' | 'closed' | 'unstable';
/** Refusals: the tier 2 gate codes for free Cypher (cypherGate.ts GATE_CODES, contracts/golden/cypher_gate_vectors.json; `gate_canonical` is
 *  the worker's re-gate: a text that is not the gate's own print), plus these, and `not_fixed` (R1 W3): a fixed message whose text is not one
 *  of the worker's fixed texts. `guard_not_built` is kept in the type only for old records; nothing returns it now. */
export type TabRefusal = GateCode | 'read_only_unavailable' | 'write_on_read_only' | 'write_in_plan' | 'too_large' | 'guard_not_built' | 'not_fixed' | (string & {});

export interface InitMsg { v: 1; id: number; op: 'init'; dataset: DatasetId; base: string; descriptor: TabStoreDescriptor; cache: 'auto' | 'off' }
export interface QueryMsg { v: 1; id: number; op: 'query'; kind: QueryKind; text: string; params: JsonObject }
export interface CloseMsg { v: 1; id: number; op: 'close' }
export type ToWorker = InitMsg | QueryMsg | CloseMsg;

export interface StoreInfo { dataset: DatasetId; mode: StoreMode; key: string | null; relate: string; counts: StoreCounts; manifest_sha256: string }
export interface ReadyMsg { v: 1; id: number; op: 'ready'; store: StoreInfo; ms: { wasm: number; fetch: number | null; build: number | null; open: number; total: number } }
export interface ProgressMsg { v: 1; id: number; op: 'progress'; phase: Phase; done: number; total: number }
export interface RowsMsg { v: 1; id: number; op: 'rows'; columns: string[]; rows: JsonObject[]; truncated: boolean; ms: { engine: number; wall: number } }
export interface ErrorMsg { v: 1; id: number; op: 'error'; code: ErrorCode; refusal: TabRefusal | null; message: string }   // message <= 300 chars
export interface ClosedMsg { v: 1; id: number; op: 'closed' }
export type FromWorker = ReadyMsg | ProgressMsg | RowsMsg | ErrorMsg | ClosedMsg;

// ---- vocabularies (each list is checked against its type in both directions, so a new member cannot be missed) ----
const DATASET_IDS = ['demo'] as const;
const QUERY_KINDS = ['fixed', 'free'] as const;
const STORE_MODES = ['ro_cached', 'ro_built', 'rw_memory'] as const;
const PHASES = ['wasm', 'fetch', 'verify', 'nodes', 'rels', 'index', 'open', 'check'] as const;
const ERROR_CODES = [
  'unsupported', 'wasm_unavailable', 'csp_blocked', 'fetch_failed', 'bad_pack', 'build_failed', 'out_of_memory',
  'engine_error', 'refused', 'timeout', 'trap', 'too_large', 'bad_params', 'busy', 'closed', 'unstable',
] as const;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _vocab: [Same<(typeof DATASET_IDS)[number], DatasetId>, Same<(typeof QUERY_KINDS)[number], QueryKind>, Same<(typeof STORE_MODES)[number], StoreMode>,
  Same<(typeof PHASES)[number], Phase>, Same<(typeof ERROR_CODES)[number], ErrorCode>] = [true, true, true, true, true];
void _vocab;

const SHA256 = /^[0-9a-f]{64}$/;
const TIMESTAMP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
// The demo's own file name, or (17c) a blob URL of a file the visitor picked: `blob:<scheme>://<host>/<uuid>#<the same file name>`. The worker
// then compares the origin with its own; the strict shape here keeps out a query, a second `#`, a path other than one uuid and any other scheme.
// A visitor's `.rl` file ends in `.rl` instead (17c .rl): the worker takes the bundle route; its descriptor counts are zeros and the ready message has the real ones.
const PACK_PATH = /^(?:blob:https?:\/\/[A-Za-z0-9.:[\]-]+\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}#)?store-([0-9a-f]{12})\.(?:jsonl\.gz|rl)$/;
const OPFS_NAME = /^[A-Za-z0-9_-]{1,64}$/;
const COLUMN_KEY = /^[a-z_]{1,32}$/;
/** PAGES-ARCH Q11: no built or shipped file is over 25 MiB. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_DEPTH = 32;

// ---- small helpers ----
function exact(o: Record<string, unknown>, keys: readonly string[], path: string): void {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new ContractError(`${path}.${k}`, 'is not allowed here');
}
function closedObj(x: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  const o = obj(x, path, keys);
  exact(o, keys, path);
  return o;
}
/** A time in ms: a finite number, never negative. Fractions are fine (engine timers). */
function ms(x: unknown, path: string): number {
  if (typeof x !== 'number' || !Number.isFinite(x) || x < 0) throw new ContractError(path, 'must be a finite number, 0 or more');
  return x;
}
/** JSON as the engine and the page speak it: finite numbers (floats allowed), no undefined, no function, plain objects only. */
function finiteJson(x: unknown, path: string, depth = 0): JsonValue {
  if (depth > MAX_DEPTH) throw new ContractError(path, `is nested deeper than ${MAX_DEPTH}`);
  if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) throw new ContractError(path, 'must be a finite number');
    return x;
  }
  if (Array.isArray(x)) return x.map((v, i) => finiteJson(v, `${path}[${i}]`, depth + 1));
  if (typeof x === 'object' && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null)) {
    return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, finiteJson(v, `${path}.${k}`, depth + 1)]));
  }
  throw new ContractError(path, 'is not a JSON value');
}
function jsonObject(x: unknown, path: string): JsonObject {
  obj(x, path);
  return finiteJson(x, path) as JsonObject;
}
const dataset = (x: unknown, p: string): DatasetId => oneOf(x, p, DATASET_IDS);
const sha256 = (x: unknown, p: string) => pattern(x, p, SHA256, '64 lowercase hex characters');
const count = (x: unknown, p: string) => int(x, p, 0);

function parseCounts(x: unknown, path: string): StoreCounts {
  const o = closedObj(x, path, ['nodes', 'rels']);
  const nodes = closedObj(o.nodes, `${path}.nodes`, NODE_LABELS);
  const rels = closedObj(o.rels, `${path}.rels`, REL_TYPES);
  return {
    nodes: { Company: count(nodes.Company, `${path}.nodes.Company`), Entity: count(nodes.Entity, `${path}.nodes.Entity`), Person: count(nodes.Person, `${path}.nodes.Person`) },
    rels: { CONTROLS: count(rels.CONTROLS, `${path}.rels.CONTROLS`), MAYBE_SAME: count(rels.MAYBE_SAME, `${path}.rels.MAYBE_SAME`), OFFICER_OF: count(rels.OFFICER_OF, `${path}.rels.OFFICER_OF`) },
  };
}

/** The descriptor fetched first (web/public/data/<ds>/tab-store.json). Closed object; the file name holds the first 12 hex of the raw sha. */
export function parseDescriptor(x: unknown): TabStoreDescriptor {
  const p = 'descriptor';
  const o = closedObj(x, p, ['format', 'dataset', 'manifest_sha256', 'created_at', 'relate', 'pack', 'counts', 'dropped']);
  if (o.format !== TAB_STORE_FORMAT) throw new ContractError(`${p}.format`, `must be ${TAB_STORE_FORMAT}`);
  const pk = closedObj(o.pack, `${p}.pack`, ['path', 'raw_sha256', 'raw_bytes', 'gz_bytes']);
  const path = pattern(pk.path, `${p}.pack.path`, PACK_PATH, 'store-<12 hex>.jsonl.gz or .rl, or a blob URL of this page ending in #store-<12 hex>.jsonl.gz or .rl');
  const raw = sha256(pk.raw_sha256, `${p}.pack.raw_sha256`);
  if (PACK_PATH.exec(path)![1] !== raw.slice(0, 12)) throw new ContractError(`${p}.pack.path`, 'must hold the first 12 hex characters of raw_sha256');
  const dr = obj(o.dropped, `${p}.dropped`);
  exact(dr, [...NODE_LABELS, ...REL_TYPES], `${p}.dropped`);
  const dropped: TabStoreDescriptor['dropped'] = {};
  for (const [k, v] of Object.entries(dr)) {
    const keys = arr(v, `${p}.dropped.${k}`, (e, ep) => pattern(e, ep, COLUMN_KEY, 'a column name'));
    if (new Set(keys).size !== keys.length) throw new ContractError(`${p}.dropped.${k}`, 'has a repeated name');
    dropped[k as NodeLabel | RelType] = keys;
  }
  return {
    format: TAB_STORE_FORMAT, dataset: dataset(o.dataset, `${p}.dataset`), manifest_sha256: sha256(o.manifest_sha256, `${p}.manifest_sha256`),
    created_at: pattern(o.created_at, `${p}.created_at`, TIMESTAMP, 'a UTC time, yyyy-mm-ddThh:mm:ssZ'), relate: pattern(o.relate, `${p}.relate`, SEMVER, 'a version, x.y.z'),
    pack: { path, raw_sha256: raw, raw_bytes: int(pk.raw_bytes, `${p}.pack.raw_bytes`, 1, MAX_FILE_BYTES), gz_bytes: int(pk.gz_bytes, `${p}.pack.gz_bytes`, 1, MAX_FILE_BYTES) },
    counts: parseCounts(o.counts, `${p}.counts`), dropped,
  };
}

const HEAD = ['v', 'id', 'op'] as const;
function head(x: unknown, path: string): { o: Record<string, unknown>; id: number; op: string } {
  const o = obj(x, path, HEAD);
  if (o.v !== PROTOCOL) throw new ContractError(`${path}.v`, `must be ${PROTOCOL}`);
  return { o, id: int(o.id, `${path}.id`, 0), op: str(o.op, `${path}.op`) };
}
const only = (o: Record<string, unknown>, extra: readonly string[], path: string) => exact(o, [...HEAD, ...extra], path);

/** What the worker accepts from the page. Throws ContractError; the worker answers a `bad_params` error and keeps running. */
export function parseToWorker(x: unknown): ToWorker {
  const p = 'message';
  const { o, id, op } = head(x, p);
  if (op === 'close') {
    only(o, [], p);
    return { v: 1, id, op };
  }
  if (op === 'init') {
    only(o, ['dataset', 'base', 'descriptor', 'cache'], p);
    const ds = dataset(o.dataset, `${p}.dataset`);
    const base = str(o.base, `${p}.base`);
    if (base.length > 2048) throw new ContractError(`${p}.base`, 'is longer than 2048 characters');
    const descriptor = parseDescriptor(o.descriptor);
    if (descriptor.dataset !== ds) throw new ContractError(`${p}.descriptor.dataset`, 'must equal the message dataset');
    return { v: 1, id, op, dataset: ds, base, descriptor, cache: oneOf(o.cache, `${p}.cache`, ['auto', 'off'] as const) };
  }
  if (op === 'query') {
    only(o, ['kind', 'text', 'params'], p);
    const kind = oneOf(o.kind, `${p}.kind`, QUERY_KINDS);
    const text = str(o.text, `${p}.text`);
    const max = kind === 'free' ? LIMITS.freeTextMax : LIMITS.fixedMaxBytes;
    if (text.length > max) throw new ContractError(`${p}.text`, `is longer than ${max} characters`);
    return { v: 1, id, op, kind, text, params: jsonObject(o.params, `${p}.params`) };
  }
  throw new ContractError(`${p}.op`, 'must be one of init, query, close');
}

function parseStoreInfo(x: unknown, path: string): StoreInfo {
  const o = closedObj(x, path, ['dataset', 'mode', 'key', 'relate', 'counts', 'manifest_sha256']);
  const relate = str(o.relate, `${path}.relate`);
  if (relate.length > 32) throw new ContractError(`${path}.relate`, 'is longer than 32 characters');
  return {
    dataset: dataset(o.dataset, `${path}.dataset`), mode: oneOf(o.mode, `${path}.mode`, STORE_MODES),
    key: nullable(o.key, `${path}.key`, (v, p) => pattern(v, p, OPFS_NAME, '1 to 64 characters from A-Z a-z 0-9 _ -')),
    relate, counts: parseCounts(o.counts, `${path}.counts`), manifest_sha256: sha256(o.manifest_sha256, `${path}.manifest_sha256`),
  };
}

/** What the page accepts from the worker. A reply that fails here is dropped by the client and counted as a crash. */
export function parseFromWorker(x: unknown): FromWorker {
  const p = 'reply';
  const { o, id, op } = head(x, p);
  if (op === 'closed') {
    only(o, [], p);
    return { v: 1, id, op };
  }
  if (op === 'ready') {
    only(o, ['store', 'ms'], p);
    const t = closedObj(o.ms, `${p}.ms`, ['wasm', 'fetch', 'build', 'open', 'total']);
    return {
      v: 1, id, op, store: parseStoreInfo(o.store, `${p}.store`),
      ms: { wasm: ms(t.wasm, `${p}.ms.wasm`), fetch: nullable(t.fetch, `${p}.ms.fetch`, ms), build: nullable(t.build, `${p}.ms.build`, ms), open: ms(t.open, `${p}.ms.open`), total: ms(t.total, `${p}.ms.total`) },
    };
  }
  if (op === 'progress') {
    only(o, ['phase', 'done', 'total'], p);
    const done = count(o.done, `${p}.done`);
    const total = count(o.total, `${p}.total`);
    if (done > total) throw new ContractError(`${p}.done`, 'must not be more than total');
    return { v: 1, id, op, phase: oneOf(o.phase, `${p}.phase`, PHASES), done, total };
  }
  if (op === 'rows') {
    only(o, ['columns', 'rows', 'truncated', 'ms'], p);
    const t = closedObj(o.ms, `${p}.ms`, ['engine', 'wall']);
    return {
      v: 1, id, op, columns: arr(o.columns, `${p}.columns`, str), rows: arr(o.rows, `${p}.rows`, jsonObject),
      truncated: bool(o.truncated, `${p}.truncated`), ms: { engine: ms(t.engine, `${p}.ms.engine`), wall: ms(t.wall, `${p}.ms.wall`) },
    };
  }
  if (op === 'error') {
    only(o, ['code', 'refusal', 'message'], p);
    const message = str(o.message, `${p}.message`);
    if (message.length > 300) throw new ContractError(`${p}.message`, 'is longer than 300 characters');
    const refusal = nullable(o.refusal, `${p}.refusal`, (v, rp) => {
      const s = str(v, rp);
      if (s.length > 64) throw new ContractError(rp, 'is longer than 64 characters');
      return s;
    });
    return { v: 1, id, op, code: oneOf(o.code, `${p}.code`, ERROR_CODES), refusal, message };
  }
  throw new ContractError(`${p}.op`, 'must be one of ready, progress, rows, error, closed');
}

/**
 * The OPFS directory name of one store: `veil-<ds>-<raw sha first 16>-<build id first 10>-<slot>`, at most 39 characters, always
 * [A-Za-z0-9_-]{1,64}. The build id comes from a file name, so anything outside that set becomes `_`; an empty one becomes `dev`.
 * A file the visitor picked (`upload`, see isUpload) is keyed `veil-up-<ds>-...`: the same bytes as the shipped pack still never share the demo's store or marker.
 */
export function cacheKey(ds: DatasetId, rawSha256: string, buildId: string, slot: 'a' | 'b', upload = false): string {
  dataset(ds, 'dataset');
  sha256(rawSha256, 'rawSha256');
  oneOf(slot, 'slot', ['a', 'b'] as const);
  const build = buildId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 10) || 'dev';
  const key = `veil-${upload ? 'up-' : ''}${ds}-${rawSha256.slice(0, 16)}-${build}-${slot}`;
  if (!OPFS_NAME.test(key)) throw new ContractError('cacheKey', 'is not a valid store name');
  return key;
}

/** A store made from a file the visitor picked (17c): its pack path is a blob URL. */
export const isUpload = (d: TabStoreDescriptor): boolean => d.pack.path.startsWith('blob:');
