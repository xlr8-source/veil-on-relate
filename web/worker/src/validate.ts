// Turn validation (design sec 3 validate.ts and the wire contracts). First failure wins, in this order:
//   1 too_large      the body is over 64 KB
//   2 bad_request    the envelope: format, arm, the types of prompt_version, tool_schema, sig, spent_micro, human, messages
//   3 stale_client   prompt_version or tool_schema is not the door's (a tab from before a redeploy)
//   4 bad_request    the conversation: messages[0] is one text block equal to its own normalizeQuestion; roles alternate and the last
//                    is the user's; assistant blocks are text or tool_use (a chat.json tool, L1) with exactly their keys; each later
//                    user message holds only tool_result blocks with exactly {type, tool_use_id, content} (runner ruling 4), one per
//                    tool_use of the turn before, in order, content a string of at most 8,192 characters; everything canonical JSON;
//                    turn 1 has sig null and spent_micro 0. Signed tool calls can carry the Worker's rejected-input marker.
//   5 turn_ceiling   more than 2*max_turns-1 messages (11)
//   6 bad_sig        a later turn whose sig does not verify over messages[:-1], spent_micro, the door's UTC day and the question id
// The rest is the Budget object's (ledger.ts begin, S2 fix MUST-1): the step already used, in flight or out of tries (bad_sig), then
// question_ceiling from the door's own count of what the question spent (never the client's spent_micro), then the latches and budget.
// Unknown top-level keys are ignored, never read: the upstream body comes from the door's own config (upstream.ts).
import { canonical } from '../../src/agent/canonical';
import { ARM, TOOL_RESULT_MAX, TURN_FORMAT, type DoorCode, type ErrBody, type Message } from '../../src/agent/contract';
import { normalizeQuestion } from '../../src/agent/question';
import { isRejectedToolInput } from '../../src/agent/toolSchema';
import type { DoorConfig } from './config';
import { toolError } from './locks/allowlist';
import { questionId, verifyTurnSig } from './sig';

export const MAX_BODY_BYTES = 65_536;
export const HUMAN_MAX = 2048;
/** Anthropic's tool_use id grammar. */
export const TOOL_ID = /^[A-Za-z0-9_-]{1,200}$/;
const SIG = /^[0-9a-f]{64}$/;

export const DOOR_STATUS: Record<DoorCode, number> = {
  verification_failed: 403, unknown_tool: 422, bad_args: 422, no_answer: 422, bad_request: 400, too_large: 413, stale_client: 409, bad_origin: 403, bad_sig: 403, turn_ceiling: 422, question_ceiling: 422,
  daily_cap: 429, rate_limited: 429, closed: 503, no_key: 503, budget_exhausted: 503, door_error: 503, upstream_auth: 502,
  upstream_error: 502, upstream_timeout: 504, not_found: 404,
};

/** Fixed texts: an error body never holds request content, upstream text or a secret. */
const MESSAGES: Record<DoorCode, string> = {
  verification_failed: 'Verification failed. Ask again to retry.',
  unknown_tool: 'The tool is not available.',
  bad_args: 'The tool arguments are invalid.',
  no_answer: 'No answer is available.',
  bad_request: 'The request does not follow the turn contract.',
  too_large: 'The request is larger than 64 KB.',
  stale_client: 'This page is out of date. Reload it.',
  bad_origin: 'This origin may not use the door.',
  bad_sig: 'The conversation signature does not verify.',
  turn_ceiling: 'This question has used all its turns.',
  question_ceiling: 'This question has used its spending ceiling.',
  daily_cap: 'The daily question limit is reached.',
  rate_limited: 'The AI is busy. Try again later.',
  closed: 'The door is closed.',
  no_key: 'The door has no key.',
  budget_exhausted: 'The daily budget is used up.',
  door_error: 'The door had a problem.',
  upstream_auth: 'The AI refused the door key.',
  upstream_error: 'The AI had a problem.',
  upstream_timeout: 'The AI took too long.',
  not_found: 'Not found.',
};

export function errBody(code: DoorCode, retryAfter?: number): ErrBody {
  const body: ErrBody = { error: { code, message: MESSAGES[code] } };
  if (retryAfter !== undefined) body.retry_after = retryAfter;
  return body;
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && Object.getPrototypeOf(x) === Object.prototype;
const exactKeys = (o: Obj, keys: string[]): boolean => Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));

