#!/usr/bin/env node
// OWNER-1034 part B: run every recorded example's Cypher again, read-only, on the committed demo database and compare the rows with the ones recorded in
// src/fixtures/demo-recorded.json. Exit 0 only when all of them are the same, the store fingerprint is the one recorded (the one the site's Health and
// make verify use), and the database file is byte for byte as it was before the run. Same call as tools/verify.py: `relate query --read-only --mode
// envelope`, parameters as JSON, telemetry off. Needs the relate CLI (RELATE_CLI, or `relate` on PATH).
//   node scripts/check-recorded.mjs
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const DB = join(WEB, 'public', 'data', 'demo', 'relate-demo.rl');
const CLI = process.env.RELATE_CLI || 'relate';
const ENV = { ...process.env, RELATE_TELEMETRY: 'off', DO_NOT_TRACK: '1' };
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

function relate(args) {
  const r = spawnSync(CLI, args, { encoding: 'utf8', env: ENV, timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`could not run ${CLI}: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${CLI} exited ${r.status}: ${r.stderr.trim()}`);
  return r.stdout;
}

const fail = [];
const recorded = read(join(WEB, 'src', 'fixtures', 'demo-recorded.json'));
const version = relate(['--version']).split('\n')[0].trim();
if (!version.includes(recorded.store.relate)) fail.push(`relate is "${version}", recorded with ${recorded.store.relate}`);
const meta = read(join(WEB, 'public', 'data', 'demo', 'meta.json'));
const health = read(join(WEB, 'src', 'fixtures', 'health_demo.json'));
for (const [what, got] of [['meta.json', meta.snapshot.manifest_sha256], ['health_demo.json', health.store.sha]]) {
  if (got !== recorded.store.manifest_sha256) fail.push(`${what} names store ${got}, recorded on ${recorded.store.manifest_sha256}`);
}

const before = sha(DB);
let queries = 0;
let matched = 0;
for (const item of recorded.items) {
  let ok = true;
  item.queries.forEach((q, i) => {
    const args = ['query', '--database', DB, '--read-only', '--mode', 'envelope', '--max-rows', '0'];
    for (const [k, v] of Object.entries(q.params)) args.push('--param', `${k}=${JSON.stringify(v)}`);
    const out = JSON.parse(relate([...args, '-c', q.cypher]));
    queries += 1;
    if (out.truncated) { ok = false; fail.push(`${item.id} query ${i}: Relate cut the result`); }
    else if (!isDeepStrictEqual(out.rows, q.rows)) { ok = false; fail.push(`${item.id} query ${i}: rows differ\n  recorded ${JSON.stringify(q.rows)}\n  store    ${JSON.stringify(out.rows)}`); }
  });
  // the node ids a card lights must exist in the store
  const ids = [...new Set([...item.lit, ...(item.subject ? [item.subject] : [])])];
  if (ids.length > 0) {
    const out = JSON.parse(relate(['query', '--database', DB, '--read-only', '--mode', 'envelope', '--max-rows', '0', '--param', `ids=${JSON.stringify(ids)}`, '-c', 'MATCH (n) WHERE n.id IN $ids RETURN n.id AS id ORDER BY id']));
    const found = out.rows.map((r) => r.id);
    const missing = ids.filter((id) => !found.includes(id));
    if (missing.length) { ok = false; fail.push(`${item.id}: not in the store: ${missing.join(', ')}`); }
  }
  if (ok) { matched += 1; console.log(`ok ${item.id} (${item.queries.length} ${item.queries.length === 1 ? 'query' : 'queries'}, ${item.queries.reduce((n, q) => n + q.rows.length, 0)} rows) ${item.question}`); }
}
if (sha(DB) !== before) fail.push('the database file changed during the run');

console.log(`${matched} of ${recorded.items.length} recorded examples match the store (${version}, ${queries} queries, read-only, store ${recorded.store.manifest_sha256.slice(0, 12)})`);
if (fail.length) {
  for (const f of fail) console.error(f);
  process.exit(1);
}
