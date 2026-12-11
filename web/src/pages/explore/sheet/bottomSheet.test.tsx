// P1b in the fake DOM: the sheet's attributes only on a phone and only while open, `inert` on what is behind, the Tab wrap, focus in and out,
// Escape (and who may consume it first), the history entry, the camera hook, the visual viewport, and "nothing remounts".
import { h } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../../../genui/testdom';
import { L } from '../../shared/layoutStrings';
import { BottomSheet } from './BottomSheet';
import { SheetOpener } from './SheetOpener';
import { useSheet, type Sheet } from './useSheet';
import { MARKER } from './sheetHistory';
import type { ExploreMode } from '../modes';

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let focused: FakeElement | null = null;
let hist: { calls: string[]; state: unknown };
let winL: Map<string, Set<(e?: unknown) => void>>;
let vvL: Map<string, Set<() => void>>;
const mounts = { panel: 0 };
const seen: { sheet: Sheet | null } = { sheet: null };
const snaps: string[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  focused = null;
  mounts.panel = 0;
  snaps.length = 0;
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused = this; (globalThis as any).document.activeElement = this; };
  (FakeElement.prototype as unknown as { querySelectorAll(s: string): FakeElement[] }).querySelectorAll = function (this: FakeElement) {
    return this.all((e) => ['button', 'input', 'a'].includes(e.localName) || (e.attrs.has('tabindex') && e.attrs.get('tabindex') !== '-1'));
  };
  hist = { calls: [], state: null };
  winL = new Map();
  vvL = new Map();
  const vv = {
    height: 844, offsetTop: 0,
    addEventListener: (t: string, f: () => void) => { (vvL.get(t) ?? vvL.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: () => void) => { vvL.get(t)?.delete(f); },
  };
  Object.assign((globalThis as any).window, {
    innerHeight: 844,
    visualViewport: vv,
    location: { href: 'https://x.test/#/explore' },
    history: {
      get state() { return hist.state; },
      pushState: (s: unknown, _t: string, u: string) => { hist.calls.push(`push ${u}`); hist.state = s; },
      replaceState: (s: unknown, _t: string, u: string) => { hist.calls.push(`replace ${u}`); hist.state = s; },
      back: () => { hist.calls.push('back'); },
    },
    addEventListener: (t: string, f: (e?: unknown) => void) => { (winL.get(t) ?? winL.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: (e?: unknown) => void) => { winL.get(t)?.delete(f); },
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  delete (FakeElement.prototype as unknown as { querySelectorAll?: unknown }).querySelectorAll;
  delete (globalThis as any).document.activeElement;
  vi.useRealTimers();
  undo?.();
});

function Panel() {
  useEffect(() => { mounts.panel++; }, []);
  return h('div', { class: 'explore-chat-panel' }, h('input', { type: 'text' }), h('button', { type: 'button', id: 'last' }, 'send'));
}
function Harness(p: { phone: boolean; initial?: 'closed' | 'half' | 'full'; behind: FakeElement[]; mode?: ExploreMode | null }) {
  const opener = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const sheet = useSheet({
    phone: p.phone, ...(p.initial ? { initial: p.initial } : {}), openerRef: opener, titleRef: title, rootRef,
    inertTargets: () => p.behind as unknown as HTMLElement[], onSnap: (s) => snaps.push(s),
  });
  seen.sheet = sheet;
  return h('div', null,
    h('section', { class: 'behind' }, p.phone ? h(SheetOpener, { mode: p.mode === undefined ? 'ai' : p.mode, expanded: sheet.snap !== 'closed', controls: 'explore-chat', onOpen: () => sheet.open(), btnRef: opener }) : null),
    h(BottomSheet, { phone: p.phone, sheet, mode: p.mode === undefined ? 'ai' : p.mode, rootRef, titleRef: title, tabs: h('div', { class: 'tabs' }, h('button', { type: 'button', class: 'tab' }, 'With AI')), children: h(Panel, null) }));
}
async function mountIt(p: { phone: boolean; initial?: 'closed' | 'half' | 'full'; mode?: ExploreMode | null }) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  const behind = [new FakeElement('header', null), new FakeElement('footer', null)];
  await act(async () => { render(h(Harness, { ...p, behind }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); });
  return { r: root, behind, rerender: async (q: { phone: boolean; initial?: 'closed' | 'half' | 'full' }) => { await act(async () => { render(h(Harness, { ...q, behind }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); }); } };
}
const aside = (r: FakeElement) => r.byTag('aside')[0]!;
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(5); });
const press = async (el: FakeElement) => { await act(async () => { el.click(); await vi.advanceTimersByTimeAsync(5); }); };
const key = async (el: FakeElement, k: string, extra: Record<string, unknown> = {}) => {
  let ev: ReturnType<FakeElement['fire']> | null = null;
  await act(async () => { ev = el.fire('keydown', { key: k, ...extra }); await vi.advanceTimersByTimeAsync(5); });
  return ev!;
};
const popstate = async () => { await act(async () => { winL.get('popstate')?.forEach((f) => f()); await vi.advanceTimersByTimeAsync(5); }); };
const openIt = async (r: FakeElement) => press(r.byClass('sheet-opener')[0]!);

// FX0-T3: while a handed-over question is routing there is no mode yet; the opener and the sheet title name neither mode.
describe('phone, no mode yet (mode null)', () => {
  it('the opener and the title use the neutral words, never Chat or Questions', async () => {
    const { r } = await mountIt({ phone: true, initial: 'half', mode: null });
    const o = r.byClass('sheet-opener')[0]!;
    expect(o.attrs.get('aria-label')).toBe(L.sheet.openerLabelWait);
    expect(o.text).toBe(L.sheet.openerWait);
    expect(r.byClass('sheet-title')[0]!.text).toBe(L.sheet.titleWait);
    for (const m of ['ai', 'relate'] as const) {
      expect([L.sheet.openerWait, L.sheet.openerLabelWait, L.sheet.titleWait]).not.toContain(L.sheet.opener[m]);
      expect([L.sheet.openerLabelWait]).not.toContain(L.sheet.openerLabel[m]);
      expect([L.sheet.titleWait]).not.toContain(L.sheet.title[m]);
    }
  });
});

describe('desktop: nothing of the sheet exists', () => {
  it('the aside is the plain chat column: no role, no head, no scrim, no opener, no inert, no history', async () => {
    const { r } = await mountIt({ phone: false });
    const a = aside(r);
    expect(a.className).toBe('explore-chat');
    expect(a.attrs.has('role')).toBe(false);
    expect(a.attrs.has('aria-modal')).toBe(false);
    expect(a.attrs.has('inert')).toBe(false);
    expect(a.attrs.get('aria-label')).toBeTruthy();
    expect(r.byClass('sheet-head').length + r.byClass('sheet-scrim').length + r.byClass('sheet-opener').length).toBe(0);
    expect(hist.calls).toEqual([]);
    expect(seen.sheet!.snap).toBe('closed');
  });
});

describe('phone, closed', () => {
  it('the sheet is inert and has no dialog role; the opener names what it opens and is collapsed', async () => {
    const { r } = await mountIt({ phone: true });
    const a = aside(r);
    expect(a.attrs.has('inert')).toBe(true);
    expect(a.attrs.has('role')).toBe(false);
    expect(a.attrs.get('data-snap')).toBe('closed');
    const o = r.byClass('sheet-opener')[0]!;
    expect(o.attrs.get('aria-label')).toBe(L.sheet.openerLabel.ai);
    expect(o.attrs.get('aria-haspopup')).toBe('dialog');
    expect(o.attrs.get('aria-expanded')).toBe('false');
    expect(o.attrs.get('aria-controls')).toBe(a.attrs.get('id'));
    expect(o.text).toBe(L.sheet.opener.ai);
    expect(hist.calls).toEqual([]);
  });
});

describe('phone, open', () => {
  it('opens at half: dialog attrs, labelled by the title; focus on the title (not the field); one history entry with the same URL', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    const a = aside(r);
    expect(a.attrs.get('data-snap')).toBe('half');
    expect(a.attrs.get('role')).toBe('dialog');
    expect(a.attrs.get('aria-modal')).toBe('true');
    const title = r.byTag('h2')[0]!;
    expect(a.attrs.get('aria-labelledby')).toBe(title.attrs.get('id'));
    expect(title.text).toBe(L.sheet.title.ai);
    expect(title.attrs.get('tabindex')).toBe('-1');
    expect(a.attrs.has('inert')).toBe(false);
    expect(focused).toBe(title);
    expect(hist.calls).toEqual(['push https://x.test/#/explore']);
    expect(hist.state).toEqual({ [MARKER]: 1 });
    expect(r.byClass('sheet-opener')[0]!.attrs.get('aria-expanded')).toBe('true');
    expect(snaps).toEqual(['half']);
  });

  it('what is behind is inert while open and not after', async () => {
    const { r, behind } = await mountIt({ phone: true });
    await openIt(r);
    expect(behind.every((b) => b.attrs.has('inert'))).toBe(true);
    await press(r.byAttr('data-sheet', 'close')[0]!);
    expect(behind.some((b) => b.attrs.has('inert'))).toBe(false);
  });

  it('the handle is a button: Make taller then Make shorter, half and full', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    const handle = r.byAttr('data-sheet', 'handle')[0]!;
    expect(handle.attrs.get('aria-label')).toBe(L.sheet.taller);
    await press(handle);
    expect(aside(r).attrs.get('data-snap')).toBe('full');
    expect(handle.attrs.get('aria-label')).toBe(L.sheet.shorter);
    await press(handle);
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(hist.calls.filter((c) => c.startsWith('push')).length).toBe(1);
  });

  it('the head holds the tabs and nothing under them: no subtitle, read line or data label (OWNER-963, owner #963: the facts are behind the "?" button in the bar)', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    const head = r.byClass('sheet-head')[0]!;
    expect(head.byClass('tabs').length).toBe(1);
    for (const key of ['subtitle', 'read']) expect(head.byAttr('data-sheet', key), key).toHaveLength(0);
    expect(head.byClass('sheet-data-label')).toHaveLength(0);
    expect(head.byAttr('data-data-label')).toHaveLength(0);
    const kids = head.childNodes.filter((c): c is FakeElement => c instanceof FakeElement).map((c) => c.getAttribute('data-sheet') ?? c.className);
    expect(kids).toEqual(['handle', 'sheet-bar', 'sheet-title']);
  });

  it('?ask: opening at half from the first render pushes the entry and focuses the title', async () => {
    const { r } = await mountIt({ phone: true, initial: 'half' });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(hist.calls).toEqual(['push https://x.test/#/explore']);
    expect(focused).toBe(r.byTag('h2')[0]);
  });
});

