// LANE-14B-B7 PART 2 (AI-BRAIN-DESIGN sec 2.4 and 2.5): the shared answer judges run on every answer the loop would show. A failed judge shows
// the page's default view of the rows plus one quiet line; with no ok result the page's notice stays. R4 (REVIEW-14B-A1C): a figure that equals
// a cell of the model's own read_cypher query with LIMIT or SKIP is no proof on its own, so that answer is replaced as well.
import { describe, expect, it } from 'vitest';
import type { ContentBlock, TurnReply } from './contract';
import type { CypherBlock } from '../contracts/ui';
import { rowsTable } from '../relate/cypherRows';
import type { RelateEngine, RelateResult } from '../relate/engine';
import { uiPayload } from '../relate/pageEngine';
import { agentStep } from './answer';
import { judgeQueryFigure } from './judge.mjs';
import { runQuestion } from './loop';
import { createSession } from './session';
import { HELD_BACK } from './strings';
import { fixtureRelateEngine, scriptedClient, turn } from './testkit';

const text = (t: string): ContentBlock => ({ type: 'text', text: t });
const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });
const R4 = 'MATCH (c:Company) WITH c LIMIT 7 RETURN count(c) AS k';
const NO_LIMIT = 'MATCH (c:Company) RETURN count(c) AS k';

/** A tier 2 result as tabEngine.ts draws it: one table of the rows, then the Cypher block with the query text as run. */
function tier2Result(statement: string, k: unknown): RelateResult {
  const { table } = rowsTable(['k'], [{ k } as never], { node: () => undefined, edge: () => undefined });
  const block: CypherBlock = {
    kind: 'cypher_block', key: 'c1', title: 'Cypher', refs: { nodes: [], edges: [] }, truncated: false,
    queries: [{ name: 'read_cypher', text: statement, params: {}, params_cut: [], origin: 'agent', count: 1 }],
    shaping: [], copy_text: statement, none_reason: null,
  };
  return { template: 'read_cypher', args: {}, ui: uiPayload('read_cypher', null, [table, block], { highlight: { nodes: [], edges: [] }, glow: [], focus: null }), ranBy: 'relate_tab', ms: 2 };
}

/** A tab-like engine whose read_cypher returns `k` as the one count, whatever the query. */
const cypherEngine = (k: unknown): RelateEngine => ({ ...fixtureRelateEngine(), ranBy: 'relate_tab', cypher: async (s: string) => tier2Result(s, k) });

const askCypher = (statement: string, answer: string) => runQuestion('how many companies are there?', {
  engine: cypherEngine(7),
  client: scriptedClient([ok([use('q', 'read_cypher', { query: statement })], 'tool_use', 10, 's1'), ok([text(answer)], 'end_turn', 20, 's2')]),
});

const askOwners = (answer: string, session = createSession()) => runQuestion('Who owns Brindle Mill Foods Ltd?', {
  engine: fixtureRelateEngine(),
  client: scriptedClient([ok([use('o', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'), ok([text(answer)], 'end_turn', 20, 's2')]),
  session,
});

describe('judgeQueryFigure (R4, the shared judge file)', () => {
  it('fails a figure that equals a cell of a read_cypher query with LIMIT or SKIP', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(R4, 7)] })).toMatch(/7/);
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result('MATCH (c:Company) WITH c SKIP 7 RETURN count(c) AS k', 7)] })).not.toBeNull();
  });

  it('B3 J5: LIMIT or SKIP inside a printed string is not a query clause', () => {
    for (const literal of ["'LIMIT 7 RETURN'", "'Name\\'s SKIP 7 RETURN'", "'LIMIT 7'"]) {
      const query = `MATCH (c:Company) WHERE c.name <> ${literal} RETURN count(c) AS k`;
      expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(query, 7)] })).toBeNull();
    }
  });

  it('B3 J9: a separate unrestricted result can support the same figure', () => {
    const text = 'There are 2 holders.';
    const limited = tier2Result('MATCH (c:Company) WITH c LIMIT 2 RETURN count(c) AS k', 2);
    const fixed = { ...tier2Result(NO_LIMIT, 2), template: 'owners_of' };
    const unrestricted = tier2Result(NO_LIMIT, 2);
    expect(judgeQueryFigure({ text, rows: [limited] })).toMatch(/2/);
    expect(judgeQueryFigure({ text, rows: [fixed, limited] })).toBeNull();
    expect(judgeQueryFigure({ text, rows: [limited, unrestricted] })).toBeNull();
  });

  it('passes the same figure from a query with no LIMIT or SKIP, a figure the query did not return, and a text with no figure', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(NO_LIMIT, 7)] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 12 companies.', rows: [tier2Result(R4, 7)] })).toBeNull();
    expect(judgeQueryFigure({ text: 'The query returned a count.', rows: [tier2Result(R4, 7)] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.' })).toBeNull();
  });
});

