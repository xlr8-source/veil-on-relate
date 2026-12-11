// `make insights-check`: the one judge command for the Insights page (INSIGHTS-V2-BUILD-DESIGN sec 2.3). It runs ONE test file,
// web/src/relate/insights.equality.test.ts, never the rest of the parity gate, with VEIL_FULL_EQ=1 and VEIL_PARITY_GATE=1. That test compares, by exact
// equality, the Relate CLI on web/public/data/demo/relate-demo.rl (RELATE_CLI, default `relate` on PATH), the tab store on the real engine and the
// recorded fallback file web/public/data/demo/insights-run.json, and writes one result per check; this script prints them:
//   insights-check: <check> match            or            insights-check: <check> MISMATCH (cli X, tab Y, recorded Z; first difference ...)
//   insights-check: PASS                     or            insights-check: FAIL, N mismatches        (non-zero exit)
// INSIGHTS_RECORD=<file> points it at another recorded file (the planted-wrong-fixture test). The vitest binary is called directly (never npx or npm).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VITEST = join(WEB, 'node_modules', '.bin', 'vitest');
// A source archive has no web/node_modules: say so in one line, before anything else runs (it used to die on the missing binary with a TypeError).
if (!existsSync(VITEST)) {
  console.log('insights-check: FAIL, the web dependencies are not installed. Run `npm --prefix web ci` from the directory that holds the Makefile, then run `make insights-check` again.');
  process.exit(1);
}
const scratch = mkdtempSync(join(tmpdir(), 'insights-check-'));
const out = join(scratch, 'checks.json');
const run = spawnSync(VITEST, ['run', 'src/relate/insights.equality.test.ts', '--maxWorkers=1'], {
  cwd: WEB, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  env: { ...process.env, VEIL_FULL_EQ: '1', VEIL_PARITY_GATE: '1', INSIGHTS_CHECK_OUT: out },
});
let checks = null;
try { checks = JSON.parse(readFileSync(out, 'utf8')); } catch { /* the test did not get to the end */ }
rmSync(scratch, { recursive: true, force: true });

if (run.error) {   // Vitest is there but could not start (a broken install): no stdout to read, so stop before the lines below use it
  console.log(`insights-check: FAIL, could not start Vitest (${run.error.message}). Reinstall with \`npm --prefix web ci\`.`);
  process.exit(1);
}

let bad = 0;
if (!Array.isArray(checks)) {
  process.stderr.write(`${(run.stdout + run.stderr).split('\n').slice(-25).join('\n')}\n`);
  console.log('insights-check: FAIL, the checks did not run (see above)');
  process.exit(1);
}
for (const c of checks) {
  if (c.ok) console.log(`insights-check: ${c.name} match`);
  else { bad++; console.log(`insights-check: ${c.name} MISMATCH (${c.detail})`); }
}
if (run.status !== 0 && bad === 0) bad = 1;   // the test failed for a reason that is not one of the checks
console.log(bad === 0 ? 'insights-check: PASS' : `insights-check: FAIL, ${bad} mismatch${bad === 1 ? '' : 'es'}`);
process.exit(bad === 0 ? 0 : 1);
