// OWNER-1025 (owner #1025): the unsaved-work guard as Explore uses it. It arms the browser's leave dialog while there is unsaved work, keeps the record for a reload, and offers Restore, Save as case and
// Discard when a reload finds one. The page parts are stood in for by what they publish to the bridge.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import type { UiPayload } from '../contracts/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import type { ExploreMode } from '../pages/explore/modes';
import { caseBridge } from './bridge';
import type { StoredTurn } from './chat';
import { takeSnapshot, writeCase } from './keep';
import { clearList, loadList } from './list';
import { UNSAVED_KEY, readUnsaved } from './unsaved';
import { useUnsaved } from './useUnsaved';

const user = (text: string): StoredTurn => ({ role: 'user', text });
const answer = (): StoredTurn => ({ role: 'answer', ui: { format: 'x', source: { kind: 'k', tools: [], digests: [] }, caption: 'c', components: [], sync: { highlight: { nodes: [], edges: [] } }, mascot: null } as unknown as UiPayload, caption: 'c', relate: { ms: 5 } });
const BRINDLE = 'c:ZZ030010';

const local = new Map<string, string>();
const session = new Map<string, string>();
const fake = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } });
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let api: ReturnType<typeof useUnsaved>;
const opened: ExploreMode[] = [];

function Probe({ mode = 'ai' as ExploreMode, source = 'demo' }) {
  api = useUnsaved({ mode, source, openPanel: (m) => { opened.push(m); } });
  return h('div', { 'data-armed': api.armed ? 'yes' : 'no', 'data-bar': api.bar ? 'yes' : 'no' });
}

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  local.clear(); session.clear(); opened.length = 0;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fake(local) });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: fake(session) });
  Object.assign(globalThis.window, { location: { hash: '#/explore' }, history: { replaceState: () => undefined } });
  caseBridge.reset();
  clearList();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  Reflect.deleteProperty(globalThis, 'localStorage');
  Reflect.deleteProperty(globalThis, 'sessionStorage');
  caseBridge.reset();
  vi.useRealTimers();
  undo?.();
});

async function mount(mode: ExploreMode = 'ai'): Promise<void> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(Probe, { mode }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); });
}
const settle = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(5); }); };
/** What the browser does as the page is left: true when the page asked for the dialog. */
const leaveAsks = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const ask = async () => { await act(async () => { caseBridge.setChat([user('Who controls Brindle Property Ltd?'), answer()]); await vi.advanceTimersByTimeAsync(5); }); };
const stored = () => readUnsaved();

