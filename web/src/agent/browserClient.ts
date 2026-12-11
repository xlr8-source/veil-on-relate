// AI-KEY-954 (owner #954, #955): the tab's turn client for a visitor's own key. The agent loop and its tools already run in the tab (loop.ts);
// this client only replaces the door: each turn goes from the browser straight to Anthropic's Messages API, with the same body the door
// Worker sends (upstreamBody.ts). The key rides in x-api-key only, never the URL or the body; no cookie and no referrer go with it.
// `anthropic-dangerous-direct-browser-access: true` is the header Anthropic asks for before it answers a browser (CORS). Nothing Anthropic
// says is passed on as text: only a code, and a 200's checked content. Only a refused key and an empty balance are hard; a blip is soft.
// This file is reached only through the byok chunk (src/backend/byok.ts), the one chunk scripts/check-bundle.mjs lets name the API host.
import { ALLOWANCE, type ContentBlock, type TurnReply, type TurnRequest, type TurnResponse } from './contract';
import type { DoorClient, DoorReading } from './client';
import { buildUpstream } from './upstreamBody';

export const ANTHROPIC_MESSAGES_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
/** The tab gives up on a turn after 30 s, as with the door (client.ts TURN_TIMEOUT_MS). */
const TURN_TIMEOUT_MS = 30_000;
const CREDIT = /credit balance/i;
const STOP_REASONS = new Set(['end_turn', 'tool_use', 'max_tokens', 'stop_sequence', 'pause_turn', 'refusal', 'model_context_window_exceeded']);

export interface BrowserKeyOptions {
  /** The visitor's key now, or null (keyStore.ts). Read on each turn, so Forget key stops the next one. */
  key: () => string | null;
  /** Called once when Anthropic refuses the key (401 or 403), with the key that turn was sent with. */
  refused: (key: string) => void;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The model's content as the loop takes it: text (blank ones dropped) and tool_use, known keys only; anything else is null. */
function readContent(content: unknown): ContentBlock[] | null {
  if (!Array.isArray(content)) return null;
  const out: ContentBlock[] = [];
  for (const b of content as unknown[]) {
    if (!isObj(b)) return null;
    if (b.type === 'text' && typeof b.text === 'string') {
      if (b.text.trim() !== '') out.push({ type: 'text', text: b.text });
    } else if (b.type === 'tool_use' && typeof b.id === 'string' && b.id !== '' && typeof b.name === 'string') {
      out.push({ type: 'tool_use', id: b.id, name: b.name, input: b.input });
    } else {
      return null;
    }
  }
  return out;
}

function retryAfter(h: string | null): number {
  return h !== null && /^\d+$/.test(h.trim()) ? Math.min(3600, Math.max(1, Number(h.trim()))) : 60;
}

export function createBrowserKeyClient(opts: BrowserKeyOptions): DoorClient {
  const f = opts.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  return {
    async health(): Promise<DoorReading> {
      return opts.key() ? { ok: true, key: 'own' } : { ok: false, code: 'no_key' };
    },

    async turn(req: TurnRequest, signal?: AbortSignal): Promise<TurnReply> {
      const key = opts.key();
      if (!key) return { ok: false, code: 'no_key' };
      if (signal?.aborted) return { ok: false, code: 'aborted' };
      let body: string;
      try {
        body = JSON.stringify(buildUpstream(req.messages, { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens }));
      } catch {
        return { ok: false, code: 'bad_request' };
      }
      const ac = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; ac.abort(); }, opts.timeoutMs ?? TURN_TIMEOUT_MS);
      const onAbort = (): void => ac.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      let status: number;
      let text: string;
      let res: Response;
      try {
        res = await f(ANTHROPIC_MESSAGES_URL, {
          method: 'POST',
          headers: {
            'x-api-key': key, 'anthropic-version': ANTHROPIC_VERSION, 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json',
          },
          body, credentials: 'omit', referrerPolicy: 'no-referrer', signal: ac.signal,
        });
        status = res.status;
        text = await res.text();
      } catch {
        // an error may hold anything (the request, the key): it is never read
        return timedOut ? { ok: false, code: 'upstream_timeout' } : signal?.aborted ? { ok: false, code: 'aborted' } : { ok: false, code: 'upstream_error' };
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
      if (status === 401 || status === 403) { opts.refused(key); return { ok: false, code: 'upstream_auth' }; }
      if (status === 429) return { ok: false, code: 'rate_limited', retryAfter: retryAfter(res.headers.get('retry-after')) };
      if (status === 402 || (status === 400 && CREDIT.test(text))) return { ok: false, code: 'budget_exhausted' };
      if (status !== 200) return { ok: false, code: 'upstream_error' };
      let json: unknown;
      try { json = JSON.parse(text); } catch { return { ok: false, code: 'upstream_error' }; }
      const content = isObj(json) ? readContent(json.content) : null;
      if (!isObj(json) || content === null || typeof json.stop_reason !== 'string' || !STOP_REASONS.has(json.stop_reason)) return { ok: false, code: 'upstream_error' };
      // No door signs or meters this turn: the visitor pays Anthropic directly, so sig is empty and spent_micro stays where the loop had it.
      const turn: TurnResponse = {
        content, stop_reason: json.stop_reason, usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 },
        spent_micro: req.spent_micro, sig: '', quota: null,
      };
      return { ok: true, turn };
    },
  };
}
