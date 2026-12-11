// PERMANENT GATE TESTS (Orbit, STEP3 S2b): a turn killed or failing between the ledger's begin() and spend() never keeps its
// reservation or its busy step for the day (S2 fix re-review SHOULD-A, autosec-2); the catch around callAnthropic is tested
// (SHOULD-B); a network error is never sent again (N8); the Worker never resends a turn on its own (N10). Adapted from the re-review's
// probe l2-leak.probe.test.ts (L1 to L6). They run in the normal suite (make web-test), so the merge gate runs them on every merge.
// Never skip them, never turn them into .todo. No network: the upstream is a fake and the Budget object runs over a fake storage.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALLOWANCE, type ContentBlock, type Message, type TurnReply, type TurnRequest, type TurnResponse } from '../../src/agent/contract';
import { runQuestion } from '../../src/agent/loop';
import { FIXTURE } from '../../src/agent/testkit';
import { createPageEngine } from '../../src/relate/pageEngine';
import { Budget } from './budget';
import type { DurableObjectState } from './cf';
import { readConfig, type Env } from './config';
import { worstCaseMicro } from './cost';
import entry, { TURN_DEADLINE_MS } from './index';
import { TURN_HOLD_MS, memLedger, type LedgerPort } from './ledger';
import { questionId } from './sig';
import {
  IP, NOW, ORIGIN, answer, call, cfInvocation, deps, env, fakeNamespace, fakeStorage, fakeUpstream, get, msg, post, question, read, results,
  toolUse, turnReq, upErr, type Seen, type TestDeps, type UpStep,
} from './testkit';
import { SITEVERIFY } from './locks/human';
import { buildUpstream } from './upstream';

type Mem = ReturnType<typeof memLedger>;
const H = 3_600_000;
const codeOf = (s: Seen) => `${s.status}/${(s.body.error as { code: string } | undefined)?.code ?? 'ok'}`;
const num = (x: unknown): number => (typeof x === 'number' ? x : 0);
const reservedOf = (m: Mem) => num(m.kv.dump().reserved);
const spentOf = (m: Mem) => num(m.kv.dump().spent);
const qOf = (m: Mem, qid: string) => m.kv.dump()[`q:${qid}`];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 5000 && !cond(); i++) await pause(1);
}

/** An answer whose usage costs exactly `micro` (uncached input tokens at 100,000 micro-USD per Mtok). */
const costing = (micro: number): UpStep => ({ status: 200, body: msg([{ type: 'text', text: 'ok' }], 'end_turn', { input_tokens: micro * 10, output_tokens: 0 }) });

/** What begin() reserves for a turn with these messages: the worst case of its upstream body (cost.ts). */
async function reserveOf(msgs: Message[]): Promise<number> {
  const cfg = await readConfig(env(), NOW, { dev: false });
  return worstCaseMicro(new TextEncoder().encode(JSON.stringify(buildUpstream(msgs, cfg))).length, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok);
}

/** A question after turn 1: the step-2 request parts the tab holds, and the question's id in the ledger. */
interface Chain { msgs: Message[]; sig: string; spent: number; qid: string }
/** Turn 1 answered with `uses` tool calls, 125 micro. */
const turn1Answer = (uses: number): UpStep => ({
  status: 200,
  body: msg([{ type: 'text', text: 'Looking.' }, ...Array.from({ length: uses }, (_, j) => ({ type: 'tool_use', id: `toolu_${j}`, name: 'owners_of', input: { id: 'c:ZZ000501' } }))],
    'tool_use', { input_tokens: 1000, output_tokens: 50 }),
});
/** The chain after an answered turn 1; step 2 carries tool results of `resultChars` characters each (0: the tab's usual small ones). */
async function chainFrom(t1: Seen, text: string, resultChars = 0): Promise<Chain> {
  expect(codeOf(t1)).toBe('200/ok');
  const content = t1.body.content as ContentBlock[];
  const a: Message = { role: 'assistant', content };
  const big: Message = { role: 'user', content: content.flatMap((b) => (b.type === 'tool_use' ? [{ type: 'tool_result' as const, tool_use_id: b.id, content: 'a'.repeat(resultChars) }] : [])) };
  return { msgs: [question(text), a, resultChars > 0 ? big : results(content)], sig: t1.body.sig as string, spent: t1.body.spent_micro as number, qid: await questionId([question(text), a]) };
}
/** Turn 1 through handle(), from visitor `ip`. */
async function chain(m: LedgerPort, now: () => number, text = 'who controls brindle mill foods ltd?', ip = IP): Promise<Chain> {
  const t1 = await call(post(await turnReq([question(text)]), { origin: ORIGIN, 'cf-connecting-ip': ip }), env(), deps({ fetch: fakeUpstream([turn1Answer(1)]).fetch, ledger: m, now }));
  return chainFrom(t1, text);
}
const step2 = async (c: Chain, d: TestDeps, e: Env = env()) => call(post(await turnReq(c.msgs, c.sig, c.spent)), e, d);

