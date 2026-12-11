// The mock Anthropic (STEP3 S3, design sec 3 mock-anthropic.ts, lines 138-139): the nine scenarios, read by the door's own upstream code
// (callAnthropic), give the codes design sec 4 names; the 127.0.0.1 server answers byte for byte what the in-process fake answers; an
// error body repeats a test canary key it was sent (a careless upstream, the positive control of the leak tests) but never any other key
// (S3 review SHOULD-4), while a recorded call keeps only whether a key came. No key is needed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALLOWANCE, type Message } from '../src/agent/contract';
import { canaryHits, netGuard } from './e2ekit';
import { CREDIT_MESSAGE, MOCK_ANSWER, MOCK_TOOL, MOCK_USAGE, SCENARIOS, mockFetch, reply, startMock, type Scenario } from './mock-anthropic';
import { buildUpstream, callAnthropic, type UpstreamResult } from './src/upstream';
import { CANARY_KEY, env, question } from './src/testkit';

const guard = { off: [] as string[], restore: () => undefined as void };
beforeAll(() => { Object.assign(guard, netGuard()); });
afterAll(() => { guard.restore(); expect(guard.off).toEqual([]); });

const CFG = { model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens };
const USAGE = { input_tokens: 1000, output_tokens: 50, cache_read_tokens: 3000, cache_write_tokens: 2000 };
const first = (): Message[] => [question('who controls brindle mill foods ltd?')];
const afterTool = (): Message[] => [
  ...first(),
  { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_mock_0', name: 'owners_of', input: { id: 'c:ZZ000501' } }] },
  { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_mock_0', content: '<untrusted_data tool="owners_of">\n{"ok":true}\n</untrusted_data>' }] },
];

/** One door call to the in-process mock: what callAnthropic makes of it, the calls the mock saw and the waits before a retry. */
async function upstream(s: Scenario, msgs: Message[] = first(), mock = mockFetch(s)) {
  const sleeps: number[] = [];
  const out = await callAnthropic(buildUpstream(msgs, CFG), env(), mock.fetch, { timeoutMs: 100, sleep: async (ms) => { sleeps.push(ms); } });
  return { out, calls: mock.calls, sleeps };
}

describe('the mock plays the nine scenarios of design lines 138-139, shaped as upstream.ts reads them', () => {
  it('SCENARIOS are exactly the nine', () => {
    expect([...SCENARIOS]).toEqual(['tool-then-answer', 'answer', '401', '429', 'credit-400', 'other-400', '529-twice', 'hang', 'garbage-json']);
  });

  const ROWS: [Scenario, Partial<UpstreamResult> & Record<string, unknown>, number][] = [
    ['answer', { ok: true, content: [{ type: 'text', text: MOCK_ANSWER }], stop_reason: 'end_turn', usage: USAGE }, 1],
    ['tool-then-answer', { ok: true, content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'toolu_mock_0', name: MOCK_TOOL.name, input: { ...MOCK_TOOL.input } }], stop_reason: 'tool_use', usage: USAGE }, 1],
    ['401', { ok: false, code: 'upstream_auth', status: 401, latch: 'key_bad' }, 1],
    ['429', { ok: false, code: 'rate_limited', status: 429, retryAfter: 7 }, 1],
    ['credit-400', { ok: false, code: 'budget_exhausted', status: 400, latch: 'credit' }, 1],
    ['other-400', { ok: false, code: 'upstream_error', status: 400 }, 1],
    ['529-twice', { ok: false, code: 'upstream_error', status: 529 }, 2],
    ['hang', { ok: false, code: 'upstream_timeout', status: null, maybeBilled: true }, 1],
    ['garbage-json', { ok: false, code: 'upstream_error', status: 200, maybeBilled: true }, 1],
  ];
  for (const [s, want, calls] of ROWS) {
    it(`${s}: callAnthropic gives ${want.ok ? 'the turn' : want.code} after ${calls} call(s)`, async () => {
      const r = await upstream(s);
      expect(r.out).toEqual(want);
      expect(r.calls).toHaveLength(calls);
      expect(r.sleeps).toEqual(calls === 2 ? [800] : []);
      expect(r.calls[0]).toMatchObject({ path: '/v1/messages', key: true, version: '2023-06-01' });
    });
  }

  it('tool-then-answer answers once the last message holds the tool results; 529-twice answers from the third call on', async () => {
    expect((await upstream('tool-then-answer', afterTool())).out).toEqual({ ok: true, content: [{ type: 'text', text: MOCK_ANSWER }], stop_reason: 'end_turn', usage: USAGE });
    const mock = mockFetch('529-twice');
    expect((await upstream('529-twice', first(), mock)).out).toMatchObject({ ok: false, code: 'upstream_error' });
    expect((await upstream('529-twice', first(), mock)).out).toMatchObject({ ok: true, stop_reason: 'end_turn' });
    expect(mock.calls).toHaveLength(3);
  });

  it('garbage-json is a 200 whose body does not parse as JSON at all (not a valid body that merely lacks usage)', () => {
    const g = reply('garbage-json', 0, { messages: first() }, null);
    if (g === 'hang') throw new Error('unexpected hang');
    expect(g.status).toBe(200);
    expect(() => JSON.parse(g.text) as unknown).toThrow(SyntaxError);
  });

  it('every 200 carries the usage block with both cache fields (MOCK_USAGE)', () => {
    for (const s of ['answer', 'tool-then-answer'] as const) {
      const r = reply(s, 0, { messages: first() }, null);
      if (r === 'hang') throw new Error('unexpected hang');
      expect(JSON.parse(r.text)).toMatchObject({ type: 'message', role: 'assistant', usage: { ...MOCK_USAGE } });
    }
  });

  it('error bodies repeat the key they were sent, and the credit 400 carries the credit text; a recorded call keeps only whether a key came', async () => {
    for (const s of ['401', '429', 'credit-400', 'other-400', '529-twice'] as const) {
      const r = reply(s, 0, { messages: first() }, CANARY_KEY);
      if (r === 'hang') throw new Error('unexpected hang');
      expect(JSON.parse(r.text)).toMatchObject({ type: 'error', error: { type: expect.any(String), message: expect.stringContaining(CANARY_KEY) } });
    }
    const credit = reply('credit-400', 0, { messages: first() }, null);
    expect(credit !== 'hang' && credit.text.includes(CREDIT_MESSAGE)).toBe(true);
    const r = await upstream('401');
    expect(r.calls[0]!.key).toBe(true);
    expect(canaryHits(JSON.stringify(r.calls))).toEqual([]);
  });

  it('echoes a key only when it is a test canary: any other key is never repeated, in an error body, the hang\'s abort or over the socket (S3 review SHOULD-4)', async () => {
    const OTHER = 'live-door-key-not-a-canary-0123456789abcdefghij';     // any key that is not a test canary (no real key shape)
    const parts = [OTHER, OTHER.slice(0, 12), OTHER.slice(-12)];
    for (const s of ['401', '429', 'credit-400', 'other-400', '529-twice'] as const) {
      const r = reply(s, 0, { messages: first() }, OTHER);
      if (r === 'hang') throw new Error('unexpected hang');
      for (const p of parts) expect([s, r.text.includes(p)]).toEqual([s, false]);
      const control = reply(s, 0, { messages: first() }, CANARY_KEY);
      expect([s, control !== 'hang' && control.text.includes(CANARY_KEY)]).toEqual([s, true]);
    }
    for (const key of [OTHER, CANARY_KEY]) {
      const ac = new AbortController();
      const p = mockFetch('hang').fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key }, body: JSON.stringify({ messages: first() }), signal: ac.signal });
      ac.abort();
      const message = await p.then(() => '', (e: Error) => e.message);
      expect([key === CANARY_KEY, message.includes(key)]).toEqual([key === CANARY_KEY, key === CANARY_KEY]);
    }
    const server = await startMock('401');
    try {
      const res = await fetch(`${server.url}/v1/messages`, { method: 'POST', headers: { 'x-api-key': OTHER }, body: JSON.stringify({ messages: first() }) });
      const text = await res.text();
      expect([res.status, parts.some((p) => text.includes(p))]).toEqual([401, false]);
    } finally {
      await server.close();
    }
  });

  it('needs no key: a call without one is answered as the scenario says', async () => {
    const mock = mockFetch('answer');
    const res = await mock.fetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: JSON.stringify({ messages: first() }) });
    expect(res.status).toBe(200);
    expect(mock.calls[0]).toMatchObject({ key: false, version: null });
  });
});

