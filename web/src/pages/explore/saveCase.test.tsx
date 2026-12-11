// Save case on the Explore page: the button sits in the bar beside the chat toggle (and in the sheet's bar on a phone), a case address opens
// the Trace report on the same subject and view, and a case the data cannot fill opens the page as usual with a short notice.
// The graph drawing is a recording stand-in; the backend is the fixture door.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';
import { clearList, loadList } from '../../savecase/list';
import { caseAddress, decodeCase, encodeCase as encodeCaseOf, readCaseParam, type SavedCase } from '../../savecase/schema';
import { L } from '../shared/layoutStrings';
import { DEMO_EXAMPLE } from './demoExample';
import * as exampleRunner from './runExample';

const shared = vi.hoisted(() => ({ props: [] as any[], view: null as any }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.props.push(p);
    useEffect(() => { p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let phone = false;
let focused: FakeElement | null = null;
const loc = { hash: '#/explore?mode=relate' };
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.props.length = 0;
  shared.view = graphDouble();
  phone = false;
  focused = null;
  (globalThis as any).matchMedia = (q: string) => ({ matches: q.includes('max-width: 40rem') ? phone : false, media: q, addEventListener() {}, removeEventListener() {} });
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused = this; };
  loc.hash = '#/explore?mode=relate';
  Object.assign(globalThis.window, {
    history: { replaceState: (_s: unknown, _t: string, url: string) => { loc.hash = url; }, pushState() {} },
    location: loc,
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
  caseBridge.reset();
  clearList();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  Reflect.deleteProperty(globalThis, 'localStorage');
  vi.useRealTimers();
  vi.restoreAllMocks();
  undo?.();
});

async function mount(props: Record<string, unknown> = {}, backend = createFixtureBackend()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, mode: 'relate', ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(20);
  });
  await settle(600);
  return root;
}
async function settle(ms: number) {
  // Advancing the fake clock does not finish a cold graph or recording import.
  await vi.dynamicImportSettled();
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
async function click(el: FakeElement | undefined, ms = 20) {
  expect(el).toBeDefined();
  act(() => { el!.click(); });
  await settle(ms);
}
const graph = () => shared.view as ReturnType<typeof graphDouble>;
const combo = (r: FakeElement) => r.byAttr('role', 'combobox')[0]!;
const val = (el: FakeElement): string => (el as unknown as { value?: string }).value ?? el.getAttribute('value') ?? '';
/** Save case asks for a name first: press it, then Enter in the name field (the default name stands). */
const saveCase = async (r: FakeElement, ms = 2) => {
  await act(async () => { r.byAttr('data-control', 'save-case')[0]!.click(); await vi.advanceTimersByTimeAsync(2); });
  await act(async () => { r.byAttr('data-control', 'case-name')[0]!.key('Enter'); await vi.advanceTimersByTimeAsync(ms); });
};
const CASE: SavedCase = { v: 1, d: 'demo', t: 'c:ZZ000501', w: { s: '1k', p: 'c:ZZ000501' } };

it('answers the demo worked example on the first chip click with a cold capture', async () => {
  loc.hash = '#/explore';
  const r = await mount({ mode: 'ai' }, createFixtureBackend({ dataset: 'demo' }));
  await click(r.byAttr('data-chat', 'chip')[0], 3000);
  expect(r.byAttr('data-chat', 'turn').map((turn) => turn.getAttribute('data-role'))).toEqual(['user', 'answer']);
});

describe('placement', () => {
  it('the button group is in the bar beside the chat toggle: after the tabs, and the toggle comes right after it', async () => {
    const r = await mount();
    const head = r.byClass('explore-stage-head')[0]!;
    const kids = head.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    const at = (pick: (e: FakeElement) => boolean) => kids.findIndex(pick);
    const tabs = at((e) => e.getAttribute('data-explore') === 'tabs');
    const save = at((e) => e.getAttribute('data-explore') === 'save-case');
    const toggle = at((e) => e.getAttribute('data-control') === 'chat-toggle');
    expect(save).toBeGreaterThan(tabs);
    expect(toggle).toBeGreaterThan(save);
    expect(r.byAttr('data-control', 'save-case')).toHaveLength(1);
  });
  it('it is there in Ask and in Trace', async () => {
    for (const mode of ['ai', 'relate'] as const) {
      loc.hash = mode === 'ai' ? '#/explore' : '#/explore?mode=relate';
      const r = await mount({ mode });
      expect(r.byAttr('data-control', 'save-case')).toHaveLength(1);
      await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
      root = null;
    }
  });
  it('on a phone there is no bar: the button group sits in the sheet bar beside the close button, once', async () => {
    phone = true;
    const r = await mount();
    expect(r.byClass('explore-stage-head')).toHaveLength(0);
    const bar = r.byClass('sheet-bar')[0]!;
    expect(bar.byAttr('data-control', 'save-case')).toHaveLength(1);
    expect(r.byAttr('data-control', 'save-case')).toHaveLength(1);
  });
});

describe('saving from the page', () => {
  it('after a company is picked on the graph, Save case adds the list row with the report subject (t) and leaves the address alone', async () => {
    const r = await mount();
    await act(async () => { shared.props.at(-1).onSelect('c:ZZ000501'); await vi.advanceTimersByTimeAsync(2); });
    await saveCase(r, 2);
    const got = decodeCase(loadList()[0]!.text);
    expect(got.ok && got.value.t).toBe('c:ZZ000501');
    expect(got.ok && got.value.f).toBeUndefined(); // OWNER-963: there is no question form to save
    expect(readCaseParam(loc.hash)).toBeNull();
    expect(loadList()[0]!.name).toBe('Brindle Mill Foods Ltd, Trace');
  });
});

describe('opening a case address', () => {
  it('restores the report on the case subject and the view, and keeps the address', async () => {
    loc.hash = caseAddress('#/explore', 'relate', CASE);
    const r = await mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); // the page's own settling (fit, Relate state) is over
    expect(r.byAttr('data-report')[0]!.getAttribute('data-subject')).toBe('c:ZZ000501');
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(loc.hash).toBe(caseAddress('#/explore', 'relate', CASE));
    expect(caseBridge.pendingSubject('demo')).toBeNull(); // taken
    expect(caseBridge.pendingView('demo')).toEqual(CASE.w); // the graph part takes it when it is there
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe('');
  });
  it('OWNER-963: a case saved with the old question form opens the report whatever its form held (two companies, a company the data lacks, an unknown question), with no notice', async () => {
    for (const f of [{ q: 'path', a: 'c:ZZ000501', b: 'c:ZZ000502', r: 1 }, { q: 'owners', a: 'c:ZZNOPE', r: 1 }, { q: 'gone', a: 'c:ZZ000501' }] as const) {
      loc.hash = caseAddress('#/explore', 'relate', { v: 1, d: 'demo', f, w: { s: '1k' } });
      const r = await mount();
      expect(r.byAttr('data-report')).toHaveLength(1);
      expect(r.byAttr('role', 'combobox')).toHaveLength(0);
      expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe('');
      await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
      root = null;
      caseBridge.reset();
    }
  });
  it('a case of another dataset opens the page as usual with the stale notice, and the address is clean', async () => {
    loc.hash = caseAddress('#/explore', 'relate', { v: 1, d: 'uk', t: 'c:ZZ000501', w: { s: '1k' } });
    const r = await mount();
    expect(r.byAttr('data-report')).toHaveLength(1);
    expect(caseBridge.pendingView('demo')).toBeNull(); // the view of a rejected case is never applied
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe(L.saveCase.stale);
    expect(loc.hash).toBe('#/explore?mode=relate');
  });
  it('an unreadable case opens the page as usual with the short notice, and never throws', async () => {
    loc.hash = '#/explore?mode=relate&case=garbage!!';
    const r = await mount();
    expect(r.byAttr('data-report')).toHaveLength(1);
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe(L.saveCase.bad);
  });
});

describe('Save case leaves the graph alone (BUG-EXPLORE-1127, owner #692)', () => {
  it('in Ask, after a worked example lights the graph, Save case sends the graph nothing: no apply, no zoom, so no style changes', async () => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' });
    await click(r.byAttr('data-chat', 'chip')[0], 3000);
    const lit = graph().applied().filter((s) => s.highlight.nodes.length > 0);
    expect(lit.length).toBeGreaterThan(0); // the answer is on the graph
    const before = graph().calls.length;
    await saveCase(r, 3000);
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe(L.saveCase.saved);
    expect(graph().calls.slice(before)).toEqual([]);
  });
});

