// R3-FIX3-1203: one active source (the open file's bytes, or the demo) and everything Explore draws or lights is bound to it. A graph, a Health,
// a mode's last highlight and the chat's graph actions from one store never show on, or act on, the other's graph or labels.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { GraphData } from '../../backend/types';
import { fileOf, gz, withName, world, type World } from '../../byod/byod.testutil';
import { backToDemo, byodState, openFile, resetByod } from '../../byod/loaded';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';
import { App } from '../../app/shell';
import { clearList } from '../../savecase/list';

// Each mount of the graph is its own view (as the real GraphPanel makes one per mount); every data prop it is handed is kept.
const shared = vi.hoisted(() => ({ views: [] as any[], data: [] as unknown[], select: null as null | ((id: string) => void), make: null as null | (() => any) }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.data.push(p.data); shared.select = p.onSelect;
    useEffect(() => { const v = shared.make!(); shared.views.push(v); p.onView?.(v); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const { Explore } = await import('./Explore');
// The demo's first recording loads through a real dynamic import (backend/fixture.ts), which fake timers cannot advance. Load it before any test, so a click never waits on it.
await import('../../fixtures/demo-owners.json');

const FILE_GRAPH = { nodes: [{ id: 'c:FILE1', label: 'Company', text: 'File Co', sub: null, badge: null }], edges: [] };
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let w: World;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.views = [];
  shared.data = [];
  shared.make = () => graphDouble();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState() {}, pushState() {} }, location: { hash: '#/explore' }, addEventListener() {}, removeEventListener() {} });
  w = world();
  w.deps.project = async () => FILE_GRAPH as never;
  resetByod();
  caseBridge.reset();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  resetByod();
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function mount(backend = createFixtureBackend(), props: Record<string, unknown> = {}) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props })), root as unknown as Element); await vi.advanceTimersByTimeAsync(700); });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  return root;
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(700); });
const openMine = async () => { await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); }); await settle(); };
const goBack = async () => { await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); }); await settle(); };
/** What the facts box (the "?" button, OWNER-963: the store line is gone) says now: the data's name and its company and control-link figures. */
const facts = (r: FakeElement) => ({ name: r.byAttr('data-facts', 'name')[0]?.text ?? '', fictional: r.byAttr('data-facts', 'fictional').length === 1, companies: r.byAttr('data-facts', 'companies')[0]?.text ?? '', links: r.byAttr('data-facts', 'links')[0]?.text ?? '' });
const lit = (v: ReturnType<typeof graphDouble>) => v.applied().filter((s) => s.highlight.nodes.length > 0 || s.highlight.edges.length > 0);
const tab = (r: FakeElement, id: string) => r.byAttr('id', id)[0]!;

describe('the graph belongs to the store it was read from (Codex P1-1)', () => {
  it('a failed Back to the demo does not leave the file graph drawn under the demo labels', async () => {
    const backend = createFixtureBackend();
    const real = backend.graph.bind(backend);
    let calls = 0;
    vi.spyOn(backend, 'graph').mockImplementation(async () => { calls++; if (calls > 1) throw new Error('offline'); return real(); });
    const r = await mount(backend);
    await openMine();
    expect(shared.data.at(-1)).toEqual({ ...FILE_GRAPH, layout: {} });   // the control: the file is drawn
    await goBack();
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(0);
    expect(facts(r)).toMatchObject({ name: 'relate-demo.rl', fictional: true });
    expect((shared.data.at(-1) as GraphData | null)?.nodes.some((n) => n.id === 'c:FILE1') ?? false).toBe(false);
    expect(shared.views.length).toBeGreaterThan(1);   // a fresh graph view: the canvas that drew the file is gone with it
  });
  it('a Back to the demo whose graph read hangs does not keep the file graph drawn under the demo labels', async () => {
    const backend = createFixtureBackend();
    const real = backend.graph.bind(backend);
    let calls = 0;
    vi.spyOn(backend, 'graph').mockImplementation(async () => { calls++; if (calls > 1) return new Promise(() => {}); return real(); });
    const r = await mount(backend);
    await openMine();
    expect(shared.data.at(-1)).toEqual({ ...FILE_GRAPH, layout: {} });   // the control: the file is drawn
    await goBack();
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(0);
    expect((shared.data.at(-1) as GraphData | null)?.nodes.some((n) => n.id === 'c:FILE1') ?? false).toBe(false);
  });
  it('while the new store has not answered Health, the facts box does not pair its name with the previous store figures', async () => {
    const backend = createFixtureBackend();
    const r = await mount(backend);
    await openMine();
    const file = facts(r);
    expect(file).toMatchObject({ name: 'mine.jsonl.gz', fictional: false });
    expect(file.companies).not.toBe('Not counted yet');
    vi.spyOn(backend, 'health').mockImplementation(() => new Promise(() => {}));
    await goBack();
    expect(facts(r)).toMatchObject({ name: 'relate-demo.rl', fictional: true, companies: 'Not counted yet', links: 'Not counted yet' });   // no Health yet for the demo: no figures, rather than the file's under the demo name
  });
});

