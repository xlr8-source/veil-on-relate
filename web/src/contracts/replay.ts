// TS shape of contracts/replay.schema.json (ubograph-replay/1): a recorded run. No key, host or header is ever in it.
import type { JsonObject } from './common';
import type { Envelope } from './envelope';

export const REPLAY_FORMAT = 'ubograph-replay/1';

export type ReplayStep =
  | { i: number; type: 'model_turn'; request_sha: string; stop_reason: string; cache: 'none' | 'hit' | 'miss' }
  | { i: number; type: 'assistant_text'; text: string }
  | { i: number; type: 'tool_call'; tool: string; args: JsonObject; digest: string; envelope: Envelope };

export interface Replay {
  format: typeof REPLAY_FORMAT;
  run_id: string;
  question: string;
  arm: 'graph' | 'onehop' | 'cypher' | 'explore';
  model: string | null;
  provider: 'anthropic' | 'openai_compat' | null;
  door: 'repo' | 'site';
  prompt_version: string | null;
  created_at: string;
  store: { snapshot_name: string; manifest_sha256: string };
  tool_schema: string | null;
  steps: ReplayStep[];
  answer: JsonObject | null;
  check: JsonObject | null;
  end: 'answered' | 'no_answer' | 'turn_limit' | 'error';
  usage: { input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens?: number };
}
