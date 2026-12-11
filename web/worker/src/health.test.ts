// Health tells the truth about the door (STEP3 S2d, Orbit; S2b review MUST-1, probe P1d: before S2c, 127+ due holds made every
// begin throw, every new question got 503 door_error, and health still said "ok":true). Once a begin throws in the Budget object (a
// storage call or the expiry failed), health says ok false with code door_locked, until a later begin answers ok or DOOR_LOCKED_MS
// passes. A refusal (bad_sig, daily_cap, ...) is an answer, not a failure, and never locks it. Health stays cheap: it only reads, so it
// never runs the expiry, takes a hold, charges or writes. The door runs here over the Budget object and a fake storage that can be told
// to refuse puts: no Cloudflare.
import { describe, expect, it } from 'vitest';
import type { ContentBlock, Message } from '../../src/agent/contract';
import { Budget, doLedger, storageKV } from './budget';
import type { DurableObjectState } from './cf';
import type { Env } from './config';
import { DOOR_LOCKED_MS, Ledger, TURN_HOLD_MS, type LedgerPort } from './ledger';
import { questionId } from './sig';
import { NOW, ORIGIN, answer, call, deps, env, fakeNamespace, fakeStorage, fakeUpstream, get, post, question, results, toolUse, turnReq, upErr, type Seen, type UpStep } from './testkit';

const D1 = '2026-11-25';                                          // NOW's UTC day
const B = 1_000_000;                                              // the allowance's daily budget, as the door reads it with no env override
const codeOf = (s: Seen) => `${s.status}/${(s.body.error as { code: string } | undefined)?.code ?? 'ok'}`;
/** 32 hex, as the object takes turn and question ids: a one-letter tag, then the number. */
const hex = (tag: string, i: number) => tag + i.toString(16).padStart(31, '0');
const holdsIn = (map: Map<string, unknown>) => [...map.keys()].filter((k) => k.startsWith('t:'));

/** fakeStorage (its 128 limits kept) that logs every call and refuses each put `fault.refuse` picks: a refused put throws, writes nothing. */
function faulty() {
  const s = fakeStorage();
  const ops: string[] = [];
  const refused: Error[] = [];
  const fault = { refuse: (_keys: string[]): boolean => false };
  const { get: g, put: p, delete: d, list: l } = s;
  Object.assign(s, {
    get: (key: string) => { ops.push(`get ${key}`); return g(key); },
    put: async (entries: Record<string, unknown>) => {
      const keys = Object.keys(entries);
      ops.push(`put ${keys.join(' ')}`);
      if (fault.refuse(keys)) {
        const e = new Error(`storage refused a put of ${keys.length} pairs`);
        refused.push(e);
        throw e;
      }
      return p(entries);
    },
    delete: (keys: string[]) => { ops.push(`delete ${keys.length}`); return d(keys); },
    list: (o: { prefix: string }) => { ops.push(`list ${o.prefix}`); return l(o); },
  });
  return { storage: s, map: s.map, ops, refused, fault };
}
type Faulty = ReturnType<typeof faulty>;

/** The door over one Budget object on `fs`. A second door over the same `fs` stands for that object evicted or restarted (memory gone). */
function door(fs: Faulty = faulty()) {
  let now = NOW;
  const logs: string[] = [];
  const ledger = doLedger(fakeNamespace(new Budget({ storage: fs.storage } as unknown as DurableObjectState, {})));
  const d = (steps: UpStep[] | null, l: LedgerPort) =>
    deps({ ...(steps === null ? {} : { fetch: fakeUpstream(steps).fetch }), ledger: l, now: () => now, log: (line: string) => { logs.push(line); } });
  return {
    ...fs, fs, ledger, logs,
    at: (ms: number) => { now = ms; },
    clock: () => now,
    health: async () => (await call(get(), env(), d(null, ledger))).body,
    /** A new question (turn 1) from `ip`, answered by `steps`, through `l` (the object unless told), with env `e` (the usual unless told). */
    ask: async (text: string, ip: string, steps: UpStep[] = [answer()], l: LedgerPort = ledger, e: Env = env()) =>
      call(post(await turnReq([question(text)]), { origin: ORIGIN, 'cf-connecting-ip': ip }), e, d(steps, l)),
    /** The next turn of a question: the messages so far, signed by the turn before. */
    follow: async (msgs: Message[], sig: string, spent: number, steps: UpStep[] = [answer()]) =>
      call(post(await turnReq(msgs, sig, spent), { origin: ORIGIN, 'cf-connecting-ip': '192.0.2.20' }), env(), d(steps, ledger)),
  };
}
type Door = ReturnType<typeof door>;

