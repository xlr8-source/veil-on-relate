// The agent wire contract (design STEP3-BUILD sec 3): the files the tab and the Worker share, the wire types, the error codes and
// the two hashes that tell a stale tab from a fresh door. No imports beyond contracts/ and canonical.ts: the Worker imports this file too.
import allowanceJson from '../../../contracts/allowance.json';
import chatJson from '../../../contracts/agent/chat.json';
import { canonicalSha256 } from './canonical';

export const AGENT_FORMAT = 'ubograph-agent/1';
export const TURN_FORMAT = 'ubograph-turn/1';
export const HEALTH_FORMAT = 'ubograph-door-health/1';
export const ARM = 'chat';

/** One JSON Schema subset node, as chat.json uses it (tools.ts checks input against it and refuses any keyword it does not know). */
export interface SchemaProp {
  type: 'string' | 'integer'; description: string;
  minLength?: number; maxLength?: number; pattern?: string; minimum?: number; maximum?: number; default?: number;
}
export interface ToolSchema { type: 'object'; additionalProperties: false; required: string[]; properties: Record<string, SchemaProp> }
export interface ToolDef { name: string; description: string; input_schema: ToolSchema }
export interface AgentContract { format: typeof AGENT_FORMAT; arm: typeof ARM; prompt: string; tools: ToolDef[] }
export const CHAT = chatJson as unknown as AgentContract;

export interface Allowance {
  model: string; max_tokens: number; max_turns: number; question_ceiling_micro: number; questions_per_day: number;
  daily_budget_micro: number; prices_date: string;
  price_micro_per_mtok: { in: number; cache_write: number; cache_read: number; out: number };
}
export const ALLOWANCE: Allowance = (allowanceJson as unknown as { chat: Allowance }).chat;

// ---- wire types -------------------------------------------------------------------------------------------------------------
export interface TextBlock { type: 'text'; text: string }
export interface ToolUseBlock { type: 'tool_use'; id: string; name: string; input: unknown }
/** What the model may return in a turn: text and tool calls only. */
export type ContentBlock = TextBlock | ToolUseBlock;
/** One per tool_use of the turn before, content at most TOOL_RESULT_MAX characters (render.ts keeps it there). */
export interface ToolResultBlock { type: 'tool_result'; tool_use_id: string; content: string }
export const TOOL_RESULT_MAX = 8192;

export type Message =
  | { role: 'user'; content: (TextBlock | ToolResultBlock)[] }
  | { role: 'assistant'; content: ContentBlock[] };

export interface TurnRequest {
  format: typeof TURN_FORMAT; arm: typeof ARM; prompt_version: string; tool_schema: string;
  messages: Message[]; sig: string | null; spent_micro: number; human: string | null;
}
export interface Usage { input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number }
export interface TurnResponse {
  content: ContentBlock[]; stop_reason: string; usage: Usage; spent_micro: number; sig: string;
  quota: { used: number; cap: number } | null;
}
/**
 * GET /v1/health. ok is true only when the door can take a question now; the page offers AI only then. code says why not: door_locked
 * (S2d) = a begin failed in the Budget object lately (a storage call or the expiry threw), so a new question would get door_error.
 */
export interface HealthBody {
  format: typeof HEALTH_FORMAT; ok: boolean; code: null | 'closed' | 'no_key' | 'key_bad' | 'budget_exhausted' | 'door_locked';
  arm: typeof ARM; model: string; prompt_version: string; tool_schema: string;
  budget: 'ok' | 'low' | 'exhausted'; key: 'site' | 'own';
  limits: { questions_per_day: number; max_turns: number; max_tokens: number };
}

// ---- error codes (design sec 4) ---------------------------------------------------------------------------------------------
/** The Worker's error codes. */
export const DOOR_CODES = [
  'bad_request', 'too_large', 'stale_client', 'bad_origin', 'bad_sig', 'turn_ceiling', 'question_ceiling', 'daily_cap', 'rate_limited',
  'verification_failed', 'unknown_tool', 'bad_args', 'no_answer', 'closed', 'no_key', 'budget_exhausted', 'door_error', 'upstream_auth', 'upstream_error', 'upstream_timeout', 'not_found',
] as const;
export type DoorCode = (typeof DOOR_CODES)[number];
export interface ErrBody { error: { code: DoorCode; message: string }; retry_after?: number }

/**
 * Every way a question can end without an answer. Beyond the Worker's codes: unreachable (the door did not answer), bad_response (it
 * answered something that is not the contract: soft, the door is there and the visitor asks again), no_answer and turn_limit (loop rules), bad_question (the text does not normalise),
 * aborted (the visitor left), relate_down (Relate stopped in the tab: hard) and tab_not_ready (Relate was still loading when the ten-second wait ran out: soft, the visitor asks again).
 */
export type AgentErrorCode = DoorCode | 'unreachable' | 'bad_response' | 'turn_limit' | 'bad_question' | 'aborted' | 'relate_down' | 'tab_not_ready' | 'relate_required';

/** Hard: this page session falls back to the recorded examples. rate_limited is soft here, however often it comes: the panel cools down for its retry-after and opens again (hosted.ts, AI-T1). */
export const HARD_CODES: ReadonlySet<AgentErrorCode> = new Set<AgentErrorCode>([
  'upstream_auth', 'budget_exhausted', 'daily_cap', 'unreachable', 'stale_client', 'bad_sig', 'bad_request', 'closed', 'no_key',
  'bad_origin', 'not_found', 'relate_down',
]);
export const SOFT_CODES: ReadonlySet<AgentErrorCode> = new Set<AgentErrorCode>([
  'bad_response', 'rate_limited', 'upstream_timeout', 'upstream_error', 'turn_ceiling', 'question_ceiling', 'too_large', 'door_error', 'no_answer',
  'turn_limit', 'bad_question', 'aborted', 'tab_not_ready', 'relate_required', 'verification_failed', 'unknown_tool', 'bad_args',
]);
export const agentErrorIsHard = (c: AgentErrorCode): boolean => HARD_CODES.has(c);

/** What a turn client gives back for one turn. It never throws past its caller (client.ts, S4). */
export type TurnReply = { ok: true; turn: TurnResponse } | { ok: false; code: AgentErrorCode; retryAfter?: number };
export interface TurnClient { turn(req: TurnRequest, signal?: AbortSignal): Promise<TurnReply> }

// ---- hashes -----------------------------------------------------------------------------------------------------------------
export interface Hashes { prompt_version: string; tool_schema: string }
let cached: Promise<Hashes> | null = null;

/** prompt_version and tool_schema: the first 16 hex of sha256(canonical(prompt)) and of sha256(canonical(tools)). */
export function hashes(): Promise<Hashes> {
  cached ??= Promise.all([canonicalSha256(CHAT.prompt), canonicalSha256(CHAT.tools)])
    .then(([p, t]) => ({ prompt_version: p.slice(0, 16), tool_schema: t.slice(0, 16) }));
  return cached;
}