// FIX-INT-AIB F3: the figures come from every cell's text, so a count written as text or inside a list is no way round R4.
const AS_TEXT = 'MATCH (c:Company) WITH c LIMIT 7 RETURN toString(count(c)) AS k';
const AS_LIST = 'MATCH (c:Company) WITH c LIMIT 7 WITH count(c) AS n RETURN collect(n) AS k';
describe('judgeQueryFigure reads every cell (F3)', () => {
  it('F3: a LIMIT 7 count returned as text, or collected into a list, answered "7" is held', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_TEXT, '7')] })).toMatch(/7/);
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_LIST, [7])] })).toMatch(/7/);
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_TEXT, '7 Mill Lane')] })).toMatch(/7/);
  });

  it('F3: the same cells with no LIMIT or SKIP pass, and a digit run counts only whole ("17" is not 7)', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_TEXT.replace(' LIMIT 7', ''), '7')] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_LIST.replace(' LIMIT 7', ''), [7])] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_TEXT, '17')] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(AS_TEXT, '17 Mill Lane')] })).toBeNull();
  });
});

// REVIEW-INT-AIB-FINAL M1: only a NUMBER cell can support a figure. The digits of a link id or of a band text ("more than 25 up to 50 percent")
// in a second, unsliced query are no proof of a count, so they must not clear a figure of a LIMIT or SKIP query.
const R4_25 = 'MATCH (c:Company) WITH c LIMIT 25 RETURN count(c) AS k';
const LINK_ID = "MATCH (c:Company {id: 'c:ZZ030007'})<-[r:CONTROLS]-(h) RETURN r.id AS k";
const BANDS = "MATCH (c:Company {id: 'c:ZZ030007'})<-[r:CONTROLS]-(h) RETURN r.bands AS k";
const BAND_TEXT = 'more than 25 up to 50 percent';
describe('judgeQueryFigure: only a number cell supports a figure (M1)', () => {
  it('M1 J18a: a link id in a second query does not support the figure of a LIMIT query', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(R4, 7), tier2Result(NO_LIMIT, 'r:00007')] })).not.toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(R4, 7), tier2Result(NO_LIMIT, ['r:00007'])] })).not.toBeNull();
  });

  it('M1 J18e: a band text in a second query does not support the figure of a LIMIT query', () => {
    expect(judgeQueryFigure({ text: 'There are 25 companies.', rows: [tier2Result(R4_25, 25), tier2Result(NO_LIMIT, BAND_TEXT)] })).not.toBeNull();
  });

  it('M1: a number cell of a second unsliced query still supports the figure, in either order', () => {
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(R4, 7), tier2Result(NO_LIMIT, 7)] })).toBeNull();
    expect(judgeQueryFigure({ text: 'There are 7 companies.', rows: [tier2Result(NO_LIMIT, 7), tier2Result(R4, 7)] })).toBeNull();
  });
});

/** A tab-like engine that answers each read_cypher statement with its own `k` (a second query returns a link id or a band). */
const cypherEngineBy = (byStatement: Record<string, unknown>): RelateEngine => ({ ...fixtureRelateEngine(), ranBy: 'relate_tab', cypher: async (s: string) => tier2Result(s, byStatement[s]) });
const BY_STATEMENT = { [R4]: 7, [R4_25]: 25, [LINK_ID]: 'r:00007', [BANDS]: BAND_TEXT, [NO_LIMIT]: 7 };
const askTwo = (first: string, second: string, answer: string) => runQuestion('how many companies are there?', {
  engine: cypherEngineBy(BY_STATEMENT),
  client: scriptedClient([
    ok([use('q1', 'read_cypher', { query: first }), use('q2', 'read_cypher', { query: second })], 'tool_use', 10, 's1'),
    ok([text(answer)], 'end_turn', 20, 's2'),
  ]),
});
const presentTwo = (first: string, second: string, spec: Record<string, unknown>) => runQuestion('how many companies are there?', {
  engine: cypherEngineBy(BY_STATEMENT),
  client: scriptedClient([
    ok([use('q1', 'read_cypher', { query: first }), use('q2', 'read_cypher', { query: second })], 'tool_use', 10, 's1'),
    ok([use('p', 'present', { spec: JSON.stringify({ v: 1, ...spec }) })], 'tool_use', 20, 's2'),
  ]),
});

