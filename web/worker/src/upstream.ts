// The upstream call (design sec 2, sec 3 upstream.ts, sec 4). buildUpstream writes the whole Anthropic body from the door's own config
// and contract: model and max_tokens from allowance.json, the prompt and tools from chat.json, thinking disabled, cache_control on the
// system block and the last tool, no sampling settings, no metadata, no user id. callAnthropic sends it with the key in x-api-key only,
// retries once after 800 ms after a 5xx/529 status (or any error status whose body broke off) if the turn's deadline leaves time, cuts
// each attempt at the timeout (20 s) or the deadline, and maps every status to a door code. A network error is never retried and may
// have been billed (S2b N8). Nothing
// Anthropic says is ever passed on as text: only the mapped code, and a 200's checked content and usage.
import { canonical } from '../../src/agent/canonical';
import type { ContentBlock, DoorCode, Usage } from '../../src/agent/contract';
import { REJECTED_TOOL_INPUT } from '../../src/agent/toolSchema';
import type { UpstreamBody } from '../../src/agent/upstreamBody';
import { apiKey, type Env } from './config';
import { toolError } from './locks/allowlist';
import { TOOL_ID } from './validate';

export const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
export const ANTHROPIC_VERSION = '2023-06-01'; // design sec 2: assumed; step 3 confirms it on the first live call (R7)
export const RETRY_DELAY_MS = 800;
/** The one retry runs only if at least this long is left before the turn's deadline once its 800 ms wait is over (S2b). */
export const RETRY_MIN_MS = 5_000;
// the body itself is shared with the tab's own-key client (AI-KEY-954), so both send the same request
export { buildUpstream, type UpstreamBody } from '../../src/agent/upstreamBody';
const CREDIT = /credit balance/i;

export type UpstreamCode = Extract<DoorCode, 'unknown_tool' | 'no_answer' | 'upstream_auth' | 'rate_limited' | 'budget_exhausted' | 'upstream_error' | 'upstream_timeout'>;
export type UpstreamResult =
  | { ok: true; content: ContentBlock[]; stop_reason: string; usage: Usage }
  | {
    ok: false; code: UpstreamCode; status: number | null; retryAfter?: number; latch?: 'key_bad' | 'credit';
    /** The turn was billed and its usage is known (charge it). */
    usage?: Usage;
    /** The turn may have been billed but its usage is unknown (charge the worst case). */
    maybeBilled?: true;
  };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && Object.getPrototypeOf(x) === Object.prototype;
const count = (x: unknown): number | null => (typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 ? x : null);
const optCount = (x: unknown): number | null => (x === undefined || x === null ? 0 : count(x));

function readUsage(u: unknown): Usage | null {
  if (!isObj(u)) return null;
  const input = count(u.input_tokens);
  const output = count(u.output_tokens);
  const write = optCount(u.cache_creation_input_tokens);
  const read = optCount(u.cache_read_input_tokens);
  if (input === null || output === null || write === null || read === null) return null;
  return { input_tokens: input, output_tokens: output, cache_read_tokens: read, cache_write_tokens: write };
}

/** The model's content as the door hands it on: text (blank ones dropped) and tool_use for a chat.json tool, known keys only. */
function readContent(content: unknown): ContentBlock[] | 'unknown_tool' | null {
  if (!Array.isArray(content)) return null;
  const out: ContentBlock[] = [];
  for (const b of content as unknown[]) {
    if (!isObj(b)) return null;
    if (b.type === 'text' && typeof b.text === 'string') {
      if (b.text.trim() !== '') out.push({ type: 'text', text: b.text });
    } else if (b.type === 'tool_use' && typeof b.id === 'string' && TOOL_ID.test(b.id)) {
      const error = toolError(b.name, b.input);
      if (error === 'unknown_tool') return error;
      // Keep the call ID so the tab can return a tool_result and the model can repair this call.
      out.push({ type: 'tool_use', id: b.id, name: b.name as string, input: error === 'bad_args' ? REJECTED_TOOL_INPUT : b.input });
    } else {
      return null;
    }
  }
  try {
    canonical(out);                                            // the door must be able to sign it
  } catch {
    return null;
  }
  return out;
}

const STOP_REASONS = new Set(['end_turn', 'tool_use', 'max_tokens', 'stop_sequence', 'pause_turn', 'refusal', 'model_context_window_exceeded']);

/** A 200 body: the normalised turn, upstream_error with the usage (billed), or upstream_error maybe billed (usage unreadable). */
export function normalizeResponse(body: unknown): UpstreamResult {
  const usage = isObj(body) ? readUsage(body.usage) : null;
  if (!isObj(body) || usage === null) return { ok: false, code: 'upstream_error', status: 200, maybeBilled: true };
  const content = readContent(body.content);
  if (typeof content === 'string') return { ok: false, code: content, status: 200, usage };
  if (content === null || typeof body.stop_reason !== 'string' || !STOP_REASONS.has(body.stop_reason)) return { ok: false, code: 'upstream_error', status: 200, usage };
  return { ok: true, content, stop_reason: body.stop_reason, usage };
}

