// Test-only helpers: the real relate-wasm engine in node (initSync), and a TEST-ONLY projection of a snapshot into a tab pack.
// The projection follows design note S2-wiring-design sec 1.1 (each row keeps exactly the keys its load template reads, minus the
// dropped keys, minus tri). It is written here on purpose and does not import W1's pack.mjs: a cross-check of this projection against
// W1's real pack is done by loader.test.ts (byte for byte against the example pack). Nothing in the app imports this file.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSync, RelateDb } from '@relate/relate-wasm';
import type { JsonObject } from '../../contracts/common';
import { NODE_LABELS, REL_TYPES, type PackLine, type StoreCounts } from './protocol';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, '..', '..', '..', '..');
export const TAB_DROP: Record<string, string[]> = { Company: ['district'], Entity: ['reg_number'], Person: ['reach'], CONTROLS: ['notified_on'] };

let started = false;
/** Start the wasm engine in this node process (once). */
export function startEngine(): void {
  if (started) return;
  const wasm = readFileSync(resolve(REPO, 'web', 'node_modules', '@relate', 'relate-wasm', 'relate_bg.wasm'));
  initSync({ module: wasm });
  started = true;
}
/** A new in-memory (writable) database on the real engine. */
export function memoryDb(): RelateDb {
  startEngine();
  return new RelateDb();
}

export const readRepo = (...p: string[]): string => readFileSync(join(REPO, ...p), 'utf-8');
export const loadTexts = () => ({
  schema: readRepo('cypher', 'schema.cypher'),
  load: Object.fromEntries([...NODE_LABELS, ...REL_TYPES, 'Meta'].map((k) => [k, readRepo('cypher', 'load', `${k}.cypher`)])) as Record<(typeof NODE_LABELS)[number] | (typeof REL_TYPES)[number] | 'Meta', string>,
});

/** The keys a load template reads (`r.<key>`), comments left out. */
export function loadKeys(label: string): string[] {
  const text = readRepo('cypher', 'load', `${label}.cypher`).split('\n').filter((l) => !l.trimStart().startsWith('//')).join('\n');
  return [...new Set([...text.matchAll(/\br\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1] as string))];
}

