// Explore's Trace is the ownership report. The panel is the same width as Ask's (the fixed OWNER-987 default, which replaced the divider of #613 and the equal halves); since owner #1025 its left edge
// is the one separator that resizes it, with no icon, grip or button, and nothing is written to the page until the reader moves it.
// OWNER-963 (owner #963): the question form behind "Open question form" is gone, so the report is the whole of Trace and the page is always in the report view in Trace.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';
import { caseAddress } from '../../savecase/schema';

const shared = vi.hoisted(() => ({ view: null as any }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    useEffect(() => { p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
const proto = FakeElement.prototype as unknown as Record<string, unknown>;
const saved: Record<string, unknown> = {};

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.view = graphDouble();
  Object.assign(globalThis.window, {
    innerWidth: 1280,
    history: { replaceState() {}, pushState() {} },
    location: { hash: '#/explore' },
  });
  saved['focus'] = proto['focus'];
  proto['focus'] = function () {};
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  if (saved['focus'] === undefined) delete proto['focus']; else proto['focus'] = saved['focus'];
  vi.useRealTimers();
  undo?.();
});

let backend = createFixtureBackend();
const tree = (props: Record<string, unknown>) => h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props }));
/** The shell's re-render of the open page when the address changes: the same Explore with the new address props. */
async function rerender(props: Record<string, unknown>) {
  const { render } = await import('preact');
  await act(async () => { render(tree(props), root as unknown as Element); await vi.advanceTimersByTimeAsync(50); });
}
async function mount(props: Record<string, unknown>) {
  const { render } = await import('preact');
  backend = createFixtureBackend();
  root = new FakeElement('div', null);
  await act(async () => {
    render(tree(props), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(20);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); }); // the graph, the view and the report's reads arrive after the first flush
  const main = root.byAttr('data-route', 'explore')[0]!;
  return { r: root, main };
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const handles = (r: FakeElement) => r.byAttr('data-split-handle');
const reports = (r: FakeElement) => r.byAttr('data-report');

describe('Trace opens the report in the same panel as Ask: no old divider, one icon-less edge, no width of its own (owner #987, then #1025)', () => {
  it('the report view has no handle and no width of its own; there is no switch to a form and no form', async () => {
    const { r, main } = await mount({ mode: 'relate' });
    expect(reports(r)).toHaveLength(1);
    expect(main.getAttribute('data-report-view')).toBe('');
    expect(handles(r)).toHaveLength(0);
    expect(r.byAttr('role', 'separator')).toHaveLength(1); // the panel's edge: the one separator, with no icon, grip or button inside it
    expect(r.byAttr('role', 'separator')[0]!.childNodes).toHaveLength(0);
    expect(main.style['--explore-panel-w']).toBeUndefined();
    expect(main.style['--panel-w']).toBeUndefined(); // untouched: the CSS default (a quarter of the window) holds
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(r.byClass('report-switch')).toHaveLength(0);
    expect(r.text).not.toMatch(/question form/i);
  });

  it('Ask has the same edge and no old handle, and carries no report view', async () => {
    const { r, main } = await mount({});
    expect(handles(r)).toHaveLength(0);
    expect(r.byAttr('role', 'separator')).toHaveLength(1);
    expect(r.byAttr('role', 'separator')[0]!.childNodes).toHaveLength(0);
    expect(main.style['--explore-panel-w']).toBeUndefined();
    expect(main.style['--panel-w']).toBeUndefined();
    expect(main.getAttribute('data-report-view')).toBeNull();
    expect(reports(r)).toHaveLength(0);
  });

  it('the report lights its subject on the graph, and leaving Trace for Ask takes the highlight off the graph', async () => {
    const company = (await createFixtureBackend().graph()).nodes.find(n => n.label === 'Company')!.id;
    const { r } = await mount({ mode: 'relate', subject: company });
    const applied = () => (shared.view as ReturnType<typeof graphDouble>).applied();
    expect(applied().at(-1)!.focus).toBe(company); // the report lit its subject
    await act(async () => { r.byAttr('data-explore', 'tabs')[0]!.byAttr('data-mode', 'ai')[0]!.click(); await advance(50); });
    expect(applied().at(-1)).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: null });
  });
});

