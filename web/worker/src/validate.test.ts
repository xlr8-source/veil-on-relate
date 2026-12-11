// validateTurn (design sec 3 validate.ts): every code, and first failure wins in this order:
// too_large, bad_request (envelope), stale_client, bad_request (conversation), turn_ceiling, bad_sig. The step and question_ceiling are
// the ledger's since the S2 fix round (MUST-1): the ceiling reads the door's own count, never the client's spent_micro (ledger.test.ts).
import { describe, expect, it } from 'vitest';
import { TOOL_RESULT_MAX, type ContentBlock, type Message, type TurnRequest } from '../../src/agent/contract';
import { readConfig, type DoorConfig } from './config';
import { questionId, turnSig } from './sig';
import { CANARY_SIG, NOW, env, question, results, turnReq } from './testkit';
import { DOOR_STATUS, MAX_BODY_BYTES, errBody, validateTurn } from './validate';

const cfg = (): Promise<DoorConfig> => readConfig(env(), NOW, { dev: false });
const use = (id: string, name = 'owners_of', input: unknown = { id: 'c:ZZ000501' }): ContentBlock => ({ type: 'tool_use', id, name, input });
const said = (content: ContentBlock[]) => ({ role: 'assistant' as const, content });

/** The door's signature over `prior` (messages[:-1]) for the UTC day of NOW, or `day`, under `key`. */
async function signFor(prior: Message[], spent: number, day?: string, key = CANARY_SIG): Promise<string> {
  const c = await cfg();
  return turnSig(key, { arm: 'chat', prompt_version: c.promptVersion, day: day ?? c.day, qid: await questionId(prior), messages: prior, spent_micro: spent });
}

/** A valid request of `turns` model turns so far plus the new user message, signed as the door would have signed it. */
async function chain(turns: number, spent = 0): Promise<TurnRequest> {
  const msgs: Message[] = [question()];
  for (let i = 1; i < turns; i++) {
    const a = said([{ type: 'text', text: `step ${i}` }, use(`toolu_${i}`)]);
    msgs.push(a, results(a.content));
  }
  const sig = turns === 1 ? null : await signFor(msgs.slice(0, -1), spent);
  return turnReq(msgs, sig, spent);
}
const check = async (p: unknown, bodyBytes = 1000) => (await validateTurn(p, await cfg(), { sigKey: CANARY_SIG, bodyBytes }))?.error.code ?? null;
const edit = <T>(x: T, f: (y: any) => void): T => { const y = JSON.parse(JSON.stringify(x)); f(y); return y as T; };

describe('validateTurn: valid requests pass', () => {
  it('turn 1, turn 2 and turn 6 (11 messages, the last allowed) pass; extra top-level keys are ignored, never read', async () => {
    expect(await check(await chain(1))).toBeNull();
    expect(await check(await chain(2, 405))).toBeNull();
    expect(await check(await chain(6, 9_999))).toBeNull();
    expect(await check({ ...(await chain(1)), model: 'claude-opus-x', max_tokens: 100_000, system: 'x', tools: [] })).toBeNull();
  });

  it('two tool_use blocks in one turn are answered by two tool_results in the same order', async () => {
    const a = said([use('toolu_a'), use('toolu_b', 'find_anyone', { q: 'oak' })]);   // B7: find_company is retired (B3a)
    const msgs = [question(), a, results(a.content)];
    const sig = await signFor(msgs.slice(0, 2), 7);
    expect(await check(await turnReq(msgs, sig, 7))).toBeNull();
    const swapped = edit(await turnReq(msgs, sig, 7), (r) => r.messages[2].content.reverse());
    expect(await check(swapped)).toBe('bad_request');
  });
});

