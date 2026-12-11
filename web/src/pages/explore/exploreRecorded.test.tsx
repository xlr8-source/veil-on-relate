// OWNER-1034 part B on the Explore page, with no key: the recorded answers on the demo and after a file is opened. On a file the panel says, as a plain fact,
// that the worked examples and the recorded answers are from the demo, and a recorded answer played then never lights, centres or offers to show anything on the
// file's graph (it is about the demo's companies, not the file's).
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { BYOD } from '../../byod/strings';
import { fileOf, gz, withName, world, type World } from '../../byod/byod.testutil';
import { backToDemo, openFile, resetByod } from '../../byod/loaded';
import { S } from '../../chat/strings';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';
import { RECORDED_ANSWERS } from './recordedExamples';

const shared = vi.hoisted(() => ({ views: [] as any[], make: null as null | (() => any) }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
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

// the demo door: its Health names the demo store, so Explore offers the demo's examples (the tiny graph stands in for the 800-node one)
const demoDoor = () => createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [{ id: 'c:ZZ030003', label: 'Company', text: 'Marlow Retail Ltd', sub: null, badge: null }], edges: [], layout: {} }) });
async function mount() {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(BackendContext.Provider, { value: demoDoor() }, h(Explore, { speech: null })), root as unknown as Element); await vi.advanceTimersByTimeAsync(700); });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  return root;
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(700); });
const openMine = async () => { await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); }); await settle(); };
const goBack = async () => { await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); }); await settle(); };
const rows = (r: FakeElement) => r.byAttr('data-chat', 'recorded-row');
const chips = (r: FakeElement) => r.byAttr('data-chat', 'chip').map((c) => c.text);
const kickers = (r: FakeElement) => r.byAttr('data-chat', 'example').map((e) => e.text);
const lit = (v: ReturnType<typeof graphDouble>) => v.applied().filter((s) => s.highlight.nodes.length > 0 || s.highlight.edges.length > 0);
const BRINDLE = 'Who controls Brindle Property Ltd?';

describe('the demo, with no key', () => {
  it('lists the recorded answers, in order, and the foot chips lead with Brindle', async () => {
    const r = await mount();
    expect(rows(r).map((e) => e.text)).toEqual(RECORDED_ANSWERS.map((e) => e.question));
    expect(chips(r)[0]).toBe(BRINDLE);
    expect(chips(r)).toHaveLength(5);                                      // Brindle, S9's three live ones, the refused one: as they were
    expect(r.byAttr('data-byod', 'ai-note')).toHaveLength(0);
  });

  it.each(RECORDED_ANSWERS.filter((e) => e.type !== 'chart'))('$id plays with the label, lights the nodes it is about on the demo graph, and says nothing ran', async (e) => {
    const r = await mount();
    const view = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const at = RECORDED_ANSWERS.indexOf(e);
    await act(async () => { rows(r)[at]!.click(); await vi.advanceTimersByTimeAsync(700); });
    await settle();
    expect(r.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(kickers(r)[1]).toBe('Worked example · a recorded answer');   // no key store on this door: the short label, with no word of a key
    expect(r.byAttr('data-relate')).toHaveLength(0);
    const nodes = lit(view).at(-1)!.highlight.nodes;
    expect(nodes).toHaveLength(e.lit.length);
    expect(nodes).toEqual(expect.arrayContaining(e.lit));
  });
});

describe('after a file is opened', () => {
  it('says as a plain fact that the worked examples and the recorded answers are from the demo', async () => {
    const r = await mount();
    await openMine();
    const note = r.byAttr('data-byod', 'ai-note')[0]!;
    expect(note.text).toBe(BYOD.aiNote);
    expect(BYOD.aiNote).toBe('Trace runs on your file. The worked examples and recorded answers in Ask are from the demo.');
    expect(note.text).toMatch(/recorded answers/);
    expect(note.text).toMatch(/from the demo/);
    expect(note.text).not.toMatch(/not real|does not run|fake/i);
  });

  // OWNER-1034 B fix pass (review R3): the note says the worked examples are from the demo, so on a file the chips are the demo's own list. They were the chat's hand fixture
  // (Brindle Mill Foods Ltd, which is not in the demo store). The demo's live ones (S9) need the demo engine, so they are not offered on a file.
  it('still lists the ten, and the foot chips on a file are the demo\'s own worked examples: Brindle Property first, not the hand fixture\'s Brindle Mill Foods', async () => {
    const r = await mount();
    const onDemo = chips(r);
    await openMine();
    expect(rows(r).map((e) => e.text)).toEqual(RECORDED_ANSWERS.map((e) => e.question));
    expect(onDemo).toHaveLength(5);
    expect(chips(r)).toEqual([BRINDLE, "What is Jane D.'s date of birth?"]);
    expect(chips(r)).not.toContain('Who controls Brindle Mill Foods Ltd?');
  });

  it('a recorded answer played on a file keeps its label and never touches the file graph: no Show on graph, nothing lit, no camera move', async () => {
    const r = await mount();
    await openMine();
    const view = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const before = view.calls.length;
    const litBefore = lit(view).length;
    await act(async () => { rows(r)[0]!.click(); await vi.advanceTimersByTimeAsync(700); });
    await settle();
    expect(r.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(kickers(r)[1]).toContain('a recorded answer');
    expect(r.byAttr('data-control', 'show-on-graph')).toHaveLength(0);
    expect(lit(view).length).toBe(litBefore);
    expect(view.calls.slice(before).filter((c) => c.op === 'zoomTo')).toEqual([]);
  });

  it('the first chip played on a file is the demo\'s Brindle: a worked example, not labelled a recorded answer, and it lights nothing on the file graph', async () => {
    const r = await mount();
    await openMine();
    const view = shared.views.at(-1) as ReturnType<typeof graphDouble>;
    const litBefore = lit(view).length;
    expect(chips(r)[0]).toBe(BRINDLE);
    await act(async () => { r.byAttr('data-chat', 'chip')[0]!.click(); await vi.advanceTimersByTimeAsync(700); });
    await settle();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(r.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.byAttr('data-chat', 'turn')[0]!.text).toContain(BRINDLE);
    expect(r.byAttr('data-chat', 'turn')[1]!.text).toContain('Brindle Property Ltd');
    expect(kickers(r).join(' ')).not.toContain('recorded answer');
    expect(r.byAttr('data-control', 'show-on-graph')).toHaveLength(0);
    expect(lit(view).length).toBe(litBefore);
  });

  it('back on the demo the note is gone and the recorded ones are still listed', async () => {
    const r = await mount();
    await openMine();
    await goBack();
    expect(r.byAttr('data-byod', 'ai-note')).toHaveLength(0);
    expect(rows(r)).toHaveLength(RECORDED_ANSWERS.length);
  });
});
