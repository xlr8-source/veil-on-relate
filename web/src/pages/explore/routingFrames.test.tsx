// FX0-T3 (FX0 review2 Orbit call 2): no painted frame shows the wrong mode's content. A company question handed over from the Landing waits
// for facts (Health, the worked examples, the graph) before askRoute.ts decides where it opens; before FX0-T3 the page showed Without AI
// in that window and then jumped to With AI for a company the page does not hold (about 0.36 s on a desktop, 0.29 s on a phone).
// The recorder: the page renders with no act(), as in a browser. A frame is what the fake DOM holds once a task and its microtasks are done:
// one snapshot after the hash change (the first paint of Explore), then one after every timer the fake clock fires. No frame may carry the
// other mode on main's data-mode, on a visible panel, on a selected tab, or in the phone opener and sheet title; while the route is not
// decided the page is neutral (both panels hidden, aria-busy, no data-mode). With the graph already loaded (warm), a question the facts
// can route at once shows no neutral frame at all.
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/shell';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend, GraphData } from '../../backend/types';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { L } from '../shared/layoutStrings';
import { P } from '../shared/strings';
import type { ExploreMode } from './modes';

// Each case steps every timer of a 2.5 s run and copies the 5k demo graph: a few hundred ms alone, but seconds when the whole suite runs on
// a busy machine (the first gate run timed out at the 5 s default). The time limit is not what the tests measure.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', { 'data-testid': 'graph-panel' }); },
}));
vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));

const HINT = P.landing.askPlaceholderDemo.replace(/^Try:\s*/, ''); // "Who controls Eddy Park Health Ltd?" (a company the page holds)
const OFF_LIST = 'Who controls Acme Widgets Ltd?'; // a company question about a company the page does not hold
const WORKED = 'Who controls Brindle Property Ltd?';
const PLAIN = 'Which companies share a director?'; // not a company question at all
const askHash = (q: string) => `#/explore?ask=${encodeURIComponent(q)}`;
const GRAPH_MS = 400; // a slow graph: it lands this long after the hand-over

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let hash = '';
let listeners: Record<string, Array<() => void>> = {};
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  listeners = {};
  const win = globalThis.window as unknown as Record<string, unknown>;
  let state: unknown = null;
  Object.defineProperty(win, 'location', { configurable: true, get: () => ({ hash, href: `https://x.test/${hash}` }) });
  Object.assign(win, {
    addEventListener: (t: string, f: () => void) => { (listeners[t] ??= []).push(f); },
    removeEventListener: (t: string, f: () => void) => { listeners[t] = (listeners[t] ?? []).filter((g) => g !== f); },
    innerHeight: 844,
    history: {
      get state() { return state; },
      pushState: (s: unknown) => { state = s; },
      replaceState: (s: unknown, _t: string, url: string) => { state = s; hash = url; },
      back: () => { state = null; for (const f of listeners['popstate'] ?? []) f(); },
    },
  });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = () => {};
});
afterEach(async () => {
  if (root) render(null, root as unknown as Element);
  root = null;
  await vi.advanceTimersByTimeAsync(200);
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

function asPhone(): void {
  const media = (q: string) => ({ matches: q.includes('max-width: 40rem'), media: q, addEventListener() {}, removeEventListener() {} });
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = media;
  (globalThis.window as unknown as Record<string, unknown>)['matchMedia'] = media;
}

let demo: GraphData;
beforeAll(async () => { demo = await createFixtureBackend({ dataset: 'demo' }).graph(); });
/** The demo world. Warm: every graph() answers at once. Slow: the Landing's call and Explore's both wait until GRAPH_MS after `go`.
 *  Fail: the same wait, then every graph() fails (FX0-T3 review MUST-1: the 5k-world chunk did not load). */
type GraphKind = boolean | 'fail';
function demoBackend(warm: GraphKind): { backend: Backend; go: () => void } {
  const backend = createFixtureBackend({ dataset: 'demo' });
  let go = () => {};
  const gate = warm === true ? Promise.resolve() : new Promise<void>((r) => { go = () => { setTimeout(r, GRAPH_MS); }; });
  vi.spyOn(backend, 'graph').mockImplementation(() => gate.then(() => {
    if (warm === 'fail') throw new Error('the graph chunk did not load');
    return structuredClone(demo);
  }));
  return { backend, go };
}

const microtasks = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };

interface Frame {
  at: number;
  mode: string | null;
  routing: boolean;
  busy: string | null;
  ai: boolean;
  relate: boolean;
  selected: string[];
  opener: string | null;
  sheetTitle: string | null;
  toggle: string | null;
  switched: boolean;
}

function snap(r: FakeElement, t0: number): Frame | null {
  const main = r.byAttr('data-route', 'explore')[0];
  if (!main) return null; // still the Landing
  const panel = (id: string) => main.byAttr('id', id)[0]!;
  return {
    at: Date.now() - t0,
    mode: main.getAttribute('data-mode'),
    routing: main.attrs.has('data-routing'),
    busy: main.getAttribute('aria-busy'),
    ai: !panel('explore-panel-ai').attrs.has('hidden'),
    relate: !panel('explore-panel-relate').attrs.has('hidden'),
    selected: main.byAttr('role', 'tab').filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.getAttribute('data-mode')!),
    opener: main.byAttr('data-control', 'sheet-open')[0]?.getAttribute('aria-label') ?? null,
    sheetTitle: main.byClass('sheet-title')[0]?.text ?? null,
    toggle: main.byAttr('data-control', 'chat-toggle')[0]?.getAttribute('aria-label') ?? null,
    switched: main.attrs.has('data-switched'),
  };
}

