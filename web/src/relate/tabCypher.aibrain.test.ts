// AI-BRAIN-PREP (tier 2, D-31): the tab engine's `cypher()` seam (engine.ts:56, absent today) over the REAL demo store and the real tab runtime.
// NOT FOR MERGE UNTIL IMPLEMENTED: every test is red today because createTabEngine returns no `cypher`.
// Pins D-31 "query shown and labelled", "when no template fits fall back to tier 2, never refuse" and AI-BRAIN-DESIGN sec 3.6 (result shape: template
// 'read_cypher', rows table, cypher_block with origin 'agent', ms = the engine's own time) and sec 3.7 (a refused or timed-out query is never shown as run).
// Only the transport of `free` is replaced here (it runs the text on the in-node store with the free caps); the gate under test is the engine's own.
import { describe, expect, it, vi } from 'vitest';
import { TIER2_OFF_MEMORY } from './tier2Words';
import type { CypherBlock, Notice, Table } from '../contracts/ui';
import { runCapped } from '../core/relate/exec';
import { LIMITS } from '../core/relate/protocol';
import { RelateTabError, type RunResult, type TabRuntime } from '../core/relate/runner';
import type { RelateEngine } from './engine';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, demoStore, realTab } from './tabEngine.testutil';

vi.setConfig({ testTimeout: 120_000 });

async function engineWith(mode: 'ro_cached' | 'rw_memory', over: { free?: TabRuntime['free'] } = {}) {
  const real = await realTab({ mode });
  const { db } = await demoStore();
  const posted: string[] = [];
  const free: TabRuntime['free'] = async (statement) => {
    posted.push(statement);
    const r = runCapped(db, statement, {}, { maxBytes: LIMITS.freeMaxBytes, maxRows: LIMITS.freeMaxRows });
    return { columns: r.columns, rows: r.rows, truncated: r.truncated, ms: r.elapsedMs, wall_ms: r.elapsedMs, where: 'tab', relate: '1.0.1', dataset: 'demo', mode, text: statement, params: {} } satisfies RunResult;
  };
  const tab: TabRuntime = { ...real.rt, free: over.free ?? free };
  const graph = demoGraph();
  const engine: RelateEngine = createTabEngine(tab, graph, { sha: demoMetaSha(), page: createPageEngine(graph) });
  return { engine, posted, graph };
}
/** engine.cypher, after asserting it exists (so a missing seam is an assertion failure, not a TypeError). */
const cypher = async (e: RelateEngine, statement: string) => {
  expect(typeof e.cypher, 'RelateEngine.cypher must exist on the tab engine').toBe('function');
  return e.cypher!(statement);
};
const comp = <T extends { kind: string }>(ui: { components: { kind: string }[] }, kind: T['kind']): T | undefined => ui.components.find((c) => c.kind === kind) as T | undefined;

describe('engine.cypher on a read-only store (D-31 tier 2)', () => {
  it('exists on the tab engine, and runs a model-written read as Relate in the tab, with the engine\'s own time', async () => {
    const { engine } = await engineWith('ro_cached');
    const r = await cypher(engine, 'MATCH (c:Company) RETURN c.id AS id LIMIT 4');
    expect(r).toMatchObject({ template: 'read_cypher', ranBy: 'relate_tab' });
    expect(typeof r.ms).toBe('number');
    expect(comp<Table>(r.ui, 'table')?.rows).toHaveLength(4);
  });

  it('shows the query that ran, labelled as written by the agent, with the params Relate ran (D-31 "query shown and labelled", sec 3.6)', async () => {
    const { engine } = await engineWith('ro_cached');
    const r = await cypher(engine, 'MATCH (c:Company) RETURN c.id AS id LIMIT 4');
    const block = comp<CypherBlock>(r.ui, 'cypher_block');
    expect(block, 'a cypher_block is shown').toBeDefined();
    expect(block!.queries).toHaveLength(1);
    expect(block!.queries[0]).toMatchObject({ origin: 'agent', count: 1, params: {} });
    expect(block!.queries[0]!.text).toContain('MATCH (c:Company)');
    expect(block!.copy_text).toContain('MATCH (c:Company)');
  });

  it('sends Relate the canonical print, and the card shows that same text (what is shown is what ran)', async () => {
    const { engine, posted } = await engineWith('ro_cached');
    const r = await cypher(engine, 'MATCH   (c:Company)\n RETURN  c.id AS id  LIMIT 2');
    expect(posted).toHaveLength(1);
    expect(posted[0]).not.toMatch(/\s{2}|\n/);
    expect(comp<CypherBlock>(r.ui, 'cypher_block')?.queries[0]?.text).toBe(posted[0]);
  });

  it('a read cut at 200 rows says so in words and never claims the whole answer (sec 3.7)', async () => {
    const { engine } = await engineWith('ro_cached');
    const r = await cypher(engine, 'MATCH (c:Company) RETURN c.id AS id');
    expect(comp<Table>(r.ui, 'table')?.rows).toHaveLength(200);
    expect(JSON.stringify(r.ui)).toContain('Relate found more than 200 rows; this answer uses the first 200.');
  });

  it('rows come back as typed cells: a column of node ids is node chips named by the page graph, not by the query', async () => {
    const { engine, graph } = await engineWith('ro_cached');
    const r = await cypher(engine, "MATCH (c:Company {id: 'c:ZZ031182'}) RETURN c.id AS id");
    const t = comp<Table>(r.ui, 'table')!;
    const cell = t.rows[0]!.cells.id as { id: string; text?: string; name?: string };
    expect(cell.id).toBe('c:ZZ031182');
    expect(cell.text ?? cell.name).toBe(graph.nodes.find((n) => n.id === 'c:ZZ031182')!.text);
  });
});

describe('a refused query is never shown as run, and is told to the model in words (D-31 "say what was not read")', () => {
  it('a write form never reaches Relate: the engine\'s own gate refuses it with the gate words, no cypher_block, no time', async () => {
    const { engine, posted } = await engineWith('ro_cached');
    const r = await cypher(engine, 'MATCH (c:Company) DETACH DELETE c');
    expect(posted).toEqual([]);
    const n = comp<Notice>(r.ui, 'notice');
    expect(n).toMatchObject({ level: 'refused' });
    expect(n!.text).toMatch(/DETACH is not allowed; queries only read|DELETE is not allowed; queries only read/);
    expect(comp<CypherBlock>(r.ui, 'cypher_block')).toBeUndefined();
    expect(r.ms).toBeNull();
  });

  it('a query the watchdog killed is a failure notice with no time and no "Relate ran it" (sec 3.3 timeout words)', async () => {
    const { engine } = await engineWith('ro_cached', { free: async () => { throw new RelateTabError('timeout', null, 'took too long'); } });
    const r = await cypher(engine, 'MATCH (c:Company) RETURN c.id AS id LIMIT 3');
    expect(r.ms).toBeNull();
    expect(comp<CypherBlock>(r.ui, 'cypher_block')).toBeUndefined();
    expect(comp<Notice>(r.ui, 'notice')!.text).toBe('This query ran longer than 5 seconds, so Relate was restarted in your tab. Nothing was changed.');
  });

  it('on an in-memory store tier 2 is off, said in words, and nothing runs (B0-7, Q5)', async () => {
    const { engine, posted } = await engineWith('rw_memory');
    const r = await cypher(engine, 'MATCH (c:Company) RETURN c.id AS id LIMIT 3');
    expect(posted).toEqual([]);
    expect(comp<Notice>(r.ui, 'notice')!.text).toBe(TIER2_OFF_MEMORY);
  });
});
