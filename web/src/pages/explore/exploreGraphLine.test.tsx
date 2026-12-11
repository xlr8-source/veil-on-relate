// R3b GRAPH-LINE on the Explore page (RELATE-DESIGN sec 3.2: "Explore.tsx: one hook call and one prop"; Orbit Q13): Explore hands the graph
// `relate` from useGraphSource. The runtime is a double (its state is set by the test) and GraphPanel is a double that keeps its props.
//  - starting: no source, phase starting; ready on the page's own store: a source, phase ready; failed: no source, phase failed;
//  - Save-Data or low memory (auto-start declined, the browser could run Relate): phase declined and a starter; pressing it starts Relate
//    once; nothing starts it by itself;
//  - Explore.tsx has one useGraphSource call, one `relate` prop and no start call of its own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import type { GraphRelate } from '../../graph/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const SHA = 'f'.repeat(64);
const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), env: 'ok' as 'ok' | 'declined' | 'unsupported', starts: 0, relate: [] as any[] }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { tab.relate.push(p.relate); useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', null); },
}));
vi.mock('../../core/relate', async (orig) => {
  const real = await orig<typeof import('../../core/relate')>();
  const hooks = await import('preact/hooks');
  const rt = {
    dataset: 'demo', state: () => tab.state,
    subscribe: (fn: (s: any) => void) => { tab.subs.add(fn); return () => { tab.subs.delete(fn); }; },
    start: () => { tab.starts += 1; },
    async fixed(_ref: any, params: any) {
      return { columns: [], rows: [], truncated: false, ms: 3, wall_ms: 5, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
    },
    free: async () => { throw new Error('no'); }, runner: () => null, close: async () => {},
  };
  return {
    ...real,
    tabRuntime: () => rt,
    useRelateAutoStart: () => {},
    // the browser: 'ok' auto-starts; 'declined' has Save-Data on (allowed only with it off); 'unsupported' has no Worker (never allowed)
    autoStartsHere: (_route: string, env?: { saveData: boolean }) => (tab.env === 'ok' ? true : tab.env === 'declined' ? env?.saveData === false : false),
    useRelateTab: () => {
      const [s, set] = hooks.useState(tab.state);
      hooks.useEffect(() => { tab.subs.add(set); return () => { tab.subs.delete(set); }; }, []);
      return s;
    },
  };
});

const { Explore } = await import('./Explore');
const READY = { s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: {}, manifest_sha256: SHA }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } };

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  Object.assign(tab, { state: { s: 'off' }, env: 'ok', starts: 0, relate: [] });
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

function backend(): Backend {
  const b = createFixtureBackend();
  return { ...b, async health() { const x = await b.health(); return { ...x, agent: 'replay_only', store: { ...x.store, sha: SHA } }; } };
}
async function mount() {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend() }, h(Explore, { speech: null, mode: 'relate' })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
}
const setTab = async (s: any) => {
  await act(async () => { tab.state = s; for (const f of [...tab.subs]) f(s); await vi.advanceTimersByTimeAsync(5); });
  // The projection effects begin on the ready render, and the two worker replies arrive on the following turn.
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
};
const relate = (): GraphRelate => tab.relate[tab.relate.length - 1];

describe('Explore hands the graph `relate` from useGraphSource', () => {
  it('starting, then ready on the page\'s store, then failed: the source exists only while ready; nothing starts Relate', async () => {
    await mount();
    expect(relate()).toMatchObject({ source: null, phase: 'starting', onStart: null });
    await setTab({ s: 'loading', phase: 'rels', done: 1, total: 3 });
    expect(relate()).toMatchObject({ source: null, phase: 'starting' });
    await setTab(READY);
    expect(relate().phase).toBe('ready');
    expect(typeof relate().source?.plan).toBe('function');
    await setTab({ s: 'failed', code: 'fetch_failed' });
    expect(relate()).toMatchObject({ source: null, phase: 'failed', onStart: null });
    expect(tab.starts).toBe(0);
  });

  it('Save-Data or low memory: declined, with a starter; one press starts Relate once, and the line then says it is starting', async () => {
    tab.env = 'declined';
    await mount();
    expect(relate().phase).toBe('declined');
    expect(tab.starts).toBe(0);
    await act(async () => { relate().onStart!(); await vi.advanceTimersByTimeAsync(1); });
    expect(tab.starts).toBe(1);
    await setTab({ s: 'loading', phase: 'wasm', done: 0, total: 1 });
    expect(relate()).toMatchObject({ phase: 'starting', onStart: null });
    await setTab(READY);
    expect(relate().phase).toBe('ready');
    expect(relate().source).not.toBeNull();
  });

  it('no Worker or no WebAssembly: failed, no starter (a Start would fail at once)', async () => {
    tab.env = 'unsupported';
    await mount();
    expect(relate()).toMatchObject({ phase: 'failed', onStart: null, source: null });
  });

  it('Explore.tsx: one useGraphSource call, one relate prop, and no start call of its own', () => {
    const src = readFileSync(join(__dirname, 'Explore.tsx'), 'utf-8');
    expect(src.match(/useGraphSource\(/g)).toHaveLength(1);
    expect(src.match(/\brelate=\{/g)).toHaveLength(1);
    expect(src).not.toMatch(/\.start\(/);
  });
});