/** A step the user takes once, `at` ms after the hand-over, in its own task (a tab click or key while the route is not decided). */
type Step = { at: number; run: (main: FakeElement) => void };

/** Boot on the Landing, let it settle, then hand the question over as the Landing does (the hash changes) and record every frame. */
async function record(q: string, warm: GraphKind, step?: Step): Promise<Frame[]> {
  const { backend, go } = demoBackend(warm);
  hash = '#/';
  root = new FakeElement('div', null);
  render(h(App, { backend }), root as unknown as Element);
  await vi.advanceTimersByTimeAsync(300);
  expect(root.byAttr('data-route', 'landing').length).toBe(1);
  const t0 = Date.now();
  go();
  hash = askHash(q);
  for (const f of listeners['hashchange'] ?? []) f();
  await microtasks();
  const frames: Frame[] = [];
  const push = () => { const f = snap(root!, t0); if (f) frames.push(f); };
  if (step) setTimeout(() => step.run(root!.byAttr('data-route', 'explore')[0]!), step.at); // its own task, as a click is
  push();
  while (Date.now() - t0 < 2500) {
    if (vi.getTimerCount() === 0) break;
    await vi.advanceTimersToNextTimerAsync();
    push();
  }
  return frames;
}

const words = {
  ai: { opener: L.sheet.openerLabel.ai, title: L.sheet.title.ai, toggle: [L.explore.chatHide, L.explore.chatShow] as string[] },
  relate: { opener: L.sheet.openerLabel.relate, title: L.sheet.title.relate, toggle: [L.explore.relateHide, L.explore.relateShow] as string[] },
};

function expectNoWrongFrame(frames: Frame[], want: ExploreMode, phone: boolean): void {
  expect(frames.length).toBeGreaterThan(0);
  const other: ExploreMode = want === 'ai' ? 'relate' : 'ai';
  const wrong = frames.filter((f) =>
    f.mode === other || f[other] || f.selected.includes(other)
    || (phone && (f.opener === words[other].opener || f.sheetTitle === words[other].title))
    || (!phone && f.toggle !== null && words[other].toggle.includes(f.toggle)));
  expect(wrong.map((f) => `+${f.at}ms ${JSON.stringify(f)}`)).toEqual([]);
  // the neutral frames: no mode, no panel, no tab, busy
  for (const f of frames.filter((x) => x.mode === null)) {
    expect(f).toMatchObject({ routing: true, busy: 'true', ai: false, relate: false, selected: [] });
    if (phone) expect(f).toMatchObject({ opener: L.sheet.openerLabelWait, sheetTitle: L.sheet.titleWait });
    else expect(f.toggle).toBe(L.explore.panelHide);
  }
  // a frame with a mode is not routing, and shows exactly its own panel
  for (const f of frames.filter((x) => x.mode !== null)) {
    expect(f).toMatchObject({ routing: false, busy: null, mode: want, [want]: true, selected: [want] });
  }
  const last = frames[frames.length - 1]!;
  expect(last.mode).toBe(want);
  // the route's first mode is not a switch (review SHOULD-3, M13): no switch animation, nothing carried over
  expect(frames.filter((f) => f.switched).map((f) => `+${f.at}ms`)).toEqual([]);
}

