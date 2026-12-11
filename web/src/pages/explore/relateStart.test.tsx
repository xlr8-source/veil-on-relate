// R1 W3 (RELATE-DESIGN sec 1.2): Explore asks for Relate in this tab after its first paint, on the demo dataset, through the shared hook
// (which applies shouldAutoStart: never with Save-Data or under 4 GB). The local app never does: its door runs Relate itself.
// R2 W5b flipped RELATE_TAB_WIRED; what the page then says is proved in exploreTab.test.tsx. This only proves the call is made, and with what.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

const calls = vi.hoisted(() => ({ auto: [] as [string, string][] }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', null); },
}));
vi.mock('../../core/relate', async (orig) => ({
  ...(await orig<typeof import('../../core/relate')>()),
  useRelateAutoStart: (route: string, ds: string) => { calls.auto.push([route, ds]); },
}));

const { Explore } = await import('./Explore');
const { RELATE_TAB_WIRED } = await import('../../core/relate');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  calls.auto.length = 0;
  Object.assign(globalThis.window, { history: { replaceState() {} } });
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

describe('Explore asks for Relate in this tab', () => {
  it('on every render it asks with route explore and the demo dataset (the hook decides; the words it earns are exploreTab.test.tsx\'s)', async () => {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(5);
    });
    expect(calls.auto.length).toBeGreaterThan(0);
    expect(new Set(calls.auto.map((c) => c.join(' ')))).toEqual(new Set(['explore demo']));
    expect(RELATE_TAB_WIRED).toBe(true);
  });
  it('the local app asks with route local, which never starts Relate in the tab (R1 W3 fix1, review SHOULD-4)', async () => {
    vi.resetModules();
    vi.doMock('../../app/target', () => ({ TARGET: 'local', IS_LOCAL: true, isPagesBuild: () => false }));
    try {
      const { render } = await import('preact');
      const { Explore: LocalExplore } = await import('./Explore');
      const { BackendContext: Ctx } = await import('../../app/context');
      const { createFixtureBackend: backend } = await import('../../backend/fixture');
      root = new FakeElement('div', null);
      await act(async () => {
        render(h(Ctx.Provider, { value: backend() }, h(LocalExplore, { speech: null })), root as unknown as Element);
        await vi.advanceTimersByTimeAsync(5);
      });
      expect(calls.auto.length).toBeGreaterThan(0);
      expect(new Set(calls.auto.map((c) => c.join(' ')))).toEqual(new Set(['local demo']));
    } finally {
      vi.doUnmock('../../app/target');
    }
  });
});
