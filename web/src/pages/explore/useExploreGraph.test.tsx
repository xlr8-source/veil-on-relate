// INSIGHTS-STORE (owner #792, 28 Nov): Explore's first picture no longer waits for Relate. While the tab starts and reads its graph, the page's own graph is drawn at once;
// when Relate's rows hold the same nodes and links the picture stays as it is (the same object, so the view is not rebuilt and nothing moves); a Relate graph that differs replaces it.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { GraphData } from '../../backend/types';
import type { FixedRef, TabState } from '../../core/relate';
import { FakeElement, installDom } from '../../genui/testdom';
import { makeSyntheticGraph } from '../../graph/testing/synthetic';
import type { RelateRead } from '../../graph/tabData';
import type { Renderer } from '../../graph/types';

const reads: { resolve: (g: Pick<GraphData, 'nodes' | 'edges'> & { reads?: RelateRead[] }) => void; reject: (e: unknown) => void }[] = [];
vi.mock('../../graph/tabData', async (orig) => ({
  ...(await orig<typeof import('../../graph/tabData')>()),
  readTabProjection: () => new Promise((resolve, reject) => { reads.push({ resolve: (g) => resolve({ reads: READS, ...g }), reject }); }),
}));
const READS: RelateRead[] = [
  { name: 'graph_nodes', text: 'MATCH (n) RETURN n', ms: 3, rows: 40 },
  { name: 'graph_links', text: 'MATCH ()-[r]->() RETURN r', ms: 2, rows: 39 },
];
const page = makeSyntheticGraph(40, 3);
const SHA = 'f'.repeat(64);
const READY: TabState = {
  s: 'ready',
  store: {
    dataset: 'demo', manifest_sha256: SHA, mode: 'ro_built', key: null, relate: '1.0.1',
    counts: { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, OFFICER_OF: 0, MAYBE_SAME: 0 } },
  },
  ms: { wasm: 1, fetch: 1, build: 1, open: 1, total: 4 },
};
const LOADING: TabState = { s: 'loading', phase: 'nodes', done: 1, total: 2 };
const same = (): Pick<GraphData, 'nodes' | 'edges'> => ({ nodes: [...page.nodes].reverse().map((n) => ({ ...n })), edges: [...page.edges].reverse().map((e) => ({ ...e })) });

describe('useExploreGraph', () => {
  let undo: (() => void) | null = null;
  let root: HTMLElement;
  beforeEach(() => { reads.length = 0; undo = installDom(); root = document.createElement('div') as unknown as HTMLElement; });
  afterEach(() => { render(null, root); undo?.(); undo = null; });
  function mountWith(fallback: GraphData, p: { phase: 'starting' | 'ready'; state: TabState }) {
    const seen: ReturnType<typeof useExploreGraph>[] = [];
    function Probe(q: typeof p) { seen.push(useExploreGraph(fallback, q.phase, q.state)); return null; }
    const draw = (q: typeof p) => act(() => { render(<Probe {...q} />, root); });
    draw(p);
    return { draw, last: () => seen[seen.length - 1]! };
  }
  const mount = (p: { phase: 'starting' | 'ready'; state: TabState }) => mountWith(page, p);

  it('while Relate starts, the page graph is drawn at once', () => {
    const h = mount({ phase: 'starting', state: LOADING });
    expect(h.last().graph).toBe(page);
    expect(h.last().failed).toBe(false);
  });
  it('ready and still reading: the page graph stays, marked as waiting for Relate\'s read', () => {
    const h = mount({ phase: 'ready', state: READY });
    expect(h.last().graph).toBe(page);
    expect(h.last().reading).toBe(true);
  });
  it('Relate\'s rows hold the same nodes and links: the very same graph object stays (the view is not rebuilt)', async () => {
    const h = mount({ phase: 'ready', state: READY });
    await act(async () => { reads[0]!.resolve(same()); await Promise.resolve(); });
    expect(h.last().graph).toBe(page);
    expect(h.last().reading).toBe(false);
    expect(h.last().failed).toBe(false);
  });
  it('Relate\'s rows differ from the page graph: the Relate graph replaces it (with the page layout)', async () => {
    const h = mount({ phase: 'ready', state: READY });
    const other = same();
    other.nodes = other.nodes.slice(1);
    await act(async () => { reads[0]!.resolve(other); await Promise.resolve(); });
    expect(h.last().graph).not.toBe(page);
    expect(h.last().graph!.nodes).toHaveLength(page.nodes.length - 1);
    expect(h.last().graph!.layout).toBe(page.layout);
    expect(h.last().reading).toBe(false);
  });
  it.each([
    ['src', page.nodes.find((n) => n.id !== page.edges.at(-1)!.src)!.id],
    ['dst', page.nodes.find((n) => n.id !== page.edges.at(-1)!.dst)!.id],
    ['type', page.edges.at(-1)!.type === 'CONTROLS' ? 'OFFICER_OF' : 'CONTROLS'],
  ] as const)('uses the Relate graph when an edge keeps its id and changes %s', async (field, value) => {
    const h = mount({ phase: 'ready', state: READY });
    const other = same();
    other.edges[0] = { ...other.edges[0]!, [field]: value };
    await act(async () => { reads[0]!.resolve(other); });
    expect(h.last().graph!.edges.find((e) => e.id === other.edges[0]!.id)?.[field]).toBe(value);
    expect(h.last().graph!.layout).toBe(page.layout);
  });
  // R1 S1: the tab store holds Person nationality and residence (pack.mjs TAB_DROP keeps only reach out), so a picture Relate replaced shows
  // Relate's own subtitles, never the snapshot's.
  it('Person sub comes from the Relate rows', async () => {
    const person = page.nodes.find((n) => n.label === 'Person')!;
    const company = page.nodes.find((n) => n.label === 'Company')!;
    const before: GraphData = { ...page, nodes: page.nodes.map((n) => (n.id === person.id ? { ...n, sub: 'X' } : n)) };
    const h = mountWith(before, { phase: 'ready', state: READY });
    const other = same();
    other.nodes = other.nodes.filter((n) => n.id !== company.id).map((n) => (n.id === person.id ? { ...n, sub: 'Y' } : n));
    await act(async () => { reads[0]!.resolve(other); await Promise.resolve(); });
    expect(h.last().graph!.nodes.find((n) => n.id === person.id)!.sub).toBe('Y');
    expect(h.last().swapped).toBe(true);
  });
  it('reads exposed after the projection lands, null before', async () => {
    const h = mount({ phase: 'ready', state: READY });
    expect(h.last().reads).toBeNull();
    expect(h.last().swapped).toBe(false);
    await act(async () => { reads[0]!.resolve(same()); await Promise.resolve(); });
    expect(h.last().reads).toEqual(READS);
    expect(h.last().swapped).toBe(false);
  });
  it('a node that keeps its id but changes its words is a swap, not a match', async () => {
    const h = mount({ phase: 'ready', state: READY });
    const other = same();
    other.nodes[0] = { ...other.nodes[0]!, text: 'Renamed Ltd' };
    await act(async () => { reads[0]!.resolve(other); await Promise.resolve(); });
    expect(h.last().graph).not.toBe(page);
    expect(h.last().swapped).toBe(true);
  });
  it('a failed read: the page graph stays and the picture reports failed', async () => {
    const h = mount({ phase: 'ready', state: READY });
    await act(async () => { reads[0]!.reject(new Error('x')); await Promise.resolve(); });
    expect(h.last().graph).toBe(page);
    expect(h.last().failed).toBe(true);
    expect(h.last().reading).toBe(false);
  });
});