const CASES: Array<[string, string, ExploreMode]> = [
  ['a company the page does not hold', OFF_LIST, 'ai'],
  ['the Landing hint', HINT, 'relate'],
  ['a worked example', WORKED, 'ai'],
  ['a question that is not about a company', PLAIN, 'ai'],
];

for (const phone of [false, true]) {
  describe(`${phone ? 'phone 390x844' : 'desktop'}: the hand-over shows no frame of the wrong mode (graph lands ${GRAPH_MS} ms late)`, () => {
    for (const [name, q, want] of CASES) {
      it(`${name}: every frame is ${want === 'ai' ? 'With AI' : 'Without AI'} or neutral`, async () => {
        if (phone) asPhone();
        const frames = await record(q, false);
        expectNoWrongFrame(frames, want, phone);
        if (q === OFF_LIST || q === HINT) {
          // the route needs the graph: neutral until it lands (the recorder does see those frames), then the right mode
          expect(frames[0]!.mode).toBeNull();
          expect(frames.filter((f) => f.mode === null).every((f) => f.at < GRAPH_MS)).toBe(true);
          expect(frames.some((f) => f.at >= GRAPH_MS && f.mode === want)).toBe(true);
        } else {
          expect(frames.every((f) => f.mode === want)).toBe(true); // routed with no graph: never a neutral frame
        }
      });
    }
  });
  describe(`${phone ? 'phone 390x844' : 'desktop'}: with the graph already loaded, a routable question shows no neutral frame`, () => {
    for (const [name, q, want] of CASES) {
      it(`${name}: the first frame of Explore is already ${want === 'ai' ? 'With AI' : 'Without AI'}`, async () => {
        if (phone) asPhone();
        const frames = await record(q, true);
        expectNoWrongFrame(frames, want, phone);
        expect(frames[0]!.mode).toBe(want);
      });
    }
  });
}

// Item 3 (the graph warm-up): when a handed-over company question waits for the graph (its Health and worked examples are in, and they
// do not route it), Explore asks for the graph before the first paint, in a layout effect. A graph the Landing already loaded (the fixture
// keeps its one load, backend/fixture.ts) then lands within microtasks and the route is decided before anything is painted. Any other visit
// asks after the first paint, as before, so its first frame is not held back by the graph's first draw (the probe: asked before paint, a
// plain question's Explore showed at +361 ms instead of +93 ms, a worked example's at +313 ms instead of +89 ms).
describe('when Explore asks for the graph', () => {
  async function mountExplore(ask?: string) {
    const { Explore } = await import('./Explore');
    const { BackendContext } = await import('../../app/context');
    const { backend } = demoBackend(true);
    root = new FakeElement('div', null);
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...(ask ? { ask } : {}) })), root as unknown as Element);
    await microtasks(); // the same task: what is done here is done before the first paint
    return backend;
  }
  it('a company question the facts send to the graph (the hint): before the first paint, and routed by then', async () => {
    const backend = await mountExplore(HINT);
    expect(backend.graph).toHaveBeenCalledTimes(1);
    expect(root!.byAttr('data-route', 'explore')[0]!.getAttribute('data-mode')).toBe('relate');
  });
  for (const [name, q] of [['a plain visit', undefined], ['a question that is not about a company', PLAIN], ['a worked example', WORKED]] as const) {
    it(`${name}: after the first paint, not before`, async () => {
      const backend = await mountExplore(q);
      expect(backend.graph).toHaveBeenCalledTimes(0);
      await vi.advanceTimersByTimeAsync(200);
      expect(backend.graph).toHaveBeenCalledTimes(1);
    });
  }
});

