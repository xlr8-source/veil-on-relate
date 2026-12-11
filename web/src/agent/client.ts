// The tab's door client (STEP3 S4, design STEP3-BUILD sec 3 client.ts, sec 4; S2d "What the page must read"). health() reads
// GET {url}/v1/health: ok only for a 200 contract body with ok === true, a budget that is not exhausted, this build's prompt_version and
// tool_schema, and a key kind it knows; anything else is a code. turn() is one POST {url}/v1/agent/turn per call and never a retry, so a
// step is sent once (N10). Every HTTP status and network error maps to an AgentError code, and nothing here throws past its caller. The
// door's own text is never read into a reply: only its code, and a 200's body, which the loop checks. No Worker code is imported here (this
// file ships in a hosted page build; check-bundle.mjs keeps Worker code out of every site build).
import {
  DOOR_CODES, HEALTH_FORMAT, hashes, type DoorCode, type TurnClient, type TurnReply, type TurnRequest, type TurnResponse,
} from './contract';

/** The tab gives up on a turn after 30 s (design sec 4, Timeout): upstream_timeout, a soft failure, as the door's own 504. */
export const TURN_TIMEOUT_MS = 30_000;
/** Health is read once per page and may take at most 3 s (design sec 1 step 2); no answer by then is unreachable. */
export const HEALTH_TIMEOUT_MS = 3_000;

/** The codes the door's health gives with ok false (worker/src/index.ts health; S2d added door_locked). */
const HEALTH_CODES = ['closed', 'no_key', 'key_bad', 'budget_exhausted', 'door_locked'] as const;
/** Why the door is not offered: its own code, other hashes (stale_client), not the contract (bad_response) or no answer (unreachable). */
export type HealthCode = (typeof HEALTH_CODES)[number] | 'stale_client' | 'bad_response' | 'unreachable';
/** What health() reads: an open door and its key kind ('own': a local door with the visitor's own key, the tab's 'byok'), or why not. */
export type DoorReading = { ok: true; key: 'site' | 'own' } | { ok: false; code: HealthCode };

export interface DoorClient extends TurnClient { health(): Promise<DoorReading> }
export interface ClientOptions { fetch?: typeof fetch; timeoutMs?: number; healthTimeoutMs?: number }

const DOOR_CODE_SET: ReadonlySet<string> = new Set<string>(DOOR_CODES);
const HEALTH_CODE_SET: ReadonlySet<string> = new Set<string>(HEALTH_CODES);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;

/** The body as a JSON object, or null. */
function objectOf(text: string): Record<string, unknown> | null {
  try {
    const x: unknown = JSON.parse(text);
    return isObj(x) ? x : null;
  } catch {
    return null;
  }
}

type Sent = { status: number; text: string } | 'timeout' | 'aborted' | 'network';

/** One request, cut at `ms` or at the caller's abort, body read included. The status and body text, or why there is none. Never throws. */
async function send(f: typeof fetch, url: string, init: RequestInit, ms: number, signal?: AbortSignal): Promise<Sent> {
  const ac = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; ac.abort(); }, ms);
  const onAbort = (): void => ac.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await f(url, { ...init, signal: ac.signal });
    return { status: res.status, text: await res.text() };
  } catch {
    return timedOut ? 'timeout' : signal?.aborted ? 'aborted' : 'network';   // an error may hold anything: it is never read
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

export function createTurnClient(url: string, opts: ClientOptions = {}): DoorClient {
  const f = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const base = url.replace(/\/+$/, '');

  async function readHealth(): Promise<DoorReading> {
    const r = await send(f, `${base}/v1/health`, { method: 'GET' }, opts.healthTimeoutMs ?? HEALTH_TIMEOUT_MS);
    if (typeof r === 'string') return { ok: false, code: 'unreachable' };
    const b = objectOf(r.text);
    if (r.status !== 200 || b === null || b.format !== HEALTH_FORMAT) return { ok: false, code: 'bad_response' };
    if (b.ok !== true) {
      // code only picks why; it never offers the AI (S2d): ok false, or anything that is not true, keeps the page on Without AI
      return { ok: false, code: b.ok === false && typeof b.code === 'string' && HEALTH_CODE_SET.has(b.code) ? (b.code as HealthCode) : 'bad_response' };
    }
    if (b.budget === 'exhausted') return { ok: false, code: 'budget_exhausted' };
    const h = await hashes();
    if (b.prompt_version !== h.prompt_version || b.tool_schema !== h.tool_schema) return { ok: false, code: 'stale_client' };
    if (b.key !== 'site' && b.key !== 'own') return { ok: false, code: 'bad_response' };
    return { ok: true, key: b.key };
  }

  return {
    async health(): Promise<DoorReading> {
      try {
        return await readHealth();
      } catch {
        return { ok: false, code: 'unreachable' };                 // this page cannot even work out its own hashes: no AI here
      }
    },

    async turn(req: TurnRequest, signal?: AbortSignal): Promise<TurnReply> {
      if (signal?.aborted) return { ok: false, code: 'aborted' };
      let body: string;
      try {
        body = JSON.stringify(req);
      } catch {
        return { ok: false, code: 'bad_request' };                 // a request that cannot be written is never sent
      }
      const r = await send(f, `${base}/v1/agent/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body }, opts.timeoutMs ?? TURN_TIMEOUT_MS, signal);
      if (r === 'timeout') return { ok: false, code: 'upstream_timeout' };
      if (r === 'aborted') return { ok: false, code: 'aborted' };
      if (r === 'network') return { ok: false, code: 'unreachable' };
      const b = objectOf(r.text);
      if (b === null) return { ok: false, code: 'bad_response' };
      if (r.status === 200) return { ok: true, turn: b as unknown as TurnResponse };   // the loop checks its shape
      const code = isObj(b.error) ? b.error.code : undefined;
      if (typeof code !== 'string' || !DOOR_CODE_SET.has(code)) return { ok: false, code: 'bad_response' };
      return isCount(b.retry_after) ? { ok: false, code: code as DoorCode, retryAfter: b.retry_after } : { ok: false, code: code as DoorCode };
    },
  };
}
