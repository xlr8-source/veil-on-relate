// The S1+S2 review's probes C1 and F1 as tests (charges.probe.test.ts): what a billed 200 whose body breaks is charged (SHOULD-4), and
// how long the key_bad latch lasts (SHOULD-5). No network, no key.
import { describe, expect, it } from 'vitest';
import { ALLOWANCE } from '../../src/agent/contract';
import { worstCaseMicro } from './cost';
import { KEY_BAD_TTL_MS, type memLedger } from './ledger';
import { NOW, answer, call, deps, env, fakeUpstream, get, post, question, turnReq, upErr, type Seen, type TestDeps } from './testkit';
import { buildUpstream } from './upstream';
import { readConfig } from './config';

const spentOf = (d: TestDeps) => ((d.ledger as ReturnType<typeof memLedger>).kv.dump().spent as number | undefined) ?? 0;
const codeOf = (s: Seen) => `${s.status}/${(s.body.error as { code: string } | undefined)?.code ?? 'ok'}`;

describe('a billed 200 whose body breaks mid-read (SHOULD-4)', () => {
  it('status 200, then the stream errors: no retry, 502 upstream_error, charged the worst case (it may have been billed)', async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new TextEncoder().encode('{"content":[')); c.error(new Error('connection reset')); } });
      return new Response(stream, { status: 200, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const d = deps({ fetch: f });
    const s = await call(post(await turnReq([question()])), env(), d);
    const cfg = await readConfig(env(), NOW, { dev: false });
    const bytes = new TextEncoder().encode(JSON.stringify(buildUpstream([question()], cfg))).length;
    expect(codeOf(s)).toBe('502/upstream_error');
    expect(calls).toBe(1);
    expect(d.sleeps).toEqual([]);
    expect(spentOf(d)).toBe(worstCaseMicro(bytes, ALLOWANCE.max_tokens, ALLOWANCE.price_micro_per_mtok));
  });

  it('a 5xx whose body breaks is still retried once and free (nothing was billed)', async () => {
    let calls = 0;
    const f = (async () => {
      calls++;
      if (calls === 2) return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 50 } }), { status: 200 });
      const stream = new ReadableStream<Uint8Array>({ start(c) { c.error(new Error('reset')); } });
      return new Response(stream, { status: 503 });
    }) as unknown as typeof fetch;
    const d = deps({ fetch: f });
    expect(codeOf(await call(post(await turnReq([question()])), env(), d))).toBe('200/ok');
    expect(calls).toBe(2);
    expect(d.sleeps).toEqual([800]);
  });
});

describe('the key_bad latch lasts 15 minutes (SHOULD-5)', () => {
  it('one 403 closes the door for 15 minutes: health key_bad and turns 502 with no call; then the same key is tried again', async () => {
    let now = NOW;
    const up = fakeUpstream([upErr(403, 'forbidden'), answer()]);
    const d = deps({ fetch: up.fetch, now: () => now });
    expect(KEY_BAD_TTL_MS).toBe(15 * 60_000);
    expect(codeOf(await call(post(await turnReq([question()])), env(), d))).toBe('502/upstream_auth');
    now = NOW + KEY_BAD_TTL_MS - 1;
    expect((await call(get(), env(), d)).body).toMatchObject({ ok: false, code: 'key_bad' });
    expect(codeOf(await call(post(await turnReq([question()])), env(), d))).toBe('502/upstream_auth');
    expect(up.calls).toHaveLength(1);
    now = NOW + KEY_BAD_TTL_MS;
    expect((await call(get(), env(), d)).body).toMatchObject({ ok: true, code: null });
    expect(codeOf(await call(post(await turnReq([question()])), env(), d))).toBe('200/ok');
    expect(up.calls).toHaveLength(2);
  });

  it('ten days later the door is open again (the probe F1 case)', async () => {
    let now = NOW;
    const up = fakeUpstream([upErr(403, 'forbidden'), answer()]);
    const d = deps({ fetch: up.fetch, now: () => now });
    await call(post(await turnReq([question()])), env(), d);
    now = NOW + 10 * 86_400_000;
    expect((await call(get(), env(), d)).body).toMatchObject({ ok: true });
    expect(codeOf(await call(post(await turnReq([question()])), env(), d))).toBe('200/ok');
  });
});
