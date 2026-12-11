// The Landing hands a question to Explore through the address (#/explore?ask=...). It is consumed once: after it is asked, the address is
// plain #/explore, so Back, reload or a second visit to the page never asks it again (on a live door that would spend allowance).
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/shell';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => { useEffect(() => { p.onView?.(graphDouble()); }, []); return h('div', { 'data-testid': 'graph-panel' }); },
}));

let undo: (() => void) | null = null;
let hash = '';
// What the router reads from location. A real replaceState changes the address bar but fires no hashchange, so the page does not see it until
// the next visit: the getter keeps what the page loaded with.
let seen = '';
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  hash = '#/explore?ask=Who%20controls%20Brindle%20Mill%20Foods%20Ltd%3F';
  const win = globalThis.window as unknown as Record<string, unknown>;
  Object.defineProperty(win, 'location', { configurable: true, get: () => ({ hash: seen }) });
  Object.assign(win, {
    addEventListener() {}, removeEventListener() {},
    history: { replaceState: (_s: unknown, _t: string, url: string) => { hash = url; } },
  });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = () => {};
});
afterEach(() => {
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function visit(backend = createFixtureBackend()): Promise<FakeElement> {
  seen = hash;
  const root = new FakeElement('div', null);
  await act(async () => {
    render(h(App, { backend }), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(700);
  });
  // the recorded questions arrive after the first paint, and the hand-over waits for them: let that render and its effects settle
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  return root;
}

describe('the question in the address is asked once', () => {
  it('the first visit asks it and clears it from the address; a reload or Back to the same page does not ask again', async () => {
    const backend = createFixtureBackend();
    const explore = vi.spyOn(backend, 'explore');
    const replay = vi.spyOn(backend, 'replay');
    const first = await visit(backend);
    // M2: the fixture door has no AI, so the hand-over of a recorded question plays that replay; explore() is never called
    expect(replay).toHaveBeenCalledTimes(1);
    expect(explore).not.toHaveBeenCalled();
    expect(hash).toBe('#/explore');
    expect(first.text).toContain('Who controls Brindle Mill Foods Ltd?');
    await act(async () => { render(null, first as unknown as Element); });
    const again = await visit(backend);
    expect(replay).toHaveBeenCalledTimes(1);
    expect(again.byAttr('data-chat', 'turn').length).toBe(0);
    await act(async () => { render(null, again as unknown as Element); });
  });
});
