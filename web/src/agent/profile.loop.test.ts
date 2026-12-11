// OWNER-1036 B in the loop: a broad question gets the company profile in the turn that found the company, with no second model turn and no spec to refuse;
// every other question runs as it did. Scripted turn client, the small fixture graph: no network, no spend.
import { describe, expect, it } from 'vitest';
import { runQuestion } from './loop';
import { isBroad } from './question';
import { NO_ANSWER_CARD, RELATE_LINE } from './strings';
import { createSession } from './session';
import { createPageEngine } from '../relate/pageEngine';
import type { GraphData } from '../backend/types';
import { fixtureRelateEngine, scriptedClient, turn } from './testkit';
import type { ContentBlock, TurnReply } from './contract';
import type { RelateEngine } from '../relate/engine';

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const BRINDLE = 'c:ZZ000501';
/** The fixture engine with its whole-graph questions run by Relate in the tab too, as the real tab engine reports them. */
function tabEngine(): RelateEngine {
  const base = fixtureRelateEngine();
  return { ...base, async whole(id, args) { return { ...(await base.whole!(id, args)), ranBy: 'relate_tab', ms: 1 }; } };
}
const find = (q: string) => ok([use('tu_1', 'find_anyone', { q })], 'tool_use', 300, 's1');
const BAD_SPEC = JSON.stringify({ v: 1, lead: { t: 'It holds 4 companies.', s: [] }, blocks: [{ k: 'ranked', r: 'r1', name: 'who', value: 'layers' }] });

