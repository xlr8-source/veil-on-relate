// R1 S6: Home runs the worked example live on Relate in the tab, and warms Relate for Explore. useHomeRun in the fake DOM, over a runtime
// double whose state the test sets and whose fixed runs answer with the test's rows and ms:
//  - nothing starts while the example is not in view; once in view it starts after the first paint, through the shared auto-start rules;
//  - with Save-Data it never starts, and the run stays recorded;
//  - ready on the store Home's Health names: the worked example runs once (the owners template, DEMO_OWNERS), and the run is live with the
//    template's own engine ms and row count, plus the store counts once both count reads are back;
//  - ready on a store with another sha: no query, the run stays recorded; a failed tab is unavailable.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Health } from '../../backend/types';
import healthDemo from '../../fixtures/health_demo.json';
import { FakeElement, installDom } from '../../genui/testdom';

const SHA = healthDemo.store.sha;
const tab = vi.hoisted(() => ({
  state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), asked: [] as any[], starts: 0,
  env: { saveData: false, deviceMemory: null as number | null }, idle: [] as (() => void)[],
}));
vi.mock('../../core/relate', async (orig) => {
  const real = await orig<typeof import('../../core/relate')>();
  const { makeHooks } = await import('../../core/relate/hooks');
  const rt: any = {
    dataset: 'demo', state: () => tab.state,
    subscribe: (fn: (s: any) => void) => { tab.subs.add(fn); return () => { tab.subs.delete(fn); }; },
    start: () => { tab.starts += 1; },
    async fixed(ref: any, params: any) {
      tab.asked.push({ ref, params });
      if (ref.source === 'template') return { columns: ['path'], rows: [{ path: 1 }, { path: 2 }], truncated: false, ms: 7.5, wall_ms: 9, text: 'MATCH owners', params };
      if (ref.id === 'counts_nodes') return { columns: ['l', 'k'], rows: [{ l: ['Company'], k: 5003 }], truncated: false, ms: 1, wall_ms: 2, text: 'x', params };
      if (ref.id === 'counts_rels') return { columns: ['t', 'k'], rows: [{ t: 'CONTROLS', k: 4864 }], truncated: false, ms: 1, wall_ms: 2, text: 'x', params };
      // the graph projection: the worked example's company alone (the template's rows above name no path the page draws)
      const rows = ref.id === 'graph_nodes' ? [{ labels: ['Company'], id: 'c:ZZ030010', name: 'Brindle Property Ltd', number: 'ZZ030010' }] : [];
      return { columns: [], rows, truncated: false, ms: 3, wall_ms: 4, text: 'x', params };
    },
    free: async () => { throw new Error('no'); }, runner: () => null, close: async () => {},
  };
  const hooks = makeHooks({ get: () => rt, env: () => tab.env, scheduler: { setTimeout: (fn: () => void) => { tab.idle.push(fn); return 0; }, clearTimeout() {} } });
  return { ...real, tabRuntime: () => rt, useRelateTab: hooks.useRelateTab, useRelateAutoStart: hooks.useRelateAutoStart };
});

const { useHomeRun } = await import('./useHomeRun');
type Run = ReturnType<typeof useHomeRun>;

const health = (sha = SHA) => ({ store: { sha } }) as unknown as Health;
const ready = (sha = SHA) => ({ s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: {}, manifest_sha256: sha }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });
const settle = async () => { for (let i = 0; i < 4; i++) await act(async () => { for (let j = 0; j < 10; j++) await Promise.resolve(); }); };

let undo: (() => void) | null = null;
let root: FakeElement;
let seen: Run[];
beforeEach(() => {
  undo = installDom();
  Object.assign(tab, { state: { s: 'off' }, asked: [], starts: 0, env: { saveData: false, deviceMemory: null }, idle: [] });
  tab.subs.clear();
  root = new FakeElement('div', null);
  seen = [];
});
afterEach(async () => {
  await act(() => { render(null, root as unknown as Element); });
  undo?.();
});

function Probe({ inView, h: hl }: { inView: boolean; h: Health | null }) {
  seen.push(useHomeRun(inView, hl));
  return null;
}
const draw = async (inView: boolean, hl: Health | null = health()) => { await act(() => { render(h(Probe, { inView, h: hl }), root as unknown as Element); }); };
const firstPaint = async () => { await act(() => { for (const f of tab.idle.splice(0)) f(); }); };
const setTab = async (s: any) => { await act(() => { tab.state = s; for (const f of [...tab.subs]) f(s); }); await settle(); };
const owners = () => tab.asked.filter((a) => a.ref.source === 'template');

describe('useHomeRun', () => {
  it('nothing starts while the example is not in view, and the run is the recording', async () => {
    await draw(false);
    await firstPaint();
    expect(tab.idle).toHaveLength(0);
    expect(tab.starts).toBe(0);
    expect(seen.at(-1)).toEqual({ kind: 'recorded' });
  });

  it('once in view it starts Relate after the first paint, once; while it loads the run is starting', async () => {
    await draw(false);
    await draw(true);
    expect(tab.starts).toBe(0); // not in the render, after the first paint
    await firstPaint();
    expect(tab.starts).toBe(1);
    await setTab({ s: 'loading', phase: 'nodes', done: 0, total: 3 });
    expect(seen.at(-1)).toEqual({ kind: 'starting' });
    await draw(true);
    await firstPaint();
    expect(tab.starts).toBe(1);
  });

  it('never starts with Save-Data, and stays recorded', async () => {
    tab.env = { saveData: true, deviceMemory: null };
    await draw(true);
    await firstPaint();
    expect(tab.starts).toBe(0);
    expect(seen.at(-1)).toEqual({ kind: 'recorded' });
  });

  it('ready on the store Health names: the worked example runs once, live with the template\'s own ms and rows, then the counts', async () => {
    await draw(true);
    await firstPaint();
    await setTab(ready());
    expect(owners()).toEqual([{ ref: { source: 'template', id: 'owners', values: { company: 'c:ZZ030010', n: 8 } }, params: {} }]);
    expect(seen.at(-1)).toEqual({ kind: 'live', ms: 7.5, rows: 2, counts: { companies: 5003, links: 4864 } });
    await setTab(ready());
    await draw(true);
    await settle();
    expect(owners()).toHaveLength(1);
  });

  it('ready but not in view: no query yet (the tab may be warm from Explore); it runs once the example scrolls into view', async () => {
    tab.state = ready();
    await draw(false);
    await settle();
    expect(owners()).toHaveLength(0);
    expect(seen.at(-1)).toEqual({ kind: 'recorded' });
    await draw(true);
    await settle();
    expect(owners()).toHaveLength(1);
    expect(seen.at(-1)).toMatchObject({ kind: 'live', ms: 7.5, rows: 2 });
  });

  it('a store with another sha stays recorded and runs no query', async () => {
    await draw(true);
    await firstPaint();
    await setTab(ready('e'.repeat(64)));
    expect(owners()).toHaveLength(0);
    expect(seen.at(-1)).toEqual({ kind: 'recorded' });
  });

  it('no Health yet: recorded, and no query even on a ready store', async () => {
    tab.state = ready();
    await draw(true, null);
    await settle();
    expect(owners()).toHaveLength(0);
    expect(seen.at(-1)).toEqual({ kind: 'recorded' });
  });

  it('a failed tab is unavailable', async () => {
    await draw(true);
    await firstPaint();
    await setTab({ s: 'failed', code: 'fetch_failed' });
    expect(seen.at(-1)).toEqual({ kind: 'unavailable' });
  });
});
