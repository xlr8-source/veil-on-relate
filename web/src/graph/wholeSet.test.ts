// D-61 (owner #652): Explore opens on the WHOLE SET, the 1k step, not on one company's neighbourhood. Focus stays one click away.
// Three halves (the panel's own is graph/panelSize.test.tsx):
//  - the callers: only Explore asks for the whole set; the view, the bench and every other page keep Focus;
//  - the view (over a fake renderer): the demo world opens on 1,000 of its 9,600 nodes, a 45 node set on all 45, Focus is one setSize away and 1k
//    one setSize back, and an answer lands on its company inside the bigger picture, still on 1k;
//  - the picture (real renderer, fake sigma, real d3-force): a cold 1k comes up settled, with the whole set in the frame and nothing moving after.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import { createPageEngine } from '../relate/pageEngine';
import { WEB, readJson } from '../testing/contracts';
import { LABEL_AIR } from './camera';
import { indexGraph } from './logic';
import { createSigmaRenderer } from './sigmaRenderer';
import type { GraphMarks } from './graphState';
import { defaultFocus, firstViewSync, focusNeighbourhood } from './sizes';
import { FakeSigma, box } from './testing/fakeSigma';
import { chip, edge } from './testing/builders';
import { installRig, makeEl, type Rig } from './testing/rig';
import { makeSyntheticGraph } from './testing/synthetic';
import type { GraphView, RenderModel, Renderer } from './types';
import { createGraphView } from './view';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const WORKED = 'c:ZZ030010'; // Brindle Property Ltd, the worked example's company

describe('the other callers keep their step', () => {
  it('only the Explore page asks for the whole set: no other page imports the graph panel or the view, except the Insights company graph, which owns one small \'all\' view; the view still defaults to Focus', () => {
    const src = join(WEB, 'src');
    const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\./.test(f) ? [p] : [];
    });
    const users = files(src).filter((p) => /<GraphPanel\b[^\n]*\binitialSize=/.test(readFileSync(p, 'utf8'))).map((p) => p.slice(src.length + 1));
    expect(users).toEqual(['pages/explore/Explore.tsx']);
    for (const page of ['landing', 'insights', 'how', 'about']) {
      for (const p of files(join(src, 'pages', page))) {
        // Insights v2's one read-only mini graph of the selected company owns a view of its own (CompanyGraph.tsx, initialSize 'all'): it is the only page file that may.
        const own = p.endsWith(join('pages', 'insights', 'CompanyGraph.tsx'));
        expect(readFileSync(p, 'utf8'), p).not.toMatch(own ? /GraphPanel|initialSize:\s*["'`]1k/ : /GraphPanel|createGraphView|graph\/view/);
      }
    }
    expect(createGraphView({ probe: () => false }).getSize()).toBe('focus');
  });
});

interface Fake extends Renderer { shows: RenderModel[] }
function fakeRenderer(): Fake {
  const f: Fake = { shows: [], show(m) { f.shows.push(m); }, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {} };
  return f;
}
/** A view opened the way Explore opens it, over a fake renderer. */
async function explore(data: GraphData): Promise<{ view: GraphView; fake: Fake; shown: () => string[] }> {
  const fake = fakeRenderer();
  const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fake, reducedMotion: () => true, initialSize: '1k' });
  view.mount({} as HTMLElement);
  await new Promise((r) => setTimeout(r, 0));
  view.setData(data);
  return { view, fake, shown: () => fake.shows[fake.shows.length - 1]!.nodes.map((n) => n.id) };
}