describe('a broad question', () => {
  it('is answered with one profile card in the turn that found the company: one request, the set of fixed queries, no further model turn', async () => {
    const client = scriptedClient([find('Brindle Mill Foods Limited')]);
    const out = await runQuestion('Tell me everything I need to know about Brindle Mill Foods Limited', { engine: tabEngine(), client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(client.requests).toHaveLength(1);
    expect(out.turns).toBe(1);
    expect(out.spent_micro).toBe(300);
    expect(out.tools.map((t) => t.name)).toEqual(['find_anyone', 'owners_of', 'company_view', 'outside_uk', 'cycles_of', 'insight_flags']);
    expect(out.profile).toBe(true);
    expect(out.view?.blocks.some((b) => b.k === 'section' && b.title === 'Owners up the chain')).toBe(true);
    expect(out.text).toBe(out.view?.lead);
    expect(out.view?.more).toContain('Hollow Oak Group Ltd holds control of Brindle Mill Foods Ltd');
    expect(out.held).toBeUndefined();
    expect(out.view?.footer).toBe(RELATE_LINE);
  });
  it('is just as broad when the model reads the company with a tool of its own', async () => {
    const client = scriptedClient([ok([use('tu_1', 'owners_of', { id: BRINDLE, max_depth: 8 })], 'tool_use', 300, 's1')]);
    const out = await runQuestion('Give me an overview of Brindle Mill Foods Ltd', { engine: tabEngine(), client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(out.turns).toBe(1);
    expect(out.tools.map((t) => t.name)).toEqual(['owners_of', 'owners_of', 'company_view', 'outside_uk', 'cycles_of', 'insight_flags']);
  });
  it.each(['Dis-moi tout sur Brindle Mill Foods Ltd', 'What should I know about Brindle Mill Foods Ltd?'])(
    'is recognised in French and English: %s', async (q) => {
      const out = await runQuestion(q, { engine: tabEngine(), client: scriptedClient([find('Brindle Mill Foods Ltd')]) });
      expect(out).toMatchObject({ kind: 'answered', profile: true, turns: 1 });
    });
  it('is not held back by a judge of the model\'s words, whatever the company is called (a register name such as "Friends Provident")', async () => {
    const upload = {
      nodes: [{ id: 'c:U1', label: 'Company', text: 'Friends Provident Holdings Ltd', sub: 'U1', badge: null }, { id: 'p:U2', label: 'Person', text: 'Una P.', sub: 'U2', badge: null }],
      edges: [{ id: 'r:U1', type: 'CONTROLS', src: 'p:U2', dst: 'c:U1', lo: 5001, hi: 7499, text: 'more than 50 and under 75 percent' }],
    } as unknown as GraphData;
    const out = await runQuestion('Tell me everything about Friends Provident Holdings Ltd', { engine: createPageEngine(upload), client: scriptedClient([find('Friends Provident Holdings Ltd')]) });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(out.held).toBeUndefined();
    expect(out.view?.lead).toBe('Una P. controls Friends Provident Holdings Ltd directly, with more than 50 and under 75 percent.');
    expect(out.view?.more).not.toContain('held back');
  });
  it('is remembered for a follow-up like any answer', async () => {
    const session = createSession();
    await runQuestion('Everything about Brindle Mill Foods Ltd', { engine: tabEngine(), client: scriptedClient([find('Brindle Mill Foods Ltd')]), session });
    expect(session.previous()?.results.length).toBeGreaterThan(1);
  });
  it('stays with the model when the name matches several companies: it asks which one', async () => {
    const client = scriptedClient([find('wharf'), ok([text('Which one: Amber Wharf Ltd, Birch Wharf Ltd or Cobalt Wharf Ltd?')], 'end_turn', 500, 's2')]);
    const out = await runQuestion('Tell me everything about Wharf', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(out).toMatchObject({ kind: 'answered', turns: 2 });
    expect(out).not.toHaveProperty('profile');
  });
  it('stays with the model when the name search was cut to one of several matches (find_anyone k 1 on "wharf"): it asks which one', async () => {
    const cut = ok([use('tu_1', 'find_anyone', { q: 'wharf', k: 1 })], 'tool_use', 300, 's1');
    const client = scriptedClient([cut, ok([text('Which one: Amber Wharf Ltd, Birch Wharf Ltd or Cobalt Wharf Ltd?')], 'end_turn', 500, 's2')]);
    const out = await runQuestion('Tell me everything about Wharf', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(out).toMatchObject({ kind: 'answered', turns: 2 });
    expect(out).not.toHaveProperty('profile');
  });
  it.each(['Tell me everything about the link between Brindle Mill Foods Ltd and Hollow Oak Group Ltd', 'Tell me everything about Brindle Mill Foods Ltd'])(
    'stays with the model when the model read the path between two companies: %s', async (q) => {
      const both = ok([use('tu_1', 'company_view', { id: BRINDLE }), use('tu_2', 'path_between', { a: BRINDLE, b: 'c:ZZ000502' })], 'tool_use', 300, 's1');
      const client = scriptedClient([both, ok([text('Hollow Oak Group Ltd is linked to Brindle Mill Foods Ltd.')], 'end_turn', 500, 's2')]);
      const out = await runQuestion(q, { engine: tabEngine(), client });
      expect(client.requests).toHaveLength(2);
      expect(out).toMatchObject({ kind: 'answered', turns: 2 });
      expect(out).not.toHaveProperty('profile');
    });
  it('stays with the model when the question is about two companies and the model looks them up one per turn: the card would answer half', async () => {
    const client = scriptedClient([find('Brindle Mill Foods Ltd'), ok([use('tu_2', 'find_anyone', { q: 'Hollow Oak Group Ltd' })], 'tool_use', 400, 's2'), ok([text('Hollow Oak Group Ltd holds control of Brindle Mill Foods Ltd.')], 'end_turn', 500, 's3')]);
    const out = await runQuestion('Tell me everything about the links between Brindle Mill Foods Ltd and Hollow Oak Group Ltd', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(3);
    expect(out).toMatchObject({ kind: 'answered', turns: 3 });
    expect(out).not.toHaveProperty('profile');
  });
  it('stays with the model when the company found is not the one the words after the phrase name ("Brindle" is not "Brindle Mill Foods Ltd")', async () => {
    const client = scriptedClient([find('Brindle Mill Foods Ltd'), ok([text('Brindle Mill Foods Ltd is held by Hollow Oak Group Ltd.')], 'end_turn', 500, 's2')]);
    const out = await runQuestion('Tell me everything about Brindle', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(out).not.toHaveProperty('profile');
  });
  it('is still drawn for the name as the register writes it, whatever Ltd, Limited, case, full stop or "please" the visitor typed', async () => {
    const out = await runQuestion('tell me everything I need to know about brindle mill foods limited, please?', { engine: tabEngine(), client: scriptedClient([find('Brindle Mill Foods Ltd')]) });
    expect(out).toMatchObject({ kind: 'answered', profile: true, turns: 1 });
  });
  it('never lets the model\'s own words beside its tool call reach the card: they are not judged because they are not shown (Opus review, ruling 1)', async () => {
    const claim = 'Brindle Mill Foods is a shell run by friends of a minister.';
    const client = scriptedClient([ok([text(claim), use('tu_1', 'find_anyone', { q: 'Brindle Mill Foods Ltd' })], 'tool_use', 300, 's1')]);
    const out = await runQuestion('Tell me everything about Brindle Mill Foods Ltd', { engine: tabEngine(), client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(out.profile).toBe(true);
    expect(out.held).toBeUndefined();
    expect(JSON.stringify({ text: out.text, view: out.view })).not.toMatch(/shell|minister|friends/i);
  });
  it('leaves nothing of a profile that could not be drawn among what the model has read (the Opus review RISK-5, on the broad question\'s own path)', async () => {
    const base = tabEngine();
    const engine: RelateEngine = {
      ...base,
      run: (id, args) => (id === 'owners' ? Promise.reject(new Error('down')) : base.run(id, args)),
      whole: (id, args) => (id === 'company_view' ? Promise.reject(new Error('down')) : base.whole!(id, args)),
    };
    const client = scriptedClient([find('Brindle Mill Foods Ltd'), ok([text('Brindle Mill Foods Ltd was found, but nothing more could be read.')], 'end_turn', 500, 's2')]);
    const out = await runQuestion('Tell me everything about Brindle Mill Foods Ltd', { engine, client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(client.requests).toHaveLength(2);
    expect(out).not.toHaveProperty('profile');
    expect(out.tools.map((t) => t.name)).toEqual(['find_anyone']);
    expect(out.results).toHaveLength(1);
  });
  it('returns the refusal reason before showing that no card was made for the ambiguous name', async () => {
    const client = scriptedClient([
      find('wharf'),
      ok([use('tu_2', 'present', { spec: BAD_SPEC })], 'tool_use', 400, 's2'),
      ok([use('tu_3', 'present', { spec: BAD_SPEC })], 'tool_use', 500, 's3'),
    ]);
    const out = await runQuestion('Tell me everything about Wharf', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(3);
    const told = JSON.stringify(client.requests[2]!.messages.at(-1));
    expect(told).toContain('The text has a digit. Figures come from a slot.');
    expect(out).toMatchObject({ kind: 'answered', text: NO_ANSWER_CARD, view: { blocks: [] } });
    expect(out).not.toHaveProperty('profile');
  });
});

describe('a question that is not broad', () => {
  it('runs as before: the model reads the company, then speaks', async () => {
    const client = scriptedClient([find('Brindle Mill Foods Ltd'), ok([use('tu_2', 'owners_of', { id: BRINDLE, max_depth: 8 })], 'tool_use', 600, 's2'), ok([text('Hollow Oak Group Ltd holds it.')], 'end_turn', 800, 's3')]);
    const out = await runQuestion('Who controls Brindle Mill Foods Ltd?', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(3);
    expect(out).toMatchObject({ kind: 'answered', turns: 3 });
    expect(out).not.toHaveProperty('profile');
    expect(out.kind === 'answered' && out.tools.map((t) => t.name)).toEqual(['find_anyone', 'owners_of']);
  });
});

// OWNER-1039: the profile card as a tool, so the model can ask for it in any wording ("run a KYB check on", "red flags for"), not only the openings isBroad knows.
describe('the company_profile tool', () => {
  const prof = (id: string, input: unknown = { id }) => ok([use('tu_1', 'company_profile', input)], 'tool_use', 300, 's1');
  it('ends the answer in the turn it is called: the page runs the fixed set and draws the profile card, no further model turn, no model words', async () => {
    const client = scriptedClient([ok([use('tu_1', 'find_anyone', { q: 'Brindle Mill Foods Ltd' })], 'tool_use', 200, 's1'), ok([use('tu_2', 'company_profile', { id: BRINDLE })], 'tool_use', 300, 's2')]);
    const out = await runQuestion('Run a KYB check on Brindle Mill Foods Ltd', { engine: tabEngine(), client });
    if (out.kind !== 'answered') throw new Error(JSON.stringify(out));
    expect(isBroad('Run a KYB check on Brindle Mill Foods Ltd')).toBe(false);
    expect(client.requests).toHaveLength(2);
    expect(out).toMatchObject({ profile: true, turns: 2, spent_micro: 300 });
    expect(out.tools.map((t) => t.name)).toEqual(['find_anyone', 'owners_of', 'company_view', 'outside_uk', 'cycles_of', 'insight_flags']);
    expect(out.view?.blocks.some((b) => b.k === 'section' && b.title === 'Owners up the chain')).toBe(true);
    expect(out.text).toBe(out.view?.lead);
    expect(out.held).toBeUndefined();
  });
  it('does not need the find_anyone turn first when the model already holds the id, and is remembered for a follow-up', async () => {
    const session = createSession();
    const out = await runQuestion('red flags for that company', { engine: tabEngine(), client: scriptedClient([prof(BRINDLE)]), session });
    expect(out).toMatchObject({ kind: 'answered', profile: true, turns: 1 });
    expect(session.previous()?.results.length).toBeGreaterThan(1);
  });
  it('is refused for an id that is not a company (a person id), with the tool error, and the loop goes on', async () => {
    const client = scriptedClient([prof('p:ZZ1', { id: 'p:ZZ1' }), ok([text('Sorry.')], 'end_turn', 400, 's2')]);
    await runQuestion('red flags for that company', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(JSON.stringify(client.requests[1]!.messages.at(-1))).toContain('bad_args');
  });
  it('says so when nothing could be read for the company, and the model answers with the other tools', async () => {
    const client = scriptedClient([prof('c:NOSUCH1'), ok([text('Sorry.')], 'end_turn', 400, 's2')]);
    await runQuestion('red flags for c:NOSUCH1', { engine: tabEngine(), client });
    expect(client.requests).toHaveLength(2);
    expect(JSON.stringify(client.requests[1]!.messages.at(-1))).toContain('Nothing could be read for this company; answer with the other tools.');
  });
  it('leaves nothing of a failed profile in what the model has read (the Opus review RISK-5): the other runs of the set are dropped with it', async () => {
    // owners_of and company_view fail, the other three runs of the set succeed: no card can be drawn, and those three must not stand as read results (a later `present` would number them).
    const base = tabEngine();
    const engine: RelateEngine = {
      ...base,
      run: (id, args) => (id === 'owners' ? Promise.reject(new Error('down')) : base.run(id, args)),
      whole: (id, args) => (id === 'company_view' ? Promise.reject(new Error('down')) : base.whole!(id, args)),
    };
    const present = ok([use('tu_2', 'present', { spec: BAD_SPEC })], 'tool_use', 300, 's2');
    const client = scriptedClient([prof(BRINDLE), present]);
    const out = await runQuestion('KYB check of Brindle Mill Foods Ltd', { engine, client });
    expect(client.requests).toHaveLength(2);
    expect(JSON.stringify(client.requests[1]!.messages.at(-1))).toContain('Nothing could be read for this company');
    // nothing was read, so `present` is refused as with no run at all (a lead with no result to stand on)
    expect(out).toMatchObject({ kind: 'failed', code: 'relate_required' });
  });
  it('may be the last turn: it ends the answer, so it needs no turn after it', async () => {
    const client = scriptedClient([prof(BRINDLE)]);
    const out = await runQuestion('KYB on Brindle Mill Foods Ltd', { engine: tabEngine(), client, maxTurns: 1 });
    expect(out).toMatchObject({ kind: 'answered', profile: true, turns: 1 });
  });
});
