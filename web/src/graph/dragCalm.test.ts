// D-71: any gesture during the opening settle cancels the refit at rest.
// Measured through the real renderer (fake sigma that follows the camera, the real engine, one tick a frame) on the page's 1k view of the
// demo world, on the desktop stage of a 1440 x 900 window (960 x 752). Distances are SCREEN px (graph px over the camera ratio, P-33).
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
interface Inner { graph: { neighbors(id: string): string[]; getNodeAttributes(id: string): Record<string, unknown> }; sim: { sim: LiveSim } | null; queue: unknown[] }
const inner = (r: Renderer) => r as unknown as Inner;
const atRest = (r: Renderer) => inner(r).sim?.sim.settled === true && inner(r).queue.length === 0;

/** The page path: the first view at rest, then the 1k step. */
function k1Models(): { first: RenderModel; k1: RenderModel } {
  const ix = indexGraph(demo);
  const sync = firstViewSync(ix, demo);
  const named = new Set<string>(sync ? [...sync.highlight.nodes, ...sync.glow, ...(sync.focus ? [sync.focus] : [])] : []);
  for (const id of sync?.highlight.edges ?? []) { const e = ix.edges.get(id); if (e) { named.add(e.src); named.add(e.dst); } }
  return { first: modelFor(demo, 'focus', { extraIds: [...named], focus: defaultFocus(ix, demo) }), k1: modelFor(demo, '1k') };
}

// D-71 (GESTURE-CANCELS-REFIT, Orbit 28 Nov): the opening picture is framed once more when it comes to rest. Any gesture of the reader during
// that settle (a pan, a wheel zoom, a zoom button, a node drag) cancels that refit: from the gesture to rest the camera does not move.
describe('a gesture during the opening settle cancels the refit at rest (D-71)', () => {
  let rig: Rig;
  beforeAll(() => { rig = installRig(); FakeSigma.followCamera = true; });
  afterAll(() => rig.restore());
  type Gesture = (r: Renderer, sg: FakeSigma) => void;
  const gestures: [string, Gesture | null][] = [
    ['no gesture (control: the refit at rest moves the camera)', null],
    ['a pan of the stage', (_r, sg) => {
      sg.emit('downStage', {});
      (sg.getCamera() as { setState(s: object): void }).setState({ x: sg.camState.x + 40 * sg.camState.ratio });
      sg.emitCamera('updated');
      sg.emit('upStage', {});
    }],
    ['a wheel zoom', (_r, sg) => {
      sg.emit('wheelStage', {});
      (sg.getCamera() as { setState(s: object): void }).setState({ ratio: sg.camState.ratio * 0.8 });
      sg.emitCamera('updated');
    }],
    ['a zoom button', (r) => r.zoomBy(1.25)],
    ['a node drag', (r, sg) => {
      const { dragPositionToAttributes } = sg.options['settings'] as { dragPositionToAttributes(p: { x: number; y: number }, n: string): unknown };
      const id = inner(r).sim!.sim.nodes[0]!.id;
      const a = inner(r).graph.getNodeAttributes(id);
      sg.emit('nodeDragStart', { node: id });
      for (let i = 1; i <= 20; i++) { dragPositionToAttributes({ x: (a['x'] as number) + 3 * i, y: a['y'] as number }, id); rig.step(); }
      sg.emit('nodeDragEnd', { node: id });
    }],
  ];
  it.each(gestures)('%s', (_name, gesture) => {
    const r = createSigmaRenderer(makeEl(960, 752) as unknown as HTMLElement, { reducedMotion: false });
    void r.show(k1Models().k1);
    rig.pump(30); // half a second into the opening settle
    expect(atRest(r)).toBe(false);
    const sg = rig.sigma();
    gesture?.(r, sg);
    const camera = JSON.stringify(sg.camState);
    rig.pump(6000, () => atRest(r) && rig.frames.length === 0);
    expect(atRest(r)).toBe(true);
    if (gesture) expect(JSON.stringify(sg.camState)).toBe(camera);
    else expect(JSON.stringify(sg.camState)).not.toBe(camera);
    r.destroy();
  }, 20000);
});