describe('the view: the whole set first, Focus one click away', () => {
  let open: GraphView | null = null;
  afterEach(() => { open?.destroy(); open = null; });

  it('the demo world opens on the 1k step: the whole of its 800 nodes (OWNER-998), the step says 1k', async () => {
    const { view, shown } = await explore(demo);
    open = view;
    expect(view.getSize()).toBe('1k');
    expect(shown()).toHaveLength(Math.min(1000, demo.nodes.length));
    expect(view.counts()).toMatchObject({ step: '1k', loaded: { nodes: demo.nodes.length }, shown: { nodes: Math.min(1000, demo.nodes.length) } });
  });

  it('the default company and its whole owners chain are inside the 1,000 nodes of the opening picture: the first-view ring and lit chain mark nodes that are drawn', async () => {
    const { view, shown } = await explore(demo);
    open = view;
    const ix = indexGraph(demo);
    const f = defaultFocus(ix, demo)!;
    const chain = firstViewSync(ix, demo)!;
    const ids = new Set(shown());
    expect(ids.size).toBe(Math.min(1000, demo.nodes.length)); // nothing was added to the plan's 1,000 to hold the chain: it is in them already
    expect(ids.has(f)).toBe(true);
    for (const id of chain.highlight.nodes) expect(ids.has(id), id).toBe(true);
  });

  // R3 N2: the first-view marks add the chain's own nodes and nothing around them. A top owner that holds many companies outside the plan's first
  // 1,000 used to pull every one of them in (1,000 to 1,401 here), a picture that no longer says 1k and past the live simulation's 1,200.
  it('a top owner that holds many companies outside the first 1,000 does not grow the picture: the ring and the lit chain add themselves only, at 1k and at Focus', async () => {
    // D is owned through M by the person T; T also holds 400 companies; D has 30 officers, so the Focus walk stops a hop short of T; a company with
    // 1,000 officers is the biggest cluster and fills the rest of the first 1,000, so T and its 400 companies lie outside it
    const nodes = [chip('c:D'), chip('c:M'), chip('p:T'), chip('c:F')];
    const edges = [edge('r:1', 'c:M', 'c:D', 5000, 5000), edge('r:2', 'p:T', 'c:M', 5000, 5000)];
    for (let i = 0; i < 400; i++) { nodes.push(chip(`c:S${i}`)); edges.push(edge(`r:S${i}`, 'p:T', `c:S${i}`, 5000, 5000)); }
    for (let i = 0; i < 30; i++) { nodes.push(chip(`p:O${i}`)); edges.push(edge(`o:O${i}`, `p:O${i}`, 'c:D')); }
    for (let i = 0; i < 1000; i++) { nodes.push(chip(`p:F${i}`)); edges.push(edge(`o:F${i}`, `p:F${i}`, 'c:F')); }
    const hub: GraphData = { nodes, edges, layout: {} };
    const ix = indexGraph(hub);
    expect(defaultFocus(ix, hub)).toBe('c:D');
    const chain = firstViewSync(ix, hub)!.highlight.nodes;
    expect(chain).toEqual(expect.arrayContaining(['c:D', 'c:M', 'p:T']));

    const { view, shown } = await explore(hub);
    open = view;
    const whole = new Set(shown());
    expect(whole.size).toBeLessThanOrEqual(1000 + chain.length);
    for (const id of chain) expect(whole.has(id), id).toBe(true);
    expect(view.counts().shown.nodes).toBe(whole.size);
    view.setSize('focus');
    const near = new Set(focusNeighbourhood(ix, 'c:D'));
    expect(near.has('p:T')).toBe(false); // the chain's top is not in the walk: it is the mark that brings it in
    expect(shown().length).toBeLessThanOrEqual(near.size + chain.length);
    for (const id of chain) expect(shown(), id).toContain(id);
  });

  it('a set of 45 nodes opens on all 45 (not 10 of 45)', async () => {
    const small = makeSyntheticGraph(45, 3);
    expect(small.nodes.length).toBe(45);
    const { view, shown } = await explore(small);
    open = view;
    expect(shown()).toHaveLength(45);
    expect(view.counts().shown.nodes).toBe(view.counts().loaded.nodes);
    // the company Focus starts on holds fewer: that is the picture the old default opened on
    const ix = indexGraph(small);
    expect(focusNeighbourhood(ix, defaultFocus(ix, small)!).length).toBeLessThan(45);
  });

  it('Focus is one setSize away and 1k one setSize back, with the same nodes as before', async () => {
    const { view, shown } = await explore(demo);
    open = view;
    const whole = shown();
    const ix = indexGraph(demo);
    const f = defaultFocus(ix, demo)!;
    view.setSize('focus');
    expect(view.counts().step).toBe('focus');
    expect(shown().sort()).toEqual(focusNeighbourhood(ix, f).sort());
    expect(shown().length).toBeLessThan(whole.length);
    view.setSize('1k');
    expect(shown()).toEqual(whole);
  });

  it('the worked example (Owners of Brindle Property Ltd) lands on its company inside the 1k picture, its chain drawn, the step still 1k', async () => {
    const { view, fake, shown } = await explore(demo);
    open = view;
    const sync: Sync = (await createPageEngine(demo).run('owners', { company: WORKED, n: 8 })).ui.sync;
    expect(sync.focus).toBe(WORKED);
    expect(sync.highlight.nodes.length).toBeGreaterThan(2);
    view.apply(sync);
    expect(view.getSize()).toBe('1k');
    const ids = new Set(shown());
    expect(ids.size).toBeGreaterThanOrEqual(Math.min(1000, demo.nodes.length));
    expect(ids.has(WORKED)).toBe(true);
    for (const id of sync.highlight.nodes) expect(ids.has(id), id).toBe(true);
    const drawn = fake.shows[fake.shows.length - 1]!;
    const edges = new Set(drawn.edges.map((e) => e.id));
    for (const id of sync.highlight.edges) expect(edges.has(id), id).toBe(true);
    expect(view.counts().focus).toBe(WORKED);
    // and Focus on that company is one click
    view.setSize('focus');
    expect(shown()).toContain(WORKED);
    expect(shown().length).toBeLessThan(ids.size);
  });
});

