// The tab's door client (STEP3 S4, design sec 3 client.ts, sec 4; S2d "What the page must read"). health() reads GET {url}/v1/health:
// ok only for a 200 contract body with ok === true, a budget that is not exhausted, this build's hashes and a key kind it knows; anything
// else is a code (the door's own, stale_client, bad_response, unreachable). turn() is one POST {url}/v1/agent/turn per call and never a
// retry (N10). Every HTTP status and network error is an AgentError code, and nothing here throws. No network: the fetch is a script.
import { describe, expect, it } from 'vitest';
import { ARM, DOOR_CODES, HEALTH_FORMAT, TURN_FORMAT, hashes, type DoorCode, type TurnRequest } from './contract';
import { HEALTH_TIMEOUT_MS, TURN_TIMEOUT_MS, createTurnClient } from './client';

/** A fetch that plays these replies in order (the last repeats) and records each call. */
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
const reply = (status: number, b: unknown) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status });

/** A health body as the door Worker writes it (index.ts health), ok and current unless changed. */
async function doorHealth(over: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const h = await hashes();
  return {
    format: HEALTH_FORMAT, ok: true, code: null, arm: ARM, model: 'claude-haiku-5-5', prompt_version: h.prompt_version, tool_schema: h.tool_schema,
    budget: 'ok', key: 'site', limits: { questions_per_day: 50, max_turns: 6, max_tokens: 512 }, ...over,
  };
}

async function req(): Promise<TurnRequest> {
  const h = await hashes();
  return { format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema, messages: [{ role: 'user', content: [{ type: 'text', text: 'who owns quill ltd?' }] }], sig: null, spent_micro: 0, human: null };
}

/** The status the door Worker gives each of its codes (worker/src/validate.ts DOOR_STATUS, design sec 3 wire contract). */
const STATUS: Record<DoorCode, number> = {
  verification_failed: 403, unknown_tool: 422, bad_args: 422, no_answer: 422,
  bad_request: 400, too_large: 413, stale_client: 409, bad_origin: 403, bad_sig: 403, turn_ceiling: 422, question_ceiling: 422, daily_cap: 429,
  rate_limited: 429, closed: 503, no_key: 503, budget_exhausted: 503, door_error: 503, upstream_auth: 502, upstream_error: 502,
  upstream_timeout: 504, not_found: 404,
};

describe('health(): what the page reads from GET {url}/v1/health', () => {
  it('a 200 contract body with ok true, budget ok or low and this build\'s hashes is ok, with the key kind: site, or own (a local door with its own key)', async () => {
    const s = script(reply(200, await doorHealth()), reply(200, await doorHealth({ budget: 'low' })), reply(200, await doorHealth({ key: 'own' })));
    const c = createTurnClient('http://door.test/', { fetch: s.f });
    expect(await c.health()).toEqual({ ok: true, key: 'site' });
    expect(await c.health()).toEqual({ ok: true, key: 'site' });
    expect(await c.health()).toEqual({ ok: true, key: 'own' });
    expect(s.calls.map((x) => [x.url, x.init?.method ?? 'GET'])).toEqual(Array(3).fill(['http://door.test/v1/health', 'GET']));
  });

  it('ok false is the door\'s own code (closed, no_key, key_bad, budget_exhausted, door_locked); any other code, or text, is bad_response', async () => {
    for (const code of ['closed', 'no_key', 'key_bad', 'budget_exhausted', 'door_locked']) {
      const c = createTurnClient('http://door.test', { fetch: script(reply(200, await doorHealth({ ok: false, code }))).f });
      expect(await c.health()).toEqual({ ok: false, code });
    }
    for (const code of [null, 'Your key canary-x is bad', 'stale_client', 'upstream_auth', 42]) {
      const c = createTurnClient('http://door.test', { fetch: script(reply(200, await doorHealth({ ok: false, code }))).f });
      expect(await c.health()).toEqual({ ok: false, code: 'bad_response' });
    }
  });

  it('never ok on anything but the contract: budget exhausted under ok true, other hashes (stale_client), a body that is not the contract or not a 200 (bad_response), no answer (unreachable)', async () => {
    const cases: [string, Response | Error][] = [
      ['budget_exhausted', reply(200, await doorHealth({ budget: 'exhausted' }))],
      ['stale_client', reply(200, await doorHealth({ prompt_version: 'ffffffffffffffff' }))],
      ['stale_client', reply(200, await doorHealth({ tool_schema: '0000000000000000' }))],
      ['bad_response', reply(200, await doorHealth({ format: 'other/1' }))],
      ['bad_response', reply(200, await doorHealth({ ok: 'true' }))],
      ['bad_response', reply(200, await doorHealth({ ok: 1 }))],
      ['bad_response', reply(200, await doorHealth({ key: 'visitor' }))],
      ['bad_response', reply(200, '<html>not json</html>')],
      ['bad_response', reply(200, 'null')],
      ['bad_response', reply(200, '[]')],
      ['bad_response', reply(503, await doorHealth())],
      ['bad_response', reply(404, await doorHealth())],
      ['unreachable', new TypeError('Failed to fetch')],
    ];
    for (const [code, r] of cases) {
      const c = createTurnClient('http://door.test', { fetch: script(r).f });
      expect([code, await c.health()]).toEqual([code, { ok: false, code }]);
    }
  });

  it('gives up after 3 s (unless told) as unreachable; a fetch that throws at once is unreachable too, never a throw', async () => {
    expect(HEALTH_TIMEOUT_MS).toBe(3_000);
    const t0 = Date.now();
    expect(await createTurnClient('http://door.test', { fetch: script('hang').f, healthTimeoutMs: 50 }).health()).toEqual({ ok: false, code: 'unreachable' });
    expect(Date.now() - t0).toBeLessThan(2_000);
    const throwing = (() => { throw new Error('sync boom'); }) as unknown as typeof fetch;
    expect(await createTurnClient('http://door.test', { fetch: throwing }).health()).toEqual({ ok: false, code: 'unreachable' });
  });
});

