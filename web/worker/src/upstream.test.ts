// The upstream call (design sec 2, sec 3 upstream.ts, sec 4): the body the door builds itself, and every Anthropic status mapped.
// S2b: a network error is charged and never sent again (N8); the turn's deadline bounds every attempt and the one retry.
import { describe, expect, it } from 'vitest';
import { CHAT, type Message } from '../../src/agent/contract';
import { readConfig } from './config';
import { ANTHROPIC_URL, buildUpstream, callAnthropic } from './upstream';
import { CANARY_KEY, NOW, USAGE, env, fakeUpstream, msg, question, upErr, type UpStep } from './testkit';

const cfg = () => readConfig(env(), NOW, { dev: false });
const EPH = { type: 'ephemeral' };

/** The golden upstream body for a first turn. Literal values; the prompt and tools come from the one contract file, chat.json. */
const golden = (messages: Message[]) => ({
  model: 'claude-haiku-5-5',
  max_tokens: 768,
  thinking: { type: 'disabled' },
  system: [{ type: 'text', text: CHAT.prompt, cache_control: EPH }],
  tools: CHAT.tools.map((t, i, all) => (i === all.length - 1 ? { ...t, cache_control: EPH } : t)),
  messages,
});

describe('buildUpstream', () => {
  it('equals the golden: no sampling, no metadata, no user id, thinking disabled, cache_control on the system block and the last tool', async () => {
    const body = buildUpstream([question()], await cfg());
    expect(body).toEqual(golden([question()]));
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'thinking', 'tools']);
    expect(body.tools.map((t) => t.name)).toEqual([
      'owners_of', 'path_between', 'cycles_of', 'outside_uk', 'group_of',
      'dataset_stats', 'top_owners', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'find_anyone', 'neighbours_of', 'top_officers',
      'owner_view', 'company_view', 'company_profile', 'insight_flags', 'breakdown', 'recall_previous', 'read_cypher', 'present',     // AI-BRAIN B3a, B4, B5a; find_company retired (B3a); company_profile and breakdown (OWNER-1039)
    ]);
    expect(body.tools.filter((t) => 'cache_control' in t)).toHaveLength(1);
    for (const t of body.tools.slice(0, -1)) expect(Object.keys(t).sort()).toEqual(['description', 'input_schema', 'name']);
  });

  it('rebuilds every block from its known keys, and leaves the caller\'s messages and the contract untouched', async () => {
    const m: Message[] = [question(), { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name: 'group_of', input: { id: 'c:A1' } }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'data' }] }];
    const sneaky = JSON.parse(JSON.stringify(m)) as any;
    sneaky[0].content[0].cache_control = EPH;
    sneaky[2].content[0].is_error = true;
    const body = buildUpstream(sneaky, await cfg());
    expect(body.messages).toEqual(m);
    expect(CHAT.tools.some((t) => 'cache_control' in t)).toBe(false);
  });
});

async function up(steps: UpStep[], over: Parameters<typeof env>[0] = {}, timeoutMs = 20_000) {
  const f = fakeUpstream(steps);
  const sleeps: number[] = [];
  const r = await callAnthropic(buildUpstream([question()], await cfg()), env(over), f.fetch, { timeoutMs, sleep: async (ms) => { sleeps.push(ms); } });
  return { r, calls: f.calls, sleeps };
}