// FX0-T3 review MUST-1: a graph that never arrives must end the routing. A failed load is a known fact, like a failed Health or worked-examples
// call: the question opens where the rule's default says (With AI). The page leaves the neutral state, shows one panel, is no longer busy,
// and its tabs work. Before the fix the page stayed neutral and busy for good and a tab click did nothing.
for (const phone of [false, true]) {
  describe(`${phone ? 'phone 390x844' : 'desktop'}: the graph fails to load (${GRAPH_MS} ms after the hand-over)`, () => {
    for (const [name, q] of [['the Landing hint', HINT], ['a company the page does not hold', OFF_LIST]] as const) {
      it(`${name}: neutral only until the failure, then With AI; the tabs work`, async () => {
        if (phone) asPhone();
        const frames = await record(q, 'fail');
        expectNoWrongFrame(frames, 'ai', phone);
        expect(frames[0]!.mode).toBeNull();
        expect(frames.filter((f) => f.mode === null).every((f) => f.at < GRAPH_MS + 50)).toBe(true);
        const main = root!.byAttr('data-route', 'explore')[0]!;
        main.byAttr('role', 'tab').find((t) => t.getAttribute('data-mode') === 'relate')!.click();
        await microtasks();
        const after = snap(root!, 0)!;
        expect(after).toMatchObject({ mode: 'relate', routing: false, busy: null, ai: false, relate: true, selected: ['relate'] });
      });
    }
  });
}

// FX0-T3 review SHOULD-1: a tab pick while the route is not decided wins. It ends the routing at once (that tab's panel shows, the page is no
// longer busy) and the route, when it lands later, does not override it. Focus and the selected tab agree.
describe('a tab pick during routing wins (graph lands late)', () => {
  let focused: FakeElement | null = null;
  beforeEach(() => {
    focused = null;
    (FakeElement.prototype as unknown as { focus(): void }).focus = function focus(this: FakeElement) { focused = this; };
  });
  const tab = (main: FakeElement, m: ExploreMode) => main.byAttr('role', 'tab').find((t) => t.getAttribute('data-mode') === m)!;

  for (const phone of [false, true]) {
    it(`${phone ? 'phone' : 'desktop'}: With AI clicked while the hint (a Without AI route) waits: With AI from the click on, and it stays`, async () => {
      if (phone) asPhone();
      const frames = await record(HINT, false, { at: 100, run: (main) => tab(main, 'ai').click() });
      const after = frames.filter((f) => f.at >= 100);
      expect(frames.filter((f) => f.at < 100).every((f) => f.mode === null)).toBe(true);
      expect(after[0]!.at).toBe(100); // the frame of the click itself, well before the graph lands
      expect(after.length).toBeGreaterThan(1);
      for (const f of after) expect(f).toMatchObject({ mode: 'ai', routing: false, busy: null, ai: true, relate: false, selected: ['ai'] });
      expect(after.some((f) => f.at >= GRAPH_MS)).toBe(true); // the route landed, and did not take the page to Without AI
    });
  }

  it('desktop: ArrowRight on the first tab while an off-list question (a With AI route) waits picks Without AI; focus is on the selected tab', async () => {
    const frames = await record(OFF_LIST, false, { at: 100, run: (main) => tab(main, 'ai').key('ArrowRight') });
    const after = frames.filter((f) => f.at >= 100);
    expect(after[0]!.at).toBe(100);
    for (const f of after) expect(f).toMatchObject({ mode: 'relate', routing: false, busy: null, ai: false, relate: true, selected: ['relate'] });
    expect(after.some((f) => f.at >= GRAPH_MS)).toBe(true);
    const main = root!.byAttr('data-route', 'explore')[0]!;
    expect(focused).toBe(tab(main, 'relate'));
    expect(tab(main, 'relate').getAttribute('tabindex')).toBe('0');
    expect(tab(main, 'ai').getAttribute('tabindex')).toBe('-1');
  });
});
