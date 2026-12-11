// OWNER-1001 (owner #1001): the Save case box (the name field) and the Saved cases menu hang from their own button like the "?" box (OWNER-987): the button and its box share one anchor
// (the `hang` wrapper, hang.css), a pointer that screen readers skip is drawn only while the box is open, and the corner the box hangs from is read from the page's measurements as it opens
// (byod/hang.ts, the same code the "?" uses). The fake DOM has no layout, so the real geometry is measured in a browser (e2e/owner-1001.spec.mjs).
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { caseBridge } from './bridge';
import { clearList } from './list';
import { SaveCase } from './SaveCase';

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
const storage = new Map<string, string>();

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  storage.clear();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) } });
  Object.assign(globalThis.window, { location: { hash: '#/explore?mode=relate' }, history: { replaceState: () => undefined }, innerWidth: 1000 });
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () { /* the box takes the focus: nothing to record here */ };
  caseBridge.reset();
  clearList();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  Reflect.deleteProperty(globalThis, 'localStorage');
  vi.useRealTimers();
  undo?.();
});

async function mount(): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(SaveCase, { mode: 'relate' }), root as unknown as Element); await vi.advanceTimersByTimeAsync(2); });
  return root;
}
const press = async (el: FakeElement) => { await act(async () => { el.click(); await vi.advanceTimersByTimeAsync(2); }); };
const saveBtn = (r: FakeElement) => r.byAttr('data-control', 'save-case')[0]!;
const listBtn = (r: FakeElement) => r.byAttr('data-control', 'saved-cases')[0]!;
const list = (r: FakeElement) => r.byAttr('id', 'explore-saved-cases')[0]!;
const nameBox = (r: FakeElement) => r.byClass('explore-save-namebox')[0];
const anchorOf = (b: FakeElement) => b.parentNode as FakeElement;
const tipOf = (anchor: FakeElement) => anchor.byAttr('data-hang', 'tip')[0];

describe('Saved cases hangs from its own button', () => {
  it('the button and the menu share one anchor, the menu is the shared box, and the pointer is drawn only while it is open', async () => {
    const r = await mount();
    const anchor = anchorOf(listBtn(r));
    expect(anchor.className.split(/\s+/)).toContain('hang');
    expect(list(r).parentNode).toBe(anchor);
    expect(list(r).className.split(/\s+/)).toContain('hang-box');
    expect(tipOf(anchor)).toBeDefined();
    expect(tipOf(anchor)!.getAttribute('aria-hidden')).toBe('true');
    expect(tipOf(anchor)!.attrs.has('hidden')).toBe(true);
    await press(listBtn(r));
    expect(list(r).attrs.has('hidden')).toBe(false);
    expect(tipOf(anchor)!.attrs.has('hidden')).toBe(false);
    await press(listBtn(r));
    expect(tipOf(anchor)!.attrs.has('hidden')).toBe(true);
  });

  it('hangs from the start corner of its button while the menu fits, and from the end corner where it would pass the edge', async () => {
    const r = await mount();
    listBtn(r).box = { left: 100, top: 60, width: 110, height: 32 };
    list(r).box = { left: 0, top: 0, width: 336, height: 120 };
    await press(listBtn(r));
    expect(list(r).getAttribute('data-align')).toBe('start');
    await press(listBtn(r));
    listBtn(r).box = { left: 800, top: 60, width: 110, height: 32 };
    await press(listBtn(r));
    expect(list(r).getAttribute('data-align')).toBe('end');
  });
});

describe('the Save case name box hangs from the Save case button', () => {
  it('the button and the name box share one anchor, the name box is the shared box, and the pointer is drawn only while it is open', async () => {
    const r = await mount();
    const anchor = anchorOf(saveBtn(r));
    expect(anchor.className.split(/\s+/)).toContain('hang');
    expect(nameBox(r)).toBeUndefined();
    expect(tipOf(anchor)).toBeUndefined();
    await press(saveBtn(r));
    expect(nameBox(r)!.parentNode).toBe(anchor);
    expect(nameBox(r)!.className.split(/\s+/)).toContain('hang-box');
    expect(tipOf(anchor)!.getAttribute('aria-hidden')).toBe('true');
    await act(async () => { r.byAttr('data-control', 'case-name-cancel')[0]!.click(); await vi.advanceTimersByTimeAsync(2); });
    expect(nameBox(r)).toBeUndefined();
    expect(tipOf(anchor)).toBeUndefined();
  });

  it('hangs from the start corner of Save case while the name box fits, and from the end corner where it would pass the edge', async () => {
    // the name box is only drawn once Save case is pressed, so the fake DOM gives it its width from here
    const real = FakeElement.prototype.getBoundingClientRect;
    FakeElement.prototype.getBoundingClientRect = function (this: FakeElement) { return this.className.includes('explore-save-namebox') ? { left: 0, top: 0, width: 420, height: 60 } : real.call(this); };
    try {
      const r = await mount();
      saveBtn(r).box = { left: 100, top: 60, width: 100, height: 32 };
      await press(saveBtn(r));
      expect(nameBox(r)!.getAttribute('data-align')).toBe('start');
      await press(r.byAttr('data-control', 'case-name-cancel')[0]!);
      saveBtn(r).box = { left: 800, top: 60, width: 100, height: 32 };
      await press(saveBtn(r));
      expect(nameBox(r)!.getAttribute('data-align')).toBe('end');
    } finally {
      FakeElement.prototype.getBoundingClientRect = real;
    }
  });
});
