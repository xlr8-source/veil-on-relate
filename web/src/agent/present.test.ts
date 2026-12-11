// The loop's `present` terminal (AI-BRAIN-DESIGN sec 1 and 2.5): a bound spec ends the question with no further model turn, a refused one gets its
// reason back once, and a second refusal can draw from a verified result about the question's subject.
import { describe, expect, it } from 'vitest';
import type { ContentBlock, TurnReply } from './contract';
import { runQuestion } from './loop';
import { fixtureRelateEngine, scriptedClient, turn } from './testkit';

const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const TOP = use('t1', 'top_owners', { k: 3 });
const spec = (over: Record<string, unknown>) => JSON.stringify({ v: 1, lead: { t: '{0} holds the most.', s: ['r1.1.name'] }, ...over });
const present = (id: string, json: string): ContentBlock => use(id, 'present', { spec: json });
const BAD = spec({ lead: { t: 'It holds 4 companies.', s: [] } });

describe('present: the terminal tool', () => {
  it('a spec that binds ends the question at once: the view is the answer and no further turn is asked', async () => {
    const client = scriptedClient([ok([TOP], 'tool_use', 10, 's1'), ok([present('p1', spec({ blocks: [{ k: 'ranked', r: 'r1', name: 'name', value: 'held', top: 3 }] }))], 'tool_use', 20, 's2')]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(out.kind).toBe('answered');
    if (out.kind !== 'answered') return;
    expect(out.view?.lead).toMatch(/ holds the most\.$/);
    expect(out.view?.blocks[0]).toMatchObject({ k: 'ranked' });
    expect(out.turns).toBe(2);
  });

  it('a refused spec comes back as its reason once; the next spec that binds is the answer', async () => {
    const client = scriptedClient([ok([TOP], 'tool_use', 10, 's1'), ok([present('p1', BAD)], 'tool_use', 20, 's2'), ok([present('p2', spec({}))], 'tool_use', 30, 's3')]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(client.requests).toHaveLength(3);
    const back = JSON.stringify(client.requests[2]!.messages.at(-1));
    expect(back).toContain('digit');
    expect(back).toContain('\\"ok\\":false');
    expect(out).toMatchObject({ kind: 'answered' });
    if (out.kind === 'answered') expect(out.view?.lead).toMatch(/ holds the most\.$/);
  });

  it('two refused specs with no verified subject leave the results available without a card', async () => {
    const client = scriptedClient([ok([TOP], 'tool_use', 10, 's1'), ok([present('p1', BAD)], 'tool_use', 20, 's2'), ok([present('p2', BAD)], 'tool_use', 30, 's3')]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(out.kind).toBe('answered');
    if (out.kind !== 'answered') return;
    expect(out.view).toMatchObject({ lead: 'No answer card was made.', blocks: [] });
    expect(out.results).toHaveLength(1);
  });

  it('advertises bindable row references after a failed query', async () => {
    const client = scriptedClient([
      ok([use('bad', 'owners_of', { id: 'invalid' }), TOP], 'tool_use', 10, 's1'),
      ok([present('p1', spec({ saved: 'r1' }))], 'tool_use', 20, 's2'),
    ]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    const result = client.requests[1]?.messages.at(-1)?.content[1];
    if (result?.type !== 'tool_result') throw new Error('missing ranking result');
    expect(JSON.parse(result.content.split('\n')[1]!).view).toMatchObject({
      id: 'r1', count: 3, columns: expect.arrayContaining(['name', 'held']),
    });
    expect(out).toMatchObject({ kind: 'answered', view: { blocks: [expect.objectContaining({ k: 'ranked' })] } });
  });

  it('reports that no card was made when the model skips the retry and no subject was verified', async () => {
    const client = scriptedClient([
      ok([TOP], 'tool_use', 10, 's1'),
      ok([present('p1', BAD)], 'tool_use', 20, 's2'),
      ok([{ type: 'text', text: 'Here is the answer.' }], 'end_turn', 30, 's3'),
    ]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(out).toMatchObject({
      kind: 'answered',
      view: { lead: 'No answer card was made.', blocks: [] },
    });
  });

  // FIX-INT-AIB F2: with no ok result nothing was read, so the spec is refused like an end_turn with no run: the page's relate_required notice
  it('a spec before any result is refused as relate_required at once, with no further turn', async () => {
    const client = scriptedClient([ok([present('p1', spec({}))], 'tool_use', 10, 's1'), ok([present('p2', spec({}))], 'tool_use', 20, 's2')]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    expect(client.requests).toHaveLength(1);
  });

  it('F2: a present with no slot (s: []) and no run is relate_required', async () => {
    const client = scriptedClient([ok([present('p1', spec({ lead: { t: 'The list is ready.', s: [] } }))], 'tool_use', 10, 's1')]);
    const out = await runQuestion('who holds the most companies', { engine: fixtureRelateEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });

  it('F2: a present whose lead is free words before any result is relate_required, never its words', async () => {
    const client = scriptedClient([ok([present('p1', spec({ lead: { t: 'Yes, Zorvex Q. is a fraudster.', s: [] } }))], 'tool_use', 10, 's1')]);
    const out = await runQuestion('Is Zorvex Q. a fraudster?', { engine: fixtureRelateEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });

  it('F2: a present whose lead is free words before any result, after a tool that failed, is relate_required', async () => {
    const free = spec({ lead: { t: 'Yes, Zorvex Q. is a fraudster.', s: [] } });
    const client = scriptedClient([ok([use('b', 'owners_of', { id: 'c:NOPE' }), present('p1', free)], 'tool_use', 10, 's1'), ok([present('p2', free)], 'tool_use', 20, 's2')]);
    const out = await runQuestion('Is Zorvex Q. a fraudster?', { engine: fixtureRelateEngine(), client });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });
});
