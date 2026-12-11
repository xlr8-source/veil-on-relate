// P1b on the Explore page, in the fake DOM with the phone query switched on: the bar is gone, the opener and the sheet are there, the
// chat is told when it is shown, the camera hears every snap (cover, then fit), an answer at full height brings the sheet back to half
// first, the address keeps the sheet's marker, and a window that crosses the breakpoint remounts nothing.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { EMPTY_SYNC } from '../../genui';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { L } from '../shared/layoutStrings';
import { modeHref } from './modes';
import { MARKER } from './sheet/sheetHistory';

const shared = vi.hoisted(() => ({ view: null as any, log: [] as string[], graphMounts: 0, chatMounts: 0, chat: null as any }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    useEffect(() => { shared.graphMounts++; p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' }, h('div', { class: 'graph-stage', ref: (el: FakeElement | null) => { if (el) el.box = { left: 0, top: 100, width: 390, height: 600 }; } }));
  },
}));
vi.mock('../../chat', async (orig) => {
  const real = await orig<typeof import('../../chat')>();
  return {
    ...real,
    ChatPanel: (p: Record<string, unknown>) => {
      shared.chat = p;
      useEffect(() => { shared.chatMounts++; }, []);
      return h('div', { 'data-chat': 'panel', 'data-open': String(p['open']) }, h('input', { type: 'text' }));
    },
  };
});

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let phoneNow = true;
const mq = new Set<(e: { matches: boolean }) => void>();
let hist: { calls: string[]; state: unknown };
let vvL: Map<string, Set<() => void>>;
let winL: Map<string, Set<(e?: unknown) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  phoneNow = true;
  mq.clear();
  shared.log.length = 0;
  shared.graphMounts = 0;
  shared.chatMounts = 0;
  shared.chat = null;
  shared.view = {
    ...graphDouble(),
    apply(s: unknown) { shared.log.push('apply'); (graphDouble() as any).apply(s); },
    setCover(px: number) { shared.log.push(`cover ${px}`); },
    fit() { shared.log.push('fit'); },
  };
  (globalThis as any).matchMedia = (q: string) => ({
    matches: q.includes('max-width: 40rem') ? phoneNow : false, media: q,
    addEventListener: (_t: string, f: (e: { matches: boolean }) => void) => { mq.add(f); },
    removeEventListener: (_t: string, f: (e: { matches: boolean }) => void) => { mq.delete(f); },
  });
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () { (globalThis as any).document.activeElement = this; };
  (FakeElement.prototype as unknown as { querySelector(s: string): FakeElement | null }).querySelector = function (this: FakeElement, sel: string) {
    return this.byClass(sel.replace(/^\./, ''))[0] ?? null;
  };
  hist = { calls: [], state: null };
  vvL = new Map();
  winL = new Map();
  const vv = {
    height: 844, offsetTop: 0,
    addEventListener: (t: string, f: () => void) => { (vvL.get(t) ?? vvL.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: () => void) => { vvL.get(t)?.delete(f); },
  };
  Object.assign((globalThis as any).window, {
    innerHeight: 844, visualViewport: vv, location: { href: 'https://x.test/#/explore', hash: '#/explore' },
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
  delete (FakeElement.prototype as unknown as { querySelector?: unknown }).querySelector;
  delete (globalThis as any).document.activeElement;
  vi.useRealTimers();
  undo?.();
});

async function mountIt(props: Record<string, unknown> = {}) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(10);
  });
  return root;
}
const aside = (r: FakeElement) => r.byTag('aside')[0]!;
const press = async (el: FakeElement) => { await act(async () => { el.click(); await vi.advanceTimersByTimeAsync(5); }); };
const openIt = (r: FakeElement) => press(r.byClass('sheet-opener')[0]!);
const flip = async (phone: boolean) => { phoneNow = phone; await act(async () => { mq.forEach((f) => f({ matches: phone })); await vi.advanceTimersByTimeAsync(10); }); };
const lit = { highlight: { nodes: ['c:1'], edges: [] }, glow: [], focus: null };

