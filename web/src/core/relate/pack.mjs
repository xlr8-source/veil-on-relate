// S2-W1: the tab pack builder (design note S2-wiring-design sec 1.1). Pure Node, no dependency, never imported by the app bundle.
//
// A tab pack is what the tab loads into its own Relate store: one gzip file of JSON lines, `[label, row]`, plus a small
// descriptor (tab-store.json). The demo uses rows exported from the native .rl. Tests can use snapshot rows directly.
//
//   projection  each row keeps EXACTLY the keys its load template reads (`r.<key>` in cypher/load/<label>.cypher),
//               minus TAB_DROP, minus `tri` (the tab computes it).
//   lines       loader order Company, Entity, Person, CONTROLS, MAYBE_SAME, OFFICER_OF, then one Meta line. Rows keep the snapshot order.
//   bytes       keys sorted, compact JSON, LF, one final LF. The same snapshot gives the same bytes. The sha256 of the raw bytes is in the file name.
//   gate        buildTabStore calls the injected `verify` (verifyPublic) FIRST, then checkPack on every line. Any failure throws and
//               nothing is written. Messages name labels and keys, never a value.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

/** Keys the tab never receives (note sec 1.1). They are listed in the descriptor as `dropped`. */
export const TAB_DROP = Object.freeze({
  Company: Object.freeze(['district']),
  Entity: Object.freeze(['reg_number']),
  // Nationality and country_of_residence ship (owner call on #624, D-56): the demo data is fictional and the 36 protected persons of the demo have
  // neither field, so no protected person gains anything. Only the cross-company reach key stays out.
  Person: Object.freeze(['reach']),
  CONTROLS: Object.freeze(['notified_on']),
});
/** Hard caps (note sec 1.1, PAGES-ARCH Q11): raw pack 8 MiB, gz pack 2 MiB, every built file 25 MiB. */
export const CAPS = Object.freeze({ rawBytes: 8 * 1024 * 1024, gzBytes: 2 * 1024 * 1024, fileBytes: 25 * 1024 * 1024 });

export const NODE_LABELS = ['Company', 'Entity', 'Person'];
export const REL_TYPES = ['CONTROLS', 'MAYBE_SAME', 'OFFICER_OF'];
export const FORMAT = 'ubograph-tab-store/1';
/** Descriptor datasets, and which dataset a snapshot folder stands for ("tiny" is a test fixture and says "demo"). */
export const DATASETS = ['demo'];

const FORBIDDEN_TEXT = [/k:[a-z2-7]{26}/, /\/officers\//, /\/persons-with-significant-control\//];
// Key names refused anywhere in a row (nested too). BIRTH_KEY: birth, dob, born, month, year in any spelling.
// FORBIDDEN_KEYS: the exact key names src/ubograph/privacy.py forbids on a Person (a test reads that file and keeps this list in step).
// `name` is the register's company or entity name on Company and Entity rows, so it is refused on every other label only.
const BIRTH_KEY = /birth|dob|born|month|year/i;
const FORBIDDEN_KEYS = new Set(['date_of_birth', 'dob', 'birth', 'address', 'occupation', 'forename', 'surname', 'title', 'links', 'snippet', 'description', 'kind_of_person']);
const NAME_OK = new Set(['Company', 'Entity']);
const TIMESTAMP = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$/;
const sha256 = (b) => createHash('sha256').update(b).digest('hex');

/** Thrown for every refusal. The message never holds a row value. */
export class PackError extends Error {}

/** Keys each load template reads: `r.<key>` outside `//` comments. Sorted. Includes Meta. */
export function loadKeys(repoRoot) {
  const out = {};
  for (const label of [...NODE_LABELS, ...REL_TYPES, 'Meta']) {
    const text = readFileSync(join(repoRoot, 'cypher', 'load', `${label}.cypher`), 'utf-8')
      .split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
    out[label] = [...new Set([...text.matchAll(/\br\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]))].sort();
  }
  return out;
}

/** The keys that ship per label: template keys minus TAB_DROP minus tri. Sorted. Meta keeps all of its keys. */
export function projectionKeys(repoRoot) {
  const all = loadKeys(repoRoot);
  const out = {};
  for (const [label, keys] of Object.entries(all)) {
    const drop = new Set(label === 'Meta' ? [] : [...(TAB_DROP[label] ?? []), 'tri']);
    out[label] = keys.filter((k) => !drop.has(k));
  }
  return out;
}

const sortKeys = (x) => {
  if (Array.isArray(x)) return x.map(sortKeys);
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])]));
  return x;
};
const lineOf = (label, row) => JSON.stringify([label, sortKeys(row)]);