/**
 * The ledger with one part broken (the re-review's probe L): spend 'hang' = the settle never arrives (the runtime killed the turn),
 * spend 'throw' = the Budget object fails on the settle, beginLost = begin is applied and its answer lost. atBegin runs after begin.
 */
function hooked(m: LedgerPort, mode: { spend?: 'hang' | 'throw'; beginLost?: boolean; atBegin?: () => void }): LedgerPort & { spends: () => number } {
  let spends = 0;
  return {
    spends: () => spends,
    begin: async (op) => { const r = await m.begin(op); mode.atBegin?.(); if (mode.beginLost) throw new Error('ledger answer lost'); return r; },
    spend: (op) => { spends++; return mode.spend === 'hang' ? new Promise(() => {}) : mode.spend === 'throw' ? Promise.reject(new Error('ledger down')) : m.spend(op); },
    state: (op) => m.state(op),
    latch: (op) => m.latch(op),
  };
}

// ---- the Worker entry, as Cloudflare runs it ------------------------------------------------------------------------------------
/**
 * The upstream under the Worker entry (globalThis.fetch): a queued step answers at once; a call with nothing queued waits until the
 * test answers it with held[i](step), and fails if the door cuts that attempt first (its signal aborts).
 */
function upstreamAtEntry() {
  const queue: UpStep[] = [];
  const held: ((step: UpStep) => void)[] = [];
  const reply = (step: UpStep): Promise<Response> => (typeof step === 'string'
    ? Promise.reject(new Error('network'))
    : Promise.resolve(new Response(step.text ?? JSON.stringify(step.body ?? {}), { status: step.status, headers: { 'content-type': 'application/json' } })));
  const f = (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const next = queue.shift();
    if (next !== undefined) return reply(next);
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      held.push((step) => { reply(step).then(resolve, reject); });
    });
  };
  return { fetch: f, queue, held };
}