function retryAfter(h: string | null): number {
  if (h === null || !/^\d+$/.test(h.trim())) return 60;
  return Math.min(3600, Math.max(1, Number(h.trim())));
}

/** An error status: the door code, or a retry for 5xx/529. The body is read only to spot the credit 400, and is never passed on. */
function mapError(status: number, text: string, res: Response): Attempt {
  if (status === 401 || status === 403) return { ok: false, code: 'upstream_auth', status, latch: 'key_bad' };
  if (status === 429) return { ok: false, code: 'rate_limited', status, retryAfter: retryAfter(res.headers.get('retry-after')) };
  if (status === 402 || (status === 400 && CREDIT.test(text))) return { ok: false, code: 'budget_exhausted', status, latch: 'credit' };
  if (status >= 500) return { retry: status };
  return { ok: false, code: 'upstream_error', status };
}

/** One attempt: a result, or a retry (an error status: 5xx/529, or any whose body broke off; a network error with null, never retried). */
type Attempt = UpstreamResult | { retry: number | null };

class Timeout extends Error {}

/** The promise, or a Timeout rejection once the signal aborts (so a body that never ends is cut as well). */
function bounded<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) { reject(new Timeout()); return; }
    signal.addEventListener('abort', () => reject(new Timeout()), { once: true });
    p.then(resolve, reject);
  });
}


async function attempt(body: string, key: string, fetchImpl: typeof fetch, timeoutMs: number, outer?: AbortSignal): Promise<Attempt> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  const onOuter = () => ac.abort();
  outer?.addEventListener('abort', onOuter, { once: true });
  let status: number | null = null;                           // set once a response has arrived
  try {
    const res = await bounded(Promise.resolve().then(() => fetchImpl(ANTHROPIC_URL, {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' },
      body,
      signal: ac.signal,
    })), ac.signal);
    status = res.status;
    const text = await bounded(res.text(), ac.signal);
    if (res.status !== 200) return mapError(res.status, text, res);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return { ok: false, code: 'upstream_error', status: 200, maybeBilled: true };
    }
    return normalizeResponse(json);
  } catch (e) {
    if (e instanceof Timeout || ac.signal.aborted) return { ok: false, code: 'upstream_timeout', status: null, maybeBilled: true };
    if (status === 200) return { ok: false, code: 'upstream_error', status: 200, maybeBilled: true }; // billed, body lost: no retry
    if (status !== null) return { retry: status };               // an error status whose body broke off: nothing billed, retried as before
    return { retry: null };                                      // a network error (never read, never logged: it may hold anything)
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  }
}

export interface CallOpts {
  timeoutMs: number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal;
  /** The turn's deadline on the `now` clock (index.ts TURN_DEADLINE_MS): no attempt runs past it, none starts after it. */
  deadlineMs?: number; now?: () => number;
}

/** A call that failed without an answer: after an error status nothing was billed; after a network error (no status) the lost attempt
 * may have reached Anthropic and been billed, so the turn is charged its reservation and the attempt is never sent again (S2b N8). */
const failed = (status: number | null): UpstreamResult =>
  (status === null ? { ok: false, code: 'upstream_error', status: null, maybeBilled: true } : { ok: false, code: 'upstream_error', status });

export async function callAnthropic(body: UpstreamBody, env: Env, fetchImpl: typeof fetch, opts: CallOpts): Promise<UpstreamResult> {
  const key = apiKey(env);
  if (key === null) return { ok: false, code: 'upstream_auth', status: null };
  const text = JSON.stringify(body);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const left = (): number => (opts.deadlineMs === undefined ? Infinity : opts.deadlineMs - now());
  /** One attempt, cut at the attempt timeout or the deadline, whichever comes first; past the deadline it is settled as a timeout. */
  const once = (): Promise<Attempt> | Attempt => {
    const ms = Math.min(opts.timeoutMs, left());
    return ms > 0 ? attempt(text, key, fetchImpl, ms, opts.signal) : { ok: false, code: 'upstream_timeout', status: null, maybeBilled: true };
  };
  const first = await once();
  if (!('retry' in first)) return first;
  if (first.retry === null || left() < RETRY_DELAY_MS + RETRY_MIN_MS) return failed(first.retry);   // the one retry: after an error status, with time
  await sleep(RETRY_DELAY_MS);
  const second = await once();
  return 'retry' in second ? failed(second.retry) : second;
}
