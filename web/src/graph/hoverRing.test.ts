// GRAPH-CLICK-OPUS-1129 flaw A (owner #874, #865): selecting a node only indirectly related to Zorvex Q. (p:W0009, 120 links) made his 120
// neighbours flicker. Measured frame by frame in the browser (e2e/ring-calm.spec.mjs): the select itself changes nothing; the pointer's arrival
// does. Each hover in the 1k view (enter, leave, enter) rewrote every node, the soft hover fading the 1,000 nodes to 90% and back, so every ring
// node changed its drawn opacity 3 times on the way to one click, and a hand resting on a node's edge toggles it with every tremor. A big view's
// hover now emphasises the hovered node and its neighbourhood only (as above the live limit); the rest is not touched.
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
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

function k1Models(): { first: RenderModel; k1: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { first: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k') };
}




describe('a hover in the 1k view leaves every node outside its neighbourhood untouched (owner #874, flaw A)', () => {
  it('hovering nodes 2, 5 and 10 links from Zorvex, then leaving, writes none of his 120 neighbours but its own', () => {
    const rig = installRig();
    FakeSigma.followCamera = true;
    try {
      const { first, k1 } = k1Models();
      const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
      void r.show(first);
      rig.pump(5000, () => atRest(r) && rig.frames.length === 0);
      void r.show(k1);
      rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
      const adj = new Map<string, string[]>(k1.nodes.map((n) => [n.id, []]));
      for (const e of k1.edges) { adj.get(e.src)?.push(e.dst); adj.get(e.dst)?.push(e.src); }
      const hop = new Map([[ZORVEX, 0]]);
      for (const q = [ZORVEX]; q.length;) { const u = q.shift()!; for (const v of adj.get(u)!) if (!hop.has(v)) { hop.set(v, hop.get(u)! + 1); q.push(v); } }
      const ring = adj.get(ZORVEX)!;
      expect(ring.length).toBe(120);
      const g = (r as unknown as { graph: { getNodeAttributes(id: string): Record<string, unknown> } }).graph;
      const look = (skip: Set<string>) => ring.filter((id) => !skip.has(id)).map((id) => { const a = g.getNodeAttributes(id); return [a['size'], a['color'], a['opacity'], a['z'], a['labelVis'], a['label']].join('|'); });
      const sg = rig.sigma();
      for (const h of [2, 5, 10]) {
        const node = [...hop].filter(([, d]) => d === h).map(([id]) => id).sort()[0]!;
        const own = new Set(adj.get(node)!); // the hovered node's own neighbours stand out with it
        const before = look(own);
        sg.emit('enterNode', { node });
        rig.step();
        expect(look(own), `hover ${h} links away`).toEqual(before);
        sg.emit('leaveNode', { node });
        rig.step();
        expect(look(own), `leave ${h} links away`).toEqual(before);
      }
      r.destroy();
    } finally { rig.restore(); }
  }, 600_000);
});