describe('the picture: a cold 1k comes up settled, the whole set in the frame', () => {
  let rig: Rig;
  let view: GraphView | null = null;
  let live: Renderer | null = null;
  const W = 960;
  const H = 752;
  const PHONE_W = 390;
  const PHONE_H = 503;
  const MAX_DISC = 12; // sigmaRenderer's widest disc: the fit keeps this much of it inside the zone
  const TOOLS = 56; // the column's 44 px and the 12 px it stands in from the stage's edge: what the phone fit leaves it
  beforeEach(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.restoreAllMocks(); });

  interface Inner { graph: { nodes(): string[]; degree(id: string): number; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: { settled: boolean } } | null; queue: unknown[] }
  const inner = () => live as unknown as Inner;
  const rested = () => inner().sim?.sim.settled === true && inner().queue.length === 0 && rig.frames.length === 0;
  const positions = () => new Map(inner().graph.nodes().map((id) => { const a = inner().graph.getNodeAttributes(id); return [id, [a['x'] as number, a['y'] as number]] as const; }));

  /** `phone`: a phone's graph stage (the phone query on, the tool column at its right edge: 44 px wide, 12 px in), 390 x 503 as in a 390 x 844 window. */
  async function openCold(size: '1k' | null = '1k', phone = false): Promise<void> {
    view = createGraphView({ probe: () => true, reducedMotion: () => false, ...(size ? { initialSize: size } : {}), loadRenderer: async () => (el, ev) => (live = createSigmaRenderer(el, ev)) });
    const el = phone ? makeEl(PHONE_W, PHONE_H, box(0, 0, 0, 0)) : makeEl(W, H);
    if (phone) {
      vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
      el.others['.gc-group'] = box(PHONE_W - TOOLS, 12, 44, 140);
      el.others['.gc-list'] = box(PHONE_W - TOOLS, 170, 44, 44);
    }
    view.mount(el as unknown as HTMLElement);
    view.setData(demo);
    await new Promise((r) => setTimeout(r, 0));
    expect(live, 'the renderer loaded').not.toBeNull();
  }

  it('the first paint is 1,000 nodes, the layout rests within a bounded number of frames, and nothing moves once it has', async () => {
    await openCold();
    expect(view!.counts()).toMatchObject({ step: '1k', shown: { nodes: Math.min(1000, demo.nodes.length) } });
    expect(inner().graph.nodes()).toHaveLength(Math.min(1000, demo.nodes.length));
    const frames = rig.pump(6000, rested);
    expect(rested(), 'the layout came to rest').toBe(true);
    expect(frames).toBeLessThanOrEqual(310); // force-graph's own cooling: alpha 1 to 0.001 at decay 0.0228 is 300 ticks (137 with our faster decay before; virtual 17 ms frames)
    const at = positions();
    // a resting layout asks for no more frames: nothing moves afterwards
    expect(rig.step()).toBe(false);
    for (const [id, [x, y]] of positions()) expect(at.get(id)).toEqual([x, y]);
  });

  it('a click on the hub of the resting cold 1k picture moves no node more than 20 units (lane 18 N1, now at the opening step)', async () => {
    await openCold();
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const g = inner().graph;
    const hub = g.nodes().reduce((best, id) => (g.degree(id) > g.degree(best) ? id : best));
    const start = positions();
    rig.sigma().emit('nodeDragStart', { node: hub });
    rig.step();
    rig.step();
    rig.sigma().emit('nodeDragEnd', { node: hub });
    rig.pump(6000);
    expect(rested()).toBe(true);
    let moved = 0;
    for (const [id, [x, y]] of positions()) moved = Math.max(moved, Math.hypot(x! - start.get(id)![0]!, y! - start.get(id)![1]!));
    expect(moved).toBeLessThanOrEqual(20);
  });

  it('the camera at rest, with the ring and the lit chain on the picture, is the camera a refit gives: the marks never leave the picture half fitted', async () => {
    await openCold();
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const marks = (live as unknown as { marks: { asked: string | null; bands?: boolean; nodes: Map<string, { mark: string }> } }).marks;
    expect(marks.asked, 'the opening picture carries the first-view ring').toBe(defaultFocus(indexGraph(demo), demo));
    expect(marks.bands).toBe(false);
    expect([...marks.nodes.values()].filter((v) => v.mark === 'lit').length).toBeGreaterThan(1);
    const at = { ...rig.sigma().camState };
    live!.fit();
    rig.pump(60);
    const refit = rig.sigma().camState;
    expect(at.ratio).toBeCloseTo(refit.ratio, 2);
    expect(at.x).toBeCloseTo(refit.x, 2);
    expect(at.y).toBeCloseTo(refit.y, 2);
  });

  // R3 N4: a first-view mark is no answer, so it no longer cancels the refit at rest (R2 item 2). That holds at Focus too: Focus opened on its default
  // company, nothing asked, is fitted again as its layout settles, as an unmarked Focus always was.
  it('Focus opened with nothing asked: the ring and the lit chain do not stop the refit at rest, the camera at rest is the camera a refit gives', async () => {
    await openCold(null);
    expect(view!.getSize()).toBe('focus');
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const marks = (live as unknown as { marks: { asked: string | null; bands?: boolean } }).marks;
    expect(marks.asked, 'Focus carries the first-view ring').toBe(defaultFocus(indexGraph(demo), demo));
    expect(marks.bands).toBe(false);
    const at = { ...rig.sigma().camState };
    live!.fit();
    rig.pump(60);
    const refit = rig.sigma().camState;
    expect(at.ratio).toBeCloseTo(refit.ratio, 2);
    expect(at.x).toBeCloseTo(refit.x, 2);
    expect(at.y).toBeCloseTo(refit.y, 2);
  });

  // OWNER-981 (replaces R2 item 1: the ringed company was the one forced name): no name is forced by the highlight, in any view. The chain is lit (nodes
  // and links) and the ringed company has its ring; names come at the label zoom for every node alike.
  const nameOf = (id: string) => inner().graph.getNodeAttributes(id)['labelWant'];
  const chainIds = () => firstViewSync(indexGraph(demo), demo)!.highlight.nodes;

  it('the whole set at load forces no name: the ringed company and the lit chain keep their rings, and every name waits for the zoom', async () => {
    await openCold();
    rig.pump(6000, rested);
    const f = defaultFocus(indexGraph(demo), demo)!;
    const marks = (live as unknown as { marks: GraphMarks }).marks;
    expect(chainIds().length).toBeGreaterThan(2);
    expect(nameOf(f)).toBe('auto');
    expect(inner().graph.getNodeAttributes(f)['halo']).toBe('visible');
    for (const id of chainIds()) {
      expect(marks.nodes.get(id)!.mark, `${id} lit`).toBe('lit');
      expect(nameOf(id), id).toBe('auto');
    }
    expect(inner().graph.nodes().filter((id) => nameOf(id) === 'visible')).toEqual([]);
  });

  it('Focus forces no name either: the lit chain and the ringed company are ringed and wait for the zoom', async () => {
    await openCold(null);
    rig.pump(6000, rested);
    const f = defaultFocus(indexGraph(demo), demo)!;
    expect(view!.getSize()).toBe('focus');
    for (const id of chainIds()) expect(nameOf(id), id).toBe('auto');
    expect(nameOf(f)).toBe('auto');
    expect(inner().graph.getNodeAttributes(f)['halo']).toBe('visible');
  });

  it('an answer on the whole set lights its nodes and forces no name (a clicked company is not named by the answer)', async () => {
    await openCold();
    rig.pump(6000, rested);
    const sync: Sync = (await createPageEngine(demo).run('owners', { company: WORKED, n: 8 })).ui.sync;
    view!.apply(sync);
    rig.pump(600);
    expect(sync.highlight.nodes.length).toBeGreaterThan(2);
    for (const id of sync.highlight.nodes) {
      expect(nameOf(id), id).toBe('auto');
      expect(inner().graph.getNodeAttributes(id)['halo'], `${id} ringed`).toBe('visible');
    }
    expect(nameOf(WORKED)).toBe('auto');
    expect(inner().graph.nodes().filter((id) => nameOf(id) === 'visible')).toEqual([]);
  }, 15_000); // two 1k settles of force-graph's 300 ticks each, frame by frame: about 4.5 s alone

  // R2 item 2: at 390 the whole set was a thin column (about a third of the width beside the tool column). Not the ring's doing: the island room kept a
  // label as wide as the cap (162 px) inside the zone for names that are not at rest any more (owner ruling A), so the islands were packed for a
  // 0.34 wide room, in the earlier build and in main alike; the first view's ringed name then also pushed the column to the left. Now the room is the zone and
  // the first view's name takes none of it.
  it('a phone stage: the whole set spreads over the width the tool column leaves free (not a thin column), and sits in the middle of it', async () => {
    await openCold('1k', true);
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const sg = rig.sigma();
    const xs = [...positions()].map(([, [x, y]]) => sg.graphToViewport({ x: x!, y: y! }).x);
    expect(xs).toHaveLength(Math.min(1000, demo.nodes.length));
    const zone = { left: LABEL_AIR, right: PHONE_W - TOOLS - LABEL_AIR };
    const room = zone.right - zone.left - 2 * MAX_DISC; // where the node centres may lie
    const spread = Math.max(...xs) - Math.min(...xs);
    expect(spread / room, `the picture is ${spread.toFixed(0)} px wide of ${room} px`).toBeGreaterThanOrEqual(0.7);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(zone.left);
    expect(Math.max(...xs)).toBeLessThanOrEqual(zone.right);
    const mid = (Math.max(...xs) + Math.min(...xs)) / 2;
    expect(Math.abs(mid - (zone.left + zone.right) / 2), `the picture's middle is ${mid.toFixed(0)}, the zone's ${(zone.left + zone.right) / 2}`).toBeLessThanOrEqual(15);
  });

  it('a first-view mark on ids the picture does not draw is a no-op: no error, no node and no camera moves', async () => {
    await openCold();
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const camera = { ...rig.sigma().camState };
    const at = positions();
    const ghost = 'c:NOT-DRAWN';
    const marks = {
      nodes: new Map([[ghost, { mark: 'lit', glow: null }]]), edges: new Map([['e:NOT-DRAWN', { mark: 'lit', order: 0 }]]), glowOrder: [] as string[],
      focus: null, asked: ghost, bands: false, unknown: { nodes: [ghost], edges: ['e:NOT-DRAWN'] },
    } as unknown as GraphMarks;
    expect(() => live!.mark(marks, false)).not.toThrow();
    rig.pump(60);
    expect(rig.sigma().camState).toEqual(camera);
    for (const [id, [x, y]] of positions()) expect(at.get(id)).toEqual([x, y]);
  });

  it('the camera fits the whole set at load: every one of the 1,000 nodes sits inside the stage', async () => {
    await openCold();
    rig.pump(6000, rested);
    expect(rested()).toBe(true);
    const sg = rig.sigma();
    const pts = [...positions()].map(([, [x, y]]) => sg.graphToViewport({ x: x!, y: y! }));
    expect(pts).toHaveLength(Math.min(1000, demo.nodes.length));
    expect(Math.min(...pts.map((p) => p.x))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...pts.map((p) => p.x))).toBeLessThanOrEqual(W);
    expect(Math.min(...pts.map((p) => p.y))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...pts.map((p) => p.y))).toBeLessThanOrEqual(H);
  });
});
