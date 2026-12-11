// The Budget Durable Object (design sec 1 table, sec 3 budget.ts): one global object, named 'budget', runs the Ledger over its own
// storage, so every Worker isolate sees the same counts, spend and latches. A Durable Object handles one event at a time and holds new
// events while its storage calls run, so each ledger operation is atomic. doLedger() is the door's client: one POST per operation;
// any failure throws, and the door fails closed (door_error).
import type { DurableObjectNamespace, DurableObjectState, DurableObjectStorage } from './cf';
import { Ledger, type BeginOp, type KV, type LatchOp, type LedgerPort, type SpendOp, type StateOp, type StepRef } from './ledger';
import { QID } from './sig';

const OBJECT_NAME = 'budget';
const DELETE_BATCH = 128; // the storage API's limit per delete call

/** The ledger's key-value view of a Durable Object's storage. */
export function storageKV(storage: DurableObjectStorage): KV {
  return {
    get: (key) => storage.get(key),
    put: (entries) => storage.put(entries),
    async delete(keys) {
      for (let i = 0; i < keys.length; i += DELETE_BATCH) await storage.delete(keys.slice(i, i + DELETE_BATCH));
    },
    async list(prefix) { return [...(await storage.list({ prefix })).keys()]; },
  };
}

type Op = ({ op: 'begin' } & BeginOp) | ({ op: 'spend' } & SpendOp) | ({ op: 'state' } & StateOp) | ({ op: 'latch' } & LatchOp);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A turn id as the door makes them (index.ts): 128 random bits as 32 lowercase hex. Every begin names its turn, and so does every
 * spend except a plain charge that releases no reservation (reserveMicro 0), as ledger.ts allows (S2b). */
const TURN = /^[0-9a-f]{32}$/;
const isNat = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const isStr = (x: unknown): x is string => typeof x === 'string';
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** A step reference: null, or {id: 32 hex, step: a turn number from `min`} (with ok: boolean when `withOk`). undefined = malformed. */
function stepRef(x: unknown, min: number, withOk: false): StepRef | null | undefined;
function stepRef(x: unknown, min: number, withOk: true): (StepRef & { ok: boolean }) | null | undefined;
function stepRef(x: unknown, min: number, withOk: boolean): (StepRef & { ok?: boolean }) | null | undefined {
  if (x === null) return null;
  if (!isObj(x) || !isStr(x.id) || !QID.test(x.id) || !isNat(x.step) || x.step < min) return undefined;
  if (!withOk) return { id: x.id, step: x.step };
  return typeof x.ok === 'boolean' ? { id: x.id, step: x.step, ok: x.ok } : undefined;
}

/** The operation if it is well formed, else null. */
function parseOp(x: unknown): Op | null {
  if (!isObj(x)) return null;
  const o = x;
  if (!isStr(o.day) || !DAY.test(o.day)) return null;
  switch (o.op) {
    case 'begin': {
      const question = stepRef(o.question, 2, false);
      return question !== undefined && (o.visitor === null || isStr(o.visitor)) && isNat(o.nowMs) && isNat(o.perDay) && isNat(o.budgetMicro)
        && isStr(o.keyFp) && isNat(o.ceilingMicro) && isNat(o.maxTries) && isNat(o.reserveMicro) && isStr(o.turn) && TURN.test(o.turn)
        ? { op: 'begin', day: o.day, nowMs: o.nowMs, visitor: o.visitor as string | null, perDay: o.perDay, budgetMicro: o.budgetMicro, keyFp: o.keyFp,
          question, ceilingMicro: o.ceilingMicro, maxTries: o.maxTries, reserveMicro: o.reserveMicro, turn: o.turn } : null;
    }
    case 'spend': {
      const question = stepRef(o.question, 1, true);
      const turn = o.turn === undefined && o.reserveMicro === 0 ? undefined : isStr(o.turn) && TURN.test(o.turn) ? o.turn : null;
      return question !== undefined && turn !== null && isNat(o.micro) && isNat(o.budgetMicro) && isNat(o.reserveMicro)
        ? { op: 'spend', day: o.day, micro: o.micro, budgetMicro: o.budgetMicro, reserveMicro: o.reserveMicro, question,
          ...(turn === undefined ? {} : { turn }) } : null;
    }
    case 'state':
      return isNat(o.nowMs) && isNat(o.budgetMicro) && isStr(o.keyFp) && isNat(o.reserveMicro)
        ? { op: 'state', day: o.day, nowMs: o.nowMs, budgetMicro: o.budgetMicro, keyFp: o.keyFp, reserveMicro: o.reserveMicro } : null;
    case 'latch':
      return (o.kind === 'key_bad' || o.kind === 'credit') && isNat(o.nowMs) && isStr(o.keyFp)
        ? { op: 'latch', day: o.day, nowMs: o.nowMs, kind: o.kind, keyFp: o.keyFp } : null;
    default:
      return null;
  }
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export class Budget {
  private readonly ledger: Ledger;

  constructor(state: DurableObjectState, _env?: unknown) {
    this.ledger = new Ledger(storageKV(state.storage));
  }

  async fetch(request: Request): Promise<Response> {
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return json({ error: 'bad op' }, 400);
    }
    const op = parseOp(raw);
    if (!op) return json({ error: 'bad op' }, 400);
    switch (op.op) {
      case 'begin': return json(await this.ledger.begin(op));
      case 'spend': return json(await this.ledger.spend(op));
      case 'state': return json(await this.ledger.state(op));
      case 'latch': await this.ledger.latch(op); return json({ ok: true });
    }
  }
}

/** The door's ledger over the BUDGET binding. A missing binding, a failed call or a non-200 answer throws. */
export function doLedger(ns: DurableObjectNamespace | undefined): LedgerPort {
  const send = async <T>(op: Op): Promise<T> => {
    if (!ns) throw new Error('BUDGET binding missing');
    const stub = ns.get(ns.idFromName(OBJECT_NAME));
    const res = await stub.fetch('https://budget/op', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(op) });
    if (res.status !== 200) throw new Error(`ledger answered ${res.status}`);
    return (await res.json()) as T;
  };
  return {
    begin: (op) => send({ op: 'begin', ...op }),
    spend: (op) => send({ op: 'spend', ...op }),
    state: (op) => send({ op: 'state', ...op }),
    latch: async (op) => { await send({ op: 'latch', ...op }); },
  };
}
