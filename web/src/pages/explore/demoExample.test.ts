import { expect, it, vi } from 'vitest';
import { TAB_SETTLE_MS } from '../../backend/hosted';
import type { TabRuntime, TabState } from '../../core/relate';
import { buildGraphWorld } from '../../core/relate/nodeEngine.testutil';
import { indexGraph } from '../../graph/logic';
import { createPageEngine } from '../../relate/pageEngine';
import { runReport } from '../../relate/report/run';
import { demoGraph, demoMetaSha, realTab } from '../../relate/tabEngine.testutil';
import { DEMO_EXAMPLE, DEMO_OWNERS, demoExamplePayload } from './demoExample';
import { runDemoExample } from './runExample';

it.each(['already ready', 'ready after startup progress', 'stalled'])('handles a tab that is %s', async (startup) => {
  const company = { id: DEMO_OWNERS.values.company, label: 'Company', text: 'Example Ltd', sub: null };
  const db = buildGraphWorld({ nodes: [company], edges: [] });
  try {
    const { rt, posted } = await realTab({}, db);
    const ready = rt.state();
    let state: TabState = { s: 'loading', phase: 'nodes', done: 0, total: 2 };
    let listener: ((s: TabState) => void) | undefined;
    const tab: TabRuntime = {
      ...rt,
      state: () => state,
      subscribe(fn) {
        listener = fn;
        return () => { listener = undefined; };
      },
    };
    const update = (next: TabState) => { state = next; listener?.(state); };
    vi.useFakeTimers();
    const pending = runDemoExample(DEMO_EXAMPLE, demoMetaSha(), startup === 'already ready' ? rt : tab);
    if (startup === 'stalled') {
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS);
      expect(await pending).toBeNull();
      expect(posted).toEqual([]);
      expect(listener).toBeUndefined();
      return;
    }
    if (startup === 'ready after startup progress') {
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS - 1);
      update({ s: 'loading', phase: 'nodes', done: 1, total: 2 });
      await vi.advanceTimersByTimeAsync(TAB_SETTLE_MS - 1);
      expect(posted).toEqual([]);
      update(ready);
    }
    vi.useRealTimers();
    const result = await pending;
    expect(posted.some(query => query.params.id === company.id)).toBe(true);
    expect(result?.relate.ms).toBeGreaterThanOrEqual(0);
    expect(result?.rows).toBe(0); // R1 S6: the rows Relate returned (Home's live line says them)
    expect(result?.ui.components).toMatchObject([{ kind: 'notice', code: 'no_rows' }, { kind: 'cypher_block', none_reason: 'no_rows' }]);
    expect(result?.ui.sync.highlight).toEqual({ nodes: [], edges: [] });
  } finally {
    vi.useRealTimers();
    db.free();
  }
}, 60_000);

/** The two rows `make verify` prints for the worked example's Cypher on the committed store (Relate CLI, read-only): the chain to Ostrel B. and the direct link. */
const VERIFY_ROWS = [
  { nodes: ['p:W0001', 'c:ZZ030008', 'c:ZZ030010'], edges: ['r:00010', 'r:00012'] },
  { nodes: ['p:W0002', 'c:ZZ030010'], edges: ['r:00013'] },
];

// OWNER-1018 P2-1 (U1 product board): the flagship answer opened on the holding company while Trace, for the same company,
// named the person at the end. One control sentence now serves both.
it('the worked answer opens on the person at the end of the chain, in the very sentence the Trace report gives for the same company', async () => {
  const graph = demoGraph();
  const answer = demoExamplePayload(graph, VERIFY_ROWS).components.find((c) => c.kind === 'answer');
  expect(answer).toBeDefined();
  const text = (answer as { text: string }).text;
  expect(text).toBe('Ostrel B. holds control of Brindle Property Ltd through Brindle Group Plc.');
  const report = await runReport(createPageEngine(graph), indexGraph(graph), { id: DEMO_OWNERS.values.company, kind: 'company' }, { depth: DEMO_OWNERS.values.n });
  expect(report.find((section) => section.id === 'C2')?.rows).toEqual([{ answer: text }]);
});

it('the committed capture says the same: its first line is the one a live run gives', async () => {
  const captured = (await import('../../fixtures/demo-owners.json')).default as { ui: { components: { kind: string; text?: string }[] } };
  expect(captured.ui.components.find((c) => c.kind === 'answer')?.text).toBe(
    (demoExamplePayload(demoGraph(), VERIFY_ROWS).components.find((c) => c.kind === 'answer') as { text: string }).text,
  );
});
