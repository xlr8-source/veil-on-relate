// The judge wrapper (e2e/insights-check.mjs) on planted wrong inputs: it must print the mismatch and FAIL, with a non-zero exit.
// This runs the wrapper for real (a nested vitest run of the equality file), so it is slow; it is the proof that the check can fail.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { HELPER_TEXTS } from '../core/relate/exec';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { RECORD_IDS, parseRecord, type InsightsRecord } from './run';

async function runCheck(dir: string, overrides: NodeJS.ProcessEnv) {
  const path = join(dir, 'check.log');
  const output = openSync(path, 'w');
  try {
    const child = spawn(process.execPath, [join(REPO, 'web', 'e2e', 'insights-check.mjs')], {
      env: { ...process.env, ...overrides },
      stdio: ['ignore', output, output],
      signal: AbortSignal.timeout(230_000),
    });
    const [status, signal] = await once(child, 'close');
    const log = readFileSync(path, 'utf8').trim();
    expect(signal, log).toBeNull();
    return { status, lines: log.split('\n') };
  } finally {
    closeSync(output);
  }
}

it('the shipped recorded file holds the sha256 of each current text and the parameter-free texts only', () => {
  const rec = parseRecord(JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'insights-run.json'), 'utf8')))!;
  expect(rec).not.toBeNull();
  for (const id of RECORD_IDS) expect(rec.queries[id].sha256, id).toBe(createHash('sha256').update(HELPER_TEXTS[id]).digest('hex'));
  expect(Object.keys(rec.queries).sort()).toEqual([...RECORD_IDS].sort());
});

it('a planted wrong recorded value and a planted wrong .rl hash make insights-check print MISMATCH lines and FAIL (exit 1)', async () => {
  const rec = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'insights-run.json'), 'utf8')) as InsightsRecord;
  const row = rec.queries.insight_status.rows[0] as { companies: number };
  row.companies += 1;                       // the one planted wrong figure
  rec.rl_sha256 = '0'.repeat(64);           // and a recorded file that is for another .rl
  const dir = mkdtempSync(join(tmpdir(), 'insights-planted-'));
  const planted = join(dir, 'planted.json');
  writeFileSync(planted, JSON.stringify(rec));
  try {
    const { status, lines } = await runCheck(dir, { INSIGHTS_RECORD: planted });
    expect(lines.at(-1)).toMatch(/^insights-check: FAIL, \d+ mismatch(es)?$/);
    expect(lines).toContainEqual(expect.stringMatching(/^insights-check: insight_status rows MISMATCH \(cli \d+, tab \d+, recorded \d+; first difference recorded row \d+: /));
    expect(lines).toContainEqual(expect.stringMatching(/^insights-check: recorded file matches the shipped \.rl MISMATCH /));
    expect(lines).toContain('insights-check: insight_years rows match');   // only the planted text differs
    expect(status).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 240_000);

// The company reads are compared CLI against tab only, so the plant goes where the CLI answers: a stand-in `relate` that runs the real one and spoils the
// first row of any answer to insight_company_down (a row with a `dst` column, which only that text returns). No product code is touched.
it('a planted wrong row from the CLI makes insights-check print the company-read MISMATCH line and FAIL (exit 1), while the other lines still match', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'insights-planted-cli-'));
  const wrapper = join(dir, 'relate');
  writeFileSync(wrapper, `#!/usr/bin/env python3
import json
import os
import subprocess
import sys

result = subprocess.run([os.environ["REAL_RELATE"], *sys.argv[1:]], stdout=subprocess.PIPE)
out = result.stdout
try:
    envelope = json.loads(out)
except (json.JSONDecodeError, UnicodeDecodeError):
    envelope = None
rows = envelope.get("rows") if isinstance(envelope, dict) else None
if isinstance(rows, list) and rows and isinstance(rows[0], dict) and "dst" in rows[0]:
    rows[0]["name"] += " (planted)"
    out = json.dumps(envelope, separators=(",", ":")).encode()
sys.stdout.buffer.write(out)
sys.exit(result.returncode)
`);
  chmodSync(wrapper, 0o755);
  try {
    const real = process.env.RELATE_CLI || 'relate';
    const { status, lines } = await runCheck(dir, { REAL_RELATE: real, RELATE_CLI: wrapper });
    expect(lines.at(-1), lines.join('\n')).toBe('insights-check: FAIL, 1 mismatch');
    expect(lines).toContainEqual(expect.stringMatching(/^insights-check: insight_company_down rows \(10 companies\) MISMATCH \(c:\w+: cli \d+ rows, tab \d+; first difference row \d+: /));
    for (const id of ['insight_status', 'insight_loops', 'insight_jurisdictions']) expect(lines, id).toContain(`insights-check: ${id} rows match`);
    expect(lines).toContain('insights-check: insight_company_up rows (10 companies) match');
    expect(status).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 240_000);
