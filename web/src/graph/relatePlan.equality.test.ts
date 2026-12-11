// R3a guard (RELATE-DESIGN sec 3.3): in node, on the REAL relate-wasm engine holding the demo pack, through the REAL tab runtime (the
// fixed-text wall and the helper param checks run as in the page), Relate's plan equals the page's picture, id for id, in order:
// planFocus = focusNeighbourhood and planOrder = clusterOrder. A sample of companies by default; EVERY company with VEIL_FULL_EQ=1 (run once
// per release, the count goes in the report). VEIL_EQ_TIMES=<file> writes the timings (report only).
import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { HELPER_TEXTS } from '../core/relate/exec';
import { demoGraph, realTab, type RealTab } from '../relate/tabEngine.testutil';
import { indexGraph, type GraphIndex } from './logic';
import { planFocus, planOrder, runFixedOn, type RunFixed } from './relatePlan';
import { clusterOrder, defaultFocus, focusNeighbourhood } from './sizes';

const FULL = process.env.VEIL_FULL_EQ === '1';

describe('Relate in the tab picks the same graph ids as the page (real engine, demo pack)', () => {
  let data: GraphData;
  let ix: GraphIndex;
  let run: RunFixed;
  let real: RealTab;
  let subset: string[] = [];
  const t = { focusEngine: [] as number[], focusWall: [] as number[], focusQueries: [] as number[], orderColdWall: 0, orderWarmWall: [] as number[], orderEngine: 0, pageFocusWall: [] as number[], pageOrderWall: [] as number[] };

  beforeAll(async () => {
    data = demoGraph();
    ix = indexGraph(data);
    real = await realTab();
    run = runFixedOn(real.rt);
    const companies = data.nodes.filter((n) => n.label === 'Company').map((n) => n.id).sort();
    const deg = (id: string) => ix.incident.get(id)?.length ?? 0;
    const busiest = [...companies].sort((a, b) => deg(b) - deg(a) || (a < b ? -1 : 1)).slice(0, 20);
    // the biggest Focus pictures (on demo none reaches the 250 cap: the biggest is 162; relatePlan.test.ts covers the cap)
    const size = new Map(companies.map((id) => [id, focusNeighbourhood(ix, id).length]));
    const capped = [...companies].sort((a, b) => size.get(b)! - size.get(a)! || (a < b ? -1 : 1)).slice(0, 15);
    const lone = companies.filter((id) => deg(id) === 0).slice(0, 5);
    const home = defaultFocus(ix, data);
    subset = FULL ? companies : [...new Set([...(home ? [home] : []), ...busiest, ...capped, ...lone, ...companies.filter((_, i) => i % 50 === 0)])];
  }, 120_000);

  it('planFocus = focusNeighbourhood for every sampled company (all with VEIL_FULL_EQ=1)', async () => {
    const diffs: string[] = [];
    for (const id of subset) {
      const p0 = performance.now();
      const page = focusNeighbourhood(ix, id);
      t.pageFocusWall.push(performance.now() - p0);
      const w0 = performance.now();
      const got = await planFocus(run, id);
      t.focusWall.push(performance.now() - w0);
      t.focusEngine.push(got.ms);
      t.focusQueries.push(got.queries);
      if (JSON.stringify(got.focusIds) !== JSON.stringify(page)) diffs.push(id);
    }
    expect(diffs, `focus diffs (${diffs.length} of ${subset.length})`).toEqual([]);
    expect(subset.length).toBeGreaterThan(FULL ? 4000 : 40);
    console.info(`planFocus: ${subset.length} companies, 0 diffs`);
  }, 1_800_000);

  it('planOrder = clusterOrder for every sampled company (all with VEIL_FULL_EQ=1); all_nodes and all_links run once', async () => {
    const diffs: string[] = [];
    let first = true;
    for (const id of subset) {
      const { focusIds } = await planFocus(run, id);
      const p0 = performance.now();
      const page = clusterOrder(ix, data, id);
      t.pageOrderWall.push(performance.now() - p0);
      const w0 = performance.now();
      const got = await planOrder(run, ix, data, id, focusIds);
      const wall = performance.now() - w0;
      // the first call ran the two whole-graph reads and owns their ms; every later call ran none (0 ms, 0 queries, reads cached)
      expect(got).toMatchObject(first ? { queries: 2, reads: 'ran' } : { ms: 0, queries: 0, reads: 'cached' });
      if (first) { expect(got.ms).toBeGreaterThan(0); t.orderColdWall = wall; t.orderEngine = got.ms; first = false; } else t.orderWarmWall.push(wall);
      if (got.order.length !== page.length || got.order.some((x, i) => x !== page[i])) diffs.push(id);
    }
    expect(diffs, `order diffs (${diffs.length} of ${subset.length})`).toEqual([]);
    expect(real.posted.filter((p) => p.text === HELPER_TEXTS.all_nodes)).toHaveLength(1);
    expect(real.posted.filter((p) => p.text === HELPER_TEXTS.all_links)).toHaveLength(1);
    expect(subset.length).toBeGreaterThan(FULL ? 4000 : 40);
    console.info(`planOrder: ${subset.length} companies, 0 diffs`);
  }, 3_600_000);

  it('report only: timings', () => {
    const q = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Number(s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(2)) : null; };
    const out = {
      companies: subset.length, full: FULL,
      planFocus: { engine_ms_p50: q(t.focusEngine, 0.5), engine_ms_p95: q(t.focusEngine, 0.95), engine_ms_max: q(t.focusEngine, 1), wall_ms_p50: q(t.focusWall, 0.5), wall_ms_p95: q(t.focusWall, 0.95), queries_max: Math.max(0, ...t.focusQueries) },
      planOrder: { cold_wall_ms: Number(t.orderColdWall.toFixed(2)), engine_ms_of_the_two_queries: t.orderEngine, warm_wall_ms_p50: q(t.orderWarmWall, 0.5), warm_wall_ms_p95: q(t.orderWarmWall, 0.95) },
      page: { focusNeighbourhood_ms_p50: q(t.pageFocusWall, 0.5), clusterOrder_ms_p50: q(t.pageOrderWall, 0.5) },
    };
    console.info(JSON.stringify(out));
    if (process.env.VEIL_EQ_TIMES) writeFileSync(process.env.VEIL_EQ_TIMES, JSON.stringify(out, null, 2));
    expect(out.companies).toBeGreaterThan(0);
  });
});