describe('callAnthropic: the request', () => {
  it('POSTs the body to the Messages API with only the key, the version and the content type', async () => {
    const { r, calls } = await up([{ status: 200, body: msg([{ type: 'text', text: 'Hi.' }]) }], { ANTHROPIC_API_KEY: ` ${CANARY_KEY}\n` });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(ANTHROPIC_URL);
    expect(ANTHROPIC_URL).toBe('https://api.anthropic.com/v1/messages');
    expect(calls[0]!.headers).toEqual({ 'x-api-key': CANARY_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' });
    expect(calls[0]!.body).toEqual(golden([question()]));
    expect(JSON.stringify(calls[0]!.body)).not.toContain(CANARY_KEY);
  });
});

describe('callAnthropic: a 200 is normalised', () => {
  it('keeps text and tool_use with their known keys only, drops blank text, maps usage', async () => {
    const body = msg([
      { type: 'text', text: 'Looking.', citations: [{ x: 1 }] }, { type: 'text', text: '  \n' },
      { type: 'tool_use', id: 'toolu_1', name: 'owners_of', input: { id: 'c:A1' }, caller: 'x' },
    ], 'tool_use', { ...USAGE, service_tier: 'standard' });
    const { r } = await up([{ status: 200, body }]);
    expect(r).toEqual({
      ok: true, stop_reason: 'tool_use',
      content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 'toolu_1', name: 'owners_of', input: { id: 'c:A1' } }],
      usage: { input_tokens: 1000, output_tokens: 50, cache_write_tokens: 2000, cache_read_tokens: 3000 },
    });
  });

  it('missing or null cache counts are 0', async () => {
    const { r } = await up([{ status: 200, body: msg([{ type: 'text', text: 'Hi.' }], 'end_turn', { input_tokens: 9, output_tokens: 3, cache_read_input_tokens: null }) }]);
    expect(r).toMatchObject({ ok: true, usage: { input_tokens: 9, output_tokens: 3, cache_write_tokens: 0, cache_read_tokens: 0 } });
  });

  it('a refused tool or malformed block keeps usage for the charge', async () => {
    for (const block of [
      { type: 'tool_use', id: 'toolu_1', name: 'bash', input: { cmd: 'ls' } },
      { type: 'tool_use', id: 'toolu_1', name: 'find_company', input: {} },   // B7: retired in B3a; read_cypher is listed now (B4)
      { type: 'tool_use', id: 'bad id', name: 'owners_of', input: { id: 'c:A1' } },
      { type: 'thinking', thinking: 'hmm' },
      { type: 'server_tool_use', id: 'x', name: 'web_search', input: {} },
    ]) {
      const { r } = await up([{ status: 200, body: msg([block], 'tool_use') }]);
      const code = block.type !== 'tool_use' || block.id === 'bad id' ? 'upstream_error' : 'unknown_tool';
      expect(r, JSON.stringify(block)).toEqual({ ok: false, code, status: 200, usage: expect.objectContaining({ input_tokens: 1000 }) });
    }
  });

  it.each(['c:A1', { k: 0.5 }])('replaces invalid arguments %j with a safe marker', async (input) => {
    const block = { type: 'tool_use', id: 'toolu_1', name: 'owners_of' };
    const { r } = await up([{ status: 200, body: msg([{ ...block, input }], 'tool_use') }]);
    expect(r).toMatchObject({
      ok: true, content: [{ ...block, input: { invalid: true } }],
      usage: expect.objectContaining({ input_tokens: 1000 }),
    });
  });

  it('garbage JSON, a non-object, or usage that cannot be read: upstream_error, maybe billed (charged at the worst case)', async () => {
    for (const step of [
      { status: 200, text: '{"content": [' }, { status: 200, text: '[]' }, { status: 200, body: msg([]) as unknown, text: undefined },
    ] as UpStep[]) {
      const s = step as { status: number; body?: Record<string, unknown>; text?: string };
      if (s.body) delete s.body.usage;
      const { r, calls } = await up([s as UpStep]);
      expect(r).toEqual({ ok: false, code: 'upstream_error', status: 200, maybeBilled: true });
      expect(calls).toHaveLength(1);
    }
    for (const usage of [{ input_tokens: -1, output_tokens: 1 }, { input_tokens: 1.5, output_tokens: 1 }, { input_tokens: 1 }, { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 'x' }]) {
      const { r } = await up([{ status: 200, body: msg([{ type: 'text', text: 'Hi.' }], 'end_turn', usage) }]);
      expect(r).toEqual({ ok: false, code: 'upstream_error', status: 200, maybeBilled: true });
    }
    const { r } = await up([{ status: 200, body: { ...msg([{ type: 'text', text: 'Hi.' }]), stop_reason: null } }]);
    expect(r).toMatchObject({ ok: false, code: 'upstream_error' });
  });
});

