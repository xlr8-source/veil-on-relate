import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { parseRecord } from '../insights/run';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import uiText from '../../../contracts/ui_text.json';
import { FLAG_ORDER, QUEUE_READS } from '../insights/flags';
import { buildModel } from '../insights/model';
import type { InsightRows } from '../insights/shape';
import { runTool } from './tools';

const demo = join(REPO, 'web/public/data/demo');
const graph = JSON.parse(readFileSync(join(demo, 'graph.json'), 'utf8')) as GraphData;
const record = parseRecord(JSON.parse(readFileSync(join(demo, 'insights-run.json'), 'utf8')))!;

function engineWithReads(): RelateEngine {
  return {
    ...createPageEngine(graph), ranBy: 'relate_tab',
    async query(ref, params) {
      if (ref.source !== 'helper') return null;
      const recorded = record.queries[ref.id as keyof typeof record.queries];
      const rows = recorded?.rows ?? graph.edges.filter((e) => {
        if (ref.id === 'nbr_typed_out') return e.src === 'e:W0500';
        if (ref.id === 'nbr_typed_in') return e.dst === 'e:W0500';
        throw new Error('unexpected query');
      }).map((e) => ({ r: e.id, t: e.type, a: 'e:W0500', b: e.src === 'e:W0500' ? e.dst : e.src }));
      return { rows, columns: [], truncated: false, ms: 1, wall_ms: 1, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: '', params };
    },
  };
}

describe('insight_flags', () => {
  it('ranks companies linked to Harlow by the Insights flags, with the actual officer link', async () => {
    const run = await runTool(engineWithReads(), 'insight_flags', { id: 'e:W0500' });
    expect(run).toMatchObject({ ok: true, ranRelate: true, total: 41 });
    const first = run.result?.ui.components.find((c) => c.kind === 'table')?.rows[0];
    expect(first).toMatchObject({
      node: 'c:ZZ030006',
      cells: { name: { text: 'Anchor Ltd' }, flags: 2, findings: 'Ownership loop · Nominee or busy officer' },
      on_hover: { do: 'highlight', nodes: ['e:W0500', 'c:ZZ030006'], edges: ['o:00069'] },
    });
  });

  it('refuses to rank when an Insights cohort cannot be read', async () => {
    const engine = engineWithReads();
    const read = engine.query!;
    engine.query = (ref, params) => ref.source === 'helper' && ref.id === 'insight_officers' ? Promise.resolve(null) : read(ref, params);
    const result = await runTool(engine, 'insight_flags', { id: 'e:W0500' });
    expect(result).toMatchObject({ ok: false, error: { code: 'flags_unavailable' } });
  });

  // OWNER-1039 item 4: with no id, the same tool reads the whole file's Insights figures (one row per finding: how many companies carry it), from the one shared Insights source
  // (insights/flags.ts QUEUE_READS and rankFlags), so there is no second flag calculation.
  it('with no id: one row per Insights finding with the number of companies that carry it, and the number of flagged companies as the total', async () => {
    const run = await runTool(engineWithReads(), 'insight_flags', {});
    expect(run).toMatchObject({ ok: true, ranRelate: true });
    const table = run.result?.ui.components.find((c) => c.kind === 'table');
    const model = buildModel(Object.fromEntries(QUEUE_READS.map((q) => [q, record.queries[q as keyof typeof record.queries]!.rows])) as InsightRows);
    expect(table?.rows).toHaveLength(FLAG_ORDER.length);
    const byLabel = Object.fromEntries(table!.rows.map((r) => [r.cells.finding, r.cells.companies]));
    for (const flag of FLAG_ORDER) expect(byLabel[uiText.insights.flags[flag]], flag).toBe(model.queue!.byFlag[flag]);
    expect(run.total).toBe(model.queue!.total);
    expect(run.scope).toMatch(/whole file/i);
    expect(table!.columns.map((c) => c.key)).toEqual(['finding', 'companies']);
  });
  it('with no id it needs no company, so a question with an id keeps its ranked list of linked companies unchanged', async () => {
    const withId = await runTool(engineWithReads(), 'insight_flags', { id: 'e:W0500' });
    expect(withId.result?.ui.components.find((c) => c.kind === 'table')?.columns.map((c) => c.key)).toEqual(['name', 'flags', 'findings', 'link']);
  });
  it('with no id it refuses, like the ranked form, when a cohort cannot be read, and on an engine that is not Relate in the tab', async () => {
    const engine = engineWithReads();
    const read = engine.query!;
    engine.query = (ref, params) => ref.source === 'helper' && ref.id === 'insight_loops' ? Promise.resolve(null) : read(ref, params);
    expect(await runTool(engine, 'insight_flags', {})).toMatchObject({ ok: false, error: { code: 'flags_unavailable' } });
    expect(await runTool(createPageEngine(graph), 'insight_flags', {})).toMatchObject({ ok: false, error: { code: 'flags_unavailable' } });
  });
});
