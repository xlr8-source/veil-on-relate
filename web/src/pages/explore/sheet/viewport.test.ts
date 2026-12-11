// P1b: the soft keyboard. --kb is how much of the layout viewport the visual viewport has lost at the bottom; the listeners go with the sheet.
import { describe, expect, it } from 'vitest';
import { readViewport, watchViewport } from './useVisualViewport';

type L = () => void;
function fakeWin(inner: number, vv: { height: number; offsetTop: number } | null) {
  const listeners = new Map<string, Set<L>>();
  const target = {
    addEventListener: (t: string, f: L) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: L) => { listeners.get(t)?.delete(f); },
  };
  const win = { innerHeight: inner, visualViewport: vv ? Object.assign(vv, target) : null };
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  const fire = (t: string) => listeners.get(t)?.forEach((f) => f());
  return { win, count, fire };
}

describe('readViewport', () => {
  it('no keyboard: the visual viewport is the layout viewport, kb is 0', () => {
    expect(readViewport(fakeWin(844, { height: 844, offsetTop: 0 }).win)).toEqual({ vvh: 844, kb: 0 });
  });
  it('a keyboard: 844 against 500 gives kb 344', () => {
    expect(readViewport(fakeWin(844, { height: 500, offsetTop: 0 }).win)).toEqual({ vvh: 500, kb: 344 });
  });
  it('the page panned by the browser (offsetTop) is part of what was lost', () => {
    expect(readViewport(fakeWin(844, { height: 500, offsetTop: 100 }).win)).toEqual({ vvh: 500, kb: 244 });
  });
  it('no visualViewport: innerHeight and 0', () => {
    expect(readViewport(fakeWin(780, null).win)).toEqual({ vvh: 780, kb: 0 });
  });
  it('never a negative kb', () => {
    expect(readViewport(fakeWin(844, { height: 900, offsetTop: 0 }).win).kb).toBe(0);
  });
});

describe('watchViewport', () => {
  it('reports on resize and scroll of the visual viewport, and removes both listeners', () => {
    const r = fakeWin(844, { height: 844, offsetTop: 0 });
    const seen: { vvh: number; kb: number }[] = [];
    const stop = watchViewport(r.win, (v) => seen.push(v));
    expect(r.count()).toBe(2);
    (r.win.visualViewport as { height: number }).height = 500;
    r.fire('resize');
    expect(seen).toEqual([{ vvh: 500, kb: 344 }]);
    r.fire('scroll');
    expect(seen.length).toBe(1); // unchanged values are not reported again
    stop();
    expect(r.count()).toBe(0);
  });
});