/** The Worker entry over one Budget object (a fake storage), with the real clock and the upstream above. */
function worker() {
  const storage = fakeStorage();
  const base = { ...env({ LIVE_FROM: '2020-01-01', LIVE_UNTIL: '2100-12-31' }), BUDGET: fakeNamespace(new Budget({ storage } as unknown as DurableObjectState, {})) } as Env;
  const up = upstreamAtEntry();
  vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => String(url) === SITEVERIFY ? deps().verifyFetch!(url, init) : up.fetch(url, init));
  const map = storage.map;
  /** One request as one invocation whose client stays for the answer. */
  const ask = async (req: Request, e: Env = base): Promise<Seen> => { const inv = cfInvocation(e); return read(await entry.fetch(req, inv.env, inv.ctx)); };
  return {
    base, up, ask,
    reserved: () => num(map.get('reserved')),
    spent: () => num(map.get('spent')),
    q: (qid: string) => map.get(`q:${qid}`),
    holds: () => [...map.keys()].filter((k) => k.startsWith('t:')),
    /** Turn 1 through the entry, answered with `uses` tool calls. */
    async chain(text: string, ip = IP, uses = 1, resultChars = 0): Promise<Chain> {
      up.queue.push(turn1Answer(uses));
      return chainFrom(await ask(post(await turnReq([question(text)]), { origin: ORIGIN, 'cf-connecting-ip': ip })), text, resultChars);
    },
  };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('PERMANENT (Orbit): a killed turn and a timed-out turn never stay reserved', () => {
  it('killed: the client goes away mid-call; the entry holds the turn with ctx.waitUntil, so it settles at its real cost after the client has gone', async () => {
    const w = worker();
    const c = await w.chain('who controls brindle mill foods ltd?');
    // Another visitor's turn stays in flight throughout, so "reserved before the turn" is its reservation, not 0.
    const other = w.ask(post(await turnReq([question('who controls quill ltd?')]), { origin: ORIGIN, 'cf-connecting-ip': '198.51.100.3' }));
    await waitFor(() => w.up.held.length === 1);
    const prior = w.reserved();
    const spent0 = w.spent();
    expect(prior).toBeGreaterThan(0);
    const inv = cfInvocation(w.base);
    void entry.fetch(post(await turnReq(c.msgs, c.sig, c.spent)), inv.env, inv.ctx);
    await waitFor(() => w.up.held.length === 2);                    // begun: reserved, the step busy, the call out
    expect(w.reserved()).toBeGreaterThan(prior);
    inv.disconnect();                                                // the visitor closes the tab
    let early = false;
    void inv.settled().then(() => { early = true; });
    await pause(5);
    const heldUntilSettle = !early;
    w.up.held[1]!(costing(405));                                     // the answer arrives after the client has gone
    await inv.settled();
    expect(w.reserved()).toBe(prior);                                // its own reservation released, nothing else
    expect(w.spent()).toBe(spent0 + 405);                            // charged its real cost, which is known
    expect(w.q(c.qid)).toEqual({ next: 3, spent: c.spent + 405, busy: false, tries: 0 });
    expect(inv.held).toHaveLength(1);                                // the entry gave the turn to ctx.waitUntil ...
    expect(heldUntilSettle).toBe(true);                              // ... which held it until the settle
    w.up.held[0]!(costing(300));
    expect(codeOf(await other)).toBe('200/ok');
    expect([w.reserved(), w.holds()]).toEqual([0, []]);
  });

  it('killed, then the call times out: charged its reservation (the cost is unknown), the step freed with one try left, reserved back', async () => {
    const w = worker();
    const c = await w.chain('who controls brindle mill foods ltd?');
    const R = await reserveOf(c.msgs);
    const spent0 = w.spent();
    const inv = cfInvocation({ ...w.base, UPSTREAM_TIMEOUT_MS: '60' });
    void entry.fetch(post(await turnReq(c.msgs, c.sig, c.spent)), inv.env, inv.ctx);
    await waitFor(() => w.up.held.length === 1);
    inv.disconnect();                                                // gone; the call then hangs and the door cuts it at 60 ms
    await inv.settled();
    expect(w.reserved()).toBe(0);
    expect(w.spent()).toBe(spent0 + R);
    expect(w.q(c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
    expect(inv.held).toHaveLength(1);
  });

  it('killed by the runtime before its settle (the settle never arrives): the first begin after its hold charges its reservation and frees the step', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const lk = hooked(mem, { spend: 'hang' });
    void step2(c, deps({ fetch: fakeUpstream([costing(405)]).fetch, ledger: lk, now: () => now }));
    await waitFor(() => lk.spends() === 1);                         // answered; its settle is lost
    expect(reservedOf(mem)).toBe(R);                                 // held while the turn might still settle
    expect(qOf(mem, c.qid)).toMatchObject({ busy: true, tries: 1 });
    now = NOW + H;                                                   // an hour later, the same UTC day: past any hold
    const other = await chain(mem, () => now, 'who controls quill ltd?', '198.51.100.3');   // any begin settles the holds that ran out
    expect(reservedOf(mem)).toBe(0);
    expect(spentOf(mem)).toBe(spent0 + R + other.spent);             // charged its reservation: never released uncharged
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
    expect(codeOf(await step2(c, deps({ fetch: fakeUpstream([answer()]).fetch, ledger: mem, now: () => now })))).toBe('200/ok');   // the one try left
  });

  it('timed out: 504, charged its reservation, the step freed with one try left, and reserved back to its value before the turn', async () => {
    const mem = memLedger();
    const c = await chain(mem, () => NOW);
    const R = await reserveOf(c.msgs);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let started = false;
    const slow = (async () => { started = true; await gate; return new Response(JSON.stringify(msg([{ type: 'text', text: 'ok' }])), { status: 200 }); }) as unknown as typeof fetch;
    const other = call(post(await turnReq([question('who controls quill ltd?')]), { origin: ORIGIN, 'cf-connecting-ip': '198.51.100.3' }), env(), deps({ fetch: slow, ledger: mem }));
    await waitFor(() => started);
    const prior = reservedOf(mem);
    const spent0 = spentOf(mem);
    expect(prior).toBeGreaterThan(0);
    expect(codeOf(await step2(c, deps({ fetch: fakeUpstream(['hang']).fetch, ledger: mem }), env({ UPSTREAM_TIMEOUT_MS: '60' })))).toBe('504/upstream_timeout');
    expect(reservedOf(mem)).toBe(prior);
    expect(spentOf(mem)).toBe(spent0 + R);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
    release();
    expect(codeOf(await other)).toBe('200/ok');
    expect(reservedOf(mem)).toBe(0);
  });
});

describe('SHOULD-A (c): a settle that throws and a lost begin answer end charged and cleared, like a timeout (never released uncharged)', () => {
  it('spend() throws: 503 door_error and nothing handed out; after its hold the reservation is charged and the step freed', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    expect(codeOf(await step2(c, deps({ fetch: fakeUpstream([costing(405)]).fetch, ledger: hooked(mem, { spend: 'throw' }), now: () => now })))).toBe('503/door_error');
    now = NOW + H;
    const other = await chain(mem, () => now, 'who controls quill ltd?', '198.51.100.3');
    expect(reservedOf(mem)).toBe(0);
    expect(spentOf(mem)).toBe(spent0 + R + other.spent);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });

  it('begin applied but its answer lost: 503 door_error, no upstream call; after its hold the reservation is charged and the step freed; the question stays counted', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const R1 = await reserveOf([question('who owns hollow oak?')]);
    const spent0 = spentOf(mem);
    const up = fakeUpstream([answer()]);
    const lost = hooked(mem, { beginLost: true });
    expect(codeOf(await step2(c, deps({ fetch: up.fetch, ledger: lost, now: () => now })))).toBe('503/door_error');
    expect(codeOf(await call(post(await turnReq([question('who owns hollow oak?')])), env(), deps({ fetch: up.fetch, ledger: lost, now: () => now })))).toBe('503/door_error');
    expect(up.calls).toHaveLength(0);
    const visitors = () => Object.entries(mem.kv.dump()).filter(([k]) => k.startsWith('v:')).map(([, v]) => v as number).sort();
    expect(visitors()).toEqual([2]);                                 // the lost turn 1 is counted, as a timed-out turn 1 is
    now = NOW + H;
    const other = await chain(mem, () => now, 'who controls quill ltd?', '198.51.100.3');
    expect(reservedOf(mem)).toBe(0);
    expect(spentOf(mem)).toBe(spent0 + R + R1 + other.spent);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
    expect(visitors()).toEqual([1, 2]);
  });

  it('a settle that reaches the ledger after its hold ran out: the hold was already charged as a timeout, so nothing more is charged and no answer is handed out (504)', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    let otherSpent = 0;
    const late = (async () => {
      now = NOW + H;                                                 // the turn's hold runs out before its settle arrives ...
      otherSpent = (await chain(mem, () => now, 'who controls quill ltd?', '198.51.100.3')).spent;   // ... and another begin settles it
      return new Response(JSON.stringify(msg([{ type: 'text', text: 'ok' }], 'end_turn', { input_tokens: 4050, output_tokens: 0 })), { status: 200 });   // 405 micro
    }) as unknown as typeof fetch;
    expect(codeOf(await step2(c, deps({ fetch: late, ledger: mem, now: () => now })))).toBe('504/upstream_timeout');
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R + otherSpent, 0]);   // the reservation once, not the reservation plus 405
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });
});

