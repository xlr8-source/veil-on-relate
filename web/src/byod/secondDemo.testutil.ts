// Test-only: the second invented world's Relate file (samples/second-demo.rl) opened the way the owner opens it, and a real tab runtime on it.
// `make pack` reads the file with the Relate CLI (the route `pack` of web/scripts/make-pack.mjs); its pack goes into a real relate-wasm store in node,
// and the real tab runtime (planFixed, the fixed-text wall) answers on that store, as the page's does. Nothing in the app imports this file.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { JsonObject } from '../contracts/common';
import { execOne } from '../core/relate/exec';
import { buildStore, countsOf, packLines } from '../core/relate/loader';
import { REPO, loadTexts, memoryDb } from '../core/relate/nodeEngine.testutil';
import { LIMITS, type PackLine, type StoreCounts, type StoreInfo } from '../core/relate/protocol';
import { realTab } from '../relate/tabEngine.testutil';
import { readJsonBundle } from './rlBundle';

export const SECOND_RL = resolve(REPO, 'samples', 'second-demo.rl');
export const DEMO_RL = resolve(REPO, 'web', 'public', 'data', 'demo', 'relate-demo.rl');
export const SMALL_RL = resolve(REPO, 'tests', 'fixtures', 'byod', 'small.rl');

const CLI = process.env.RELATE_CLI || 'relate';
const NODES = ['Company', 'Entity', 'Person'] as const;
const LINKS = ['CONTROLS', 'MAYBE_SAME', 'OFFICER_OF'] as const;

/** The file's own counts, from the Relate CLI (read-only). */
export function relateCounts(database: string): StoreCounts {
  const one = (text: string): number => {
    const out = execFileSync(CLI, ['--database', database, '--read-only', '--jsonl', '-c', text], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } });
    return (JSON.parse(out.trim()) as { c: number }).c;
  };
  return {
    nodes: Object.fromEntries(NODES.map((l) => [l, one(`MATCH (n:${l}) RETURN count(n) AS c`)])) as StoreCounts['nodes'],
    rels: Object.fromEntries(LINKS.map((t) => [t, one(`MATCH ()-[r:${t}]->() RETURN count(r) AS c`)])) as StoreCounts['rels'],
  };
}

/** `make pack DB=<file>` (its node script): the pack file it writes, read back as the text the tab loads. */
export function packOf(database: string): { raw: string; sha: string } {
  const out = mkdtempSync(join(tmpdir(), 'second-pack-'));
  execFileSync('node', [resolve(REPO, 'web', 'scripts', 'make-pack.mjs'), '--database', database, '--out', out], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } });
  const [name] = readdirSync(out).filter((f) => f.endsWith('.jsonl.gz'));
  const raw = gunzipSync(readFileSync(join(out, name!))).toString('utf-8');
  return { raw, sha: createHash('sha256').update(raw).digest('hex') };
}

/** A real tab runtime, read-only mode, on a store built from the pack of any .rl file. `counts` is what the worker would report for the opened store. */
export async function openRl(database: string) {
  const { raw, sha } = packOf(database);
  const db = memoryDb();
  buildStore((text, params) => execOne(db, text, params, LIMITS.fixedMaxBytes).env, packLines(raw), loadTexts(), () => {});
  const counts = countsOf((text, params) => execOne(db, text, params, LIMITS.fixedMaxBytes).env);
  const store: Partial<StoreInfo> = { manifest_sha256: sha, mode: 'ro_built', counts };
  return { ...(await realTab(store, db)), counts, sha, db };
}
export const openSecondDemo = () => openRl(SECOND_RL);

/** Rebuild a JSON bundle in WASM when the test cannot start a native process or an OPFS worker. */
export async function openBundleInMemory(bytes: Uint8Array) {
  const files = readJsonBundle(bytes).files;
  const graph = JSON.parse(new TextDecoder().decode(files.get('graph.json'))) as {
    nodes: { id: number; labels: string[]; properties: JsonObject }[];
    relationships: { type: PackLine[0]; start_node: number; end_node: number; properties: JsonObject }[];
  };
  const ids = new Map(graph.nodes.map(node => [node.id, node.properties.id]));
  const lines: PackLine[] = [
    ...graph.nodes.map((node): PackLine => [node.labels.find(label => label !== 'Named') as PackLine[0], node.properties]),
    ...graph.relationships.map((rel): PackLine => [
      rel.type, { ...rel.properties, src: ids.get(rel.start_node)!, dst: ids.get(rel.end_node)! },
    ]),
  ];
  const db = memoryDb();
  const exec = (text: string, params: JsonObject | null) => execOne(db, text, params, LIMITS.fixedMaxBytes).env;
  buildStore(exec, lines, loadTexts(), () => {});
  const counts = countsOf(exec);
  const sha = createHash('sha256').update(bytes).digest('hex');
  return { ...(await realTab({ manifest_sha256: sha, mode: 'ro_built', counts }, db)), db, counts };
}