/** The object with its settles lost on the way (the S2b review's P1d: "Durable Object is overloaded"): the turn's hold stays, due in TURN_HOLD_MS. */
const settleLost = (l: LedgerPort): LedgerPort => ({ ...l, spend: () => Promise.reject(new Error('Durable Object is overloaded')) });

/**
 * Locks the door at `at` as a storage fault does: a turn whose settle is lost leaves a hold at `at - TURN_HOLD_MS`; once it is due the
 * storage refuses the expiry's put (in a begin only that put moves spent), so the next question's begin throws. The fault stays on.
 */
async function lock(w: Door, at = NOW + TURN_HOLD_MS): Promise<number> {
  w.at(at - TURN_HOLD_MS);
  expect(codeOf(await w.ask(`who owns stuck ${at}?`, '192.0.2.250', [answer()], settleLost(w.ledger)))).toBe('503/door_error');
  w.fault.refuse = (keys) => keys.includes('spent');
  w.at(at);
  expect(codeOf(await w.ask(`who owns locked ${at}?`, '192.0.2.251'))).toBe('503/door_error');
  return at;
}

/** A question whose step 2 was answered: sending that step again is refused (bad_sig), an answer of the begin, not a failure. Its id
 * comes back too: its next step (3) is free for a begin of its own (SHOULD-9's question_ceiling refusal). */
async function usedStep(w: Door): Promise<{ again: () => Promise<Seen>; qid: string }> {
  const text = 'who controls brindle mill foods ltd?';
  const t1 = await w.ask(text, '192.0.2.20', [toolUse()]);
  expect(codeOf(t1)).toBe('200/ok');
  const content = t1.body.content as ContentBlock[];
  const msgs: Message[] = [question(text), { role: 'assistant', content }, results(content)];
  const again = () => w.follow(msgs, t1.body.sig as string, t1.body.spent_micro as number);
  expect(codeOf(await again())).toBe('200/ok');
  return { again, qid: await questionId([question(text), { role: 'assistant', content }]) };
}

/** A second door key (SHOULD-9): a 401 on it latches key_bad for its fingerprint only, so health on the usual key is unchanged. */
const KEY2 = (): Env => env({ ANTHROPIC_API_KEY: 'second-door-key-value' });
/** A begin of usedStep's next step (3) with a ceiling of 0: the object refuses it question_ceiling, an answer, not a failure. */
const ceilingBegin = (w: Door, qid: string, n: number) =>
  w.ledger.begin({ day: D1, nowMs: w.clock(), visitor: null, perDay: 50, budgetMicro: B, keyFp: 'fp', question: { id: qid, step: 3 }, ceilingMicro: 0, maxTries: 2, reserveMicro: 661, turn: hex('e', n) });

