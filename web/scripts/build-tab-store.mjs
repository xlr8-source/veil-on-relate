#!/usr/bin/env node
// Export the native demo store to the tab pack the browser loads into Relate. Tiny tests may use snapshot rows.
//
//   node web/scripts/build-tab-store.mjs --dataset demo|tiny [--snapshot DIR] [--out DIR] [--database FILE.rl]
//
// Reads snapshots/<dataset>/ (or --snapshot) and writes <out>/tab-store.json (descriptor) and <out>/store-<12 hex>.jsonl.gz
// (default out: web/public/data/<dataset>). "tiny" is a test fixture: it says dataset "demo" in the descriptor and needs
// an explicit --out, so it can never land in the site's data folder by accident.
//
// Gate: verify-public (verifyPublic from build-data.mjs) runs FIRST, then every pack line is checked (no k: id, no register path,
// no birth key, counts equal the manifest, size caps). Any failure exits 1 and writes nothing. The builder prints counts, sizes and
// file names only. The rules live in web/src/core/relate/pack.mjs.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PackError, buildTabStore } from '../src/core/relate/pack.mjs';
import { GateError, verifyPublic } from './build-data.mjs';
import { readDemoStore } from './demo-store.mjs';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = resolve(WEB, '..');
/** Snapshot folder name to descriptor dataset. */
const DATASET_OF = { demo: 'demo', tiny: 'demo' };

function fail(message) {
  process.stderr.write(`build-tab-store: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => (i + 1 < argv.length ? argv[++i] : fail(`${a} needs a value`));
    if (a === '--dataset') o.name = take();
    else if (a === '--snapshot') o.snapshot = resolve(take());
    else if (a === '--out') o.out = resolve(take());
    else if (a === '--database') o.database = resolve(take());
    else fail(`unknown option ${a}`);
  }
  if (!o.name) fail('--dataset demo|tiny is required');
  if (!Object.hasOwn(DATASET_OF, o.name)) fail(`unknown dataset, use one of ${Object.keys(DATASET_OF).join(', ')}`);
  if (o.name === 'tiny' && !o.out) fail('tiny is a test fixture: give --out DIR');
  return o;
}

const o = parseArgs(process.argv.slice(2));
const snapshotDir = o.snapshot ?? join(REPO, 'snapshots', o.name);
if (!existsSync(join(snapshotDir, 'manifest.json'))) fail(`no snapshot at ${snapshotDir} (manifest.json missing)`);
const outDir = o.out ?? join(WEB, 'public', 'data', o.name);
try {
  const database = o.database ?? (o.name === 'demo' ? join(WEB, 'public', 'data', 'demo', 'relate-demo.rl') : null);
  const read = database ? () => readDemoStore(database, snapshotDir, REPO) : undefined;
  const b = buildTabStore({ snapshotDir, outDir, dataset: DATASET_OF[o.name], repoRoot: REPO, verify: verifyPublic, read });
  const { nodes, rels } = b.descriptor.counts;
  const n = Object.values(nodes).reduce((a, c) => a + c, 0);
  const r = Object.values(rels).reduce((a, c) => a + c, 0);
  console.log(`wrote ${outDir}: ${n} nodes, ${r} rels`);
  console.log(`${b.descriptor.pack.path}: raw ${b.descriptor.pack.raw_bytes} B, gz ${b.descriptor.pack.gz_bytes} B; tab-store.json ${Buffer.byteLength(b.descriptorText)} B`);
} catch (e) {
  if (e instanceof GateError || e instanceof PackError) fail(e.message);
  throw e;
}
