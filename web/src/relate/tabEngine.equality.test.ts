// The "same answers as today" proof of R2 W5b (RELATE-DESIGN sec 2.4): in node, on the REAL relate-wasm engine holding the demo pack, through the
// REAL tab runtime (planFixed, the fixed-text wall), the tab engine's payload for a question equals the page engine's payload for the same
// question, except ranBy, ms, the Cypher card's run count and its none_reason (the four things that say who ran it). Every template is asked:
// owners at every layer count, path, loops, outside and group. Together with analytics/consistency.test.ts (page walkers = the recorded Relate
// runs) this closes the triangle: recorded Relate = page = Relate in the tab.
// About 200 companies by default (every loop company, forty held from outside the UK, every company with a group, a stride); ALL 488 with
// VEIL_FULL_EQ=1 (run once per release; the count is in reports/R2-W5b.md).
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import type { UiPayload } from '../contracts/ui';
import { indexGraph } from '../graph/logic';
import type { RelateEngine, RelateResult } from './engine';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, realTab, type RealTab } from './tabEngine.testutil';
import { groupWalk, loopsWalk, outsideWalk, ownersWalk } from './walk';

const FULL = process.env.VEIL_FULL_EQ === '1';

/** The payload with the four run-only fields taken out: ranBy, ms, the Cypher card's count and none_reason. */
function comparable(r: RelateResult): { template: string; args: unknown; ui: UiPayload } {
  const ui = structuredClone(r.ui);
  for (const c of ui.components) {
    if (c.kind !== 'cypher_block') continue;
    (c as { none_reason: unknown }).none_reason = null;
    for (const q of c.queries) q.count = 1;
  }
  return { template: r.template, args: r.args, ui };
}

describe('the tab engine answers every question exactly as the page does (real engine, demo pack)', () => {
  let graph: GraphData;
  let page: RelateEngine;
  let tab: RelateEngine;
  let real: RealTab;
  let subset: string[] = [];
  let pairs: [string, string][] = [];
  const times: Record<string, number[]> = {};
  const pageMs: Record<string, number[]> = {}; // the page walkers' wall time in node, report only (the page shows no time)

  beforeAll(async () => {
    graph = demoGraph();
    page = createPageEngine(graph);
    real = await realTab();
    tab = createTabEngine(real.rt, graph, { sha: demoMetaSha(), page });
    const index = indexGraph(graph);
    const ids = graph.nodes.filter((n) => n.label === 'Company').map((n) => n.id).sort();
    const loops = ids.filter((id) => loopsWalk(index, id).items.length > 0);
    const outside = ids.filter((id) => outsideWalk(index, id).items.length > 0).slice(0, 40);
    const grouped = ids.filter((id, i) => i % 25 === 0 && groupWalk(index, id, 200).items.length > 0);
    const deep = ids.filter((id) => ownersWalk(index, id, 8).items.some((c) => c.layers >= 4)).slice(0, 30);
    subset = FULL ? ids : [...new Set([...loops, ...outside, ...grouped, ...deep, ...ids.filter((_, i) => i % 40 === 0)])].slice(0, 200);
    // path pairs: the farthest group member (a path exists), and the next company of the subset (most often none: the empty answer)
    pairs = subset.flatMap((a, i): [string, string][] => {
      const far = groupWalk(index, a, 200).items.at(-1)?.id;
      const next = subset[(i + 1) % subset.length]!;
      return [...(far ? [[a, far] as [string, string]] : []), ...(next !== a ? [[a, next] as [string, string]] : [])];
    });
  }, 120_000);

  const same = async (id: string, args: Record<string, string | number>) => {
    const t0 = performance.now();
    const p = await page.run(id, args);
    (pageMs[id] ??= []).push(performance.now() - t0);
    const t = await tab.run(id, args);
    expect(t.ranBy).toBe('relate_tab');
    expect(typeof t.ms, `${id} ${JSON.stringify(args)}: the tab run has its engine time`).toBe('number');
    (times[id] ??= []).push(t.ms!);
    lastTab = t;
    return JSON.stringify(comparable(p)) === JSON.stringify(comparable(t)) ? null : `${id} ${JSON.stringify(args)}`;
  };
  let lastTab: RelateResult | null = null;

  it('the subset holds every kind of answer (loops, outside owners, groups, deep chains) and 81 companies (200 on the full world), or all with VEIL_FULL_EQ=1', () => {
    expect(subset.length).toBe(FULL ? 488 : 81);  // OWNER-998B: the 800-node cut (was 490 and 200)
  });

  // R2 W5b fix1 (high review SHOULD-5): the default subset runs every layer count; the full run keeps 8 and 2 (all eight on 488 companies
  // would add about 25 minutes), and its title says so. The CHANGELOG states the same scope.
  it(`owners at ${FULL ? 'layer counts 8 and 2 for ALL 488' : 'every layer count (1 to 8) for the subset of 81'} companies`, async () => {
    const diffs: string[] = [];
    let rows = 0;
    for (const c of subset) {
      for (const n of FULL ? [8, 2] : [1, 2, 3, 4, 5, 6, 7, 8]) {
        const d = await same('owners', { company: c, n });
        if (d) diffs.push(d);
      }
      rows += 1;
    }
    expect(diffs).toEqual([]);
    expect(rows).toBe(subset.length);
  }, FULL ? 3_600_000 : 300_000);

  for (const tid of ['loops', 'outside', 'group'] as const) {
    it(`${tid} for ${FULL ? 'ALL 488' : 'the subset of 81'} companies`, async () => {
      const diffs: string[] = [];
      let answered = 0;
      for (const c of subset) {
        const d = await same(tid, { company: c });
        if (d) diffs.push(d);
        if (lastTab!.ui.components[0]!.kind !== 'notice') answered += 1;
      }
      expect(diffs).toEqual([]);
      expect(answered, `${tid}: some companies have a non-empty answer`).toBeGreaterThan(0);
    }, FULL ? 3_600_000 : 300_000);
  }

  it(`path for ${FULL ? 'every company' : 'the subset'}: to its farthest group member and to the next company`, async () => {
    const diffs: string[] = [];
    for (const [a, b] of pairs) {
      const d = await same('path', { a, b });
      if (d) diffs.push(d);
    }
    expect(diffs).toEqual([]);
    expect(pairs.length).toBeGreaterThan(subset.length);
  }, FULL ? 3_600_000 : 300_000);

  it('report only: tab engine ms (what the answer shows) and page wall ms (never shown) per template, p50 / p95 / max, in node', () => {
    const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
    const line = (xs: number[]) => `n ${xs.length} p50 ${q(xs, 0.5).toFixed(1)} p95 ${q(xs, 0.95).toFixed(1)} max ${Math.max(...xs).toFixed(1)}`;
    const out = Object.keys(times).sort().map((k) => `${k}: tab engine ms ${line(times[k]!)} | page wall ms ${line(pageMs[k]!)}`);
    if (process.env.VEIL_EQ_TIMES) writeFileSync(process.env.VEIL_EQ_TIMES, `${out.join('\n')}\n`);
    expect(Object.keys(times).sort()).toEqual(['group', 'loops', 'outside', 'owners', 'path']);
  });
});
