// FX0f (FX0 review2 SHOULD-1): a fresh page load of #/explore?ask=<"Who controls X?"> answers the question, the same as the Landing hand-over.
// The trap: in a real browser replaceState changes location.hash at once. On a fresh boot Explore's mount effect drops ?ask= from the address,
// then the router's mount effect (app/router.tsx useHashPath) re-reads the hash, so the shell renders Explore again with no ask and
// mode=relate. A company question waits for the graph, which comes later, so the page must hold the question it was handed at mount.
// handover.test.tsx keeps the address the page loaded with (its getter never sees the write), so it could not catch this; here it can.
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/shell';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend, GraphData } from '../../backend/types';
import { S as CHAT } from '../../chat/strings';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { P } from '../shared/strings';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', { 'data-testid': 'graph-panel' }); },
}));
vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));

const HINT = P.landing.askPlaceholderDemo.replace(/^Try:\s*/, ''); // "Who controls Eddy Park Health Ltd?"
const OFF_LIST = 'Who controls Acme Widgets Ltd?';
const WORKED = 'Who controls Brindle Property Ltd?';
const askHash = (q: string) => `#/explore?ask=${encodeURIComponent(q)}`;

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let hash = '';
let listeners: Record<string, Array<() => void>> = {};
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  listeners = {};
  const win = globalThis.window as unknown as Record<string, unknown>;
  // a real browser: replaceState changes location.hash at once (and fires no hashchange); a hash set by a link or the Landing fires one
  Object.defineProperty(win, 'location', { configurable: true, get: () => ({ hash }) });
  Object.assign(win, {
    addEventListener: (t: string, f: () => void) => { (listeners[t] ??= []).push(f); },
    removeEventListener: (t: string, f: () => void) => { listeners[t] = (listeners[t] ?? []).filter((g) => g !== f); },
    history: { replaceState: (_s: unknown, _t: string, url: string) => { hash = url; }, pushState() {} },
  });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = () => {};
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

// The demo graph is a dynamic import (real file I/O, which fake timers do not wait for): load it once here, so a busy machine cannot make a
// test read the page before the graph lands. Each backend then hands out a copy, at once or when released.
let demo: GraphData;
beforeAll(async () => { demo = await createFixtureBackend({ dataset: 'demo' }).graph(); });
function demoBackend(gate: Promise<void> = Promise.resolve()): Backend {
  const backend = createFixtureBackend({ dataset: 'demo' });
  vi.spyOn(backend, 'graph').mockImplementation(() => gate.then(() => structuredClone(demo)));
  return backend;
}
/** The demo world's graph, held back until `release()`: the router's re-read lands while the company question still waits for it. */
function slowGraph(): { backend: Backend; release: () => void } {
  let release = () => {};
  const gate = new Promise<void>((r) => { release = r; });
  return { backend: demoBackend(gate), release };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
}

async function boot(start: string, backend: Backend): Promise<FakeElement> {
  hash = start;
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(App, { backend }), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(50);
  });
  return root;
}

const main = (r: FakeElement) => r.byAttr('data-route', 'explore')[0]!;
const relatePanel = (r: FakeElement) => r.byAttr('id', 'explore-panel-relate')[0]!;
const turns = (r: FakeElement) => r.byAttr('data-chat', 'turn');
const val = (el: FakeElement): string => (el as unknown as { value?: string }).value ?? el.getAttribute('value') ?? '';

const EDDY = 'c:ZZ031182'; // Eddy Park Health Ltd, the company the Landing hint names
const EDDY_HASH = `#/explore?mode=relate&subject=${encodeURIComponent(EDDY)}&store=demo`; // where the page leaves the address once Trace is on that company's report
/** OWNER-963: a handed company question opens Trace on that company's ownership report (it used to fill and run the question form). */
function expectOwnersAnswer(r: FakeElement, company: string): void {
  expect(main(r).getAttribute('data-mode')).toBe('relate');
  const panel = relatePanel(r);
  expect(panel.attrs.has('hidden')).toBe(false);
  expect(panel.byAttr('role', 'radiogroup')).toHaveLength(0);
  const report = panel.byAttr('data-report')[0]!;
  expect(report.getAttribute('data-subject')).toBe(EDDY);
  expect(report.text).toContain(company);
  expect(turns(r).length).toBe(0);
}

