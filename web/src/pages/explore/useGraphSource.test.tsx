// R3b GRAPH (RELATE-DESIGN sec 3.2; the R3a review MUST-2 and NIT-2; the R3a re-check NIT-3; Orbit): Explore's one hook for the graph.
//  - graphPhase: what Relate in this tab means for the graph line, from the tab row (modeHead.ts tabHead) and the runtime state;
//  - createGraphSource: the ViewSource over ONE RunFixed (runFixedOn) and the page data; a Focus plan is planFocus, a larger step adds planOrder;
//    no plan is cached, so every plan's time is that call's own;
//  - the four stale-timing tests, over a real view (the review's list), plus the LATE one: an old ms never reaches the counts the view hands out (once the line
//    that said them over the graph; it is gone, OWNER-963);
//  - useGraphSource: one RunFixed per ready runtime (so the whole-graph read cache hits), planOrder warmed once per source, the Start button only
//    where Relate did not start by itself, and the starter lives here (outside src/graph), named startRelateInTab.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GraphData } from '../../backend/types';
import type { JsonObject } from '../../contracts/common';
import type { FixedRef, RunResult, TabState } from '../../core/relate';
import { installDom } from '../../genui/testdom';
import { indexGraph, type GraphIndex } from '../../graph/logic';
import { planFocus, runFixedOn, type RunFixed, type ViewPlan } from '../../graph/relatePlan';
import type { GraphPhase } from '../../graph/runLine';
import { clusterOrder, defaultFocus, firstView, focusNeighbourhood, type SizeStep } from '../../graph/sizes';
import { makeSyntheticGraph } from '../../graph/testing/synthetic';
import type { GraphCounts, GraphRelate, Renderer, RenderModel, ViewSource } from '../../graph/types';
import { createGraphView } from '../../graph/view';
import type { TabHead } from './modeHead';
import { cardFixedOn, createGraphSource, graphPhase, phaseForGraph, startRelateInTab, useGraphSource, type GraphSourceDeps } from './useGraphSource';
import graph from '../../fixtures/graph.json';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A fake Relate over the page graph (as relatePlan.test.ts): nbr_hop one (a, b) row per link touching a frontier id, both ways. ms per helper. */
function fakeRelate(data: GraphData, ms: { nbr_hop: number | (() => number); all_nodes: number; all_links: number }) {
  const calls: string[] = [];
  const run: RunFixed = async (id, params) => {
    calls.push(id);
    if (id === 'nbr_hop') {
      const ids = new Set(params['ids'] as string[]);
      const rows: JsonObject[] = [];
      for (const e of data.edges) {
        if (ids.has(e.src)) rows.push({ a: e.src, b: e.dst });
        if (ids.has(e.dst)) rows.push({ a: e.dst, b: e.src });
      }
      return { rows, ms: typeof ms.nbr_hop === 'function' ? ms.nbr_hop() : ms.nbr_hop };
    }
    if (id === 'all_nodes') return { rows: data.nodes.map((n) => ({ id: n.id })), ms: ms.all_nodes };
    return { rows: data.edges.map((e) => ({ id: e.id, a: e.src, b: e.dst })), ms: ms.all_links };
  };
  return { run, calls, count: (id: string) => calls.filter((c) => c === id).length };
}

