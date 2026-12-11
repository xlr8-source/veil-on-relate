// SNAKE-1086 (OWNER-1086 step 5): in Explore's Focus view a drag bent the chain into a W ("a snake"); the full 1k view's drag did not.
// The page opens at the 1k and the reader steps down to Focus: the same engine keeps the 1k's places (links about 30 px) at rest. The step
// down used to switch the links' rest length to Focus's 90 px under that resting picture, and the first pull woke the engine with every
// link a third of its rest length: each link tripled at once and the chain buckled sideways into a zigzag.
// The measure: the sharpest bend (turn angle between two links in a row) along the Focus chain p:W0311 -> c:ZZ031182, at every frame from
// the press to rest, for a pull on the chain's end. Measured through the page path (the real view and renderer, fake sigma, real engine).
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphData } from '../backend/types';
import { WEB, readJson } from '../testing/contracts';
import { createSigmaRenderer } from './sigmaRenderer';
import { createGraphView } from './view';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, type Rig } from './testing/rig';
import type { GraphView, Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

const demo = readJson(join(WEB, 'public', 'data', 'demo', 'graph.json')) as GraphData;
/** The demo world's Focus chain, owner to the focus company. */
const CHAIN = ['p:W0311', 'c:ZZ031176', 'c:ZZ031177', 'c:ZZ031178', 'c:ZZ031179', 'c:ZZ031180', 'c:ZZ031181', 'c:ZZ031182'];
/** No bend of the chain sharper than this, degrees: a W folds its links back on each other (126 to 153 before the fix). */
const BEND_MAX = 90;

let rig: Rig;
let view: GraphView | null = null;
let live: Renderer | null = null;
beforeEach(() => { rig = installRig(); });
afterEach(() => { view?.destroy(); view = null; live = null; rig.restore(); vi.restoreAllMocks(); });

interface Inner { graph: { nodes(): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: { settled: boolean } } | null; queue: unknown[] }
const inner = () => live as unknown as Inner;
const rested = () => inner().sim?.sim.settled === true && inner().queue.length === 0 && rig.frames.length === 0;
const at = (id: string): [number, number] => { const a = inner().graph.getNodeAttributes(id); return [a['x'] as number, -(a['y'] as number)]; };

/** The turn angles along the chain, degrees (0 straight on, 180 folded back). */
function turns(): number[] {
  const p = CHAIN.map(at), out: number[] = [];
  for (let i = 1; i < p.length - 1; i++) {
    const u = [p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]], v = [p[i + 1]![0] - p[i]![0], p[i + 1]![1] - p[i]![1]];
    out.push((Math.atan2(u[0]! * v[1]! - u[1]! * v[0]!, u[0]! * v[0]! + u[1]! * v[1]!) * 180) / Math.PI);
  }
  return out;
}
const sharpest = () => Math.max(...turns().map(Math.abs));

describe('a drag in Focus moves the chain smoothly, as in the full view (SNAKE-1086)', () => {
  it('after the 1k, a pull on the Focus chain\'s end bends no link of the chain past 90 degrees, at any frame from the press to rest', async () => {
    view = createGraphView({ probe: () => true, reducedMotion: () => false, initialSize: '1k', loadRenderer: async () => (el, ev) => (live = createSigmaRenderer(el, ev)) });
    view.mount(makeEl() as unknown as HTMLElement);
    view.setData(demo);
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    view.setSize('focus');
    await new Promise((r) => setTimeout(r, 0));
    rig.pump(20000, rested);
    expect(rested()).toBe(true);
    expect(new Set(inner().graph.nodes())).toEqual(new Set([...CHAIN, 'e:W0518', 'c:ZZ034934', 'p:W3124']));
    expect(sharpest(), 'the chain at rest in Focus, before the press').toBeLessThan(BEND_MAX);

    const sg = FakeSigma.made.at(-1)!, end = CHAIN.at(-1)!, from = at(end);
    const pull = (to: [number, number]) => (sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown }).dragPositionToAttributes({ x: to[0], y: -to[1] }, end);
    let worst = 0;
    sg.emit('nodeDragStart', { node: end });
    for (let i = 1; i <= 60; i++) { pull([from[0] + i, from[1] + i / 2]); rig.step(); worst = Math.max(worst, sharpest()); }
    sg.emit('nodeDragEnd', { node: end });
    let frames = 0;
    while (rig.step()) { worst = Math.max(worst, sharpest()); if (++frames > 20000) throw new Error('did not rest'); }
    expect(worst, `turns at rest after the drag: ${turns().map((t) => t.toFixed(0)).join(', ')}`).toBeLessThan(BEND_MAX);
  });
});