describe('closing: every way ends with focus on the opener', () => {
  const ways: [string, (r: FakeElement) => Promise<void>, boolean][] = [
    ['the X', async (r) => press(r.byAttr('data-sheet', 'close')[0]!), true],
    ['Escape', async (r) => { await key(aside(r), 'Escape'); }, true],
    ['the scrim', async (r) => press(r.byClass('sheet-scrim')[0]!), true],
    ['the system back', async () => popstate(), false],
  ];
  it.each(ways)('%s', async (_n, how, callsBack) => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    focused = null;
    await how(r);
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
    expect(aside(r).attrs.has('role')).toBe(false);
    expect(focused).toBe(r.byClass('sheet-opener')[0]);
    expect(hist.calls.filter((c) => c === 'back').length).toBe(callsBack ? 1 : 0);
    expect(hist.calls.filter((c) => c.startsWith('push')).length).toBe(1);
    expect(snaps.at(-1)).toBe('closed');
  });
  it('our own back() produces a popstate that is ignored: no second close, no focus move', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    await press(r.byAttr('data-sheet', 'close')[0]!);
    focused = null;
    await popstate(); // the browser reporting the back() the X made
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
    expect(focused).toBeNull();
    expect(snaps.filter((s) => s === 'closed').length).toBe(1);
  });
  it('Escape that an inner owner already used (defaultPrevented) does not close the sheet', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    const ev = vi.fn();
    const field = r.byTag('input')[0]!;
    field.addEventListener('keydown', (e) => { e.preventDefault(); ev(); });
    await key(field, 'Escape');
    expect(ev).toHaveBeenCalled();
    expect(aside(r).attrs.get('data-snap')).toBe('half');
  });
  it('onEscape (the chat panel path) closes unless the event was used, and only on a phone with the sheet open', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    await act(async () => { seen.sheet!.onEscape({ key: 'Escape', defaultPrevented: true, preventDefault() {} } as unknown as KeyboardEvent); });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    await act(async () => { seen.sheet!.onEscape({ key: 'Escape', defaultPrevented: false, preventDefault() {} } as unknown as KeyboardEvent); });
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
  });
});

