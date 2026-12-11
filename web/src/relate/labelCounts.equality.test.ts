// 16d parity: the Explore count chips equal the Relate CLI's own counts on the shipped database (web/public/data/demo/relate-demo.rl, opened read-only).
// The chips come from the tab runtime's fixed helper counts_nodes on the demo pack (the real relate-wasm engine, as the page runs it). The CLI side
// counts each label by its own one-label query, so it does not lean on the helper's text. Without the CLI (RELATE_CLI, else `relate` on the PATH) the test is skipped, except in the
// parity gate (VEIL_PARITY_GATE=1), where a missing CLI is a failure.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { HELPER_TEXTS } from '../core/relate/exec';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { COUNT_LABELS, COUNTS_HELPER, chipsFromRows } from '../pages/explore/labelCounts';
import { realTab, type RealTab } from './tabEngine.testutil';

const GATE = process.env.VEIL_PARITY_GATE === '1';
const DB = join(REPO, 'web', 'public', 'data', 'demo', 'relate-demo.rl');
const CLI = process.env.RELATE_CLI || 'relate';
const env = { ...process.env, DO_NOT_TRACK: '1', RELATE_TELEMETRY: 'off' };

function cli(statement: string): Record<string, unknown>[] | null {
  const r = spawnSync(CLI, ['query', '--database', DB, '--read-only', '--jsonl', statement], { encoding: 'utf8', env });
  if (r.status !== 0) return null;
  return r.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
}
const haveCli = spawnSync(CLI, ['--version'], { encoding: 'utf8', env }).status === 0;
vi.setConfig({ testTimeout: 120_000 });

describe.skipIf(!haveCli && !GATE)('the Explore count chips equal the Relate CLI on relate-demo.rl', () => {
  let real: RealTab;
  beforeAll(async () => { real = await realTab(); }, 120_000);

  it('the Relate CLI is there (a gate run needs it)', () => {
    expect(haveCli, 'the relate CLI is not on the PATH').toBe(true);
  });

  it('the chips come from the one helper counts_nodes, whose text is the fixed text', async () => {
    const r = await real.rt.fixed({ source: 'helper', id: COUNTS_HELPER }, {});
    expect(real.posted.at(-1)!.text).toBe(HELPER_TEXTS.counts_nodes);
    expect(r.rows.length).toBeGreaterThan(0);
  });

  it('every chip\'s figure is the CLI\'s count of that label, and every label the page names has a chip', async () => {
    const r = await real.rt.fixed({ source: 'helper', id: COUNTS_HELPER }, {});
    const chips = chipsFromRows(r.rows as never);
    expect(chips.map((c) => c.label)).toEqual(COUNT_LABELS.map((c) => c.label));
    for (const c of chips) {
      const rows = cli(`MATCH (n:${c.label}) RETURN count(n) AS k`);
      expect(rows, `the CLI count of ${c.label}`).not.toBeNull();
      expect(rows![0]!.k, `${c.label}`).toBe(c.count);
    }
  });

  it('the helper\'s rows equal the CLI\'s rows of the same text (label sets and counts), and the Meta node is in neither', async () => {
    const r = await real.rt.fixed({ source: 'helper', id: COUNTS_HELPER }, {});
    const key = (rows: { l?: unknown; k?: unknown }[]) => rows.map((x) => `${JSON.stringify(x.l)}=${String(x.k)}`).sort();
    const theirs = cli(HELPER_TEXTS.counts_nodes);
    expect(theirs).not.toBeNull();
    expect(key(r.rows as never)).toEqual(key(theirs as never));
    expect(JSON.stringify(r.rows)).not.toContain('Meta');
  });
});
