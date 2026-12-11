#!/usr/bin/env node
// Relate demo bundle to web data. Exports the demo .rl and writes web/public/data/demo/graph.json
// (GraphData: node chips, edge chips, an integer layout) and meta.json (counts, layout sha). No clock, no randomness: the same
// database gives byte-identical files. Other snapshots use their JSONL rows directly.
//
//   node scripts/build-data.mjs [snapshotDir] [outDir]
//   snapshotDir defaults to snapshots/demo at the repo root; outDir to web/public/data/<snapshot name>.
//
// Gate (S1-country review N1): before anything is built or written, the snapshot goes through the Python `ubograph verify-public`
// (the one definition of the public-data rules, country vocabulary included; nothing of it is repeated here). It is run as
//   <python> -m ubograph.cli verify-public <snapshotDir>     with PYTHONPATH=<repo>/src in front of any PYTHONPATH already set.
// <python> is $UBOGRAPH_PYTHON when set, else <repo>/.venv/bin/python when it exists, else `python3`. The build goes ahead only on
// exit 0 and a first output line starting "verify-public: ok". Anything else stops it with a non-zero exit and no output file,
// including a missing interpreter, a missing package, a timeout or output that is not understood (fail closed). The message gives
// verify-public's own lines (they name the field, never the value) and never Python's error text.
//
// The view keeps company-to-company and company-to-its-own-persons links (CONTROLS and OFFICER_OF). MAYBE_SAME links are a
// matching hint, not a fact of the register, and are left out. A person is shown by its display ("Jane D.") only: no other name
// field and no birth field is ever read, so none can ship.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { graphEdge, graphNode } from '../src/graph/chips.mjs';
import { computeLayout, layoutSha } from '../src/graph/layout.mjs';
import { readDemoStore } from './demo-store.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, '..');
const REPO = resolve(WEB, '..');
const DEMO_DB = join(WEB, 'public', 'data', 'demo', 'relate-demo.rl');

const readJsonl = (path) =>
  existsSync(path)
    ? readFileSync(path, 'utf-8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
    : [];

/** Thrown when the snapshot did not pass verify-public, or verify-public could not be run. Nothing has been written. */
export class GateError extends Error {}

/** The interpreter the gate uses: $UBOGRAPH_PYTHON, else the repo's .venv, else python3. */
export function gatePython() {
  if (process.env.UBOGRAPH_PYTHON) return process.env.UBOGRAPH_PYTHON;
  const venv = join(REPO, '.venv', 'bin', 'python');
  return existsSync(venv) ? venv : 'python3';
}

/**
 * Run `ubograph verify-public` on the snapshot; return normally only on "ok", otherwise throw GateError.
 * @param {string} snapshotDir
 */
export function verifyPublic(snapshotDir) {
  const py = gatePython();
  const pythonPath = [join(REPO, 'src'), process.env.PYTHONPATH].filter(Boolean).join(delimiter);
  const r = spawnSync(py, ['-m', 'ubograph.cli', 'verify-public', snapshotDir], {
    encoding: 'utf-8',
    timeout: 120_000,
    env: { ...process.env, PYTHONPATH: pythonPath },
  });
  const out = typeof r.stdout === 'string' ? r.stdout : '';
  if (r.error || r.status === null) {
    throw new GateError(`verify-public could not run (${r.error ? r.error.code ?? 'error' : `signal ${r.signal}`}); nothing was built. Set UBOGRAPH_PYTHON to a Python that has the ubograph package on PYTHONPATH=${join(REPO, 'src')}`);
  }
  if (r.status === 0 && out.startsWith('verify-public: ok')) return;
  if (r.status === 1 && out.startsWith('verify-public: ')) {
    throw new GateError(`the snapshot did not pass verify-public; nothing was built.\n${out.trimEnd()}`);
  }
  throw new GateError(`verify-public could not run (exit ${r.status}, output not understood); nothing was built. Run it by hand: PYTHONPATH=${join(REPO, 'src')} ${py} -m ubograph.cli verify-public <snapshot>`);
}

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * @param {string} snapshotDir
 * @param {{ iterations?: number, database?: string }} [opts]
 */
export function buildGraphData(snapshotDir, opts = {}) {
  const manifestText = readFileSync(join(snapshotDir, 'manifest.json'), 'utf-8');
  const manifest = JSON.parse(manifestText);
  const words = JSON.parse(readFileSync(join(REPO, 'contracts', 'ui_text.json'), 'utf-8')).bands;
  const database = opts.database ?? (manifest.name === 'demo' ? DEMO_DB : null);
  const exported = database ? readDemoStore(database, snapshotDir, REPO) : null;
  const rows = (dir, kind) => (exported ? exported[kind] : readJsonl(join(snapshotDir, dir, `${kind}.jsonl`))).sort(byId);
  const nodes = [];
  for (const label of ['Company', 'Entity', 'Person']) {
    for (const row of rows('nodes', label)) nodes.push(graphNode(label, row));
  }
  const known = new Set(nodes.map((n) => n.id));

  const edges = [];
  for (const type of ['CONTROLS', 'OFFICER_OF']) {
    for (const row of rows('rels', type)) {
      if (known.has(row.src) && known.has(row.dst)) edges.push(graphEdge(type, row, words));
    }
  }

  const layout = computeLayout(nodes.map((n) => n.id), edges.map((e) => [e.src, e.dst]), { iterations: opts.iterations ?? 400 });
  const count = (label) => nodes.filter((n) => n.label === label).length;
  const meta = {
    format: 'ubograph-web-graph/1',
    snapshot: { name: manifest.name ?? null, kind: manifest.kind ?? null, manifest_sha256: createHash('sha256').update(manifestText).digest('hex') },
    counts: { nodes: nodes.length, edges: edges.length, companies: count('Company'), entities: count('Entity'), persons: count('Person') },
    layout: { algorithm: 'forceatlas2 (graphology-layout-forceatlas2), start from fnv1a of the node id', iterations: opts.iterations ?? 400, sha256: layoutSha(layout) },
  };
  return { graph: { nodes, edges, layout }, meta };
}

export function writeGraphData(snapshotDir, outDir, opts = {}) {
  verifyPublic(snapshotDir); // before any read of the rows and before the output folder exists
  const { graph, meta } = buildGraphData(snapshotDir, opts);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'graph.json'), JSON.stringify(graph) + '\n');
  const metaPath = join(outDir, 'meta.json');
  if (existsSync(metaPath)) {
    const previous = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (previous.snapshot?.manifest_sha256 === meta.snapshot.manifest_sha256 && previous.download) meta.download = previous.download;
  }
  writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n');
  return meta;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const snapshotDir = resolve(process.argv[2] ?? join(REPO, 'snapshots', 'demo'));
  if (!existsSync(join(snapshotDir, 'manifest.json'))) {
    console.error(`no snapshot at ${snapshotDir} (manifest.json missing)`);
    process.exit(2);
  }
  const name = JSON.parse(readFileSync(join(snapshotDir, 'manifest.json'), 'utf-8')).name ?? 'snapshot';
  const outDir = resolve(process.argv[3] ?? join(WEB, 'public', 'data', name));
  let meta;
  try {
    meta = writeGraphData(snapshotDir, outDir, { database: process.argv[4] ? resolve(process.argv[4]) : undefined });
  } catch (e) {
    if (!(e instanceof GateError)) throw e;
    console.error(`build-data: ${e.message}`);
    process.exit(1);
  }
  console.log(`wrote ${outDir}: ${meta.counts.nodes} nodes, ${meta.counts.edges} edges, layout ${meta.layout.sha256.slice(0, 12)}`);
}
