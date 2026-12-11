// OWNER-981 (owner asks #981, #982) and OWNER-983: lighting nodes never forces their labels, and a hover on a report section never moves the camera.
//
// The evidence (#982, Trace on the second sample file, the person Tavrenik W., report box "Holds directly", 135 results): "Show on graph" at the
// default 1k zoom drew all 135 company names on top of each other in one pile. The rule: a node's name follows the zoom rule alone (none at
// rest, every one in view past the label zoom), lit or not; the highlight itself (ring, colour, lock) is untouched. The one name the pointer
// is on still shows at any zoom.
//
// The picture is drawn the way Explore draws it (the real view and renderer, a fake sigma whose camera moves the picture). The sync is the one the
// Trace report applies for the section: it is built from the real report code (runReport) on a stub engine that answers the "holds_person" read with
// the person's 135 CONTROLS links, so "135 lit" is what the report lights.
// The data (testing/holds135.json) is 1,100 nodes of samples/second-demo.rl: the person, the 135 companies they hold, and the nodes round them
// (BFS from p:V0013 over CONTROLS and OFFICER_OF, then the next ids), made with `relate query --read-only` on the committed sample. The owner's
// screenshot shows the same person as p:AV0013 (an older build of the sample: the id has lost its "A" since).
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { Sync } from '../contracts/ui';
import type { RelateEngine } from '../relate/engine';
import { runReport } from '../relate/report/run';
import { WEB, readJson } from '../testing/contracts';
import { EMPTY_SYNC } from './graphState';
import { indexGraph } from './logic';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma, box } from './testing/fakeSigma';
import { installRig, makeEl, type Rig } from './testing/rig';
import type { GraphView, Renderer } from './types';
import { createGraphView } from './view';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const data = readJson(join(WEB, 'src', 'graph', 'testing', 'holds135.json')) as GraphData;
const PERSON = 'p:V0013';
const W = 960, H = 752;

/** The sync the Trace report applies for the "Holds directly" box of the person (Report.tsx: focus the subject, the section's lit nodes and links). */
async function holdsDirectly(): Promise<{ sync: Sync; rows: number; companies: string[] }> {
  const index = indexGraph(data);
  const rows = data.edges.filter((e) => e.type === 'CONTROLS' && e.src === PERSON).map((e) => ({ holding: e.dst, bands: [], edge: e.id }));
  const engine = { query: async () => ({ rows, mode: 'ro_built', ms: 1 }) } as unknown as RelateEngine;
  const sections = await runReport(engine, index, { id: PERSON, kind: 'person' }, { depth: 8 });
  const p2 = sections.find((s) => s.id === 'P2')!;
  const lit = p2.lit;
  return {
    sync: { focus: PERSON, glow: [], highlight: { nodes: [...new Set([PERSON, ...lit.nodes])], edges: lit.edges } },
    rows: p2.rows.length,
    companies: lit.nodes.filter((id) => id.startsWith('c:')),
  };
}

interface Inner {
  graph: { order: number; forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void; getNodeAttributes(id: string): Record<string, unknown> };
  sim: { sim: { settled: boolean } } | null;
  queue: unknown[];
  namesRatio(): number | null;
}

