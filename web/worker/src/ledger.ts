// The ledger (design sec 3 ledger.ts, sec 5; S2 fix round MUST-1, MUST-2, SHOULD-5; S2b SHOULD-A): questions per visitor per UTC day,
// the steps of each question, the daily budget with one reservation per turn in flight, and two latches. The logic holds no clock and
// does no I/O beyond the key-value store it is given: budget.ts runs it inside the Durable Object over its storage, memLedger runs it
// in memory (tests and the local door). The day and the time come from the caller. Older days are deleted on write. Each operation runs alone, after the one before
// it has finished (as the Durable Object runs them), so two turns can never both take the last of the budget or the same step.
// Keys: 'day' (the current UTC day), 'spent' (micro-USD spent that day), 'reserved' (micro-USD held by turns in flight),
// 'v:<visitor hash>' (questions that day), 'q:<question id>' = {next, spent, busy, tries} (the step the question may take next, what
// it has spent, whether a step is in flight, how often the next step was tried), 't:<turn id>' = {micro, until, q, step} (S2b: a turn
// in flight, holding its reservation until its own spend() or until its hold runs out, and the question and step it took),
// 'latch:key_bad' = {fp, until} (the fingerprint of a key Anthropic refused, for 15 minutes), 'latch:credit' (the day Anthropic said
// the credit ran out), 'latch:door_locked' = until (S2d: when a begin last threw, plus DOOR_LOCKED_MS; 0 once a begin answered ok since).

export type BudgetLevel = 'ok' | 'low' | 'exhausted';

/** How long a refused key stays refused. A 401 is free, so trying the key again after this costs nothing. */
export const KEY_BAD_TTL_MS = 15 * 60_000;

/**
 * How long a turn holds its reservation for its own settle (S2b SHOULD-A). A turn still unsettled after this (the runtime killed it,
 * its spend() failed, or its begin answer was lost) is settled by the next begin() (by a later one when more than EXPIRE_MAX ran out
 * at once) as a timeout is: its reservation is CHARGED, never released (the call may still have been billed), and its step is no
 * longer in flight (that try is used, the step does not move on).
 * It is longer than the door's deadline (index.ts TURN_DEADLINE_MS) plus Cloudflare's 30 s waitUntil window, so a turn that can still
 * settle by itself is never settled here.
 */
export const TURN_HOLD_MS = 60_000;

/**
 * The most holds one begin() settles once they have run out (S2c, S2b review MUST-1). A Durable Object's put takes at most 128 pairs
 * (its delete at most 128 keys), and the expiry writes one q: record per later turn it settles, plus spent and reserved, in one put:
 * at most 102 pairs, then one delete of at most 100 holds. Holds past this wait for the next begins (each takes up to 100 more). A
 * hold that waits is still held, so it is still counted in reserved: the budget check is the same, its step only stays busy longer.
 */
export const EXPIRE_MAX = 100;

/**
 * How long health says door_locked after a begin() threw (S2d, Orbit): a storage call or the expiry failed, so the door could
 * not take that question, and the page should offer Without AI instead. A later begin that answers ok ends it at once. With no such
 * begin (the page offers no AI meanwhile, so none may come), it runs out after this, and the next question tries the door again: if
 * that begin throws too, the lock starts again from then. Short, so a passing storage fault keeps the AI off for minutes, not hours.
 */
export const DOOR_LOCKED_MS = 5 * 60_000;

/** ok below 80 percent, low from 80 percent, exhausted from 100 percent. Integers only; a zero budget is exhausted. */
export function budgetLevel(spent: number, budget: number): BudgetLevel {
  if (spent >= budget) return 'exhausted';
  return spent * 5 >= budget * 4 ? 'low' : 'ok';
}

