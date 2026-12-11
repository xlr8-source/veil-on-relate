#!/usr/bin/env node
// `make pack DB=his.rl` (17c route 1): read a Relate .rl with the Relate CLI (read-only open, the official route) and write the tab pack the
// "Upload your .rl file" button takes: one file, store-<12 hex>.jsonl.gz, in a set folder (default data/packs, or PACK_DIR). The name is printed.
//
//   node web/scripts/make-pack.mjs --database FILE.rl [--out DIR]
//
// Order: (1) the plain schema check, with the table and words the page uses (web/src/byod/schemaCheck.mjs); a difference is printed as
// sentences and the script stops, nothing written; (2) read the rows with the same projection the demo pack uses; (3) the same pack
// rules and bytes as web/src/core/relate/pack.mjs (keys sorted, compact JSON, gzip level 9, OS byte 3), so the demo .rl gives the shipped
// pack byte for byte (tests/test_make_pack.py). Never prints a stack, never leaves a half-written file. Nothing is sent anywhere.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { CAPS, NODE_LABELS, PackError, REL_TYPES, checkPack, projectionKeys } from '../src/core/relate/pack.mjs';
import { SCHEMA_TABLE, checkSchema } from '../src/byod/schemaCheck.mjs';
import { queryDemoStore } from './demo-store.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A message meant for the person at the terminal. */
export class PlainError extends Error {}

const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const sortKeys = (x) => {
  if (Array.isArray(x)) return x.map(sortKeys);
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])]));
  return x;
};
const lineOf = (label, row) => JSON.stringify([label, sortKeys(row)]);

function reader(database) {
  return (text) => {
    try {
      return queryDemoStore(database, text);
    } catch {
      throw new PlainError(`The Relate CLI could not read ${database}. Check that it is a Relate .rl file made with the same Relate version, and RELATE_CLI.`);
    }
  };
}

/** What the database holds, for the table's labels and link types only: row count and property names. */
export function factsFromDatabase(query) {
  const facts = { nodes: {}, links: {} };
  for (const label of Object.keys(SCHEMA_TABLE.nodes)) {
    const count = query(`MATCH (n:${label}) RETURN count(n) AS c`)[0]?.c ?? 0;
    facts.nodes[label] = { count, keys: count ? query(`MATCH (n:${label}) UNWIND keys(n) AS k RETURN DISTINCT k AS k`).map((r) => r.k).sort() : [] };
  }
  for (const type of Object.keys(SCHEMA_TABLE.links)) {
    const count = query(`MATCH ()-[r:${type}]->() RETURN count(r) AS c`)[0]?.c ?? 0;
    facts.links[type] = { count, keys: count ? query(`MATCH ()-[r:${type}]->() UNWIND keys(r) AS k RETURN DISTINCT k AS k`).map((r) => r.k).sort() : [] };
  }
  return facts;
}