describe('Tab stays in the sheet', () => {
  it('Tab on the last element goes to the first; Shift+Tab on the first goes to the last; in between the browser decides', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    const list = aside(r).all((e) => ['button', 'input'].includes(e.localName));
    const first = list[0]!;
    const last = list[list.length - 1]!;
    (globalThis as any).document.activeElement = last;
    const a = await key(last, 'Tab');
    expect(a.defaultPrevented).toBe(true);
    expect(focused).toBe(first);
    (globalThis as any).document.activeElement = first;
    const b = await key(first, 'Tab', { shiftKey: true });
    expect(b.defaultPrevented).toBe(true);
    expect(focused).toBe(last);
    (globalThis as any).document.activeElement = list[1]!;
    const c = await key(list[1]!, 'Tab');
    expect(c.defaultPrevented).toBe(false);
  });
});

describe('nothing remounts', () => {
  it('the panel is mounted once over 10 open/close cycles and a phone <-> desktop flip', async () => {
    const m = await mountIt({ phone: true });
    for (let i = 0; i < 10; i++) {
      await openIt(m.r);
      await press(m.r.byAttr('data-sheet', 'close')[0]!);
    }
    await m.rerender({ phone: false });
    await m.rerender({ phone: true });
    expect(mounts.panel).toBe(1);
  });
});

