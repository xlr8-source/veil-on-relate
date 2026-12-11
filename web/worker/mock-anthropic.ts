// The mock Anthropic Messages API (STEP3 S3, design sec 3 mock-anthropic.ts): an in-process fetch fake and a 127.0.0.1 server, both
// playing one scenario: tool-then-answer, answer, 401, 429 (retry-after 7), credit 400, other 400, 529 twice, hang, garbage JSON.
// Bodies are shaped as upstream.ts reads them: a 200 is a message (content, stop_reason, usage with both cache fields); an error is
// {type: 'error', error: {type, message}}. It needs no key and checks none. Like a careless upstream, an error body repeats the
// x-api-key it was sent when that key is a test canary, so the tests prove the door never passes upstream text on; any other key, a real
// one included, is never repeated anywhere (S3 review SHOULD-4). A recorded call keeps only whether a key came.
// Tests and the local door only (dev.ts routes to it): nothing in web/src or the site imports this file.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ALLOWANCE } from '../src/agent/contract';

export const SCENARIOS = ['tool-then-answer', 'answer', '401', '429', 'credit-400', 'other-400', '529-twice', 'hang', 'garbage-json'] as const;
export type Scenario = (typeof SCENARIOS)[number];

/** The usage of every 200: 1000 in, 2000 cache write, 3000 cache read, 50 out (405 micro-USD at the allowance prices). */
export const MOCK_USAGE = { input_tokens: 1000, output_tokens: 50, cache_creation_input_tokens: 2000, cache_read_input_tokens: 3000 } as const;
/** The tool tool-then-answer calls first: the owners of Brindle Mill Foods Ltd (c:ZZ000501 on the fixture graph). */
export const MOCK_TOOL = { name: 'owners_of', input: { id: 'c:ZZ000501' } } as const;
export const MOCK_ANSWER = 'Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd.';
/** The body text upstream.ts takes for the credit 400 (it matches /credit balance/i). */
export const CREDIT_MESSAGE = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const RETRY_AFTER_S = '7';
const GARBAGE = '{"content": [';
const MAX_BODY = 1 << 20;

/** One call as the mock saw it: its path, whether an x-api-key came (never its value), the anthropic-version, the parsed body. */
export interface MockCall { path: string; key: boolean; version: string | null; body: unknown }
/** What the mock answers to one call: a status, headers and a body text, or nothing ever ('hang'). */
export type Reply = { status: number; headers?: Record<string, string>; text: string } | 'hang';
/** A scenario, or for a test a function of the call number (from 0, per mock) and the request body. */
export type Play = Scenario | ((n: number, body: Record<string, unknown>) => Reply);

/** A 200 message body as Anthropic sends it. */
export function message(content: unknown[], stop_reason: string, usage: unknown = MOCK_USAGE, n = 0): Reply {
  return { status: 200, text: JSON.stringify({ id: `msg_mock_${n}`, type: 'message', role: 'assistant', model: ALLOWANCE.model, content, stop_reason, stop_sequence: null, usage }) };
}

/** Whether the mock may repeat this key: only a test canary (testkit CANARY_KEY and its kind), never any other key. */
const echoable = (key: string | null): key is string => key !== null && key.startsWith('canary-');

/** An error body as Anthropic sends it, repeating the key it was sent when that key is a test canary. */
function upError(status: number, type: string, text: string, key: string | null, headers?: Record<string, string>): Reply {
  const said = echoable(key) ? `${text} (x-api-key ${key})` : text;
  return { status, ...(headers ? { headers } : {}), text: JSON.stringify({ type: 'error', error: { type, message: said } }) };
}

const answer = (n: number): Reply => message([{ type: 'text', text: MOCK_ANSWER }], 'end_turn', MOCK_USAGE, n);

/** True when the request's last message holds tool results: the tool has run, so the model answers now. */
function afterTool(body: Record<string, unknown>): boolean {
  const msgs = Array.isArray(body.messages) ? (body.messages as unknown[]) : [];
  const last = msgs[msgs.length - 1] as { role?: unknown; content?: unknown } | undefined;
  return last?.role === 'user' && Array.isArray(last.content) && last.content.some((b) => (b as { type?: unknown } | null)?.type === 'tool_result');
}

