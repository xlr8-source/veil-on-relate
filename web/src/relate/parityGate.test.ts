import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const source = fileURLToPath(new URL('../../e2e/parity-gate.mjs', import.meta.url));

it.each([
  { page: [], pending: [], status: 0, output: 'Page-only paths: none' },
  { page: ['Explore sample'], pending: [], status: 1, output: '- Explore sample' },
  { page: [], pending: ['sample_query'], status: 1, output: '- Pending fixed query: sample_query' },
])('parity gate exits $status with $output', ({ page, pending, status, output }) => {
  const copy = mkdtempSync(join(tmpdir(), 'relate-parity-'));
  try {
    mkdirSync(join(copy, 'web', 'e2e'), { recursive: true });
    mkdirSync(join(copy, 'contracts'));
    const entry = join(copy, 'web', 'e2e', 'parity-gate.mjs');
    copyFileSync(source, entry);
    writeFileSync(join(copy, 'contracts', 'relate_parity.json'), JSON.stringify({ page_only: page, pending_fixed_queries: pending }));
    const run = spawnSync(process.execPath, [entry], { encoding: 'utf8' });
    expect(run.status).toBe(status);
    expect(run.stdout + run.stderr).toContain(output);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