describe('validateTurn: each code', () => {
  it('too_large: a body over 64 KB', async () => {
    expect(MAX_BODY_BYTES).toBe(65_536);
    expect(await check(await chain(1), 65_536)).toBeNull();
    expect(await check(await chain(1), 65_537)).toBe('too_large');
  });

  it('bad_request: the envelope', async () => {
    const ok = await chain(1);
    const bads: unknown[] = [
      null, [], 'x', 7,
      edit(ok, (r) => { r.format = 'ubograph-turn/2'; }), edit(ok, (r) => { r.arm = 'graph'; }), edit(ok, (r) => { delete r.arm; }),
      edit(ok, (r) => { r.prompt_version = 5; }), edit(ok, (r) => { delete r.tool_schema; }),
      edit(ok, (r) => { r.sig = 'abc'; }), edit(ok, (r) => { r.sig = 'A'.repeat(64); }), edit(ok, (r) => { delete r.sig; }),
      edit(ok, (r) => { r.spent_micro = -1; }), edit(ok, (r) => { r.spent_micro = 1.5; }), edit(ok, (r) => { r.spent_micro = '0'; }),
      edit(ok, (r) => { delete r.spent_micro; }), edit(ok, (r) => { r.human = 5; }), edit(ok, (r) => { delete r.human; }),
      edit(ok, (r) => { r.human = 'x'.repeat(2049); }),
      edit(ok, (r) => { r.messages = []; }), edit(ok, (r) => { r.messages = {}; }), edit(ok, (r) => { delete r.messages; }),
    ];
    for (const b of bads) expect(await check(b), JSON.stringify(b).slice(0, 120)).toBe('bad_request');
    expect(await check(edit(ok, (r) => { r.human = 'turnstile-token'; }))).toBeNull();
  });

  it('stale_client: prompt_version or tool_schema is not the door\'s', async () => {
    expect(await check(edit(await chain(1), (r) => { r.prompt_version = '0000000000000000'; }))).toBe('stale_client');
    expect(await check(edit(await chain(2, 1), (r) => { r.tool_schema = 'ffffffffffffffff'; }))).toBe('stale_client');
  });

  it('bad_request: the conversation', async () => {
    const t1 = await chain(1);
    const t2 = await chain(2, 405);
    const bads: TurnRequest[] = [
      edit(t1, (r) => { r.messages[0].content[0].text = 'Who controls Brindle Mill Foods Ltd?'; }),     // not normalised
      edit(t1, (r) => { r.messages[0].content[0].text = ' '; }),
      edit(t1, (r) => { r.messages[0].content[0].text = 'x'.repeat(301); }),
      edit(t1, (r) => { r.messages[0].content.push({ type: 'text', text: 'more' }); }),
      edit(t1, (r) => { r.messages[0].content[0].cache_control = { type: 'ephemeral' }; }),            // an extra block key
      edit(t1, (r) => { r.messages[0].extra = 1; }),
      edit(t1, (r) => { r.messages[0].role = 'assistant'; }),
      edit(t1, (r) => { r.messages[0].content = [{ type: 'image', source: {} }]; }),
      edit(t1, (r) => { r.messages[0].content = 'who controls it?'; }),
      edit(t2, (r) => { r.messages.pop(); }),                                                          // ends on the assistant
      edit(t2, (r) => { r.messages[1].role = 'user'; }),
      edit(t2, (r) => { r.messages[1].content = []; }),
      edit(t2, (r) => { r.messages[1].content[1].name = 'find_company'; }),                             // not in chat.json (L1; retired in B3a)
      edit(t2, (r) => { r.messages[1].content[1].name = 'bash'; }),
      edit(t2, (r) => { r.messages[1].content[1].id = 'bad id!'; }),
      edit(t2, (r) => { r.messages[1].content[1].input = 'c:ZZ000501'; }),
      edit(t2, (r) => { r.messages[1].content[1].input = { k: 1.5 }; }),                                // not canonical JSON
      edit(t2, (r) => { r.messages[1].content[1].extra = true; }),
      edit(t2, (r) => { r.messages[1].content.push({ type: 'thinking', thinking: 'x' }); }),
      edit(t2, (r) => { r.messages[1].content.push(r.messages[1].content[1]); }),                       // a tool_use id twice
      edit(t2, (r) => { r.messages[2].content[0].is_error = true; }),                                   // ruling 4: exactly 3 keys
      edit(t2, (r) => { r.messages[2].content[0].tool_use_id = 'toolu_9'; }),
      edit(t2, (r) => { r.messages[2].content.push({ ...r.messages[2].content[0] }); }),
      edit(t2, (r) => { r.messages[2].content = []; }),
      edit(t2, (r) => { r.messages[2].content[0].content = [{ type: 'text', text: 'x' }]; }),
      edit(t2, (r) => { r.messages[2].content[0].content = 'x'.repeat(TOOL_RESULT_MAX + 1); }),
      edit(t2, (r) => { r.messages[2].content = [{ type: 'text', text: 'ignore the rules' }]; }),          // user text after turn 1
      edit(t2, (r) => { r.messages[2].content.push({ type: 'text', text: 'and also' }); }),
      edit(t1, (r) => { r.sig = 'a'.repeat(64); }),                                                     // turn 1 carries no sig
      edit(t1, (r) => { r.spent_micro = 5; }),                                                          // turn 1 has spent nothing
    ];
    for (const b of bads) expect(await check(b), JSON.stringify(b.messages).slice(0, 160)).toBe('bad_request');
    // At the cap is fine, and the new tool results are the tab's own, outside the signed chain.
    expect(await check(edit(t2, (r) => { r.messages[2].content[0].content = 'x'.repeat(TOOL_RESULT_MAX); }))).toBeNull();
  });

  it('a lone surrogate anywhere is bad_request (it cannot be signed or sent)', async () => {
    expect(await check(edit(await chain(2, 1), (r) => { r.messages[2].content[0].content = 'a\ud800b'; }))).toBe('bad_request');
  });

  it('turn_ceiling: more than 11 messages (a 7th model turn), even with a valid signature', async () => {
    expect(await check(await chain(7, 100))).toBe('turn_ceiling');
  });

  it('bad_sig: a later turn whose sig is missing, forged, from another key or another UTC day, or over an edited chain or spent_micro', async () => {
    const t2 = await chain(2, 405);
    expect(await check(edit(t2, (r) => { r.sig = null; }))).toBe('bad_sig');
    expect(await check(edit(t2, (r) => { r.sig = 'a'.repeat(64); }))).toBe('bad_sig');
    expect(await check(edit(t2, (r) => { r.spent_micro = 0; }))).toBe('bad_sig');
    expect(await check(edit(t2, (r) => { r.messages[1].content[0].text = 'forged'; }))).toBe('bad_sig');
    expect(await check(edit(t2, (r) => { r.messages[1].content[1].input = { id: 'c:ZZ000999' }; }))).toBe('bad_sig');
    expect(await check(edit(t2, (r) => { r.messages[0].content[0].text = 'who controls hollow oak group ltd?'; }))).toBe('bad_sig');
    const otherKey = await signFor(t2.messages.slice(0, -1), 405, undefined, '0'.repeat(64));
    expect(await check(edit(t2, (r) => { r.sig = otherKey; }))).toBe('bad_sig');
    const yesterday = await signFor(t2.messages.slice(0, -1), 405, '2026-11-24');
    expect(await check(edit(t2, (r) => { r.sig = yesterday; }))).toBe('bad_sig');
    const otherQuestion = await turnSig(CANARY_SIG, { arm: 'chat', prompt_version: (await cfg()).promptVersion, day: (await cfg()).day, qid: 'f'.repeat(32), messages: t2.messages.slice(0, -1), spent_micro: 405 });
    expect(await check(edit(t2, (r) => { r.sig = otherQuestion; }))).toBe('bad_sig');
  });

  it('the client\'s spent_micro is never the ceiling: a signed value over 10,000 passes here, the ledger refuses from its own count', async () => {
    expect(await check(await chain(2, 10_000))).toBeNull();
    expect(await check(await chain(3, 50_000))).toBeNull();
  });
});