describe('SHOULD-A: killed turns no longer pin the day (autosec-2; re-review probe L6, where 150 killed big turns pinned it)', () => {
  it('150 killed turns with near-64 KB bodies from 3 IPs each settle at their real cost after the client has gone: nothing stays reserved, a new visitor is served', async () => {
    const w = worker();
    for (let i = 0; i < 150; i++) {
      const ip = `10.9.${Math.floor(i / 50)}.1`;                     // 50 counted questions per IP
      const c = await w.chain(`who controls chain ${i}?`, ip, 7, 8192);   // step 2 carries 7 tool results of 8 KB: about 57 KB
      const inv = cfInvocation(w.base);
      void entry.fetch(post(await turnReq(c.msgs, c.sig, c.spent), { origin: ORIGIN, 'cf-connecting-ip': ip }), inv.env, inv.ctx);
      await waitFor(() => w.up.held.length === i + 1);
      inv.disconnect();
      w.up.held[i]!(costing(125));
      await inv.settled();
    }
    expect(w.reserved()).toBe(0);
    expect(w.holds()).toEqual([]);
    expect(w.spent()).toBe(150 * (125 + 125));
    expect((await w.ask(get())).body).toMatchObject({ ok: true, budget: 'ok' });
    w.up.queue.push(answer());
    expect(codeOf(await w.ask(post(await turnReq([question('who controls quill ltd?')]), { origin: ORIGIN, 'cf-connecting-ip': '192.0.2.200' })))).toBe('200/ok');
  }, 60_000);
});