describe('leaving the phone layout while open', () => {
  it('the sheet closes, nothing stays inert, and the history entry is forgotten (no back call)', async () => {
    const m = await mountIt({ phone: true });
    await openIt(m.r);
    await m.rerender({ phone: false });
    expect(seen.sheet!.snap).toBe('closed');
    expect(m.behind.some((b) => b.attrs.has('inert'))).toBe(false);
    expect(hist.calls).not.toContain('back');
  });
  it('unmounting while open lifts the inert from the page behind', async () => {
    const m = await mountIt({ phone: true });
    await openIt(m.r);
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    expect(m.behind.some((b) => b.attrs.has('inert'))).toBe(false);
  });
});

describe('the soft keyboard', () => {
  it('--kb is 344 when the visual viewport is 500 of 844; the height is capped to what is visible; listeners go with the sheet', async () => {
    const { r } = await mountIt({ phone: true });
    await openIt(r);
    expect(aside(r).style['--kb']).toBe('0px');
    expect(aside(r).style['--sheet-h']).toBe('422px');
    const vv = (globalThis as any).window.visualViewport;
    vv.height = 500;
    await act(async () => { vvL.get('resize')?.forEach((f) => f()); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).style['--kb']).toBe('344px');
    expect(aside(r).style['--vvh']).toBe('500px');
    expect(aside(r).style['--sheet-h']).toBe('320px'); // half = max(20rem, 50% of 500)
    expect(aside(r).attrs.get('data-kb')).toBe('');
    expect(aside(r).attrs.get('data-snap')).toBe('half'); // never auto-snapped
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    expect([...vvL.values()].reduce((n, s) => n + s.size, 0)).toBe(0);
  });
});