describe('health says door_locked once a begin throws in the Budget object (S2d, Orbit)', () => {
  it('(a) a begin that throws inside the expiry (the storage refuses its put) turns health to ok false, code door_locked; the body is the healthy one with only ok and code changed', async () => {
    const w = door();
    const healthy = await w.health();
    expect(healthy).toMatchObject({ ok: true, code: null, budget: 'ok' });
    expect(codeOf(await w.ask('who owns stuck ltd?', '192.0.2.1', [answer()], settleLost(w.ledger)))).toBe('503/door_error');
    expect(holdsIn(w.map)).toHaveLength(1);                       // its hold stays, due at NOW + TURN_HOLD_MS
    w.fault.refuse = (keys) => keys.includes('spent');            // in a begin only the expiry's put moves spent
    w.at(NOW + TURN_HOLD_MS);
    expect(codeOf(await w.ask('who owns quill ltd?', '192.0.2.2'))).toBe('503/door_error');
    expect(w.refused).toHaveLength(1);
    expect(w.ops).toContain('put spent reserved');                // the expiry's put for a turn-1 hold: the one refused
    expect(await w.health()).toEqual({ ...healthy, ok: false, code: 'door_locked' });
    expect(await w.health()).toEqual({ ...healthy, ok: false, code: 'door_locked' });   // asking health does not end it
    expect(w.logs.filter((l) => l.startsWith('door health'))).toEqual(['door health 200 ok', 'door health 200 door_locked', 'door health 200 door_locked']);
  });

  it('(a2) a begin whose own write is refused (nothing due, so no expiry put) locks it the same way: any storage failure in a begin, not only the expiry\'s', async () => {
    const w = door();
    const healthy = await w.health();
    w.fault.refuse = (keys) => keys.some((k) => k.startsWith('t:'));   // the begin's own put: its hold, its reservation, its visitor
    expect(codeOf(await w.ask('who owns quill ltd?', '192.0.2.2'))).toBe('503/door_error');
    expect([w.refused.length, holdsIn(w.map)]).toEqual([1, []]);  // nothing was written: no hold, no reservation
    expect(await w.health()).toEqual({ ...healthy, ok: false, code: 'door_locked' });
  });

  it('(b) the S2b review\'s P1d case: 130 later turns never settled, all due, and the expiry\'s put refused (as a real object refused the uncapped put of 132 pairs before S2c): every new question gets door_error and health says door_locked each time, never ok; once the put is taken, the next question works and health is ok', async () => {
    const w = door();
    for (let i = 0; i < 130; i++) {
      const [first, id] = [hex('d', i), hex('b', i)];
      expect(await w.ledger.begin({ day: D1, nowMs: NOW, visitor: `v-${i}`, perDay: 50, budgetMicro: B, keyFp: 'fp', question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 661, turn: first })).toMatchObject({ ok: true });
      await w.ledger.spend({ day: D1, budgetMicro: B, micro: 100, reserveMicro: 661, question: { id, step: 1, ok: true }, turn: first });
      expect(await w.ledger.begin({ day: D1, nowMs: NOW, visitor: null, perDay: 50, budgetMicro: B, keyFp: 'fp', question: { id, step: 2 }, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 700, turn: hex('a', i) })).toMatchObject({ ok: true });
    }
    expect(holdsIn(w.map)).toHaveLength(130);
    w.fault.refuse = (keys) => keys.length > 101;                 // the capped expiry's put: 100 q: records + spent + reserved = 102 pairs
    for (const [k, ms] of [61_000, 62_000, 5 * 60_000, 6 * 3_600_000].entries()) {
      w.at(NOW + ms);
      expect(codeOf(await w.ask(`who owns fresh ${k}?`, `198.51.100.${k + 1}`))).toBe('503/door_error');
      expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
    }
    expect([holdsIn(w.map).length, w.map.get('reserved'), w.refused.length]).toEqual([130, 130 * 700, 4]);   // nothing settled or charged
    w.fault.refuse = () => false;
    expect(codeOf(await w.ask('who owns fresh again?', '198.51.100.99'))).toBe('200/ok');
    expect(await w.health()).toMatchObject({ ok: true, code: null });
  }, 30_000);

  it('(c) a later begin that works ends it at once: the storage takes the put again, the next question is answered and health is ok', async () => {
    const w = door();
    const healthy = await w.health();
    const F = await lock(w);
    expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
    w.fault.refuse = () => false;
    w.at(F + 1_000);                                              // well inside DOOR_LOCKED_MS: only the begin can end it
    expect(codeOf(await w.ask('who owns quill ltd?', '192.0.2.2'))).toBe('200/ok');
    expect(await w.health()).toEqual(healthy);
  });

  it('(d) a healthy door stays ok: answers, a follow-up, every refusal kind (daily_cap, bad_sig, and SHOULD-9: question_ceiling, budget_exhausted, upstream_auth), an upstream failure and a settle that was lost (its hold charged later by a begin that works) never lock it; the one latch put is the 401\'s key_bad', async () => {
    const w = door();
    const ok = async () => expect(await w.health()).toMatchObject({ ok: true, code: null });
    await ok();
    for (let i = 0; i < 50; i++) expect(codeOf(await w.ask(`who owns firm ${i}?`, '192.0.2.10'))).toBe('200/ok');
    expect(codeOf(await w.ask('who owns firm 50?', '192.0.2.10'))).toBe('429/daily_cap');
    await ok();
    const { again, qid } = await usedStep(w);
    expect(codeOf(await again())).toBe('403/bad_sig');
    await ok();
    expect(await ceilingBegin(w, qid, 1)).toEqual({ ok: false, code: 'question_ceiling' });
    await ok();
    expect(codeOf(await w.ask('who owns birch ltd?', '192.0.2.31', [answer()], w.ledger, env({ DAILY_BUDGET_MICRO: '1' })))).toBe('503/budget_exhausted');
    await ok();
    expect(codeOf(await w.ask('who owns cedar ltd?', '192.0.2.32', [upErr(401, 'invalid x-api-key')], w.ledger, KEY2()))).toBe('502/upstream_auth');   // latches KEY2
    await ok();
    expect(codeOf(await w.ask('who owns hazel ltd?', '192.0.2.33', [answer()], w.ledger, KEY2()))).toBe('502/upstream_auth');   // refused at the begin, no call
    await ok();
    expect(codeOf(await w.ask('who owns oak ltd?', '192.0.2.30', [upErr(529, 'overloaded'), upErr(529, 'overloaded')]))).toBe('502/upstream_error');
    await ok();
    expect(codeOf(await w.ask('who owns stuck ltd?', '192.0.2.40', [answer()], settleLost(w.ledger)))).toBe('503/door_error');
    await ok();
    w.at(NOW + TURN_HOLD_MS);
    expect(codeOf(await w.ask('who owns elm ltd?', '192.0.2.41'))).toBe('200/ok');   // its begin charged the lost turn's hold
    expect(holdsIn(w.map)).toEqual([]);
    await ok();
    expect(w.ops.filter((o) => o.startsWith('put ') && o.includes('latch:'))).toEqual(['put latch:key_bad']);
    expect(w.refused).toEqual([]);
  }, 30_000);

  it('(e) health only reads: with holds due, with the door locked and after the lock ran out, each health call is a few gets of fixed keys (no list, put or delete), so it never runs the expiry, takes a hold or charges; spent, reserved and every hold stay as they were', async () => {
    const w = door();
    for (let i = 0; i < 3; i++) expect(codeOf(await w.ask(`who owns stuck ${i}?`, `192.0.2.${60 + i}`, [answer()], settleLost(w.ledger)))).toBe('503/door_error');
    const state = () => ({ spent: w.map.get('spent'), reserved: w.map.get('reserved'), holds: holdsIn(w.map) });
    /** One health call: its body and the storage calls it made. */
    const look = async () => { const from = w.ops.length; const body = await w.health(); return { body, ops: w.ops.slice(from) }; };
    const onlyReads = (ops: string[]) => {
      expect(ops.length).toBeGreaterThan(0);
      expect(ops.length).toBeLessThanOrEqual(6);
      for (const o of ops) expect(o).toMatch(/^get (day|spent|reserved|latch:[a-z_]+)$/);
    };
    w.at(NOW + TURN_HOLD_MS);                                     // the three holds are due: a begin's expiry would charge them now
    const due = state();
    expect(due.holds).toHaveLength(3);
    for (let i = 0; i < 5; i++) { const r = await look(); expect(r.body).toMatchObject({ ok: true, code: null }); onlyReads(r.ops); }
    expect(state()).toEqual(due);
    w.fault.refuse = (keys) => keys.includes('spent');
    expect(codeOf(await w.ask('who owns quill ltd?', '192.0.2.70'))).toBe('503/door_error');
    expect(state()).toEqual(due);                                 // the failed begin charged nothing either
    for (let i = 0; i < 5; i++) { const r = await look(); expect(r.body).toMatchObject({ ok: false, code: 'door_locked' }); onlyReads(r.ops); }
    w.at(NOW + TURN_HOLD_MS + DOOR_LOCKED_MS);
    for (let i = 0; i < 2; i++) { const r = await look(); expect(r.body).toMatchObject({ ok: true, code: null }); onlyReads(r.ops); }
    expect(state()).toEqual(due);
  });
});

