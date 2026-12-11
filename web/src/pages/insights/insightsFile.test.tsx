// POLISH-953 round 2 (owner #956): a file uploaded on either page is shown on both. R3-FIX-1203 (Codex P1-1, Opus P2-1) had Insights say "a file is open in Explore" and draw nothing,
// because the file's runtime answers tabRuntime('demo') on every page while Insights' Health is the demo's (a stale store, and a Start button that closed and restarted the file's
// runtime). Now Insights reads the file's own runtime (tabRead of loaded.runtime), never the demo's Health, never starts or closes it, and never falls back to the demo's recorded rows.
// The whole app is drawn at /insights with the fake runtimes of byod.testutil; the file's runtime answers the two base counts here with the numbers of a 34-company file.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../../backend/fixture';
import { fileOf, gz, withName, world, type FakeRuntime, type World } from '../../byod/byod.testutil';
import { backToFile, byodState, openFile, resetByod } from '../../byod/loaded';
import { BYOD } from '../../byod/strings';
import { FakeElement, installDom } from '../../genui/testdom';

const { App } = await import('../../app/shell');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let w: World;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  const g = globalThis as { MutationObserver?: unknown; matchMedia?: unknown };
  g.MutationObserver = class { observe() {} disconnect() {} };
  g.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState: () => {}, pushState: () => {} }, location: { hash: '' }, addEventListener: () => {}, removeEventListener: () => {} });
  w = world();
  resetByod();
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  resetByod();
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  const g = globalThis as { MutationObserver?: unknown; matchMedia?: unknown };
  delete g.MutationObserver;
  delete g.matchMedia;
  vi.useRealTimers();
  undo?.();
});

/** What the file's runtime answers: the two base counts of a 34-company, 34-link file, and nothing else (every other read is an empty answer). */
function answers(rt: FakeRuntime, asked: string[]): void {
  (rt as { fixed: unknown }).fixed = async (ref: { id: string }) => {
    asked.push(ref.id);
    const rows = ref.id === 'counts_nodes' ? [{ l: ['Company'], k: 34 }] : ref.id === 'counts_rels' ? [{ t: 'CONTROLS', k: 34 }] : [];
    return { rows, truncated: false, ms: 1, mode: 'ro_built', columns: [], wall_ms: 1, where: 'tab', relate: '1.0.1', dataset: 'demo', text: '', params: {} };
  };
}

async function insightsWithFileOpen(asked: string[] = []): Promise<FakeElement> {
  await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
  answers(w.made[0]!, asked);
  w.log.length = 0;   // what the open itself did (start, close the demo) is not in question: only what the page does from here
  root = new FakeElement('div', null);
  await act(async () => { render(h(App, { backend: createFixtureBackend(), path: '/insights' }), root as unknown as Element); await vi.advanceTimersByTimeAsync(10); });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  return root;
}

