// 16d on the Explore page: the counted figures come from ONE fixed helper run (counts_nodes) on the loaded Relate store, only while Relate is ready.
// R1 S2: the store's figures come from the same hook (useStoreCounts: counts_nodes + counts_rels), with Relate's ms; the snapshot's otherwise.
// OWNER-963 (owner #963): the count chips and the store line over the graph are gone. The same figures are now said in the facts box behind the "?" button next to Save case
// (byod/DataFacts.tsx): its rows say the figures, and the read time row carries the proof attributes (data-relate-run="counts", data-relate-ms) once Relate counted.
// The runtime is a double (its state is set by the test); the rows it answers are what the box must show, never anything typed in the page.
//  - not ready (off, loading, restarting, failed): no Relate figures and no question asked of Relate;
//  - ready: one counts_nodes helper run, then the box with the rows' figures; a new store (new manifest) asks again;
//  - Relate answering with an error, or with a cut-short (truncated) reply: the snapshot's figures, no zero, no message;
//  - the read is on the background lane (the page's own reads that nobody asked for never queue ahead of a Run);
//  - no Relate call but fixed: the page starts and closes nothing for the chips.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const SHA = 'f'.repeat(64);
const ROWS = [{ l: ['Company', 'Named'], k: 5000 }, { l: ['Entity', 'Named'], k: 600 }, { l: ['Person'], k: 4000 }];
const RELS = [{ t: 'CONTROLS', k: 4864 }, { t: 'OFFICER_OF', k: 1126 }, { t: 'MAYBE_SAME', k: 45 }];
const tab = vi.hoisted(() => ({ state: { s: 'off' } as any, subs: new Set<(s: any) => void>(), asked: [] as any[], opts: [] as any[], rows: [] as any[], rels: [] as any[], fail: false, truncated: false, relsTruncated: false, starts: 0 }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', null); },
}));
vi.mock('../../core/relate', async (orig) => {
  const real = await orig<typeof import('../../core/relate')>();
  const hooks = await import('preact/hooks');
  const rt = {
    dataset: 'demo', state: () => tab.state,
    subscribe: (fn: (s: any) => void) => { tab.subs.add(fn); return () => { tab.subs.delete(fn); }; },
    start: () => { tab.starts += 1; },
    async fixed(ref: any, params: any, opts?: any) {
      tab.asked.push({ ref, params });
      tab.opts.push({ id: ref.id, opts });
      if (tab.fail) throw new Error('Relate said no');
      const rels = ref.source === 'helper' && ref.id === 'counts_rels';
      const rows = ref.source === 'helper' && ref.id === 'counts_nodes' ? tab.rows : rels ? tab.rels : [];
      return { columns: ['l', 'k'], rows, truncated: tab.truncated || (rels && tab.relsTruncated), ms: rels ? 2.4 : 3, wall_ms: 5, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: 'x', params };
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
const { useStoreCounts } = await import('./useStoreCounts');
const ready = (sha = SHA) => ({ s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: {}, manifest_sha256: sha }, ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 } });

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  Object.assign(tab, { state: { s: 'off' }, asked: [], opts: [], rows: ROWS, rels: RELS, fail: false, truncated: false, relsTruncated: false, starts: 0 });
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
  await act(async () => { await vi.advanceTimersByTimeAsync(10); });
};
const countsAsked = () => tab.asked.filter((a) => a.ref.source === 'helper' && a.ref.id === 'counts_nodes');
/** One fact of the box ("?" next to Save case), by its data-facts key: companies, people, entities, links, read. */
const fact = (key: string): string | null => root!.byAttr('data-facts', key)[0]?.text ?? null;
/** True once the box carries Relate's proof of the counts (the read time row's data-relate-run). */
const counted = (): boolean => root!.byAttr('data-relate-run', 'counts').length > 0;
/** The figures Relate counted, as the box says them; [] while the box holds the snapshot's (no proof attribute). */
const chips = (): string[] => (counted() ? [`Companies ${fact('companies')}`, `People ${fact('people')}`, `Entities ${fact('entities')}`] : []);

describe('the counted figures in the facts box on Explore', () => {
  it('say nothing and ask nothing while Relate is not ready (off, loading, restarting, failed)', async () => {
    await mount();
    expect(chips()).toEqual([]);
    for (const s of [{ s: 'off' }, { s: 'loading', phase: 'rels', done: 1, total: 3 }, { s: 'restarting', reason: 'trap' }, { s: 'failed', code: 'fetch_failed' }]) {
      await setTab(s);
      expect(chips()).toEqual([]);
      expect(counted()).toBe(false);
    }
    expect(countsAsked()).toHaveLength(0);
  });

  it('ready: one counts_nodes helper run with no params, then the rows\' figures, Company, Person, Entity', async () => {
    await mount();
    await setTab(ready());
    expect(countsAsked()).toEqual([{ ref: { source: 'helper', id: 'counts_nodes' }, params: {} }]);
    expect(chips()).toEqual(['Companies 5,000', 'People 4,000', 'Entities 600']);
  });

  it('the figures are the rows\' figures, whatever they are (a database that is not the demo)', async () => {
    tab.rows = [{ l: ['Company'], k: 12 }, { l: ['Person'], k: 3 }];
    await mount();
    await setTab(ready());
    expect(chips()).toEqual(['Companies 12', 'People 3', 'Entities 0']);   // a label the rows do not hold is a true 0
  });

  it('the chips go when Relate stops being ready, and come back with a new run (its own figures) when it is ready again', async () => {
    await mount();
    await setTab(ready());
    expect(chips()).toHaveLength(3);
    await setTab({ s: 'restarting', reason: 'timeout' });
    expect(chips()).toEqual([]);
    tab.rows = [{ l: ['Company'], k: 7 }];
    await setTab(ready());
    expect(countsAsked()).toHaveLength(2);
    expect(chips()).toEqual(['Companies 7', 'People 0', 'Entities 0']);
  });

  it('the read runs on the background lane, behind the graph and any Run the user starts (as the page\'s other self-started reads do)', async () => {
    await mount();
    await setTab(ready());
    expect(tab.opts.filter((o) => o.id === 'counts_nodes')).toEqual([{ id: 'counts_nodes', opts: { lane: 'background' } }]);
  });

  it('a ready state that repeats itself (same store) asks once', async () => {
    await mount();
    await setTab(ready());
    await setTab(ready());
    expect(countsAsked()).toHaveLength(1);
  });

  it('Relate answering with an error: the snapshot\'s figures, no zero, nothing said, and the page still stands', async () => {
    tab.fail = true;
    await mount();
    await setTab(ready());
    expect(countsAsked()).toHaveLength(1);
    expect(counted()).toBe(false);
    expect(root!.textContent).not.toMatch(/Relate said no/);
  });

  it('rows that hold no kind the page has a word for (only the Meta node): true zeros, never an empty or missing row', async () => {
    tab.rows = [{ l: ['Meta'], k: 1 }];
    await mount();
    await setTab(ready());
    expect(countsAsked()).toHaveLength(1);
    expect(chips()).toEqual(['Companies 0', 'People 0', 'Entities 0']);
  });

  it('a reply that was cut short (truncated) draws nothing: a partial count is never shown as the count', async () => {
    tab.truncated = true;
    await mount();
    await setTab(ready());
    expect(countsAsked()).toHaveLength(1);
    expect(counted()).toBe(false);
  });

  it('a store that is not the page\'s snapshot never answers: no chips, and nothing is asked of it (the same rule as the answers)', async () => {
    await mount();
    await setTab(ready('e'.repeat(64)));
    expect(chips()).toEqual([]);
    expect(countsAsked()).toHaveLength(0);
  });

  it('the chips never start Relate', async () => {
    await mount();
    await setTab(ready());
    expect(tab.starts).toBe(0);
  });
});

describe('the figures belong to the store that is ready now', () => {
  // What the hook RETURNS on each render, from one probe component that stays mounted (act flushes the effect that clears the old figures, so the DOM
  // read after act cannot show the first frame).
  const probe = (frames: (string | null)[]) => {
    function Probe({ s }: { s: any }) { const c = useStoreCounts(s)?.chips; frames.push(c ? c.map((x) => `${x.word} ${x.count}`).join(', ') : null); return null; }
    return async (state: any) => {
      const { render } = await import('preact');
      root ??= new FakeElement('div', null);
      await act(async () => { render(h(Probe, { s: state }), root as unknown as Element); await vi.advanceTimersByTimeAsync(10); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10); }); // R1 S2: the hook awaits two reads
    };
  };
  it('the first frame after Relate stops being ready shows nothing, not the last figures', async () => {
    const frames: (string | null)[] = [];
    const draw = probe(frames);
    await draw(ready());
    expect(frames.at(-1)).toBe('Companies 5000, People 4000, Entities 600');
    frames.length = 0;
    await draw({ s: 'restarting', reason: 'timeout' });
    expect(frames[0]).toBeNull();
  });
  it('the first frame on another store shows nothing, not the first store\'s figures; then the new store\'s own', async () => {
    const frames: (string | null)[] = [];
    const draw = probe(frames);
    await draw(ready());
    expect(frames.at(-1)).toBe('Companies 5000, People 4000, Entities 600');
    frames.length = 0;
    tab.rows = [{ l: ['Company'], k: 7 }];
    await draw(ready('a'.repeat(64)));
    expect(frames[0]).toBeNull();
    expect(frames.at(-1)).toBe('Companies 7');
  });
});

