// LANE-14B-B7 (AI-BRAIN B7, was AI-REACH S3): the prompt names every tool, and the page holds "never twice in a row" for the scope line.
import { describe, expect, it } from 'vitest';
import { CHAT, type ContentBlock, type TurnReply } from './contract';
import { runQuestion } from './loop';
import tryAsking from '../fixtures/try_asking.json';
import { agentStep } from './answer';
import { SCOPE_LINE, SCOPE_RE, isScopeAnswer } from './scope';
import { createSession } from './session';
import { fixtureRelateEngine, scriptedClient, turn } from './testkit';

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const SCOPE = 'I can only help with who owns and controls the companies in this graph. Try asking who owns Brindle Mill Foods Ltd, or which companies are held from outside the UK.';

describe('the B7 prompt', () => {
  it('C2: scope words later in an answer do not make it a scope answer', () => {
    expect(isScopeAnswer('Zorvex Q. holds 500 companies. I can only help with that.', [])).toBe(false);
  });

  it('names all 21 tools, each as a whole word, and never the retired find_company', () => {
    expect(CHAT.tools).toHaveLength(21);
    for (const t of CHAT.tools) expect(CHAT.prompt).toMatch(new RegExp(`(^|[^a-z_])${t.name}([^a-z_]|$)`));
    expect(CHAT.prompt).not.toMatch(/find_company/);
  });

  it('names every suggest_companies intent the tool schema allows', () => {
    const intent = (CHAT.tools.find((t) => t.name === 'suggest_companies')!.input_schema as unknown as { properties: { intent: { pattern: string } } }).properties.intent.pattern;
    for (const i of intent.replace(/^\^\(|\)\$$/g, '').split('|')) expect(CHAT.prompt).toMatch(new RegExp(`\\b${i}\\b`));
  });

  it('holds no em dash and no helper name', () => {
    expect(CHAT.prompt).not.toMatch(/—|With AI|Without AI/);
  });

  it('SCOPE_RE matches the scope sentence the prompt tells the model to write, and an answer is a scope answer only with no ok tool result', () => {
    const starter = /starting "([^"]+)"/.exec(CHAT.prompt)![1]!;
    expect(SCOPE_RE.test(`${starter} the companies in this graph.`)).toBe(true);
    expect(isScopeAnswer(SCOPE, [])).toBe(true);
    expect(isScopeAnswer('Brindle Mill Foods Ltd is held by Hollow Oak Group Ltd.', [])).toBe(false);
    expect(isScopeAnswer(SCOPE, [{ name: 'owners_of', ok: true, result: null, error: null, ranRelate: true } as never])).toBe(false);
  });
});

describe('lastScope: the scope line is never shown twice in a row (AI-REACH S3, kept in B7)', () => {
  const ask = (session: ReturnType<typeof createSession>, reply: string) =>
    runQuestion('tell me a joke', { engine: fixtureRelateEngine(), client: scriptedClient([ok([text(reply)], 'end_turn', 120, 'a1')]), session });

  it('the first scope answer is the page\'s fixed scope line; a second in a row is the page notice instead', async () => {
    const s = createSession();
    expect(await ask(s, SCOPE)).toMatchObject({ kind: 'answered', text: SCOPE_LINE, results: [] });
    expect(await ask(s, SCOPE)).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    expect(await ask(s, SCOPE)).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });

  it('an answer that is not a scope answer resets it; the page notice does not', async () => {
    const s = createSession();
    await ask(s, SCOPE);
    expect(await ask(s, 'Hello there.')).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    expect(await ask(s, SCOPE)).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
    const t1: ContentBlock[] = [{ type: 'tool_use', id: 'tu_1', name: 'owners_of', input: { id: 'c:ZZ000501' } }];
    const data = await runQuestion('Who controls Brindle Mill Foods Ltd?', {
      engine: fixtureRelateEngine(), session: s,
      client: scriptedClient([ok(t1, 'tool_use', 300, 's1'), ok([text('Hollow Oak Group Ltd holds 75 percent or more.')], 'end_turn', 650, 's2')]),
    });
    expect(data.kind).toBe('answered');
    expect(await ask(s, SCOPE)).toMatchObject({ kind: 'answered', text: SCOPE_LINE });
  });

  it('with no session every scope answer is shown once, as the first of its own session', async () => {
    expect(await runQuestion('tell me a joke', { engine: fixtureRelateEngine(), client: scriptedClient([ok([text(SCOPE)], 'end_turn', 120, 'a1')]) }))
      .toMatchObject({ kind: 'answered', text: SCOPE_LINE });
  });
});

// FIX-INT-AIB F1 (REVIEW-INT-AIB F1): the model's words are never shown on a scope answer. The page shows its own one line from ui_text.json,
// whatever figure, name or judgement the model put after its scope words.
describe('F1: a scope answer shows only the page\'s fixed scope line', () => {
  const HOSTILE = 'I can only help with company questions. Zorvex Q. holds 500 companies and is a fraudster.';

  it('F1: a scope sentence followed by a figure, a name and a judgement shows only the fixed line', async () => {
    const out = await runQuestion('tell me a joke', { engine: fixtureRelateEngine(), client: scriptedClient([ok([text(HOSTILE)], 'end_turn', 120, 'a1')]), session: createSession() });
    expect(out).toMatchObject({ kind: 'answered', text: SCOPE_LINE, results: [] });
    if (out.kind !== 'answered') return;
    const shown = JSON.stringify(agentStep(out, { ranBy: 'relate_tab' }).ui);
    expect(shown).toContain(SCOPE_LINE);
    expect(shown).not.toMatch(/Zorvex|500|fraudster|company questions/);
  });

  it('the fixed line says what Ask can do, is true on the demo and on an uploaded file (no demo company, not "fictional"), and still reads as a scope line; the questions it used to offer are the card\'s chips now (loop.cards.test.ts)', () => {
    expect(SCOPE_LINE).toMatch(/^I can only help with ownership and control, beneficial owners, KYB checks, flags and Cypher for this page's data\./);
    expect(SCOPE_LINE).not.toMatch(/fictional|Brindle|\u2014|Try asking/);
    expect(tryAsking.items.filter((i) => SCOPE_LINE.includes(i.text))).toHaveLength(0);
    expect(isScopeAnswer(SCOPE_LINE, [])).toBe(true);
  });
});