describe('Insights with a file open (uploaded on either page)', () => {
  it('draws the dashboard of the file: its numbers in the head, its own runtime asked, and no "open in Explore" note stands in for the page', async () => {
    const asked: string[] = [];
    const r = await insightsWithFileOpen(asked);
    expect(r.byAttr('data-route', 'insights')).toHaveLength(1);
    expect(r.byAttr('data-insights', 'file-open')).toHaveLength(0);
    expect(r.byAttr('data-section', 'kpis')).toHaveLength(1);
    expect(r.byClass('ins-intro')[0]!.text).toContain('Flags across 34 companies and 34 control links.');
    expect(asked).toEqual(expect.arrayContaining(['counts_nodes', 'counts_rels']));   // the two base counts, and then every Insights read, all on the file's runtime
    expect(asked.length).toBeGreaterThan(2);
    expect(r.byAttr('data-door', 'live')).toHaveLength(1);
  });
  it('is never the demo under the file\'s name: no recorded rows, no Start or Retry control, no run on the demo runtime', async () => {
    const r = await insightsWithFileOpen();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(r.byAttr('data-recorded')).toHaveLength(0);
    expect(r.byAttr('data-start')).toHaveLength(0);
    expect(r.byAttr('data-door', 'recorded')).toHaveLength(0);
  });
  it('never starts, closes or restarts the file runtime, so the file Explore shows keeps its store', async () => {
    const r = await insightsWithFileOpen();
    expect(w.log).toEqual([]);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(w.log).toEqual([]);
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(1);
    expect(byodState().loaded?.runtime.state().s).toBe('ready');
  });
  it('names the file in the header action and offers file actions on demand', async () => {
    const r = await insightsWithFileOpen();
    const control = r.byClass('ins-head-act')[0]!.byAttr('data-control', 'file-menu')[0];
    expect(control?.text).toBe('mine.jsonl.gz');
    expect(control?.className).toContain('explore-save-btn');
    expect(r.byAttr('data-control', 'replace-file')).toHaveLength(0);
    await act(async () => { control!.click(); });
    expect(r.byAttr('data-control', 'replace-file')).toHaveLength(1);
    expect(r.byAttr('data-control', 'open-data')).toHaveLength(0);
    expect(r.byAttr('data-byod', 'ai-note')).toHaveLength(0);
    expect(r.byAttr('data-data-label')).toHaveLength(0);
  });
  it('OWNER-985: Back to the demo is a button beside the file button in the header action, drawn without opening anything, in the same style', async () => {
    const r = await insightsWithFileOpen();
    const act_ = r.byClass('ins-head-act')[0]!;
    const file = act_.byAttr('data-control', 'file-menu')[0]!;
    const back = act_.byAttr('data-control', 'back-to-demo');
    expect(back).toHaveLength(1);
    expect(back[0]!.text).toBe(BYOD.back);
    expect(back[0]!.className).toBe(file.className);
    expect(r.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
    expect(r.byAttr('data-control', 'replace-file')).toHaveLength(0);   // the disclosure is still closed
  });
  it('Back to the demo returns the demo: the file is closed, the Upload button is back and the dashboard is drawn on the demo again', async () => {
    const r = await insightsWithFileOpen();
    await act(async () => { r.byAttr('data-control', 'back-to-demo')[0]!.click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(byodState().loaded).toBeNull();
    expect(w.log).toContain('v0.close');
    expect(r.byAttr('data-section', 'kpis')).toHaveLength(1);   // the dashboard of the demo
    expect(r.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(0);
  });
  it('OWNER-985: after Back to the demo the file is kept: Back to the file sits beside Upload and brings the file\'s numbers back, with no picker and no demo number', async () => {
    const asked: string[] = [];
    const r = await insightsWithFileOpen(asked);
    const make = w.deps.runtime;
    w.deps.runtime = (d, b) => { const rt = make(d, b); answers(rt, asked); return rt; };   // the file's rebuilt runtime answers the same 34-company file
    await act(async () => { r.byAttr('data-control', 'back-to-demo')[0]!.click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(byodState()).toMatchObject({ loaded: null, kept: 'mine.jsonl.gz' });
    expect(r.byClass('ins-intro')[0]!.text).not.toContain('34 companies');   // the demo again, nothing of the file
    const group = r.byClass('ins-head-act')[0]!;
    expect(group.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(group.byAttr('data-control', 'back-to-file')).toHaveLength(1);
    expect(group.byAttr('data-control', 'back-to-file')[0]!.text).toBe(BYOD.backToFile('mine.jsonl.gz'));
    expect(r.byAttr('data-data-label')).toHaveLength(0);
    asked.length = 0;
    await act(async () => { await backToFile(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(byodState()).toMatchObject({ loaded: { name: 'mine.jsonl.gz' }, kept: null });
    expect(r.byClass('ins-intro')[0]!.text).toContain('Flags across 34 companies and 34 control links.');
    expect(asked).toEqual(expect.arrayContaining(['counts_nodes', 'counts_rels']));   // the page asked the rebuilt file runtime, not the demo's
    expect(r.byAttr('data-door', 'live')).toHaveLength(1);
    expect(r.byAttr('data-control', 'file-menu')[0]?.text).toBe('mine.jsonl.gz');
    expect(r.byAttr('data-control', 'back-to-file')).toHaveLength(0);
    expect(r.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
  });
});

describe('Back to the demo on Insights', () => {
  it('puts keyboard focus on the Upload button that is drawn again (Insights draws its whole dashboard fresh, so the button that had focus is gone)', async () => {
    const r = await insightsWithFileOpen();
    const focused: FakeElement[] = [];
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
    await act(async () => { r.byAttr('data-control', 'back-to-demo')[0]!.click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(byodState().loaded).toBeNull();
    expect(focused).toEqual(r.byAttr('data-control', 'open-data'));
    expect(focused).toHaveLength(1);
  });
});

describe('Insights with no file open', () => {
  async function demoInsights(): Promise<FakeElement> {
    root = new FakeElement('div', null);
    await act(async () => { render(h(App, { backend: createFixtureBackend(), path: '/insights' }), root as unknown as Element); await vi.advanceTimersByTimeAsync(10); });
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    return root;
  }
  it('is the dashboard, as before', async () => {
    const r = await demoInsights();
    expect(r.byAttr('data-insights', 'file-open')).toHaveLength(0);
    expect(r.byAttr('data-section', 'kpis')).toHaveLength(1);
  });
  it('has the same Upload button as Explore, in the head beside the title, and no privacy line under it (OWNER-963: that line is gone from both pages)', async () => {
    const r = await demoInsights();
    const head = r.byClass('ins-head')[0]!;
    expect(head.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(head.byAttr('data-control', 'open-data')[0]!.text).toBe(BYOD.open);
    expect(r.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(r.byAttr('data-byod', 'privacy')).toHaveLength(0);
    expect(r.text).not.toMatch(/Updates Explore and Insights/);
  });
});
