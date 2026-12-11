// GRAPH-CLICK-OPUS-1129 flaw B (owner #874): in a small group (e:W0005's, 8 nodes) the other nodes circle as soon as a drag starts, before the
// dragged node has visibly moved. The picture at rest is where the engine froze as alpha ran out, held by the collision force (which ignores
// alpha) with the links stretched past their length; a drag wakes the link and charge forces (alpha target 0.3) at velocity decay 0.12, so the
// group re-solves, and with that little friction the re-solve turns into a steady spin: 50 degrees in the 2 s after a 10 px pull stopped.
// In a group of PACK_NODES nodes or fewer a drag now holds each link at the length it has and the charge off: the group is at rest under the
// forces the drag wakes, and only the pull moves it. The big group (446 nodes, the hop table of D-82) drags as before.
// Measured through the real renderer (fake sigma, the real engine, one tick a frame) on the page's 1k view of the demo world.
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { indexGraph } from './logic';
import type { LiveSim } from './physics';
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
interface Inner { sim: { sim: LiveSim } | null; queue: unknown[] }
const inner = (r: Renderer) => r as unknown as Inner;
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;
const ZORVEX = 'p:W0009';
/** A leaf of Zorvex's fan. */
const LEAF = 'c:ZZ031506';

function k1Models(): { first: RenderModel; k1: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { first: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k') };
}



const SMALL = 'e:W0005';

/**
 * Press a node (by default the most linked node of SMALL's group in the 1k view), pull it 10 px (6 px of click slop, then 4), hold to 3 s of
 * engine time; the others' turn. `focusOn`: the Focus view on that node instead of the 1k; `fan`: the median distance of Zorvex's other leaves
 * from him, before and after.
 */
function smallDrag(focusOn?: string, pressed?: string): { lateTurn: number; firstSecondTurn: number; follow: number; group: number; fan: [number, number] } {
  const rig = installRig();
  FakeSigma.followCamera = true;
  try {
    const { first, k1 } = k1Models();
    const view = focusOn ? modelFor(demo, 'focus', { focus: focusOn }) : k1;
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(first);
    rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
    void r.show(view);
    rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
    const adj = new Map<string, string[]>(view.nodes.map((n) => [n.id, []]));
    for (const e of view.edges) { adj.get(e.src)?.push(e.dst); adj.get(e.dst)?.push(e.src); }
    const from = focusOn ?? SMALL;
    const hop = new Map([[from, 0]]);
    for (const q = [from]; q.length;) { const u = q.shift()!; for (const v of adj.get(u)!) if (!hop.has(v)) { hop.set(v, hop.get(u)! + 1); q.push(v); } }
    const group = [...hop.keys()];
    const node = pressed ?? [...group].sort((a, b) => adj.get(b)!.length - adj.get(a)!.length || (a < b ? -1 : 1))[0]!;
    const fanR = () => {
      const z = r.screenPos(ZORVEX);
      if (!z) return 0;
      const d = (adj.get(ZORVEX) ?? []).filter((id) => id !== node).map((id) => { const p = r.screenPos(id)!; return Math.hypot(p.x - z.x, p.y - z.y); }).sort((a, b) => a - b);
      return d[d.length >> 1] ?? 0;
    };
    const fan0 = fanR();
    const others = group.filter((id) => id !== node);
    const sg = rig.sigma();
    const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
    const g = (r as unknown as { graph: { getNodeAttributes(id: string): Record<string, number> } }).graph;
    const x0 = g.getNodeAttributes(node)!['x']!, y0 = g.getNodeAttributes(node)!['y']!, ratio = sg.camState.ratio;
    const frames: number[][][] = [];
    const snap = () => frames.push(others.map((id) => { const p = r.screenPos(id)!; return [p.x, p.y]; }));
    snap();
    sg.emit('downNode', { node });
    sg.emit('nodeDragStart', { node });
    for (let i = 1; i <= 8; i++) { dragPositionToAttributes({ x: x0 + (i <= 4 ? 2 * i : 8 + (i - 4) * 0.5) * ratio, y: y0 }, node); for (let t = 0; t < 2; t++) { rig.step(); snap(); } }
    for (let t = 0; t < 164; t++) { rig.step(); snap(); }
    const fan1 = fanR();
    sg.emit('nodeDragEnd', { node });
    r.destroy();
    const turn = (a: number, b: number) => {
      let sum = 0;
      for (let k = a + 1; k < b; k++) {
        const c = (f: number[][]) => [f.reduce((s, p) => s + p[0]!, 0) / f.length, f.reduce((s, p) => s + p[1]!, 0) / f.length];
        const ca = c(frames[k - 1]!), cb = c(frames[k]!);
        let cross = 0, r2 = 0;
        frames[k]!.forEach((p, i) => { const q = frames[k - 1]![i]!; const rx = q[0]! - ca[0]!, ry = q[1]! - ca[1]!; cross += rx * (p[1]! - cb[1]! - ry) - ry * (p[0]! - cb[0]! - rx); r2 += rx * rx + ry * ry; });
        sum += Math.abs((cross / r2) * 180 / Math.PI);
      }
      return sum;
    };
    const last = frames.length - 1;
    const follow = Math.max(...others.map((_, i) => Math.hypot(frames[last]![i]![0]! - frames[0]![i]![0]!, frames[last]![i]![1]! - frames[0]![i]![1]!)));
    return { lateTurn: turn(60, frames.length), firstSecondTurn: turn(0, 61), follow, group: group.length, fan: [fan0, fan1] };
  } finally { rig.restore(); }
}

describe('a drag in a small group does not set it circling (owner #874, flaw B)', () => {
  let out: ReturnType<typeof smallDrag>;
  beforeAll(() => { out = smallDrag(); }, 600_000);

  it('nor in the first second of the drag (17 degrees before)', () => {
    expect(out.firstSecondTurn).toBeLessThan(3);
  });
  it('the group still follows the pull by its links', () => {
    expect(out.follow).toBeGreaterThan(2);
  });
});

// REVIEW GRAPH-AB item 1: standStill held the links and the charge but left two forces the engine scales by alpha: the hubs' charge and, in a
// small view, the push of a node off a link it sits on (clear). In Focus on Zorvex (121 nodes) a 10 px pull of one leaf turned the other 119
// by 9.9 degrees in the 2 s after the pull; the push off links did it (0.19 degrees without it), the hubs' charge did not (his leaves stand
// 316 px out, past its 220 px reach). Both stand down now.
describe('a drag in a Focus fan does not turn it (review item 1)', () => {
  let out: ReturnType<typeof smallDrag>;
  beforeAll(() => { out = smallDrag(ZORVEX, LEAF); }, 600_000);
  it('the leaves do not turn about their middle once the pull has stopped', () => {
    expect(out.group).toBe(121);
    expect(out.lateTurn, JSON.stringify(out)).toBeLessThan(1);
  });
  it('the fan keeps its size: the leaves\' median distance from Zorvex within 5 percent', () => {
    expect(Math.abs(out.fan[1] - out.fan[0]) / out.fan[0], JSON.stringify(out)).toBeLessThan(0.05);
  });
});