describe('SHOULD-A (b): one deadline for the whole turn, 24 s from its begin (closes N5); after it the turn is settled like a timeout', () => {
  it('24 s: under the ruling\'s 25 s and the tab\'s 30 s; with Cloudflare\'s 30 s waitUntil window after it, still inside a turn\'s 60 s hold', () => {
    expect(TURN_DEADLINE_MS).toBe(24_000);
    expect(TURN_HOLD_MS).toBe(60_000);
    expect(TURN_DEADLINE_MS + 30_000).toBeLessThanOrEqual(TURN_HOLD_MS);
  });

  it('a 5xx late in the turn is not retried when the retry would not fit before the deadline: 502, one call, nothing charged, the step freed', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const spent0 = spentOf(mem);
    let n = 0;
    const f = (async () => {
      n++;
      if (n > 1) return new Response(JSON.stringify(msg([{ type: 'text', text: 'ok' }])), { status: 200 });
      now += 23_000;                                                 // the 529 comes 23 s in: 1 s left, the retry needs 0.8 s + 5 s
      return new Response('{"type":"error"}', { status: 529 });
    }) as unknown as typeof fetch;
    const d = deps({ fetch: f, ledger: mem, now: () => now });
    expect(codeOf(await step2(c, d))).toBe('502/upstream_error');
    expect(n).toBe(1);
    expect(d.sleeps).toEqual([]);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0, 0]);   // a 529 is not billed
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent, busy: false, tries: 1 });
  });

  it('a call that starts near the deadline is cut there, not after the 20 s attempt timeout: 504, charged its reservation, the step freed', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const up = fakeUpstream(['hang']);
    const d = deps({ fetch: up.fetch, ledger: hooked(mem, { atBegin: () => { now += 23_950; } }), now: () => now });   // begin answers 50 ms before it
    const t0 = Date.now();
    expect(codeOf(await step2(c, d))).toBe('504/upstream_timeout');  // the default 20 s attempt timeout is in force here
    expect(Date.now() - t0).toBeLessThan(2_500);
    expect(up.calls).toHaveLength(1);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R, 0]);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  }, 3_000);

  it('a turn whose begin answers after the deadline makes no call and is settled like a timeout: 504, charged its reservation, the step freed', async () => {
    let now = NOW;
    const mem = memLedger();
    const c = await chain(mem, () => now);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const up = fakeUpstream([answer()]);
    const d = deps({ fetch: up.fetch, ledger: hooked(mem, { atBegin: () => { now += 24_001; } }), now: () => now });
    expect(codeOf(await step2(c, d))).toBe('504/upstream_timeout');
    expect(up.calls).toHaveLength(0);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R, 0]);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });
});

describe('SHOULD-B: the catch around callAnthropic (re-review mutation ML3, probe L4)', () => {
  it('529, then the retry wait throws, so callAnthropic throws: the turn is still settled: 502, charged its reservation, reserved back, the step freed', async () => {
    const mem = memLedger();
    const c = await chain(mem, () => NOW);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const up = fakeUpstream([upErr(529, 'overloaded'), answer()]);
    expect(codeOf(await step2(c, deps({ fetch: up.fetch, ledger: mem, sleep: async () => { throw new Error('sleep failed'); } })))).toBe('502/upstream_error');
    expect(up.calls).toHaveLength(1);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R, 0]);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });

  it('the probe L4 as written (a network error, then a retry wait that throws): since N8 there is no retry, and the turn ends in the same state', async () => {
    const mem = memLedger();
    const c = await chain(mem, () => NOW);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const up = fakeUpstream(['network', answer()]);
    expect(codeOf(await step2(c, deps({ fetch: up.fetch, ledger: mem, sleep: async () => { throw new Error('sleep failed'); } })))).toBe('502/upstream_error');
    expect(up.calls).toHaveLength(1);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R, 0]);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });
});

