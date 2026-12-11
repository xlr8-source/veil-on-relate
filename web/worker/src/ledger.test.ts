// The ledger (design sec 3 ledger.ts and budget.ts, sec 5; S2 fix round MUST-1, MUST-2, SHOULD-5): 50 questions per visitor per UTC
// day, the steps of a question (each used once, at most maxTries tries, the ceiling from the ledger's own count), the daily budget with
// reservations, low at 80 percent and exhausted at 100 percent, latches (key_bad for 15 minutes), older days deleted on write, one
// operation at a time; S2b: each turn's hold, settled by its own spend or charged when it runs out. The Durable Object runs here over
// a fake storage: no Cloudflare.
import { describe, expect, it } from 'vitest';
import type { DurableObjectNamespace, DurableObjectState } from './cf';
import { Budget, doLedger } from './budget';
import { EXPIRE_MAX, KEY_BAD_TTL_MS, Ledger, TURN_HOLD_MS, budgetLevel, memKV, memLedger, type BeginOp, type BeginResult, type LedgerPort } from './ledger';
import { fakeNamespace, fakeStorage } from './testkit';

const D1 = '2026-11-25';
const D2 = '2026-11-26';
const FP = 'fp-one';
const T0 = Date.UTC(2026, 10, 25, 12);
const QA = 'a'.repeat(32);
/** A new turn id for each begin, 32 hex as the door makes them (a new random one for each turn, S2b). */
let turns = 0;
const newTurn = (): string => (++turns).toString(16).padStart(32, '0');
const begin = (l: LedgerPort, visitor: string | null, day = D1, budgetMicro = 1_000_000, perDay = 50, keyFp = FP) =>
  l.begin({ day, nowMs: T0, visitor, perDay, budgetMicro, keyFp, question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 0, turn: newTurn() });
/** The turn of the last begin taken for each step (`<id>:<n>`): its settle names it, as the door's does. */
const stepTurn = new Map<string, string>();
/** A later turn's begin: step `n` of question `id`, reserving 100. */
const step = async (l: LedgerPort, id: string, n: number, over: Partial<BeginOp> = {}) => {
  const turn = over.turn ?? newTurn();
  const r = await l.begin({ day: D1, nowMs: T0, visitor: null, perDay: 50, budgetMicro: 1_000_000, keyFp: FP, question: { id, step: n }, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 100, ...over, turn });
  if (r.ok) stepTurn.set(`${id}:${n}`, turn);
  return r;
};
/** The spend after step `n`: `micro` charged, `reserveMicro` released by the turn that holds it, ok = answered. */
const settle = (l: LedgerPort, id: string, n: number, ok: boolean, micro = 50, reserveMicro = 100, day = D1) =>
  l.spend({ day, budgetMicro: 1_000_000, micro, reserveMicro, question: { id, step: n, ok }, ...(reserveMicro > 0 ? { turn: stepTurn.get(`${id}:${n}`) } : {}) });

describe('budgetLevel', () => {
  it('ok below 80 percent, low from 80 percent, exhausted from 100 percent (integers only); a zero budget is exhausted', () => {
    expect(budgetLevel(0, 1000)).toBe('ok');
    expect(budgetLevel(799, 1000)).toBe('ok');
    expect(budgetLevel(800, 1000)).toBe('low');
    expect(budgetLevel(999, 1000)).toBe('low');
    expect(budgetLevel(1000, 1000)).toBe('exhausted');
    expect(budgetLevel(5000, 1000)).toBe('exhausted');
    expect(budgetLevel(0, 0)).toBe('exhausted');
  });
});

describe('Ledger: questions per visitor per day', () => {
  it('takes questions 1..50, refuses the 51st with daily_cap, other visitors keep theirs, the next day starts again', async () => {
    const l = memLedger();
    for (let i = 1; i <= 50; i++) expect(await begin(l, 'v-a')).toEqual({ ok: true, day: D1, used: i, cap: 50 });
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'daily_cap' });
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'daily_cap' });
    expect(await begin(l, 'v-b')).toEqual({ ok: true, day: D1, used: 1, cap: 50 });
    expect(await begin(l, 'v-a', D2)).toEqual({ ok: true, day: D2, used: 1, cap: 50 });
  });

  it('a later turn (no visitor) counts nothing and only checks the budget and latches', async () => {
    const l = memLedger();
    expect(await begin(l, null)).toEqual({ ok: true, day: D1, used: null, cap: 50 });
    expect(await begin(l, 'v-a')).toEqual({ ok: true, day: D1, used: 1, cap: 50 });
  });

  it('deletes older days on write: day 2 holds no visitor of day 1, and a late day-1 request never rolls the day back', async () => {
    const kv = memKV();
    const l = new Ledger(kv);
    await begin(l, 'v-a');
    await begin(l, 'v-b');
    await l.spend({ day: D1, micro: 700, budgetMicro: 1000, reserveMicro: 0, question: null });
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith('v:'))).toHaveLength(2);
    await begin(l, 'v-c', D2, 1000);
    const keys = Object.keys(kv.dump());
    expect(keys.filter((k) => k.startsWith('v:'))).toHaveLength(1);
    expect(kv.dump().day).toBe(D2);
    expect(kv.dump().spent).toBe(0);
    await begin(l, 'v-d', D1, 1000);              // a request stamped just before midnight
    expect(kv.dump().day).toBe(D2);
  });
});

