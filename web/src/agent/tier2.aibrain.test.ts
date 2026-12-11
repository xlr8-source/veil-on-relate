// AI-BRAIN-PREP (tier 2, D-31): the model's `read_cypher` and `present` tools and how the loop treats a refused query.
// NOT FOR MERGE UNTIL IMPLEMENTED: red today because chat.json has no read_cypher (runTool answers "no tool by that name").
// Pins D-31 "fall back to tier 2, never refuse ... otherwise say what was not read", AI-BRAIN-DESIGN sec 1 (tool table: read_cypher query 1..2000,
// present spec 1..3000, flat schemas), sec 3.1 wall 5 (3 read_cypher calls per question, 2 refusals then tier 2 off for that question) and sec 3.3 (the words the
// model reads back). tools.test.ts:132 still lists read_cypher as an unknown tool: B4 must change that one row (it pins "no read_cypher", the opposite of D-31).
import { describe, expect, it } from 'vitest';
import { CHAT, type ContentBlock, type TurnReply } from './contract';
import { runQuestion } from './loop';
import { renderForModel } from './render';
import { runTool } from './tools';
import { fixtureRelateEngine, scriptedClient, spyEngine, turn } from './testkit';
import type { RelateEngine, RelateResult } from '../relate/engine';
import { noticePayload } from '../relate/pageEngine';

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const GOOD = 'MATCH (c:Company) RETURN c.id AS id LIMIT 3';
const WRITE = 'MATCH (c:Company) DETACH DELETE c';
const GATE_WORDS = 'DETACH is not allowed; queries only read.';

/** A tab-like engine with a `cypher` seam: GOOD-like texts return a Relate result, a text with DELETE is refused in the gate's words. */
function tier2Engine(): { engine: RelateEngine; ran: string[] } {
  const base = fixtureRelateEngine();
  const ran: string[] = [];
  const engine: RelateEngine = {
    ...base,
    ranBy: 'relate_tab',
    async cypher(statement: string): Promise<RelateResult> {
      ran.push(statement);
      if (/DELETE|CREATE|SET /.test(statement)) {
        return { template: 'read_cypher', args: {}, ui: noticePayload('read_cypher', 'refused', 'gate_parse', GATE_WORDS), ranBy: 'relate_tab', ms: null };
      }
      const r = await base.run('owners', { company: 'c:ZZ000501', n: 3 });
      return { ...r, template: 'read_cypher', ranBy: 'relate_tab', ms: 2 };
    },
  };
  return { engine, ran };
}

describe('the tool list (design sec 1)', () => {
  const def = (n: string) => CHAT.tools.find((t) => t.name === n);
  it('read_cypher takes one flat string `query`, 1 to 2,000 characters', () => {
    const t = def('read_cypher');
    expect(t, 'chat.json must declare read_cypher').toBeDefined();
    expect(t!.input_schema.required).toEqual(['query']);
    expect(t!.input_schema.properties.query).toMatchObject({ type: 'string', minLength: 1, maxLength: 2000 });
    expect(Object.keys(t!.input_schema.properties)).toEqual(['query']);
  });
  it('present is the terminal tool: one flat string `spec`, 1 to 3,000 characters (a view spec travels as one JSON string)', () => {
    const t = def('present');
    expect(t, 'chat.json must declare present').toBeDefined();
    expect(t!.input_schema.required).toEqual(['spec']);
    expect(t!.input_schema.properties.spec).toMatchObject({ type: 'string', minLength: 1, maxLength: 3000 });
  });
});

