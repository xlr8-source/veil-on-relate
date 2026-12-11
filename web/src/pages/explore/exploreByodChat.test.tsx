// R3-FIX2-1203 (Codex P1-2): a store swap (open, replace, Back to the demo) starts the chat over. Its answers were drawn from the previous store and carry actions (Show on graph)
// that act on the shared graph by id: after a swap they lit the NEW graph's relationship under the OLD answer's endpoints, and an answer still on its way landed on the new
// store. The chat is now keyed to the store, so its turns, its pending answer and its standing highlight all go with the store they belong to.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { fileOf, gz, withName, world, type World } from '../../byod/byod.testutil';
import { backToDemo, openFile, resetByod } from '../../byod/loaded';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

// One view per mount, as the real GraphPanel makes (Explore keys it to the store): the first mount's view is shared.view; an unmounted one is kept in `gone`.
const shared = vi.hoisted(() => ({ view: null as any, views: [] as any[], gone: new Set<unknown>(), make: null as null | (() => any) }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    useEffect(() => { const v = shared.views.length ? shared.make!() : shared.view; shared.views.push(v); p.onView?.(v); return () => { shared.gone.add(v); }; }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const { Explore } = await import('./Explore');

const QUESTION = 'Who controls Brindle Mill Foods Ltd?';
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let w: World;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.view = graphDouble();
  shared.views = [];
  shared.gone = new Set();
  shared.make = () => graphDouble();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState() {}, pushState() {} }, location: { hash: '#/explore' }, addEventListener() {}, removeEventListener() {} });
  w = world();
  resetByod();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  resetByod();
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

/** Explore on the fixture door with the Landing's question handed over: the chat plays that recorded example as its first turns. */
async function mount(backend = createFixtureBackend()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ask: QUESTION })), root as unknown as Element); await vi.advanceTimersByTimeAsync(700); });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  return root;
}
const turns = (r: FakeElement) => r.byAttr('data-chat', 'turn');
const openMine = () => act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });

describe('the chat across a store swap', () => {
  it('has the handed question and its answer before the swap (the control)', async () => {
    const r = await mount();
    expect(turns(r).map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
  });
  it('opening a file starts the chat over: the demo turns are gone and the handed question is not asked again of the file', async () => {
    const backend = createFixtureBackend();
    const replay = vi.spyOn(backend, 'replay');
    const r = await mount(backend);
    expect(replay).toHaveBeenCalledTimes(1);
    await openMine();
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(1);
    expect(turns(r)).toHaveLength(0);
    expect(replay).toHaveBeenCalledTimes(1);
  });
  it('the chain the demo answer lit on the graph is taken off the screen when the store swaps (the canvas that drew it goes with the store)', async () => {
    const r = await mount();
    const graph = shared.view as ReturnType<typeof graphDouble>;
    const show = r.byAttr('data-control', 'show-on-graph')[0]!;
    await act(async () => { show.click(); await vi.advanceTimersByTimeAsync(10); });
    expect(graph.applied().some((a: { highlight: { nodes: string[] } }) => a.highlight.nodes.length > 0)).toBe(true);
    await openMine();
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(1);
    // R3-FIX3-1203: the graph is keyed to the store, so the demo answer's canvas is unmounted and the file is drawn on a fresh one with nothing lit
    const now = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    expect(now).not.toBe(graph);
    expect(shared.gone.has(graph)).toBe(true);
    expect(now.applied().some((a) => a.highlight.nodes.length > 0 || a.highlight.edges.length > 0)).toBe(false);
  });
  it('going back to the demo starts the chat over again, and the handed question is still not asked a second time of the demo it came from', async () => {
    const backend = createFixtureBackend();
    const replay = vi.spyOn(backend, 'replay');
    const r = await mount(backend);
    await openMine();
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(0);
    expect(turns(r)).toHaveLength(0);
    expect(replay).toHaveBeenCalledTimes(1);
  });
  it('an answer still on its way when the store swaps is dropped: it does not land on the new store', async () => {
    const backend = createFixtureBackend();
    const real = backend.replay.bind(backend);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(backend, 'replay').mockImplementation(async (id: string) => { await gate; return real(id); });
    const r = await mount(backend);
    expect(turns(r).map((t) => t.getAttribute('data-role'))).toEqual(['user']);   // asked, not yet answered
    await openMine();
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    release();
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(turns(r)).toHaveLength(0);
  });
});