describe('the lock lasts DOOR_LOCKED_MS from the last failure, unless a begin answers ok first (S2d)', () => {
  it('DOOR_LOCKED_MS is 5 minutes: with no begin that works, health says door_locked until 1 ms before it runs out and ok from then; no refusal ends the lock or moves it: bad_sig, and (SHOULD-9) a 51st question, budget_exhausted, upstream_auth and question_ceiling', async () => {
    expect(DOOR_LOCKED_MS).toBe(5 * 60_000);
    const w = door();
    const { again, qid } = await usedStep(w);
    for (let i = 0; i < 50; i++) expect(codeOf(await w.ask(`who owns firm ${i}?`, '192.0.2.10'))).toBe('200/ok');   // one address at its 50
    expect(codeOf(await w.ask('who owns cedar ltd?', '192.0.2.32', [upErr(401, 'invalid x-api-key')], w.ledger, KEY2()))).toBe('502/upstream_auth');   // KEY2 latched
    const F = await lock(w);
    w.fault.refuse = () => false;                                 // the storage works again, but no begin answers ok
    w.at(F + 1_000);
    const until = w.map.get('latch:door_locked');
    expect(until).toBe(F + DOOR_LOCKED_MS);
    /** Still locked, and the lock not moved: the refusal neither ended it nor started it again. */
    const still = async () => {
      expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
      expect(w.map.get('latch:door_locked')).toBe(until);
    };
    expect(codeOf(await again())).toBe('403/bad_sig');           // its begin ran (its expiry too) and refused
    await still();
    expect(codeOf(await w.ask('who owns firm 50?', '192.0.2.10'))).toBe('429/daily_cap');
    await still();
    expect(codeOf(await w.ask('who owns birch ltd?', '192.0.2.31', [answer()], w.ledger, env({ DAILY_BUDGET_MICRO: '1' })))).toBe('503/budget_exhausted');
    await still();
    expect(codeOf(await w.ask('who owns hazel ltd?', '192.0.2.33', [answer()], w.ledger, KEY2()))).toBe('502/upstream_auth');   // refused at the begin, no call
    await still();
    expect(await ceilingBegin(w, qid, 1)).toEqual({ ok: false, code: 'question_ceiling' });
    await still();
    w.at(F + DOOR_LOCKED_MS - 1);
    expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
    w.at(F + DOOR_LOCKED_MS);
    expect(await w.health()).toMatchObject({ ok: true, code: null });
  }, 30_000);

  it('each new failure starts the window again: a second failure 4 minutes after the first keeps health door_locked past the first window, until DOOR_LOCKED_MS after the second', async () => {
    const w = door();
    const F1 = await lock(w);
    const F2 = F1 + 4 * 60_000;
    w.at(F2);
    expect(codeOf(await w.ask('who owns locked again?', '192.0.2.252'))).toBe('503/door_error');   // the hold is still due, the put still refused
    w.at(F1 + DOOR_LOCKED_MS);
    expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
    w.at(F2 + DOOR_LOCKED_MS - 1);
    expect(await w.health()).toMatchObject({ ok: false, code: 'door_locked' });
    w.at(F2 + DOOR_LOCKED_MS);
    expect(await w.health()).toMatchObject({ ok: true, code: null });
  });

  it('the lock is kept in the object\'s storage, not its memory: a new object over the same storage (evicted, restarted or redeployed) still says door_locked, and its first begin that works ends it', async () => {
    const w = door();
    const F = await lock(w);
    const fresh = door(w.fs);
    fresh.at(F + 1_000);
    expect(await fresh.health()).toMatchObject({ ok: false, code: 'door_locked' });
    w.fault.refuse = () => false;
    expect(codeOf(await fresh.ask('who owns quill ltd?', '192.0.2.2'))).toBe('200/ok');
    expect(await fresh.health()).toMatchObject({ ok: true, code: null });
  });

  it('a lasting cause is told first: with the door locked and the credit latched, health says budget_exhausted (the page shows that line)', async () => {
    const w = door();
    const F = await lock(w);
    await w.ledger.latch({ kind: 'credit', day: D1, nowMs: F, keyFp: 'fp' });
    expect(await w.health()).toMatchObject({ ok: false, code: 'budget_exhausted', budget: 'exhausted' });
  });

  it('the lock write is best effort: when the storage refuses it as well, the begin still throws its own error (the expiry\'s), and the door answers door_error as before', async () => {
    const fs = faulty();
    const l = new Ledger(storageKV(fs.storage));
    const first = (nowMs: number, n: number) =>
      l.begin({ day: D1, nowMs, visitor: `v-${n}`, perDay: 50, budgetMicro: B, keyFp: 'fp', question: null, ceilingMicro: 10_000, maxTries: 2, reserveMicro: 661, turn: hex('a', n) });
    expect(await first(NOW, 1)).toMatchObject({ ok: true });     // never settled: due at NOW + TURN_HOLD_MS
    fs.fault.refuse = () => true;                                 // every put, the lock's included
    const err = await first(NOW + TURN_HOLD_MS, 2).then(() => null, (e: unknown) => e);
    expect(fs.refused).toHaveLength(2);                           // the expiry's put, then the lock's
    expect(err).toBe(fs.refused[0]);
  });
});
