import { expect, it } from 'vitest';
import examples from '../../../../contracts/report_examples.json';
import { demoGraph, demoMetaSha, realTab } from '../tabEngine.testutil';
import { indexGraph } from '../../graph/logic';
import { planFixed } from '../../core/relate/fixed';
import { subjectKind } from './subject';
import { runReport } from './run';
import { createPageEngine } from '../pageEngine';
import { createTabEngine } from '../tabEngine';
import { makeWorld } from '../../analytics/world';
import { parseFacts, parseInsights, parseRuns } from '../../analytics/parse';
import demoFacts from '../../../public/data/demo/facts.json';
import demoInsights from '../../../public/data/demo/insights.json';
import demoRuns from '../../../public/data/demo/runs.json';
import type { SubjectKind } from './subject';

it('routes the five public examples and runs their fixed reads on the actual tab store', async () => {
  const index = indexGraph(demoGraph());
  const { rt } = await realTab();
  for (const [kind, id] of Object.entries(examples)) {
    expect(subjectKind(index, id, kind === 'agent')).toBe(kind);
  }
  const ref = { source: 'analytics', id: 'holds_person' } as const;
  expect(() => planFixed(ref, { person: examples.company })).toThrow();
  expect((await rt.fixed(ref, { person: examples.agent })).rows).toHaveLength(120);
  expect((await rt.fixed(ref, { person: 'p:Absent' })).rows).toEqual([]);
  expect((await rt.fixed({ source: 'analytics', id: 'holders_up_entity' }, { entity: examples.holding })).rows[0]?.nodes).toContain('e:W0601');
}, 30000);


it('keeps fixed-only sections waiting when the tab is unavailable and distinguishes an empty page answer', async () => {
  const graph = demoGraph();
  const index = indexGraph(graph);
  const report = await runReport(createPageEngine(graph), index, { id: examples.company, kind: 'company' }, { depth: 8 });
  expect(report).toHaveLength(13);
  expect(report.find(section => section.id === 'C5')).toMatchObject({ status: 'waiting', runs: [] });
  expect(report.find(section => section.id === 'C6')).toMatchObject({ status: 'empty', runs: [{ origin: 'page', ms: null }] });
});


it('runs every section for five subjects and a company path through the fixed engine', async () => {
  // The node harness uses the demo pack in memory. The browser gate separately proves OPFS read-only.
  const { rt, posted } = await realTab({ mode: 'ro_built' });
  const graph = demoGraph();
  const world = makeWorld({ graph, facts: parseFacts(demoFacts), runs: parseRuns(demoRuns) });
  const insights = parseInsights(demoInsights);
  const page = createPageEngine(graph);
  const engine = createTabEngine(rt, graph, { sha: demoMetaSha(), page });
  const allowedEmpty = new Set(['C6', 'P4', 'H5', 'H6', 'O2', 'O5', 'A5']);
  for (const [kind, id] of Object.entries(examples)) {
    const result = await runReport(engine, world.index, { id, kind: kind as SubjectKind }, { depth: 8, path: 'c:ZZ035003', world, insights });
    expect(result.map(s => [s.id, s.status]).filter(([, state]) => state !== 'ok')).toEqual(
      result.filter(s => allowedEmpty.has(s.id) && s.status === 'empty').map(s => [s.id, s.status]),
    );
    for (const section of result) {
      for (const run of section.runs.filter(run => run.origin === 'relate_tab')) {
        expect(run.ms).toBeGreaterThanOrEqual(0);
        expect(run.rows).toBeGreaterThanOrEqual(0);
      }
    }
  }
  expect(posted.length).toBeGreaterThan(20);
  const memory = await realTab();
  const fallback = createTabEngine(memory.rt, graph, { sha: demoMetaSha(), page });
  expect(await fallback.query!({ source: 'analytics', id: 'holders' }, { id: examples.company })).toBeNull();
  expect(memory.posted).toEqual([]);
});


it('reports request failures and never carries the previous run timing to a new report', async () => {
  const graph = demoGraph();
  const index = indexGraph(graph);
  const page = createPageEngine(graph);
  let ms = 12345;
  const engine: typeof page = {
    ...page,
    async query(ref) {
      if (ref.id === 'holders') throw new Error('transport failed');
      return { rows: [], columns: [], ms, wall_ms: ms, truncated: false, where: 'tab', relate: '1.0.1',
        dataset: 'demo', mode: 'ro_built', text: '', params: {} };
    },
  };
  const subject = { id: examples.company, kind: 'company' } as const;
  const first = await runReport(engine, index, subject, { depth: 8 });
  expect(first.find(section => section.id === 'C3')).toMatchObject({ status: 'error', runs: [] });
  expect(first.flatMap(section => section.runs).some(run => run.ms === 12345)).toBe(true);
  ms = 2;
  const next = await runReport(engine, index, subject, { depth: 1 });
  expect(next.flatMap(section => section.runs).every(run => run.ms === 2)).toBe(true);
});
