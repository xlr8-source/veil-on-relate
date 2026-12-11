// GRAPH-STOCK-938-R3 (owner #947): "the Zorvex hub is rigid. The others are good. The others are perfect. Copy them." The
// detector replays the page (Focus at rest, then the 1k step, until rest: the real renderer on fake sigma, the shipped demo world) and drags
// each of the 1k's three biggest hubs, each from a fresh replay, with the same hand as e2e/lrl-settle (150 px left, 300 right, 300 left at
// 7.5 screen px a frame, then the release). For each hub's spokes (the nodes it links to) it measures:
//   - follow, each frame of the drag: how much of the hub's step its spokes copy (the mean over the spokes of spoke step . hub step over
//     hub step squared; 1 = carried as one piece, 0 = left behind). Per hub: its mean over the drag and its spread (standard deviation over
//     the drag frames). A rigid stamp copies about 1 every frame (spread near 0); a hub that feels alive lags, catches up and overshoots;
//   - settle: frames from the release until no spoke steps more than 0.5 screen px in a frame (the lrl-settle stop bar).
// Bars: Zorvex (p:W0009) within +/-15% of the other two hubs' mean on follow mean, follow spread and settle. Red on the build the owner tried (follow 0.90
// against 0.21, spread 0.01 against 0.30: 107 of its 120 spokes are bare leaves, and owner #940's rule pins a dragged node's bare leaves
// to it; the other two hubs have 1 and 0 bare leaves).
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import { createSigmaRenderer } from './sigmaRenderer';
import { defaultFocus, firstViewSync } from './sizes';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
const ZORVEX = 'p:W0009';
const LEG = 150, SPEED = 7.5, STOP = 0.5, BAR = 0.15;

interface Inner {
  graph: { getNodeAttributes(id: string): Record<string, unknown> };
  sim: { sim: { settled: boolean } } | null;
  queue: unknown[];
}
const inner = (r: Renderer): Inner => r as unknown as Inner;
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;

function pageModels(): { focus: RenderModel; k1: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { focus: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k') };
}

export interface HubFeel { hub: string; spokes: number; follow: number; spread: number; settle: number; /** Printed, not barred: the worst spoke's distance to the hub during the drag over its press-time distance, minus 1 (lrl-settle's leaf bar). */ reach: number }

const step = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [a[0] - b[0], a[1] - b[1]];

/** Drag `hub` with the left-right-left hand, release, and measure its spokes' follow and settle (see the head comment). */
function feel(rig: Rig, r: Renderer, hub: string, spokes: string[]): HubFeel {
  const sg = rig.sigma(), k = sg.camState.ratio;
  const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
  const at = (id: string): [number, number] => { const a = inner(r).graph.getNodeAttributes(id); return [a['x'] as number, a['y'] as number]; };
  const snap = () => new Map([hub, ...spokes].map((id) => [id, at(id)]));
  const [x0, y0] = at(hub);
  const hand: number[] = [];
  for (let t = SPEED; t <= LEG; t += SPEED) hand.push(-t);
  for (let t = SPEED; t <= 2 * LEG; t += SPEED) hand.push(-LEG + t);
  for (let t = SPEED; t <= 2 * LEG; t += SPEED) hand.push(LEG - t);
  let prev = snap();
  const d0 = new Map(spokes.map((s) => [s, Math.hypot(...step(prev.get(s)!, [x0, y0]))]));
  const follows: number[] = [];
  let reach = 0;
  sg.emit('nodeDragStart', { node: hub });
  for (const dx of hand) {
    dragPositionToAttributes({ x: x0 + dx * k, y: y0 }, hub);
    rig.step();
    const now = snap(), [hx, hy] = step(now.get(hub)!, prev.get(hub)!), h2 = hx * hx + hy * hy;
    if (h2 > 0) follows.push(spokes.reduce((t, s) => { const [sx, sy] = step(now.get(s)!, prev.get(s)!); return t + (sx * hx + sy * hy) / h2; }, 0) / spokes.length);
    for (const s of spokes) reach = Math.max(reach, Math.abs(Math.hypot(...step(now.get(s)!, now.get(hub)!)) / d0.get(s)! - 1));
    prev = now;
  }
  sg.emit('nodeDragEnd', { node: hub });
  let settle = 0;
  for (let f = 1; f <= 3000 && rig.step(); f++) {
    const now = snap();
    if (spokes.some((s) => Math.hypot(...step(now.get(s)!, prev.get(s)!)) > STOP * k)) settle = f;
    prev = now;
  }
  const follow = follows.reduce((t, v) => t + v, 0) / follows.length;
  const spread = Math.sqrt(follows.reduce((t, v) => t + (v - follow) ** 2, 0) / follows.length);
  return { hub, spokes: spokes.length, follow, spread, settle, reach };
}

/** The page: Focus at rest, then the 1k step until rest. */
function replay(rig: Rig, focus: RenderModel, k1: RenderModel): Renderer {
  const r = createSigmaRenderer(makeEl(1000, 880) as unknown as HTMLElement, { reducedMotion: false });
  void r.show(focus);
  rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
  void r.show(k1);
  for (let i = 0; i < 6000 && rig.step(); i++);
  expect(atRest(r)).toBe(true);
  return r;
}

describe('every hub of the 1k feels the same under the hand: Zorvex follows like the others (owner #947)', () => {
  let rig: Rig;
  let feels: HubFeel[] = [];

  beforeAll(() => {
    // the page's staging slices its work by the clock (sigmaRenderer runFor): a counted clock makes the replay the same on every run
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 0.01));
    rig = installRig();
    FakeSigma.followCamera = true;
    const { focus, k1 } = pageModels();
    const nb = new Map<string, string[]>();
    for (const e of k1.edges) { (nb.get(e.src) ?? nb.set(e.src, []).get(e.src)!).push(e.dst); (nb.get(e.dst) ?? nb.set(e.dst, []).get(e.dst)!).push(e.src); }
    const hubs = [...nb].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, 3);
    feels = hubs.map(([hub, ns]) => {
      const r = replay(rig, focus, k1), f = feel(rig, r, hub, ns);
      r.destroy();
      rig.frames = [];
      return f;
    });
    console.log(feels.map((f) => `${f.hub} spokes ${f.spokes} follow ${f.follow.toFixed(3)} spread ${f.spread.toFixed(3)} settle ${f.settle} reach ${(100 * f.reach).toFixed(0)}%`).join('\n'));
  }, 600_000);
  afterAll(() => { rig.restore(); vi.restoreAllMocks(); });

  const zorvexVsOthers = (key: 'follow' | 'spread' | 'settle') => {
    const z = feels.find((f) => f.hub === ZORVEX)!, others = feels.filter((f) => f !== z);
    return z[key] / (others.reduce((t, f) => t + f[key], 0) / others.length) - 1;
  };

  it('Zorvex is one of the three hubs dragged', () => {
    expect(feels.map((f) => f.hub)).toContain(ZORVEX);
  });
  it("Zorvex's spokes copy its drag as much as the other hubs' do (follow mean within 15%)", () => {
    expect(Math.abs(zorvexVsOthers('follow'))).toBeLessThanOrEqual(BAR);
  });
  it("Zorvex's spokes lag and catch up over the drag as the other hubs' do (follow spread within 15%)", () => {
    expect(Math.abs(zorvexVsOthers('spread'))).toBeLessThanOrEqual(BAR);
  });
  it("Zorvex's spokes settle after the release as the other hubs' do (frames within 15%)", () => {
    expect(Math.abs(zorvexVsOthers('settle'))).toBeLessThanOrEqual(BAR);
  });
});