describe('a mode keeps no highlight across a swap (sibling of P1-1)', () => {
  it('a demo answer lit in Ask is not put back on the file graph when the visitor switches mode after opening a file', async () => {
    const r = await mount(createFixtureBackend(), { ask: 'Who controls Brindle Mill Foods Ltd?' });
    const show = r.byAttr('data-control', 'show-on-graph')[0]!;
    await act(async () => { show.click(); await vi.advanceTimersByTimeAsync(10); });
    expect(lit(shared.views.at(-1)).length).toBeGreaterThan(0);   // the control: the demo answer is lit
    await openMine();
    const now = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const before = lit(now).length;
    await act(async () => { tab(r, 'explore-tab-relate').click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { tab(r, 'explore-tab-ai').click(); await vi.advanceTimersByTimeAsync(50); });
    expect(lit(now).length).toBe(before);
  });
  it('a demo company lit by the Trace report is not put back on the file graph when the visitor switches mode after opening a file', async () => {
    const r = await mount(createFixtureBackend(), { mode: 'relate', subject: 'c:ZZ000501' });
    expect(lit(shared.views.at(-1)).length).toBeGreaterThan(0);   // the control: the report lit the demo company
    await openMine();
    const now = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const before = lit(now).length;
    await act(async () => { tab(r, 'explore-tab-ai').click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { tab(r, 'explore-tab-relate').click(); await vi.advanceTimersByTimeAsync(50); });
    expect(lit(now).length).toBe(before);
  });
});

describe('the recordings with a file open (Codex P1-2)', () => {
  // OWNER-1034 B fix pass (R3): with a file open the foot chips are the demo's own list (Brindle Property first), as the app's door (dataset 'demo', main.tsx) plays them; the rest of the test is as it was.
  it('a recorded example played with a file open never lights the file graph and offers no Show on graph', async () => {
    const r = await mount(createFixtureBackend({ dataset: 'demo', loadDemo: async () => FILE_GRAPH }));
    await openMine();
    const view = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const before = view.calls.length;
    const litBefore = lit(view).length;
    const chip = r.byAttr('data-chat', 'chip')[0];
    expect(chip).toBeTruthy();   // the recordings stay available (BYOD.aiNote)
    await act(async () => { chip!.click(); await vi.advanceTimersByTimeAsync(700); });
    await settle();
    expect(r.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.byAttr('data-control', 'show-on-graph')).toHaveLength(0);
    expect(lit(view).length).toBe(litBefore);
    expect(view.calls.slice(before).filter((c) => c.op === 'zoomTo')).toEqual([]);
  });
});

// R3-FIX5-1203 (Codex P1): a case keeps the store it was opened for while it waits in the bridge, and only a page part of that store takes it. A file case queued
// while the report is not mounted, then left behind on Insights while the file is closed there, must not put the demo's report on its subject when Trace opens again.
// (OWNER-963: the case's form part is gone, so what a case asks of Trace is the report's subject, `t`.)
describe('a queued case belongs to its store across leaving Explore (Codex P1)', () => {
  const unmount = async () => { await act(async () => { (await import('preact')).render(null, root as unknown as Element); }); root = null; };
  const queue = async (d: string) => { await act(async () => { caseBridge.request({ v: 1, d, t: 'c:ZZ000502' }); await vi.advanceTimersByTimeAsync(2); }); };
  /** Back to Explore, in Trace, once the page has settled. */
  const reopen = async () => { const r = await mount(createFixtureBackend(), { mode: 'relate' }); await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); return r; };
  const subject = (r: FakeElement) => r.byAttr('data-report')[0]?.getAttribute('data-subject');

  it('a file case queued under the report, then the file closed on Insights, does not put the demo report on its subject when Trace opens', async () => {
    await mount(createFixtureBackend(), { mode: 'relate' });
    await openMine();
    await unmount();   // to Insights: the report is not mounted to take the case
    await queue(`f${byodState().loaded!.descriptor.pack.raw_sha256.slice(0, 15)}`);
    await goBack();    // Back to the demo, while Explore is not on screen
    const r = await reopen();
    expect(r.byAttr('data-report')).toHaveLength(1);
    expect(subject(r)).not.toBe('c:ZZ000502');   // the default subject, not the file case's
    expect(caseBridge.pendingSubject('demo')).toBeNull();
  });
  it('the control: a demo case queued the same way opens the report on its subject', async () => {
    await mount(createFixtureBackend(), { mode: 'relate' });
    await unmount();
    await queue('demo');
    const r = await reopen();
    expect(subject(r)).toBe('c:ZZ000502');
  });
});

// R3-FIX5-1203 (Codex P2): the report's default subject and its example shortcuts are the demo's ids. With a file open they must not pick the file's records that
// happen to share those ids, and a subject picked on the demo is not carried onto the file.
describe('the report picks no file record by a demo id (Codex P2)', () => {
  const SHARED_IDS = { nodes: [
    { id: 'c:ZZ035002', label: 'Company', text: 'Unrelated File Co', sub: null, badge: null },
    { id: 'c:ZZ000501', label: 'Company', text: 'Other File Co', sub: null, badge: null },
  ], edges: [] };
  const report = (r: FakeElement) => r.byAttr('data-report', '')[0];
  const heading = (r: FakeElement) => report(r)?.byClass('report-heading')[0]?.text ?? '';

  it('with a file open and no subject, the report neither selects the file company at the demo default id nor offers the example shortcuts', async () => {
    w.deps.project = async () => SHARED_IDS as never;
    const r = await mount(createFixtureBackend(), { mode: 'relate' });
    await openMine();
    expect(report(r)).toBeTruthy();
    expect(report(r)!.getAttribute('data-subject')).toBe('');
    expect(heading(r)).not.toContain('Unrelated File Co');
    expect(r.byAttr('data-report-example', 'company')).toHaveLength(0);
  });
  it('a subject picked on the demo is not reused on a file that holds a record with the same id', async () => {
    w.deps.project = async () => SHARED_IDS as never;
    const r = await mount(createFixtureBackend(), { mode: 'relate', subject: 'c:ZZ000501' });
    expect(report(r)!.getAttribute('data-subject')).toBe('c:ZZ000501');   // the control: the demo company is the subject
    await openMine();
    expect(report(r)!.getAttribute('data-subject')).toBe('');
    expect(heading(r)).not.toContain('Other File Co');
  });
  it('a subject picked on the demo stays in the address named for the demo when a file opens, so browser Back does not hand it to the file (R3-FIX6-1203 F1, R3-FIX7-1203)', async () => {
    w.deps.project = async () => SHARED_IDS as never;
    // what pickSubject writes into the entry on the demo, and the same subject from a link with no store (it names the demo)
    for (const picked of ['#/explore?mode=relate&subject=c%3AZZ000501&store=demo', '#/explore?mode=relate&subject=c%3AZZ000501']) {
      resetByod();
      let addr = picked;
      (window.history as unknown as { replaceState(s: unknown, t: string, url: string): void }).replaceState = (_s, _t, url) => { addr = url; };
      const q = () => new URLSearchParams(addr.split('?')[1]);
      const first = await mount(createFixtureBackend(), { mode: 'relate', subject: q().get('subject'), subjectStore: q().get('store') });
      expect(report(first)!.getAttribute('data-subject')).toBe('c:ZZ000501');   // the control: on the demo the address subject opens
      await openMine();
      expect(addr).toBe(picked);   // the store swap writes nothing: the entry already says whose subject it is
      await act(async () => { (await import('preact')).render(null, root as unknown as Element); }); root = null;   // header link to Insights
      // browser Back: the router re-reads the entry and hands Explore what is in it
      const r = await mount(createFixtureBackend(), { mode: 'relate', subject: q().get('subject'), subjectStore: q().get('store') });
      expect(report(r)!.getAttribute('data-subject')).toBe('');
      expect(heading(r)).not.toContain('Other File Co');
      await act(async () => { (await import('preact')).render(null, root as unknown as Element); }); root = null;
    }
  });
});

function installHistory() {
  const entries: { hash: string; state: unknown }[] = [{ hash: '#/explore?mode=relate', state: null }];
  let current = 0;
  let backTarget: string | null = null;
  const target = new EventTarget();
  const hashChanged = () => target.dispatchEvent(new Event('hashchange'));
  Object.assign(window, {
    location: {
      get hash() { return entries[current]!.hash; },
      set hash(next: string) {
        next = next.startsWith('#') ? next : `#${next}`;
        if (next === entries[current]!.hash) return;
        entries.splice(++current, Infinity, { hash: next, state: null });
        hashChanged();
      },
    },
    history: {
      get state() { return entries[current]!.state; },
      replaceState(state: unknown, _title: string, url?: string) {
        entries[current] = { hash: url ?? entries[current]!.hash, state };
      },
      pushState(state: unknown, _title: string, url?: string) {
        const hash = url ?? entries[current]!.hash;
        entries.splice(++current, Infinity, { hash, state });
      },
      back() {
        if (current === 0) return;
        const previous = entries[current]!;
        const entry = entries[--current]!;
        backTarget = entry.hash;
        const event = new Event('popstate');
        Object.defineProperty(event, 'state', { value: entry.state });
        target.dispatchEvent(event);
        if (previous.hash !== entry.hash) hashChanged();
      },
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  });
  (document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  return () => backTarget;
}

async function mountRealRouter() {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(App, { backend: createFixtureBackend() }), root as unknown as Element); });
  await settle();
  return root;
}
// R3-FIX7-1203 (Codex P2): a subject in an older history entry names the store it was picked on, and Explore reads it only on that store, both when
// browser Back changes the entry under a mounted page and when the page mounts from it. Real App router, hash history double, synthetic upload.
const reportFrom = (r: FakeElement) => r.byAttr('data-report', '')[0];
const step = async (fn: () => void) => { await act(async () => { fn(); await vi.advanceTimersByTimeAsync(50); }); await settle(); };
const sharedId = 'c:ZZ000501';
const fileName = 'Other File Co';
const setSharedProjection = () => { w.deps.project = async () => ({ nodes: [{ id: sharedId, label: 'Company', text: fileName, sub: null, badge: null }], edges: [] }) as never; };