export interface KV {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

/** One step of a question: its id (sig.ts questionId) and the turn number (turn n is step n; turn 1 makes the question). */
export interface StepRef { id: string; step: number }

export interface BeginOp {
  day: string; nowMs: number; budgetMicro: number; keyFp: string;
  /** Turn 1: the hashed visitor, counted against perDay. Later turns: null (not counted). */
  visitor: string | null; perDay: number;
  /** Later turns: the step to take, refused unless it is the question's next one, not in flight and not out of tries. Turn 1: null. */
  question: StepRef | null; ceilingMicro: number; maxTries: number;
  /** The worst case of this turn's upstream call (cost.ts worstCaseMicro), held until spend() settles it. */
  reserveMicro: number;
  /** This turn's id, new for each turn (the door makes a random one): the reservation is held under it until spend() names it. */
  turn: string;
}
export type BeginResult =
  | { ok: true; day: string; used: number | null; cap: number }
  | { ok: false; code: 'bad_sig' | 'question_ceiling' | 'upstream_auth' | 'budget_exhausted' | 'daily_cap' };
export interface SpendOp {
  /** The day begin() answered with. If the day rolled since, the roll already dropped that reservation and question: only the spend counts. */
  day: string; budgetMicro: number;
  /** The real charge (0 for a failure nothing was billed for), and the reservation begin() made, released here. */
  micro: number; reserveMicro: number;
  /** The step begun and whether it was answered (a 200). Turn 1 answered makes the question: step 1, next 2. null: no question. */
  question: (StepRef & { ok: boolean }) | null;
  /** The turn begun: the reservation it holds (which must equal reserveMicro) is released here. No turn: a plain charge that releases
   * nothing, so reserveMicro must be 0. */
  turn?: string;
}
/** expired: the turn's hold had run out first, so the ledger had already settled it as a timeout; nothing more was charged or moved. */
export interface SpendResult { budget: BudgetLevel; question_spent: number | null; expired?: true }
/** reserveMicro: the smallest turn's reservation; health says exhausted once even that no longer fits. */
export interface StateOp { day: string; nowMs: number; budgetMicro: number; keyFp: string; reserveMicro: number }
export interface LatchOp { kind: 'key_bad' | 'credit'; day: string; nowMs: number; keyFp: string }
/** locked (S2d): a begin threw less than DOOR_LOCKED_MS ago and none has answered ok since; health says door_locked. Absent otherwise. */
export interface LedgerState { budget: BudgetLevel; key_bad: boolean; credit_out: boolean; locked?: true }

/** What the door asks of a ledger. Every call may throw (an unreachable object): the door then fails closed. */
export interface LedgerPort {
  /** Before an upstream call: checks the step, the question's ceiling, the latches, the budget with this turn's reservation, the 50 a day. */
  begin(op: BeginOp): Promise<BeginResult>;
  /** After it: adds the real charge, releases the turn's reservation, settles the step (moves next on only on a 200). */
  spend(op: SpendOp): Promise<SpendResult>;
  state(op: StateOp): Promise<LedgerState>;
  latch(op: LatchOp): Promise<void>;
}

const isNat = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const num = (x: unknown): number => (isNat(x) ? x : 0);

interface Question { next: number; spent: number; busy: boolean; tries: number }
function asQuestion(x: unknown): Question | null {
  if (typeof x !== 'object' || x === null) return null;
  const q = x as Record<string, unknown>;
  return isNat(q.next) && isNat(q.spent) && typeof q.busy === 'boolean' && isNat(q.tries) ? { next: q.next, spent: q.spent, busy: q.busy, tries: q.tries } : null;
}

/** A turn in flight (key t:<turn id>): its reservation, when its hold runs out, and the question (null on turn 1) and step it took. */
interface Hold { micro: number; until: number; q: string | null; step: number }
function asHold(x: unknown): Hold | null {
  if (typeof x !== 'object' || x === null) return null;
  const h = x as Record<string, unknown>;
  return isNat(h.micro) && isNat(h.until) && (h.q === null || typeof h.q === 'string') && isNat(h.step) ? { micro: h.micro, until: h.until, q: h.q, step: h.step } : null;
}

export class Ledger implements LedgerPort {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: KV) {}

  /** Runs `fn` after every operation before it has finished, so it sees the store alone. */
  private alone<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  /** Move to `day` if it is newer than the stored day (deleting the old day's visitors, questions, spend and reservations); a late request never moves the day back. */
  private async today(day: string): Promise<string> {
    const cur = await this.store.get('day');
    if (typeof cur === 'string' && cur >= day) return cur;
    await this.store.delete([...(await this.store.list('v:')), ...(await this.store.list('q:'))]);
    await this.store.delete(await this.store.list('t:'));      // the old day's holds go with its reservations
    await this.store.put({ day, spent: 0, reserved: 0 });
    return day;
  }

