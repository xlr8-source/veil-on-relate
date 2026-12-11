// REVIEW-1205-G P2-1 (OWNER-1064): the demo's Browse list shows all ten sorts at once because this build ships what Relate finds in that file (browse.ts shippedSorts), and Relate in the tab
// then reads them. That promise needs a Relate read. A tab that is ready but holds the store in memory only (rw_memory: no OPFS, no room, a locked store) is not ready for the report
// (reportReady), so the report runs on the page's own engine, which has no `query`: nothing ever reads, and a pick of Owners or Status said "Sorting..." for good. That state offers what
// the page can sort by itself, name and number, as before OWNER-1064. A tab that is still loading keeps the ten (the control: the table is not dropped for everyone).
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import healthDemo from '../../fixtures/health_demo.json';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>() }));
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
    async fixed(ref: any, params: any) { return { columns: [], rows: [], truncated: false, ms: 2, wall_ms: 5, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: 'x', params }; },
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
const DEMO_SHA = healthDemo.store.sha;
const SNAPSHOT = {
  nodes: [
    { id: 'c:1', label: 'Company', text: 'Alder Ltd', sub: 'ZZ000001', badge: null },
    { id: 'c:2', label: 'Company', text: 'Birch Ltd', sub: 'ZZ000002', badge: null },
  ],
  edges: [], layout: { 'c:1': [0, 0], 'c:2': [1, 1] },
};
const ready = (mode: string) => ({ s: 'ready', store: { dataset: 'demo', mode, key: null, relate: '1.0.1', counts: {}, manifest_sha256: DEMO_SHA }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  tab.state = { s: 'off' };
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

/** The sorts the Browse companies list offers on the demo's Health with the tab in `state`. */
async function sortsWith(state: any): Promise<string[]> {
  const { render } = await import('preact');
  const b = createFixtureBackend({ dataset: 'demo', loadDemo: async () => SNAPSHOT });
  const backend: Backend = { ...b, async health() { return { ...(await b.health()), agent: 'replay_only' }; } };
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, mode: 'relate' })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  await act(async () => { tab.state = state; for (const f of [...tab.subs]) f(state); await vi.advanceTimersByTimeAsync(5); });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root.byAttr('aria-label', 'Browse companies')[0]!.byTag('option').map((o) => o.text);
}

describe('Browse companies on the demo: the shipped sorts need a Relate read', () => {
  it('a ready tab that holds the store in memory only (rw_memory) offers name and number, not ten sorts that can never fill', async () => {
    expect(await sortsWith(ready('rw_memory'))).toEqual(['Company name', 'Company number']);
  });

  it('control: a tab that is still loading keeps the ten sorts the build ships', async () => {
    expect(await sortsWith({ s: 'loading' })).toHaveLength(10);
  });
});
