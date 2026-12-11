// P1b BACK: opening the sheet on a phone adds ONE history entry with the same address (so no hashchange, so the router never remounts the page).
// The system back button then closes the sheet; any other close walks that entry back once and ignores the popstate it causes.
import { describe, expect, it } from 'vitest';
import { MARKER, createSheetHistory } from './sheetHistory';

function rig(href = 'https://x.test/#/explore') {
  const calls: string[] = [];
  const hist = {
    state: null as unknown,
    pushState(s: unknown, _t: string, url: string) { calls.push(`push ${url}`); hist.state = s; },
    replaceState(s: unknown, _t: string, url: string) { calls.push(`replace ${url}`); hist.state = s; },
    back() { calls.push('back'); },
  };
  const listeners = new Map<string, Set<(e?: unknown) => void>>();
  const win = {
    history: hist,
    location: { href },
    addEventListener: (t: string, f: (e?: unknown) => void) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: (e?: unknown) => void) => { listeners.get(t)?.delete(f); },
  };
  const fire = (t: string) => listeners.get(t)?.forEach((f) => f());
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  const closed: string[] = [];
  const settled: string[] = [];
  const sh = createSheetHistory(win, () => closed.push('popped'), () => settled.push(`settled after ${calls.filter((c) => c === 'back').length} back`));
  return { calls, hist, fire, count, closed, settled, sh };
}

describe('createSheetHistory', () => {
  it('open pushes one entry with the same address and the marker state, once', () => {
    const r = rig();
    r.sh.open();
    r.sh.open();
    expect(r.calls).toEqual(['push https://x.test/#/explore']);
    expect(r.hist.state).toEqual({ [MARKER]: 1 });
    expect(r.sh.isOpen()).toBe(true);
  });
  it('the system back (popstate) while open closes without calling back()', () => {
    const r = rig();
    r.sh.open();
    r.fire('popstate');
    expect(r.closed).toEqual(['popped']);
    expect(r.calls).not.toContain('back');
    expect(r.sh.isOpen()).toBe(false);
  });
  it('any other close calls back() once and ignores the popstate it causes', () => {
    const r = rig();
    r.sh.open();
    r.sh.release();
    r.sh.release(); // a second release has nothing to undo
    expect(r.calls.filter((c) => c === 'back').length).toBe(1);
    r.fire('popstate'); // the browser reports our own back()
    expect(r.closed).toEqual([]);
    r.sh.open(); // and the next open works again
    r.fire('popstate');
    expect(r.closed).toEqual(['popped']);
  });
  it('a popstate with the sheet not open does nothing', () => {
    const r = rig();
    r.fire('popstate');
    expect(r.closed).toEqual([]);
  });
  it('a stale marker found on mount is cleaned in place (replaceState to null), a clean state is left alone', () => {
    const r = rig();
    r.hist.state = { [MARKER]: 1 };
    r.sh.cleanStale();
    expect(r.calls).toEqual(['replace https://x.test/#/explore']);
    expect(r.hist.state).toBeNull();
    r.calls.length = 0;
    r.sh.cleanStale();
    expect(r.calls).toEqual([]);
  });
  it('dispose removes the listener; a drop forgets the marker without touching history', () => {
    const r = rig();
    r.sh.open();
    expect(r.count()).toBe(1);
    r.sh.forget();
    expect(r.sh.isOpen()).toBe(false);
    expect(r.calls).toEqual(['push https://x.test/#/explore']);
    r.sh.dispose();
    expect(r.count()).toBe(0);
  });
});

describe('settled: the moment the entry is gone and the address may be written again', () => {
  it('after the system back: once, after onBack', () => {
    const r = rig();
    r.sh.open();
    r.fire('popstate');
    expect(r.closed).toEqual(['popped']);
    expect(r.settled).toEqual(['settled after 0 back']);
  });
  it('after our own back(): once, when the browser reports it (not before)', () => {
    const r = rig();
    r.sh.open();
    r.sh.release();
    expect(r.settled).toEqual([]);
    r.fire('popstate');
    expect(r.settled).toEqual(['settled after 1 back']);
    r.fire('popstate'); // an unrelated popstate later
    expect(r.settled.length).toBe(1);
  });
  it('after forget (the page left the phone layout)', () => {
    const r = rig();
    r.sh.open();
    r.sh.forget();
    expect(r.settled.length).toBe(1);
    r.sh.forget();
    expect(r.settled.length).toBe(1); // nothing was open: nothing settles
  });
});
