// hooks.ts in the fake DOM: useRelateTab follows the runtime, useRelateRunner is non-null only when ready, useRelateAutoStart starts after the
// first paint only where shouldAutoStart allows, cancels on unmount, and never closes the shared runtime.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeElement, installDom } from '../../genui/testdom';
import type { DatasetId } from '../../data/datasets';
import { connect } from './client';
import { DESCRIPTOR, FakeHub } from './fakeWorker.testutil';
import { makeHooks } from './hooks';
import { createRegistry, type AutoStartEnv, type Scheduler } from './runtime';
import type { RelateRunner, TabState } from './runner';

let undo: (() => void) | null = null;
let hub: FakeHub;
let env: AutoStartEnv;
let idle: (() => void)[];
let cancelled: number;
const sched: Scheduler = { requestIdleCallback: (f) => idle.push(f), cancelIdleCallback: () => { cancelled++; }, setTimeout, clearTimeout };
const settle = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

beforeEach(() => {
  undo = installDom();
  hub = new FakeHub();
  env = { saveData: false, deviceMemory: null };
  idle = [];
  cancelled = 0;
});
afterEach(() => { undo?.(); undo = null; });

function setup() {
  const reg = createRegistry({ supported: () => true, load: async () => ({ connect: (ds, on) => connect(ds, on, { spawn: hub.spawn, fetchJson: async () => DESCRIPTOR, dataBase: 'http://127.0.0.1:4990/data/' }) }) });
  const hooks = makeHooks({ get: reg.get, env: () => env, scheduler: sched });
  const seen: { tab: TabState; runner: RelateRunner | null }[] = [];
  function Probe({ route, ds }: { route: string; ds: DatasetId }) {
    hooks.useRelateAutoStart(route, ds);
    seen.push({ tab: hooks.useRelateTab(ds), runner: hooks.useRelateRunner(ds) });
    return null;
  }
  return { reg, seen, Probe };
}

describe('the hooks', () => {
  it('Explore: nothing starts at render; the idle callback starts it; the state and the runner follow; unmount does not close it', async () => {
    const { reg, seen, Probe } = setup();
    const root = new FakeElement('div', null);
    await act(() => { render(<Probe route="explore" ds="demo" />, root as unknown as Element); });
    expect(seen.at(-1)).toEqual({ tab: { s: 'off' }, runner: null });
    expect(hub.workers.length).toBe(0);
    expect(idle.length).toBe(1);
    await act(async () => { idle[0]!(); await settle(); });
    expect(seen.at(-1)!.tab.s).toBe('loading');
    expect(seen.at(-1)!.runner).toBeNull();
    await act(() => { hub.last.ready(); });
    expect(seen.at(-1)!.tab.s).toBe('ready');
    expect(seen.at(-1)!.runner).toBe(reg.get('demo').runner());
    await act(() => { render(null, root as unknown as Element); });
    expect(reg.get('demo').state().s).toBe('ready');
    expect(hub.last.posted.some((m) => m.op === 'close')).toBe(false);
  });
  it('no auto-start on Built on Relate, on Home before its example is in view (route off), with Save-Data, or under 4 GB: no idle callback, no worker', async () => {
    const cases: [string, AutoStartEnv][] = [
      ['off', { saveData: false, deviceMemory: 8 }], ['relate', { saveData: false, deviceMemory: 8 }],
      ['explore', { saveData: true, deviceMemory: 8 }], ['explore', { saveData: false, deviceMemory: 2 }],
      ['landing', { saveData: true, deviceMemory: 8 }], ['landing', { saveData: false, deviceMemory: 2 }],
    ];
    for (const [route, e] of cases) {
      env = e;
      const { seen, Probe } = setup();
      const root = new FakeElement('div', null);
      await act(() => { render(<Probe route={route} ds="demo" />, root as unknown as Element); });
      await act(() => { render(null, root as unknown as Element); });
      expect(idle.length, `${route} ${JSON.stringify(e)}`).toBe(0);
      expect(seen.every((s) => s.tab.s === 'off')).toBe(true);
    }
    expect(hub.workers.length).toBe(0);
  });
  it('R1 S6: Home with its example in view (route landing) starts after the first paint like Explore, and a switch from off to landing starts it then', async () => {
    const { reg, seen, Probe } = setup();
    const root = new FakeElement('div', null);
    await act(() => { render(<Probe route="off" ds="demo" />, root as unknown as Element); });
    expect(idle.length).toBe(0);
    await act(() => { render(<Probe route="landing" ds="demo" />, root as unknown as Element); });
    expect(idle.length).toBe(1);
    expect(hub.workers.length).toBe(0);
    await act(async () => { idle[0]!(); await settle(); });
    expect(seen.at(-1)!.tab.s).toBe('loading');
    await act(() => { hub.last.ready(); });
    expect(reg.get('demo').state().s).toBe('ready');
    await act(() => { render(null, root as unknown as Element); });
  });
  it('unmount before the idle callback cancels the start', async () => {
    const { Probe } = setup();
    const root = new FakeElement('div', null);
    await act(() => { render(<Probe route="explore" ds="demo" />, root as unknown as Element); });
    await act(() => { render(null, root as unknown as Element); });
    expect(cancelled).toBe(1);
  });
  it('a second page part on the same dataset sees the same runtime state (one runtime per dataset)', async () => {
    const { reg, seen, Probe } = setup();
    reg.get('demo').start();
    await settle();
    hub.last.ready();
    const root = new FakeElement('div', null);
    await act(() => { render(<Probe route="company" ds="demo" />, root as unknown as Element); });
    expect(seen.at(-1)!.tab.s).toBe('ready');
    expect(hub.workers.length).toBe(1);
  });
});