describe('phone: closed', () => {
  it('no bar and no side toggle; the opener says Chat; the chat is told it is not shown', async () => {
    const r = await mountIt();
    expect(r.byClass('explore-bar').length).toBe(0);
    expect(r.byAttr('data-control', 'chat-toggle').length).toBe(0);
    expect(r.byClass('sheet-opener')[0]!.text).toBe(L.sheet.opener.ai);
    expect(shared.chat.open).toBe(false);
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
    expect(r.byClass('explore-tabs').length).toBe(1); // one instance, in the sheet's head
    expect(aside(r).byClass('explore-tabs').length).toBe(1);
  });
  it('the opener of Without AI says Questions, and the sheet is named for it', async () => {
    const r = await mountIt({ mode: 'relate' });
    expect(r.byClass('sheet-opener')[0]!.text).toBe(L.sheet.opener.relate);
    expect(r.byClass('sheet-opener')[0]!.attrs.get('aria-label')).toBe(L.sheet.openerLabel.relate);
    await openIt(r);
    expect(r.byTag('h2')[0]!.text).toBe(L.sheet.title.relate);
  });
  it('the opener is inside the graph section, after the stage', async () => {
    const r = await mountIt();
    const sec = r.byClass('explore-graph')[0]!;
    expect(sec.byClass('sheet-opener').length).toBe(1);
    expect(sec.childNodes.indexOf(sec.byClass('sheet-opener')[0]!)).toBeGreaterThan(sec.childNodes.indexOf(sec.byClass('explore-stage')[0]!));
  });
});