  /**
   * Settles as timeouts the turns whose hold has run out by `nowMs` (TURN_HOLD_MS), at most EXPIRE_MAX of them: each reservation is
   * charged (moved into spent, never released uncharged: the call may have been billed), and its step is no longer in flight (the try
   * is used; next stays). One put moves the totals and frees the steps; one delete then drops exactly the holds that put charged.
   */
  private async expire(nowMs: number): Promise<void> {
    const due: [string, Hold][] = [];
    for (const key of await this.store.list('t:')) {
      if (due.length === EXPIRE_MAX) break;                      // the rest wait, still held, for the next begins (S2c)
      const h = asHold(await this.store.get(key));
      if (h !== null && nowMs >= h.until) due.push([key, h]);
    }
    if (due.length === 0) return;
    let spent = num(await this.store.get('spent'));
    let reserved = num(await this.store.get('reserved'));
    const entries: Record<string, unknown> = {};
    for (const [, h] of due) {
      spent += h.micro;
      reserved = Math.max(0, reserved - h.micro);
      if (h.q === null) continue;
      const key = `q:${h.q}`;
      const q = asQuestion(entries[key] ?? (await this.store.get(key)));
      if (q !== null && q.busy && q.next === h.step) entries[key] = { ...q, spent: q.spent + h.micro, busy: false };
    }
    await this.store.put({ ...entries, spent, reserved });
    await this.store.delete(due.map(([key]) => key));
  }

  private async latches(day: string, nowMs: number, keyFp: string): Promise<{ key_bad: boolean; credit_out: boolean; locked?: true }> {
    const [kb, credit, door] = [await this.store.get('latch:key_bad'), await this.store.get('latch:credit'), await this.store.get('latch:door_locked')];
    const k = typeof kb === 'object' && kb !== null ? (kb as Record<string, unknown>) : null;
    const lt = { key_bad: k !== null && k.fp === keyFp && typeof k.until === 'number' && nowMs < k.until, credit_out: credit === day };
    return isNat(door) && nowMs < door ? { ...lt, locked: true } : lt;   // S2d: a begin threw lately, and none has answered ok since
  }