/** Keys sorted at every level, compact, as the pack file is written. */
export function sortedJson(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(sortedJson).join(',')}]`;
  if (x !== null && typeof x === 'object') {
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${sortedJson((x as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}

const jsonl = (path: string): JsonObject[] => readRepo(path).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as JsonObject);

export interface SnapshotPack {
  name: string;
  lines: PackLine[];
  raw: string;
  rawSha256: string;
  counts: StoreCounts;
  /** The snapshot rows as they are on disk, for equality checks. */
  nodes: Record<string, JsonObject[]>;
  rels: Record<string, JsonObject[]>;
  manifestSha256: string;
}

/** Project snapshots/<name> into the pack lines, the raw pack text and its sha. */
export function projectSnapshot(name: string): SnapshotPack {
  const manifestText = readRepo('snapshots', name, 'manifest.json');
  const manifest = JSON.parse(manifestText) as { name: string; kind: string; preset: string; format: string; created_at: string; officers: { source: string } };
  const manifestSha256 = createHash('sha256').update(readFileSync(join(REPO, 'snapshots', name, 'manifest.json'))).digest('hex');
  const lines: PackLine[] = [];
  const nodes: Record<string, JsonObject[]> = {};
  const rels: Record<string, JsonObject[]> = {};
  for (const label of [...NODE_LABELS, ...REL_TYPES] as const) {
    const rows = jsonl(`snapshots/${name}/${(NODE_LABELS as readonly string[]).includes(label) ? 'nodes' : 'rels'}/${label}.jsonl`);
    ((NODE_LABELS as readonly string[]).includes(label) ? nodes : rels)[label] = rows;
    const keep = loadKeys(label).filter((k) => !(TAB_DROP[label] ?? []).includes(k) && k !== 'tri');
    for (const r of rows) {
      const row: JsonObject = {};
      for (const k of keep) row[k] = Object.hasOwn(r, k) ? r[k]! : null; // as pack.mjs: a key the row lacks is written null (every key of a row def is required)
      lines.push([label, row]);
    }
  }
  lines.push(['Meta', {
    snapshot_name: manifest.name, snapshot_kind: manifest.kind, preset: manifest.preset, manifest_sha256: manifestSha256, format: manifest.format,
    built_at: manifest.created_at, relate_version: '1.0.1', officers_source: manifest.officers.source,
  }]);
  const raw = lines.map((l) => `${sortedJson(l)}\n`).join('');
  const counts: StoreCounts = {
    nodes: Object.fromEntries(NODE_LABELS.map((l) => [l, nodes[l]!.length])) as StoreCounts['nodes'],
    rels: Object.fromEntries(REL_TYPES.map((l) => [l, rels[l]!.length])) as StoreCounts['rels'],
  };
  return { name, lines, raw, rawSha256: createHash('sha256').update(raw).digest('hex'), counts, nodes, rels, manifestSha256 };
}

// ---- the two small worlds of the template goldens: the page graph shape (nodes with label, text, sub; edges with id, lo, hi) ----
export interface PageGraph {
  nodes: { id: string; label: string; text: string; sub: string | null }[];
  edges: { id: string; type: string; src: string; dst: string; lo: number | null; hi: number | null }[];
}
const UK_NATIONS = new Set(['united kingdom', 'uk', 'great britain', 'england', 'scotland', 'wales', 'northern ireland']);
const CROWN = new Set(['jersey', 'guernsey', 'isle of man', 'gibraltar', 'cayman islands', 'bermuda', 'british virgin islands']);
const countryOf = (sub: string | null): string | null => (sub && sub.includes(',') ? sub.split(',').slice(1).join(',').trim() : null);
const klass = (c: string | null): string => {
  const k = (c ?? '').toLowerCase();
  return UK_NATIONS.has(k) ? 'uk' : CROWN.has(k) ? 'cd_ot' : k ? 'foreign' : 'unknown';
};

/** Port of build_db in tests/test_relate_templates.py: one page graph loaded into an in-memory Relate. */
export function buildGraphWorld(graph: PageGraph): RelateDb {
  const db = memoryDb();
  const run = (text: string, params: JsonObject): void => {
    const env = JSON.parse(db.execute(text, JSON.stringify(params))) as { error: string | null };
    if (env.error) throw new Error(`${env.error} :: ${text}`);
  };
  for (const label of NODE_LABELS) run(`CREATE INDEX ${label.toLowerCase()}_id FOR (n:${label}) ON (n.id)`, {});
  const labelOf = new Map<string, string>();
  for (const n of graph.nodes) {
    labelOf.set(n.id, n.label);
    if (n.label === 'Company') run('CREATE (:Company {id: $id, number: $num, name: $name})', { id: n.id, num: n.sub, name: n.text });
    else if (n.label === 'Entity') {
      const c = countryOf(n.sub);
      run('CREATE (:Entity {id: $id, name: $name, country: $c, country_class: $k})', { id: n.id, name: n.text, c, k: klass(c) });
    } else run('CREATE (:Person {id: $id, display: $name})', { id: n.id, name: n.text });
  }
  for (const e of graph.edges) {
    if (e.type !== 'CONTROLS') continue;
    run(`MATCH (a:${labelOf.get(e.src)} {id: $a}), (b:Company {id: $b}) CREATE (a)-[:CONTROLS {id: $id, lo: $lo, hi: $hi}]->(b)`, { a: e.src, b: e.dst, id: e.id, lo: e.lo, hi: e.hi });
  }
  return db;
}

// deriveTemplate moved into production code (R2 W5b, RELATE-DESIGN sec 2.2): the tab engine shapes Relate's rows with it. Re-exported, unchanged.
export { deriveTemplate, type Derived } from '../../relate/derive';