describe('turn(): one POST {url}/v1/agent/turn per call', () => {
  it('posts the request as JSON with content-type application/json, once, even when it fails: never a retry', async () => {
    const s = script(new TypeError('Failed to fetch'), reply(200, {}));
    const c = createTurnClient('http://door.test//', { fetch: s.f });
    const r = await req();
    expect(await c.turn(r)).toEqual({ ok: false, code: 'unreachable' });
    expect(s.calls).toHaveLength(1);
    const [call] = s.calls;
    expect([call!.url, call!.init?.method, call!.init?.body]).toEqual(['http://door.test/v1/agent/turn', 'POST', JSON.stringify(r)]);
    expect(new Headers(call!.init?.headers).get('content-type')).toBe('application/json');
  });

  it('a 200 is the turn as sent (the loop checks its shape); every door code of an error body is that code, with retry_after when it is a count', async () => {
    const turn = { content: [{ type: 'text', text: 'x' }], stop_reason: 'end_turn', usage: {}, spent_micro: 810, sig: 'a'.repeat(64), quota: null };
    expect(await createTurnClient('http://door.test', { fetch: script(reply(200, turn)).f }).turn(await req())).toEqual({ ok: true, turn });
    expect(DOOR_CODES.length).toBe(Object.keys(STATUS).length);
    for (const code of DOOR_CODES) {
      const c = createTurnClient('http://door.test', { fetch: script(reply(STATUS[code], { error: { code, message: 'm' } })).f });
      expect([code, await c.turn(await req())]).toEqual([code, { ok: false, code }]);
    }
    const busy = createTurnClient('http://door.test', { fetch: script(reply(429, { error: { code: 'rate_limited', message: 'm' }, retry_after: 7 })).f });
    expect(await busy.turn(await req())).toEqual({ ok: false, code: 'rate_limited', retryAfter: 7 });
    const capped = createTurnClient('http://door.test', { fetch: script(reply(429, { error: { code: 'daily_cap', message: 'm' }, retry_after: 43_200 })).f });
    expect(await capped.turn(await req())).toEqual({ ok: false, code: 'daily_cap', retryAfter: 43_200 });
    for (const odd of [-1, 1.5, '7', null]) {
      const c = createTurnClient('http://door.test', { fetch: script(reply(429, { error: { code: 'rate_limited', message: 'm' }, retry_after: odd })).f });
      expect(await c.turn(await req())).toEqual({ ok: false, code: 'rate_limited' });
    }
  });

  it('anything else is bad_response (not JSON, not an object, an unknown or missing code, an edge error page); a network error is unreachable; never a throw', async () => {
    for (const r of [reply(200, 'not json'), reply(200, 'null'), reply(200, '"text"'), reply(502, { error: { code: 'teapot', message: 'm' } }), reply(503, { error: {} }), reply(500, { message: 'x' }), reply(502, '<html>Bad gateway</html>')]) {
      expect(await createTurnClient('http://door.test', { fetch: script(r).f }).turn(await req())).toEqual({ ok: false, code: 'bad_response' });
    }
    const throwing = (() => { throw new Error('sync boom'); }) as unknown as typeof fetch;
    expect(await createTurnClient('http://door.test', { fetch: throwing }).turn(await req())).toEqual({ ok: false, code: 'unreachable' });
    const cyclic = await req() as TurnRequest & { self?: unknown };
    cyclic.self = cyclic;
    const s = script(reply(200, {}));
    expect(await createTurnClient('http://door.test', { fetch: s.f }).turn(cyclic)).toEqual({ ok: false, code: 'bad_request' });
    expect(s.calls).toHaveLength(0);
  });

  it('gives up at its own limit (30 s unless told) as upstream_timeout, soft as design sec 4 says; on its caller\'s abort as aborted', async () => {
    expect(TURN_TIMEOUT_MS).toBe(30_000);
    const t0 = Date.now();
    expect(await createTurnClient('http://door.test', { fetch: script('hang').f, timeoutMs: 50 }).turn(await req())).toEqual({ ok: false, code: 'upstream_timeout' });
    expect(Date.now() - t0).toBeLessThan(2_000);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    expect(await createTurnClient('http://door.test', { fetch: script('hang').f }).turn(await req(), ac.signal)).toEqual({ ok: false, code: 'aborted' });
    const gone = new AbortController();
    gone.abort();
    const s = script(reply(200, {}));
    expect(await createTurnClient('http://door.test', { fetch: s.f }).turn(await req(), gone.signal)).toEqual({ ok: false, code: 'aborted' });
  });
});
