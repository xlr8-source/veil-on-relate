// The small HTTP TurnClient of the step 3 runner (STEP3 S3, ask.ts). The tab's own client is S4's web/src/agent/client.ts; this one stays
// in web/worker/. Each turn() is exactly one POST {door}/v1/agent/turn: never a retry, so a step is sent once (N10). Every outcome is a
// TurnReply (it never throws): a 200 is the turn, an error body is its door code, anything else is unreachable or bad_response. It also
// keeps what a runner must count: the requests sent, the question's spend as the door last reported it, and the most a failed turn may
// have been charged without the client being told, which is the door's reservation for that turn, computed with the door's own
// buildUpstream and worstCaseMicro (index.ts reserves exactly that before each upstream call).
import {
  ALLOWANCE, DOOR_CODES, type AgentErrorCode, type DoorCode, type TurnClient, type TurnReply, type TurnRequest, type TurnResponse,
} from '../src/agent/contract';
import { worstCaseMicro } from './src/cost';
import { buildUpstream } from './src/upstream';
import { MAX_BODY_BYTES } from './src/validate';

/** The tab gives up on a turn after 30 s (design sec 4, Timeout); the door's own deadline is 24 s. */
export const TURN_TIMEOUT_MS = 30_000;

/** Codes after which the door may have charged the turn without saying so: its call timed out or failed, the ledger failed, or the
 * reply was lost or unreadable. Every other code is a refusal before the call, or an upstream status that is never billed. */
const MAYBE_CHARGED: ReadonlySet<AgentErrorCode> = new Set<AgentErrorCode>(['unknown_tool', 'bad_args', 'no_answer', 'upstream_timeout', 'upstream_error', 'door_error', 'unreachable', 'bad_response']);

/** The door's reservation for this turn: worstCaseMicro of the upstream body it builds from these messages. The most it may charge. */
export function turnReserve(req: TurnRequest): number {
  const body = buildUpstream(req.messages, { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens });
  return worstCaseMicro(new TextEncoder().encode(JSON.stringify(body)).length, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok);
}

/**
 * The most one question can cost (S3 review SHOULD-2): the door refuses a step once the question's spend reaches its ceiling, so a question
 * may start its last turn just under it (ceiling - 1) and that turn costs at most its reservation. The largest reservation is that of the
 * largest turn the door takes: its 64 KB body limit, plus the prompt and tools the door adds (buildUpstream of no messages; the messages a
 * request carries are a part of its body, rebuilt with known keys only). The current price-table estimate is 19,538 micro-USD per question.
 */
export function worstQuestionMicro(): number {
  const overhead = new TextEncoder().encode(JSON.stringify(buildUpstream([], { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens }))).length;
  return ALLOWANCE.question_ceiling_micro - 1 + worstCaseMicro(overhead + MAX_BODY_BYTES, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok);
}

export interface HttpTurnClient extends TurnClient {
  /** Door requests sent: one per turn() call. */
  readonly sent: number;
  /** The question's spend as the door last reported it (spent_micro of the last 200), 0 before any. */
  readonly spent: number;
  /** The reservation of a failed turn the door may have charged without saying so, else 0. */
  readonly unseen: number;
}

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const DOOR_CODE_SET: ReadonlySet<string> = new Set<string>(DOOR_CODES);

/** One client per question: its counters are that question's. */
export function httpTurnClient(door: string, opts: { fetch?: typeof fetch; timeoutMs?: number } = {}): HttpTurnClient {
  const f = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const url = `${door.replace(/\/+$/, '')}/v1/agent/turn`;
  let sent = 0;
  let spent = 0;
  let unseen = 0;
  const failed = (req: TurnRequest, code: AgentErrorCode, retryAfter?: number): TurnReply => {
    if (MAYBE_CHARGED.has(code)) unseen = turnReserve(req);
    return retryAfter === undefined ? { ok: false, code } : { ok: false, code, retryAfter };
  };
  return {
    get sent() { return sent; },
    get spent() { return spent; },
    get unseen() { return unseen; },
    async turn(req: TurnRequest, signal?: AbortSignal): Promise<TurnReply> {
      sent += 1;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), opts.timeoutMs ?? TURN_TIMEOUT_MS);
      const onAbort = (): void => ac.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        let status: number;
        let text: string;
        try {
          const res = await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req), signal: ac.signal });
          status = res.status;
          text = await res.text();
        } catch {
          return failed(req, signal?.aborted ? 'aborted' : 'unreachable');   // never read: an error may hold anything
        }
        let body: unknown;
        try {
          body = JSON.parse(text);
        } catch {
          return failed(req, 'bad_response');
        }
        if (typeof body !== 'object' || body === null) return failed(req, 'bad_response');
        if (status === 200) {
          const s = (body as { spent_micro?: unknown }).spent_micro;
          if (isCount(s)) spent = s;
          return { ok: true, turn: body as TurnResponse };                    // the loop checks its shape
        }
        const e = body as { error?: { code?: unknown }; retry_after?: unknown };
        const code = e.error?.code;
        if (typeof code !== 'string' || !DOOR_CODE_SET.has(code)) return failed(req, 'bad_response');
        return failed(req, code as DoorCode, isCount(e.retry_after) ? e.retry_after : undefined);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}
