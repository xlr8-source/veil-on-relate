// OWNER-1019 A (owner #1019): an uploaded file's picture looked spread apart until the first drag. The demo ships a layout; an uploaded file has none (byod/loaded.ts reads only its nodes and
// links), so every node began on a random disc and the repulsion of the first ticks flung the groups wide: on samples/second-demo.rl (1,000 nodes, 1,007 links) the first frame was 6,551 px
// across, the picture came to rest 2,949 across, and a drag then folded it to 2,044. This replays the page's first draw of that file through the real renderer (fake sigma, frames by hand,
// as explore1k.test.ts does) and holds the picture to what the demo's does: the first frame, the rest and the rest after a drag are one size, and no link is drawn far longer than the rest.
// Before the fix: first/rest 2.2, rest/after 1.44, longest first-frame link 2,113 px. After: 1.01, 1.00, 535 px. The demo itself is unchanged by it (its nodes all have a layout).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import type { EdgeChip, NodeChip } from '../contracts/ui';
import { readJsonBundle } from '../byod/rlBundle';
import { REPO } from '../testing/contracts';
import { createSigmaRenderer } from './sigmaRenderer';
import type { LiveSim } from './physics';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, type Rig } from './testing/rig';
import type { Renderer, RenderModel } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

/** The second sample's graph the way the page projects it for Explore (companies, entities and people; control and officer links), with no layout, as an upload has. */
function uploadedGraph(): GraphData {
  const bytes = new Uint8Array(readFileSync(resolve(REPO, 'samples', 'second-demo.rl')));
  const raw = JSON.parse(new TextDecoder().decode(readJsonBundle(bytes).files.get('graph.json')!)) as {
    nodes: { id: number; labels: string[]; properties: { id: string; name?: string } }[];
    relationships: { id: number; type: string; start_node: number; end_node: number }[];
  };
  const label = (l: string[]) => (['Company', 'Entity', 'Person'] as const).find((x) => l.includes(x));
  const ids = new Map<number, string>();
  const nodes: NodeChip[] = [];
  for (const n of raw.nodes) {
    const kind = label(n.labels);
    if (!kind) continue;
    ids.set(n.id, n.properties.id);
    nodes.push({ id: n.properties.id, label: kind, text: n.properties.name ?? n.properties.id, sub: null, badge: null });
  }
  const edges: EdgeChip[] = [];
  for (const r of raw.relationships) {
    if (r.type !== 'CONTROLS' && r.type !== 'OFFICER_OF') continue;
    edges.push({ id: `r:${r.id}`, type: r.type, src: ids.get(r.start_node)!, dst: ids.get(r.end_node)!, lo: null, hi: null, text: null });
  }
  nodes.sort((a, b) => (a.id < b.id ? -1 : 1));
  return { nodes, edges, layout: {} };
}

interface Inner { graph: { forEachNode(cb: (id: string, a: Record<string, unknown>) => void): void }; sim: { sim: LiveSim } | null; queue: unknown[] }
const inner = (r: Renderer): Inner => r as unknown as Inner;
const shown = (r: Renderer): Map<string, [number, number]> => {
  const out = new Map<string, [number, number]>();
  inner(r).graph.forEachNode((id, a) => out.set(id, [a['x'] as number, a['y'] as number]));
  return out;
};
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;

/** The picture's size (the larger of its width and height) and its longest link, px. */
function size(m: RenderModel, pos: ReadonlyMap<string, readonly [number, number]>): { span: number; longest: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of pos.values()) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  let longest = 0;
  for (const e of m.edges) {
    const a = pos.get(e.src), b = pos.get(e.dst);
    if (a && b) longest = Math.max(longest, Math.hypot(a[0] - b[0], a[1] - b[1]));
  }
  return { span: Math.max(x1 - x0, y1 - y0), longest };
}

describe('the first draw of an uploaded file (no layout), as the page makes it: Explore opens on the whole file', () => {
  let rig: Rig;
  let r: Renderer;
  let first: ReturnType<typeof size>, rest: ReturnType<typeof size>, after: ReturnType<typeof size>;
  let nodes = 0;

  beforeAll(() => {
    rig = installRig();
    FakeSigma.followCamera = true;
    const m = modelFor(uploadedGraph(), '1k');
    nodes = m.nodes.length;
    r = createSigmaRenderer(makeEl(1000, 880) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(m);
    first = size(m, shown(r));
    for (let i = 0; i < 6000 && rig.step(); i++) if (atRest(r)) break;
    rest = size(m, shown(r));
    // a drag in the middle of the picture: pinned, pulled for 90 ticks, let go, and the engine run to rest
    const sim = inner(r).sim!.sim;
    const [id, [x, y]] = [...shown(r)].sort((a, b) => Math.hypot(a[1][0], a[1][1]) - Math.hypot(b[1][0], b[1][1]))[0]!;
    sim.pin(id, x, -y);
    for (let i = 0; i < 90; i++) { sim.moveTo(id, x + i, -y); sim.tick(); }
    sim.release(id);
    while (sim.tick()) { /* to rest */ }
    after = size(m, new Map(sim.nodes.map((n) => [n.id, [n.x, n.y] as const] as const)));
    console.log(`upload first ${Math.round(first.span)} / rest ${Math.round(rest.span)} / after a drag ${Math.round(after.span)} px; longest link ${Math.round(first.longest)} / ${Math.round(rest.longest)} / ${Math.round(after.longest)} px`);
  }, 60_000);
  afterAll(() => { r.destroy(); rig.restore(); });

  it('draws the whole file (the sample has 1,000 nodes) and the engine runs', () => {
    expect(nodes).toBe(1000);
    expect(inner(r).sim).not.toBeNull();
  });

  it('the first frame is not wider than the rest: the groups start unfolded, not flung apart', () => {
    expect(first.span / rest.span).toBeLessThan(1.3);
    expect(first.longest).toBeLessThan(rest.longest * 1.6);
  });

  it('the rest is the size a drag leaves it at: nothing waits for the first drag to fold in', () => {
    expect(rest.span / after.span).toBeLessThan(1.1);
    expect(rest.longest / after.longest).toBeLessThan(1.3);
  });
});