describe('a saved case puts the report on its subject (review P1-1 and P2-1 of TRACE-LIFE-948)', () => {
  beforeEach(() => caseBridge.reset());
  const shown = (r: FakeElement) => reports(r)[0]!.getAttribute('data-subject');
  const open = (t: string) => act(async () => { caseBridge.request({ v: 1, d: 'demo', t }); await advance(50); });

  it('the report publishes its subject for Save case: a company is kept by its id', async () => {
    await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    expect(caseBridge.liveSubject()).toEqual({ t: 'c:ZZ000501', name: 'Brindle Mill Foods Ltd' });
  });
  it('and a subject a case cannot keep (any other person) is published as such, so Save case can say so', async () => {
    await mount({ mode: 'relate', subject: 'p:P501' });
    expect(caseBridge.liveSubject()).toEqual({ t: null, name: 'Jane D.' });
  });
  it('every open of a case with a subject puts the report on it, one opened before included: picking a subject rewrites the address with no hashchange', async () => {
    const { r } = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    await open('c:ZZ000502');
    expect(shown(r)).toBe('c:ZZ000502');
    await open('c:ZZ000501'); // the reader picked another subject on the page, then opened the case again
    expect(shown(r)).toBe('c:ZZ000501');
    await open('c:ZZ000502');
    expect(shown(r)).toBe('c:ZZ000502');
  });
  const goTo = (hash: string) => { (globalThis.window.location as { hash: string }).hash = hash; };
  it('a case opened while the address held a subject lands on the case subject, not the default: the case address has no subject, and the case owns it (round 2 P1-1)', async () => {
    goTo('#/explore?mode=relate&subject=c%3AZZ000501');
    const { r } = await mount({ mode: 'relate', subject: 'c:ZZ000501' });
    expect(shown(r)).toBe('c:ZZ000501');
    goTo(caseAddress('#/explore', 'relate', { v: 1, d: 'demo', t: 'c:ZZ000502' }));
    await rerender({ mode: 'relate', subject: null }); // the hashchange: the shell hands the page the new address, which has no subject
    expect(shown(r)).toBe('c:ZZ000502');
  });
  it('an address with no case still sets the subject from the address: the rule the case address now bypasses', async () => {
    goTo(caseAddress('#/explore', 'relate', { v: 1, d: 'demo', t: 'c:ZZ000502' }));
    const { r } = await mount({ mode: 'relate' });
    expect(shown(r)).toBe('c:ZZ000502');
    goTo('#/explore?mode=relate&subject=c%3AZZ000501'); // a link to a subject, from the case
    await rerender({ mode: 'relate', subject: 'c:ZZ000501' });
    expect(shown(r)).toBe('c:ZZ000501');
  });
  it('a case with no subject opens the report on its start state, whatever was picked since (round 2 P2-1; OWNER-1020: the start state is no subject, not an example company)', async () => {
    const first = await mount({ mode: 'relate' });
    const dflt = shown(first.r);
    expect(dflt).toBe('');
    await rerender({ mode: 'relate', subject: 'c:ZZ000502' });
    expect(shown(first.r)).toBe('c:ZZ000502');
    await act(async () => { caseBridge.request({ v: 1, d: 'demo', w: { s: '1k' } }); await advance(50); });
    expect(shown(first.r)).toBe(dflt);
  });
  it('a case opened for the chat leaves the report where it is', async () => {
    const { r } = await mount({ mode: 'relate', subject: 'c:ZZ000502' });
    await act(async () => { caseBridge.request({ v: 1, d: 'demo' }, 'x', [{ role: 'user', text: 'who owns Alpha' }]); await advance(50); });
    expect(shown(r)).toBe('c:ZZ000502');
  });
  it('a case address opened cold lands on its subject, with no help from the address of the page', async () => {
    (globalThis.window.location as { hash: string }).hash = caseAddress('#/explore', 'relate', { v: 1, d: 'demo', t: 'c:ZZ000502' });
    const { r } = await mount({ mode: 'relate' });
    expect(shown(r)).toBe('c:ZZ000502');
  });
});
