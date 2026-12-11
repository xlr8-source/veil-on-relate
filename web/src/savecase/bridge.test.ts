import { describe, expect, it, vi } from 'vitest';
import { createBridge } from './bridge';
import type { SavedCase } from './schema';

const FORM: SavedCase = { v: 1, d: 'demo', f: { q: 'owners', a: 'c:ZZ000501', n: 8, r: 1 }, w: { s: '1k' } };
const VIEW_ONLY: SavedCase = { v: 1, d: 'demo', w: { s: '1k', p: 'c:ZZ000501' } };

describe('the bridge between the page parts and the Save case button', () => {
  it('holds what each part publishes and forgets it when the part leaves', () => {
    const b = createBridge();
    expect(b.live()).toEqual({ view: null });
    b.setView({ s: '1k' });
    expect(b.live().view).toEqual({ s: '1k' });
    b.setView(null);
    expect(b.live()).toEqual({ view: null });
    expect('setForm' in b || 'pendingForm' in b || 'acceptForm' in b).toBe(false); // OWNER-963: Trace has no form to publish or open
  });

  it('a case saved with the old form part opens as a view case: the form part is ignored, the view and the subject are taken', () => {
    const b = createBridge();
    b.request(FORM);
    expect(b.pendingView('demo')).toEqual({ s: '1k' });
    expect(b.pendingSubject('demo')).toEqual({ t: null });
    b.acceptView();
    expect(b.pendingView('demo')).toBeNull();
    expect(b.notice()).toBeNull();
  });

  it('a case with a worked example goes to the example first (the chat replays it), then the view', () => {
    const b = createBridge();
    b.request({ v: 1, d: 'demo', x: 'demo-owners-1', w: { s: 'focus' } });
    expect(b.pendingExample('demo')).toBe('demo-owners-1');
    expect(b.pendingView('demo')).toBeNull(); // the view waits for the replay
    b.acceptExample();
    expect(b.pendingExample('demo')).toBeNull();
    expect(b.pendingView('demo')).toEqual({ s: 'focus' });
    b.acceptView();
    expect(b.pendingView('demo')).toBeNull();
  });

  it('holds the worked example on screen as published, and forgets it when the chat leaves', () => {
    const b = createBridge();
    expect(b.liveExample()).toBeNull();
    b.setExample({ id: 'demo-owners-1', question: 'Who controls Brindle Property Ltd?' });
    expect(b.liveExample()).toEqual({ id: 'demo-owners-1', question: 'Who controls Brindle Property Ltd?' });
    b.setExample(null);
    expect(b.liveExample()).toBeNull();
  });

  it('a case with no worked example goes straight to the view', () => {
    const b = createBridge();
    b.request(VIEW_ONLY);
    expect(b.pendingExample('demo')).toBeNull();
    expect(b.pendingView('demo')).toEqual(VIEW_ONLY.w);
  });

  it('a case a page part rejects as stale: the view is never applied and the notice says stale', () => {
    const b = createBridge();
    b.request(VIEW_ONLY);
    b.reject('stale');
    expect(b.pendingView('demo')).toBeNull();
    expect(b.notice()?.kind).toBe('stale');
  });

  it('a case with a report subject asks the report for it on every open, for its own store only (review P1-1)', () => {
    const b = createBridge();
    b.request({ v: 1, d: 'demo', t: 'person' });
    expect(b.pendingSubject('demo')).toEqual({ t: 'person' });
    expect(b.pendingSubject('fab12cd34ef56ab1')).toBeNull();
    b.acceptSubject();
    expect(b.pendingSubject('demo')).toBeNull();
    b.request({ v: 1, d: 'demo', t: 'person' }); // the same case again: it is asked again, as the address may not have changed
    expect(b.pendingSubject('demo')).toEqual({ t: 'person' });
    b.keepOnly('fab12cd34ef56ab1');
    expect(b.pendingSubject('demo')).toBeNull();
  });

  it('a case for the report with no subject asks it for its default; a case for the chat asks nothing of it (round 2 P2-1)', () => {
    const b = createBridge();
    b.request({ v: 1, d: 'demo', t: 'person' });
    b.request(VIEW_ONLY); // a newer case with no subject replaces the older one's subject
    expect(b.pendingSubject('demo')).toEqual({ t: null });
    expect(b.pendingSubject('fab12cd34ef56ab1')).toBeNull();
    b.reject('stale');
    expect(b.pendingSubject('demo')).toBeNull();
    b.request(FORM);
    expect(b.pendingSubject('demo')).toEqual({ t: null });
    b.request({ v: 1, d: 'demo', x: 'who-owns' }); // a worked example replays in the chat
    expect(b.pendingSubject('demo')).toBeNull();
    b.request({ v: 1, d: 'demo' }, 'x', [{ role: 'user', text: 'who owns Alpha' }]); // a chat row that kept its transcript
    expect(b.pendingSubject('demo')).toBeNull();
    b.request(VIEW_ONLY);
    b.startNewChat(false);
    expect(b.pendingSubject('demo')).toBeNull();
  });

  it('a newer request replaces an older one that was never taken', () => {
    const b = createBridge();
    b.request({ v: 1, d: 'demo', x: 'who-owns', w: { s: 'focus' } });
    b.request(VIEW_ONLY);
    expect(b.pendingExample('demo')).toBeNull();
    expect(b.pendingView('demo')).toEqual(VIEW_ONLY.w);
  });

  it('a waiting case keeps the store it was opened for: a part of another store gets nothing, and keepOnly another store drops it (Codex P1, R3-FIX5)', () => {
    const b = createBridge();
    const FILE = 'fab12cd34ef56ab1';
    b.request({ ...FORM, d: FILE }, 'x', [{ role: 'user', text: 'who owns Alpha' }], 'file row');
    expect(b.pendingView('demo')).toBeNull();
    expect(b.pendingChat('demo')).toBeNull();
    expect(b.pendingView(FILE)).toEqual(FORM.w);
    b.keepOnly(FILE);
    expect(b.pendingView(FILE)).toEqual(FORM.w);   // the same store keeps it
    expect(b.activeRow()).toBe('file row');
    b.keepOnly('demo');
    expect(b.pendingView(FILE)).toBeNull();
    expect(b.pendingChat(FILE)).toBeNull();
    expect(b.activeRow()).toBeNull();
  });

  it('clears an opened case row when the store changes after the case finishes opening', () => {
    const b = createBridge();
    b.request(VIEW_ONLY, undefined, null, 'demo row');
    b.acceptView();
    b.keepOnly('demo');
    expect(b.activeRow()).toBe('demo row');
    b.keepOnly('fab12cd34ef56ab1');
    expect(b.activeRow()).toBeNull();
  });

  it('tells its listeners on every change, and stops telling one that left', () => {
    const b = createBridge();
    const fn = vi.fn();
    const off = b.subscribe(fn);
    b.request(FORM); b.acceptView(); b.say('saved'); b.clearNotice();
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(4);
    off(); fn.mockClear();
    b.request(FORM);
    expect(fn).not.toHaveBeenCalled();
  });

  it('a notice has a kind, a newer one replaces it, and clearing it leaves none', () => {
    const b = createBridge();
    expect(b.notice()).toBeNull();
    b.say('saved'); const first = b.notice()!;
    b.say('bad');
    expect(b.notice()!.kind).toBe('bad');
    expect(b.notice()!.seq).toBeGreaterThan(first.seq);
    b.clearNotice();
    expect(b.notice()).toBeNull();
  });

  it('remembers the last case text it opened, so a remount of the button does not open the same case again', () => {
    const b = createBridge();
    expect(b.lastOpened()).toBeNull();
    b.request(FORM, 'TEXT1');
    expect(b.lastOpened()).toBe('TEXT1');
  });
  // OWNER-1025: the unsaved-work check needs to know when a part publishes or withdraws what it holds (the setters told nobody before: the page re-reads them when it saves)
  it('tells the live listeners when a part publishes or withdraws the chat, the subject, the example or the view, and not after they stop listening', () => {
    const b = createBridge();
    const fn = vi.fn();
    const off = b.onLive(fn);
    b.setChat([{ role: 'user', text: 'q' }]);
    b.setSubject({ t: 'c:ZZ000501', name: 'X' });
    b.setExample({ id: 'e', question: 'q' });
    b.setView({ s: '1k' });
    expect(fn).toHaveBeenCalledTimes(4);
    b.setChat(null);
    expect(fn).toHaveBeenCalledTimes(5);
    off();
    b.setView(null);
    expect(fn).toHaveBeenCalledTimes(5);
  });

  it('the live listeners are not the notice listeners: a notice does not call them, a published part does not call the page', () => {
    const b = createBridge();
    const live = vi.fn();
    const page = vi.fn();
    b.onLive(live);
    b.subscribe(page);
    b.say('saved');
    expect(live).not.toHaveBeenCalled();
    b.setView({ s: '1k' });
    expect(page).toHaveBeenCalledTimes(1); // only the say
  });
});