describe('the leave warning follows the unsaved work', () => {
  it('is not armed on the start state', async () => {
    await mount();
    expect(api.armed).toBe(false);
    expect(leaveAsks()).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(false);
  });

  it('is not armed by a hash change inside the app, or by the graph size', async () => {
    await mount();
    window.dispatchEvent(new Event('hashchange'));
    await act(async () => { caseBridge.setView({ s: '1k' }); await vi.advanceTimersByTimeAsync(5); });
    expect(leaveAsks()).toBe(false);
  });

  it('is armed once a question is asked, and the work is kept for a reload', async () => {
    await mount();
    await ask();
    expect(api.armed).toBe(true);
    expect(leaveAsks()).toBe(true);
    expect(stored()?.chat?.map((t) => t.role)).toEqual(['user', 'answer']);
  });

  it('is armed by a Trace company and by a pinned card', async () => {
    await mount('relate');
    await act(async () => { caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' }); await vi.advanceTimersByTimeAsync(5); });
    expect(leaveAsks()).toBe(true);
    expect(stored()?.report?.t).toBe(BRINDLE);
  });

  it('is off right after Save case, and the kept record goes with it', async () => {
    await mount();
    await ask();
    expect(leaveAsks()).toBe(true);
    await act(async () => { writeCase(takeSnapshot('ai'), 'ai', 'demo', 'mine'); caseBridge.say('saved'); await vi.advanceTimersByTimeAsync(5); });
    expect(api.armed).toBe(false);
    expect(leaveAsks()).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(false);
  });

  it('is off after New case clears the chat', async () => {
    await mount();
    await ask();
    await act(async () => { caseBridge.setChat(null); caseBridge.startNewChat(false); await vi.advanceTimersByTimeAsync(5); });
    expect(leaveAsks()).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(false);
  });

  it('leaving the page inside the app (it unmounts) takes the warning away but keeps the record', async () => {
    await mount();
    await ask();
    const { render } = await import('preact');
    await act(async () => { render(null, root as unknown as Element); await vi.advanceTimersByTimeAsync(5); });
    root = null;
    expect(leaveAsks()).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(true);
  });
});

describe('a Trace company the reader leaves by switching to Ask', () => {
  const show = async (mode: ExploreMode) => { const { render } = await import('preact'); await act(async () => { render(h(Probe, { mode }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); }); };

  it('is still unsaved work (the report publishes it only while Trace is open), and the record keeps it', async () => {
    await mount('relate');
    await act(async () => { caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' }); await vi.advanceTimersByTimeAsync(5); });
    expect(api.armed).toBe(true);
    await act(async () => { caseBridge.setSubject(null); }); // Explore withdraws it when the Ask tab opens
    await show('ai');
    expect(api.armed).toBe(true);
    expect(leaveAsks()).toBe(true);
    expect(stored()?.report?.t).toBe(BRINDLE);
  });

  it('goes when Trace is open and has no company, or once a row holds it', async () => {
    await mount('relate');
    await act(async () => { caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' }); await vi.advanceTimersByTimeAsync(5); });
    await act(async () => { caseBridge.setSubject(null); });
    await show('relate'); // Trace is open, and the report has nothing
    await settle();
    expect(api.armed).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(false);
  });

  it('a question asked in Ask never counts as a Trace company: Explore sets the report in the background and the report does not publish it', async () => {
    await mount('ai');
    await ask();
    await act(async () => { writeCase(takeSnapshot('ai'), 'ai', 'demo', 'mine'); caseBridge.say('saved'); await vi.advanceTimersByTimeAsync(5); });
    expect(api.armed).toBe(false);
  });
});

describe('the moment the page is left inside the app', () => {
  it('the warning is gone at once, before Preact runs the effect cleanups that come after the next paint', async () => {
    await mount();
    await ask();
    expect(leaveAsks()).toBe(true);
    const { render } = await import('preact');
    render(null, root as unknown as Element); // no timers run: the passive cleanups have not
    root = null;
    expect(leaveAsks()).toBe(false);
  });
});

describe('the page parts withdraw what they published as the page is left', () => {
  it('does not take that for the work being saved: the record is kept as it was', async () => {
    await mount();
    await ask();
    const before = session.get(UNSAVED_KEY);
    expect(before).toBeDefined();
    const { render } = await import('preact');
    render(null, root as unknown as Element); // no timers run: this hook's own passive cleanup has not
    root = null;
    caseBridge.setChat(null); // the chat's cleanup, which can come first
    await vi.advanceTimersByTimeAsync(5);
    expect(session.get(UNSAVED_KEY)).toBe(before);
  });
});

describe('after a reload', () => {
  const leave = async () => {
    await mount();
    await ask();
    await act(async () => { caseBridge.setView({ s: '1k', p: 'c:ZZ000501' }); await vi.advanceTimersByTimeAsync(5); });
    const { render } = await import('preact');
    await act(async () => { render(null, root as unknown as Element); });
    root = null;
    caseBridge.reset(); // a reload: nothing is on the page any more, the record is in the tab
  };

  it('offers the unsaved case, and nothing is armed until something new is done', async () => {
    await leave();
    await mount();
    expect(api.bar).not.toBeNull();
    expect(leaveAsks()).toBe(false);
  });

  it('there is no bar when nothing was left', async () => {
    await mount();
    expect(api.bar).toBeNull();
  });

  it('there is no bar for work of another store', async () => {
    await leave();
    const raw = JSON.parse(session.get(UNSAVED_KEY)!) as { d: string };
    raw.d = 'fother12345678';
    session.set(UNSAVED_KEY, JSON.stringify(raw));
    await mount();
    expect(api.bar).toBeNull();
  });

  it('Restore opens its mode and hands the chat and the card back through the case path', async () => {
    await leave();
    await mount();
    await act(async () => { api.restore(); await vi.advanceTimersByTimeAsync(5); });
    expect(opened).toEqual(['ai']);
    expect(caseBridge.pendingChat('demo')?.map((t) => t.role)).toEqual(['user', 'answer']);
    expect(caseBridge.pendingView('demo')).toEqual({ s: '1k', p: 'c:ZZ000501' });
    expect(api.bar).toBeNull();
  });

  it('Save as case adds the row and clears the record', async () => {
    await leave();
    await mount();
    await act(async () => { api.saveAs(); await vi.advanceTimersByTimeAsync(5); });
    expect(loadList()).toHaveLength(1);
    expect(loadList()[0]!.chat?.length).toBe(2);
    expect(caseBridge.notice()?.kind).toBe('saved');
    expect(session.has(UNSAVED_KEY)).toBe(false);
    expect(api.bar).toBeNull();
  });

  it('Discard clears the record and adds no row', async () => {
    await leave();
    await mount();
    await act(async () => { api.discard(); await vi.advanceTimersByTimeAsync(5); });
    expect(loadList()).toHaveLength(0);
    expect(session.has(UNSAVED_KEY)).toBe(false);
    expect(api.bar).toBeNull();
  });

  it('while the bar waits, new work on the page does not overwrite what it offers', async () => {
    await leave();
    const before = session.get(UNSAVED_KEY);
    await mount();
    await act(async () => { caseBridge.setChat([user('A new question'), answer()]); await vi.advanceTimersByTimeAsync(5); });
    expect(leaveAsks()).toBe(true); // the new work is unsaved too
    expect(session.get(UNSAVED_KEY)).toBe(before);
    expect(api.bar).not.toBeNull();
  });
});

describe('a store swap (an uploaded file after the demo)', () => {
  const FILE = 'abcdef0123456789abcdef';
  const draw = async (mode: ExploreMode, source: string) => { const { render } = await import('preact'); await act(async () => { render(h(Probe, { mode, source }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); }); };

  it('a demo Trace company carried into Ask is not work on the file: no warning, and no record is kept for the file', async () => {
    root = new FakeElement('div', null);
    await draw('relate', 'demo');
    await act(async () => { caseBridge.setSubject({ t: BRINDLE, name: 'Brindle Property Ltd' }); await vi.advanceTimersByTimeAsync(5); });
    await act(async () => { await draw('ai', 'demo'); caseBridge.setSubject(null); await vi.advanceTimersByTimeAsync(5); });
    expect(stored()?.d).toBe('demo');
    await draw('ai', FILE); // the visitor opens a file: the chat remounts and withdraws, and on a file the report publishes nothing
    await act(async () => { caseBridge.setChat(null); caseBridge.setSubject(null); await vi.advanceTimersByTimeAsync(5); });
    expect(api.armed).toBe(false);
    expect(leaveAsks()).toBe(false);
    expect(session.has(UNSAVED_KEY)).toBe(false);
  });

  it('a record kept for a file that is gone after a reload does not stop the demo work from being kept', async () => {
    session.set(UNSAVED_KEY, JSON.stringify({ v: 1, mode: 'relate', d: 'fabcdef012345678', report: { t: BRINDLE, name: 'Brindle Property Ltd' }, view: null, example: null, chat: null }));
    await mount('ai');
    expect(api.bar).toBeNull();
    await ask();
    expect(stored()?.d).toBe('demo');
    expect(stored()?.chat?.map((t) => t.role)).toEqual(['user', 'answer']);
  });
});
