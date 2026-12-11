// The door Worker (design STEP3-BUILD sec 1 table and steps 2 and 4, sec 3, sec 4, sec 5): a thin, closed proxy that holds the key.
// Routes: OPTIONS (CORS preflight), GET /v1/health, POST /v1/agent/turn; anything else is 404 not_found.
// A turn, first failure wins: bad_origin, closed, no_key, then validateTurn (too_large .. bad_sig, validate.ts), the human check on
// turn 1 (L5 seam), the ledger's begin (the step: usable once, not in flight, at most STEP_TRIES tries, else bad_sig; the question's
// ceiling from the ledger's own count; latches; the daily budget with this turn's worst case reserved; 50 a day on turn 1; unreachable
// = door_error), then one upstream call. The ledger's spend then settles the real cost against the reservation and the step, before
// anything is returned (S2 fix round MUST-1, MUST-2). S2b (SHOULD-A): the entry hands the whole turn to ctx.waitUntil, so a client
// that goes away does not cancel the settle; one deadline (TURN_DEADLINE_MS from the begin) bounds the upstream work, after which the
// turn is settled as a timeout; a turn the door cannot settle is settled by the ledger when its hold runs out, its reservation charged.
// Logging: one line per request, route, status and code only.
import { ARM, HEALTH_FORMAT, type DoorCode, type HealthBody, type Message, type TurnRequest, type TurnResponse } from '../../src/agent/contract';
import { sha256Hex } from '../../src/agent/canonical';
import type { ExecutionContext } from './cf';
import { originAllowed, readConfig, type DoorConfig, type Env } from './config';
import { costMicro, worstCaseMicro } from './cost';
import { doLedger } from './budget';
import type { LedgerPort, SpendResult } from './ledger';
import { hasVerifierSecret, humanOk } from './locks/human';
import { outputFilter } from './locks/outputFilter';
import { questionId, turnSig } from './sig';
import { buildUpstream, callAnthropic, type UpstreamResult } from './upstream';
import { DOOR_STATUS, MAX_BODY_BYTES, errBody, validateTurn } from './validate';

export { Budget } from './budget';

export interface DoorDeps {
  ledger: LedgerPort;
  /** The upstream fetch (a fake in tests). */
  fetch: typeof fetch;
  /** Siteverify transport, independent of the model transport. */
  verifyFetch?: typeof fetch;
  /** The clock in ms (a fake in tests). */
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** The local door only (dev.ts): localhost origins, local tools with no Origin, health key 'own'. Never set by the Worker entry. */
  dev?: boolean;
}

interface Out { status: number; body: unknown; code: string }

/** How often one step of a question may be tried: once, and once more after a failure. Then the step is refused (bad_sig). */
export const STEP_TRIES = 2;

/**
 * One deadline for the whole turn, counted from the moment it reserves (S2b SHOULD-A, closes N5): every attempt and the one retry end
 * by then, and a turn past it is settled as a timeout (charged its reservation, its step freed). Under 25 s, so the settle lands inside
 * Cloudflare's 30 s waitUntil window after a disconnect and before the tab's own 30 s limit; the ledger's hold (TURN_HOLD_MS) is longer
 * than this plus that window. The clock starts at the begin, not at the request, so a client that sends its body slowly is never
 * charged for an upstream call that never ran.
 */
export const TURN_DEADLINE_MS = 24_000;

/** A new id for each turn: 128 random bits as 32 hex. The ledger holds the turn's reservation under it (budget.ts checks the form). */
const newTurnId = (): string => crypto.randomUUID().replace(/-/g, '');

const utf8Bytes = (text: string): number => new TextEncoder().encode(text).length;

/** The smallest turn's reservation (a one-letter question): health says exhausted once even that no longer fits. */
const smallestReserve = (cfg: DoorConfig): number =>
  worstCaseMicro(utf8Bytes(JSON.stringify(buildUpstream([{ role: 'user', content: [{ type: 'text', text: 'x' }] }], cfg))), cfg.maxTokens, cfg.prices);

const fail = (code: DoorCode, retryAfter?: number): Out => ({ status: DOOR_STATUS[code], body: errBody(code, retryAfter), code });

function respond(out: Out, cors: string | null): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (cors !== null) Object.assign(headers, { 'access-control-allow-origin': cors, vary: 'Origin' });
  return new Response(out.status === 204 ? null : JSON.stringify(out.body), { status: out.status, headers });
}

function preflight(cors: string): Response {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': cors, vary: 'Origin', 'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type', 'access-control-max-age': '600', 'cache-control': 'no-store',
    },
  });
}

/** The body, read at most MAX_BODY_BYTES + 1 bytes far, as strict UTF-8. */
async function readBody(req: Request): Promise<{ text: string; bytes: number } | DoorCode> {
  const declared = req.headers.get('content-length');
  if (declared !== null && /^\d+$/.test(declared) && Number(declared) > MAX_BODY_BYTES) return 'too_large';
  if (req.body === null) return { text: '', bytes: 0 };
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return 'too_large';
    }
    chunks.push(value);
  }
  const all = new Uint8Array(bytes);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.byteLength; }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(all), bytes };
  } catch {
    return 'bad_request';
  }
}

