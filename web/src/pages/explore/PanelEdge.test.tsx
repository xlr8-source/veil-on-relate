// OWNER-1025 (owner #1025): the side panel's edge as a component, in the fake DOM. The fake has no layout, so the page's and the panel's boxes are set here, and the panel's width follows the
// --panel-w the edge writes (as the grid would). Real widths, the cursor and the graph are measured in a browser (e2e/owner-1025.spec.mjs).
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../../genui/testdom';
import { WIDTH_KEY } from './panelWidth';
import { PanelEdge } from './PanelEdge';

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let stacked = false;
const store = new Map<string, string>();
let page: FakeElement;
let panel: FakeElement;
const DEFAULT = 360;

beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  store.clear();
  stacked = false;
  (globalThis as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: q.includes('900px') ? stacked : false, media: q, addEventListener() {}, removeEventListener() {} });
  (globalThis as { cancelAnimationFrame: unknown }).cancelAnimationFrame = (id: number) => clearTimeout(id);
  (globalThis as { getComputedStyle: unknown }).getComputedStyle = () => ({ paddingLeft: '16px', paddingRight: '16px', fontSize: '16px' });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } } });
  page = new FakeElement('main', null);
  panel = new FakeElement('aside', null);
  // a 1440 window: the page is 1440 wide with 16 px each side, so the grid is 1408; the panel is as wide as the page's --panel-w says, else the default
  page.box = { left: 0, top: 0, width: 1440, height: 900 };
  Object.defineProperty(panel, 'box', { value: { get width() { return parseFloat(String((page.style as Record<string, string>)['--panel-w'] ?? '')) || DEFAULT; }, left: 0, top: 0, height: 900 } });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  Reflect.deleteProperty(globalThis, 'sessionStorage');
  Reflect.deleteProperty(globalThis, 'getComputedStyle');
  Reflect.deleteProperty(globalThis, 'cancelAnimationFrame');
  vi.useRealTimers();
  undo?.();
});

async function mount(open = true): Promise<FakeElement | undefined> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(PanelEdge, { page: { current: page as unknown as HTMLElement }, panel: { current: panel as unknown as HTMLElement }, open }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); });
  return root.byAttr('role', 'separator')[0];
}
const val = (e: FakeElement, name: string) => Number(e.getAttribute(name));
const key = async (e: FakeElement, k: string) => { let ev!: ReturnType<FakeElement['key']>; await act(async () => { ev = e.key(k); await vi.advanceTimersByTimeAsync(5); }); return ev; };
const panelPx = () => String((page.style as Record<string, string>)['--panel-w']);

describe('the edge is a separator with its value', () => {
  it('is a vertical separator that Tab reaches, named, with the limits and the width now; no icon, grip or button inside', async () => {
    const e = (await mount())!;
    expect(e.getAttribute('role')).toBe('separator');
    expect(e.getAttribute('aria-orientation')).toBe('vertical');
    expect(e.getAttribute('tabindex')).toBe('0');
    expect(e.getAttribute('aria-label')).toBe('Resize the side panel');
    expect(val(e, 'aria-valuemin')).toBe(336);
    expect(val(e, 'aria-valuemax')).toBe(768);
    expect(val(e, 'aria-valuenow')).toBe(DEFAULT);
    expect(e.childNodes).toHaveLength(0);
    expect(e.text).toBe('');
    expect(panelPx()).toBe('undefined'); // nothing written: the CSS default stands
  });

  it('is not drawn in the stacked layout (900 px and under) or while the panel is closed', async () => {
    stacked = true;
    expect(await mount()).toBeUndefined();
    stacked = false;
    expect(await mount(false)).toBeUndefined();
  });
});

describe('the keys', () => {
  it('Left widens by 16 px, writes the width on the page, and keeps it for this tab', async () => {
    const e = (await mount())!;
    const ev = await key(e, 'ArrowLeft');
    expect(ev.defaultPrevented).toBe(true);
    expect(panelPx()).toBe('376px');
    expect(val(e, 'aria-valuenow')).toBe(376);
    expect(store.get(WIDTH_KEY)).toBe('376');
    await key(e, 'ArrowLeft');
    expect(panelPx()).toBe('392px');
  });

  it('Right narrows by 16 px and stops at the smallest', async () => {
    const e = (await mount())!;
    await key(e, 'ArrowRight');
    expect(panelPx()).toBe('344px');
    await key(e, 'ArrowRight');
    expect(panelPx()).toBe('336px');
    await key(e, 'ArrowRight');
    expect(panelPx()).toBe('336px');
    expect(val(e, 'aria-valuenow')).toBe(336);
  });

  it('Left stops at the largest', async () => {
    store.set(WIDTH_KEY, '760');
    const e = (await mount())!;
    expect(panelPx()).toBe('760px');
    await key(e, 'ArrowLeft');
    await key(e, 'ArrowLeft');
    expect(panelPx()).toBe('768px');
  });

  it('Home goes back to the default: the width is no longer written and nothing is kept', async () => {
    const e = (await mount())!;
    await key(e, 'ArrowLeft');
    await key(e, 'ArrowLeft');
    await key(e, 'Home');
    expect(panelPx()).toBe('undefined');
    expect(store.has(WIDTH_KEY)).toBe(false);
    expect(val(e, 'aria-valuenow')).toBe(DEFAULT);
  });

  it('other keys are left alone (Tab, arrows up and down, letters)', async () => {
    const e = (await mount())!;
    for (const k of ['Tab', 'ArrowUp', 'ArrowDown', 'a', 'Enter', 'Escape']) expect((await key(e, k)).defaultPrevented).toBe(false);
    expect(panelPx()).toBe('undefined');
  });
});