function isQuestion(m: Obj): boolean {
  if (m.role !== 'user' || !Array.isArray(m.content) || m.content.length !== 1) return false;
  const b: unknown = m.content[0];
  if (!isObj(b) || !exactKeys(b, ['type', 'text']) || b.type !== 'text' || typeof b.text !== 'string') return false;
  try {
    return normalizeQuestion(b.text) === b.text;
  } catch {
    return false;
  }
}

/** The tool_use ids of a valid assistant turn, in block order, or null. */
function assistantUses(m: Obj): string[] | null {
  if (m.role !== 'assistant' || !Array.isArray(m.content) || m.content.length === 0) return null;
  const ids: string[] = [];
  for (const b of m.content as unknown[]) {
    if (!isObj(b)) return null;
    if (b.type === 'text') {
      if (!exactKeys(b, ['type', 'text']) || typeof b.text !== 'string') return null;
    } else if (b.type === 'tool_use') {
      if (!exactKeys(b, ['type', 'id', 'name', 'input']) || typeof b.id !== 'string' || !TOOL_ID.test(b.id)) return null;
      const error = toolError(b.name, b.input);
      if (error !== null && !(error === 'bad_args' && isRejectedToolInput(b.input))) return null;
      if (ids.includes(b.id)) return null;
      ids.push(b.id);
    } else {
      return null;
    }
  }
  return ids;
}

function isResults(m: Obj, ids: string[]): boolean {
  if (m.role !== 'user' || !Array.isArray(m.content) || ids.length === 0 || m.content.length !== ids.length) return false;
  return (m.content as unknown[]).every((b, i) => isObj(b) && exactKeys(b, ['type', 'tool_use_id', 'content']) && b.type === 'tool_result'
    && b.tool_use_id === ids[i] && typeof b.content === 'string' && b.content.length <= TOOL_RESULT_MAX);
}

function conversationOk(messages: unknown[]): boolean {
  if (messages.length % 2 !== 1) return false;               // strictly alternating from the user's question to the user's turn
  try {
    canonical(messages);                                       // integers only, no lone surrogate, plain JSON objects
  } catch {
    return false;
  }
  let ids: string[] | null = null;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!isObj(m) || !exactKeys(m, ['role', 'content'])) return false;
    if (i === 0) {
      if (!isQuestion(m)) return false;
    } else if (i % 2 === 1) {
      ids = assistantUses(m);
      if (ids === null) return false;
    } else if (ids === null || !isResults(m, ids)) {
      return false;
    }
  }
  return true;
}

export interface ValidateOpts { sigKey: string; bodyBytes: number }

export async function validateTurn(payload: unknown, cfg: DoorConfig, opts: ValidateOpts): Promise<ErrBody | null> {
  if (!(opts.bodyBytes <= MAX_BODY_BYTES)) return errBody('too_large');
  if (!isObj(payload)) return errBody('bad_request');
  const p = payload;
  if (p.format !== TURN_FORMAT || p.arm !== ARM || typeof p.prompt_version !== 'string' || typeof p.tool_schema !== 'string'
    || !(p.sig === null || (typeof p.sig === 'string' && SIG.test(p.sig)))
    || typeof p.spent_micro !== 'number' || !Number.isSafeInteger(p.spent_micro) || p.spent_micro < 0
    || !(p.human === null || (typeof p.human === 'string' && p.human.length <= HUMAN_MAX))
    || !Array.isArray(p.messages) || p.messages.length === 0) return errBody('bad_request');
  if (p.prompt_version !== cfg.promptVersion || p.tool_schema !== cfg.toolSchema) return errBody('stale_client');
  const messages = p.messages as unknown[];
  if (!conversationOk(messages)) return errBody('bad_request');
  if (messages.length === 1 && (p.sig !== null || p.spent_micro !== 0)) return errBody('bad_request');
  if (messages.length > cfg.maxMessages) return errBody('turn_ceiling');
  if (messages.length > 1) {
    const prior = messages.slice(0, -1) as Message[];
    const signed = { arm: ARM, prompt_version: cfg.promptVersion, day: cfg.day, qid: await questionId(prior), messages: prior, spent_micro: p.spent_micro };
    if (p.sig === null || !(await verifyTurnSig(opts.sigKey, signed, p.sig as string))) return errBody('bad_sig');
  }
  return null;
}