let tabState: TabState = LOADING;
const fixed = vi.fn(async (ref: FixedRef) => ({
  rows: ref.source === 'helper' && ref.id === 'all_nodes'
    ? page.nodes.map((n) => ({ id: n.id }))
    : ref.source === 'helper' && ref.id === 'all_links'
      ? page.edges.map((e) => ({ id: e.id, a: e.src, b: e.dst }))
      : [],
  truncated: false,
  ms: 2,
}));
vi.mock('../../core/relate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/relate')>();
  const runtime = { dataset: 'demo', state: () => tabState, fixed };
  return { ...actual, tabRuntime: () => runtime, useRelateTab: () => tabState, useRelateAutoStart: () => {}, autoStartsHere: () => true };
});

const show = vi.fn<Renderer['show']>();
vi.mock('../../graph/view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../graph/view')>();
  const renderer: Renderer = {
    show, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {},
  };
  return {
    ...actual,
    createGraphView: (options: Parameters<typeof actual.createGraphView>[0]) =>
      actual.createGraphView({ ...options, probe: () => true, loadRenderer: async () => () => renderer }),
  };
});
const { useExploreGraph } = await import('./useGraphSource');
const { Explore } = await import('./Explore');

describe('Explore draws while Relate starts', () => {
  const fixture = createFixtureBackend();
  const backend = {
    ...fixture,
    graph: async () => page,
    async health() {
      const health = await fixture.health();
      return { ...health, store: { ...health.store, sha: SHA } };
    },
  };
  let undo: () => void;
  let root: FakeElement;
  const draw = () => render(
    <BackendContext.Provider value={backend}><Explore speech={null} mode="relate" /></BackendContext.Provider>,
    root as unknown as HTMLElement,
  );
  /** The graph prints no run line over itself any more (OWNER-963): there is no run box while Relate starts, fails or credits a source (the Start button is for a declined start only). */
  const runBox = () => root.byAttr('data-testid', 'graph-run');
  const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(10); });

  beforeEach(() => {
    vi.useFakeTimers();
    undo = installDom({ reduced: true });
    root = new FakeElement('div', null);
    tabState = LOADING;
    reads.length = 0;
    fixed.mockClear();
    show.mockClear();
  });
  afterEach(async () => {
    await act(() => { render(null, root as unknown as HTMLElement); });
    undo();
    vi.useRealTimers();
  });
  async function startProjection() {
    act(draw);
    await settle();
    expect(runBox()).toHaveLength(0);
    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0]![0].nodes).toHaveLength(page.nodes.length);

    tabState = READY;
    act(draw);
    await settle();
    expect(reads).toHaveLength(1);
  }

  it('says nothing over the graph and holds the graph source until the projection finishes', async () => {
    await startProjection();
    expect(runBox()).toHaveLength(0);
    expect(fixed.mock.calls.map(([ref]) => ref)).not.toContainEqual({ source: 'helper', id: 'nbr_hop' });

    await act(async () => { reads[0]!.reject(new Error('projection failed')); });
    expect(runBox()).toHaveLength(0);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('takes a matching late source without drawing the graph again, and still says nothing over it', async () => {
    await startProjection();
    await act(async () => { reads[0]!.resolve(same()); });
    await settle();
    expect(runBox()).toHaveLength(0);
    expect(show).toHaveBeenCalledTimes(1);
  });
});