const SALTED = async (env: Env, ...parts: string[]): Promise<string> => sha256Hex([String(env.IP_SALT), ...parts].join('|'));
/** The visitor key of design sec 5: sha256(IP_SALT | day | CF-Connecting-IP). Held only in the ledger, never logged. */
const visitorKey = (env: Env, day: string, ip: string | null): Promise<string> => SALTED(env, day, ip ?? '');
/** Which key a key_bad latch belongs to: a salted hash, so a new key is tried again and no key text is stored. */
const keyFingerprint = async (env: Env): Promise<string> => (await SALTED(env, 'key', String(env.ANTHROPIC_API_KEY).trim())).slice(0, 16);

function secondsToMidnight(nowMs: number): number {
  const d = new Date(nowMs);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - nowMs) / 1000));
}

/**
 * GET /v1/health: ok true only when the door can take a question now. Otherwise ok false and the code: closed or no_key (config),
 * closed with budget exhausted (the ledger did not answer), key_bad, budget_exhausted, or door_locked (S2d, Orbit: a begin threw
 * in the Budget object lately, ledger.ts DOOR_LOCKED_MS). The lasting causes are told first. Health only reads the ledger (its state()
 * op): it never runs the expiry, takes a hold, charges or writes, except the day roll on the first operation of a UTC day.
 */
async function health(cfg: DoorConfig, deps: DoorDeps, env: Env): Promise<Out> {
  const base: HealthBody = {
    format: HEALTH_FORMAT, ok: false, code: null, arm: ARM, model: cfg.model, prompt_version: cfg.promptVersion, tool_schema: cfg.toolSchema,
    budget: 'ok', key: cfg.keyKind, limits: { questions_per_day: cfg.perDay, max_turns: cfg.maxTurns, max_tokens: cfg.maxTokens },
  };
  const with_ = (b: Partial<HealthBody>): Out => { const body = { ...base, ...b }; return { status: 200, body, code: body.code ?? 'ok' }; };
  if (cfg.state !== 'open') return with_({ code: cfg.state });
  if (!cfg.dev && !hasVerifierSecret(env.TURNSTILE_SECRET)) return with_({ code: 'closed' });
  let st;
  try {
    st = await deps.ledger.state({ day: cfg.day, nowMs: deps.now(), budgetMicro: cfg.budgetMicro, keyFp: await keyFingerprint(env), reserveMicro: smallestReserve(cfg) });
  } catch {
    return with_({ code: 'closed', budget: 'exhausted' });   // the ledger did not answer: fail closed
  }
  if (st.key_bad) return with_({ code: 'key_bad', budget: st.budget });
  if (st.credit_out || st.budget === 'exhausted') return with_({ code: 'budget_exhausted', budget: 'exhausted' });
  if (st.locked) return with_({ code: 'door_locked', budget: st.budget });   // S2d: a new question would get door_error now
  return with_({ ok: true, budget: st.budget });
}