describe('a fresh page load of #/explore?ask= (a typed or published link)', () => {
  it('the Landing hint as a link: Trace, the ownership report on Eddy Park Health Ltd; the chat asked nothing', async () => {
    const { backend, release } = slowGraph();
    const r = await boot(askHash(HINT), backend);
    // the router has re-read the rewritten address by now: the shell passes no ask and mode=relate
    expect(hash).toBe('#/explore?mode=relate');
    release();
    await settle();
    expectOwnersAnswer(r, 'Eddy Park Health Ltd');
    expect(hash).toBe(EDDY_HASH);
  });

  it('a company the page does not hold, as a link: With AI, the question and its notice', async () => {
    const { backend, release } = slowGraph();
    const r = await boot(askHash(OFF_LIST), backend);
    release();
    await settle();
    expect(main(r).getAttribute('data-mode')).toBe('ai');
    const t = turns(r);
    expect(t.map((x) => x.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(t[0]!.text).toContain(OFF_LIST);
    expect(t[1]!.text).toBe(CHAT.noAiNotice);
    expect(relatePanel(r).byClass('gu-row').length).toBe(0);
  });

  it('the graph already there (no wait) answers the same way', async () => {
    const r = await boot(askHash(HINT), demoBackend());
    await settle();
    expectOwnersAnswer(r, 'Eddy Park Health Ltd');
  });
});

describe('the Landing hand-over (typed in the Landing box, then the hash changes): still answers', () => {
  it('the hint typed on the Landing: Trace, its ownership report', async () => {
    const { backend, release } = slowGraph();
    const r = await boot('#/', backend);
    expect(r.byAttr('data-route', 'landing').length).toBe(1);
    await act(async () => {
      hash = askHash(HINT);
      for (const f of listeners['hashchange'] ?? []) f();
      await vi.advanceTimersByTimeAsync(50);
    });
    release();
    await settle();
    expectOwnersAnswer(r, 'Eddy Park Health Ltd');
  });
});

// FX0-T5 (recheck3 SHOULD-A): on a phone the sheet opens at half for a handed question and holds a history entry, so the route's address
// write waits; the router's re-read of the address the page wrote at mount (?mode=relate) must not take the mode back to Without AI.
describe('a fresh page load on a phone (the sheet holds its history entry)', () => {
  function phone(width: number, height: number): void {
    const win = globalThis.window as unknown as Record<string, unknown>;
    const media = (q: string) => ({ matches: q.includes('max-width: 40rem'), media: q, addEventListener() {}, removeEventListener() {} });
    (globalThis as unknown as { matchMedia: unknown }).matchMedia = media;
    let state: unknown = null;
    Object.defineProperty(win, 'location', { configurable: true, get: () => ({ hash, href: `https://x.test/${hash}` }) });
    Object.assign(win, {
      matchMedia: media, innerWidth: width, innerHeight: height,
      history: {
        get state() { return state; },
        // the sheet's entry keeps the same address (no hashchange); back() walks it off and fires popstate
        pushState: (s: unknown) => { state = s; },
        replaceState: (s: unknown, _t: string, url: string) => { state = s; hash = url; },
        back: () => { state = null; for (const f of listeners['popstate'] ?? []) f(); },
      },
    });
  }
  for (const [w, hgt] of [[390, 844], [375, 667]] as const) {
    it(`${w}x${hgt}: a worked example as a link opens With AI with the played answer, not Without AI`, async () => {
      phone(w, hgt);
      const { backend, release } = slowGraph();
      const r = await boot(askHash(WORKED), backend);
      release();
      await settle();
      await vi.dynamicImportSettled();
      await settle();
      expect(main(r).getAttribute('data-mode')).toBe('ai');
      expect(r.byAttr('id', 'explore-panel-ai')[0]!.attrs.has('hidden')).toBe(false);
      expect(relatePanel(r).attrs.has('hidden')).toBe(true);
      const t = turns(r);
      expect(t.map((x) => x.getAttribute('data-role'))).toEqual(['user', 'answer']);
      expect(t[0]!.text).toContain(WORKED);
      expect(r.byAttr('data-control', 'sheet-open').length).toBe(1); // the phone layout, not the side column
      // FX0-T3 review SHOULD-2: the address matches the mode shown, so a reload or a shared link opens the same mode
      expect(hash).toBe('#/explore');
    });
    it(`${w}x${hgt}: a company the page does not hold, as a link: With AI with its notice, and the address says With AI`, async () => {
      phone(w, hgt);
      const { backend, release } = slowGraph();
      const r = await boot(askHash(OFF_LIST), backend);
      release();
      await settle();
      expect(main(r).getAttribute('data-mode')).toBe('ai');
      expect(turns(r).map((x) => x.getAttribute('data-role'))).toEqual(['user', 'notice']);
      expect(hash).toBe('#/explore');
    });
  }
  it('390x844: the hint as a link still opens Trace on its ownership report', async () => {
    phone(390, 844);
    const { backend, release } = slowGraph();
    const r = await boot(askHash(HINT), backend);
    release();
    await settle();
    expectOwnersAnswer(r, 'Eddy Park Health Ltd');
    expect(hash).toBe(EDDY_HASH);
  });
});

describe('Explore itself: the question it was handed at mount is the one it routes', () => {
  it('rendered again with no ask and mode "relate" before the graph arrives, it still answers the hint and the off-list notice', async () => {
    const { Explore } = await import('./Explore');
    for (const [q, check] of [
      [HINT, (r: FakeElement) => expectOwnersAnswer(r, 'Eddy Park Health Ltd')],
      [OFF_LIST, (r: FakeElement) => { expect(main(r).getAttribute('data-mode')).toBe('ai'); expect(turns(r).map((x) => x.getAttribute('data-role'))).toEqual(['user', 'notice']); }],
    ] as const) {
      const { backend, release } = slowGraph();
      hash = askHash(q);
      root = new FakeElement('div', null);
      const tree = (props: { ask?: string; mode?: string | null }) => h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props }));
      await act(async () => { render(tree({ ask: q }), root as unknown as Element); await vi.advanceTimersByTimeAsync(20); });
      await act(async () => { render(tree({ mode: 'relate' }), root as unknown as Element); await vi.advanceTimersByTimeAsync(20); });
      release();
      await settle();
      check(root);
      await act(async () => { render(null, root as unknown as Element); });
      root = null;
    }
  });
});