describe('N8 and N10: the Worker never sends a turn twice when the first one may have been billed', () => {
  it('N8: a network error is never sent again: one call, 502 upstream_error, charged its reservation (the lost attempt may have been billed)', async () => {
    const mem = memLedger();
    const c = await chain(mem, () => NOW);
    const R = await reserveOf(c.msgs);
    const spent0 = spentOf(mem);
    const up = fakeUpstream(['network', answer()]);
    const d = deps({ fetch: up.fetch, ledger: mem });
    expect(codeOf(await step2(c, d))).toBe('502/upstream_error');
    expect(up.calls).toHaveLength(1);
    expect(d.sleeps).toEqual([]);
    expect([spentOf(mem), reservedOf(mem)]).toEqual([spent0 + R, 0]);
    expect(qOf(mem, c.qid)).toEqual({ next: 2, spent: c.spent + R, busy: false, tries: 1 });
  });

  it('N10: the Worker never resends a turn on its own: what may have been billed goes out once, the one retry follows only an error status, and nothing afterwards (health, a hold running out, the next question) calls again', async () => {
    const cases: [string, UpStep[], number][] = [
      ['answer', [answer()], 1], ['timeout', ['hang'], 1], ['network error', ['network'], 1], ['billed 200, body unreadable', [{ status: 200, text: '{"content": [' }], 1],
      ['401', [upErr(401, 'bad key')], 1], ['429', [upErr(429, 'slow')], 1], ['400', [upErr(400, 'bad')], 1],
      ['529, 529', [upErr(529, 'x'), upErr(529, 'x')], 2], ['500, then an answer', [upErr(500, 'x'), answer()], 2],
    ];
    const seen: string[] = [];
    for (const [name, steps] of cases) {
      let now = NOW;
      const mem = memLedger();
      const up = fakeUpstream([...steps, answer()]);                 // one more answer stands ready, so a resend would be seen
      const e = env({ UPSTREAM_TIMEOUT_MS: '60' });
      await call(post(await turnReq([question()])), e, deps({ fetch: up.fetch, ledger: mem, now: () => now }));
      const first = up.calls.length;
      await call(get(), e, deps({ ledger: mem, now: () => now }));
      now = NOW + H;                                                 // every hold has run out
      await call(get(), e, deps({ ledger: mem, now: () => now }));
      await call(post(await turnReq([question('who controls quill ltd?')]), { origin: ORIGIN, 'cf-connecting-ip': '198.51.100.3' }), e, deps({ fetch: fakeUpstream([answer()]).fetch, ledger: mem, now: () => now }));
      seen.push(`${name}: ${first}, later ${up.calls.length}`);
    }
    expect(seen).toEqual(cases.map(([name, , sent]) => `${name}: ${sent}, later ${sent}`));
  });

  it('N10, the tab side: the S1 loop over the door gives up on the first error and never sends that turn again', async () => {
    const up = fakeUpstream([toolUse('toolu_1', 'owners_of', { id: 'c:ZZ000501' }), 'hang', answer()]);
    const d = deps({ fetch: up.fetch });
    const e = env({ UPSTREAM_TIMEOUT_MS: '60' });
    const client = {
      async turn(req: TurnRequest): Promise<TurnReply> {
        const s = await call(post(req), e, d);
        return s.status === 200 ? { ok: true, turn: s.body as unknown as TurnResponse } : { ok: false, code: (s.body as { error: { code: string } }).error.code as never };
      },
    };
    const out = await runQuestion('Who controls Brindle Mill Foods Ltd?', { engine: createPageEngine(FIXTURE), client, firstProof: async () => 'fixture-verification' });
    expect(out).toMatchObject({ kind: 'failed', code: 'upstream_timeout' });
    expect(up.calls).toHaveLength(2);                                // turn 1, then step 2 once
  });
});