describe('graphPhase: the tab row and the runtime state, as the graph line needs them', () => {
  const st = {
    off: { s: 'off' } as TabState,
    loading: { s: 'loading', phase: 'wasm', done: 0, total: 1 } as TabState,
    restarting: { s: 'restarting', reason: 'crash' } as TabState,
    ready: { s: 'ready', store: {}, ms: {} } as unknown as TabState,
    failed: { s: 'failed', code: 'fetch_failed' } as TabState,
  };
  const NONE: TabHead = { kind: 'none' };
  const READY: TabHead = { kind: 'ready' };
  const STARTING: TabHead = { kind: 'starting', status: 'x' };
  const FAILED: TabHead = { kind: 'failed', status: 'x' };
  it('the table', () => {
    const rows: [TabHead, keyof typeof st, boolean, boolean, GraphPhase][] = [
      // tab, state, declined (no auto-start here only because of Save-Data or memory), allowed (auto-start runs here), phase
      ...(Object.keys(st) as (keyof typeof st)[]).flatMap((s) => [[NONE, s, false, true, 'off'], [NONE, s, true, false, 'off']] as [TabHead, keyof typeof st, boolean, boolean, GraphPhase][]),
      [READY, 'ready', false, true, 'ready'],
      [READY, 'ready', true, false, 'ready'], // the visitor pressed Start and Relate got ready
      [STARTING, 'loading', false, true, 'starting'],
      [STARTING, 'restarting', false, true, 'starting'],
      [STARTING, 'off', false, true, 'starting'],
      [FAILED, 'off', true, false, 'declined'], // Save-Data or under 4 GB: not started, and it could be
      [FAILED, 'off', false, false, 'failed'], // no Worker or no WebAssembly: Start would fail at once, so no button
      [FAILED, 'loading', true, false, 'starting'], // started by the button: tabHead keeps the page row, but Relate IS starting in this tab
      [FAILED, 'restarting', true, false, 'starting'],
      [FAILED, 'loading', false, true, 'failed'], // auto-start allowed and the header fell to the page (a Run waited): no claim of starting
      [FAILED, 'failed', true, false, 'failed'],
      [FAILED, 'failed', false, true, 'failed'],
      [FAILED, 'ready', false, true, 'failed'], // a stale store, or a Run that waited: the page answers and the graph says so
    ];
    for (const [tab, s, declined, allowed, want] of rows) expect(graphPhase({ tab, state: st[s], declined, allowed }), `${tab.kind} ${s} ${declined} ${allowed}`).toBe(want);
  });
});

describe('createGraphSource: Relate picks the ids over one RunFixed; every plan carries only its own call\'s time', () => {
  const data = makeSyntheticGraph(3000, 5);
  const ix = indexGraph(data);
  const home = defaultFocus(ix, data)!;

  it('Focus: planFocus\'s ids, its nbr_hop ms and count, no reads, no order', async () => {
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    const p = (await createGraphSource(fake.run, data).plan(home, 'focus'))!;
    const want = await planFocus(fakeRelate(data, { nbr_hop: 3, all_nodes: 0, all_links: 0 }).run, home);
    expect(p).toEqual({ by: 'relate_tab', focus: home, focusIds: focusNeighbourhood(ix, home), order: [], ms: want.ms, queries: want.queries });
    expect(fake.count('all_nodes')).toBe(0);
  });

  it('1k cold then warm (review MUST-2 test 1): the first adds the two reads (150 ms, reads ran); the next, for another focus, only its own nbr_hop sum (reads cached)', async () => {
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    const src = createGraphSource(fake.run, data);
    const a = (await src.plan(home, '1k'))!;
    const fa = await planFocus(fakeRelate(data, { nbr_hop: 3, all_nodes: 0, all_links: 0 }).run, home);
    expect(a).toMatchObject({ focus: home, ms: fa.ms + 150, queries: fa.queries + 2, reads: 'ran' });
    expect(a.order).toEqual(clusterOrder(ix, data, home));
    const other = clusterOrder(ix, data, home)[700]!;
    const b = (await src.plan(other, '1k'))!;
    const fb = await planFocus(fakeRelate(data, { nbr_hop: 3, all_nodes: 0, all_links: 0 }).run, other);
    expect(b).toMatchObject({ focus: other, ms: fb.ms, queries: fb.queries, reads: 'cached' });
    expect(b.order).toEqual(clusterOrder(ix, data, other));
    expect(fake.count('all_nodes')).toBe(1);
  });

  it('warm(): the two whole-graph reads run once, after the plans already asked; a later 1k is cached; a failed warm-up is not kept', async () => {
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    const src = createGraphSource(fake.run, data);
    const first = src.plan(home, 'focus'); // the view's check of the picture on screen goes first
    const warmed = src.warm();
    await first;
    expect(fake.calls.includes('all_nodes')).toBe(false); // the check's nbr_hop queries do not queue behind the whole-graph reads
    await warmed;
    expect(fake.count('all_nodes')).toBe(1);
    expect((await src.plan(home, '1k'))!.reads).toBe('cached');
    expect(fake.count('all_nodes')).toBe(1);
    // a warm-up that fails is dropped: no throw, and the next 1k reads the graph again and owns that time
    let fail = true;
    const flaky: RunFixed = async (id, params) => { if (id === 'all_nodes' && fail) { fail = false; throw new Error('busy'); } return fake.run(id, params); };
    const s2 = createGraphSource(flaky, data);
    await expect(s2.warm()).resolves.toBeUndefined();
    expect((await s2.plan(home, '1k'))!.reads).toBe('ran');
  });

  it('no plan is cached (R3a re-check NIT-3): the same focus and step asked twice gives two plans, each with its own call\'s time', async () => {
    let t = 0;
    const fake = fakeRelate(data, { nbr_hop: () => ++t, all_nodes: 100, all_links: 50 });
    const src = createGraphSource(fake.run, data);
    const a = (await src.plan(home, 'focus'))!;
    const b = (await src.plan(home, 'focus'))!;
    expect(a).not.toBe(b);
    expect(b.ms).toBeGreaterThan(a.ms); // the second call's own nbr_hop times (they grow per query here), not the first's
    expect(b.focusIds).toEqual(a.focusIds);
  });

  it('a focus the page does not hold gives no plan', async () => {
    expect(await createGraphSource(fakeRelate(data, { nbr_hop: 3, all_nodes: 1, all_links: 1 }).run, data).plan('zz:none', 'focus')).toBeNull();
  });
});