describe('a worked example is a case (BUG-EXPLORE-1127, Orbit ruling D-42): the id and the step go in the saved case, never chat text', () => {
  const turns = (r: FakeElement) => r.byAttr('data-role', 'answer').length;
  const ask = async () => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' });
    await click(r.byAttr('data-chat', 'chip')[0], 3000);
    expect(turns(r)).toBe(1);
    return r;
  };

  it('Save case after the first worked example keeps its id and the step in the row; the address is untouched; the row is named for its company and mode', async () => {
    const r = await ask();
    await saveCase(r, 2);
    const got = decodeCase(loadList()[0]!.text);
    expect(got.ok && got.value.x).toBe('fixture-owners-1');
    expect(decodeURIComponent(loadList()[0]!.text)).not.toMatch(/Brindle|controls/i);
    expect(loadList()[0]!.name).toBe('Brindle Mill Foods Ltd, Ask');
    expect(loc.hash).toBe('#/explore');
  });

  it('opening that address replays the example: the chat answer is back and lit on the graph, once', async () => {
    const text = encodeCaseOf({ v: 1, d: 'demo', x: 'fixture-owners-1', w: { s: '1k' } });
    loc.hash = `#/explore?case=${text}`;
    const r = await mount({ mode: 'ai' });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(turns(r)).toBe(1);
    expect(r.byAttr('data-role', 'user')[0]!.text).toContain('Who controls Brindle Mill Foods Ltd?');
    expect(graph().applied().some((s) => s.highlight.nodes.length > 0)).toBe(true);
    expect(caseBridge.pendingExample('demo')).toBeNull();
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe('');
  });

  it('a case naming an example this page does not hold opens the page as usual with the stale notice, and the address is clean', async () => {
    loc.hash = `#/explore?case=${encodeCaseOf({ v: 1, d: 'demo', x: 'gone-example-9' })}`;
    const r = await mount({ mode: 'ai' });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(turns(r)).toBe(0);
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe(L.saveCase.stale);
    expect(loc.hash).toBe('#/explore');
  });

  it('a plain address starts clean: no chat turn, nothing lit, nothing pending', async () => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(turns(r)).toBe(0);
    expect(graph().applied().filter((s) => s.highlight.nodes.length > 0)).toEqual([]);
    expect(caseBridge.pendingExample('demo')).toBeNull();
  });

  it('after the answer is left (an empty-graph click) there is no example to save: Save case writes the view only', async () => {
    const r = await ask();
    await act(async () => { shared.props.at(-1).onSelect(null); await vi.advanceTimersByTimeAsync(2); });
    await saveCase(r, 2);
    const got = decodeCase(loadList()[0]!.text);
    expect(got.ok && got.value.x).toBeUndefined();
  });
});