  /**
   * Runs one begin (S2d). If it throws (a storage call or the expiry failed), the door could not take that question: the lock is
   * written, so health says door_locked for DOOR_LOCKED_MS from now, or until a begin answers ok. Best effort: if the storage refuses
   * this write too, the begin's own error still goes to the door, which answers door_error either way.
   */
  private async lockOnThrow<T>(nowMs: number, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      try { await this.store.put({ 'latch:door_locked': nowMs + DOOR_LOCKED_MS }); } catch { /* the begin's own error, below */ }
      throw e;
    }
  }

  begin(op: BeginOp): Promise<BeginResult> {
    return this.alone(() => this.lockOnThrow(op.nowMs, async () => {
      const day = await this.today(op.day);
      await this.expire(op.nowMs);                               // turns whose hold ran out are settled first, so their steps are free
      const hold = `t:${op.turn}`;
      if ((await this.store.get(hold)) !== undefined) throw new RangeError('a turn is begun once');
      const entries: Record<string, unknown> = {};
      if (op.question !== null) {
        const key = `q:${op.question.id}`;
        const q = asQuestion(await this.store.get(key));
        if (q === null || q.next !== op.question.step || q.busy || q.tries >= op.maxTries) return { ok: false, code: 'bad_sig' };
        if (q.spent >= op.ceilingMicro) return { ok: false, code: 'question_ceiling' };
        entries[key] = { ...q, busy: true, tries: q.tries + 1 };
      }
      const lt = await this.latches(day, op.nowMs, op.keyFp);
      if (lt.key_bad) return { ok: false, code: 'upstream_auth' };
      const spent = num(await this.store.get('spent'));
      const reserved = num(await this.store.get('reserved'));
      const held = spent + reserved;                             // exhausted at 100 percent, and no turn whose worst case does not fit
      if (lt.credit_out || held >= op.budgetMicro || held + op.reserveMicro > op.budgetMicro) return { ok: false, code: 'budget_exhausted' };
      entries.reserved = reserved + op.reserveMicro;
      entries[hold] = { micro: op.reserveMicro, until: op.nowMs + TURN_HOLD_MS, q: op.question?.id ?? null, step: op.question?.step ?? 1 };
      let used: number | null = null;
      if (op.visitor !== null) {
        const key = `v:${op.visitor}`;
        const n = num(await this.store.get(key));
        if (n >= op.perDay) return { ok: false, code: 'daily_cap' };
        used = n + 1;
        entries[key] = used;
      }
      if (lt.locked) entries['latch:door_locked'] = 0;           // S2d: this begin answers ok, so the door takes questions again
      await this.store.put(entries);
      return { ok: true, day, used, cap: op.perDay };
    }));
  }

  spend(op: SpendOp): Promise<SpendResult> {
    return this.alone(async () => {
      if (!isNat(op.micro) || !isNat(op.reserveMicro)) throw new RangeError('spend and reservation must be non-negative safe integers');
      if (op.turn === undefined && op.reserveMicro !== 0) throw new RangeError('a reservation is released only by the turn that holds it');
      const day = await this.today(op.day);
      const same = day === op.day;
      const hold = same && op.turn !== undefined ? `t:${op.turn}` : null;   // after a day roll the roll has dropped the hold
      if (hold !== null) {
        const h = asHold(await this.store.get(hold));
        if (h === null) {                                        // its hold ran out first: already charged as a timeout, step freed
          const held = num(await this.store.get('spent')) + num(await this.store.get('reserved'));
          return { budget: budgetLevel(held, op.budgetMicro), question_spent: null, expired: true };
        }
        if (h.micro !== op.reserveMicro) throw new RangeError('the reservation is not the one its turn holds');
      }
      const spent = num(await this.store.get('spent')) + op.micro;
      const reserved = same ? Math.max(0, num(await this.store.get('reserved')) - op.reserveMicro) : num(await this.store.get('reserved'));
      const entries: Record<string, unknown> = { spent, reserved };
      let questionSpent: number | null = null;
      if (same && op.question !== null) {
        const key = `q:${op.question.id}`;
        if (op.question.step === 1) {
          if (op.question.ok) {
            questionSpent = op.micro;
            entries[key] = { next: 2, spent: op.micro, busy: false, tries: 0 };
          }
        } else {
          const q = asQuestion(await this.store.get(key));
          if (q !== null && q.busy && q.next === op.question.step) {
            questionSpent = q.spent + op.micro;
            entries[key] = op.question.ok ? { next: q.next + 1, spent: questionSpent, busy: false, tries: 0 } : { ...q, spent: questionSpent, busy: false };
          }
        }
      }
      await this.store.put(entries);
      if (hold !== null) await this.store.delete([hold]);
      return { budget: budgetLevel(spent + reserved, op.budgetMicro), question_spent: questionSpent };
    });
  }

  state(op: StateOp): Promise<LedgerState> {
    return this.alone(async () => {
      const day = await this.today(op.day);
      const lt = await this.latches(day, op.nowMs, op.keyFp);
      const held = num(await this.store.get('spent')) + num(await this.store.get('reserved'));
      return { budget: held + op.reserveMicro > op.budgetMicro ? 'exhausted' : budgetLevel(held, op.budgetMicro), ...lt };
    });
  }

  latch(op: LatchOp): Promise<void> {
    return this.alone(async () => {
      const day = await this.today(op.day);
      await this.store.put(op.kind === 'key_bad' ? { 'latch:key_bad': { fp: op.keyFp, until: op.nowMs + KEY_BAD_TTL_MS } } : { 'latch:credit': day });
    });
  }
}

/** An in-memory store. dump() is for tests. */
export function memKV(): KV & { dump(): Record<string, unknown> } {
  const map = new Map<string, unknown>();
  return {
    async get(key) { return map.get(key); },
    async put(entries) { for (const [k, v] of Object.entries(entries)) map.set(k, v); },
    async delete(keys) { for (const k of keys) map.delete(k); },
    async list(prefix) { return [...map.keys()].filter((k) => k.startsWith(prefix)); },
    dump() { return Object.fromEntries(map); },
  };
}

/** The ledger in memory: tests and the local door (dev.ts). One per process, so its counts reset on restart. */
export function memLedger(): Ledger & { kv: ReturnType<typeof memKV> } {
  const kv = memKV();
  return Object.assign(new Ledger(kv), { kv });
}
