// `make insights-record`: write web/public/data/demo/insights-run.json, the recorded run of every parameter-free read (run.ts RECORD_IDS) that the page shows ONLY as
// the labelled fallback when Relate cannot start in the tab and the loaded store is the shipped demo (reports/INSIGHTS-V2-BUILD-DESIGN-1126.md sec 3). It runs the texts of HELPER_TEXTS
// through the Relate CLI on the shipped .rl, opened --read-only (the RELATE_CLI pattern of the equality tests), and records: for each text its sha256 and the exact rows Relate
// returned; plus the Relate version the CLI reported, the sha256 of the .rl on disk, the day, and where: "cli". It records no time of any run. The two company reads take a
// company id and are not recorded. Rows are written one per line so a diff reads line by line.
// Nobody edits the file by hand and the page never writes it. Run it again whenever a text, the .rl or the Relate version changes
// (`insights-check` fails on the text sha, the .rl sha256 or the version until it is).
//   node web/scripts/record-insights.mjs [--out <file>]
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEMO = join(WEB, 'public', 'data', 'demo');
const RL = join(DEMO, 'relate-demo.rl');
const cli = process.env.RELATE_CLI || 'relate';
const env = { ...process.env, RELATE_TELEMETRY: 'off' };

const out = process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : join(DEMO, 'insights-run.json');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function relateVersion() {
  const r = spawnSync(cli, ['--version', '--json'], { encoding: 'utf8', env });
  if (r.status !== 0) throw new Error('The Relate CLI did not start. Put it on PATH or set RELATE_CLI.');
  return JSON.parse(r.stdout).version;
}

function rowsOf(text) {
  const r = spawnSync(cli, ['--database', RL, '--read-only', '--mode', 'envelope', '--max-rows', '0', '-c', text], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 120000, env });
  if (r.status !== 0) throw new Error(`The Relate CLI could not run the query: ${r.stderr.trim().slice(0, 200)}`);
  const env1 = JSON.parse(r.stdout);
  if (env1.error || env1.truncated) throw new Error('The Relate CLI answered with an error or a cut answer.');
  return env1.rows;
}

const load = async (file) => (await runnerImport(join(WEB, 'src', file), { envDir: false, logLevel: 'error' })).module;
const { HELPER_TEXTS } = await load('core/relate/exec.ts');
const { RECORD_FORMAT, RECORD_IDS } = await load('insights/run.ts');

const header = { format: RECORD_FORMAT, relate: relateVersion(), rl_sha256: sha256(readFileSync(RL)), recorded_on: new Date().toISOString().slice(0, 10), where: 'cli' };
const queries = RECORD_IDS.map((id) => ({ id, sha256: sha256(HELPER_TEXTS[id]), rows: rowsOf(HELPER_TEXTS[id]) }));
const block = (q) => ` ${JSON.stringify(q.id)}: {"sha256": ${JSON.stringify(q.sha256)}, "rows": [${q.rows.length ? `\n${q.rows.map((r) => `   ${JSON.stringify(r)}`).join(',\n')}\n  ` : ''}]}`;
const text = `{\n${Object.entries(header).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')},\n "queries": {\n${queries.map((q) => ` ${block(q)}`).join(',\n')}\n }\n}\n`;
JSON.parse(text);   // a record that is not JSON is a bug here, not in the page
writeFileSync(out, text);
console.log(`insights-record: wrote ${out} (Relate ${header.relate}, .rl ${header.rl_sha256.slice(0, 12)}, ${queries.map((q) => `${q.id} ${q.rows.length} rows`).join(', ')})`);
