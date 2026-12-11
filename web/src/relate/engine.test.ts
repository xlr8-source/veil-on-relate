import { describe, expect, it, vi } from 'vitest';
import graph from '../fixtures/graph.json';
import ownersOf from '../fixtures/tool_owners_of.json';
import type { Backend, GraphData, Health, ToolResult } from '../backend/types';
import { createFixtureBackend } from '../backend/fixture';
import type { StoreInfo } from '../core/relate/protocol';
import type { RunResult, TabRuntime, TabState } from '../core/relate/runner';
import { engineFor } from './engine';

const data = graph as unknown as GraphData;
const health = (door: Health['door']): Health => ({ door, store: { sha: 'x'.repeat(64), counts: {} }, agent: 'replay_only', relate: '1.0.1' });
const b = createFixtureBackend();
const SHA = 'x'.repeat(64);
const STORE: StoreInfo = { dataset: 'demo', mode: 'rw_memory', key: null, relate: '1.0.1', counts: { nodes: {}, rels: {} } as StoreInfo['counts'], manifest_sha256: SHA };
/** A runtime double in a given state; fixed() answers no rows in 2 ms. */
function tabIn(st: TabState): TabRuntime & { fixedCalls: number } {
  const t = {
    dataset: 'demo' as const, fixedCalls: 0, state: () => st, subscribe: () => () => {}, start: vi.fn(), free: vi.fn(), runner: () => null, close: async () => {},
    async fixed(_ref: unknown, params: Record<string, never>): Promise<RunResult> {
      t.fixedCalls += 1;
      return { columns: [], rows: [], truncated: false, ms: 2, wall_ms: 9, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
    },
  };
  return t as unknown as TabRuntime & { fixedCalls: number };
}
const readyTab = (store: Partial<StoreInfo> = {}) => tabIn({ s: 'ready', store: { ...STORE, ...store }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });

describe('engineFor: who ran it, said by the door', () => {
  it('fixture door and unknown door: the page engine, and none until the graph has loaded', async () => {
    expect(engineFor(health('fixture'), b, null)).toBeNull();
    expect(engineFor(null, b, null)).toBeNull();
    for (const h of [health('fixture'), null]) {
      const e = engineFor(h, b, data)!;
      expect(e.ranBy).toBe('page');
      const r = await e.run('owners', { company: 'c:ZZ000501' });
      expect(r.ranBy).toBe('page');
      expect(r.ms).toBeNull();
    }
  });

  it('never calls a backend tool on the page engine', async () => {
    const spy = vi.spyOn(b, 'tool');
    await engineFor(health('fixture'), b, data)!.run('loops', { company: 'c:ZZ000511' });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('site door while the tab runtime is not wired: the page answers, so nothing claims "in your browser tab"', async () => {
    const tool = vi.fn();
    const e = engineFor(health('site'), { ...b, tool } as Backend, data, false)!;
    expect(e.ranBy).toBe('page');
    const r = await e.run('owners', { company: 'c:ZZ000501', n: 4 });
    expect(r.ranBy).toBe('page');
    expect(r.ms).toBeNull();
    expect(tool).not.toHaveBeenCalled();
    expect(engineFor(health('site'), b, null, false)).toBeNull();
  });

  // R2 W5b (DEV-1 in reports/R2-W5b.md): with the flip, "in your browser tab" comes only from the tab engine over a ready runtime. The site door's
  // old relate_tab branch ran the BACKEND's tools (which the site's fixture door does not run) under the tab's name; it is gone. The site door
  // with no tab runtime given (hosted.ts asks this way) is the page.
  it('site door, wired, but no tab runtime given (hosted.ts, a page with no runtime): the page answers; no backend tool; never relate_tab', async () => {
    const tool = vi.fn();
    for (const wired of [true, false]) {
      const e = engineFor(health('site'), { ...b, tool } as Backend, data, wired)!;
      expect(e.ranBy).toBe('page');
      expect((await e.run('owners', { company: 'c:ZZ000501', n: 4 })).ranBy).toBe('page');
    }
    expect(tool).not.toHaveBeenCalled();
  });

  it('local door: the backend tool runs it, ranBy relate_local, ms is the envelope\'s elapsed_ms (wired or not)', async () => {
    for (const wired of [true, false]) {
      const calls: [string, unknown][] = [];
      const fake: Backend = {
        ...b,
        async tool(name, args) {
          calls.push([name, args]);
          const r = structuredClone(ownersOf) as unknown as ToolResult;
          r.envelope.elapsed_ms = 7;
          return r;
        },
      };
      const e = engineFor(health('local'), fake, data, wired, readyTab())!;
      expect(e.ranBy).toBe('relate_local');
      const r = await e.run('owners', { company: 'c:ZZ000501', n: 4 });
      expect(calls).toEqual([['owners_of', { id: 'c:ZZ000501', max_depth: 4 }]]);
      expect(r.ranBy).toBe('relate_local');
      expect(r.ms).toBe(7);
      expect(r.ui.format).toBe('ubograph-ui/1');
      expect(r.template).toBe('owners');
    }
  });

  it('a local engine refuses bad input before it calls the backend, and a failing backend becomes an error notice with no ms', async () => {
    const tool = vi.fn(async () => { throw new Error('down'); });
    const e = engineFor(health('local'), { ...b, tool } as Backend, data)!;
    const bad = await e.run('owners', { company: 'nope' });
    expect(tool).not.toHaveBeenCalled();
    expect(bad.ui.components[0]).toMatchObject({ kind: 'notice', level: 'refused', code: 'bad_args' });
    const down = await e.run('owners', { company: 'c:ZZ000501' });
    expect(down.ui.components[0]).toMatchObject({ kind: 'notice', level: 'error', code: 'failed' });
    expect(down.ms).toBeNull();
  });

  it('a local search asks find_company and keeps only Company ids it can name from the graph', async () => {
    const fake: Backend = { ...b, async tool() { return { envelope: { ...(ownersOf as any).envelope, data: { count: 3, matches: ['c:ZZ000501', 'p:P501', 'c:ZZ999999'] } }, ui: (ownersOf as any).ui }; } };
    const hits = await engineFor(health('local'), fake, data)!.search('brindle');
    expect(hits).toEqual([{ id: 'c:ZZ000501', label: 'Company', text: 'Brindle Mill Foods Ltd', sub: 'ZZ000501' }]);
  });

  it('no door has Cypher at G1b', () => {
    for (const d of ['fixture', 'local', 'site'] as const) expect(engineFor(health(d), b, data)!.cypher).toBeUndefined();
  });

  it('AI-T2: every engine over a graph names ids by that graph, in the order asked, leaving out ids it does not hold', () => {
    for (const d of ['fixture', 'local'] as const) {
      const c = engineFor(health(d), b, data)!.chips!(['c:ZZ000501', 'c:NOPE', 'p:P501'], ['r:503', 'r:NOPE']);
      expect(c.nodes.map((n) => [n.id, n.text]), d).toEqual([['c:ZZ000501', 'Brindle Mill Foods Ltd'], ['p:P501', 'Jane D.']]);
      expect(c.edges.map((e) => [e.id, e.text]), d).toEqual([['r:503', '75 percent or more']]);
    }
  });
});

describe('engineFor: the tab branch (R2 W5b, RELATE-DESIGN sec 2.2): Relate in the tab only when it is wired, the store is the page\'s, and the door is the page\'s', () => {
  it('wired + ready + the same snapshot, on the fixture or the site door: the tab engine; its run is Relate\'s, with the engine time', async () => {
    for (const door of ['fixture', 'site'] as const) {
      const tab = readyTab();
      const e = engineFor(health(door), b, data, true, tab)!;
      expect(e.ranBy, door).toBe('relate_tab');
      const r = await e.run('owners', { company: 'c:ZZ000501', n: 4 });
      expect([r.ranBy, r.ms], door).toEqual(['relate_tab', 2]);
      expect(tab.fixedCalls, door).toBe(1);
    }
  });
  it('a stale store never answers when its snapshot sha differs', () => {
    expect(engineFor(health('fixture'), b, data, true, readyTab({ manifest_sha256: 'y'.repeat(64) }))!.ranBy).toBe('page');
  });
  it('not wired: the page, whatever the runtime says', () => {
    expect(engineFor(health('fixture'), b, data, false, readyTab())!.ranBy).toBe('page');
  });
  it('starting (off before the auto-start, loading, restarting): the tab engine, whose Run waits for Relate (tabEngine.test.ts)', () => {
    for (const st of [{ s: 'off' }, { s: 'loading', phase: 'nodes', done: 1, total: 5 }, { s: 'restarting', reason: 'timeout' }] as TabState[]) {
      expect(engineFor(health('fixture'), b, data, true, tabIn(st))!.ranBy, st.s).toBe('relate_tab');
    }
  });
  it('failed: the page engine', () => {
    expect(engineFor(health('fixture'), b, data, true, tabIn({ s: 'failed', code: 'unsupported' }))!.ranBy).toBe('page');
  });
  it('no graph yet: no engine; no Health (door not known): the page, never the tab', () => {
    expect(engineFor(health('fixture'), b, null, true, readyTab())).toBeNull();
    expect(engineFor(null, b, data, true, readyTab())!.ranBy).toBe('page');
  });
  it('the default reads RELATE_TAB_WIRED, which W5b flips: a ready same-snapshot runtime is the tab engine with no flag given', () => {
    expect(engineFor(health('fixture'), b, data, undefined, readyTab())!.ranBy).toBe('relate_tab');
  });
});
