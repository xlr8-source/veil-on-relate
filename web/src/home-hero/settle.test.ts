// The loader waits for the page to load, paint and go idle before it fetches the live engine, so the first paint never waits for it.
import { describe, expect, it } from 'vitest';
import { whenSettled, type SettleEnv } from './settle';

function fakeEnv() {
  const order: string[] = [];
  const pending: Record<string, (() => void) | null> = { load: null, paint: null, idle: null };
  const cancelled: string[] = [];
  const env: SettleEnv = {
    onLoad: (fn) => { pending['load'] = fn; return () => { cancelled.push('load'); pending['load'] = null; }; },
    afterPaint: (fn) => { pending['paint'] = fn; return () => { cancelled.push('paint'); pending['paint'] = null; }; },
    idle: (fn) => { pending['idle'] = fn; return () => { cancelled.push('idle'); pending['idle'] = null; }; },
  };
  return { env, order, pending, cancelled };
}

describe('whenSettled', () => {
  it('runs the callback only after load, then a paint, then idle, in that order', () => {
    const f = fakeEnv();
    whenSettled(() => f.order.push('go'), f.env);
    expect(f.order).toEqual([]);
    f.pending['load']!();
    expect(f.order).toEqual([]);
    f.pending['paint']!();
    expect(f.order).toEqual([]);
    f.pending['idle']!();
    expect(f.order).toEqual(['go']);
  });
  it('cancels whichever step is waiting, and never runs the callback after', () => {
    const f = fakeEnv();
    const cancel = whenSettled(() => f.order.push('go'), f.env);
    f.pending['load']!();
    cancel();
    expect(f.cancelled).toContain('paint');
    expect(f.order).toEqual([]);
  });
  it('runs at most once', () => {
    const f = fakeEnv();
    whenSettled(() => f.order.push('go'), f.env);
    f.pending['load']!(); f.pending['paint']!();
    const idle = f.pending['idle']!;
    idle(); idle();
    expect(f.order).toEqual(['go']);
  });
});
