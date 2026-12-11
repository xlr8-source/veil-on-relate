// R2 W5b on the Explore page: the Ask tab's typed-Cypher notice follows the runtime of Relate in the tab (WOA-WORDING reconcile, Orbit). The runtime is a
// double (its state is set by the test); the auto-start hook is the one start and is stubbed; the backend is the fixture door with a Health that names the
// double's snapshot. "Trace shows the Cypher it runs" is said only while Relate is ready in the tab; before, and after a failure or a restart, the always-true line.
// OWNER-963 (owner #963): Trace's question form is gone, and with it the header, the Run button and the Cypher bar this file used to follow Relate with; the
// tests that read them went with it. With AI never names Relate in the tab (until R4 the agent runs on hosted.ts's own engine).
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend, Health } from '../../backend/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const SHA = 'f'.repeat(64);
const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), allowed: true, starts: 0, posted: [] as any[], ms: 3 }));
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

const { Explore } = await import('./Explore');
const READY = { s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: {}, manifest_sha256: SHA }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } };

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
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

function backend(agent: Health['agent'] = 'replay_only'): Backend {
  const b = createFixtureBackend();
  return { ...b, async health() { const x = await b.health(); return { ...x, agent, store: { ...x.store, sha: SHA } }; } };
}
async function mount(b: Backend = backend()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: b }, h(Explore, { speech: null, mode: 'relate' })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  return root;
}
const setTab = (s: any) => act(async () => { tab.state = s; for (const f of [...tab.subs]) f(s); await vi.advanceTimersByTimeAsync(5); });

describe('Explore: the With AI label follows the door, not the tab (R4 moves the agent\'s tools)', () => {
  it('a hosted agent with Relate ready in the tab: the With AI label stays "AI + VEIL"; its line is the approved one (owner #1046)', async () => {
    const r = await mount(backend('hosted'));
    await setTab(READY);
    const chat = r.byClass('chat-head')[0]!;
    expect(chat.byClass('mode-head-label')[0]!.text).toBe('AI + VEIL');
    expect(chat.byClass('mode-head-line')[0]!.text).toBe('Relate runs the queries, right in your browser.');
  });
});

// WOA-WORDING reconcile (Orbit, 20 Nov): the Ask tab's typed-Cypher notice says "Trace shows the Cypher it runs" only while Relate is ready in the tab; before, the always-true line.
const NOTICE_RUNS = 'Ask takes plain questions, not typed Cypher. Trace shows the Cypher it runs.';
const NOTICE_FIXED = 'Ask takes plain questions, not typed Cypher. Trace shows the fixed Cypher query for each question.';
/** The Landing hands over typed Cypher (#/explore?ask=MATCH ...): the Ask tab gets it (askRoute) and answers with its notice. */
async function handCypher(state: unknown) {
  const { render } = await import('preact');
  tab.state = state;
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend() }, h(Explore, { speech: null, ask: 'MATCH (c:Company) RETURN c LIMIT 3' })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  return root.byClass('chat-notice').map((n) => n.text);
}

describe('WOA-WORDING reconcile: the Ask notice follows the engine (Orbit)', () => {
  it('the Ask tab\'s typed-Cypher notice: "the Cypher it runs" only while Relate is ready in the tab', async () => {
    for (const [state, allowed, want] of [
      [{ s: 'off' }, true, NOTICE_FIXED],
      [{ s: 'loading', phase: 'nodes', done: 1, total: 9 }, true, NOTICE_FIXED],
      [READY, true, NOTICE_RUNS],
      [{ s: 'failed', code: 'fetch_failed' }, true, NOTICE_FIXED],
      [READY, false, NOTICE_RUNS],
      [{ s: 'off' }, false, NOTICE_FIXED],
      [{ ...READY, store: { ...READY.store, manifest_sha256: 'e'.repeat(64) } }, true, NOTICE_FIXED],
    ] as const) {
      if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
      tab.allowed = allowed;
      expect(await handCypher(state), JSON.stringify([state, allowed])).toEqual([want]);
    }
  });
});

// WOA-WORDING fix2 (re-check RC-MUST-1): a claim already on screen follows the state it names. The Ask notice is a present-tense line about Trace, so its words
// are picked when drawn: after a late failure it drops the Relate claim.
async function mountWith(b: Backend, extra: Record<string, unknown>) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: b }, h(Explore, { speech: null, ...extra })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(100); });
  return root;
}
const notices = (r: FakeElement) => r.byClass('chat-notice').map((n) => n.text);

describe('WOA-WORDING fix2: claims on screen follow the state they name', () => {
  it('the Ask notice said "the Cypher it runs" while Relate was ready; after a late failure the same notice drops the Relate claim (re-check P1)', async () => {
    tab.state = READY;
    const r = await mountWith(backend(), { ask: 'MATCH (c:Company) RETURN c LIMIT 3' });
    expect(notices(r)).toEqual([NOTICE_RUNS]);
    await setTab({ s: 'failed', code: 'unstable' });
    for (let i = 0; i < 3; i++) await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(notices(r)).toEqual([NOTICE_FIXED]);
    expect(r.text).not.toContain(NOTICE_RUNS);
  });
  it('the Ask notice while Relate restarts after it was ready: the always-true line, never "the Cypher it runs"', async () => {
    tab.state = READY;
    const r = await mountWith(backend(), { ask: 'MATCH (c:Company) RETURN c LIMIT 3' });
    expect(notices(r)).toEqual([NOTICE_RUNS]);
    await setTab({ s: 'restarting', reason: 'trap' });
    expect(notices(r)).toEqual([NOTICE_FIXED]);
  });
});
