// TRAIN1-SEAM (SHOULD-1 of TRAIN1-CHECK-1128): see the test below.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend, Health } from '../../backend/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import uiText from '../../../../contracts/ui_text.json';

const SHA = 'f'.repeat(64);
const seen = vi.hoisted(() => ({ starting: [] as unknown[] }));
const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), allowed: true, starts: 0, posted: [] as any[], ms: 3 }));
vi.mock('../../graph/tabData', async (orig) => ({ ...(await orig<typeof import('../../graph/tabData')>()), readTabProjection: () => new Promise(() => {}) }));
vi.mock('../../chat', async (orig) => {
  const real = await orig<typeof import('../../chat')>();
  return { ...real, ChatPanel: (p: any) => { seen.starting.push(p.starting); return h('div', null); } };
});
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', null); },
}));
vi.mock('../../core/relate', async (orig) => {
  const real = await orig<typeof import('../../core/relate')>();
  const hooks = await import('preact/hooks');
  const graph = (await import('../../fixtures/graph.json')).default as any;
  const rt = {
    dataset: 'demo', state: () => tab.state,
    subscribe: (fn: (s: any) => void) => { tab.subs.add(fn); return () => { tab.subs.delete(fn); }; },
    start: () => { tab.starts += 1; },
    async fixed(ref: any, params: any) {
      tab.posted.push({ ref, params });
      const rows = ref.id === 'find_company'
        ? graph.nodes.filter((n: any) => n.label === 'Company' && n.text.toLowerCase().includes(params.q)).map((n: any) => ({ id: n.id }))
        : [];
      return { columns: [], rows, truncated: false, ms: tab.ms, wall_ms: 50, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
    },
    free: async () => { throw new Error('no'); }, runner: () => null, close: async () => {},
  };
  return {
    ...real,
    tabRuntime: () => rt,
    useRelateAutoStart: () => {},
    autoStartsHere: () => tab.allowed,
    useRelateTab: () => {
      const [s, set] = hooks.useState(tab.state);
      hooks.useEffect(() => { tab.subs.add(set); return () => { tab.subs.delete(set); }; }, []);
      return s;
    },
  };
});

// TRAIN1-SEAM: the chat's `starting` (the mascot's cold-start hold) must stay true until Relate has read its rows. Since INSIGHTS-STORE the page graph is
// drawn at once, so `!stage.graph` no longer covers the read; `stage.reading` does. Here the tab is ready and its rows never land.
const { Explore } = await import('./Explore');
const SHA_READY = { s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: {}, manifest_sha256: SHA }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } };

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  seen.starting.length = 0;
  Object.assign(tab, { state: { s: 'off' }, allowed: true, starts: 0, posted: [], ms: 3 });
  tab.subs.clear();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState() {}, pushState() {} }, location: { hash: '#/explore' }, addEventListener() {}, removeEventListener() {},
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

describe('Explore: the chat stays "starting" until Relate has read its rows', () => {
  it('tab ready, rows not landed (stage.reading), page graph already drawn: the chat is still starting', async () => {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    const b = createFixtureBackend();
    const backend: Backend = { ...b, async health() { const x = await b.health(); return { ...x, agent: 'replay_only', store: { ...x.store, sha: SHA } } as Health; } };
    await act(async () => {
      render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, mode: 'ai' })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(10);
    });
    tab.state = SHA_READY;
    await act(async () => { for (const f of [...tab.subs]) f(SHA_READY); await vi.advanceTimersByTimeAsync(50); });
    expect(seen.starting.length).toBeGreaterThan(0);
    expect(seen.starting[seen.starting.length - 1]).toBe(true);
  });
});