describe('phone: open', () => {
  it('keeps the sheet and scrim directly inside Explore so neither is trapped behind the header', async () => {
    const r = await mountIt();
    await openIt(r);
    const main = r.byTag('main')[0]!;
    expect(main.className).toBe('explore');
    expect(r.byClass('explore-sheet')[0]!.parentNode).toBe(main);
    expect(r.byClass('sheet-scrim')[0]!.parentNode).toBe(main);
  });

  it('the chat is told it is shown, the head holds no store line (OWNER-963), and the graph section is inert', async () => {
    const r = await mountIt();
    await openIt(r);
    expect(shared.chat.open).toBe(true);
    expect(aside(r).byAttr('data-sheet', 'subtitle')).toHaveLength(0);
    expect(aside(r).byAttr('data-explore', 'store')).toHaveLength(0);
    expect(r.byClass('explore-graph')[0]!.attrs.has('inert')).toBe(true);
    await press(r.byAttr('data-sheet', 'close')[0]!);
    expect(shared.chat.open).toBe(false);
    expect(r.byClass('explore-graph')[0]!.attrs.has('inert')).toBe(false);
  });

  it('a mode switch while open does not write the address (the marker entry must keep the URL below it); it is written when the entry is gone', async () => {
    const r = await mountIt();
    await openIt(r);
    expect(hist.state).toEqual({ [MARKER]: 1 });
    const before = hist.calls.length;
    await press(r.byAttr('data-mode', 'relate')[0]!);
    expect(hist.calls.length).toBe(before); // no replaceState while the sheet holds its entry
    expect(hist.state).toEqual({ [MARKER]: 1 });
    expect(r.byClass('sheet-opener')[0]!.text).toBe(L.sheet.opener.relate);
    await press(r.byAttr('data-sheet', 'close')[0]!);
    expect(hist.calls.at(-1)).toBe('back');
    await act(async () => { winL.get('popstate')?.forEach((f) => f()); await vi.advanceTimersByTimeAsync(5); }); // the browser reports our back()
    expect(hist.calls.at(-1)).toMatch(/^replace .*mode=relate|^replace /);
    expect(hist.state).toBeNull();
    expect(hist.calls.filter((c) => c.startsWith('push')).length).toBe(1);
  });
  it('the system back after a mode switch writes the address once the entry is gone', async () => {
    const r = await mountIt();
    await openIt(r);
    await press(r.byAttr('data-mode', 'relate')[0]!);
    await act(async () => { winL.get('popstate')?.forEach((f) => f()); await vi.advanceTimersByTimeAsync(5); });
    expect(r.byClass('sheet-opener')[0]!.text).toBe(L.sheet.opener.relate);
    expect(hist.calls.at(-1)).toBe(`replace ${modeHref('relate')}`);
  });

  it('a stale marker in history.state on mount is cleaned; a clean state is left alone', async () => {
    hist.state = { [MARKER]: 1 };
    await mountIt();
    expect(hist.calls).toEqual(['replace https://x.test/#/explore']);
  });

  // FX0d: a question that opens With AI (askRoute.ts); a company question the page holds is the next test
  it('?ask opens the sheet at half from the first render and the chat is shown (so it asks)', async () => {
    const r = await mountIt({ ask: 'What does Acme own?' });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(shared.chat.open).toBe(true);
    expect(shared.chat.initialAsk).toBe('What does Acme own?');
    expect(hist.calls.filter((c) => c.startsWith('push')).length).toBe(1);
    // the hand-over drops ?ask from the address BEFORE the sheet adds its entry (the other order would wipe the marker), and focus ends in the sheet
    expect(hist.calls[0]).toBe('replace #/explore');
    expect(hist.state).toEqual({ [MARKER]: 1 });
    expect((globalThis as any).document.activeElement).toBe(r.byTag('h2')[0]);
  });

  it('?ask with a company question the page holds (FX0d): the sheet at half shows Trace on that company\'s report; the chat is given nothing', async () => {
    const r = await mountIt({ ask: 'Who controls Hollow Oak Group Ltd?' });
    // the graph, the route, then the run: each lands after the one before it
    for (let i = 0; i < 3; i++) await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(shared.chat.open).toBe(false);
    expect(shared.chat.initialAsk).toBeUndefined();
    const panel = r.byAttr('id', 'explore-panel-relate')[0]!;
    expect(panel.attrs.has('hidden')).toBe(false);
    expect(panel.byAttr('data-report')[0]!.getAttribute('data-subject')).toBe('c:ZZ000502'); // Hollow Oak Group Ltd
    expect(panel.byAttr('role', 'radiogroup')).toHaveLength(0);
    // the same order as the chat's hand-over: the address first (this mode's), then the sheet's one entry
    expect(hist.calls[0]).toBe('replace #/explore?mode=relate');
    expect(hist.calls.filter((c) => c.startsWith('push')).length).toBe(1);
    expect(hist.state).toEqual({ [MARKER]: 1 });
  });

  it('Escape in the chat closes the sheet and does not clear the graph; used-up Escape (voice) leaves it open', async () => {
    const r = await mountIt();
    await openIt(r);
    const cleared = shared.chat.clearSignal;
    const field = r.byTag('input')[0]!;
    field.addEventListener('keydown', (e) => { e.preventDefault(); });
    await act(async () => { field.fire('keydown', { key: 'Escape' }); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(shared.chat.clearSignal).toBe(cleared);
    field.listeners.set('keydown', []);
    await act(async () => { field.fire('keydown', { key: 'Escape' }); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
    expect(shared.chat.clearSignal).toBe(cleared);
  });
});

describe('phone: Trace in the sheet (M4, OWNER-963: the report alone, no question form)', () => {
  it('the report is in the sheet at half, with no form and no switch to one; Escape closes the sheet', async () => {
    const r = await mountIt({ mode: 'relate' });
    await openIt(r);
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    const p = r.byAttr('id', 'explore-panel-relate')[0]!;
    expect(p.byAttr('data-report')).toHaveLength(1);
    expect(p.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(r.byClass('report-switch')).toHaveLength(0);
    expect(p.text).not.toMatch(/question form/i);
    await act(async () => { p.fire('keydown', { key: 'Escape' }); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('closed');
  });
});

describe('phone: the report', () => {
  it('the report settling on the graph does not pull a full sheet back to half', async () => {
    const [a, b] = (await createFixtureBackend().graph()).nodes.filter((n) => n.label === 'Company').map((n) => n.id);
    const r = await mountIt({ mode: 'relate', subject: a });
    await openIt(r);
    await press(r.byAttr('data-sheet', 'handle')[0]!);
    expect(aside(r).attrs.get('data-snap')).toBe('full');
    shared.log.length = 0;
    const { render } = await import('preact');
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, mode: 'relate', subject: b })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(shared.log).toContain('apply'); // the new subject reached the graph
    expect(aside(r).attrs.get('data-snap')).toBe('full'); // and the sheet the reader pulled up stayed where it was
  });
});

describe('phone: the camera', () => {
  it('every snap change sends the target cover, then one fit; closing gives it back', async () => {
    const r = await mountIt();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    shared.log.length = 0;
    await openIt(r); // half = 422 of 844: the stage ends at y 700, the sheet starts at 422
    expect(shared.log).toEqual(['cover 278', 'fit']);
    shared.log.length = 0;
    await press(r.byAttr('data-sheet', 'handle')[0]!); // full = 796: the sheet starts at 48 (its cover, 652, would be more than the stage's 571)
    expect(shared.log).toEqual(['cover 278', 'fit']); // full is taller than the stage: the camera keeps half's cover, so the picture does not shrink to a speck
    shared.log.length = 0;
    await press(r.byAttr('data-sheet', 'close')[0]!);
    expect(shared.log).toEqual(['cover 0', 'fit']);
  });
  it('an answer that lights the graph while the sheet is full brings it back to half BEFORE the graph moves', async () => {
    const r = await mountIt();
    await openIt(r);
    await press(r.byAttr('data-sheet', 'handle')[0]!);
    shared.log.length = 0;
    await act(async () => { shared.chat.graph.apply(lit); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('half');
    expect(shared.log).toEqual(['cover 278', 'fit', 'apply']);
  });
  it('an empty sync does not move the sheet; at half it stays', async () => {
    const r = await mountIt();
    await openIt(r);
    await press(r.byAttr('data-sheet', 'handle')[0]!);
    await act(async () => { shared.chat.graph.apply(EMPTY_SYNC); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('full');
  });
  it('with the keyboard up an answer never moves the sheet and the camera is not refitted', async () => {
    const r = await mountIt();
    await openIt(r);
    await press(r.byAttr('data-sheet', 'handle')[0]!);
    (globalThis as any).window.visualViewport.height = 500;
    await act(async () => { vvL.get('resize')?.forEach((f) => f()); await vi.advanceTimersByTimeAsync(5); });
    shared.log.length = 0;
    await act(async () => { shared.chat.graph.apply(lit); await vi.advanceTimersByTimeAsync(5); });
    expect(aside(r).attrs.get('data-snap')).toBe('full');
    expect(shared.log).toEqual(['apply']);
  });
  it('a window that stops being a phone gives the cover back', async () => {
    const r = await mountIt();
    await openIt(r);
    shared.log.length = 0;
    await flip(false);
    expect(shared.log).toContain('cover 0');
    expect(aside(r).attrs.get('role')).toBeUndefined();
  });
});

describe('crossing the breakpoint', () => {
  it('the graph and the chat are mounted once over 10 open/close cycles and a phone <-> desktop flip', async () => {
    const r = await mountIt();
    for (let i = 0; i < 10; i++) {
      await openIt(r);
      await press(r.byAttr('data-sheet', 'close')[0]!);
    }
    await flip(false);
    expect(r.byClass('explore-bar').length).toBe(0);
    expect(r.byClass('sheet-head').length).toBe(0);
    expect(aside(r).className).toBe('explore-chat');
    await flip(true);
    expect(shared.graphMounts).toBe(1);
    expect(shared.chatMounts).toBe(1);
  });
});

describe('wide screens', () => {
  it('the side column and its toggle are as before: the chat is shown, no sheet attributes, no history entry', async () => {
    phoneNow = false;
    const r = await mountIt();
    expect(r.byClass('explore-bar').length).toBe(0);
    expect(r.byAttr('data-control', 'chat-toggle').length).toBe(1);
    expect(shared.chat.open).toBe(true);
    expect(aside(r).className).toBe('explore-chat');
    expect(aside(r).attrs.has('inert')).toBe(false);
    expect(r.byClass('sheet-opener').length).toBe(0);
    expect(hist.calls).toEqual([]);
    await press(r.byAttr('data-control', 'chat-toggle')[0]!);
    expect(shared.chat.open).toBe(false);
  });
});
