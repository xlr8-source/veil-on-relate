// AI-T1b: the locks and the comforts of the 429 cooldown (review follow-ups SHOULD-1..3, NIT-1..2 of AI-T1). The panel is driven on a small
// backend whose first answer carries `cooldown` (what the hosted door gives for a 429) and a card with a run action; the cooldown itself
// is AI-T1's (hostedChat.test.tsx plays it through the real door).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend, ExploreStep } from '../backend/types';
import { NOTICE } from '../agent/strings';
import { parseUiPayload } from '../contracts/ui';
import { FakeElement } from '../genui/testdom';
import { exampleFiles } from '../testing/contracts';
import { S, busyWait } from './strings';
import { rig, type Rig } from './testrig';

const focusLog: FakeElement[] = [];
const doc = () => (globalThis as unknown as { document: { activeElement?: unknown } }).document;
let current: Rig | null = null;
beforeEach(() => {
  focusLog.length = 0;
  (FakeElement.prototype as unknown as { focus: () => void }).focus = function (this: FakeElement) { focusLog.push(this); };
});
afterEach(async () => {
  await current?.dispose();
  current = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
});

const fixture = createFixtureBackend();
const tableExample = exampleFiles('ui').find((f) => f.name === 'table.json')!.data as Record<string, any>;
const RUN = { do: 'run', command: { op: 'view_owners', id: 'c:ZZ000501' } };

/** An answer with a ranked table whose first row runs a command, and `cooldown` seconds when given (a 429 as the hosted door's step carries it). */
async function stepWith(cooldown?: number): Promise<ExploreStep> {
  const s = await fixture.explore({ text: 'x' });
  const ui = structuredClone(tableExample);
  ui.components.find((c: any) => c.kind === 'table' && c.variant === 'ranked').rows[0].on_click = RUN;
  s.ui = parseUiPayload(ui);
  if (cooldown !== undefined) s.cooldown = cooldown;
  return s;
}
/** Step 1 is the 429 (cooldown 30), every later one a plain answer. */
async function backend429(): Promise<Backend> {
  const steps = [await stepWith(30), await stepWith()];
  let i = 0;
  return { ...fixture, explore: async () => structuredClone(steps[Math.min(i++, steps.length - 1)]!) };
}
const open = async (opts: Parameters<typeof rig>[0] = {}) => (current = await rig({ backend: await backend429(), ...opts }));
const field = (r: Rig) => r.root.byAttr('data-chat', 'field')[0]!;
const resting = (r: Rig) => field(r).getAttribute('aria-disabled') === 'true';
const announce = (r: Rig) => r.root.byAttr('data-chat', 'announce')[0]!.text;
const runRow = (r: Rig) => r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!;
/** A question from the field that the first step answers with a 429. */
async function send429(r: Rig, q = 'Who owns Quill Ltd?') {
  await r.type(q);
  await r.enter();
  await r.advance(500);
}

describe('SHOULD-1: while the panel cools down, nothing goes out by any other road', () => {
  it('a card run action does nothing during the cooldown and runs again once it is over', async () => {
    const r = await open();
    await send429(r);
    expect(resting(r)).toBe(true);
    expect(r.explore).toHaveBeenCalledTimes(1);
    runRow(r).click();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    await r.advance(31_000);
    expect(resting(r)).toBe(false);
    runRow(r).click();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(2);
    expect(r.explore).toHaveBeenLastCalledWith({ command: RUN.command });
  });

  it('a question handed to the panel during the cooldown (initialAsk goes through ask) is not sent', async () => {
    const r = await open();
    await send429(r);
    expect(resting(r)).toBe(true);
    await r.setProps({ initialAsk: 'Who controls Brindle Mill Foods Ltd?' });
    await r.advance(500);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
  });
});

describe('SHOULD-3: a 429 keeps the typed question, and the locked field shows the countdown, not the text', () => {
  it('a field send that gets a 429 keeps its text: the locked field shows the countdown, the unlocked one has the question back', async () => {
    const r = await open();
    await r.type('  Who owns Quill Ltd?  ');
    await r.press('send');
    expect(r.field().value).toBe('');
    await r.advance(500);
    expect(resting(r)).toBe(true);
    expect(r.field().value).toBe('');
    expect(r.field().getAttribute('placeholder')).toBe(busyWait(30));
    await r.advance(31_000);
    expect(resting(r)).toBe(false);
    expect(r.field().value).toBe('  Who owns Quill Ltd?  ');
    expect(r.explore).toHaveBeenCalledTimes(1);
  });

  it('a chip send that gets a 429 over half-typed text: the countdown shows (not the text), and the text is there after the unlock', async () => {
    const r = await open();
    await r.type('half typed');
    r.root.byAttr('data-chat', 'chip')[0]!.click();
    await r.advance(500);
    expect(resting(r)).toBe(true);
    expect(r.field().value).toBe('');
    expect(r.field().getAttribute('placeholder')).toBe(busyWait(30));
    await r.advance(31_000);
    expect(r.field().value).toBe('half typed');
  });

  it('a send that does not get a 429 still empties the field, as before', async () => {
    const r = await open({ backend: fixture });
    await r.type('Who owns Quill Ltd?');
    await r.enter();
    await r.advance(500);
    expect(resting(r)).toBe(false);
    expect(r.field().value).toBe('');
  });
});

describe('SHOULD-2: the focus comes back to the field when it unlocks', () => {
  it('the field gets the focus on the unlock when it is on nothing (the body), and not before', async () => {
    const r = await open();
    await send429(r);
    focusLog.length = 0;
    await r.advance(10_000);
    expect(focusLog).toEqual([]);
    await r.advance(21_000);
    expect(resting(r)).toBe(false);
    expect(focusLog).toEqual([r.field()]);
  });

  it('a disabled field the browser still names as the active one counts as lost focus too', async () => {
    const r = await open();
    await send429(r);
    doc().activeElement = r.field();
    focusLog.length = 0;
    await r.advance(31_000);
    expect(focusLog).toEqual([r.field()]);
  });

  it('a visitor who moved on (the focus is on another control) is not pulled back', async () => {
    const r = await open();
    await send429(r);
    doc().activeElement = r.root.byAttr('data-chat', 'send')[0]!;
    focusLog.length = 0;
    await r.advance(31_000);
    expect(resting(r)).toBe(false);
    expect(focusLog).toEqual([]);
  });

  it('a field that was never locked takes no focus from the panel', async () => {
    const r = await open({ backend: fixture });
    await r.type('q');
    await r.enter();
    await r.advance(5000);
    expect(focusLog).toEqual([]);
  });
});

describe('NIT-1: a screen reader hears the length of the wait once, at the start', () => {
  it('the live region names the seconds when the cooldown starts, does not change as it counts, and says "ask again now" at the end', async () => {
    const r = await open();
    await send429(r);
    const first = announce(r);
    expect(first).toContain('30 seconds');
    for (let i = 0; i < 5; i++) {
      await r.advance(1000);
      expect(announce(r)).toBe(first);
    }
    await r.advance(26_000);
    expect(announce(r)).toBe(S.busyDone);
  });
});

describe('NIT-2: the notice in the thread and the field use the same words for the wait', () => {
  it('the busy notice says "ask again" like the field (no "in a moment"), and promises no length', () => {
    expect(NOTICE.busy).toMatch(/ask again/i);
    expect(NOTICE.busy).not.toMatch(/moment|minute/i);
    expect(busyWait(30).toLowerCase()).toContain('ask again');
  });
});