describe('the width kept for this tab', () => {
  it('goes on at once when the page opens, held inside the limits', async () => {
    store.set(WIDTH_KEY, '500');
    const e = (await mount())!;
    expect(panelPx()).toBe('500px');
    expect(val(e, 'aria-valuenow')).toBe(500);
  });

  it('a kept width the window can no longer hold is drawn smaller, and comes back when the window grows', async () => {
    store.set(WIDTH_KEY, '700');
    const e = (await mount())!;
    page.box = { left: 0, top: 0, width: 1100, height: 900 }; // grid 1068: the most is 540
    await act(async () => { window.dispatchEvent(new Event('resize')); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('540px');
    expect(val(e, 'aria-valuemax')).toBe(540);
    page.box = { left: 0, top: 0, width: 1440, height: 900 };
    await act(async () => { window.dispatchEvent(new Event('resize')); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('700px');
    expect(store.get(WIDTH_KEY)).toBe('700'); // the window's limit never overwrote what was chosen
  });

  it('blocked storage changes nothing about how the edge works', async () => {
    const boom = () => { throw new Error('blocked'); };
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: boom, setItem: boom, removeItem: boom } });
    const e = (await mount())!;
    await key(e, 'ArrowLeft');
    expect(panelPx()).toBe('376px');
  });
});

describe('a layout that has not followed the last change yet', () => {
  it('keys pressed one after the other each add a step, even when the box measured is still the old one (prefers-reduced-motion keeps a width change for one frame)', async () => {
    const e = (await mount())!;
    const before = Object.getOwnPropertyDescriptor(panel, 'box')!;
    Object.defineProperty(panel, 'box', { configurable: true, value: { width: DEFAULT, left: 0, top: 0, height: 900 } }); // the panel is still 360 wide whatever the page says
    await key(e, 'ArrowLeft');
    await key(e, 'ArrowLeft');
    await key(e, 'ArrowLeft');
    expect(panelPx()).toBe('408px');
    Object.defineProperty(panel, 'box', before);
  });

  it('a drag that starts before the layout followed starts from the width drawn', async () => {
    const e = (await mount())!;
    await key(e, 'ArrowLeft'); // 376 drawn
    Object.defineProperty(panel, 'box', { configurable: true, value: { width: DEFAULT, left: 0, top: 0, height: 900 } });
    await act(async () => { e.fire('pointerdown', { button: 0, isPrimary: true, pointerId: 1, clientX: 1000 }); e.fire('pointermove', { button: 0, isPrimary: true, pointerId: 1, clientX: 950 }); await vi.advanceTimersByTimeAsync(5); e.fire('pointerup', { button: 0, isPrimary: true, pointerId: 1, clientX: 950 }); });
    expect(panelPx()).toBe('426px');
  });
});

describe('the drag', () => {
  const pointer = (e: FakeElement, type: string, x: number) => e.fire(type, { button: 0, isPrimary: true, pointerId: 1, clientX: x });

  it('dragging left widens, with the page marked while it runs; letting go keeps the width', async () => {
    const e = (await mount())!;
    await act(async () => { pointer(e, 'pointerdown', 1000); });
    expect(page.getAttribute('data-resizing')).toBe('');
    await act(async () => { pointer(e, 'pointermove', 900); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('460px');
    expect(store.has(WIDTH_KEY)).toBe(false); // not kept until the drag ends
    await act(async () => { pointer(e, 'pointerup', 900); await vi.advanceTimersByTimeAsync(5); });
    expect(page.getAttribute('data-resizing')).toBeNull();
    expect(store.get(WIDTH_KEY)).toBe('460');
    expect(val(e, 'aria-valuenow')).toBe(460);
  });

  it('the width is where the pointer was let go, even when the last move had not been seen', async () => {
    const e = (await mount())!;
    await act(async () => { pointer(e, 'pointerdown', 1000); pointer(e, 'pointermove', 950); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('410px');
    await act(async () => { pointer(e, 'pointerup', 900); await vi.advanceTimersByTimeAsync(5); }); // the move to 900 never arrived
    expect(panelPx()).toBe('460px');
    expect(store.get(WIDTH_KEY)).toBe('460');
  });

  it('dragging right narrows, and the limits hold at both ends', async () => {
    const e = (await mount())!;
    await act(async () => { pointer(e, 'pointerdown', 1000); });
    await act(async () => { pointer(e, 'pointermove', 1400); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('336px');
    await act(async () => { pointer(e, 'pointermove', 5); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('768px');
    await act(async () => { pointer(e, 'pointerup', 5); });
  });

  it('a press that does not move changes nothing and keeps nothing', async () => {
    const e = (await mount())!;
    await act(async () => { pointer(e, 'pointerdown', 1000); pointer(e, 'pointerup', 1000); await vi.advanceTimersByTimeAsync(5); });
    expect(panelPx()).toBe('undefined');
    expect(store.has(WIDTH_KEY)).toBe(false);
    expect(page.getAttribute('data-resizing')).toBeNull();
  });

  it('a cancelled drag ends the same way, and only the main button starts one', async () => {
    const e = (await mount())!;
    await act(async () => { e.fire('pointerdown', { button: 2, isPrimary: true, pointerId: 1, clientX: 1000 }); });
    expect(page.getAttribute('data-resizing')).toBeNull();
    await act(async () => { pointer(e, 'pointerdown', 1000); pointer(e, 'pointermove', 950); await vi.advanceTimersByTimeAsync(5); pointer(e, 'pointercancel', 950); });
    expect(page.getAttribute('data-resizing')).toBeNull();
    expect(store.get(WIDTH_KEY)).toBe('410');
  });
});