describe('M1 on the real loop: a LIMIT figure stays held beside a second query of ids or bands', () => {
  it('J18a, J18e: the written answer is held with a link id or a band text beside the LIMIT query', async () => {
    expect(await askTwo(R4, LINK_ID, 'There are 7 companies.')).toMatchObject({ kind: 'answered', held: true });
    expect(await askTwo(R4_25, BANDS, 'There are 25 companies.')).toMatchObject({ kind: 'answered', held: true });
  });

  it('J18a: a present lead is held with a link id beside the LIMIT query', async () => {
    expect(await presentTwo(R4, LINK_ID, COUNT_LEAD)).toMatchObject({ kind: 'answered', held: true });
  });

  it('J18b: a present stat block is held with a link id beside the LIMIT query', async () => {
    const stat = { lead: { t: 'Here is the count in this query.', s: [] }, blocks: [{ k: 'stat', v: 'r1.1.k', label: 'Companies in this query' }] };
    expect(await presentTwo(R4, LINK_ID, stat)).toMatchObject({ kind: 'answered', held: true });
  });

  it('J18c, J18d controls: the LIMIT query alone is held, and so is it beside owners_of of a company', async () => {
    expect(await askCypher(R4, 'There are 7 companies.')).toMatchObject({ kind: 'answered', held: true });
    const out = await runQuestion('how many companies are there?', {
      engine: cypherEngineBy(BY_STATEMENT),
      client: scriptedClient([
        ok([use('q', 'read_cypher', { query: R4 }), use('o', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'),
        ok([text('There are 7 companies.')], 'end_turn', 20, 's2'),
      ]),
    });
    expect(out).toMatchObject({ kind: 'answered', held: true });
  });

  it('M1: the same answers beside a second query with a number cell for the figure are shown', async () => {
    const shown = await askTwo(R4, NO_LIMIT, 'There are 7 companies.');
    expect(shown).toMatchObject({ kind: 'answered', text: 'There are 7 companies.' });
    if (shown.kind === 'answered') expect(shown.held).toBeUndefined();
  });
});

/** A read_cypher run, then a present spec: the bound lead (and labels) are what the card draws (FIX-INT-AIB F3, F4, F5). */
const presentCypher = (statement: string, k: unknown, spec: Record<string, unknown>) => runQuestion('how many companies are there?', {
  engine: cypherEngine(k),
  client: scriptedClient([
    ok([use('q', 'read_cypher', { query: statement })], 'tool_use', 10, 's1'),
    ok([use('p', 'present', { spec: JSON.stringify({ v: 1, ...spec }) })], 'tool_use', 20, 's2'),
  ]),
});
const COUNT_LEAD = { lead: { t: 'There are {0} companies in this query.', s: ['r1.1.k'] } };

describe('the judges on the present path (F3, F4, F5)', () => {
  it('F5: R4 on the present path: a lead whose slot fills from a LIMIT 7 count is held; the same with no LIMIT is drawn', async () => {
    const held = await presentCypher(R4, 7, COUNT_LEAD);
    expect(held).toMatchObject({ kind: 'answered', held: true });
    if (held.kind === 'answered') expect(JSON.stringify(agentStep(held, { ranBy: 'relate_tab' }).view)).not.toContain('There are 7 companies in this query.');
    const shown = await presentCypher(NO_LIMIT, 7, COUNT_LEAD);
    expect(shown).toMatchObject({ kind: 'answered', text: 'There are 7 companies in this query.' });
    if (shown.kind === 'answered') expect(shown.held).toBeUndefined();
  });

  it('F3: a present lead whose slot fills from a LIMIT 7 count written as text is held', async () => {
    expect(await presentCypher(AS_TEXT, '7', COUNT_LEAD)).toMatchObject({ kind: 'answered', held: true });
    expect(await presentCypher(AS_LIST, [7], COUNT_LEAD)).toMatchObject({ kind: 'answered', held: true });
  });

  it('B4: a LIMIT figure in the stat value is held even when the lead and label have no figure', async () => {
    const spec = {
      lead: { t: 'Here is the count in this query.', s: [] },
      blocks: [{ k: 'stat', v: 'r1.1.k', label: 'Companies in this query' }],
    };
    expect(await presentCypher(R4, 7, spec)).toMatchObject({ kind: 'answered', held: true });
    const shown = await presentCypher(NO_LIMIT, 7, spec);
    expect(shown).toMatchObject({
      kind: 'answered',
      view: { blocks: [{ k: 'stat', text: '7', label: 'Companies in this query' }] },
    });
    if (shown.kind === 'answered') expect(shown.held).toBeUndefined();
  });

  it('F4: a controlled-company claim in a stat label is held; a plain label is drawn', async () => {
    const stat = (label: string) => ({ ...COUNT_LEAD, blocks: [{ k: 'stat', v: 'r1.1.k', label }] });
    expect(await presentCypher(NO_LIMIT, 7, stat('Companies under majority control'))).toMatchObject({ kind: 'answered', held: true });
    const plain = await presentCypher(NO_LIMIT, 7, stat('Companies in this query'));
    expect(plain).toMatchObject({ kind: 'answered', text: 'There are 7 companies in this query.' });
    if (plain.kind === 'answered') expect(plain.held).toBeUndefined();
  });
});

// REVIEW-INT-AIB-FINAL S3 (P2i): the judged text holds the view's `more` line as well as its lead and stats (loop.ts judged()).
describe('the judges read the `more` line of a present view (S3)', () => {
  const plain = { lead: { t: 'Here is the count in this query.', s: [] } };
  it('S3: a banned phrase inside `more` is held, and the card says so; the same line with no banned phrase is drawn', async () => {
    const held = await presentCypher(NO_LIMIT, 7, { ...plain, more: { t: 'The top holder is under majority control.', s: [] } });
    expect(held).toMatchObject({ kind: 'answered', held: true });
    if (held.kind !== 'answered') return;
    const step = agentStep(held, { ranBy: 'relate_tab' });
    expect(step.view?.more).toBe(HELD_BACK);
    expect(JSON.stringify(step.view)).not.toMatch(/majority control/);
    const shown = await presentCypher(NO_LIMIT, 7, { ...plain, more: { t: 'The count is for the whole query.', s: [] } });
    expect(shown).toMatchObject({ kind: 'answered', view: { more: 'The count is for the whole query.' } });
    if (shown.kind === 'answered') expect(shown.held).toBeUndefined();
  });
});

describe('the judges in runQuestion (B7 part 2)', () => {
  it('judge wiring: an answer with banned relationship words is replaced by the page default view and the held-back line', async () => {
    const out = await askOwners('Hollow Oak Group Ltd knows the directors of Brindle Mill Foods Ltd.');
    expect(out.kind).toBe('answered');
    if (out.kind !== 'answered') return;
    expect(out.held).toBe(true);
    expect(out.view).toBeDefined();
    expect(out.text).toBe(out.view!.lead);
    expect(out.text).not.toMatch(/knows/);
    const step = agentStep(out, { ranBy: 'relate_tab' });
    expect(step.view?.more).toBe(HELD_BACK);
    expect(JSON.stringify(step.ui)).not.toMatch(/knows/);
  });

  it('an answer that passes every judge is shown as written, with no held-back line', async () => {
    const answer = 'Brindle Mill Foods Ltd has the owners listed in the table.';
    const out = await askOwners(answer);
    expect(out).toMatchObject({ kind: 'answered', text: answer });
    if (out.kind !== 'answered') return;
    expect(out.held).toBeUndefined();
    expect(agentStep(out, { ranBy: 'relate_tab' }).view?.more).toBeUndefined();
  });

  it('a false "no one controls" is replaced when the owners_of control sentence names a holder, and "majority control" always is', async () => {
    expect(await askOwners('No one controls Brindle Mill Foods Ltd.')).toMatchObject({ kind: 'answered', held: true });
    expect(await askOwners('Brindle Mill Foods Ltd is under majority control.')).toMatchObject({ kind: 'answered', held: true });
  });

  it('a false "does not exist" for a name the rows hold is replaced', async () => {
    const out = await runQuestion('Is Brindle Mill Foods in the graph?', {
      engine: fixtureRelateEngine(),
      client: scriptedClient([ok([use('f', 'find_anyone', { q: 'Brindle Mill' }), use('o', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 10, 's1'), ok([text('There is no company called Brindle Mill Foods Ltd in the graph.')], 'end_turn', 20, 's2')]),
    });
    expect(out).toMatchObject({ kind: 'answered', held: true });
  });

  it('R4: "There are 7 companies." from a LIMIT 7 count is replaced by the default view; the same answer without LIMIT is shown', async () => {
    const held = await askCypher(R4, 'There are 7 companies.');
    expect(held).toMatchObject({ kind: 'answered', held: true });
    if (held.kind === 'answered') expect(held.text).toBe(held.view!.lead);
    const shown = await askCypher(NO_LIMIT, 'There are 7 companies.');
    expect(shown).toMatchObject({ kind: 'answered', text: 'There are 7 companies.' });
    if (shown.kind === 'answered') expect(shown.held).toBeUndefined();
  });

  it('a failed judge with no ok result is the page notice: a scope line on an in-scope follow-up after an answer', async () => {
    const s = createSession();
    await askOwners('Brindle Mill Foods Ltd has the owners listed in the table.', s);
    const out = await runQuestion('why is that?', {
      engine: fixtureRelateEngine(), session: s,
      client: scriptedClient([ok([text('I can only help with who owns the companies in this graph. Try asking who owns Brindle Mill Foods Ltd.')], 'end_turn', 10, 's1')]),
    });
    expect(out).toEqual({ kind: 'failed', code: 'relate_required', hard: false });
  });
});
