// AI-BRAIN B3a: recall_previous reads what the session kept of the last answered question. Nothing is kept until a question is answered.
import { describe, expect, it } from 'vitest';
import { createPageEngine } from '../relate/pageEngine';
import { runQuestion } from './loop';
import { renderForModel } from './render';
import { RECALL_NONE, createSession, recallPrevious } from './session';
import { FIXTURE, fixtureRelateEngine, scriptedClient, turn } from './testkit';
import { runTool } from './tools';
import type { ContentBlock, TurnReply } from './contract';

const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) }) as TurnReply;

describe('recall_previous', () => {
  const engine = createPageEngine(FIXTURE);

  it('with no earlier question it says so, counts no rows and is not a Relate query', async () => {
    const r = await runTool(engine, 'recall_previous', {});
    expect(r).toMatchObject({ ok: true, total: 0, scope: RECALL_NONE });
    expect(r.ranRelate).toBeUndefined();
    expect(renderForModel(r)).toContain(RECALL_NONE);
  });

  it('takes no input: any key is bad_args', async () => {
    expect((await runTool(engine, 'recall_previous', { id: 'c:ZZ000501' })).error?.code).toBe('bad_args');
  });

  it('after a question was kept, the question and the tables it read come back, ranBy page, no time', async () => {
    const owners = await runTool(engine, 'owners_of', { id: 'c:ZZ000501' });
    const session = createSession();
    session.remember('who owns Brindle Mill Foods', [owners.result as never]);
    const r = recallPrevious(session);
    expect(r).toMatchObject({ ranBy: 'page', ms: null, scope: 'The earlier question was: who owns Brindle Mill Foods' });
    expect(r.total).toBeGreaterThan(0);
    expect(r.ui.components.map((c) => c.kind)).toEqual(expect.arrayContaining(['table']));
    expect(r.ui.components.map((c) => c.key)).toEqual(r.ui.components.map((_, i) => `c${i}`));
    const run = await runTool(engine, 'recall_previous', {}, undefined, session);
    expect(run.ok).toBe(true);
    expect(renderForModel(run)).toContain('who owns Brindle Mill Foods');
  });

  it('a newer answered question replaces the older one', () => {
    const session = createSession();
    session.remember('first', []);
    session.remember('second', []);
    expect(session.previous()?.question).toBe('second');
  });

  it('the loop keeps an answered question in the session and not a failed one', async () => {
    const session = createSession();
    const client = scriptedClient([ok([use('x', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'), ok([text('Jane D.')], 'end_turn', 20, 's2')]);
    await runQuestion('who owns Brindle Mill Foods', { engine: fixtureRelateEngine(), client, session });
    expect(session.previous()?.question).toBe('who owns brindle mill foods'); // the loop keeps the normalised question
    expect(session.previous()?.results.length).toBe(1);
    const failedClient = scriptedClient([ok([text('no query ran')], 'end_turn', 10, 's1')]);
    expect((await runQuestion('and then', { engine: fixtureRelateEngine(), client: failedClient, session })).kind).toBe('failed');
    expect(session.previous()?.question).toBe('who owns brindle mill foods'); // the loop keeps the normalised question
  });

  it.each([
    ['a bound present answer', '{0} holds the most.', ['r1.1.name'], ' holds the most.'],
    ['a refused card', 'It holds 4 companies.', [], 'No answer card was made.'],
  ] as const)('remembers the question after %s', async (_name, t, slots, lead) => {
    const question = 'who holds the most companies';
    const session = createSession();
    const spec = JSON.stringify({ v: 1, lead: { t, s: slots } });
    const client = scriptedClient([
      ok([use('x', 'top_owners', { k: 3 })], 'tool_use', 10, 's1'),
      ok([use('p', 'present', { spec })], 'tool_use', 20, 's2'),
    ]);
    const out = await runQuestion(question, { engine: fixtureRelateEngine(), client, session, maxTurns: 2 });
    expect(out).toMatchObject({ kind: 'answered', view: { lead: expect.stringContaining(lead) } });
    expect(session.previous()?.question).toBe(question);
  });

  it('remembers a held answer after the checked view is built', async () => {
    const question = 'who owns brindle mill foods ltd';
    const session = createSession();
    const engine = fixtureRelateEngine();
    const chips = engine.chips!;
    const seen: (string | null)[] = [];
    let answering = false;
    engine.chips = (nodes, edges) => {
      if (answering) seen.push(session.previous()?.question ?? null);
      return chips(nodes, edges);
    };
    const client = scriptedClient([
      ok([use('x', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'),
      () => {
        answering = true;
        return ok([text('Brindle Mill Foods Ltd is under majority control.')], 'end_turn', 20, 's2');
      },
    ]);
    const out = await runQuestion(question, { engine, client, session });
    expect(out).toMatchObject({ kind: 'answered', held: true });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((value) => value === null)).toBe(true);
    expect(session.previous()?.question).toBe(question);
  });
});