// FX0-T3 review SHOULD-3 (M2, M19): the echo skip swallows only the one ?mode= value the page wrote itself. A router-passed value that
// differs from the page's own last write (a link, back or forward) still switches the mode.
describe('Explore itself: the router\'s ?mode= value still switches unless it is the page\'s own write', () => {
  async function routed(q: string): Promise<(props: { mode?: string | null }) => Promise<void>> {
    const { Explore } = await import('./Explore');
    const backend = demoBackend();
    hash = askHash(q);
    root = new FakeElement('div', null);
    const tree = (props: { ask?: string; mode?: string | null }) => h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props }));
    await act(async () => { render(tree({ ask: q }), root as unknown as Element); });
    await settle();
    return async (props) => { await act(async () => { render(tree(props), root as unknown as Element); await vi.advanceTimersByTimeAsync(20); }); };
  }
  it('a worked example (the page wrote plain #/explore): the echo keeps With AI, then ?mode=relate opens Without AI', async () => {
    const rerender = await routed(WORKED);
    expect(hash).toBe('#/explore');
    expect(main(root!).getAttribute('data-mode')).toBe('ai');
    await rerender({ mode: null }); // the router reads back the page's own write
    expect(main(root!).getAttribute('data-mode')).toBe('ai');
    await rerender({ mode: 'relate' }); // a different value: a link or a history step
    expect(main(root!).getAttribute('data-mode')).toBe('relate');
  });
  it('the hint (the page wrote ?mode=relate and the company): the echo keeps Trace, then plain #/explore opens With AI', async () => {
    const rerender = await routed(HINT);
    expect(hash).toBe(EDDY_HASH);
    expect(main(root!).getAttribute('data-mode')).toBe('relate');
    await rerender({ mode: 'relate' });
    expect(main(root!).getAttribute('data-mode')).toBe('relate');
    await rerender({ mode: null });
    expect(main(root!).getAttribute('data-mode')).toBe('ai');
  });
});
