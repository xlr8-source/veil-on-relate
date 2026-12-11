// GRAPH-STOCK-938-R2 (owner #942/#943): "the Zorvex hub, its nodes are very condensed and very tight. I want the Zorvex one to
// have exactly the same everything like the other two hubs and that bigger one." The detector replays the page (Focus at rest, then the 1k
// step, until it rests: the real renderer on fake sigma, the shipped demo world) and measures, for the 1k's four biggest hubs by links,
// (a) the mean leaf-to-hub distance and (b) the mean gap between neighbouring leaves (each leaf to its nearest leaf of the same hub). A
// hub's leaves here are the nodes it links to: Zorvex's are bare, the other hubs' each carry one more node. Bars: Zorvex's gap within
// +/-15% of the other three hubs' mean gap; and by the same rule its leaves are not squeezed in: its mean leaf-to-hub distance is at least
// the other hubs' mean (more leaves need more room, never less). Red on the build the owner tried (gap 25.1 against 34.0, -26%).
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

interface Inner {
  graph: { forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void };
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

export interface HubSpread { hub: string; links: number; dist: number; gap: number }

/** The view's `top` biggest hubs by links: the mean distance from each to the nodes it links to (its spokes), and their mean gap (each
 * spoke node to its nearest spoke node of the same hub). Zorvex's spokes are bare leaves; the other hubs' carry a node each. */
export function hubSpreads(m: RenderModel, at: ReadonlyMap<string, readonly [number, number]>, top = 4): HubSpread[] {
  const nb = new Map<string, string[]>();
  for (const e of m.edges) { (nb.get(e.src) ?? nb.set(e.src, []).get(e.src)!).push(e.dst); (nb.get(e.dst) ?? nb.set(e.dst, []).get(e.dst)!).push(e.src); }
  const hubs = [...nb].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, top);
  return hubs.map(([hub, ns]) => {
    const [hx, hy] = at.get(hub)!, ps = ns.map((l) => at.get(l)!);
    const dist = ps.reduce((t, [x, y]) => t + Math.hypot(x - hx, y - hy), 0) / ps.length;
    const gap = ps.reduce((t, p, i) => t + Math.min(...ps.filter((_, j) => j !== i).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))), 0) / ps.length;
    return { hub, links: ns.length, dist, gap };
  });
}

describe('every hub of the 1k gets the same rule: Zorvex spreads like the others (owner #942/#943)', () => {
  let rig: Rig;
  let r: Renderer;
  let spreads: HubSpread[] = [];

  beforeAll(() => {
    rig = installRig();
    FakeSigma.followCamera = true;
    const { focus, k1 } = pageModels();
    r = createSigmaRenderer(makeEl(1000, 880) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(focus);
    rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
    void r.show(k1);
    for (let i = 0; i < 6000 && rig.step(); i++);
    expect(atRest(r)).toBe(true);
    const at = new Map<string, [number, number]>();
    inner(r).graph.forEachNode((id, a) => at.set(id, [a['x'] as number, a['y'] as number]));
    spreads = hubSpreads(k1, at);
    console.log(spreads.map((s) => `${s.hub} links ${s.links} dist ${s.dist.toFixed(2)} gap ${s.gap.toFixed(2)}`).join('\n'));
  });
  afterAll(() => { r.destroy(); rig.restore(); });

  it('Zorvex is one of the four hubs measured', () => {
    expect(spreads.map((s) => s.hub)).toContain(ZORVEX);
  });

  it("Zorvex's leaf gap is within 15% of the other hubs' mean gap", () => {
    const z = spreads.find((s) => s.hub === ZORVEX)!, others = spreads.filter((s) => s !== z);
    const mean = others.reduce((t, s) => t + s.gap, 0) / others.length;
    expect(Math.abs(z.gap / mean - 1)).toBeLessThanOrEqual(0.15);
  });

  it("Zorvex's leaves are not squeezed in: its mean leaf-to-hub distance is at least the other hubs' mean", () => {
    const z = spreads.find((s) => s.hub === ZORVEX)!, others = spreads.filter((s) => s !== z);
    expect(z.dist).toBeGreaterThanOrEqual(others.reduce((t, s) => t + s.dist, 0) / others.length);
  });
});