/** The reply of `play` to call n (from 0) with this body, sent with this key. */
export function reply(play: Play, n: number, body: Record<string, unknown>, key: string | null): Reply {
  if (typeof play === 'function') return play(n, body);
  switch (play) {
    case 'answer': return answer(n);
    case 'tool-then-answer':
      return afterTool(body) ? answer(n)
        : message([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: `toolu_mock_${n}`, name: MOCK_TOOL.name, input: { ...MOCK_TOOL.input } }], 'tool_use', MOCK_USAGE, n);
    case '401': return upError(401, 'authentication_error', 'invalid x-api-key', key);
    case '429': return upError(429, 'rate_limit_error', 'Number of request tokens has exceeded your rate limit.', key, { 'retry-after': RETRY_AFTER_S });
    case 'credit-400': return upError(400, 'invalid_request_error', CREDIT_MESSAGE, key);
    case 'other-400': return upError(400, 'invalid_request_error', 'messages.0.content: Input should be a valid list', key);
    case '529-twice': return n < 2 ? upError(529, 'overloaded_error', 'Overloaded', key) : answer(n);
    case 'hang': return 'hang';
    case 'garbage-json': return { status: 200, text: GARBAGE };
  }
}

/** The body as an object with a messages list, else null (the mock then answers 400, as Anthropic does). */
function parse(text: string): Record<string, unknown> | null {
  try {
    const b = JSON.parse(text) as unknown;
    return typeof b === 'object' && b !== null && !Array.isArray(b) && Array.isArray((b as { messages?: unknown }).messages) ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The reply to one call at `path`: 404 off POST /v1/messages, 400 for a body that is not a messages call, else the scenario's. */
function answerCall(play: Play, n: number, method: string, path: string, body: Record<string, unknown> | null, key: string | null): Reply {
  if (method !== 'POST' || path !== '/v1/messages') return upError(404, 'not_found_error', 'Not found', null);
  if (body === null) return upError(400, 'invalid_request_error', 'messages: Field required', null);
  return reply(play, n, body, key);
}

/** An in-process fetch that plays `play`; calls lists what it saw. A hang ends only when the caller's signal aborts it. */
export function mockFetch(play: Play): { fetch: typeof fetch; calls: MockCall[] } {
  const calls: MockCall[] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    const key = headers.get('x-api-key');
    const body = parse(typeof init?.body === 'string' ? init.body : '');
    calls.push({ path: url.pathname, key: key !== null && key !== '', version: headers.get('anthropic-version'), body });
    const r = answerCall(play, calls.length - 1, init?.method ?? 'GET', url.pathname, body, key);
    if (r === 'hang') {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error(echoable(key) ? `aborted while waiting (x-api-key ${key})` : 'aborted while waiting')), { once: true });
      });
    }
    return new Response(r.text, { status: r.status, headers: { 'content-type': 'application/json', ...(r.headers ?? {}) } });
  };
  return { fetch: f as typeof fetch, calls };
}

const header = (req: IncomingMessage, name: string): string | null => {
  const v = req.headers[name];
  return typeof v === 'string' ? v : null;
};

export interface MockServer { url: string; calls: MockCall[]; close(): Promise<void> }

/** The same mock as a server on 127.0.0.1 (port 0: a free one). A hang keeps the request open; close() ends every connection. */
export async function startMock(play: Play, opts: { port?: number } = {}): Promise<MockServer> {
  const calls: MockCall[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    res.on('error', () => undefined);
    req.on('error', () => undefined);
    req.on('data', (c: Buffer) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
    req.on('end', () => {
      const key = header(req, 'x-api-key');
      const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
      const body = size <= MAX_BODY ? parse(Buffer.concat(chunks).toString('utf8')) : null;
      calls.push({ path, key: key !== null && key !== '', version: header(req, 'anthropic-version'), body });
      const r = answerCall(play, calls.length - 1, req.method ?? 'GET', path, body, key);
      if (r === 'hang') return;
      res.writeHead(r.status, { 'content-type': 'application/json', ...(r.headers ?? {}) });
      res.end(r.text);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });
  const { address, port } = server.address() as AddressInfo;
  let closing: Promise<void> | null = null;
  return {
    url: `http://${address}:${port}`,                         // the address really bound

    calls,
    close: () => {
      closing ??= new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      return closing;
    },
  };
}
