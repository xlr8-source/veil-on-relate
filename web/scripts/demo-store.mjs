// Export the public projection from the same native database the download offers.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NODE_LABELS, REL_TYPES, projectionKeys } from '../src/core/relate/pack.mjs';

export function queryDemoStore(database, text, params = {}) {
  const cli = process.env.RELATE_CLI || 'relate';
  const bindings = Object.entries(params).flatMap(([name, value]) => ['--param', `${name}=${JSON.stringify(value)}`]);
  const result = spawnSync(cli, ['--database', database, '--read-only', '--jsonl', '--max-rows', '0', ...bindings, '-c', text], {
    encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120000,
    env: { ...process.env, RELATE_TELEMETRY: 'off' },
  });
  if (result.status !== 0) throw new Error('The Relate CLI could not read the demo .rl. Check the database path and RELATE_CLI.');
  return result.stdout.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

export function readDemoStore(database, snapshotDir, repoRoot) {
  const query = (text) => queryDemoStore(database, text);
  const manifestBytes = readFileSync(join(snapshotDir, 'manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  const sha = createHash('sha256').update(manifestBytes).digest('hex');
  const meta = query("MATCH (m:Meta {id: 'meta'}) RETURN m.manifest_sha256 AS sha");
  if (meta.length !== 1 || meta[0].sha !== sha) throw new Error('The demo .rl does not match the verified source manifest. Rebuild it with ubograph build-store.');

  const keys = projectionKeys(repoRoot);
  const rows = {};
  for (const label of NODE_LABELS) {
    rows[label] = query(`MATCH (n:${label}) RETURN ${keys[label].map((k) => `n.${k} AS ${k}`).join(', ')} ORDER BY id`);
  }
  for (const type of REL_TYPES) {
    const props = keys[type].filter((k) => k !== 'src' && k !== 'dst').map((k) => `r.${k} AS ${k}`);
    rows[type] = query(`MATCH (a)-[r:${type}]->(b) RETURN a.id AS src, b.id AS dst, ${props.join(', ')} ORDER BY id`);
  }
  for (const [label, count] of Object.entries({ ...manifest.counts.nodes, ...manifest.counts.rels })) {
    if (rows[label].length !== count) throw new Error(`The demo .rl count for ${label} differs from its source manifest.`);
  }
  return rows;
}
