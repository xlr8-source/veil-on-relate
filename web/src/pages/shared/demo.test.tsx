// useHealth and useHealthState (STEP3 S4, design sec 3 demo.tsx). The page reads the door's Health once, and also follows a door that can
// change it later (Backend.subscribe, the hosted door: a hard failure makes it replay_only for the rest of the page session). settled says
// whether Health has come or failed, so a question handed over waits for it (Explore.tsx). A door without subscribe is read as before.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend, Health } from '../../backend/types';
import { FakeElement, installDom } from '../../genui/testdom';
import { useHealth, useHealthState } from './demo';

let undo: (() => void) | null = null;
beforeEach(() => { vi.useFakeTimers(); undo = installDom(); });
afterEach(() => { vi.useRealTimers(); undo?.(); });

const H = (agent: Health['agent']): Health => ({ door: 'fixture', store: { sha: 'x', counts: {} }, agent, relate: '1.0.1' });

/** A door whose Health answers are released by hand (every pending one at once), and that can tell its subscribers a new one. */
function door() {
  const pending: ((x: Health | Error) => void)[] = [];
  const subs = new Set<(h: Health) => void>();
  const b: Backend = {
    ...createFixtureBackend(),
    health: () => new Promise<Health>((resolve, reject) => { pending.push((x) => (x instanceof Error ? reject(x) : resolve(x))); }),
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
  };
  return { b, release: (x: Health | Error) => pending.splice(0).forEach((f) => f(x)), tell: (x: Health) => subs.forEach((f) => f(x)), subs };
}

async function mount(b: Backend) {
  const states: { health: Health | null; settled: boolean }[] = [];
  const plain: (Health | null)[] = [];
  const Probe = () => { states.push(useHealthState(b)); plain.push(useHealth(b)); return null; };
  const root = new FakeElement('div', null);
  await act(async () => { render(h(Probe, {}), root as unknown as Element); await vi.advanceTimersByTimeAsync(0); });
  return { states, plain, last: () => states[states.length - 1]!, unmount: () => act(async () => { render(null, root as unknown as Element); }) };
}
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

describe('useHealthState and useHealth', () => {
  it('not settled until Health comes; then settled with it; a door that tells a new Health later is followed', async () => {
    const d = door();
    const m = await mount(d.b);
    expect(m.last()).toEqual({ health: null, settled: false });
    d.release(H('hosted'));
    await flush();
    expect(m.last()).toEqual({ health: H('hosted'), settled: true });
    d.tell(H('replay_only'));
    await flush();
    expect(m.last()).toEqual({ health: H('replay_only'), settled: true });
    expect(m.plain[m.plain.length - 1]).toEqual(H('replay_only'));
  });

  it('a Health that failed is settled with none (the safe wording); unmounting ends the subscription', async () => {
    const d = door();
    const m = await mount(d.b);
    d.release(new Error('no door'));
    await flush();
    expect(m.last()).toEqual({ health: null, settled: true });
    expect(d.subs.size).toBe(2);                                       // the two hooks
    await m.unmount();
    expect(d.subs.size).toBe(0);
  });

  it('a Health told before the first answer lands is never overwritten by that slower first answer', async () => {
    const d = door();
    const m = await mount(d.b);
    d.tell(H('replay_only'));
    await flush();
    d.release(H('hosted'));
    await flush();
    expect(m.last()).toEqual({ health: H('replay_only'), settled: true });
  });

  it('a door without subscribe (the fixture door) is read once, as before', async () => {
    const b = createFixtureBackend();
    const health = vi.spyOn(b, 'health');
    const m = await mount(b);
    await flush();
    expect(m.last()).toEqual({ health: await createFixtureBackend().health(), settled: true });
    expect(health).toHaveBeenCalledTimes(2);                           // once per hook
  });
});
