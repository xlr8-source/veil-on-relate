// Test helper (never imported by the app): drives the real SigmaRenderer by hand. Pair it with
//   vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
//   vi.mock('sigma/rendering', async () => (await import('./testing/fakeSigma')).fakeRendering());
//   vi.mock('./theme', ...)  (see mockTheme)
// in the test file. Frames, the clock, ResizeObserver and the media queries are stubbed here.
import { vi } from 'vitest';
import type { EdgeChip, NodeChip } from '../../contracts/ui';
import type { GraphData } from '../../backend/types';
import { defaultFocus, selectView, clusterOrder, type SizeStep } from '../sizes';
import { nodeKinds } from '../kinds';
import { indexGraph } from '../logic';
import type { RenderModel } from '../types';
import { FakeSigma, box, type FakeBox } from './fakeSigma';

export interface Rig {
  frames: ((t: number) => void)[];
  clock: number;
  /** Run one animation frame at the virtual clock (17 ms later); false when no frame was asked for. */
  step(): boolean;
  pump(max: number, until?: () => boolean): number;
  resizeObservers: { cb: () => void; observing: unknown[]; disconnected: boolean }[];
  /** The last sigma made. */
  sigma(): FakeSigma;
  restore(): void;
}

export interface FakeEl {
  ownerDocument: unknown;
  offsetWidth: number;
  offsetHeight: number;
  getBoundingClientRect(): FakeBox;
  parentElement: { querySelector(sel: string): { getBoundingClientRect(): FakeBox } | null } | null;
  rect: FakeBox;
  controls: FakeBox | null;
  /** Other elements of the panel the renderer may measure, by selector (the phone's tool column: `.gc-group`, `.gc-list`). */
  others: Record<string, FakeBox>;
  /** The selectors of `others` whose element carries `data-empty` (the run line's chip before its line arrives): `sel:not([data-empty])` does not find them. */
  empty: Set<string>;
}

const NOT_EMPTY = ':not([data-empty])';

export function makeEl(width = 800, height = 600, controls: FakeBox | null = null, fonts: { measured: string[] } | null = null): FakeEl {
  const doc = {
    documentElement: {},
    createElement: () => ({ getContext: () => (fonts ? { set font(f: string) { fonts.measured.push(f); }, measureText: (t: string) => ({ width: t.length * 7 }) } : null) }),
  };
  const el: FakeEl = {
    ownerDocument: doc, offsetWidth: width, offsetHeight: height, rect: box(0, 0, width, height), controls, others: {}, empty: new Set(),
    getBoundingClientRect() { return el.rect; },
    parentElement: {
      querySelector: (sel: string) => {
        if (sel === '.graph-controls') return el.controls ? { getBoundingClientRect: () => el.controls! } : null;
        const live = sel.endsWith(NOT_EMPTY);
        const base = live ? sel.slice(0, -NOT_EMPTY.length) : sel;
        const o = live && el.empty.has(base) ? undefined : el.others[base];
        return o ? { getBoundingClientRect: () => o } : null;
      },
    },
  };
  return el;
}

export function installRig(): Rig {
  FakeSigma.made.length = 0;
  FakeSigma.followCamera = false;
  const rig: Rig = {
    frames: [],
    clock: performance.now() + 5000,
    resizeObservers: [],
    step() {
      const cb = rig.frames.shift();
      if (!cb) return false;
      rig.clock += 17;
      cb(rig.clock);
      return true;
    },
    pump(max, until = () => false) {
      let n = 0;
      while (n < max && !until() && rig.step()) n++;
      return n;
    },
    sigma: () => FakeSigma.made[FakeSigma.made.length - 1]!,
    restore() { vi.unstubAllGlobals(); },
  };
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => { rig.frames.push(cb); return rig.frames.length; });
  vi.stubGlobal('cancelAnimationFrame', () => { rig.frames = []; });
  vi.stubGlobal('matchMedia', () => ({ addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('MutationObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('ResizeObserver', class {
    rec: Rig['resizeObservers'][number];
    constructor(cb: () => void) { this.rec = { cb, observing: [], disconnected: false }; rig.resizeObservers.push(this.rec); }
    observe(t: unknown) { this.rec.observing.push(t); }
    disconnect() { this.rec.disconnected = true; }
  });
  return rig;
}

/** A model of a whole graph in one size step, the way view.ts builds it (no sync names, so no added nodes). */
export function modelFor(g: GraphData, step: SizeStep, opts: { animate?: boolean; extraIds?: string[]; quiet?: boolean; focus?: string | null } = {}): RenderModel {
  const ix = indexGraph(g);
  const focus = opts.focus ?? defaultFocus(ix, g);
  const order = clusterOrder(ix, g, focus);
  const view = selectView(g, ix, step, focus, order, opts.extraIds ?? []);
  const degrees = new Map(view.ids.map((id) => [id, ix.incident.get(id)?.length ?? 0] as const));
  return { nodes: view.nodes, edges: view.edges, layout: g.layout, layoutScale: 1, step, focus, animate: opts.animate ?? true, degrees, kinds: nodeKinds(g), ...(opts.quiet ? { quiet: true } : {}) };
}

/** Two chips and one edge: the smallest picture with a link. */
export function pair(): { nodes: NodeChip[]; edges: EdgeChip[] } {
  const nodes: NodeChip[] = [
    { id: 'c:A', label: 'Company', text: 'Alpha Ltd', sub: 'ZZ1', badge: null },
    { id: 'p:B', label: 'Person', text: 'Bea C.', sub: null, badge: null },
  ];
  return { nodes, edges: [{ id: 'r:1', type: 'CONTROLS', src: 'p:B', dst: 'c:A', lo: 5001, hi: 7499, text: 'more than 50 percent' }] };
}
