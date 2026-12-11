import { expect, it } from 'vitest';
import { runTool } from '../agent/tools';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, realTab } from './tabEngine.testutil';

it('owners_of gives the model the store’s direct-control sentence when page bands disagree', async () => {
  const graph = demoGraph();
  const target = graph.nodes.find(n => n.text === 'Eddy Park Health Ltd')!;
  const expected = createPageEngine(graph).control!(target.id);
  const changed = { ...graph, edges: graph.edges.map(e => e.dst === target.id ? { ...e, lo: 0, hi: 2500, text: 'other' } : e) };
  const page = createPageEngine(changed);
  expect(page.control!(target.id)).not.toEqual(expected);
  const { rt, posted } = await realTab();
  const tab = createTabEngine(rt, changed, { sha: demoMetaSha(), page });
  const result = await runTool(tab, 'owners_of', { id: target.id });
  expect(result.ranRelate).toBe(true);
  expect(result.control).toBe(expected);
  expect(posted.some(query => query.text.includes('r.bands'))).toBe(true);
}, 60_000);
