// BACK-951 (owner #951): the steps Back can take in the Trace pane, newest first, with a cap so a long session does not grow without end.
import { describe, expect, it } from 'vitest';
import { createBackSteps, type TraceView } from './traceBack';

const view = (subject: string | null): TraceView => ({ subject, focus: subject, step: 'focus', framing: null, pin: null, section: null });

describe('the Back steps of the Trace pane (#951)', () => {
  it('start empty, and give the views back newest first', () => {
    const steps = createBackSteps();
    expect(steps.size()).toBe(0);
    expect(steps.pop()).toBeNull();
    steps.push(view('c:A'));
    steps.push(view('c:B'));
    expect(steps.size()).toBe(2);
    expect(steps.pop()?.subject).toBe('c:B');
    expect(steps.pop()?.subject).toBe('c:A');
    expect(steps.pop()).toBeNull();
  });
  it('keep at most the cap: the oldest step goes first', () => {
    const steps = createBackSteps(3);
    for (const id of ['c:1', 'c:2', 'c:3', 'c:4']) steps.push(view(id));
    expect(steps.size()).toBe(3);
    expect([steps.pop(), steps.pop(), steps.pop(), steps.pop()].map((v) => v?.subject ?? null)).toEqual(['c:4', 'c:3', 'c:2', null]);
  });
  it('clear forgets every step (a store swap: those views belong to the other store)', () => {
    const steps = createBackSteps();
    steps.push(view('c:A'));
    steps.clear();
    expect(steps.size()).toBe(0);
    expect(steps.pop()).toBeNull();
  });
});
