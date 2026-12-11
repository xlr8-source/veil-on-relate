// OWNER-983 (owner ruling #995): a hover on a Trace report line adds 0 nodes to the picture and never moves the camera. The same for keyboard focus
// on the line's button (Report sends the same apply for both), in normal and in reduced motion, on both data files.
//
// The picture is drawn the way Explore draws it (the real view and renderer over the fake sigma, followCamera on). The syncs are the ones the Trace
// report applies: the report opens (focus on the subject, the standing highlight: a new picture, fitted as ever), then each line the pointer is on
// lights its section (Report.tsx; `lightOnly`), then the pointer leaves and the standing highlight is back. The sections come from the real
// report code (runReport):
//  - demo file (web/public/data/demo/graph.json): the real Relate engine in node on the demo pack (realTab), two of the report examples whose lines name
//    nodes the opening picture does not hold: the holding e:W0602 (its "Holds" line names 75 more) and the agent p:W0009 (121 holdings, 19 more);
//  - second file (samples/second-demo.rl): the person Tavrenik W. (p:V0013) from testing/holds135.json, whose "Holds directly" read is answered with the
//    135 CONTROLS links the committed sample holds (the same stub highlightLabels.test.ts uses).
// Before each hover the camera is as the opening fit made it, or as the opening fit made it with a phone sheet half way up the stage (lit nodes under
// it were once brought into view by a hover), or the reader has set their own zoom and position.
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { Refs, Sync } from '../contracts/ui';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { runReport, type ReportSection } from '../relate/report/run';
import type { SubjectKind } from '../relate/report/subject';
import { createTabEngine } from '../relate/tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../relate/tabEngine.testutil';
import { WEB, readJson } from '../testing/contracts';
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

const W = 960, H = 752;
const EMPTY: Refs = { nodes: [], edges: [] };

interface Subject { id: string; kind: SubjectKind; data: GraphData; sections: ReportSection[] }

/** What Report.tsx applies: the subject focused, the subject and the chosen lit set highlighted; a hover or focus on a line says `lightOnly`. */
function reportSync(subject: Subject, lit: Refs, lightOnly: boolean): Sync {
  return { focus: subject.id, glow: [], highlight: { nodes: [...new Set([subject.id, ...lit.nodes])], edges: lit.edges }, ...(lightOnly ? { lightOnly: true as const } : {}) };
}
/** The standing highlight (no line chosen): the owners chain and the layers (C2, C4), when the subject has them. */
function standingOf(subject: Subject): Refs {
  const standing = [subject.sections.find((s) => s.id === 'C2')?.lit, subject.sections.find((s) => s.id === 'C4')?.lit];
  return { nodes: [...new Set(standing.flatMap((r) => r?.nodes ?? []))], edges: [...new Set(standing.flatMap((r) => r?.edges ?? []))] };
}
/** Every section a line of the report can light (Report: `hasLight`). */
const lightable = (subject: Subject) => subject.sections.filter((s) => s.lit.nodes.length > 0 || s.lit.edges.length > 0);

const examples = readJson(join(WEB, '..', 'contracts', 'report_examples.json')) as Record<SubjectKind, string>;
const demoSubject = (kind: SubjectKind) => async (): Promise<Subject> => {
  const data = demoGraph();
  const { rt } = await realTab({ mode: 'ro_built' });
  const engine = createTabEngine(rt, data, { sha: demoMetaSha(), page: createPageEngine(data) });
  const id = examples[kind];
  return { id, kind, data, sections: await runReport(engine, indexGraph(data), { id, kind }, { depth: 8 }) };
};

async function secondFilePerson(): Promise<Subject> {
  const data = readJson(join(WEB, 'src', 'graph', 'testing', 'holds135.json')) as GraphData;
  const id = 'p:V0013'; // Tavrenik W., 135 CONTROLS links in samples/second-demo.rl
  const rows = data.edges.filter((e) => e.type === 'CONTROLS' && e.src === id).map((e) => ({ holding: e.dst, bands: [], edge: e.id }));
  const engine = { ...createPageEngine(data), query: async (ref: { id: string }) => (ref.id === 'holds_person' ? { rows, mode: 'ro_built', ms: 1 } : null) } as unknown as RelateEngine;
  return { id, kind: 'person' as const, data, sections: await runReport(engine, indexGraph(data), { id, kind: 'person' }, { depth: 8 }) };
}

interface Inner {
  graph: { order: number; hasNode(id: string): boolean; forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void; getNodeAttributes(id: string): Record<string, unknown> };
  sim: { sim: { settled: boolean } } | null;
  queue: unknown[];
}

