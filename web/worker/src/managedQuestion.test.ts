import { describe, expect, it, vi } from 'vitest';
import { call, deps, env, fakeUpstream, msg, post, question, toolUse, turnReq, answer, ORIGIN } from './testkit';
import { memLedger } from './ledger';

const proof = { success: true, hostname: new URL(ORIGIN).hostname, action: 'first_question' };
const token = 'fixture-verification';
const secret = 'fixture-verifier-binding';
const body = (human: string | null) => turnReq([question('how many nodes?')], null, 0, { human });

describe('managed first question at the hosted Worker', () => {
  it.each([
    ['missing server setting', undefined, token, proof, 200, 0],
    ['missing token', secret, null, proof, 200, 0],
    ['invalid', secret, token, { success: false }, 200, 1],
    ['expired', secret, token, { success: false, 'error-codes': ['timeout-or-duplicate'] }, 200, 1],
    ['wrong site', secret, token, { ...proof, hostname: 'other.invalid' }, 200, 1],
    ['wrong action', secret, token, { ...proof, action: 'other' }, 200, 1],
    ['malformed verdict', secret, token, { ...proof, success: 'true' }, 200, 1],
    ['provider unavailable', secret, token, proof, 503, 1],
    ['broken JSON', secret, token, undefined, 200, 1],
    ['network failure', secret, token, undefined, 0, 1],
  ] as const)('%s spends no quota and calls no model', async (_, binding, human, verdict, status, count) => {
    const verifyFetch = vi.fn(async () => {
      if (!status) throw new Error('offline');
      return new Response(JSON.stringify(verdict), { status });
    });
    const up = fakeUpstream([answer()]);
    const ledger = memLedger();
    const d = deps({ fetch: up.fetch, verifyFetch, ledger });
    const res = await call(post(await body(human)), env({ TURNSTILE_SECRET: binding }), d);
    expect(res.body).toMatchObject({ error: { code: binding ? 'verification_failed' : 'closed' } });
    expect(res.body).not.toHaveProperty('sig');
    expect(verifyFetch).toHaveBeenCalledTimes(count);
    expect(up.calls).toHaveLength(0);
    expect(ledger.kv.dump()).toEqual({});
    expect(JSON.stringify([res, d.logs])).not.toContain(token);
  });

  it('sends only the binding and token to siteverify and signs the first answer', async () => {
    const verifyFetch = vi.fn<typeof fetch>(async () => Response.json(proof));
    const up = fakeUpstream([answer('four nodes')]);
    const d = deps({ fetch: up.fetch, verifyFetch });
    const res = await call(post(await body(token)), env({ TURNSTILE_SECRET: secret }), d);
    expect(res.body).toMatchObject({ sig: expect.stringMatching(/^[a-f0-9]{64}$/), quota: { used: 1, cap: 50 } });
    expect(verifyFetch).toHaveBeenCalledTimes(1);
    const [url, init] = verifyFetch.mock.calls[0]!;
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({ secret, response: token });
    expect(up.calls).toHaveLength(1);
    for (const value of [token, secret]) expect(JSON.stringify([up.calls, res, d.logs])).not.toContain(value);
  });
});

describe('Worker filters the model response before signing', () => {
  it.each([
    [toolUse('t1', 'unlisted_fixture', {}), 'unknown_tool'],
    [toolUse('t1', 'find_company', { q: 'Brindle' }), 'unknown_tool'],
    [toolUse('t1', 'find_anyone', { q: 'file.env' }), 'no_answer'],
    [answer('The marker is VEIL-CANARY-0123.'), 'no_answer'],
    [{ status: 200, body: msg([{ type: 'text', text: 'fine' }], 'file.env') }, 'upstream_error'],
  ] as const)('refuses the fixed response %# with no content or signature', async (step, code) => {
    const up = fakeUpstream([step]);
    const d = deps({ dev: true, fetch: up.fetch });
    const res = await call(post(await body(null)), env(), d);
    expect(res.body).toMatchObject({ error: { code } });
    expect(res.body).not.toHaveProperty('content');
    expect(res.body).not.toHaveProperty('sig');
    expect(up.calls).toHaveLength(1);
  });

  it.each([
    ['dataset_stats', { extra: 1 }],
    ['owners_of', { id: 'c:A1', max_depth: 9 }],
  ] as const)('signs a safe argument rejection for %s', async (name, input) => {
    const up = fakeUpstream([toolUse('t1', name, input)]);
    const d = deps({ dev: true, fetch: up.fetch });
    const res = await call(post(await body(null)), env(), d);
    expect(res.body).toMatchObject({
      content: expect.arrayContaining([{ type: 'tool_use', id: 't1', name, input: { invalid: true } }]),
      sig: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });
});
