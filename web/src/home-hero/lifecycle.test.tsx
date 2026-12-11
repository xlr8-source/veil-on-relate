// The hero's life on the page: nothing starts before the page settles, nothing starts when it must not, and unmount stops everything.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom, tick } from '../genui/testdom';

const settled: (() => void)[] = [];
const cancel = vi.fn();
const stop = vi.fn();
const mounts: { host: unknown; onLive: () => void }[] = [];
vi.mock('./settle', () => ({ whenSettled: (fn: () => void) => { settled.push(fn); return cancel; } }));
vi.mock('./start', () => ({ mountHero: (o: { host: unknown; onLive: () => void }) => { mounts.push(o); return stop; } }));

const { HomeHero } = await import('./HomeHero');

let undo: (() => void) | null = null;
beforeEach(() => { settled.length = 0; mounts.length = 0; cancel.mockClear(); stop.mockClear(); undo = installDom(); });
afterEach(() => { undo?.(); undo = null; });

async function show(props: Record<string, unknown> = {}): Promise<FakeElement> {
  const root = new FakeElement('div', null);
  await act(() => { render(<HomeHero {...(props as object)} />, root as unknown as Element); });
  await tick(1);
  return root;
}
const unmount = async (root: FakeElement) => { await act(() => { render(null, root as unknown as Element); }); await tick(1); };
const rootState = (root: FakeElement) => root.byAttr('data-hero')[0]!.getAttribute('data-hero');

describe('starting', () => {
  it('waits for the page to settle before it fetches the engine, and starts it on the stage element', async () => {
    const root = await show();
    expect(settled.length).toBe(1);
    expect(mounts.length).toBe(0);
    settled[0]!();
    await tick(5);
    expect(mounts.length).toBe(1);
    expect((mounts[0]!.host as FakeElement).className).toBe('hh-stage');
  });
  it('is a still until the engine reports its first frame, then live', async () => {
    const root = await show();
    settled[0]!();
    await tick(5);
    expect(rootState(root)).toBe('still');
    await act(() => { mounts[0]!.onLive(); });
    expect(rootState(root)).toBe('live');
  });
  it('never starts when the page asks for the still alone (live false)', async () => {
    await show({ live: false });
    expect(settled.length).toBe(0);
  });
  it('never starts in forced colours: the still stays', async () => {
    const g = globalThis as unknown as { window: { matchMedia: (q: string) => { matches: boolean } } };
    g.window.matchMedia = (q: string) => ({ matches: q.includes('forced-colors') });
    await show();
    expect(settled.length).toBe(0);
  });
});

describe('stopping', () => {
  it('unmount cancels a start still waiting for the page and stops a running engine', async () => {
    const root = await show();
    settled[0]!();
    await tick(5);
    await unmount(root);
    expect(cancel).toHaveBeenCalled();
    expect(stop).toHaveBeenCalledTimes(1);
  });
  it('an engine that arrives after unmount is never started', async () => {
    const root = await show();
    await unmount(root);
    settled[0]!();
    await tick(5);
    expect(mounts.length).toBe(0);
  });
  it('switching live off stops the engine and puts the still back', async () => {
    const root = await show();
    settled[0]!();
    await tick(5);
    await act(() => { mounts[0]!.onLive(); });
    await act(() => { render(<HomeHero live={false} />, root as unknown as Element); });
    await tick(1);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(rootState(root)).toBe('still');
  });
});
