// BACK-951 (owner #951): Back in the Trace pane. Every change of the report's subject while the report is on screen is one step, whoever made it
// (a click on the graph, a pick, a case, the address): the page keeps the view the reader had (subject, size step, camera, pinned card, the
// section kept on the graph), and Back puts it back through the same path a pick takes, so the address agrees with the view.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';

const shared = vi.hoisted(() => ({ view: null as any, panel: null as any }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.panel = p;
    useEffect(() => { p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');

/** The graph view as the page sees it: it follows the focus the report applies, and records the camera and size it is handed. */
function viewDouble() {
  const base = graphDouble();
  const s = { focus: null as string | null, step: '1k', camera: { ratio: 1, x: 0, y: 0 }, held: [] as unknown[], sizes: [] as unknown[] };
  return Object.assign(base, {
    s,
    apply(sync: { focus: string | null }) { base.calls.push({ op: 'apply', arg: sync }); if (sync.focus) s.focus = sync.focus; },
    counts: () => ({ loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step: s.step, focus: s.focus }),
    getSize: () => s.step,
    setSize(step: string, f?: string | null) { s.sizes.push([step, f]); s.step = step; if (f) s.focus = f; },
    cameraHold: () => (s.focus ? { focus: s.focus, ...s.camera } : null),
    holdCamera(h: unknown) { s.held.push(h); },
  });
}

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let replaced: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  caseBridge.reset();
  shared.view = viewDouble();
  replaced = [];
  Object.assign(globalThis.window, {
    innerWidth: 1280,
    history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); }, pushState() {} },
    location: { hash: '#/explore' },
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  vi.useRealTimers();
  undo?.();
});

async function mount(props: Record<string, unknown>) {
  const { render } = await import('preact');
  const backend = createFixtureBackend();
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(20);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
const advance = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const shown = (r: FakeElement) => r.byAttr('data-report')[0]!.getAttribute('data-subject');
const backBtn = (r: FakeElement) => r.byAttr('data-report-back')[0]!;
const v = () => shared.view as ReturnType<typeof viewDouble>;
/** A click on a node of the graph: GraphPanel pins its card and tells the page (the card reaches the page after the click, in an effect). */
const clickNode = async (id: string) => { await act(async () => { shared.panel.onSelect(id); }); await act(async () => { shared.panel.onPin?.(id); }); await advance(); };
const pressBack = async (r: FakeElement) => { await act(async () => { backBtn(r).click(); }); await advance(); };

describe('Back in the Trace pane (#951)', () => {
  it('is disabled at first; a click on the graph is a step; Back returns its subject, size step, camera and pinned card, and the address agrees', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    expect(backBtn(r).getAttribute('aria-disabled')).toBe('true');
    v().s.step = 'focus';
    v().s.camera = { ratio: 0.3, x: 10, y: 20 };
    await act(async () => { shared.panel.onPin?.('c:ZZ000777'); }); // the card the reader had pinned
    await clickNode('c:ZZ000502');
    expect(shown(r)).toBe('c:ZZ000502');
    expect(backBtn(r).getAttribute('aria-disabled')).toBe('false');

    v().s.step = '1k'; // the reader moved on: another size and camera
    v().s.camera = { ratio: 2, x: 90, y: 90 };
    replaced = [];
    await pressBack(r);
    expect(shown(r)).toBe('c:ZZ000501');
    expect(v().s.held.at(-1)).toEqual({ focus: 'c:ZZ000501', ratio: 0.3, x: 10, y: 20 });
    expect(v().s.sizes.at(-1)).toEqual(['focus', 'c:ZZ000501']);
    expect(shared.panel.pin?.id).toBe('c:ZZ000777');
    expect(replaced.at(-1)).toContain(`subject=${encodeURIComponent('c:ZZ000501')}`);
    expect(backBtn(r).getAttribute('aria-disabled')).toBe('true');
  });

  it('two clicks, then Back twice: each press returns the view before it, and Back itself is no step', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    v().s.camera = { ratio: 1, x: 1, y: 1 };
    await clickNode('c:ZZ000502');
    v().s.camera = { ratio: 0.5, x: 2, y: 2 };
    await clickNode('c:ZZ000503');
    expect(shown(r)).toBe('c:ZZ000503');
    await pressBack(r);
    expect(shown(r)).toBe('c:ZZ000502');
    expect(v().s.held.at(-1)).toEqual({ focus: 'c:ZZ000502', ratio: 0.5, x: 2, y: 2 });
    expect(shared.panel.pin?.id).toBe('c:ZZ000502'); // the card of the first click
    await pressBack(r);
    expect(shown(r)).toBe('c:ZZ000501');
    expect(v().s.held.at(-1)).toEqual({ focus: 'c:ZZ000501', ratio: 1, x: 1, y: 1 });
    expect(shared.panel.pin?.id).toBeNull();
    expect(backBtn(r).getAttribute('aria-disabled')).toBe('true');
    await pressBack(r); // nothing behind: nothing moves
    expect(shown(r)).toBe('c:ZZ000501');
  });

  it('a case opened while the report is on screen is a step too: one history, whoever moved the subject', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    await act(async () => { caseBridge.request({ v: 1, d: 'demo', t: 'c:ZZ000502' }); await advance(); });
    expect(shown(r)).toBe('c:ZZ000502');
    await pressBack(r);
    expect(shown(r)).toBe('c:ZZ000501');
  });

  it('a click on a node that is the subject already, or that the report cannot take, is no step', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    await clickNode('c:ZZ000501');
    expect(backBtn(r).getAttribute('aria-disabled')).toBe('true');
  });

  it('Back keeps the report section the reader had kept on the graph', async () => {
    const r = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    await advance(200);
    const pin = r.byClass('report-pin')[0]!;
    const id = pin.parentNode && (pin.parentNode as FakeElement).getAttribute('data-report-section');
    expect(id).toBeTruthy();
    await act(async () => { pin.click(); });
    await clickNode('c:ZZ000502');
    expect(r.byAttr('data-lit', 'pinned')).toHaveLength(0); // a new subject starts with nothing kept
    await pressBack(r);
    await advance(200);
    expect(r.byAttr('data-report-section', id!)[0]!.getAttribute('data-lit')).toBe('pinned');
  });
});