describe('the stale-timing tests at the counts level, over a real view (R3a review MUST-2 items 1 to 4; runner LATE)', () => {
  // The graph used to say these counts in a caption over itself (OWNER-963, owner #963: gone). The counts the view hands out are what the caption was read
  // from, so the same guards hold here on the counts themselves: an old or dropped plan's time never reaches counts(), nor any count the view hands to onCounts.
  function fakeRenderer(): Renderer & { shows: RenderModel[] } {
    const f = { shows: [] as RenderModel[], show(m: RenderModel) { f.shows.push(m); }, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
    return f;
  }
  /** A view with the page's data; every count it hands out (onCounts) is kept in `seen`. */
  async function rig() {
    const data = makeSyntheticGraph(3000, 5);
    const ix = indexGraph(data);
    const seen: GraphCounts[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fakeRenderer(), reducedMotion: () => false, onCounts: (c: GraphCounts) => seen.push(c) });
    view.mount({} as HTMLElement);
    await wait(0);
    view.setData(data);
    const home = defaultFocus(ix, data)!;
    return { data, ix, view, home, seen };
  }
  const nbrSum = async (data: GraphData, f: string) => (await planFocus(fakeRelate(data, { nbr_hop: 3, all_nodes: 0, all_links: 0 }).run, f)).ms;
  const sync = (focus: string) => ({ highlight: { nodes: [focus], edges: [] }, glow: [focus], focus });
  /** The counts of a picture the page drew by itself: no proof of Relate and no time. */
  const PAGE = { by: 'page' } as const;
  const noProof = (c: GraphCounts) => { expect(c.by ?? 'page').toBe('page'); expect(c.ms).toBeUndefined(); expect(c.queries).toBeUndefined(); };

  it('1. warm 1k: the 1k picture for another focus shows only its own nbr_hop sum; no count after the cold one ever holds 150 or more ms', async () => {
    const { data, ix, view, home, seen } = await rig();
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    view.setSource(createGraphSource(fake.run, data));
    await wait(40);
    view.setSize('1k');
    await wait(60);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', focus: home, reads: 'ran', ms: (await nbrSum(data, home)) + 150, picked: 1000 });
    expect(view.counts().ringed).toEqual(firstView(ix, data)!.ringed);
    const cold = seen.length;
    const other = clusterOrder(ix, data, home)[700]!;
    view.apply(sync(other));
    await wait(60);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', focus: other, reads: 'cached', ms: await nbrSum(data, other) });
    for (const c of seen.slice(cold)) expect(c.ms ?? 0).toBeLessThan(150);
  });

  it('1b. with the warm-up (as Explore builds it), no 1k count ever holds the reads\' 150 ms', async () => {
    const { data, view, home, seen } = await rig();
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    const src = createGraphSource(fake.run, data);
    view.setSource(src);
    await src.warm();
    view.setSize('1k');
    await wait(60);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', reads: 'cached', ms: await nbrSum(data, home) });
    for (const c of seen) expect(c.ms ?? 0).toBeLessThan(150);
  });

  it('2. dropped plans: a 1k plan with ms 999 past 300 ms, then a Focus plan for another focus with ms 777: the page\'s counts, never 999 or 777', async () => {
    const { ix, data, view, home, seen } = await rig();
    const away = clusterOrder(ix, data, home)[900]!;
    const plan = (focus: string, ms: number): ViewPlan => ({ by: 'relate_tab', focus, focusIds: focusNeighbourhood(ix, focus), order: clusterOrder(ix, data, focus), ms, queries: 3 });
    const src: ViewSource = { plan: (f, s: SizeStep) => new Promise((res) => setTimeout(() => res(s === '1k' ? plan(f, 999) : plan(away, 777)), s === '1k' ? 450 : 5)) };
    view.setSource(src);
    await wait(40); // the check: a plan for another focus, dropped
    noProof(view.counts());
    view.setSize('1k');
    await wait(500); // the 1k plan is late: the page draws at 300 ms, and the plan lands after
    expect(view.counts()).toMatchObject({ ...PAGE, step: '1k' });
    for (const c of [...seen, view.counts()]) { noProof(c); expect([999, 777]).not.toContain(c.ms); }
  });

  it('3. the picture moves on: a relate_tab Focus picture with ms 12, then a step whose plan fails: the page\'s counts, no 12', async () => {
    const { ix, view, seen } = await rig();
    const src: ViewSource = { plan: (f, s) => (s === 'focus' ? Promise.resolve({ by: 'relate_tab', focus: f, focusIds: focusNeighbourhood(ix, f), order: [], ms: 12, queries: 3 }) : Promise.reject(new Error('busy'))) };
    view.setSource(src);
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: 'focus', ms: 12, queries: 3 });
    view.setSize('1k');
    noProof(view.counts()); // still waiting: the Focus picture's time is not this step's
    await wait(30);
    expect(view.counts()).toMatchObject({ ...PAGE, step: '1k' });
    noProof(view.counts());
    noProof(seen[seen.length - 1]!);
  });

  it('4. Relate taken away: setSource(null) after a relate_tab picture: no time in the counts, the page drew it', async () => {
    const { ix, view, seen } = await rig();
    view.setSource({ plan: (f) => Promise.resolve({ by: 'relate_tab', focus: f, focusIds: focusNeighbourhood(ix, f), order: [], ms: 12, queries: 3 }) });
    await wait(30);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', ms: 12 });
    view.setSource(null);
    noProof(view.counts());
    noProof(seen[seen.length - 1]!);
  });

  it('Orbit (3), over a real view: an answer lights a node the plan did not pick; the counts keep both numbers and how many neighbours the page added', async () => {
    const { ix, data, view, home } = await rig();
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    view.setSource(createGraphSource(fake.run, data));
    await wait(40);
    const before = view.counts();
    expect(before).toMatchObject({ by: 'relate_tab', step: 'focus', focus: home });
    expect(before.picked).toBe(before.shown.nodes);
    const picked = before.picked!;
    const ids = new Set(focusNeighbourhood(ix, home));
    const far = clusterOrder(ix, data, home).find((id) => !ids.has(id) && (ix.incident.get(id) ?? [])
      .some((edge) => !ids.has(edge.src === id ? edge.dst : edge.src)))!;
    const outsideNeighbours = new Set((ix.incident.get(far) ?? []).map((edge) => edge.src === far ? edge.dst : edge.src)
      .filter((id) => id !== far && !ids.has(id)));
    view.apply({ highlight: { nodes: [far], edges: [] }, glow: [], focus: null });
    await wait(40);
    const after = view.counts();
    expect(after).toMatchObject({ by: 'relate_tab', step: 'focus', focus: home, picked });
    expect(after.shown.nodes).toBeGreaterThan(picked);
    expect(after.addedNeighbours).toBe(outsideNeighbours.size);
    expect(after.shown.nodes - picked).toBe(1 + outsideNeighbours.size);
  });

  it('Orbit (2), over a real view: a 1k plan from the earlier read that ran 0 queries in this call carries no time', async () => {
    const { ix, data, view } = await rig();
    const plan = (f: string, s: SizeStep): ViewPlan => s === 'focus'
      ? { by: 'relate_tab', focus: f, focusIds: focusNeighbourhood(ix, f), order: [], ms: 4, queries: 2 }
      : { by: 'relate_tab', focus: f, focusIds: focusNeighbourhood(ix, f), order: clusterOrder(ix, data, f), ms: 0, queries: 0, reads: 'cached' };
    view.setSource({ plan: (f, s) => Promise.resolve(plan(f, s)) });
    await wait(30);
    view.setSize('1k');
    await wait(40);
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: '1k', queries: 0, reads: 'cached', picked: 1000, shown: { nodes: 1000 } });
  });

  it('LATE: a plan carrying an old ms never reaches the counts: back on a step, the counts hold the new call\'s time, never the first one\'s', async () => {
    const { data, view } = await rig();
    let t = 0;
    const fake = fakeRelate(data, { nbr_hop: () => (t += 10), all_nodes: 100, all_links: 50 });
    const src = createGraphSource(fake.run, data);
    view.setSource(src);
    await src.warm();
    await wait(30);
    const first = view.counts().ms!;
    view.setSize('1k');
    await wait(40);
    view.setSize('focus');
    await wait(40);
    const again = view.counts().ms!;
    expect(view.counts()).toMatchObject({ by: 'relate_tab', step: 'focus' });
    expect(again).not.toBe(first);
    expect(again).toBeGreaterThan(first); // the third call's own nbr_hop times (they grow per query here)
  });
});