async function turn(req: Request, cfg: DoorConfig, deps: DoorDeps, env: Env): Promise<Out> {
  if (cfg.state === 'closed') return fail('closed');
  if (cfg.state === 'no_key') return fail('no_key');
  const body = await readBody(req);
  if (typeof body === 'string') return fail(body);
  let payload: unknown;
  try {
    payload = JSON.parse(body.text);
  } catch {
    return fail('bad_request');
  }
  const bad = await validateTurn(payload, cfg, { sigKey: String(env.SIG_KEY), bodyBytes: body.bytes });
  if (bad) return { status: DOOR_STATUS[bad.error.code], body: bad, code: bad.error.code };
  const t = payload as TurnRequest;
  const first = t.messages.length === 1;
  if (first && !cfg.dev) {
    if (!hasVerifierSecret(env.TURNSTILE_SECRET)) return fail('closed');
    if (!deps.verifyFetch || !(await humanOk(t.human, env.TURNSTILE_SECRET, req.headers.get('origin'), deps.verifyFetch))) return fail('verification_failed');
  }

  const keyFp = await keyFingerprint(env);
  const visitor = first ? await visitorKey(env, cfg.day, req.headers.get('cf-connecting-ip')) : null;
  const step = (t.messages.length + 1) / 2;                      // turn n is step n
  const qid = first ? null : await questionId(t.messages);
  const upBody = buildUpstream(t.messages, cfg);
  const reserve = worstCaseMicro(utf8Bytes(JSON.stringify(upBody)), cfg.maxTokens, cfg.prices);
  const turnId = newTurnId();
  const deadline = deps.now() + TURN_DEADLINE_MS;
  let begun;
  try {
    begun = await deps.ledger.begin({
      day: cfg.day, nowMs: deps.now(), visitor, perDay: cfg.perDay, budgetMicro: cfg.budgetMicro, keyFp,
      question: qid === null ? null : { id: qid, step }, ceilingMicro: cfg.ceilingMicro, maxTries: STEP_TRIES, reserveMicro: reserve, turn: turnId,
    });
  } catch {
    return fail('door_error');                                   // if the begin was applied, its hold runs out and is charged (ledger.ts)
  }
  if (!begun.ok) return begun.code === 'daily_cap' ? fail('daily_cap', secondsToMidnight(deps.now())) : fail(begun.code);

  let up: UpstreamResult;
  try {
    up = await callAnthropic(upBody, env, deps.fetch, { timeoutMs: cfg.timeoutMs, deadlineMs: deadline, now: deps.now, ...(deps.sleep ? { sleep: deps.sleep } : {}) });
  } catch {
    up = { ok: false, code: 'upstream_error', status: null, maybeBilled: true };   // never expected; charged as if billed
  }
  let assistant: Message | null = null;
  let answerQid = qid;                                           // turn 1 answered: the question it makes
  if (up.ok) {
    try {
      const filtered = outputFilter(up.content);
      if (filtered.hits.length && !filtered.content.length) {
        up = { ok: false, code: 'no_answer', status: 200, usage: up.usage };
      } else {
        assistant = { role: 'assistant', content: filtered.content };
        if (first) answerQid = await questionId([t.messages[0]!, assistant]);
      }
    } catch {
      up = { ok: false, code: 'upstream_error', status: 200, usage: up.usage };
      assistant = null;
    }
  }
  const micro = up.usage !== undefined ? costMicro(up.usage, cfg.prices) : !up.ok && up.maybeBilled ? reserve : 0;
  let settled: SpendResult;
  try {
    settled = await deps.ledger.spend({
      day: begun.day, budgetMicro: cfg.budgetMicro, micro, reserveMicro: reserve, turn: turnId,
      question: answerQid === null ? null : { id: answerQid, step, ok: up.ok },
    });
    if (!up.ok && up.latch) await deps.ledger.latch({ kind: up.latch, day: cfg.day, nowMs: deps.now(), keyFp });
  } catch {
    return fail('door_error');                                   // a spend the ledger did not take is never handed out
  }
  if (!up.ok) return fail(up.code, up.retryAfter);
  if (settled.expired) return fail('upstream_timeout');          // its hold ran out first: the ledger settled it as a timeout
  if (assistant === null || answerQid === null) return fail('upstream_error');

  const spent = settled.question_spent ?? t.spent_micro + micro; // the ledger's count; the client's only if the day rolled meanwhile
  let sig: string;
  try {
    sig = await turnSig(String(env.SIG_KEY), { arm: ARM, prompt_version: cfg.promptVersion, day: cfg.day, qid: answerQid, messages: [...t.messages, assistant], spent_micro: spent });
  } catch {
    return fail('upstream_error');
  }
  const res: TurnResponse = {
    content: assistant.content, stop_reason: up.stop_reason, usage: up.usage, spent_micro: spent, sig,
    quota: first && begun.used !== null ? { used: begun.used, cap: begun.cap } : null,
  };
  return { status: 200, body: res, code: 'ok' };
}

/** The whole door, with its outside world passed in: tests and dev.ts call this; the Worker entry below wires the real one. */
export async function handle(req: Request, env: Env, deps: DoorDeps): Promise<Response> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const path = new URL(req.url).pathname;
  const route = path === '/v1/health' ? 'health' : path === '/v1/agent/turn' ? 'turn' : 'other';
  let res: Response;
  let code = 'ok';
  try {
    const cfg = await readConfig(env, deps.now(), { dev: deps.dev === true });
    const origin = req.headers.get('origin');
    const cors = origin !== null && originAllowed(origin, cfg) ? origin : null;
    const allowed = cors !== null || originAllowed(origin, cfg);   // a dev tool with no Origin is allowed but gets no CORS header
    if (req.method === 'OPTIONS' && route !== 'other' && cors !== null) {
      res = preflight(cors);
    } else {
      const out = req.method === 'OPTIONS' && route !== 'other' ? fail('bad_origin')
        : req.method === 'GET' && route === 'health' ? await health(cfg, deps, env)
          : req.method === 'POST' && route === 'turn' ? (allowed ? await turn(req, cfg, deps, env) : fail('bad_origin'))
            : fail('not_found');
      code = out.code;
      res = respond(out, out.code === 'bad_origin' ? null : cors);
    }
  } catch {
    const out = fail('door_error');                              // never a stack trace, never an exception text
    code = out.code;
    res = respond(out, null);
  }
  log(`door ${route} ${res.status} ${code}`);
  return res;
}

export default {
  fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const res = handle(req, env, { ledger: doLedger(env.BUDGET), fetch, verifyFetch: fetch, now: Date.now });
    ctx.waitUntil(res.then(() => undefined, () => undefined));   // S2b: a client that goes away does not cancel the turn or its settle
    return res;
  },
};