describe('callAnthropic: status mapping (design sec 4)', () => {
  it('401 and 403: upstream_auth, latch key_bad, no retry', async () => {
    for (const status of [401, 403]) {
      const { r, calls } = await up([upErr(status, 'invalid x-api-key')]);
      expect(r).toEqual({ ok: false, code: 'upstream_auth', status, latch: 'key_bad' });
      expect(calls).toHaveLength(1);
    }
  });

  it('429: rate_limited with Anthropic\'s retry-after, no retry; a missing or odd header gives 60, clamped to 1..3600', async () => {
    const cases: [Record<string, string> | undefined, number][] = [[{ 'retry-after': '7' }, 7], [undefined, 60], [{ 'retry-after': 'soon' }, 60],
      [{ 'retry-after': '0' }, 1], [{ 'retry-after': '99999' }, 3600], [{ 'retry-after': '2.5' }, 60]];
    for (const [headers, want] of cases) {
      const { r, calls } = await up([upErr(429, 'rate limited', headers)]);
      expect(r).toEqual({ ok: false, code: 'rate_limited', status: 429, retryAfter: want });
      expect(calls).toHaveLength(1);
    }
  });

  it('the credit 400 (or a 402): budget_exhausted, latch credit, no retry', async () => {
    for (const step of [upErr(400, 'Your credit balance is too low to access the Anthropic API.'), upErr(402, 'payment required')]) {
      const { r, calls } = await up([step]);
      expect(r).toEqual({ ok: false, code: 'budget_exhausted', status: (step as { status: number }).status, latch: 'credit' });
      expect(calls).toHaveLength(1);
    }
  });

  it('any other 4xx: upstream_error, no retry, nothing billed', async () => {
    for (const status of [400, 404, 413, 422]) {
      const { r, calls } = await up([upErr(status, 'invalid request')]);
      expect(r).toEqual({ ok: false, code: 'upstream_error', status });
      expect(calls).toHaveLength(1);
    }
  });

  it('5xx and 529: one retry after 800 ms, then upstream_error, nothing billed; a retry that ends in a network error may have been billed', async () => {
    for (const steps of [[upErr(529, 'overloaded'), upErr(529, 'overloaded')], [upErr(500, 'x'), upErr(503, 'x')]] as UpStep[][]) {
      const { r, calls, sleeps } = await up(steps);
      expect(r).toMatchObject({ ok: false, code: 'upstream_error' });
      expect(r).not.toHaveProperty('maybeBilled');
      expect(calls).toHaveLength(2);
      expect(sleeps).toEqual([800]);
    }
    const { r, calls, sleeps } = await up([upErr(529, 'x'), 'network']);
    expect(r).toEqual({ ok: false, code: 'upstream_error', status: null, maybeBilled: true });
    expect([calls.length, sleeps]).toEqual([2, [800]]);
  });

  it('a network error is never sent again (S2b N8): upstream_error, maybe billed (the lost attempt may have reached Anthropic), one call', async () => {
    for (const steps of [['network', 'network'], ['network', { status: 200, body: msg([{ type: 'text', text: 'Hi.' }]) }]] as UpStep[][]) {
      const { r, calls, sleeps } = await up(steps);
      expect(r).toEqual({ ok: false, code: 'upstream_error', status: null, maybeBilled: true });
      expect(calls).toHaveLength(1);
      expect(sleeps).toEqual([]);
    }
  });

  it('a retry that succeeds is the answer', async () => {
    const { r, calls } = await up([upErr(529, 'overloaded'), { status: 200, body: msg([{ type: 'text', text: 'Hi.' }]) }]);
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('the turn deadline (S2b): an attempt is cut at the time left, none starts after it, and the one retry runs only with 5 s left after its 800 ms wait', async () => {
    const run = async (steps: UpStep[], left: number) => {
      let now = NOW;
      const f = fakeUpstream(steps);
      const sleeps: number[] = [];
      const r = await callAnthropic(buildUpstream([question()], await cfg()), env(), f.fetch,
        { timeoutMs: 20_000, deadlineMs: now + left, now: () => now, sleep: async (ms) => { sleeps.push(ms); now += ms; } });
      return { r, calls: f.calls.length, sleeps };
    };
    const hi: UpStep = { status: 200, body: msg([{ type: 'text', text: 'Hi.' }]) };
    expect(await run([hi], 0)).toEqual({ r: { ok: false, code: 'upstream_timeout', status: null, maybeBilled: true }, calls: 0, sleeps: [] });
    const t0 = Date.now();
    expect(await run(['hang'], 50)).toEqual({ r: { ok: false, code: 'upstream_timeout', status: null, maybeBilled: true }, calls: 1, sleeps: [] });
    expect(Date.now() - t0).toBeLessThan(2_500);                    // cut at the 50 ms left, not at the 20 s attempt timeout
    expect(await run([upErr(529, 'x'), hi], 5_799)).toEqual({ r: { ok: false, code: 'upstream_error', status: 529 }, calls: 1, sleeps: [] });
    expect(await run([upErr(529, 'x'), hi], 5_800)).toMatchObject({ r: { ok: true }, calls: 2, sleeps: [800] });
  }, 3_000);

  it('a hang: upstream_timeout after the timeout, no retry, maybe billed', async () => {
    const t0 = Date.now();
    const { r, calls, sleeps } = await up(['hang'], {}, 60);
    expect(r).toEqual({ ok: false, code: 'upstream_timeout', status: null, maybeBilled: true });
    expect(calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it('a body that never ends is cut by the same timeout', async () => {
    const f = (async () => new Response(new ReadableStream({ start() { /* never enqueues, never closes */ } }), { status: 200 })) as typeof fetch;
    const r = await callAnthropic(buildUpstream([question()], await cfg()), env(), f, { timeoutMs: 60, sleep: async () => {} });
    expect(r).toEqual({ ok: false, code: 'upstream_timeout', status: null, maybeBilled: true });
  });
});