describe('OWNER-981 / OWNER-983: Trace "Holds directly" (Tavrenik W., 135 results) on the 1k picture', { timeout: 30_000 }, () => {
  let rig: Rig;
  let view: GraphView | null = null;
  let live: Renderer | null = null;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rig = installRig();
    FakeSigma.followCamera = true;
  });
  afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.useRealTimers(); vi.restoreAllMocks(); });

  const inner = () => live as unknown as Inner;
  const rested = () => (inner().sim === null || inner().sim?.sim.settled === true) && inner().queue.length === 0 && rig.frames.length === 0;
  const settle = () => { rig.pump(8000, rested); vi.advanceTimersByTime(1000); rig.pump(200, rested); vi.advanceTimersByTime(1000); };

  /** Explore's opening picture: the whole set (1k) on a desktop stage, laid out and at rest. */
  async function open(): Promise<void> {
    view = createGraphView({ probe: () => true, reducedMotion: () => false, initialSize: '1k', loadRenderer: async () => (el, ev) => (live = createSigmaRenderer(el, ev)) });
    view.mount(makeEl(W, H, box(16, H - 60, W - 32, 44)) as unknown as HTMLElement);
    view.setData(data);
    await vi.advanceTimersByTimeAsync(0);
    expect(live, 'the renderer loaded').not.toBeNull();
    settle();
  }

  /** What sigma is told to draw: every node whose label is 'visible', with its text and where it sits on the stage. */
  function labelsDrawn(): { id: string; text: string; inStage: boolean }[] {
    const out: { id: string; text: string; inStage: boolean }[] = [];
    inner().graph.forEachNode((id, a) => {
      const text = String(a['label'] ?? '');
      if (a['vis'] === 'hidden' || a['labelVis'] !== 'visible' || !text) return;
      const p = rig.sigma().graphToViewport({ x: a['x'] as number, y: a['y'] as number });
      out.push({ id, text, inStage: p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H });
    });
    return out;
  }
  /** The nodes the highlight rings (lit or asked), whatever their label. */
  const ringed = () => {
    const out: string[] = [];
    inner().graph.forEachNode((id, a) => { if (a['halo'] === 'visible' && a['vis'] !== 'hidden') out.push(id); });
    return out;
  };
  const posOf = (id: string) => { const a = inner().graph.getNodeAttributes(id); return { x: a['x'] as number, y: a['y'] as number }; };
  /** The camera the reader leaves it at: a wheel zoom or a pan ends the follow (takeCamera), then the camera is where they put it. */
  function userCamera(x: number, y: number, ratio: number): void {
    rig.sigma().emit('wheelStage', {});
    rig.sigma().camState = { x, y, ratio };
    rig.sigma().emitCamera('updated');
    vi.advanceTimersByTime(1000);
  }

  it('the premise: the person holds 135 companies, and the report\'s "Holds directly" box lights all 135 and the person', async () => {
    const { sync, rows, companies } = await holdsDirectly();
    expect(rows).toBe(135);
    expect(companies).toHaveLength(135);
    expect(sync.highlight.nodes).toHaveLength(136);
    expect(sync.highlight.edges).toHaveLength(135);
    expect(data.nodes.find((n) => n.id === PERSON)?.text).toBe('Tavrenik W.');
  });

  it('at the default 1k zoom no name is drawn: not at rest, not after the report lights the 135 on hover, not after Show on graph, not after the pointer leaves the row', async () => {
    const { sync } = await holdsDirectly();
    await open();
    expect(view!.getSize()).toBe('1k');
    expect(labelsDrawn(), 'the opening picture').toEqual([]);

    view!.apply(sync); // the pointer enters the "Holds directly" box (Report: setHover, then graph.apply)
    settle();
    const lit = ringed();
    expect(lit.filter((id) => id.startsWith('c:')), 'the 135 holdings are ringed').toHaveLength(135);
    expect(lit).toContain(PERSON);
    expect(labelsDrawn().map((l) => l.text), 'hover on the report row').toEqual([]);

    view!.apply(sync); // Show on graph: the section is pinned, the same highlight again
    settle();
    expect(ringed(), 'the highlight itself is unchanged').toEqual(lit);
    expect(labelsDrawn().map((l) => l.text), 'Show on graph').toEqual([]);

    view!.apply(EMPTY_SYNC); // the pointer leaves, nothing is pinned
    settle();
    expect(labelsDrawn().map((l) => l.text), 'after the pointer left').toEqual([]);
  });

  it('past the label zoom the names come back as for any node: every lit company in view is named, lit or not, once the camera is closer than the threshold', async () => {
    const { sync, companies } = await holdsDirectly();
    await open();
    view!.apply(sync);
    settle();
    expect(labelsDrawn()).toEqual([]);
    const at = inner().namesRatio();
    expect(at, 'a label zoom is worked out').not.toBeNull();
    const centre = posOf(PERSON);
    userCamera(centre.x, centre.y, at! * 0.95);
    const named = labelsDrawn();
    expect(named.length, 'names are drawn past the label zoom').toBeGreaterThan(0);
    const inView = new Set(named.filter((l) => l.inStage).map((l) => l.id));
    const litInView = companies.filter((id) => {
      const p = rig.sigma().graphToViewport(posOf(id));
      return p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H - 76;
    });
    expect(litInView.length, 'the zoom reaches some of the lit companies').toBeGreaterThan(0);
    for (const id of litInView) expect(inView.has(id), `lit ${id} in view is named`).toBe(true);
    // and a node that is not lit is named by the same rule
    const unlit = named.filter((l) => !ringed().includes(l.id));
    expect(unlit.length, 'unlit nodes in view are named too').toBeGreaterThan(0);
  });

  it('the pointer on one node still shows that name at any zoom (the hover name is not a highlight)', async () => {
    const { sync, companies } = await holdsDirectly();
    await open();
    view!.apply(sync);
    settle();
    expect(labelsDrawn()).toEqual([]);
    rig.sigma().emit('enterNode', { node: companies[0] });
    vi.advanceTimersByTime(1000);
    expect(labelsDrawn().map((l) => l.id)).toEqual([companies[0]]);
  });

  // OWNER-983 (owner ruling #995): a hover on a report line never moves the camera and adds no node. The report's hover and keyboard-focus syncs say
  // `lightOnly` (Report.tsx): the picture lights what it already holds, at the zoom and the position the reader set (reportHover.test.ts: both
  // data files, normal and reduced motion, 0 nodes added).
  it('a hover on the report row leaves the camera where the reader put it: same ratio, same position, no animation asked', async () => {
    const { sync } = await holdsDirectly();
    await open();
    view!.apply({ focus: PERSON, glow: [], highlight: { nodes: [PERSON], edges: [] } }); // the report opens on the person (the standing highlight: nothing but the subject)
    settle();
    const centre = posOf(PERSON);
    userCamera(centre.x + 30, centre.y - 20, 0.6);
    const before = { ...rig.sigma().camState };
    const animations = rig.sigma().animations;
    const nodes = inner().graph.order;
    view!.apply({ ...sync, lightOnly: true }); // hover the row
    settle();
    expect(inner().graph.order, 'no node added').toBe(nodes);
    expect(rig.sigma().camState).toEqual(before);
    expect(rig.sigma().animations).toBe(animations);
    view!.apply({ focus: PERSON, glow: [], highlight: { nodes: [PERSON], edges: [] }, lightOnly: true }); // and leave it: the standing highlight is back
    settle();
    expect(inner().graph.order, 'no node removed').toBe(nodes);
    expect(rig.sigma().camState).toEqual(before);
    expect(rig.sigma().animations).toBe(animations);
  });
});
