// Worker-internal: the tab pack (one `[label, row]` JSON array per line) into a Relate store, by the same schema and load templates the
// Python builder (src/ubograph/store.py `_populate`) uses. Three parts: reading and checking the pack bytes (sha, gzip, every line against
// contracts/tab_store.schema.json), building the store (schema, nodes with `tri`, relationships grouped by source label, Meta), and reading
// the counts back. Nothing here reaches the network or storage, and the only engine call is the `exec` the caller hands in.
import schema from '../../../../contracts/tab_store.schema.json';
import { RelateTabError } from './runner';
import { norm, triVec } from '../names';
import type { JsonObject, JsonValue } from '../../contracts/common';
import type { Envelope } from './exec';
import { HELPER_TEXTS } from './exec';
import { LIMITS, NODE_LABELS, REL_TYPES, type NodeLabel, type PackLine, type Phase, type RelType, type StoreCounts, type TabStoreDescriptor } from './protocol';

type Exec = (text: string, params: JsonObject | null) => Envelope;
const bad = (msg: string): RelateTabError => new RelateTabError('bad_pack', null, msg.length > 300 ? `${msg.slice(0, 297)}...` : msg);

// ---- a small checker for the part of JSON Schema the pack rows use ----
type Schema = { [k: string]: unknown };
const DEFS = (schema as unknown as { $defs: Record<string, Schema> }).$defs;
export const SUPPORTED_KEYWORDS: ReadonlySet<string> = new Set(['type', 'const', 'enum', 'oneOf', 'allOf', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'items', 'minItems', 'maxItems',
  'properties', 'required', 'additionalProperties', '$ref', 'description']);
const regexes = new Map<string, RegExp>();
const re = (p: string): RegExp => {
  let r = regexes.get(p);
  if (!r) { r = new RegExp(p, 'u'); regexes.set(p, r); }
  return r;
};

/** The first problem of `v` against `s`, or null. A keyword this checker does not know is a problem (fails closed). */
export function check(s: Schema, v: unknown, at: string): string | null {
  for (const k of Object.keys(s)) if (!SUPPORTED_KEYWORDS.has(k)) return `${at}: the checker does not know the schema keyword ${k}`;
  if (typeof s.$ref === 'string') {
    const target = DEFS[s.$ref.replace('#/$defs/', '')];
    if (!target) return `${at}: unknown schema reference`;
    return check(target, v, at);
  }
  if ('const' in s && v !== s.const) return `${at}: must be ${JSON.stringify(s.const)}`;
  if (Array.isArray(s.enum) && !s.enum.includes(v as never)) return `${at}: is not one of the allowed values`;
  if (Array.isArray(s.allOf)) for (const sub of s.allOf as Schema[]) { const e = check(sub, v, at); if (e) return e; }
  if (Array.isArray(s.oneOf)) {
    const ok = (s.oneOf as Schema[]).filter((sub) => check(sub, v, at) === null).length;
    if (ok !== 1) return `${at}: has a value or shape the contract does not allow`;
  }
  switch (s.type) {
    case undefined: break;
    case 'string':
      if (typeof v !== 'string') return `${at}: must be a string`;
      if (typeof s.minLength === 'number' && [...v].length < s.minLength) return `${at}: is too short`;
      if (typeof s.maxLength === 'number' && [...v].length > s.maxLength) return `${at}: is too long`;
      if (typeof s.pattern === 'string' && !re(s.pattern).test(v)) return `${at}: has a value the contract does not allow`;
      break;
    case 'integer':
    case 'number':
      if (typeof v !== 'number' || !Number.isFinite(v) || (s.type === 'integer' && !Number.isInteger(v))) return `${at}: must be ${s.type === 'integer' ? 'a whole' : 'a'} number`;
      if (typeof s.minimum === 'number' && v < s.minimum) return `${at}: is too small`;
      if (typeof s.maximum === 'number' && v > s.maximum) return `${at}: is too big`;
      break;
    case 'boolean':
      if (typeof v !== 'boolean') return `${at}: must be true or false`;
      break;
    case 'null':
      if (v !== null) return `${at}: must be null`;
      break;
    case 'array': {
      if (!Array.isArray(v)) return `${at}: must be a list`;
      if (typeof s.minItems === 'number' && v.length < s.minItems) return `${at}: has too few items`;
      if (typeof s.maxItems === 'number' && v.length > s.maxItems) return `${at}: has too many items`;
      if (s.items) for (let i = 0; i < v.length; i++) { const e = check(s.items as Schema, v[i], `${at}[${i}]`); if (e) return e; }
      break;
    }
    case 'object': {
      if (typeof v !== 'object' || v === null || Array.isArray(v)) return `${at}: must be an object`;
      const o = v as Record<string, unknown>;
      const props = (s.properties ?? {}) as Record<string, Schema>;
      for (const k of (s.required ?? []) as string[]) if (!Object.hasOwn(o, k)) return `${at}.${k}: is required`;
      for (const k of Object.keys(o)) {
        if (!Object.hasOwn(props, k)) return s.additionalProperties === false ? `${at}: has a property the tab does not use` : null;
        const e = check(props[k]!, o[k], `${at}.${k}`);
        if (e) return e;
      }
      break;
    }
    default:
      return `${at}: the checker does not know the type ${String(s.type)}`;
  }
  return null;
}