describe('a subject in browser history is bound to its store (R3-FIX7-1203)', () => {

  it('demo to file, page mounted: Back to the demo subject entry after a saved case and a file open does not open the file record with that id', async () => {
    const rows = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => rows.get(k) ?? null, setItem: (k: string, v: string) => rows.set(k, v), removeItem: (k: string) => rows.delete(k) });
    try {
      const backTarget = installHistory();
      clearList();
      setSharedProjection();
      const r = await mountRealRouter();
      await step(() => shared.select!(sharedId));
      const picked = window.location.hash;
      expect(picked).toContain('subject=c%3AZZ000501');
      expect(reportFrom(r)?.byClass('report-heading')[0]?.text).toContain('Brindle Mill Foods Ltd');
      await step(() => r.byAttr('data-control', 'save-case')[0]!.click());
      await step(() => r.byAttr('data-control', 'case-name')[0]!.key('Enter'));
      await step(() => r.byAttr('data-control', 'saved-cases')[0]!.click());
      await step(() => r.byClass('explore-saved-open')[0]!.click());
      expect(window.location.hash).toContain('case=');
      await openMine();
      expect(window.location.hash).not.toContain('subject=');   // the entry holds the demo's case, which its own store binding turns away on the file
      expect(reportFrom(r)?.getAttribute('data-subject')).toBe('');
      await step(() => window.history.back());
      expect(backTarget()).toBe(picked);
      expect(reportFrom(r)?.byClass('report-heading')[0]?.text).not.toContain(fileName);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('file to demo, page unmounted: Back to the file subject entry after Back to the demo on Insights does not open the demo record with that id', async () => {
    const backTarget = installHistory();
    setSharedProjection();
    const r = await mountRealRouter();
    await openMine();
    await step(() => shared.select!(sharedId));
    const picked = window.location.hash;
    expect(picked).toContain('subject=c%3AZZ000501');
    expect(reportFrom(r)?.byClass('report-heading')[0]?.text).toContain(fileName);
    await step(() => { window.location.hash = r.byAttr('href', '#/insights')[0]!.getAttribute('href')!; });
    expect(r.byAttr('data-route', 'insights')).toHaveLength(1);   // Insights draws itself on the file (#956); it no longer stands aside with a note
    expect(r.byAttr('data-insights', 'file-open')).toHaveLength(0);
    await step(() => r.byAttr('data-control', 'file-menu')[0]!.click());
    await step(() => r.byAttr('data-control', 'back-to-demo')[0]!.click());
    expect(byodState().loaded).toBeNull();
    await step(() => window.history.back());
    expect(backTarget()).toBe(picked);
    expect(reportFrom(r)?.getAttribute('data-subject')).not.toBe(sharedId);
  });

  it('the control: Back restores the picked file subject when the same file stays open', async () => {
    const backTarget = installHistory();
    setSharedProjection();
    const r = await mountRealRouter();
    await openMine();
    await step(() => shared.select!(sharedId));
    const picked = window.location.hash;
    const loaded = byodState().loaded;
    expect(loaded).toBeTruthy();
    expect(reportFrom(r)?.getAttribute('data-subject')).toBe(sharedId);
    expect(reportFrom(r)?.byClass('report-heading')[0]?.text).toContain(fileName);
    await step(() => { window.location.hash = r.byAttr('href', '#/insights')[0]!.getAttribute('href')!; });
    expect(r.byAttr('data-route', 'insights')).toHaveLength(1);   // Insights draws itself on the file (#956); it no longer stands aside with a note
    expect(r.byAttr('data-insights', 'file-open')).toHaveLength(0);
    expect(reportFrom(r)).toBeUndefined();
    await step(() => window.history.back());
    expect(backTarget()).toBe(picked);
    expect(byodState().loaded).toBe(loaded);
    expect(reportFrom(r)?.getAttribute('data-subject')).toBe(sharedId);
    expect(reportFrom(r)?.byClass('report-heading')[0]?.text).toContain(fileName);
  });
  it('the control: Back restores the picked demo subject when the demo stays open', async () => {
    const backTarget = installHistory();
    setSharedProjection();
    const r = await mountRealRouter();
    await step(() => shared.select!(sharedId));
    const picked = window.location.hash;
    expect(reportFrom(r)?.getAttribute('data-subject')).toBe(sharedId);
    await step(() => { window.location.hash = r.byAttr('href', '#/insights')[0]!.getAttribute('href')!; });
    expect(reportFrom(r)).toBeUndefined();
    await step(() => window.history.back());
    expect(backTarget()).toBe(picked);
    expect(reportFrom(r)?.getAttribute('data-subject')).toBe(sharedId);
    expect(reportFrom(r)?.byClass('report-heading')[0]?.text).toContain('Brindle Mill Foods Ltd');
  });
});