describe('the mock server on 127.0.0.1', () => {
  const post = (url: string, body: string, headers: Record<string, string> = { 'x-api-key': CANARY_KEY, 'anthropic-version': '2023-06-01' }, signal?: AbortSignal) =>
    fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, ...(signal ? { signal } : {}) });

  it('answers byte for byte what the in-process fake answers, for every scenario that answers', async () => {
    const body = JSON.stringify(buildUpstream(first(), CFG));
    for (const s of SCENARIOS.filter((x) => x !== 'hang')) {
      const server = await startMock(s);
      try {
        expect(server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
        const fake = mockFetch(s);
        const [a, b] = [await post(`${server.url}/v1/messages`, body), await fake.fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': CANARY_KEY }, body })];
        expect([a.status, a.headers.get('retry-after'), await a.text()]).toEqual([b.status, b.headers.get('retry-after'), await b.text()]);
        expect(server.calls).toEqual([{ path: '/v1/messages', key: true, version: '2023-06-01', body: JSON.parse(body) }]);
      } finally {
        await server.close();
      }
    }
  });

  it('hang: holds the request until the caller gives up, and close() still ends at once', async () => {
    const server = await startMock('hang');
    try {
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 50);
      await expect(post(`${server.url}/v1/messages`, JSON.stringify({ messages: first() }), undefined, ac.signal)).rejects.toThrow();
      expect(server.calls).toHaveLength(1);
      const held = post(`${server.url}/v1/messages`, JSON.stringify({ messages: first() })).then(() => 'answered', () => 'cut');
      await new Promise((r) => setTimeout(r, 30));
      const t0 = Date.now();
      await server.close();
      expect(Date.now() - t0).toBeLessThan(1_000);
      expect(await held).toBe('cut');
    } finally {
      await server.close();
    }
  });

  it('refuses what is not a messages call: 404 off POST /v1/messages, 400 for a body that is not JSON with messages', async () => {
    const server = await startMock('answer');
    try {
      expect((await fetch(`${server.url}/v1/messages`)).status).toBe(404);
      expect((await post(`${server.url}/v1/other`, '{"messages":[]}')).status).toBe(404);
      expect((await post(`${server.url}/v1/messages`, '{"messages": [')).status).toBe(400);
      expect((await post(`${server.url}/v1/messages`, '{"model":"x"}')).status).toBe(400);
      expect((await post(`${server.url}/v1/messages`, '{"messages":[]}')).status).toBe(200);
    } finally {
      await server.close();
    }
  });
});