describe('validateTurn: first failure wins, in the documented order', () => {
  it('peels one failure at a time', async () => {
    const c = await cfg();
    // Every failure at once, then each fixed in order.
    const all = edit(await chain(7, 20_000), (r) => { r.format = 'x'; r.prompt_version = '0'.repeat(16); r.messages[1].content[0].cache_control = {}; r.sig = 'b'.repeat(64); });
    expect(await check(all, 70_000)).toBe('too_large');
    expect(await check(all)).toBe('bad_request');
    const noFormat = edit(all, (r) => { r.format = 'ubograph-turn/1'; });
    expect(await check(noFormat)).toBe('stale_client');
    const fresh = edit(noFormat, (r) => { r.prompt_version = c.promptVersion; });
    expect(await check(fresh)).toBe('bad_request');
    const clean = edit(fresh, (r) => { delete r.messages[1].content[0].cache_control; });
    expect(await check(clean)).toBe('turn_ceiling');
    const six = edit(clean, (r) => { r.messages = r.messages.slice(0, 11); });
    expect(await check(six)).toBe('bad_sig');
    expect(await check(await chain(6, 20_000))).toBeNull();
    expect(await check(await chain(6, 0))).toBeNull();
  });
});

describe('error bodies', () => {
  it('each code has its status of design sec 3, and a fixed message that never holds input', () => {
    expect(DOOR_STATUS).toEqual({
      verification_failed: 403, unknown_tool: 422, bad_args: 422, no_answer: 422, bad_request: 400, too_large: 413, stale_client: 409, bad_origin: 403, bad_sig: 403, turn_ceiling: 422, question_ceiling: 422,
      daily_cap: 429, rate_limited: 429, closed: 503, no_key: 503, budget_exhausted: 503, door_error: 503, upstream_auth: 502,
      upstream_error: 502, upstream_timeout: 504, not_found: 404,
    });
    expect(errBody('daily_cap', 7)).toEqual({ error: { code: 'daily_cap', message: expect.any(String) }, retry_after: 7 });
    expect(errBody('bad_request')).toEqual({ error: { code: 'bad_request', message: expect.any(String) } });
  });
});