describe('runTool read_cypher', () => {
  it('runs on the engine\'s cypher seam and counts as a completed Relate query', async () => {
    const { engine, ran } = tier2Engine();
    const r = await runTool(engine, 'read_cypher', { query: GOOD });
    expect(r).toMatchObject({ name: 'read_cypher', ok: true, ranRelate: true });
    expect(ran).toEqual([GOOD]);
    expect((r.result as RelateResult).template).toBe('read_cypher');
  });
  it('a refused query is an error result carrying the gate\'s words, and the model reads them', async () => {
    const { engine } = tier2Engine();
    const r = await runTool(engine, 'read_cypher', { query: WRITE });
    expect(r.ok).toBe(false);
    expect(r.error?.message).toContain(GATE_WORDS);
    expect(renderForModel(r)).toContain(GATE_WORDS);
    expect(r.ranRelate).toBeUndefined(); // a refused query is never counted as run
  });
  it.each<[string, unknown]>([['no query', {}], ['an empty query', { query: '' }], ['a 2,001-character query', { query: 'x'.repeat(2001) }], ['an extra key', { query: GOOD, extra: 1 }], ['a number', { query: 5 }]])('%s is bad_args and the engine is not called', async (_label, input) => {
    const { engine, ran } = tier2Engine();
    const r = await runTool(engine, 'read_cypher', input);
    expect(r).toMatchObject({ ok: false, error: { code: 'bad_args' } });
    expect(ran).toEqual([]);
  });
  it('an engine with no cypher seam (the page engine) refuses, saying tier 2 is off here', async () => {
    const e = spyEngine();
    const r = await runTool(e, 'read_cypher', { query: GOOD });
    expect(r.ok).toBe(false);
    expect(r.error?.code).toBe('refused');
    expect(r.error?.message).not.toBe('There is no tool by that name.');
  });
});

describe('the loop never ends on a refused query (D-31 "fall back ... never refuse")', () => {
  it('a refused write is read by the model with the gate words, then the model uses a fixed tool and the question is answered', async () => {
    const { engine } = tier2Engine();
    const client = scriptedClient([
      ok([use('a', 'read_cypher', { query: WRITE })], 'tool_use', 10, 's1'),
      ok([use('b', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 20, 's2'),
      ok([text('Hollow Oak Group Ltd holds control.')], 'end_turn', 30, 's3'),
    ]);
    const out = await runQuestion('who really controls brindle mill foods', { engine, client });
    expect(out.kind).toBe('answered');
    const back = client.requests[1]!.messages[2]!.content as { content: string }[];
    expect(back[0]!.content).toContain(GATE_WORDS);
    if (out.kind === 'answered') expect(out.tools.map((t) => [t.name, t.ok])).toEqual([['read_cypher', false], ['owners_of', true]]);
  });

  it('at most 3 read_cypher calls run per question (the 4th is refused without reaching Relate, in words)', async () => {
    const { engine, ran } = tier2Engine();
    const client = scriptedClient([
      ok([use('a', 'read_cypher', { query: GOOD })], 'tool_use', 10, 's1'),
      ok([use('b', 'read_cypher', { query: GOOD })], 'tool_use', 20, 's2'),
      ok([use('c', 'read_cypher', { query: GOOD })], 'tool_use', 30, 's3'),
      ok([use('d', 'read_cypher', { query: GOOD })], 'tool_use', 40, 's4'),
      ok([text('Done.')], 'end_turn', 50, 's5'),
    ]);
    const out = await runQuestion('list some companies', { engine, client });
    expect(ran).toEqual([GOOD, GOOD, GOOD]);
    expect(out.kind).toBe('answered');
    if (out.kind === 'answered') expect(out.tools.map((t) => t.ok)).toEqual([true, true, true, false]);
  });

  it('after 2 refusals tier 2 is off for the rest of that question: a third query, even a valid one, does not run', async () => {
    const { engine, ran } = tier2Engine();
    const client = scriptedClient([
      ok([use('a', 'read_cypher', { query: WRITE })], 'tool_use', 10, 's1'),
      ok([use('b', 'read_cypher', { query: 'MATCH (c:Company) DELETE c' })], 'tool_use', 20, 's2'),
      ok([use('c', 'read_cypher', { query: GOOD })], 'tool_use', 30, 's3'),
      ok([use('d', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 40, 's4'),
      ok([text('Hollow Oak Group Ltd holds control.')], 'end_turn', 50, 's5'),
    ]);
    const out = await runQuestion('who really controls brindle mill foods', { engine, client });
    expect(ran).toEqual([WRITE, 'MATCH (c:Company) DELETE c']);
    const third = (client.requests[3]!.messages[6]!.content as { content: string }[])[0]!.content;
    expect(third).toMatch(/written queries are off/i);
    expect(out.kind).toBe('answered'); // the fixed tools still answer: never a refusal machine
  });
});