describe('Ledger: the daily budget', () => {
  it('adds spend; ok -> low at 80 percent -> exhausted at 100 percent; exhausted refuses every new call, counted or not', async () => {
    const l = memLedger();
    const st = (budgetMicro = 1000) => l.state({ day: D1, nowMs: T0, budgetMicro, keyFp: FP, reserveMicro: 0 });
    expect((await st()).budget).toBe('ok');
    expect((await l.spend({ day: D1, micro: 799, budgetMicro: 1000, reserveMicro: 0, question: null })).budget).toBe('ok');
    expect((await l.spend({ day: D1, micro: 1, budgetMicro: 1000, reserveMicro: 0, question: null })).budget).toBe('low');
    expect(await begin(l, 'v-a', D1, 1000)).toMatchObject({ ok: true });
    expect((await l.spend({ day: D1, micro: 200, budgetMicro: 1000, reserveMicro: 0, question: null })).budget).toBe('exhausted');
    expect(await begin(l, 'v-a', D1, 1000)).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await begin(l, null, D1, 1000)).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await begin(l, 'v-new', D1, 1000)).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await begin(l, 'v-a', D2, 1000)).toEqual({ ok: true, day: D2, used: 1, cap: 50 }); // a new day, a new budget
  });

  it('the exhausted check comes before the visitor count, so a refused question is not counted', async () => {
    const l = memLedger();
    await l.spend({ day: D1, micro: 1000, budgetMicro: 1000, reserveMicro: 0, question: null });
    await begin(l, 'v-a', D1, 1000);
    expect(await begin(l, 'v-a', D1, 2000)).toEqual({ ok: true, day: D1, used: 1, cap: 50 });
  });

  it('refuses a spend that is not a non-negative safe integer', async () => {
    const l = memLedger();
    for (const micro of [-1, 1.5, Number.NaN]) await expect(l.spend({ day: D1, micro, budgetMicro: 1000, reserveMicro: 0, question: null })).rejects.toThrow(RangeError);
  });
});

describe('Ledger: latches', () => {
  it('key_bad holds for that key only: another key fingerprint is not latched', async () => {
    const l = memLedger();
    await l.latch({ kind: 'key_bad', day: D1, nowMs: T0, keyFp: FP });
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'upstream_auth' });
    expect((await l.state({ day: D2, nowMs: T0, budgetMicro: 1000, keyFp: FP, reserveMicro: 0 })).key_bad).toBe(true);
    expect(await begin(l, 'v-a', D1, 1_000_000, 50, 'fp-two')).toEqual({ ok: true, day: D2, used: 1, cap: 50 }); // the day rolled to D2 above
    expect((await l.state({ day: D1, nowMs: T0, budgetMicro: 1000, keyFp: 'fp-two', reserveMicro: 0 })).key_bad).toBe(false);
  });

  it('credit holds for the rest of the UTC day, then one more try is allowed', async () => {
    const l = memLedger();
    await l.latch({ kind: 'credit', day: D1, nowMs: T0, keyFp: FP });
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await l.state({ day: D1, nowMs: T0, budgetMicro: 1000, keyFp: FP, reserveMicro: 0 })).toEqual({ budget: 'ok', key_bad: false, credit_out: true });
    expect(await begin(l, 'v-a', D2)).toEqual({ ok: true, day: D2, used: 1, cap: 50 });
  });
});

