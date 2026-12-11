// AI-KEY-954 (owner #954, #955): with the visitor's own key, each turn of the tab's agent loop goes straight from the browser to Anthropic's
// Messages API and nowhere else. The key travels in the x-api-key header only (never the URL or the body), no cookie rides along, and a
// refused key is reported once and never echoed. No network here: the fetch is a script, and the key is an obviously fake string.
import { describe, expect, it, vi } from 'vitest';
import { ALLOWANCE, ARM, CHAT, TURN_FORMAT, hashes, type TurnRequest } from './contract';
import { ANTHROPIC_MESSAGES_URL, createBrowserKeyClient } from './browserClient';

const FAKE = 'test-fake-key-not-real-0002';

function script(...replies: (Response | Error | 'hang')[]) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    const r = replies[Math.min(calls.length - 1, replies.length - 1)]!;
    if (r instanceof Error) throw r;
    if (r === 'hang') return new Promise<Response>((_, reject) => { init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
    return r.clone();
  }) as typeof fetch;
  return { f, calls };
}
const reply = (status: number, b: unknown, headers?: Record<string, string>) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status, headers });
const OK_BODY = {
  id: 'msg_x', type: 'message', role: 'assistant', model: ALLOWANCE.model, stop_reason: 'tool_use',
  content: [{ type: 'text', text: 'Checking.' }, { type: 'tool_use', id: 'toolu_01', name: CHAT.tools[0]!.name, input: {} }],
  usage: { input_tokens: 10, output_tokens: 5 },
};

async function req(): Promise<TurnRequest> {
  const h = await hashes();
  return { format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema, messages: [{ role: 'user', content: [{ type: 'text', text: 'who owns quill ltd?' }] }], sig: null, spent_micro: 0, human: null };
}

describe('the browser key client', () => {
  it('is open only while a key is held, and health makes no request', async () => {
    let key: string | null = null;
    const { f, calls } = script(reply(500, {}));
    const c = createBrowserKeyClient({ key: () => key, refused: () => undefined, fetch: f });
    expect(await c.health()).toEqual({ ok: false, code: 'no_key' });
    key = FAKE;
    expect(await c.health()).toEqual({ ok: true, key: 'own' });
    expect(calls.length).toBe(0);
  });

  it('sends one POST to the Anthropic Messages API with the key in x-api-key only, the browser access header, and no cookies', async () => {
    const { f, calls } = script(reply(200, OK_BODY));
    const c = createBrowserKeyClient({ key: () => FAKE, refused: () => undefined, fetch: f });
    const out = await c.turn(await req());
    expect(calls.length).toBe(1);
    expect(ANTHROPIC_MESSAGES_URL).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]!.url).toBe(ANTHROPIC_MESSAGES_URL);
    const init = calls[0]!.init!;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe(FAKE);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(headers['content-type']).toBe('application/json');
    expect(calls[0]!.url).not.toContain(FAKE);
    expect(String(init.body)).not.toContain(FAKE);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(ALLOWANCE.model);
    expect(body.max_tokens).toBe(ALLOWANCE.max_tokens);
    expect(body.system[0].text).toBe(CHAT.prompt);
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(CHAT.tools.map((t) => t.name));
    expect(body.messages).toEqual((await req()).messages);
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body).not.toHaveProperty('metadata');
    expect(out).toEqual({ ok: true, turn: expect.objectContaining({ content: OK_BODY.content, stop_reason: 'tool_use', sig: expect.any(String), spent_micro: expect.any(Number), quota: null }) });
  });

  it('a refused key (401 or 403) is upstream_auth, tells the store once, and never carries the key or the API text', async () => {
    for (const status of [401, 403]) {
      const refused = vi.fn();
      const { f } = script(reply(status, { type: 'error', error: { type: 'authentication_error', message: `invalid x-api-key ${FAKE}` } }));
      const out = await createBrowserKeyClient({ key: () => FAKE, refused, fetch: f }).turn(await req());
      expect(out).toEqual({ ok: false, code: 'upstream_auth' });
      expect(refused).toHaveBeenCalledTimes(1);
      expect(refused).toHaveBeenCalledWith(FAKE);
      expect(JSON.stringify(out)).not.toContain(FAKE);
    }
  });

  // Only a refused key and an empty balance are hard (the page leaves live Ask until a key is saved again). A blip on the way to the API,
  // or a body it cannot read, is soft: the visitor keeps the field and asks again.
  it('maps the other answers to the loop codes: busy, out of credit, a server error, no network, a cut, a broken body', async () => {
    const run = async (r: Response | Error) => createBrowserKeyClient({ key: () => FAKE, refused: () => undefined, fetch: script(r).f }).turn(await req());
    expect(await run(reply(429, {}, { 'retry-after': '7' }))).toEqual({ ok: false, code: 'rate_limited', retryAfter: 7 });
    expect(await run(reply(400, { error: { message: 'Your credit balance is too low' } }))).toEqual({ ok: false, code: 'budget_exhausted' });
    expect(await run(reply(529, {}))).toEqual({ ok: false, code: 'upstream_error' });
    expect(await run(new TypeError('Failed to fetch'))).toEqual({ ok: false, code: 'upstream_error' });
    expect(await run(reply(200, 'not json'))).toEqual({ ok: false, code: 'upstream_error' });
    expect(await run(reply(200, { ...OK_BODY, content: [{ type: 'image' }] }))).toEqual({ ok: false, code: 'upstream_error' });
    const ac = new AbortController();
    const p = createBrowserKeyClient({ key: () => FAKE, refused: () => undefined, fetch: script('hang').f }).turn(await req(), ac.signal);
    ac.abort();
    expect(await p).toEqual({ ok: false, code: 'aborted' });
  });

  it('sends nothing without a key', async () => {
    const { f, calls } = script(reply(200, OK_BODY));
    expect(await createBrowserKeyClient({ key: () => null, refused: () => undefined, fetch: f }).turn(await req())).toEqual({ ok: false, code: 'no_key' });
    expect(calls.length).toBe(0);
  });
});