const ORDER = [...NODE_LABELS, ...REL_TYPES, 'Meta'] as const;
const ROW_SCHEMA: Record<string, Schema> = Object.fromEntries(ORDER.map((l) => [l, DEFS[`${l}Row`]!]));

/**
 * The lines of a pack, each checked against its row schema (closed keys: a dropped key, `tri` and a stray key are all refused, and so is
 * any `k:` person key or register path in a value). Lines must be in loader order (nodes, then relationships, then one Meta last) and the
 * text must end in a line feed. Throws bad_pack naming the line. Use `[...packLines(raw)]` before opening any store: nothing is half-built.
 */
export function* packLines(raw: string): Generator<PackLine> {
  if (raw.length === 0 || !raw.endsWith('\n')) throw bad('The pack is empty or does not end with a new line.');
  let at = 0;
  let n = 0;
  let last = -1;
  let metas = 0;
  while (at < raw.length) {
    const nl = raw.indexOf('\n', at);
    const text = raw.slice(at, nl);
    at = nl + 1;
    n++;
    if (text.length === 0) throw bad(`Pack line ${n} is empty.`);
    let x: unknown;
    try {
      x = JSON.parse(text);
    } catch {
      throw bad(`Pack line ${n} is not JSON.`);
    }
    if (!Array.isArray(x) || x.length !== 2 || typeof x[0] !== 'string') throw bad(`Pack line ${n} is not a [label, row] pair.`);
    const label = x[0];
    const idx = (ORDER as readonly string[]).indexOf(label);
    if (idx < 0) throw bad(`Pack line ${n} has a label the store does not have.`);
    if (idx < last) throw bad(`Pack line ${n} (${label}) is out of order.`);
    last = idx;
    if (label === 'Meta' && ++metas > 1) throw bad(`Pack line ${n}: there is more than one Meta line.`);
    const problem = check(ROW_SCHEMA[label]!, x[1], `line ${n} ${label}`);
    if (problem) throw bad(`Pack ${problem}`);
    yield [label as PackLine[0], x[1] as JsonObject];
  }
  if (metas !== 1) throw bad('The pack has no Meta line.');
  if (last !== ORDER.length - 1) throw bad('The pack does not end with its Meta line.');
}

/** Line counts per label, as the descriptor states them. */
export function countLines(lines: readonly PackLine[]): StoreCounts {
  const c: StoreCounts = { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } };
  for (const [label] of lines) {
    if ((NODE_LABELS as readonly string[]).includes(label)) c.nodes[label as NodeLabel]++;
    else if ((REL_TYPES as readonly string[]).includes(label)) c.rels[label as RelType]++;
  }
  return c;
}