describe.each([
  ['demo file, holding example', demoSubject('holding')],
  ['demo file, agent example', demoSubject('agent')],
  ['second file (samples/second-demo.rl), Tavrenik W.', secondFilePerson],
] as const)('OWNER-983: a hover on a Trace report line adds 0 nodes and keeps the camera - %s', { timeout: 120_000 }, (_name, load) => {
  let rig: Rig;
  let view: GraphView | null = null;
  let live: Renderer | null = null;
  let subject: Subject;
  beforeAll(async () => { subject = await load(); }, 120_000); // on real timers: the real Relate engine of the demo waits on them; building its store is slow on a busy machine
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    rig = installRig();
    FakeSigma.followCamera = true;
  });
  afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.useRealTimers(); vi.restoreAllMocks(); });

  const inner = () => live as unknown as Inner;
  const rested = () => (inner().sim === null || inner().sim?.sim.settled === true) && inner().queue.length === 0 && rig.frames.length === 0;
  const settle = () => { rig.pump(8000, rested); vi.advanceTimersByTime(1000); rig.pump(200, rested); vi.advanceTimersByTime(1000); };
  const cam = () => ({ ...rig.sigma().camState });
  const ringed = (): Set<string> => {
    const out = new Set<string>();
    inner().graph.forEachNode((id, a) => { if (a['halo'] === 'visible' && a['vis'] !== 'hidden') out.add(id); });
    return out;
  };
  /** The reader's wheel zoom or pan: it ends the follow, then the camera is where they put it. */
  function readerCamera(x: number, y: number, ratio: number): void {
    rig.sigma().emit('wheelStage', {});
    rig.sigma().camState = { x, y, ratio };
    rig.sigma().emitCamera('updated');
    vi.advanceTimersByTime(1000);
  }
  const nodePos = (id: string) => { const a = inner().graph.getNodeAttributes(id); return { x: a['x'] as number, y: a['y'] as number }; };

  /** Explore at the whole set (1k), then the report opens on its subject: the standing highlight, a new picture. */
  async function openReport(reducedMotion: boolean): Promise<void> {
    view = createGraphView({ probe: () => true, reducedMotion: () => reducedMotion, initialSize: '1k', loadRenderer: async () => (el, ev) => (live = createSigmaRenderer(el, ev)) });
    view.mount(makeEl(W, H, box(16, H - 60, W - 32, 44)) as unknown as HTMLElement);
    view.setData(subject.data);
    await vi.advanceTimersByTimeAsync(0);
    expect(live, 'the renderer loaded').not.toBeNull();
    settle();
    view.apply(reportSync(subject, standingOf(subject), false));
    await vi.advanceTimersByTimeAsync(0);
    settle();
  }

  for (const reduced of [false, true]) {
    it(`${reduced ? 'reduced motion' : 'normal motion'}: pointer or keyboard focus on any line - same node count, same camera, the line still lights what the picture holds - then leaving it`, async () => {
      await openReport(reduced);
      const lines = lightable(subject);
      expect(lines.length, 'the report has lines to hover').toBeGreaterThan(0);
      const held = () => { const out = new Set<string>(); inner().graph.forEachNode((id) => out.add(id)); return out; };
      const standingNodes = held();
      const before = { order: inner().graph.order, shown: view!.counts().shown };
      expect(before.order).toBe(before.shown.nodes);

      // non-vacuous: some line names nodes, or direct neighbours of nodes, the picture does not hold yet (what a hover that added its answer would add)
      const index = indexGraph(subject.data);
      const wouldAdd = lines.map((s) => {
        const names = new Set(s.lit.nodes);
        for (const id of s.lit.nodes) for (const e of index.incident.get(id) ?? []) names.add(e.src === id ? e.dst : e.src);
        return [...names].filter((id) => !standingNodes.has(id)).length;
      });
      // OWNER-998: when the whole loaded file is drawn (the demo, 800 nodes) no line can name an undrawn node, so there is nothing to add, which is
      // the point; a file past the cap still has such lines, and that stays asserted.
      const wholeFileDrawn = view!.counts().shown.nodes >= view!.counts().loaded.nodes;
      if (wholeFileDrawn) expect(Math.max(...wouldAdd), 'the whole file is drawn: no line names a node the picture does not hold').toBe(0);
      else expect(Math.max(...wouldAdd), 'some line names nodes the picture does not hold yet').toBeGreaterThan(0);

      for (const reader of ['the opening fit', 'the opening fit with a sheet half way up the stage', 'the reader\'s own zoom and position'] as const) {
        // the phone sheet rises when a line is hovered or kept (Report onShow): the camera has not been touched, but lit nodes may now sit under the sheet
        if (reader === 'the opening fit with a sheet half way up the stage') view!.setCover(H / 2);
        if (reader === 'the reader\'s own zoom and position') {
          const c = nodePos(subject.id);
          readerCamera(c.x + 30, c.y - 20, 0.6);
        }
        const camBefore = cam();
        const animations = rig.sigma().animations;
        const stays = (what: string) => {
          expect(inner().graph.order, `${what}: nodes in the picture (${reader})`).toBe(before.order);
          expect(view!.counts().shown.nodes, `${what}: nodes the view reports (${reader})`).toBe(before.shown.nodes);
          expect(held(), `${what}: the same nodes (${reader})`).toEqual(standingNodes);
          expect(cam(), `${what}: camera ratio and position (${reader})`).toEqual(camBefore);
          expect(rig.sigma().animations, `${what}: no camera animation asked (${reader})`).toBe(animations);
        };
        for (const line of lines) {
          view!.apply(reportSync(subject, line.lit, true)); // the pointer (or keyboard focus) enters the line
          await vi.advanceTimersByTimeAsync(0);
          settle();
          stays(`hover ${line.id}`);
          const lit = ringed();
          for (const id of line.lit.nodes) if (standingNodes.has(id)) expect(lit.has(id), `${line.id}: ${id} is in the picture and is lit (${reader})`).toBe(true);
          view!.apply(reportSync(subject, standingOf(subject), true)); // and leaves it
          await vi.advanceTimersByTimeAsync(0);
          settle();
          stays(`leave ${line.id}`);
        }
      }
    });
  }
});