// ---- the Durable Object over a fake storage (testkit fakeStorage, fakeNamespace) -------------------------------------------
describe('Budget Durable Object and its client', () => {
  it('runs the same ledger through the stub: counts, cap, spend, latch and state survive in storage', async () => {
    const storage = fakeStorage();
    const obj = new Budget({ storage } as unknown as DurableObjectState, {});
    const ns = fakeNamespace(obj);
    const l = doLedger(ns);
    for (let i = 1; i <= 50; i++) expect(await begin(l, 'v-a')).toEqual({ ok: true, day: D1, used: i, cap: 50 });
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'daily_cap' });
    expect((await l.spend({ day: D1, micro: 900, budgetMicro: 1000, reserveMicro: 0, question: null })).budget).toBe('low');
    await l.latch({ kind: 'credit', day: D1, nowMs: T0, keyFp: FP });
    expect(await l.state({ day: D1, nowMs: T0, budgetMicro: 1000, keyFp: FP, reserveMicro: 0 })).toEqual({ budget: 'low', key_bad: false, credit_out: true });
    expect(ns.names.every((n) => n === 'budget')).toBe(true);           // one global object
    const again = doLedger(fakeNamespace(new Budget({ storage } as unknown as DurableObjectState, {})));
    expect(await begin(again, 'v-a')).toEqual({ ok: false, code: 'budget_exhausted' }); // a fresh instance reads the same storage
  });

  it('runs the steps of a question through the stub: made by turn 1, step 2 taken once', async () => {
    const l = doLedger(fakeNamespace(new Budget({ storage: fakeStorage() } as unknown as DurableObjectState, {})));
    expect(await settle(l, QA, 1, true, 405, 0)).toEqual({ budget: 'ok', question_spent: 405 });
    expect(await step(l, QA, 2)).toEqual({ ok: true, day: D1, used: null, cap: 50 });
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });
  });

  it('deletes a big old day in batches of at most 128 keys', async () => {
    const storage = fakeStorage();
    const l = doLedger(fakeNamespace(new Budget({ storage } as unknown as DurableObjectState, {})));
    for (let i = 0; i < 300; i++) await begin(l, `v-${i}`);
    await begin(l, 'v-x', D2);
    expect([...storage.map.keys()].filter((k) => k.startsWith('v:'))).toHaveLength(1);
    expect(Math.max(...storage.deletes)).toBeLessThanOrEqual(128);
  });

  it('the fake storage keeps the storage API\'s limits, as a real object does: at most 128 pairs per put and 128 keys per delete (S2c)', async () => {
    const storage = fakeStorage();
    const pairs = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k:${i}`, i]));
    await expect(storage.put(pairs(129))).rejects.toThrow(/128/);
    expect(storage.map.size).toBe(0);                                  // a refused put writes nothing
    await storage.put(pairs(128));
    expect(storage.map.size).toBe(128);
    await expect(storage.delete(Object.keys(pairs(129)))).rejects.toThrow(/128/);
    expect(await storage.delete(Object.keys(pairs(128)))).toBe(128);
    expect([storage.puts, storage.deletes]).toEqual([[128], [128]]);    // the sizes of the calls it took
  });

  it('the object refuses an unknown or malformed operation with 400', async () => {
    const obj = new Budget({ storage: fakeStorage() } as unknown as DurableObjectState, {});
    const turn = 'c'.repeat(32);                                     // the door's turn ids: 32 hex (S2b)
    const okBegin = { op: 'begin', day: D1, nowMs: 1, visitor: null, perDay: 50, budgetMicro: 1, keyFp: 'x', question: { id: QA, step: 2 }, ceilingMicro: 1, maxTries: 2, reserveMicro: 1, turn };
    const okSpend = { op: 'spend', day: D1, micro: 1, budgetMicro: 1, reserveMicro: 1, question: { id: QA, step: 1, ok: true }, turn };
    expect((await obj.fetch(new Request('https://budget/op', { method: 'POST', body: JSON.stringify(okBegin) }))).status).toBe(200);
    expect((await obj.fetch(new Request('https://budget/op', { method: 'POST', body: JSON.stringify(okSpend) }))).status).toBe(200);
    const bad = [{ ...okBegin, question: { id: 'zz', step: 2 } }, { ...okBegin, question: { id: QA, step: 1 } }, { ...okBegin, reserveMicro: -1 },
      { ...okBegin, nowMs: undefined }, { ...okSpend, question: { id: QA, step: 1 } }, { ...okSpend, reserveMicro: 1.5 },
      { ...okBegin, turn: undefined }, { ...okBegin, turn: 'c'.repeat(31) }, { ...okBegin, turn: 'C'.repeat(32) }, { ...okSpend, turn: undefined }, { ...okSpend, turn: 7 },
      { op: 'state', day: D1, nowMs: 1, budgetMicro: 1, keyFp: 'x' }, { op: 'latch', day: D1, kind: 'key_bad', keyFp: 'x' }].map((o) => JSON.stringify(o));
    for (const body of ['not json', '{"op":"drop"}', '{"op":"spend","day":"x","micro":-5,"budgetMicro":1}', '{"op":"begin"}', '[]', ...bad]) {
      const res = await obj.fetch(new Request('https://budget/op', { method: 'POST', body }));
      expect(res.status).toBe(400);
    }
  });

  it('the client throws when the object fails or is missing, so the door fails closed (door_error)', async () => {
    const broken = { idFromName: () => ({}), get: () => ({ fetch: async () => new Response('x', { status: 500 }) }) } as unknown as DurableObjectNamespace;
    await expect(begin(doLedger(broken), 'v-a')).rejects.toThrow();
    await expect(begin(doLedger(undefined), 'v-a')).rejects.toThrow();
    const throwing = { idFromName: () => ({}), get: () => ({ fetch: async () => { throw new Error('gone'); } }) } as unknown as DurableObjectNamespace;
    await expect(doLedger(throwing).state({ day: D1, nowMs: T0, budgetMicro: 1, keyFp: FP, reserveMicro: 0 })).rejects.toThrow();
  });
});

describe('Ledger: the steps of a question (S2 fix MUST-1)', () => {
  it('turn 1 answered makes the question; each later step is taken once, in order, never two at a time', async () => {
    const l = memLedger();
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });                     // no such question
    expect(await settle(l, QA, 1, false, 0, 0)).toEqual({ budget: 'ok', question_spent: null }); // a failed turn 1 makes none
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });
    expect(await settle(l, QA, 1, true, 405, 0)).toEqual({ budget: 'ok', question_spent: 405 });
    expect(l.kv.dump()[`q:${QA}`]).toEqual({ next: 2, spent: 405, busy: false, tries: 0 });
    expect(await step(l, QA, 3)).toEqual({ ok: false, code: 'bad_sig' });                     // not the next step
    expect(await step(l, QA, 2)).toEqual({ ok: true, day: D1, used: null, cap: 50 });
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });                     // in flight
    expect(await settle(l, QA, 2, true)).toEqual({ budget: 'ok', question_spent: 455 });
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });                     // used
    expect(await step(l, QA, 3)).toMatchObject({ ok: true });
  });

  it('a failed step may be tried maxTries times; each failure is charged to the question and moves nothing on', async () => {
    const l = memLedger();
    await settle(l, QA, 1, true, 405, 0);
    for (let i = 0; i < 2; i++) {
      expect(await step(l, QA, 2)).toMatchObject({ ok: true });
      expect(await settle(l, QA, 2, false, 600)).toMatchObject({ question_spent: 405 + 600 * (i + 1) });
    }
    expect(l.kv.dump()[`q:${QA}`]).toEqual({ next: 2, spent: 1605, busy: false, tries: 2 });
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'bad_sig' });
  });

  it('question_ceiling reads the question\'s own spend, after the step check and before the latches; a refusal takes nothing', async () => {
    const l = memLedger();
    await settle(l, QA, 1, true, 10_000, 0);
    await l.latch({ kind: 'key_bad', day: D1, nowMs: T0, keyFp: FP });
    expect(await step(l, QA, 3)).toEqual({ ok: false, code: 'bad_sig' });
    expect(await step(l, QA, 2)).toEqual({ ok: false, code: 'question_ceiling' });
    expect(await step(l, QA, 2, { ceilingMicro: 10_001 })).toEqual({ ok: false, code: 'upstream_auth' });
    expect(l.kv.dump()).toMatchObject({ [`q:${QA}`]: { next: 2, spent: 10_000, busy: false, tries: 0 }, reserved: 0 });
  });

  it('the day roll drops every question; a settle that comes after the roll counts its spend and touches nothing else of the new day', async () => {
    const kv = memKV();
    const l = new Ledger(kv);
    await settle(l, QA, 1, true, 405, 0);
    expect(await step(l, QA, 2)).toMatchObject({ ok: true, day: D1 });
    expect(await step(l, 'b'.repeat(32), 2, { day: D2, question: null, reserveMicro: 300 })).toMatchObject({ ok: true, day: D2 }); // the roll
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith('q:'))).toEqual([]);
    expect(await settle(l, QA, 2, true, 50, 100, D1)).toEqual({ budget: 'ok', question_spent: null });
    expect(kv.dump()).toMatchObject({ day: D2, spent: 50, reserved: 300 });
    expect(Object.keys(kv.dump()).filter((k) => k.startsWith('q:'))).toEqual([]);
    expect(await step(l, QA, 2, { day: D2 })).toEqual({ ok: false, code: 'bad_sig' });
  });
});

describe('Ledger: reservations (S2 fix MUST-2)', () => {
  const take = (l: LedgerPort, reserveMicro: number, turn = newTurn()) =>
    l.begin({ day: D1, nowMs: T0, visitor: null, perDay: 50, budgetMicro: 1000, keyFp: FP, question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro, turn });
  /** A settle by the turn that holds `reserveMicro`; with no turn, a plain charge that releases nothing. */
  const pay = (l: LedgerPort, micro: number, reserveMicro: number, turn?: string) =>
    l.spend({ day: D1, budgetMicro: 1000, micro, reserveMicro, question: null, ...(turn === undefined ? {} : { turn }) });

  it('begin holds the worst case and refuses once spent + reserved + this reservation passes the budget; spend releases it and adds the real cost', async () => {
    const l = memLedger();
    expect(await take(l, 400, 'a')).toMatchObject({ ok: true });
    expect(await take(l, 400, 'b')).toMatchObject({ ok: true });
    expect(await take(l, 201, 'c')).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await take(l, 200, 'd')).toMatchObject({ ok: true });                               // exactly the budget fits
    expect(l.kv.dump()).toMatchObject({ spent: 0, reserved: 1000 });
    await pay(l, 150, 400, 'a');
    expect(l.kv.dump()).toMatchObject({ spent: 150, reserved: 600 });
    expect(await take(l, 251, 'e')).toEqual({ ok: false, code: 'budget_exhausted' });
    await pay(l, 0, 400, 'b');                                                                 // a free failure releases all of it
    await pay(l, 500, 200, 'd');                                                               // a charge over its reservation is still charged
    expect(l.kv.dump()).toMatchObject({ spent: 650, reserved: 0 });
    for (const bad of [-1, 1.5]) await expect(pay(l, 0, bad)).rejects.toThrow(RangeError);
  });

  it('health counts reservations as held and says exhausted once the smallest turn no longer fits', async () => {
    const l = memLedger();
    const st = async (reserveMicro: number) => (await l.state({ day: D1, nowMs: T0, budgetMicro: 1000, keyFp: FP, reserveMicro })).budget;
    await pay(l, 700, 0);
    expect([await st(100), await st(300), await st(301)]).toEqual(['ok', 'ok', 'exhausted']);
    await take(l, 150);
    expect([await st(100), await st(150), await st(151)]).toEqual(['low', 'low', 'exhausted']);
  });

  it('one operation at a time: 50 turns begun at once against room for 10 take exactly 10', async () => {
    const l = memLedger();
    const out = await Promise.all(Array.from({ length: 50 }, () => take(l, 100)));
    expect(out.filter((r) => r.ok)).toHaveLength(10);
    expect(l.kv.dump().reserved).toBe(1000);
  });
});

describe('Ledger: each turn holds its reservation until its own settle, or until its hold runs out (S2b SHOULD-A)', () => {
  const open = (l: LedgerPort, turn: string, reserveMicro: number, over: Partial<BeginOp> = {}) =>
    l.begin({ day: D1, nowMs: T0, visitor: null, perDay: 50, budgetMicro: 1_000_000, keyFp: FP, question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro, turn, ...over });
  const holds = (kv: ReturnType<typeof memKV>) => Object.keys(kv.dump()).filter((k) => k.startsWith('t:'));

  it('begin writes the hold t:<turn>; spend settles that turn only (its reservation released, its hold gone); with no turn nothing is released', async () => {
    const l = memLedger();
    await open(l, 'a', 100);
    await open(l, 'b', 300);
    expect(l.kv.dump()).toMatchObject({ reserved: 400, 't:a': { micro: 100, until: T0 + TURN_HOLD_MS, q: null, step: 1 }, 't:b': { micro: 300, until: T0 + TURN_HOLD_MS, q: null, step: 1 } });
    expect(await l.spend({ day: D1, budgetMicro: 1000, micro: 120, reserveMicro: 300, question: null, turn: 'b' })).toEqual({ budget: 'ok', question_spent: null });
    expect(l.kv.dump()).toMatchObject({ spent: 120, reserved: 100 });
    expect(holds(l.kv)).toEqual(['t:a']);
    await expect(l.spend({ day: D1, budgetMicro: 1000, micro: 0, reserveMicro: 100, question: null })).rejects.toThrow(RangeError);             // no turn: nothing released
    await expect(l.spend({ day: D1, budgetMicro: 1000, micro: 0, reserveMicro: 99, question: null, turn: 'a' })).rejects.toThrow(RangeError);  // not the one it holds
    expect(l.kv.dump()).toMatchObject({ spent: 120, reserved: 100 });
    expect(holds(l.kv)).toEqual(['t:a']);
  });

  it('a step\'s hold names its question and step; a turn id is begun once', async () => {
    const l = memLedger();
    await settle(l, QA, 1, true, 405, 0);
    await step(l, QA, 2, { turn: 'k', reserveMicro: 700 });
    expect(l.kv.dump()['t:k']).toEqual({ micro: 700, until: T0 + TURN_HOLD_MS, q: QA, step: 2 });
    await expect(open(l, 'k', 10)).rejects.toThrow(RangeError);
    expect(l.kv.dump()).toMatchObject({ reserved: 700, 't:k': { micro: 700 } });
  });

  it('a hold never settled: 1 ms before TURN_HOLD_MS it still holds; from then the next begin charges its reservation (never releases it) and frees its step, one try used', async () => {
    const l = memLedger();
    await settle(l, QA, 1, true, 405, 0);
    await step(l, QA, 2, { turn: 'k', reserveMicro: 700 });
    await open(l, 'p1', 0, { nowMs: T0 + TURN_HOLD_MS - 1 });
    expect(l.kv.dump()).toMatchObject({ spent: 405, reserved: 700, [`q:${QA}`]: { next: 2, spent: 405, busy: true, tries: 1 } });
    await open(l, 'p2', 0, { nowMs: T0 + TURN_HOLD_MS });
    expect(l.kv.dump()).toMatchObject({ spent: 1105, reserved: 0, [`q:${QA}`]: { next: 2, spent: 1105, busy: false, tries: 1 } });
    expect(l.kv.dump()['t:k']).toBeUndefined();
    expect(await step(l, QA, 2, { nowMs: T0 + TURN_HOLD_MS })).toMatchObject({ ok: true });         // the one try left
    expect(await step(l, QA, 2, { nowMs: T0 + TURN_HOLD_MS })).toEqual({ ok: false, code: 'bad_sig' }); // in flight again
  });

  it('a settle that comes after its hold ran out charges nothing more and moves nothing (expired)', async () => {
    const l = memLedger();
    await settle(l, QA, 1, true, 405, 0);
    await step(l, QA, 2, { turn: 'k', reserveMicro: 700 });
    await open(l, 'p', 0, { nowMs: T0 + TURN_HOLD_MS });                                           // k is charged its 700 here
    expect(await l.spend({ day: D1, budgetMicro: 1_000_000, micro: 300, reserveMicro: 700, question: { id: QA, step: 2, ok: true }, turn: 'k' }))
      .toEqual({ budget: 'ok', question_spent: null, expired: true });
    expect(l.kv.dump()).toMatchObject({ spent: 1105, reserved: 0, [`q:${QA}`]: { next: 2, spent: 1105, busy: false, tries: 1 } });
  });

  it('the day roll drops the old day\'s holds with its reservations; a settle after the roll counts its spend on the new day and releases nothing', async () => {
    const kv = memKV();
    const l = new Ledger(kv);
    await open(l, 'a', 100);
    await open(l, 'b', 300, { day: D2 });
    expect(holds(kv)).toEqual(['t:b']);
    expect(await l.spend({ day: D1, budgetMicro: 1000, micro: 50, reserveMicro: 100, question: null, turn: 'a' })).toEqual({ budget: 'ok', question_spent: null });
    expect(kv.dump()).toMatchObject({ day: D2, spent: 50, reserved: 300, 't:b': { micro: 300 } });
  });
});

// ---- S2c: many holds run out at once, on the object's storage, which takes at most 128 pairs per put (S2b review MUST-1) -------
describe('Ledger: many turns whose holds ran out never need a put of more than 128 pairs (S2c, S2b review MUST-1)', () => {
  const B = 1_000_000;
  /** 32 hex, as the object takes turn and question ids: a one-letter tag, then the number. */
  const hex = (tag: string, i: number) => tag + i.toString(16).padStart(31, '0');
  const firstTurn = (l: LedgerPort, turn: string, nowMs: number, visitor: string) =>
    l.begin({ day: D1, nowMs, visitor, perDay: 50, budgetMicro: B, keyFp: FP, question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 661, turn });
  const laterTurn = (l: LedgerPort, turn: string, nowMs: number, id: string, reserveMicro: number) =>
    l.begin({ day: D1, nowMs, visitor: null, perDay: 50, budgetMicro: B, keyFp: FP, question: { id, step: 2 }, ceilingMicro: 10_000, maxTries: 2, reserveMicro, turn });
  /** A first turn that settles at once at 125 micro, so it leaves no hold: what a begin below adds to spent. */
  const OWN = 125;
  async function freshTurn(l: LedgerPort, k: number, nowMs: number): Promise<BeginResult> {
    const turn = hex('c', k);
    const r = await firstTurn(l, turn, nowMs, `v-new-${k}`);
    await l.spend({ day: D1, budgetMicro: B, micro: OWN, reserveMicro: 661, question: null, turn });
    return r;
  }
  const holdsIn = (map: Map<string, unknown>) => [...map.keys()].filter((k) => k.startsWith('t:'));

  /** The Budget object over the fake storage (which keeps the 128 limits). n questions answered on turn 1 (100 + i % 7 micro), each
   * with its step 2 begun at T0 (reserving 600 + i) and never settled: the runtime killed those turns, or their settles failed. */
  async function unsettled(n: number) {
    const storage = fakeStorage();
    const l = doLedger(fakeNamespace(new Budget({ storage } as unknown as DurableObjectState, {})));
    const qs = Array.from({ length: n }, (_, i) => ({ id: hex('b', i), turn: hex('a', i), t1: 100 + (i % 7), reserve: 600 + i }));
    for (const [i, q] of qs.entries()) {
      expect(await firstTurn(l, hex('d', i), T0, `v-${i}`)).toMatchObject({ ok: true });
      await l.spend({ day: D1, budgetMicro: B, micro: q.t1, reserveMicro: 661, question: { id: q.id, step: 1, ok: true }, turn: hex('d', i) });
      expect(await laterTurn(l, q.turn, T0, q.id, q.reserve)).toMatchObject({ ok: true });
    }
    const sum = (f: (q: (typeof qs)[number]) => number) => qs.reduce((s, q) => s + f(q), 0);
    expect([storage.map.get('spent'), storage.map.get('reserved'), holdsIn(storage.map).length]).toEqual([sum((q) => q.t1), sum((q) => q.reserve), n]);
    return { storage, map: storage.map, l, qs, sum };
  }

  it('230 later turns never settled, all due at one begin: that begin and the next ones work; each hold is charged its reservation once, its step freed with one try left; then nothing stays reserved', async () => {
    const { storage, map, l, qs, sum } = await unsettled(230);
    let own = 0;
    /** No hold lost and none charged twice: each hold is still held (its reservation in reserved, its step in flight) or was charged its
     * reservation exactly once (in spent, its step freed, one try used). Returns the reservations charged. */
    const exact = (): number => {
      let held = 0;
      let charged = 0;
      for (const q of qs) {
        const kept = map.has(`t:${q.turn}`);
        if (kept) held += q.reserve; else charged += q.reserve;
        expect(map.get(`q:${q.id}`)).toEqual(kept ? { next: 2, spent: q.t1, busy: true, tries: 1 } : { next: 2, spent: q.t1 + q.reserve, busy: false, tries: 1 });
      }
      expect([map.get('spent'), map.get('reserved')]).toEqual([sum((q) => q.t1) + charged + own, held]);
      return charged;
    };
    for (let k = 0; holdsIn(map).length > 0 && k < 10; k++) {
      expect(await freshTurn(l, k, T0 + TURN_HOLD_MS + k)).toEqual({ ok: true, day: D1, used: 1, cap: 50 });
      own += OWN;
      exact();
    }
    expect(holdsIn(map)).toEqual([]);
    expect(exact()).toBe(sum((q) => q.reserve));                       // every hold charged its reservation, never released uncharged
    expect(map.get('reserved')).toBe(0);
    expect(Math.max(...storage.puts)).toBeLessThanOrEqual(128);
    for (const [i, q] of qs.entries()) expect(await laterTurn(l, hex('e', i), T0 + TURN_HOLD_MS + 10, q.id, q.reserve)).toMatchObject({ ok: true }); // the try left
    expect(await laterTurn(l, hex('e', 999), T0 + TURN_HOLD_MS + 10, qs[0]!.id, qs[0]!.reserve)).toEqual({ ok: false, code: 'bad_sig' });           // in flight
  }, 30_000);

  it('each begin settles at most EXPIRE_MAX (100) holds that ran out and never one not yet due; the rest stay held for the next begins; the expiry\'s put holds at most 102 pairs', async () => {
    const kv = memKV();
    const puts: number[] = [];
    const l = new Ledger({ ...kv, put: async (entries) => { puts.push(Object.keys(entries).length); await kv.put(entries); } });
    // 120 later turns begun 30 s after T0, first in key order (list order, here and on a real object), so a cap that counted the
    // holds it looked at instead of the holds that ran out would never reach the others; then 250 later turns and 10 first turns
    // begun at T0. None of them is ever settled by its own turn.
    const later = [
      ...Array.from({ length: 120 }, (_, i) => ({ id: hex('9', i), turn: hex('0', i), at: T0 + 30_000 })),
      ...Array.from({ length: 250 }, (_, i) => ({ id: hex('b', i), turn: hex('a', i), at: T0 })),
    ];
    for (const t of later) {
      await l.spend({ day: D1, budgetMicro: B, micro: 100, reserveMicro: 0, question: { id: t.id, step: 1, ok: true } });   // makes the question
      expect(await laterTurn(l, t.turn, t.at, t.id, 300)).toMatchObject({ ok: true });
    }
    for (let i = 0; i < 10; i++) expect(await firstTurn(l, hex('f', i), T0, `v-${i}`)).toMatchObject({ ok: true });
    const left = () => Object.keys(kv.dump()).filter((k) => k.startsWith('t:')).length;
    const settledBy = async (k: number, nowMs: number): Promise<number> => {
      const before = left();
      expect(await freshTurn(l, k, nowMs)).toMatchObject({ ok: true });
      return before - left();
    };
    const due = T0 + TURN_HOLD_MS;
    expect([await settledBy(0, due), await settledBy(1, due + 1), await settledBy(2, due + 2), await settledBy(3, due + 3)]).toEqual([100, 100, 60, 0]);
    expect(kv.dump()).toMatchObject({ reserved: 120 * 300, [`q:${hex('9', 0)}`]: { next: 2, spent: 100, busy: true, tries: 1 } });   // not yet due: held
    const due2 = T0 + 30_000 + TURN_HOLD_MS;
    expect([await settledBy(4, due2), await settledBy(5, due2 + 1)]).toEqual([100, 20]);
    expect(left()).toBe(0);
    expect(kv.dump()).toMatchObject({ spent: 370 * 100 + 370 * 300 + 10 * 661 + 6 * OWN, reserved: 0 });   // each hold charged once
    for (const t of later) expect(kv.dump()[`q:${t.id}`]).toEqual({ next: 2, spent: 400, busy: false, tries: 1 });
    expect(Math.max(...puts)).toBe(EXPIRE_MAX + 2);                    // 100 q: records, spent and reserved
    expect([EXPIRE_MAX, EXPIRE_MAX + 2 <= 128]).toEqual([100, true]);
  }, 30_000);

  it('a backlog drains with each hold charged exactly once: a settle that comes while its hold waits charges its real cost and the expiry skips it; a settle after the expiry charged its hold moves nothing; begins sent at once still run one at a time', async () => {
    const { map, l, qs, sum } = await unsettled(150);
    const now = () => ({ spent: map.get('spent'), reserved: map.get('reserved') });
    expect(await freshTurn(l, 0, T0 + TURN_HOLD_MS)).toMatchObject({ ok: true });
    const charged = qs.filter((q) => !map.has(`t:${q.turn}`));
    const waiting = qs.filter((q) => map.has(`t:${q.turn}`));
    expect([charged.length, waiting.length]).toEqual([100, 50]);
    // A late settle of a hold the expiry already charged: expired, nothing more charged, nothing moved.
    const a = charged[0]!;
    const lateA = () => l.spend({ day: D1, budgetMicro: B, micro: 300, reserveMicro: a.reserve, question: { id: a.id, step: 2, ok: true }, turn: a.turn });
    const beforeA = { ...now(), q: map.get(`q:${a.id}`) };
    expect(await lateA()).toEqual({ budget: 'ok', question_spent: null, expired: true });
    expect({ ...now(), q: map.get(`q:${a.id}`) }).toEqual(beforeA);
    // A late settle of a hold still waiting in the backlog is that turn's own settle: its real cost, its reservation released.
    const b = waiting[0]!;
    const lateB = () => l.spend({ day: D1, budgetMicro: B, micro: 250, reserveMicro: b.reserve, question: { id: b.id, step: 2, ok: true }, turn: b.turn });
    expect(await lateB()).toEqual({ budget: 'ok', question_spent: b.t1 + 250 });
    // Three begins at once: the object runs them one at a time; the first settles the 49 still waiting, the others find none.
    const out = await Promise.all([1, 2, 3].map((k) => freshTurn(l, k, T0 + TURN_HOLD_MS + 1)));
    expect(out.map((r) => r.ok)).toEqual([true, true, true]);
    expect(holdsIn(map)).toEqual([]);
    const others = qs.filter((q) => q !== b);
    expect(now()).toEqual({ spent: sum((q) => q.t1) + others.reduce((s, q) => s + q.reserve, 0) + 250 + 4 * OWN, reserved: 0 });
    expect(map.get(`q:${b.id}`)).toEqual({ next: 3, spent: b.t1 + 250, busy: false, tries: 0 });
    for (const q of others) expect(map.get(`q:${q.id}`)).toEqual({ next: 2, spent: q.t1 + q.reserve, busy: false, tries: 1 });
    // Both late settles sent again: each finds its hold gone, so nothing more is charged.
    const end = now();
    expect([await lateA(), await lateB()]).toEqual([{ budget: 'ok', question_spent: null, expired: true }, { budget: 'ok', question_spent: null, expired: true }]);
    expect(now()).toEqual(end);
  }, 30_000);
});

describe('Ledger: key_bad lasts 15 minutes (S2 fix SHOULD-5)', () => {
  it('holds from the refusal until KEY_BAD_TTL_MS later, for that key only', async () => {
    const l = memLedger();
    const kb = async (nowMs: number, keyFp = FP) => (await l.state({ day: D1, nowMs, budgetMicro: 1000, keyFp, reserveMicro: 0 })).key_bad;
    await l.latch({ kind: 'key_bad', day: D1, nowMs: T0, keyFp: FP });
    expect(KEY_BAD_TTL_MS).toBe(900_000);
    expect([await kb(T0), await kb(T0 + KEY_BAD_TTL_MS - 1), await kb(T0, 'fp-two')]).toEqual([true, true, false]);
    expect(await kb(T0 + KEY_BAD_TTL_MS)).toBe(false);
    expect(await begin(l, 'v-a')).toEqual({ ok: false, code: 'upstream_auth' });
  });
});