describe('naming and a clean refresh (SAVE-NAME-1127, owner #692 and #693)', () => {
  const answered = async () => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' });
    await click(r.byAttr('data-chat', 'chip')[0], 3000);
    return r;
  };

  it('Save case on the page asks for a name first: nothing is in the address or the list until Enter', async () => {
    const r = await answered();
    await act(async () => { r.byAttr('data-control', 'save-case')[0]!.click(); await vi.advanceTimersByTimeAsync(2); });
    expect(r.byAttr('data-control', 'case-name')).toHaveLength(1);
    expect(readCaseParam(loc.hash)).toBeNull();
    expect(loadList()).toEqual([]);
    await act(async () => { r.byAttr('data-control', 'case-name')[0]!.key('Escape'); await vi.advanceTimersByTimeAsync(2); });
    expect(r.byAttr('data-control', 'case-name')).toHaveLength(0);
    expect(loadList()).toEqual([]);
  });

  it('a name typed in the field is the row name and the worked example transcript is saved with it', async () => {
    const r = await answered();
    await act(async () => { r.byAttr('data-control', 'save-case')[0]!.click(); await vi.advanceTimersByTimeAsync(2); });
    const f = r.byAttr('data-control', 'case-name')[0]! as FakeElement & { value?: string };
    await act(async () => { f.value = 'Brindle first look'; f.fire('input'); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { f.key('Enter'); await vi.advanceTimersByTimeAsync(2); });
    expect(loadList()[0]).toMatchObject({ name: 'Brindle first look', mode: 'ai' });
    expect(loadList()[0]!.chat).toMatchObject([{ role: 'user', example: true }, { role: 'answer', example: true }]);
  });

  it('refresh after Save is clean: Save leaves the address as it was, and a fresh mount at that address shows no chat, nothing lit and no dim (Orbit ruling)', async () => {
    const r = await answered();
    const before = loc.hash;
    await saveCase(r);
    expect(loc.hash).toBe(before); // Save adds a row to the list and writes nothing to the address
    expect(loadList()).toHaveLength(1);
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    root = null;
    caseBridge.reset(); // a page load knows nothing of the last one
    shared.view = graphDouble();
    const again = await mount({ mode: 'ai' }); // the address is whatever Save left: NOT reset by the test
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(again.byAttr('data-role', 'user')).toHaveLength(0);
    expect(again.byAttr('data-role', 'answer')).toHaveLength(0);
    expect(graph().applied().filter((s) => s.highlight.nodes.length > 0 || s.glow.length > 0 || s.focus !== null)).toEqual([]);
    expect(caseBridge.pendingExample('demo')).toBeNull();
    expect(caseBridge.pendingView('demo')).toBeNull();
    expect(caseBridge.pendingChat('demo')).toBeNull();
  });

  it('refresh with a plain address starts clean even with a saved case in the list: no chat turn, nothing lit, no case requested', async () => {
    const r = await answered();
    await saveCase(r);
    expect(loadList()).toHaveLength(1);
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    root = null;
    caseBridge.reset(); // a page load knows nothing of the last one
    shared.view = graphDouble();
    loc.hash = '#/explore'; // the visitor went Home and came back: no case in the address
    const again = await mount({ mode: 'ai' });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(again.byAttr('data-role', 'answer')).toHaveLength(0);
    expect(graph().applied().filter((s) => s.highlight.nodes.length > 0)).toEqual([]);
    expect(caseBridge.pendingExample('demo')).toBeNull();
    expect(caseBridge.pendingChat('demo')).toBeNull();
  });

  it('opening the saved row from the list brings its chat answer back, lit on the graph, in a page that started clean', async () => {
    const r = await answered();
    await saveCase(r);
    await act(async () => { (await import('preact')).render(null, r as unknown as Element); });
    root = null;
    caseBridge.reset();
    shared.view = graphDouble();
    loc.hash = '#/explore';
    const again = await mount({ mode: 'ai' });
    expect(again.byAttr('data-role', 'answer')).toHaveLength(0);
    await act(async () => { again.byAttr('data-control', 'saved-cases')[0]!.click(); await vi.advanceTimersByTimeAsync(2); });
    const link = again.byAttr('data-saved', 'open')[0]!;
    expect(link.byClass('explore-saved-name')[0]!.text).toBe('Brindle Mill Foods Ltd, Ask');
    await act(async () => { link.fire('click'); await vi.advanceTimersByTimeAsync(2); });
    const { render } = await import('preact');
    await act(async () => { // the shell re-renders Explore on the hash change
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, mode: 'ai' })), again as unknown as Element);
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(again.byAttr('data-role', 'answer')).toHaveLength(1);
    expect(graph().applied().some((s) => s.highlight.nodes.length > 0)).toBe(true);
  });
});