describe('the store figures and the read time (R1 S2)', () => {
  const read = () => root!.byAttr('data-facts', 'read')[0]!;
  it('Relate ready on the page\'s store: Relate\'s figures and its summed engine ms, with the proof attributes', async () => {
    await mount();
    await setTab(ready());
    expect(tab.asked.filter((a) => a.ref.id === 'counts_rels')).toEqual([{ ref: { source: 'helper', id: 'counts_rels' }, params: {} }]);
    expect(tab.opts.filter((o) => o.id === 'counts_rels')).toEqual([{ id: 'counts_rels', opts: { lane: 'background' } }]);
    expect([fact('companies'), fact('people'), fact('entities'), fact('links'), fact('read')]).toEqual(['5,000', '4,000', '600', '4,864', '5 ms']);
    expect(read().getAttribute('data-relate-run')).toBe('counts');
    expect(read().getAttribute('data-relate-ms')).toBe('5');
  });
  it('the number and "ms" never part across a line: a no-break space joins them (R1-FIX-1203)', async () => {
    await mount();
    await setTab(ready());
    expect(read().textContent).toBe('5\u00a0ms');
  });
  it('Relate off: the snapshot words, no Relate claim and no proof attributes', async () => {
    await mount();
    await setTab({ s: 'off' });
    expect([fact('companies'), fact('links'), fact('read')]).toEqual(['6', '8', 'Not counted yet']);   // the snapshot's figures, and no time Relate did not measure
    expect(counted()).toBe(false);
    expect(root!.byAttr('data-facts', 'popover')[0]!.text).not.toMatch(/counted by Relate/);
  });
  it('a cut-short counts_rels reply: no Relate figures anywhere (the whole box falls back to the snapshot\'s)', async () => {
    tab.relsTruncated = true;
    await mount();
    await setTab(ready());
    expect([fact('companies'), fact('links'), fact('read')]).toEqual(['6', '8', 'Not counted yet']);
    expect(counted()).toBe(false);
  });
  it('Relate stops being ready: the box goes back to the snapshot\'s figures at once', async () => {
    await mount();
    await setTab(ready());
    expect(fact('companies')).toBe('5,000');
    await setTab({ s: 'restarting', reason: 'timeout' });
    expect([fact('companies'), fact('links'), fact('read')]).toEqual(['6', '8', 'Not counted yet']);
  });
  it('the hook never gives the last store\'s figures for a frame (companies, links, ms)', async () => {
    const frames: (string | null)[] = [];
    function Probe({ s }: { s: any }) { const c = useStoreCounts(s); frames.push(c ? `${c.companies}/${c.links}/${c.ms}` : null); return null; }
    const { render } = await import('preact');
    root ??= new FakeElement('div', null);
    const draw = async (state: any) => {
      await act(async () => { render(h(Probe, { s: state }), root as unknown as Element); await vi.advanceTimersByTimeAsync(10); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    };
    await draw(ready());
    expect(frames.at(-1)).toBe('5000/4864/5.4');
    frames.length = 0;
    tab.rows = [{ l: ['Company'], k: 7 }];
    tab.rels = [{ t: 'CONTROLS', k: 2 }];
    await draw(ready('a'.repeat(64)));
    expect(frames[0]).toBeNull();
    expect(frames.at(-1)).toBe('7/2/5.4');
  });
});
