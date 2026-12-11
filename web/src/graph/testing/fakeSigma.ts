// Test helper (never imported by the app): a stand-in for sigma that records what the renderer asks of it, so the renderer's wiring can be
// tested in node with the real graphology and no WebGL. `vi.mock('sigma', ...)` in a test file imports this through a dynamic import.
//
// Unlike the plain fakes of the older tests it keeps the options the renderer built it with, the camera it was told, and a kill flag,
// and its resize() throws the way sigma's does for a container with no width.

export interface FakeBox { left: number; top: number; right: number; bottom: number; width: number; height: number }
export const box = (left: number, top: number, width: number, height: number): FakeBox => ({ left, top, width, height, right: left + width, bottom: top + height });

/** How far a stale extent throws a framed-graph conversion (the amount does not matter, only that it is not zero). */
const STALE_SKEW = 400;

interface Cam { x: number; y: number; ratio: number }

export class FakeSigma {
  static made: FakeSigma[] = [];
  /** When true the camera state moves the picture (viewport = centre + (graph - camera) / ratio). Off: a fixed offset, as the older tests assume. */
  static followCamera = false;
  handlers = new Map<string, ((e: unknown) => void)[]>();
  cameraHandlers = new Map<string, (() => void)[]>();
  killed = false;
  kills = 0;
  resizes = 0;
  settings: Record<string, unknown> = {};
  internals: Record<string, unknown> = {};
  camState: Cam = { x: 0, y: 0, ratio: 1 };
  /** Real sigma resets its node extent to 1 x 1 when nodes are added and recomputes it only at the next render, so until then every framed-graph
   *  conversion is wrong. Set true to model that gap; render() ends it. */
  extentStale = false;
  renders = 0;
  scheduledRenders = 0;
  synchronousRenders = 0;
  lastCameraTarget: Cam | null = null;
  animations = 0;
  cancellations = 0;
  private cam: Record<string, unknown>;

  constructor(public graph: unknown, public container: HTMLElement & { offsetWidth?: number; offsetHeight?: number }, public options: Record<string, unknown> = {}) {
    const sg = this;
    this.cam = {
      get ratio() { return sg.camState.ratio; },
      on: (name: string, fn: () => void) => { const l = sg.cameraHandlers.get(name) ?? []; l.push(fn); sg.cameraHandlers.set(name, l); },
      animate: (target: Partial<Cam>) => { sg.animations++; sg.lastCameraTarget = { ...sg.camState, ...target }; if (FakeSigma.followCamera) sg.camState = sg.lastCameraTarget; return Promise.resolve(); },
      cancelAnimation: () => { sg.cancellations++; },
      setState: (target: Partial<Cam>) => { sg.lastCameraTarget = { ...sg.camState, ...target }; if (FakeSigma.followCamera) sg.camState = sg.lastCameraTarget; },
      getState: () => sg.camState,
      getBoundedRatio: (r: number) => r,
    };
    FakeSigma.made.push(this);
  }

  on(name: string, fn: (e: unknown) => void) { const l = this.handlers.get(name) ?? []; l.push(fn); this.handlers.set(name, l); }
  emit(name: string, e?: unknown) { for (const fn of this.handlers.get(name) ?? []) fn(e); }
  emitCamera(name = 'updated') { for (const fn of this.cameraHandlers.get(name) ?? []) fn(); }
  getCamera() { return this.cam as never; }
  setSetting(k: string, v: unknown) { this.settings[k] = v; }
  scheduleRender() { this.scheduledRenders++; }
  render() { this.synchronousRenders++; this.renders++; this.extentStale = false; return this; }
  getGraphDimensions() { return this.extentStale ? { width: 1, height: 1 } : this.getDimensions(); }
  refresh() {}
  /** Sigma throws for a container with no width or height (the Explore to Home pageerror). */
  resize() {
    this.resizes++;
    if (this.killed) throw new Error('Sigma: instance was killed');
    if ((this.container.offsetWidth ?? 800) === 0) throw new Error('Sigma: Container has no width.');
    if ((this.container.offsetHeight ?? 600) === 0) throw new Error('Sigma: Container has no height.');
    return this;
  }
  setGraph(g: unknown) { this.graph = g; }
  kill() { this.killed = true; this.kills++; }
  graphToFramedGraph(p: { x: number; y: number }) { return this.extentStale ? { x: p.x + STALE_SKEW, y: p.y + STALE_SKEW } : p; }
  getDimensions() { return { width: this.container.offsetWidth ?? 800, height: this.container.offsetHeight ?? 600 }; }
  graphToViewport(p: { x: number; y: number }, o?: { cameraState?: Cam }) {
    const { width, height } = this.getDimensions();
    if (!FakeSigma.followCamera && !o?.cameraState) return { x: p.x + width / 2, y: p.y + height / 2 };
    const c = o?.cameraState ?? this.camState;
    return { x: width / 2 + (p.x - c.x) / c.ratio, y: height / 2 + (p.y - c.y) / c.ratio };
  }
  viewportToGraph(p: { x: number; y: number }, o?: { cameraState?: Cam }) {
    const { width, height } = this.getDimensions();
    const c = o?.cameraState ?? this.camState;
    return { x: c.x + (p.x - width / 2) * c.ratio, y: c.y + (p.y - height / 2) * c.ratio };
  }
  viewportToFramedGraph(p: { x: number; y: number }, o?: { cameraState?: Cam }) { return this.viewportToGraph(p, o); }
  getNodeDisplayedLabels() { return new Set<string>(); }
  scaleSize(s: number) { return s; }
}

/** The renderer's own module for `vi.mock('sigma/rendering', ...)`: every program the renderer may name, as an empty spec. */
export const fakeRendering = () => ({
  extremityArrow: () => ({}), layerDashed: () => ({ dashed: true }), layerPlain: () => ({ plain: true }), pathCurved: () => ({ curved: true }), pathLine: () => ({ line: true }), sdfCircle: () => ({}),
});