describe('starting a new Ask case', () => {
  const control = (r: FakeElement, name: string) => r.byAttr('data-control', name)[0];
  const messages = (r: FakeElement) => r.byAttr('data-chat', 'turn').map((turn) => turn.text);
  const example = async (backend = createFixtureBackend()) => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' }, backend);
    await click(r.byAttr('data-chat', 'chip')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(messages(r)).toHaveLength(2);
    expect(graph().applied().at(-1)!.highlight.nodes.length).toBeGreaterThan(0);
    return r;
  };

  it('clears a saved thread and graph, then reopens the same messages and highlights from its marked row', async () => {
    const r = await example();
    const before = messages(r);
    const highlight = graph().applied().at(-1)!.highlight;
    await saveCase(r);
    await click(control(r, 'saved-cases'));
    const row = () => r.byAttr('data-saved', 'open')[0]!;
    expect(row().getAttribute('aria-current')).toBe('true');
    expect(row().byTag('time')[0]!.getAttribute('dateTime')).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    await click(control(r, 'chat-toggle'));
    expect(control(r, 'chat-toggle')!.getAttribute('aria-expanded')).toBe('false');
    await click(control(r, 'new-case'));
    expect(messages(r)).toEqual([]);
    expect(graph().applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
    // AI-KEY-954: the worked examples have no field, so a new case puts focus on the first worked example, the chat's own next step
    expect(focused).toBe(r.byAttr('data-chat', 'chip')[0]);
    expect(control(r, 'chat-toggle')!.getAttribute('aria-expanded')).toBe('true');
    expect(control(r, 'undo-new-case')).toBeUndefined();
    expect(row().getAttribute('aria-current')).toBeNull();
    expect(loadList()).toHaveLength(1);

    await click(control(r, 'saved-cases'));
    await click(row());
    const { render } = await import('preact');
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, mode: 'ai' })), r as unknown as Element);
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(messages(r)).toEqual(before);
    expect(graph().applied().at(-1)!.highlight).toEqual(highlight);
    expect(row().getAttribute('aria-current')).toBe('true');
    await click(control(r, 'new-case'));
    expect(readCaseParam(loc.hash)).toBeNull();
  });

  it('offers Undo for an unsaved thread and brings back its messages and standing highlights', async () => {
    const r = await example();
    const before = messages(r);
    const highlight = graph().applied().at(-1)!.highlight;
    await click(control(r, 'new-case'));
    expect(messages(r)).toEqual([]);
    expect(graph().applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
    expect(r.byAttr('data-explore', 'save-note')[0]!.text).toBe('Chat cleared.');
    await click(control(r, 'undo-new-case'));
    expect(messages(r)).toEqual(before);
    expect(graph().applied().at(-1)!.highlight).toEqual(highlight);
    expect(loadList()).toEqual([]);
  });

  it('replaces the current thread when opening a saved worked example', async () => {
    const r = await example();
    const original = messages(r);
    await saveCase(r);
    await click(r.byAttr('data-chat', 'chip')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(messages(r)).toHaveLength(4);
    await click(control(r, 'saved-cases'));
    await click(r.byAttr('data-saved', 'open')[0]);
    const { render } = await import('preact');
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, mode: 'ai' })), r as unknown as Element);
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(messages(r)).toEqual(original);
  });

  it('restores a longer example thread with its cleared graph highlight', async () => {
    const r = await example();
    await click(r.byAttr('data-chat', 'chip')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { shared.props.at(-1).onSelect(null); await vi.advanceTimersByTimeAsync(20); });
    const original = messages(r);
    expect(original).toHaveLength(4);
    expect(graph().applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
    await saveCase(r);
    expect(loadList()[0]!.chat).toHaveLength(4);
    await click(control(r, 'new-case'));
    await click(control(r, 'saved-cases'));
    await click(r.byAttr('data-saved', 'open')[0]);
    const { render } = await import('preact');
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, mode: 'ai' })), r as unknown as Element);
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(messages(r)).toEqual(original);
    expect(graph().applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
  });

  const phoneHistory = () => {
    phone = true;
    loc.hash = '#/explore';
    let underlying = '';
    let state: unknown = null;
    const push = vi.fn((next: unknown) => { underlying = loc.hash; state = next; });
    Object.assign(window, {
      history: {
        get state() { return state; },
        pushState: push,
        replaceState: (next: unknown, _title: string, hash: string) => { state = next; loc.hash = hash; },
        back() {
          const changed = loc.hash !== underlying;
          loc.hash = underlying;
          state = null;
          window.dispatchEvent(new Event('popstate'));
          if (changed) window.dispatchEvent(new Event('hashchange'));
        },
      },
    });
    return push;
  };

  it('on a phone, opening or clearing a case uses the sheet entry and survives closing the sheet', async () => {
    const push = phoneHistory();
    const r = await mount({ mode: 'ai' });
    await click(control(r, 'sheet-open'));
    await click(r.byAttr('data-chat', 'chip')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await saveCase(r);
    await click(control(r, 'saved-cases'));
    await click(r.byAttr('data-saved', 'open')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(readCaseParam(loc.hash)).toBe(loadList()[0]!.text);
    expect(push).toHaveBeenCalledTimes(1);
    await click(r.byAttr('data-sheet', 'close')[0]);
    expect(readCaseParam(loc.hash)).toBe(loadList()[0]!.text);

    await click(control(r, 'sheet-open'));
    await click(control(r, 'new-case'));
    expect(readCaseParam(loc.hash)).toBeNull();
    await click(r.byAttr('data-sheet', 'close')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(readCaseParam(loc.hash)).toBeNull();
    expect(messages(r)).toEqual([]);
  });

  describe('review findings', () => {
    const chooseSaved = async (r: FakeElement) => {
      await click(control(r, 'saved-cases'));
      await click(r.byAttr('data-saved', 'open')[0]);
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    };

    it('selects Ask again when reopening the same row from Trace in the phone sheet', async () => {
      const push = phoneHistory();
      const r = await mount({ mode: 'ai' });
      await click(control(r, 'sheet-open'));
      await click(r.byAttr('data-chat', 'chip')[0]);
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      const before = messages(r);
      await saveCase(r);
      await chooseSaved(r);
      const address = loc.hash;
      expect(readCaseParam(address)).toBe(loadList()[0]!.text);

      const tabs = r.byAttr('role', 'tab');
      const ask = tabs.find((tab) => tab.getAttribute('data-mode') === 'ai')!;
      const trace = tabs.find((tab) => tab.getAttribute('data-mode') === 'relate')!;
      await click(trace);
      expect(trace.getAttribute('aria-selected')).toBe('true');
      expect(loc.hash).toBe(address);
      await chooseSaved(r);
      expect(ask.getAttribute('aria-selected')).toBe('true');
      expect(messages(r)).toEqual(before);
      expect(push).toHaveBeenCalledTimes(1);
      await click(r.byAttr('data-sheet', 'close')[0]);
      expect(loc.hash).toBe(address);
    });

    it('preserves the original Undo after New case is clicked twice', async () => {
      const r = await example();
      const before = messages(r);
      const highlight = graph().applied().at(-1)!.highlight;
      await click(control(r, 'new-case'));
      expect(control(r, 'undo-new-case')).toBeDefined();
      await click(control(r, 'new-case'));
      expect(control(r, 'undo-new-case')).toBeDefined();
      await click(control(r, 'undo-new-case'));
      expect(messages(r)).toEqual(before);
      expect(graph().applied().at(-1)!.highlight).toEqual(highlight);
    });

    it('restores the saved fallback answer and highlights after the tab runtime becomes ready', async () => {
      const backend = createFixtureBackend({ dataset: 'demo' });
      const recording = await backend.replay(DEMO_EXAMPLE.id);
      vi.spyOn(exampleRunner, 'runDemoExample').mockResolvedValueOnce(null).mockResolvedValue({
        ui: { ...recording.ui, caption: 'Live answer after the tab starts', sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null } },
        relate: { ms: 5, label: undefined }, rows: 0,
      });
      const r = await example(backend);
      const before = messages(r);
      const highlight = graph().applied().at(-1)!.highlight;
      await saveCase(r);
      await click(control(r, 'new-case'));
      await chooseSaved(r);
      expect(messages(r)).toEqual(before);
      expect(graph().applied().at(-1)!.highlight).toEqual(highlight);
    });

    it('reports a partial save before clearing a thread that exceeds the chat size limit', async () => {
      const r = await example();
      for (let i = 1; i < 15; i++) {
        await click(r.byAttr('data-chat', 'chip')[0]);
        await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      }
      const before = messages(r);
      expect(before).toHaveLength(30);
      await saveCase(r);
      expect(r.byAttr('data-explore', 'save-note')[0]!.text).toMatch(/only the most recent/i);
      expect(messages(r)).toEqual(before);
      await click(control(r, 'new-case'));
      await click(control(r, 'undo-new-case'));
      expect(messages(r)).toEqual(before);
      await chooseSaved(r);
      const kept = messages(r);
      expect(kept.length).toBeGreaterThan(0);
      expect(kept.length).toBeLessThan(before.length);
      expect(kept).toEqual(before.slice(-kept.length));
    });
  });

  it('expires Undo after eight seconds and dismisses it when a new question starts', async () => {
    const r = await example();
    await click(control(r, 'new-case'));
    await act(async () => { await vi.advanceTimersByTimeAsync(8100); });
    expect(control(r, 'undo-new-case')).toBeUndefined();
    expect(messages(r)).toEqual([]);
    await click(r.byAttr('data-chat', 'chip')[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await click(control(r, 'new-case'));
    expect(control(r, 'undo-new-case')).toBeDefined();
    await click(r.byAttr('data-chat', 'chip')[0]);
    expect(control(r, 'undo-new-case')).toBeUndefined();
  });
});

// REVIEW-OPUS-S9-1203 P1-1: the example list comes from Health, long before backend.graph(). A case naming a live example (x = live-*) is played
// as soon as that list is in, so its run waits for the graph's engine instead of failing with "I could not get an answer".
describe('a saved case naming a live example reopens with its answer (REVIEW-OPUS-S9-1203 P1-1)', () => {
  const roles = (r: FakeElement) => r.byAttr('data-chat', 'turn').map((t) => t.getAttribute('data-role'));
  for (const delay of [0, 3000]) {
    it(`graph delay ${delay} ms: the chat shows the question and its answer, no notice`, async () => {
      const backend = createFixtureBackend({ dataset: 'demo' });
      const g = backend.graph.bind(backend);
      if (delay) backend.graph = () => new Promise((res) => setTimeout(() => res(g()), delay)) as ReturnType<typeof g>;
      loc.hash = `#/explore?case=${encodeCaseOf({ v: 1, d: 'demo', x: 'live-top-owners' })}`;
      const r = await mount({ mode: 'ai' }, backend);
      for (let i = 0; i < 8; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
      expect(roles(r)).toEqual(['user', 'answer']);
    });
  }
  it('control: playing the live chip then Save case writes x = live-top-owners into the case', async () => {
    loc.hash = '#/explore';
    const r = await mount({ mode: 'ai' }, createFixtureBackend({ dataset: 'demo' }));
    for (let i = 0; i < 4; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    const chip = r.byAttr('data-chat', 'chip').find((c) => c.text.includes('Who holds the most companies?'))!;
    await act(async () => { chip.click(); await vi.advanceTimersByTimeAsync(0); });
    for (let i = 0; i < 6; i++) await act(async () => { await vi.advanceTimersByTimeAsync(1500); });
    await saveCase(r, 2);
    const got = decodeCase(loadList()[0]!.text);
    expect(got.ok && got.value.x).toBe('live-top-owners');
  });
});
