// runQuestion turn rules (design sec 3 loop.ts) over a scripted turn client: no network, no spend.
import { describe, expect, it } from 'vitest';
import { createPageEngine, noticePayload } from '../relate/pageEngine';
import { ARM, TURN_FORMAT, hashes, type ContentBlock, type TurnReply } from './contract';
import { runQuestion } from './loop';
import { renderForModel } from './render';
import { GREETING } from './strings';
import { runTool } from './tools';
import { FIXTURE, fixtureRelateEngine, scriptedClient, spyEngine, turn } from './testkit';

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });

describe('runQuestion: answers', () => {
  it('refuses a text-only data answer; the request is the wire format with the normalised question', async () => {
    const client = scriptedClient([ok([text('Hollow Oak Group Ltd owns it.')], 'end_turn', 120, 'a1')]);
    const out = await runQuestion('  Who OWNS   Brindle Mill Foods Ltd? ', { engine: spyEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    const h = await hashes();
    expect(client.requests).toEqual([{
      format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'who owns brindle mill foods ltd?' }] }],
      sig: null, spent_micro: 0, human: null,
    }]);
  });

  it.each(['Hi!', '  GOOD   MORNING  '])('answers the standalone greeting %s with fixed text and no tools', async (q) => {
    const client = scriptedClient([ok([text('Hollow Oak Group Ltd owns it.')], 'end_turn', 120, 'a1')]);
    expect(await runQuestion(q, { engine: spyEngine(), client })).toEqual({
      kind: 'answered', text: GREETING, results: [], tools: [], spent_micro: 120, turns: 1,
    });
  });

  it.each(['Hi, who owns it?', 'Company count', 'Tell me a joke'])('uses a fixed refusal for an unverified reply to %s', async (q) => {
    const client = scriptedClient([ok([text('I found three companies.')], 'end_turn', 120, 'a1')]);
    expect(await runQuestion(q, { engine: fixtureRelateEngine(), client })).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });

  it('tool then answer: the tool runs on the engine, its rendered result goes back, sig and spent_micro chain on', async () => {
    const engine = fixtureRelateEngine();
    const t1: ContentBlock[] = [text('Looking it up.'), use('tu_1', 'owners_of', { id: 'c:ZZ000501' })];
    const client = scriptedClient([ok(t1, 'tool_use', 300, 's1'), ok([text('Hollow Oak Group Ltd holds 75 percent or more.')], 'end_turn', 650, 's2')]);
    const out = await runQuestion('Who controls Brindle Mill Foods Ltd?', { engine, client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(out.text).toBe('Hollow Oak Group Ltd holds 75 percent or more.');
    expect(out.turns).toBe(2);
    expect(out.spent_micro).toBe(650);
    expect(out.tools.map((t) => [t.name, t.ok])).toEqual([['owners_of', true]]);
    expect(out.results.map((r) => r.template)).toEqual(['owners']);
    const expected = renderForModel(await runTool(engine, 'owners_of', { id: 'c:ZZ000501' }));
    const second = client.requests[1]!;
    expect(second.sig).toBe('s1');
    expect(second.spent_micro).toBe(300);
    expect(second.messages.slice(0, 2)).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'who controls brindle mill foods ltd?' }] },
      { role: 'assistant', content: t1 },
    ]);
    const result = second.messages[2]?.content[0];
    if (result?.type !== 'tool_result') throw new Error('missing ownership result');
    expect(result.tool_use_id).toBe('tu_1');
    expect(JSON.parse(result.content.split('\n')[1]!)).toEqual({
      ...JSON.parse(expected.split('\n')[1]!),
      view: { id: 'r1', count: 3, columns: ['who', 'stake', 'test', 'layers', 'path'] },
    });
  });

  it('two tools in one turn run in block order, and their results go back in that order', async () => {
    const calls: string[] = [];
    const fixture = fixtureRelateEngine();
    const engine = {
      ...fixture,
      run: (id: string, args: Parameters<typeof fixture.run>[1]) => {
        calls.push(id);
        return fixture.run(id, args);
      },
    };
    const t1 = [use('a', 'owners_of', { id: 'c:ZZ000501' }), use('b', 'outside_uk', { id: 'c:ZZ000502' })];
    const client = scriptedClient([ok(t1, 'tool_use', 10, 's1'), ok([text('Done.')], 'end_turn', 20, 's2')]);
    const out = await runQuestion('who controls brindle', { engine, client });
    expect(out.kind).toBe('answered');
    expect(calls).toEqual(['owners', 'outside']);
    const results = client.requests[1]!.messages[2]!.content as { type: string; tool_use_id: string; content: string }[];
    expect(results.map((r) => [r.type, r.tool_use_id])).toEqual([['tool_result', 'a'], ['tool_result', 'b']]);
    expect(results[1]!.content.startsWith('<untrusted_data tool="outside_uk">')).toBe(true);
  });

  it('a bad tool call from the model goes back as an error result and the loop goes on', async () => {
    const client = scriptedClient([ok([use('x', 'run_cypher', { q: 'MATCH (n) RETURN n' })], 'tool_use', 10, 's1'), ok([text('I cannot.')], 'end_turn', 20, 's2')]);
    const out = await runQuestion('run this', { engine: spyEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    const r = (client.requests[1]!.messages[2]!.content as { content: string }[])[0]!.content;
    expect(JSON.parse(r.split('\n')[1]!)).toMatchObject({ ok: false, error: { code: 'refused' } });
  });

  it('does not count a successful page fallback as a Relate query', async () => {
    const engine = { ...createPageEngine(FIXTURE), ranBy: 'relate_tab' as const };
    const client = scriptedClient([ok([use('x', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'), ok([text('The page found rows.')], 'end_turn', 20, 's2')]);
    expect(await runQuestion('who owns it?', { engine, client })).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    expect(client.requests).toHaveLength(2);
  });

  it('counts a name search that completed in Relate even when it found no rows', async () => {
    const none = { template: 'find_anyone', args: {}, ui: noticePayload('find_anyone', 'info', 'no_rows', 'x'), ranBy: 'relate_tab' as const, ms: 1, total: 0, scope: 'S' };
    const engine = { ...fixtureRelateEngine(), async whole() { return none; } };
    const client = scriptedClient([ok([use('x', 'find_anyone', { q: 'zzz' })], 'tool_use', 10, 's1'), ok([text('No companies matched.')], 'end_turn', 20, 's2')]);
    expect(await runQuestion('find zzz', { engine, client })).toMatchObject({
      kind: 'answered', text: 'No companies matched.', tools: [{ name: 'find_anyone', ranRelate: true }], results: [none],
    });
  });

  it('every tool_result content stays within 8,192 characters', async () => {
    const client = scriptedClient([ok([use('x', 'find_anyone', { q: 'ltd', k: 10 })], 'tool_use', 10, 's1'), ok([text('ok')], 'end_turn', 20, 's2')]);
    await runQuestion('companies', { engine: createPageEngine(FIXTURE), client });
    for (const m of client.requests[1]!.messages.slice(1)) {
      if (m.role !== 'user') continue;
      for (const b of m.content as { content: string }[]) expect(b.content.length).toBeLessThanOrEqual(8192);
    }
  });
});

describe('runQuestion: turn rules that end without an answer', () => {
  it('end_turn with no text is no_answer (soft)', async () => {
    for (const content of [[], [text('')], [text('  \n ')]]) {
      const out = await runQuestion('q', { engine: spyEngine(), client: scriptedClient([ok(content, 'end_turn', 5, 's')]) });
      expect(out).toEqual({ kind: 'failed', code: 'no_answer', hard: false });
    }
  });

  it('max_tokens is never an answer: an unfinished tool_use, or cut text, is no_answer', async () => {
    const engine = spyEngine();
    for (const content of [[text('Let me'), use('x', 'owners_of', {})], [text('Hollow Oak Group Ltd owns')]]) {
      const out = await runQuestion('q', { engine, client: scriptedClient([ok(content, 'max_tokens', 5, 's')]) });
      expect(out).toEqual({ kind: 'failed', code: 'no_answer', hard: false });
    }
    expect(engine.calls).toEqual([]);
  });

  it('a refusal or an unknown stop reason is no_answer', async () => {
    for (const stop of ['refusal', 'stop_sequence', 'pause_turn', 'weird']) {
      const out = await runQuestion('q', { engine: spyEngine(), client: scriptedClient([ok([text('x')], stop, 5, 's')]) });
      expect(out, stop).toEqual({ kind: 'failed', code: 'no_answer', hard: false });
    }
  });

  it('tool_use as the stop reason with no tool_use block is no_answer', async () => {
    const out = await runQuestion('q', { engine: spyEngine(), client: scriptedClient([ok([text('x')], 'tool_use', 5, 's')]) });
    expect(out).toEqual({ kind: 'failed', code: 'no_answer', hard: false });
  });

  it('six model turns without an answer is turn_limit (soft); a seventh request is never sent', async () => {
    const client = scriptedClient([(_req, i) => ok([use(`t${i}`, 'find_anyone', { q: 'x' })], 'tool_use', 100 * (i + 1), `s${i}`)]);
    const out = await runQuestion('q', { engine: spyEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'turn_limit', hard: false });
    expect(client.requests.length).toBe(6);
    expect(client.requests[5]!.messages.length).toBe(11);
  });

  it('maxTurns can lower the limit but never raise it above the allowance', async () => {
    const mk = () => scriptedClient([(_req, i) => ok([use(`t${i}`, 'find_anyone', { q: 'x' })], 'tool_use', 1, `s${i}`)]);
    const low = mk();
    expect(await runQuestion('q', { engine: spyEngine(), client: low, maxTurns: 2 })).toMatchObject({ code: 'turn_limit' });
    expect(low.requests.length).toBe(2);
    const high = mk();
    await runQuestion('q', { engine: spyEngine(), client: high, maxTurns: 50 });
    expect(high.requests.length).toBe(6);
  });
});

describe('runQuestion: errors are outcomes, never throws', () => {
  it('a client error ends the question with its code, hard or soft, and retry_after when given', async () => {
    expect(await runQuestion('q', { engine: spyEngine(), client: scriptedClient([{ ok: false, code: 'daily_cap', retryAfter: 3600 }]) }))
      .toEqual({ kind: 'failed', code: 'daily_cap', hard: true, retryAfter: 3600 });
    expect(await runQuestion('q', { engine: spyEngine(), client: scriptedClient([{ ok: false, code: 'rate_limited', retryAfter: 7 }]) }))
      .toEqual({ kind: 'failed', code: 'rate_limited', hard: false, retryAfter: 7 });
    expect(await runQuestion('q', { engine: spyEngine(), client: scriptedClient([{ ok: false, code: 'upstream_error' }]) }))
      .toEqual({ kind: 'failed', code: 'upstream_error', hard: false });
  });

  it('an error after a tool turn still ends the question with no answer', async () => {
    const client = scriptedClient([ok([use('x', 'find_anyone', { q: 'x' })], 'tool_use', 10, 's1'), { ok: false, code: 'question_ceiling' }]);
    expect(await runQuestion('q', { engine: spyEngine(), client })).toEqual({ kind: 'failed', code: 'question_ceiling', hard: false });
  });

  it('a question that does not normalise is bad_question and nothing is sent', async () => {
    const client = scriptedClient([ok([text('x')], 'end_turn', 1, 's')]);
    expect(await runQuestion('   ', { engine: spyEngine(), client })).toEqual({ kind: 'failed', code: 'bad_question', hard: false });
    expect(await runQuestion('a'.repeat(301), { engine: spyEngine(), client })).toEqual({ kind: 'failed', code: 'bad_question', hard: false });
    expect(client.requests).toEqual([]);
  });

  it('a client that throws is unreachable (hard)', async () => {
    const client = { async turn(): Promise<TurnReply> { throw new Error('socket'); } };
    expect(await runQuestion('q', { engine: spyEngine(), client })).toEqual({ kind: 'failed', code: 'unreachable', hard: true });
  });

  it('a malformed turn body is bad_response (soft: the door answered, so the AI stays offered; REVIEW-1205-G O1)', async () => {
    const bads: unknown[] = [
      { ok: true, turn: { content: 'x', stop_reason: 'end_turn', spent_micro: 1, sig: 's' } },
      { ok: true, turn: { content: [{ type: 'image' }], stop_reason: 'end_turn', spent_micro: 1, sig: 's' } },
      { ok: true, turn: { content: [{ type: 'text', text: 5 }], stop_reason: 'end_turn', spent_micro: 1, sig: 's' } },
      { ok: true, turn: { content: [{ type: 'tool_use', id: 5, name: 'x', input: {} }], stop_reason: 'tool_use', spent_micro: 1, sig: 's' } },
      { ok: true, turn: { content: [text('x')], stop_reason: 'end_turn', spent_micro: 1.5, sig: 's' } },
      { ok: true, turn: { content: [text('x')], stop_reason: 'end_turn', spent_micro: 1, sig: null } },
      { ok: true, turn: null },
      null,
    ];
    for (const b of bads) {
      const out = await runQuestion('q', { engine: spyEngine(), client: scriptedClient([b as TurnReply]) });
      expect(out, JSON.stringify(b)).toEqual({ kind: 'failed', code: 'bad_response', hard: false });
    }
  });

  it('an aborted signal stops before the next request (soft)', async () => {
    const ac = new AbortController();
    ac.abort();
    const client = scriptedClient([ok([text('x')], 'end_turn', 1, 's')]);
    expect(await runQuestion('q', { engine: spyEngine(), client, signal: ac.signal })).toEqual({ kind: 'failed', code: 'aborted', hard: false });
    expect(client.requests).toEqual([]);
    const ac2 = new AbortController();
    const c2 = scriptedClient([() => { ac2.abort(); return ok([use('x', 'find_anyone', { q: 'x' })], 'tool_use', 1, 's'); }]);
    expect(await runQuestion('q', { engine: spyEngine(), client: c2, signal: ac2.signal })).toMatchObject({ code: 'aborted' });
    expect(c2.requests.length).toBe(1);
  });
});