function readRows(snapshotDir, entry) {
  const buf = readFileSync(join(snapshotDir, entry.path));
  const text = (entry.path.endsWith('.gz') ? gunzipSync(buf) : buf).toString('utf-8');
  return text.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
}

function keysOf(x, depth = 0) {
  if (depth > 8 || x === null || typeof x !== 'object') return [];
  if (Array.isArray(x)) return x.flatMap((v) => keysOf(v, depth + 1));
  return Object.entries(x).flatMap(([k, v]) => [k, ...keysOf(v, depth + 1)]);
}

/**
 * Check every projected line, fail closed. `lines` is [label, row][], with or without the Meta line (Meta gets the same key and text
 * rules and is not counted); `manifest.counts` is the truth. Throws PackError (label and key named, never a value).
 */
export function checkPack(lines, manifest) {
  const seen = { Company: 0, Entity: 0, Person: 0, CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 };
  for (const [label, row] of lines) {
    if (label === 'Meta') {
      for (const k of ['reach', 'tri']) if (Object.hasOwn(row, k)) throw new PackError(`Meta row carries the dropped key ${k}`);
      for (const k of keysOf(row)) if (BIRTH_KEY.test(k) || FORBIDDEN_KEYS.has(k)) throw new PackError(`Meta row carries a forbidden key (${k})`);
      const text = JSON.stringify(row);
      for (const re of FORBIDDEN_TEXT) if (re.test(text)) throw new PackError(`Meta row holds a value that matches ${re.source}`);
      continue;
    }
    if (!(label in seen)) throw new PackError(`unknown label ${JSON.stringify(String(label).slice(0, 20))}`);
    seen[label]++;
    for (const k of ['reach', 'tri', ...(TAB_DROP[label] ?? [])]) {
      if (Object.hasOwn(row, k)) throw new PackError(`${label} row carries the dropped key ${k}`);
    }
    for (const k of keysOf(row)) {
      if (BIRTH_KEY.test(k)) throw new PackError(`${label} row carries a birth key`);
      if (FORBIDDEN_KEYS.has(k) || (k === 'name' && !NAME_OK.has(label))) throw new PackError(`${label} row carries a forbidden key (${k})`);
    }
    const text = JSON.stringify(row);
    for (const re of FORBIDDEN_TEXT) if (re.test(text)) throw new PackError(`${label} row holds a value that matches ${re.source}`);
  }
  const want = manifest.counts;
  for (const label of NODE_LABELS) if (seen[label] !== want.nodes?.[label]) throw new PackError(`count of ${label} nodes is ${seen[label]}, the manifest says ${want.nodes?.[label]}`);
  for (const label of REL_TYPES) if (seen[label] !== want.rels?.[label]) throw new PackError(`count of ${label} rels is ${seen[label]}, the manifest says ${want.rels?.[label]}`);
}

/** The relate-wasm version the tab runs: the exact pin in web/package.json. */
function relateVersion(repoRoot) {
  const v = JSON.parse(readFileSync(join(repoRoot, 'web', 'package.json'), 'utf-8')).dependencies?.['@relate/relate-wasm'];
  if (typeof v !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(v)) throw new PackError('web/package.json does not pin @relate/relate-wasm to an exact version');
  return v;
}

/**
 * Build the pack in memory. No verify-public here (buildTabStore does that first) and nothing is written.
 * @param {{ snapshotDir: string, dataset: 'demo', repoRoot: string, rows?: Record<string, Record<string, unknown>[]>, caps?: Partial<typeof CAPS> }} o
 */
