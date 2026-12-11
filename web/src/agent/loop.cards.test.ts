// OWNER-1041 lane C (design sec 1 types 08, 09, 10; sec 5 identity.ts and loop.ts): identity and refusal answer with a page-built card (a lead and a block of next
// questions, no footer), and a name that finds nothing gets the page's own view with the visitor's question swapped to each near name. No model words reach any of them.
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import type { ContentBlock, TurnReply } from './contract';
import { identityExamples } from './identity';
import { runQuestion } from './loop';
import { SCOPE_LINE } from './scope';
import { createSession } from './session';
import type { RelateEngine } from '../relate/engine';
import { fixtureRelateEngine, scriptedClient, turn } from './testkit';

const T = uiText.agent;
const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
/** The fixture engine with its whole-graph questions run by Relate in the tab, as on the live page (a name search is then a Relate run, so the model may answer from it). */
const tabEngine = (): RelateEngine => {
  const e = fixtureRelateEngine();
  return { ...e, async whole(id, args) { return { ...(await e.whole!(id, args)), ranBy: 'relate_tab', ms: 1 }; } };
};
const ask = (q: string, replies: TurnReply[], session = createSession()) => runQuestion(q, { engine: tabEngine(), client: scriptedClient(replies), session });
const answered = (o: Awaited<ReturnType<typeof ask>>) => { if (o.kind !== 'answered') throw new Error(JSON.stringify(o)); return o; };
const nextOf = (v: { blocks: { k: string }[] } | undefined) => v!.blocks.find((b) => b.k === 'next') as unknown as { k: 'next'; title: string; items: string[] };

describe('identity is a card of the page', () => {
  it.each(['en', 'fr'] as const)('%s: the lead is the fixed introduction, one next block of the three examples, the language, no footer and nothing lit', async (lang) => {
    const out = answered(await ask('Who are you?', [ok([text(`I am the VEIL assistant [${lang}]`)], 'end_turn', 100, 'a1')]));
    const examples = await identityExamples(fixtureRelateEngine(), lang);
    expect(out.view).toEqual({ lead: T.identity[lang], blocks: [{ k: 'next', title: T.identity_try[lang], items: examples }], footer: null, lit: { nodes: [], edges: [] }, lang });
    expect(out.text).toBe(out.view!.lead);
    expect(examples).toHaveLength(3);
    expect(out.examples).toEqual(examples);
  });
});

describe('a refusal is a card of the page', () => {
  it('the lead is the scope line and the next block is the same three examples as identity, in English; no footer, no language', async () => {
    const out = answered(await ask('tell me a joke', [ok([text('I can only help with company questions. Zorvex Q. holds 500 companies.')], 'end_turn', 120, 'a1')]));
    const examples = await identityExamples(fixtureRelateEngine(), 'en');
    expect(out.view).toEqual({ lead: SCOPE_LINE, blocks: [{ k: 'next', title: T.identity_try.en, items: examples }], footer: null, lit: { nodes: [], edges: [] } });
    expect(out.text).toBe(SCOPE_LINE);
    expect(JSON.stringify(out)).not.toMatch(/Zorvex|500/);
  });
  it('says the "Try asking" tail once: the scope line holds its first sentence only, and the questions are the chips', () => {
    expect(SCOPE_LINE).toBe("I can only help with ownership and control, beneficial owners, KYB checks, flags and Cypher for this page's data.");
    expect(SCOPE_LINE).not.toMatch(/Try asking/);
  });
});

describe('a name that finds nothing (type 10)', () => {
  const model = [ok([use('t1', 'find_anyone', { q: 'Brindle Mil Foodz' })], 'tool_use', 100, 's1'), ok([text('I could not find that company.')], 'end_turn', 200, 's2')];
  it('is answered with the page\'s own view: its lead, and the visitor\'s question with the typed name swapped for each near name', async () => {
    const out = answered(await ask('Who controls Brindle Mil Foodz?', model));
    const next = nextOf(out.view);
    expect(next.title).toBe('Did you mean');
    expect(next.items.length).toBeGreaterThan(0);
    expect(next.items.length).toBeLessThanOrEqual(3);
    for (const q of next.items) expect(q).toMatch(/^Who controls .+\?$/);
    expect(next.items.some((q) => q.includes('Brindle Mill Foods Ltd'))).toBe(true);
    expect(out.text).toBe(out.view!.lead);
    expect(out.text).not.toMatch(/could not find that company/);
  });
  it('a name that is found keeps the model\'s own answer path (no next block)', async () => {
    const found = [ok([use('t1', 'find_anyone', { q: 'Brindle Mill Foods Ltd' })], 'tool_use', 100, 's1'), ok([text('Brindle Mill Foods Ltd is in the data.')], 'end_turn', 200, 's2')];
    expect(answered(await ask('Is Brindle Mill Foods Ltd in the data?', found)).view).toBeUndefined();
  });
});

describe('company_profile takes a focus', () => {
  const BRINDLE = 'c:ZZ000501';
  const profile = (input: Record<string, unknown>) => ask('What red flags does Brindle Mill Foods Ltd have?', [ok([use('t1', 'company_profile', input)], 'tool_use', 100, 's1')]);
  it('the default is the overview: tiles first, and no more than one model turn', async () => {
    const out = answered(await profile({ id: BRINDLE }));
    expect(out).toMatchObject({ profile: true, turns: 1 });
    expect(out.view!.blocks.map((b) => b.k)).toContain('stat');
  });
  it('focus flags is the red-flags card: no tiles, no facts', async () => {
    const out = answered(await profile({ id: BRINDLE, focus: 'flags' }));
    expect(out).toMatchObject({ profile: true, turns: 1 });
    expect(out.view!.blocks.map((b) => b.k)).not.toContain('stat');
    expect(out.view!.blocks.map((b) => b.k)).not.toContain('facts');
  });
  it('another focus is refused as a bad argument, in the tool result the model reads', async () => {
    const client = scriptedClient([ok([use('t1', 'company_profile', { id: BRINDLE, focus: 'loops' })], 'tool_use', 100, 's1'), ok([text('I could not draw that.')], 'end_turn', 200, 's2')]);
    await runQuestion('Tell me about Brindle Mill Foods Ltd', { engine: tabEngine(), client });
    expect(JSON.stringify(client.requests[1]!.messages)).toContain('bad_args');
  });
});
