// The runner's HTTP TurnClient (STEP3 S3, turnClient.ts): one POST per turn() and never a retry (N10); every outcome a TurnReply, never
// a throw; the counters a runner needs: requests sent, the door's last spend, and the reservation of a failed turn the door may have
// charged without saying so. No network: the fetch here is a script.
import { describe, expect, it } from 'vitest';
import { ALLOWANCE, ARM, TURN_FORMAT, hashes, type TurnRequest } from '../src/agent/contract';
import { TURN_TIMEOUT_MS, httpTurnClient, turnReserve } from './turnClient';
import { worstCaseMicro } from './src/cost';
import { buildUpstream } from './src/upstream';

async function req(): Promise<TurnRequest> {
  const h = await hashes();
  return { format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema, messages: [{ role: 'user', content: [{ type: 'text', text: 'who owns quill ltd?' }] }], sig: null, spent_micro: 0, human: null };
}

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
const body = (status: number, b: unknown) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status });

describe('httpTurnClient', () => {
  it('one POST to {door}/v1/agent/turn per turn(), the request as JSON, even when it fails: never a retry', async () => {
    const s = script(new Error('connect ECONNREFUSED'), body(200, {}));
    const c = httpTurnClient('http://127.0.0.1:8787/', { fetch: s.f });
    const r = await req();
    expect(await c.turn(r)).toEqual({ ok: false, code: 'unreachable' });
    expect(s.calls.map((x) => [x.url, x.init?.method, x.init?.body])).toEqual([['http://127.0.0.1:8787/v1/agent/turn', 'POST', JSON.stringify(r)]]);
    expect([c.sent, c.spent, c.unseen]).toEqual([1, 0, turnReserve(r)]);
  });

  it('a 200 is the turn and its spent_micro is kept; an error body is its door code (retry_after kept); a refusal leaves nothing unseen', async () => {
    const turn = { content: [{ type: 'text', text: 'x' }], stop_reason: 'end_turn', usage: {}, spent_micro: 810, sig: 'a'.repeat(64), quota: null };
    const s = script(body(200, turn), body(429, { error: { code: 'rate_limited', message: 'm' }, retry_after: 7 }), body(503, { error: { code: 'no_key', message: 'm' } }));
    const c = httpTurnClient('http://door.test', { fetch: s.f });
    expect(await c.turn(await req())).toEqual({ ok: true, turn });
    expect(await c.turn(await req())).toEqual({ ok: false, code: 'rate_limited', retryAfter: 7 });
    expect(await c.turn(await req())).toEqual({ ok: false, code: 'no_key' });
    expect([c.sent, c.spent, c.unseen]).toEqual([3, 810, 0]);
  });

  it('after a code the door may have charged without saying so (a timeout, an upstream or ledger error), unseen is that turn\'s reservation', async () => {
    for (const code of ['upstream_timeout', 'upstream_error', 'door_error']) {
      const c = httpTurnClient('http://door.test', { fetch: script(body(502, { error: { code, message: 'm' } })).f });
      const r = await req();
      expect(await c.turn(r)).toEqual({ ok: false, code });
      expect(c.unseen).toBe(turnReserve(r));
    }
  });

  it('bad_response may have been charged too: an edge error page (a 502 in HTML) or a 200 that is not JSON leaves the turn\'s reservation unseen (S3 review SHOULD-5a)', async () => {
    for (const r of [body(502, '<html><body>502 Bad gateway</body></html>'), body(200, 'not json at all')]) {
      const c = httpTurnClient('http://door.test', { fetch: script(r).f });
      const q = await req();
      expect(await c.turn(q)).toEqual({ ok: false, code: 'bad_response' });
      expect(c.unseen).toBe(turnReserve(q));
      expect(c.unseen).toBeGreaterThan(0);
    }
  });

  it('anything else is bad_response: a body that is not JSON, a JSON that is not an object, an unknown code; never a throw', async () => {
    for (const reply of [body(200, 'not json'), body(200, 'null'), body(502, { error: { code: 'teapot', message: 'm' } }), body(500, '<html>')]) {
      const c = httpTurnClient('http://door.test', { fetch: script(reply).f });
      expect(await c.turn(await req())).toEqual({ ok: false, code: 'bad_response' });
    }
  });

  it('gives up at its timeout (30 s unless told) as unreachable, and on its caller\'s abort as aborted', async () => {
    expect(TURN_TIMEOUT_MS).toBe(30_000);
    const t0 = Date.now();
    expect(await httpTurnClient('http://door.test', { fetch: script('hang').f, timeoutMs: 50 }).turn(await req())).toEqual({ ok: false, code: 'unreachable' });
    expect(Date.now() - t0).toBeLessThan(5_000);
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 20);
    expect(await httpTurnClient('http://door.test', { fetch: script('hang').f }).turn(await req(), ac.signal)).toEqual({ ok: false, code: 'aborted' });
  });

  it('turnReserve is the door\'s own reservation: worstCaseMicro of the upstream body the door builds from these messages', async () => {
    const r = await req();
    const bytes = new TextEncoder().encode(JSON.stringify(buildUpstream(r.messages, { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens }))).length;
    expect(turnReserve(r)).toBe(worstCaseMicro(bytes, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok));
    expect(turnReserve(r)).toBeGreaterThan(0);
  });
});
