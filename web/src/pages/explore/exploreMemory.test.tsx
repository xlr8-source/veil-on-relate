// R1 fix (R1-FIX-1203, Codex P1-2; design R1-DESIGN-1202 sec 4): an in-memory store (rw_memory, the fallback when OPFS is unavailable or full) is
// not ready for a proof. Explore has two proof paths for the page's own store, the counts (store line and chips) and the graph read (the picture's
// read line). On rw_memory neither asks Relate or claims it: the snapshot words stay, with no proof attributes. The control case is the same store
// in a read-only mode, where both paths run, so the rw_memory case cannot pass by the runtime merely being quiet.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import healthDemo from '../../fixtures/health_demo.json';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), asked: [] as string[] }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', null); },
}));
vi.mock('../../core/relate', async (orig) => {
  const real = await orig<typeof import('../../core/relate')>();
  const hooks = await import('preact/hooks');
  const rt = {
    dataset: 'demo', state: () => tab.state,
    subscribe: (fn: (s: any) => void) => { tab.subs.add(fn); return () => { tab.subs.delete(fn); }; },
    start: () => {},
    async fixed(ref: any, params: any) {
      tab.asked.push(ref.id);
      const rows = ref.id === 'counts_nodes' ? [{ l: ['Company', 'Named'], k: 5003 }] : ref.id === 'counts_rels' ? [{ t: 'CONTROLS', k: 4864 }] : [];
      return { columns: [], rows, truncated: false, ms: 2, wall_ms: 5, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: 'x', params };
    },
    free: async () => { throw new Error('no'); }, runner: () => null, close: async () => {},
  };
  return {
    ...real,
    tabRuntime: () => rt,
    useRelateAutoStart: () => {},
    useRelateTab: () => {
      const [s, set] = hooks.useState(tab.state);
      hooks.useEffect(() => { tab.subs.add(set); return () => { tab.subs.delete(set); }; }, []);
      return s;
    },
  };
});

const { Explore } = await import('./Explore');
/** The page's own store: the demo door's Health names the demo snapshot (its fingerprint), so the picture's read line is on the page. */
const DEMO_SHA = healthDemo.store.sha;
const SNAPSHOT = { nodes: [{ id: 'c:1', label: 'Company', text: 'Tiny Ltd', sub: 'ZZ000001', badge: null }], edges: [], layout: { 'c:1': [0, 0] } };
const ready = (mode: string) => ({ s: 'ready', store: { dataset: 'demo', mode, key: null, relate: '1.0.1', counts: {}, manifest_sha256: DEMO_SHA }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });
const PROOF_READS = ['counts_nodes', 'counts_rels', 'graph_nodes', 'graph_links'];
const SNAPSHOT_FACTS = ['488', '491', 'Not counted yet'];   // the facts box's companies, control links and read time before Relate counted (OWNER-963: the store line is gone)

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  Object.assign(tab, { state: { s: 'off' }, asked: [] });
  tab.subs.clear();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState() {}, pushState() {} }, location: { hash: '#/explore' }, addEventListener() {}, removeEventListener() {} });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function open(state: any) {
  const { render } = await import('preact');
  const b = createFixtureBackend({ dataset: 'demo', loadDemo: async () => SNAPSHOT });
  const backend: Backend = { ...b, async health() { return { ...(await b.health()), agent: 'replay_only' }; } };
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, mode: 'relate' })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  await act(async () => { tab.state = state; for (const f of [...tab.subs]) f(state); await vi.advanceTimersByTimeAsync(5); });
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
}
const readRow = () => root!.byAttr('data-facts', 'read')[0]!;
const facts = () => ['companies', 'links', 'read'].map((k) => root!.byAttr('data-facts', k)[0]!.text);
const proofReads = () => tab.asked.filter((id) => PROOF_READS.includes(id));

describe('Explore: which stores prove the page\'s figures', () => {
  it('control: a read-only store on the page\'s snapshot runs both proof paths (counts and the graph read); the counts say so in the facts box, and no line over the graph says the read (OWNER-963)', async () => {
    await open(ready('ro_cached'));
    expect([...new Set(proofReads())].sort()).toEqual([...PROOF_READS].sort());
    expect(readRow().getAttribute('data-relate-run')).toBe('counts');
    expect(root!.byAttr('data-explore', 'graph-read')).toHaveLength(0);
    expect(root!.byAttr('data-relate-run', 'graph_projection')).toHaveLength(0);
  });
  it('an in-memory store (rw_memory) is not ready: neither proof path asks Relate, and the facts box keeps the snapshot\'s figures with no proof attributes', async () => {
    await open(ready('rw_memory'));
    expect(proofReads()).toEqual([]);
    expect(facts()).toEqual(SNAPSHOT_FACTS);
    expect(root!.byAttr('data-relate-run')).toHaveLength(0);
  });
});