describe('useGraphSource: one RunFixed per ready runtime, planOrder warmed once, the Start button only where Relate did not start by itself', () => {
  let undo: (() => void) | null = null;
  let root: HTMLElement | null = null;
  beforeEach(() => { undo = installDom(); root = document.createElement('div') as unknown as HTMLElement; });
  afterEach(() => { if (root) render(null, root); undo?.(); undo = null; });

  const data = makeSyntheticGraph(3000, 5);
  const READY_STATE = { s: 'ready', store: {}, ms: {} } as unknown as TabState;
  function fakeRuntime() {
    const fake = fakeRelate(data, { nbr_hop: 3, all_nodes: 100, all_links: 50 });
    let starts = 0;
    const rt = {
      async fixed(ref: FixedRef, params: JsonObject): Promise<RunResult> {
        const id = (ref as { id: 'nbr_hop' | 'all_nodes' | 'all_links' }).id;
        const r = await fake.run(id, params);
        return { columns: [], rows: r.rows, truncated: false, ms: r.ms, wall_ms: 1, where: 'tab', relate: '1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
      },
      start() { starts++; },
    };
    return { rt, fake, starts: () => starts };
  }
  function mount(props: { tab: TabHead; state: TabState; data: GraphData | null }, deps: GraphSourceDeps) {
    const seen: GraphRelate[] = [];
    function Probe(p: typeof props) { seen.push(useGraphSource(phaseForGraph(p.tab, p.state, 'explore', deps), p.data, deps)); return null; }
    const draw = (p: typeof props) => act(() => { render(<Probe {...p} />, root!); });
    draw(props);
    return { seen, draw, last: () => seen[seen.length - 1]! };
  }

  it('not ready: no source; ready: one source, kept across renders, warmed once; restarted and ready again: a new RunFixed (a new session reads again)', async () => {
    const { rt, fake } = fakeRuntime();
    const deps: GraphSourceDeps = { runtime: () => rt, declined: () => false, allowed: () => true };
    const m = mount({ tab: { kind: 'starting', status: 'x' }, state: { s: 'loading', phase: 'wasm', done: 0, total: 1 }, data }, deps);
    expect(m.last()).toMatchObject({ source: null, phase: 'starting', onStart: null });
    m.draw({ tab: { kind: 'ready' }, state: READY_STATE, data });
    const src = m.last().source;
    expect(src).not.toBeNull();
    expect(m.last().phase).toBe('ready');
    m.draw({ tab: { kind: 'ready' }, state: READY_STATE, data });
    expect(m.last().source).toBe(src); // the same source (and RunFixed) while Relate stays ready
    await act(async () => { await wait(20); });
    expect(fake.count('all_nodes')).toBe(1); // warmed once
    await src!.plan(defaultFocus(indexGraph(data), data)!, '1k');
    expect(fake.count('all_nodes')).toBe(1); // the warm-up's rows are the session's: the 1k plan reads nothing again
    m.draw({ tab: { kind: 'starting', status: 'x' }, state: { s: 'restarting', reason: 'crash' }, data });
    expect(m.last().source).toBeNull();
    m.draw({ tab: { kind: 'ready' }, state: READY_STATE, data });
    expect(m.last().source).not.toBe(src);
    await act(async () => { await wait(20); });
    expect(fake.count('all_nodes')).toBe(2); // a new ready runtime is a new session
  });

  it('no data yet: no source, even when Relate is ready', () => {
    const { rt } = fakeRuntime();
    const m = mount({ tab: { kind: 'ready' }, state: READY_STATE, data: null }, { runtime: () => rt, declined: () => false, allowed: () => true });
    expect(m.last()).toMatchObject({ source: null, phase: 'ready' });
  });

  it('declined (Save-Data or low memory): onStart starts Relate in this tab, once per press; never offered otherwise; the graph never starts it by itself', async () => {
    const { rt, starts } = fakeRuntime();
    const m = mount({ tab: { kind: 'failed', status: 'x' }, state: { s: 'off' }, data }, { runtime: () => rt, declined: () => true, allowed: () => false });
    expect(m.last().phase).toBe('declined');
    expect(starts()).toBe(0);
    m.last().onStart!();
    expect(starts()).toBe(1);
    m.draw({ tab: { kind: 'failed', status: 'x' }, state: { s: 'loading', phase: 'wasm', done: 0, total: 1 }, data });
    expect(m.last()).toMatchObject({ phase: 'starting', onStart: null });
    const other = mount({ tab: { kind: 'failed', status: 'x' }, state: { s: 'off' }, data }, { runtime: () => rt, declined: () => false, allowed: () => false });
    expect(other.last()).toMatchObject({ phase: 'failed', onStart: null });
    expect(starts()).toBe(1);
  });

  it('startRelateInTab calls the runtime\'s start (the one starter of the Start button, outside src/graph); runFixedOn is the RunFixed', () => {
    let n = 0;
    startRelateInTab({ start: () => { n++; } });
    expect(n).toBe(1);
    expect(typeof runFixedOn).toBe('function');
  });
});

describe('createGraphSource: pinned company card reads', () => {
  const data = graph as unknown as GraphData;
  const row = (link: string | null, holder: string | null, bands: string[] | null = null): JsonObject => ({
    company: 'c:ZZ000501', company_name: 'Brindle Mill Foods Ltd', company_number: 'ZZ000501', holder, holder_labels: holder ? ['Person'] : null,
    holder_name: null, holder_number: null, holder_display: null, link, bands,
  });
  function fakeCard(over: { truncated?: boolean } = {}) {
    const calls: [string, JsonObject][] = [];
    const rt = {
      async fixed(ref: FixedRef, params: JsonObject, opts?: { lane?: string }): Promise<RunResult> {
        const id = (ref as { id: string }).id;
        calls.push([id, params]);
        lanes.push(opts?.lane ?? null);
        const rows = params['id'] === 'c:ZZ000501' ? [row('r:503', 'c:ZZ000502', ['shares_75_100']), row('r:504', 'p:P502', ['shares_25_50'])] : [row(null, null)];
        return { columns: [], rows, truncated: over.truncated ?? false, ms: 7, wall_ms: 9, where: 'tab', relate: '1', dataset: 'demo', mode: 'rw_memory', text: 'x', params };
      },
    };
    const lanes: (string | null)[] = [];
    return { rt, calls, lanes };
  }
  const noPlan: RunFixed = async () => { throw new Error('no plan in these tests'); };

  it('card runs company_control once per id, on the user lane, and counts the rows that hold a link; the ms is the engine\'s', async () => {
    const f = fakeCard();
    const src = createGraphSource(noPlan, data, cardFixedOn(f.rt));
    expect(await src.card!('c:ZZ000501')).toEqual({ controllers: 2, ms: 7 });
    expect(await src.card!('c:ZZ000501')).toEqual({ controllers: 2, ms: 7 });
    expect(f.calls).toEqual([['company_control', { id: 'c:ZZ000501' }]]);
    expect(f.lanes).toEqual(['user']);
    // a company with no controller: one row with a null link, so 0
    expect(await src.card!('c:ZZ000503')).toEqual({ controllers: 0, ms: 7 });
  });

  it('a non-company (a person, an entity, an id the page lacks) gives null without a query', async () => {
    const f = fakeCard();
    const src = createGraphSource(noPlan, data, cardFixedOn(f.rt));
    for (const id of ['p:P501', 'e:E501', 'zz:none']) expect(await src.card!(id), id).toBeNull();
    expect(f.calls).toEqual([]);
  });

  it('a truncated read gives null and is not kept: the next ask reads again', async () => {
    const f = fakeCard({ truncated: true });
    const src = createGraphSource(noPlan, data, cardFixedOn(f.rt));
    expect(await src.card!('c:ZZ000501')).toBeNull();
    expect(await src.card!('c:ZZ000501')).toBeNull();
    expect(f.calls).toEqual([['company_control', { id: 'c:ZZ000501' }], ['company_control', { id: 'c:ZZ000501' }]]);
  });

  it('a failed read gives null; without a card reader the source has no card (the graph then shows the page count)', async () => {
    const src = createGraphSource(noPlan, data, async () => { throw new Error('worker gone'); });
    expect(await src.card!('c:ZZ000501')).toBeNull();
    const bare = createGraphSource(noPlan, data);
    expect(bare.card).toBeUndefined();
  });

  it('useGraphSource hands the cards a reader over the ready runtime', async () => {
    const undo = installDom();
    const root = document.createElement('div') as unknown as HTMLElement;
    try {
      const f = fakeCard();
      const deps: GraphSourceDeps = { runtime: () => ({ ...f.rt, start() {} }), declined: () => false, allowed: () => true };
      const seen: GraphRelate[] = [];
      function Probe() { seen.push(useGraphSource('ready', data, deps)); return null; }
      act(() => { render(<Probe />, root); });
      expect(await seen[seen.length - 1]!.source!.card!('c:ZZ000501')).toEqual({ controllers: 2, ms: 7 });
      render(null, root);
    } finally { undo(); }
  });
});
