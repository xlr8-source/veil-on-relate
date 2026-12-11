// OWNER-1025 (owner #1025): the side panel's width rules, without a page. The default stays the fixed OWNER-987 width (explore.css); these are the limits the reader's own
// drag or arrow keys stay inside, the keys, and the width kept for this tab (sessionStorage, which may throw).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { boundsFor, clampWidth, clearWidth, keyWidth, readWidth, saveWidth, STACK_MQ, STEP, WIDTH_KEY } from './panelWidth';

const store = new Map<string, string>();
const install = (impl?: Partial<Storage>) => Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, ...impl },
});
beforeEach(() => { store.clear(); install(); });
afterEach(() => { Reflect.deleteProperty(globalThis, 'sessionStorage'); });

describe('the limits', () => {
  it('the smallest is the OWNER-987 minimum, 21rem (336 px), at any page width', () => {
    expect(boundsFor(1408).min).toBe(336);
    expect(boundsFor(869).min).toBe(336);
    expect(boundsFor(1408, 20).min).toBe(420); // rem follows the reader's text size
  });

  it('the largest is 48rem (768 px) but always leaves the graph 32rem (512 px) and the 16 px gap', () => {
    expect(boundsFor(1888).max).toBe(768); // a 1920 window: the 48rem cap wins
    expect(boundsFor(1408).max).toBe(768); // 1440
    expect(boundsFor(1068).max).toBe(540); // 1100: 1068 - 512 - 16
    expect(boundsFor(1068).max + 16 + 512).toBe(1068);
  });

  it('the largest is never under the smallest, even on the narrowest wide window (901 px)', () => {
    const b = boundsFor(869);
    expect(b.max).toBeGreaterThanOrEqual(b.min);
    expect(boundsFor(500)).toEqual({ min: 336, max: 336 });
  });

  it('the fixed default (21rem to 32rem, a quarter of the window) is always inside the limits', () => {
    for (const vw of [901, 1100, 1280, 1440, 1816, 2560]) {
      const grid = vw - 32;
      const def = Math.min(512, Math.max(336, vw * 0.25));
      const b = boundsFor(grid);
      expect(def).toBeGreaterThanOrEqual(b.min);
      expect(def).toBeLessThanOrEqual(b.max);
    }
  });
});

describe('clampWidth', () => {
  const b = { min: 336, max: 768 };
  it('holds a width inside the limits and rounds to a whole pixel', () => {
    expect(clampWidth(500.4, b)).toBe(500);
    expect(clampWidth(100, b)).toBe(336);
    expect(clampWidth(5000, b)).toBe(768);
    expect(clampWidth(Number.NaN, b)).toBe(336);
  });
});

describe('the keys', () => {
  it('Left widens the panel (its edge moves left), Right narrows it, by one step; Home resets', () => {
    expect(STEP).toBe(16);
    expect(keyWidth('ArrowLeft', 400)).toBe(416);
    expect(keyWidth('ArrowRight', 400)).toBe(384);
    expect(keyWidth('Home', 400)).toBe('reset');
  });
  it('every other key is left alone', () => {
    for (const k of ['ArrowUp', 'ArrowDown', 'Tab', 'Enter', 'End', 'PageUp', 'a', 'Escape']) expect(keyWidth(k, 400)).toBeNull();
  });
});

describe('the width kept for this tab', () => {
  it('is kept in sessionStorage as a whole number of pixels, and read back', () => {
    expect(readWidth()).toBeNull();
    saveWidth(512.4);
    expect(store.get(WIDTH_KEY)).toBe('512');
    expect(readWidth()).toBe(512);
  });
  it('clearing forgets it', () => {
    saveWidth(500);
    clearWidth();
    expect(readWidth()).toBeNull();
    expect(store.has(WIDTH_KEY)).toBe(false);
  });
  it('is never kept in localStorage, which outlives the tab', () => {
    const local = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => local.get(k) ?? null, setItem: (k: string, v: string) => { local.set(k, v); }, removeItem: (k: string) => { local.delete(k); } } });
    saveWidth(500);
    expect(local.size).toBe(0);
    Reflect.deleteProperty(globalThis, 'localStorage');
  });
  it('a value that is not a plausible width is not a width', () => {
    for (const bad of ['', 'abc', '-5', '12.5', '99', '99999', 'NaN', '400px']) { store.set(WIDTH_KEY, bad); expect(readWidth()).toBeNull(); }
  });
  it('blocked storage (every call throws) never throws out of any of the three', () => {
    const boom = () => { throw new Error('blocked'); };
    install({ getItem: boom, setItem: boom, removeItem: boom });
    expect(readWidth()).toBeNull();
    expect(() => saveWidth(500)).not.toThrow();
    expect(() => clearWidth()).not.toThrow();
  });
  it('no storage at all (the server render) is the same as nothing kept', () => {
    Reflect.deleteProperty(globalThis, 'sessionStorage');
    expect(readWidth()).toBeNull();
    expect(() => saveWidth(500)).not.toThrow();
  });
});

describe('where the edge exists', () => {
  it('only above the 900 px stacked layout (explore.css writes the same value)', () => {
    expect(STACK_MQ).toBe('(max-width: 900px)');
  });
});