// ---- pack bytes: gzip, sha ----
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** SHA-256 in plain JS. Only used where `crypto.subtle` is missing (a page that is not a secure context). */
export function sha256Plain(data: Uint8Array): string {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = data.length;
  const padded = new Uint8Array(((len + 9 + 63) >> 6) << 6);
  padded.set(data);
  padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor(len / 0x20000000), false);
  dv.setUint32(padded.length - 4, (len << 3) >>> 0, false);
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15]!;
      const b = w[i - 2]!;
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as unknown as number[] as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return [...h].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/** SHA-256 as 64 lowercase hex characters: the browser's own when it has one, else the plain JS above. */
export async function sha256Hex(data: Uint8Array): Promise<string> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (!subtle) return sha256Plain(data);
  const buf = await subtle.digest('SHA-256', data as unknown as ArrayBuffer);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Gzip bytes are inflated. Bytes without the gzip magic (a host that already removed the encoding) are returned as they are.
 * With `maxBytes`, the inflating stops (bad_pack) as soon as more than that many bytes have come out, so a bomb is never held in full.
 */
export async function gunzipIfNeeded(bytes: Uint8Array, maxBytes: number = Infinity): Promise<Uint8Array> {
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  if (typeof DecompressionStream === 'undefined') throw new RelateTabError('unsupported', null, 'This browser cannot unpack the data file.');
  const reader = new Blob([bytes as unknown as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw bad('The data file is larger than its description says.');
      }
      parts.push(value);
    }
  } catch (e) {
    if (e instanceof RelateTabError) throw e;
    throw bad('The data file is not valid gzip.');
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The raw pack text from the fetched bytes: inflate if needed, check size and sha-256 of the RAW bytes against the descriptor, decode as UTF-8. */
export async function readPack(bytes: Uint8Array, desc: Pick<TabStoreDescriptor, 'pack'>): Promise<string> {
  const raw = await gunzipIfNeeded(bytes, desc.pack.raw_bytes);
  if (raw.length !== desc.pack.raw_bytes) throw bad('The data file has a different size than its description says.');
  if ((await sha256Hex(raw)) !== desc.pack.raw_sha256) throw bad('The data file does not match its checksum.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    throw bad('The data file is not valid UTF-8.');
  }
}

// ---- the build ----
export interface LoadTexts { schema: string; load: Record<NodeLabel | RelType | 'Meta', string> }
const PREFIX_LABEL: Record<string, NodeLabel> = { c: 'Company', e: 'Entity', p: 'Person' };

/** The statements of one `// @phase NAME` block of cypher/schema.cypher, in file order (as store.py `_schema_statements`). */
export function schemaStatements(text: string, phase: string): string[] {
  let current: string | null = null;
  const lines: string[] = [];
  for (const line of text.split('\n')) {
    const s = line.trim();
    if (s.startsWith('// @phase')) { current = s.split(/\s+/).pop()!; continue; }
    if (s.startsWith('//') || current !== phase) continue;
    lines.push(line);
  }
  return lines.join('\n').split(';').map((s) => s.trim()).filter(Boolean);
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const round1 = (x: number): number => Math.round(x * 10) / 10;

function* batches<T>(rows: readonly T[], n: number): Generator<T[]> {
  for (let i = 0; i < rows.length; i += n) yield rows.slice(i, i + n);
}

/**
 * Build the store through `exec`. The lines are read to the end FIRST (a bad line throws before any statement runs), then: schema before load,
 * nodes by label in batches of LIMITS.batch with `tri` computed here for Company and Entity (null name: no vector), relationships grouped by
 * source label as store.py does, schema after load, the Meta row. An engine error stops the build with `build_failed`.
 */
export function buildStore(exec: Exec, lines: Iterable<PackLine>, texts: LoadTexts, onProgress: (p: Phase, done: number, total: number) => void): { ms: Record<string, number> } {
  const nodes: Record<NodeLabel, JsonObject[]> = { Company: [], Entity: [], Person: [] };
  const rels: Record<RelType, JsonObject[]> = { CONTROLS: [], MAYBE_SAME: [], OFFICER_OF: [] };
  let meta: JsonObject | null = null;
  for (const [label, row] of lines) {
    if (label === 'Meta') meta = row;
    else if ((NODE_LABELS as readonly string[]).includes(label)) nodes[label as NodeLabel].push(row);
    else rels[label as RelType].push(row);
  }
  if (!meta) throw bad('The pack has no Meta line.');
  const run = (text: string, params: JsonObject | null): void => {
    try {
      exec(text, params);
    } catch (e) {
      if (e instanceof RelateTabError && e.code !== 'engine_error') throw e;
      throw new RelateTabError('build_failed', null, `Building the store failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300));
    }
  };
  const ms: Record<string, number> = {};
  const T0 = now();
  const before = schemaStatements(texts.schema, 'before_load');
  const after = schemaStatements(texts.schema, 'after_load');
  const statements = before.length + after.length;
  let t0 = now();
  let stmtDone = 0;
  onProgress('index', 0, statements);
  for (const s of before) { run(s, null); onProgress('index', ++stmtDone, statements); }
  ms.index = now() - t0;

  t0 = now();
  const nodeTotal = NODE_LABELS.reduce((n, l) => n + nodes[l].length, 0);
  let nodeDone = 0;
  onProgress('nodes', 0, nodeTotal);
  for (const label of NODE_LABELS) {
    for (const chunk of batches(nodes[label], LIMITS.batch)) {
      const rows = label === 'Person' ? chunk : chunk.map((r) => ({ ...r, tri: r.name ? (triVec(norm(r.name as string)) as JsonValue) : null }));
      run(texts.load[label], { rows });
      nodeDone += chunk.length;
      onProgress('nodes', nodeDone, nodeTotal);
    }
  }
  ms.nodes = now() - t0;

  t0 = now();
  const relTotal = REL_TYPES.reduce((n, t) => n + rels[t].length, 0);
  let relDone = 0;
  onProgress('rels', 0, relTotal);
  for (const type of REL_TYPES) {
    const groups = new Map<string, JsonObject[]>();
    for (const r of rels[type]) {
      const src = PREFIX_LABEL[(r.src as string)[0]!];
      const dst = PREFIX_LABEL[(r.dst as string)[0]!];
      if (!src || !dst) throw bad(`A ${type} row has an endpoint with no known label.`);
      const text = texts.load[type].replaceAll('$$LABEL_A$$', src).replaceAll('$$LABEL_B$$', dst);
      if (!groups.has(text)) groups.set(text, []);
      groups.get(text)!.push(r);
    }
    for (const [text, group] of groups) {
      for (const chunk of batches(group, LIMITS.batch)) {
        run(text, { rows: chunk });
        relDone += chunk.length;
        onProgress('rels', relDone, relTotal);
      }
    }
  }
  ms.rels = now() - t0;

  t0 = now();
  for (const s of after) { run(s, null); onProgress('index', ++stmtDone, statements); }
  ms.index = (ms.index ?? 0) + (now() - t0);
  t0 = now();
  run(texts.load.Meta, { rows: [meta] });
  ms.meta = now() - t0;
  ms.total = now() - T0;
  for (const k of Object.keys(ms)) ms[k] = round1(ms[k]!);
  return { ms };
}

/** The node and relationship counts of the store, read back with the two helper texts (the same texts the worker allows for a fixed message). */
export function countsOf(exec: Exec): StoreCounts {
  const out: StoreCounts = { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } };
  for (const r of exec(HELPER_TEXTS.counts_nodes, null).rows) {
    const labels = r.l as string[];
    const k = r.k as number;
    for (const l of NODE_LABELS) if (labels.includes(l)) out.nodes[l] += k;
  }
  for (const r of exec(HELPER_TEXTS.counts_rels, null).rows) {
    const t = r.t as string;
    if ((REL_TYPES as readonly string[]).includes(t)) out.rels[t as RelType] += r.k as number;
  }
  return out;
}

export function sameCounts(a: StoreCounts, b: StoreCounts): boolean {
  return NODE_LABELS.every((l) => a.nodes[l] === b.nodes[l]) && REL_TYPES.every((t) => a.rels[t] === b.rels[t]);
}