/** Read the .rl and build the pack in memory. Throws PlainError (the schema differences, one sentence per line) before reading any row. */
export function packFromDatabase(database, repoRoot = REPO) {
  const query = reader(database);
  const differences = checkSchema(factsFromDatabase(query));
  if (differences.length) throw new PlainError(`This file does not have the schema Explore needs:\n${differences.map((d) => `  - ${d}`).join('\n')}`);

  const proj = projectionKeys(repoRoot);
  const rows = {};
  for (const label of NODE_LABELS) rows[label] = query(`MATCH (n:${label}) RETURN ${proj[label].map((k) => `n.${k} AS ${k}`).join(', ')} ORDER BY id`);
  for (const type of REL_TYPES) {
    const props = proj[type].filter((k) => k !== 'src' && k !== 'dst').map((k) => `r.${k} AS ${k}`);
    rows[type] = query(`MATCH (a)-[r:${type}]->(b) RETURN a.id AS src, b.id AS dst${props.length ? ', ' : ''}${props.join(', ')} ORDER BY id`);
  }
  const metas = query(`MATCH (m:Meta) RETURN ${proj.Meta.map((k) => `m.${k} AS ${k}`).join(', ')}`);
  if (metas.length !== 1) throw new PlainError(`This file must have exactly one Meta node and it has ${metas.length}.`);
  const meta = metas[0];
  for (const [k, v] of Object.entries(meta)) if (typeof v !== 'string') throw new PlainError(`The Meta node has no text value for ${k}.`);

  const lines = [];
  for (const label of [...NODE_LABELS, ...REL_TYPES]) {
    for (const r of rows[label]) {
      const kept = {};
      for (const k of proj[label]) kept[k] = Object.hasOwn(r, k) ? r[k] : null;
      lines.push([label, kept]);
    }
  }
  // the truth for the counts is a separate count query, so a short read is caught
  const counts = { nodes: {}, rels: {} };
  for (const l of NODE_LABELS) counts.nodes[l] = query(`MATCH (n:${l}) RETURN count(n) AS c`)[0].c;
  for (const t of REL_TYPES) counts.rels[t] = query(`MATCH ()-[r:${t}]->() RETURN count(r) AS c`)[0].c;
  try {
    checkPack([...lines, ['Meta', meta]], { counts });
  } catch (e) {
    if (e instanceof PackError) throw new PlainError(`This file cannot be shared as a pack: ${e.message}.`);
    throw e;
  }
  const raw = Buffer.from([...lines.map(([l, r]) => lineOf(l, r)), lineOf('Meta', meta)].join('\n') + '\n', 'utf-8');
  if (raw.length > CAPS.rawBytes) throw new PlainError(`This file is too big for the tab: its pack would be ${raw.length} bytes and the limit is ${CAPS.rawBytes}.`);
  const gz = gzipSync(raw, { level: 9 });
  gz[9] = 3; // the OS byte: the same on every platform
  if (gz.length > CAPS.gzBytes) throw new PlainError(`This file is too big for the tab: its pack would be ${gz.length} bytes compressed and the limit is ${CAPS.gzBytes}.`);
  return { name: `store-${sha256(raw).slice(0, 12)}.jsonl.gz`, gz, counts, rawBytes: raw.length };
}

/** Write the pack to `outDir` through a temp name and a rename. Other files in the folder are left alone. */
export function writePackFile(outDir, built) {
  mkdirSync(outDir, { recursive: true });
  const tmp = join(outDir, `.${built.name}.tmp`);
  try {
    writeFileSync(tmp, built.gz);
    renameSync(tmp, join(outDir, built.name));
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return join(outDir, built.name);
}

function main(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--database' && i + 1 < argv.length) o.database = resolve(argv[++i]);
    else if (argv[i] === '--out' && i + 1 < argv.length) o.out = resolve(argv[++i]);
    else throw new PlainError(`Unknown option ${argv[i]}. usage: make pack DB=<file.rl>`);
  }
  if (!o.database) throw new PlainError('usage: make pack DB=<file.rl>  (optional: PACK_DIR=<folder>, default data/packs)');
  if (!existsSync(o.database)) throw new PlainError(`There is no file at ${o.database}.`);
  process.env.DO_NOT_TRACK = '1';
  const built = packFromDatabase(o.database);
  const path = writePackFile(o.out ?? join(REPO, 'data', 'packs'), built);
  const n = Object.values(built.counts.nodes).reduce((a, c) => a + c, 0);
  const r = Object.values(built.counts.rels).reduce((a, c) => a + c, 0);
  console.log(`Wrote ${built.name} (${built.gz.length} bytes, ${n} nodes, ${r} links)`);
  console.log(`In ${dirname(path)}`);
  console.log('Open it with the "Upload your .rl file" button on Explore. It is read in your tab and goes nowhere else.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`make pack: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exit(e instanceof PlainError ? 1 : 2);
  }
}