export function buildPack(o) {
  const caps = { ...CAPS, ...(o.caps ?? {}) };
  if (!DATASETS.includes(o.dataset)) throw new PackError(`dataset must be one of ${DATASETS.join(', ')}`);
  const manifestBytes = readFileSync(join(o.snapshotDir, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes.toString('utf-8'));
  if (manifest.format !== 'ubograph-snapshot/1') throw new PackError('the manifest is not ubograph-snapshot/1');
  if (typeof manifest.created_at !== 'string' || !TIMESTAMP.test(manifest.created_at)) throw new PackError('manifest created_at must be yyyy-mm-ddThh:mm:ssZ with no milliseconds');
  const manifestSha = sha256(manifestBytes);
  const relate = relateVersion(o.repoRoot);
  const proj = projectionKeys(o.repoRoot);

  const lines = [];
  for (const label of [...NODE_LABELS, ...REL_TYPES]) {
    const entries = (manifest.files ?? []).filter((f) => f.label === label);
    if (entries.length !== 1) throw new PackError(`the manifest lists ${entries.length} files for ${label}, expected 1`);
    const rows = o.rows ? o.rows[label] : readRows(o.snapshotDir, entries[0]);
    if (rows.length !== entries[0].rows) throw new PackError(`${label} file has ${rows.length} rows, the manifest says ${entries[0].rows}`);
    for (const r of rows) {
      const kept = {};
      // A key the row lacks is written as null, never left out: the schema marks every key of a row def required.
      for (const k of proj[label]) kept[k] = Object.hasOwn(r, k) ? r[k] : null;
      lines.push([label, kept]);
    }
  }
  checkPack(lines, manifest);

  const meta = {
    snapshot_name: manifest.name, snapshot_kind: manifest.kind, preset: manifest.preset, manifest_sha256: manifestSha,
    format: manifest.format, built_at: manifest.created_at, relate_version: relate, officers_source: manifest.officers?.source,
  };
  if (Object.keys(meta).sort().join() !== proj.Meta.join()) throw new PackError('the Meta line does not have the keys Meta.cypher reads');
  for (const [k, v] of Object.entries(meta)) if (typeof v !== 'string') throw new PackError(`manifest has no text value for Meta ${k}`);
  checkPack([...lines, ['Meta', meta]], manifest);
  const raw = Buffer.from([...lines.map(([l, r]) => lineOf(l, r)), lineOf('Meta', meta)].join('\n') + '\n', 'utf-8');
  if (raw.length > caps.rawBytes) throw new PackError(`the raw pack is ${raw.length} bytes, over the cap of ${caps.rawBytes}`);
  const gz = gzipSync(raw, { level: 9 });
  gz[9] = 3; // the OS byte: the same on every platform, so the bytes are
  if (gz.length > caps.gzBytes) throw new PackError(`the gz pack is ${gz.length} bytes, over the cap of ${caps.gzBytes}`);

  const rawSha = sha256(raw);
  const count = (labels) => Object.fromEntries(labels.map((l) => [l, lines.filter((x) => x[0] === l).length]));
  const descriptor = {
    format: FORMAT, dataset: o.dataset, manifest_sha256: manifestSha, created_at: manifest.created_at, relate,
    pack: { path: `store-${rawSha.slice(0, 12)}.jsonl.gz`, raw_sha256: rawSha, raw_bytes: raw.length, gz_bytes: gz.length },
    counts: { nodes: count(NODE_LABELS), rels: count(REL_TYPES) },
    dropped: Object.fromEntries(Object.entries(TAB_DROP).map(([k, v]) => [k, [...v]])),
  };
  const descriptorText = JSON.stringify(descriptor, null, 2) + '\n';
  for (const [what, n] of [['raw pack', raw.length], ['gz pack', gz.length], ['descriptor', descriptorText.length]]) {
    if (n > caps.fileBytes) throw new PackError(`the ${what} is ${n} bytes, over the file cap of ${caps.fileBytes}`);
  }
  return { raw, gz, descriptor, descriptorText };
}

const STORE_FILE = /^store-[0-9a-f]{12}\.jsonl\.gz$/;

/**
 * Write a built pack to outDir: pack file first, descriptor last (so the descriptor never points at a missing file), then
 * remove older store-*.jsonl.gz files of that folder. Each file goes through a temp name and a rename.
 */
export function writePack(outDir, built) {
  mkdirSync(outDir, { recursive: true });
  const put = (name, data) => {
    const tmp = join(outDir, `.${name}.tmp`);
    try {
      writeFileSync(tmp, data);
      renameSync(tmp, join(outDir, name));
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  };
  put(built.descriptor.pack.path, built.gz);
  put('tab-store.json', built.descriptorText);
  for (const f of readdirSync(outDir)) if (STORE_FILE.test(f) && f !== built.descriptor.pack.path) rmSync(join(outDir, f));
}

/**
 * The whole job: verify-public first, then build and check, then write. Anything thrown means nothing was written.
 * @param {{ snapshotDir: string, outDir: string, dataset: 'demo', repoRoot: string, verify: (dir: string) => void, read?: () => Record<string, Record<string, unknown>[]>, caps?: Partial<typeof CAPS> }} o
 */
export function buildTabStore(o) {
  if (typeof o.verify !== 'function') throw new PackError('a verify function is required: the pack is never built without verify-public');
  o.verify(o.snapshotDir);
  const built = buildPack({ ...o, rows: o.read?.() });
  writePack(o.outDir, built);
  return built;
}
