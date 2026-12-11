// Explore to Home threw "Sigma: Container has no width" twice per navigation: a stage that collapses (the page is being left) reports a
// size of 0 to the ResizeObserver, and sigma's resize() throws for that. destroy() is now idempotent and first: observers, timers and the
// frame loop are stopped before sigma is killed, and a resize is skipped for a stage with no size or after destroy.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSigmaRenderer } from './sigmaRenderer';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, modelFor, pair, type FakeEl, type Rig } from './testing/rig';
import type { Renderer } from './types';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

let rig: Rig;
let r: Renderer | null = null;
let el: FakeEl;
beforeEach(() => { rig = installRig(); el = makeEl(); });
afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.useRealTimers(); vi.restoreAllMocks(); });
const open = (): Renderer => (r = createSigmaRenderer(el as unknown as HTMLElement, { reducedMotion: false }));
const sigma = () => FakeSigma.made.at(-1)!;
const shot = () => {
  const { nodes, edges } = pair();
  void r!.show({ nodes, edges, layout: {}, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: true });
};

describe('leaving the page raises no error', () => {
  it('a resize report after destroy does not reach sigma', () => {
    open();
    shot();
    r!.destroy();
    const before = sigma().resizes;
    expect(() => rig.resizeObservers.forEach((o) => o.cb())).not.toThrow();
    expect(sigma().resizes).toBe(before);
  });

  it('the observer is disconnected by destroy, before sigma is killed', () => {
    open();
    const order: string[] = [];
    vi.spyOn(sigma(), 'kill').mockImplementation(() => { order.push(rig.resizeObservers[0]!.disconnected ? 'observer-gone-then-kill' : 'kill-first'); });
    r!.destroy();
    expect(order).toEqual(['observer-gone-then-kill']);
  });

  it('a stage that has collapsed to 0 width is not resized (sigma would throw), and is resized again once it has a size', () => {
    open();
    el.offsetWidth = 0;
    expect(() => rig.resizeObservers.forEach((o) => o.cb())).not.toThrow();
    expect(sigma().resizes).toBe(0);
    el.offsetWidth = 640;
    rig.resizeObservers.forEach((o) => o.cb());
    expect(sigma().resizes).toBe(1);
    el.offsetHeight = 0;
    expect(() => rig.resizeObservers.forEach((o) => o.cb())).not.toThrow();
    expect(sigma().resizes).toBe(1);
  });

  it('a nonzero resize requests a paint without waiting for pointer input (#405)', () => {
    open();
    shot();
    el.offsetWidth = 960;
    rig.resizeObservers.forEach((o) => o.cb());
    const scheduled = sigma().scheduledRenders;
    el.offsetWidth = 1408;
    rig.resizeObservers.forEach((o) => o.cb());
    expect(sigma().scheduledRenders).toBeGreaterThan(scheduled);
  });

  it('sigma is also told to tolerate a container with no size (its own window listener cannot be guarded)', () => {
    open();
    expect((sigma().options['settings'] as Record<string, unknown>)['allowInvalidContainer']).toBe(true);
  });

  it('destroy is idempotent: the second call kills nothing again and clears nothing twice', () => {
    open();
    shot();
    r!.destroy();
    expect(() => r!.destroy()).not.toThrow();
    expect(sigma().kills).toBe(1);
  });

  it('after destroy nothing runs: no frame is pending, a late frame, timer or call does nothing and throws nothing', () => {
    vi.useFakeTimers();
    open();
    void r!.show(modelFor(graph as unknown as GraphData, 'focus'));
    expect(rig.frames.length).toBeGreaterThan(0);
    const late = rig.frames.slice();
    r!.destroy();
    expect(() => late.forEach((cb) => cb(rig.clock + 17))).not.toThrow();
    expect(rig.frames).toHaveLength(0);
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow(); // the label timer is gone
    expect(() => { r!.mark({ nodes: new Map(), edges: new Map(), glowOrder: [], focus: null, unknown: { nodes: [], edges: [] } }, true); r!.fit(); r!.zoomBy(2); r!.zoomTo('c:ZZ000501'); }).not.toThrow();
    expect(r!.screenPos('c:ZZ000501')).toBeNull();
    expect(rig.frames).toHaveLength(0);
  });

  it('a container that is gone at the moment of the report: sigma would throw, the renderer does not call it', () => {
    open();
    // what sigma does with a collapsed container, stated: the fake throws exactly like it
    el.offsetWidth = 0;
    expect(() => sigma().resize()).toThrow(/no width/);
    expect(() => rig.resizeObservers.forEach((o) => o.cb())).not.toThrow();
  });
});
